// Studio : aperçu du montage dans l'appli, avant le rendu (lecture enchaînée des blocs, transitions et bruitages simplifiés).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { mediaUrl } from '../lib/api';
import { keyPos } from '../lib/autoframe';
import { EndLogo } from '../ui/EndLogo';
import { timeline, blockLen, overlaps, STUDIO_END, type Block, type Studio, type TrId } from '../../../shared/studio';
import type { SrcMoment, SrcVideo } from './Studio';

type Step = { b: Block; len: number } | { end: true; len: number };
const sfxUrl = (id: string) => `${import.meta.env.BASE_URL}sfx/${id}.m4a`;

/** Entrée du bloc suivant, selon la transition choisie (approximation de la vidéo finale) */
const IN: Partial<Record<TrId, Keyframe[]>> = {
  fade: [{ opacity: 0 }, { opacity: 1 }], dissolve: [{ opacity: 0, filter: 'contrast(2)' }, { opacity: 1, filter: 'none' }],
  pixelize: [{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'none' }], hblur: [{ opacity: 0, filter: 'blur(10px)', transform: 'scaleX(1.2)' }, { opacity: 1, filter: 'none', transform: 'none' }],
  slideleft: [{ transform: 'translateX(100%)' }, { transform: 'none' }], smoothleft: [{ transform: 'translateX(100%)' }, { transform: 'none' }],
  slideright: [{ transform: 'translateX(-100%)' }, { transform: 'none' }], slideup: [{ transform: 'translateY(100%)' }, { transform: 'none' }],
  wipeleft: [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }], circleopen: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(80% at 50% 50%)' }],
  radial: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(80% at 50% 50%)' }], zoomin: [{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'none' }],
  diagtl: [{ clipPath: 'polygon(0 0, 0 0, 0 0)' }, { clipPath: 'polygon(0 0, 220% 0, 0 220%)' }], horzopen: [{ clipPath: 'inset(50% 0 50% 0)' }, { clipPath: 'inset(0 0 0 0)' }],
  squeezeh: [{ transform: 'scaleX(0)' }, { transform: 'none' }],
};

export default function Preview({ st, videos, moments, onClose }: { st: Studio; videos: Map<string, SrcVideo>; moments: Map<string, SrcMoment>; onClose: () => void }) {
  const steps: Step[] = useMemo(() => {
    const ml = (id: string) => moments.get(id)?.net ?? 4;
    const l: Step[] = st.items.filter((b) => b.k !== 'note').map((b) => ({ b, len: Math.max(0.5, blockLen(b, ml)) }));
    if (st.endCard !== false && l.length) l.push({ end: true, len: STUDIO_END });
    return l;
  }, [st, moments]);
  const starts = useMemo(() => timeline(st.items.filter((b) => b.k !== 'note'), (id) => moments.get(id)?.net ?? 4, st.endCard !== false).starts, [st, moments]);
  const [i, setI] = useState(0), [run, setRun] = useState(0), [playing, setPlaying] = useState(true), [wait, setWait] = useState(false);
  // Effets du passage en cours : temps dans le passage (textes, zoom) et replay au ralenti en cours
  const [rel, setRel] = useState(0), [inReplay, setInReplay] = useState(false), replaying = useRef(false);
  const ghost = useRef<HTMLCanvasElement>(null);
  const vRef = useRef<HTMLVideoElement>(null), layer = useRef<HTMLDivElement>(null), veil = useRef<HTMLDivElement>(null), wave = useRef<HTMLDivElement>(null);
  const hls = useRef<{ src: string; destroy?: () => void } | null>(null), stopAt = useRef<number | null>(null);
  const music = useRef<HTMLAudioElement | null>(null), sfx = useRef<HTMLAudioElement | null>(null);
  const done = i >= steps.length;
  /** Dernière image affichée (vidéo, avec son cadrage) gardée sous l'élément suivant : la transition se joue par-dessus ; noir sinon */
  const snap = () => {
    const c = ghost.current, el = vRef.current; if (!c) return;
    const W = c.clientWidth, H = c.clientHeight; c.width = W; c.height = H; const g = c.getContext('2d'); if (!g) return;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (!el || el.style.visibility === 'hidden' || el.readyState < 2 || !el.videoWidth) return;
    const [ox, oy] = (el.style.objectPosition.match(/[\d.]+%/g) ?? ['50%', '50%']).map((x) => parseFloat(x) / 100);
    const z = parseFloat(el.style.transform.match(/scale\(([\d.]+)\)/)?.[1] ?? '1');
    const k = (el.style.objectFit === 'cover' ? Math.max : Math.min)(W / el.videoWidth, H / el.videoHeight), dw = el.videoWidth * k, dh = el.videoHeight * k;
    const x = (W - dw) * (ox ?? 0.5), y = (H - dh) * (oy ?? 0.5), cx = W * (ox ?? 0.5), cy = H * (oy ?? 0.5);
    try { g.drawImage(el, cx + (x - cx) * z, cy + (y - cy) * z, dw * z, dh * z); } catch { /* image indisponible : fond noir */ }
  };
  const next = () => { snap(); stopAt.current = null; replaying.current = false; setInReplay(false); setRel(0); if (vRef.current) vRef.current.playbackRate = 1; setI((x) => x + 1); };

  // Musique (si le lien d'écoute est connu)
  useEffect(() => {
    if (!st.music?.audio) return;
    const a = new Audio(st.music.audio); a.volume = 0.8; music.current = a;
    return () => { a.pause(); music.current = null; };
  }, [st.music?.audio]);
  useEffect(() => () => { hls.current?.destroy?.(); sfx.current?.pause(); }, []);

  // Source vidéo : HLS des matchs (hls.js si le navigateur ne le lit pas seul), mp4 des Moments
  const attach = (src: string, isHls: boolean) => new Promise<void>((ok) => {
    const el = vRef.current!;
    if (hls.current?.src === src && el.readyState >= 1) { ok(); return; }
    hls.current?.destroy?.(); hls.current = { src };
    el.addEventListener('loadedmetadata', () => ok(), { once: true });
    if (!isHls || el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; return; }
    import('hls.js').then(({ default: Hls }) => {
      if (hls.current?.src !== src) return;
      if (!Hls.isSupported()) { el.src = src; return; }
      const h = new Hls({ xhrSetup: (r) => { r.withCredentials = true; }, capLevelToPlayerSize: true });
      h.loadSource(src); h.attachMedia(el); hls.current = { src, destroy: () => h.destroy() };
    });
  });

  useEffect(() => {
    const el = vRef.current; if (!el) return;
    const m = music.current;
    if (!playing || done) { el.pause(); m?.pause(); return; }
    const step = steps[i]; let gone = false;
    // Chaque élément repart à vitesse normale, sans replay en cours (aussi après une pause ou « Recommencer »)
    replaying.current = false; setInReplay(false); el.playbackRate = 1;
    const tr = i > 0 && 'b' in steps[i - 1] ? (steps[i - 1] as { b: Block }).b.tr ?? 'cut' : 'cut';
    // Transition à chevauchement : l'élément suivant reste caché (on voit la dernière image du précédent) jusqu'à sa première image
    const lay = layer.current, ov = i > 0 && overlaps(tr);
    const enter = () => {
      if (lay) lay.style.opacity = '';
      const kf = IN[tr]; if (kf) layer.current?.animate(kf, { duration: 450, easing: tr === 'smoothleft' ? 'cubic-bezier(.6,0,.2,1)' : 'ease-out' });
      if (tr === 'fadeblack' || tr === 'fadewhite') { veil.current!.style.background = tr === 'fadeblack' ? '#000' : '#fff'; veil.current!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450 }); }
      if (tr === 'wave') wave.current?.animate([{ transform: 'translateX(-120%) skewX(-12deg)' }, { transform: 'translateX(120%) skewX(-12deg)' }], { duration: 650, easing: 'ease-in-out' });
    };
    if (m && st.music) { if (Math.abs(m.currentTime - (st.music.start + (starts[i] ?? 0))) > 0.6) m.currentTime = st.music.start + (starts[i] ?? 0); m.play().catch(() => {}); }
    if ('b' in step && step.b.sfx) { sfx.current?.pause(); sfx.current = new Audio(sfxUrl(step.b.sfx)); sfx.current.volume = 0.9; sfx.current.play().catch(() => {}); }
    let timer = 0;
    const b = 'b' in step ? step.b : null;
    if (b && (b.k === 'clip' || b.k === 'moment' || b.k === 'vid')) {
      const v = b.k === 'clip' ? videos.get(b.v) : undefined, mo = b.k === 'moment' ? moments.get(b.id) : undefined;
      const src = v ? mediaUrl(v.master) : mo ? mediaUrl(mo.key) : b.k === 'vid' ? mediaUrl(b.key) : '';
      if (!src) { timer = window.setTimeout(next, 600); return () => clearTimeout(timer); }
      setWait(true); if (ov && lay) lay.style.opacity = '0';
      el.muted = (b.k === 'clip' || b.k === 'vid') && b.snd === false || (!!st.music && st.matchSound === false);
      el.volume = st.music ? 0.45 : 1;
      attach(src, b.k === 'clip').then(() => {
        if (gone) return;
        let shown = false; const go = () => { if (shown || gone) return; shown = true; setWait(false); enter(); };
        el.addEventListener('seeked', go, { once: true }); window.setTimeout(go, 1500);
        el.currentTime = b.k === 'clip' || b.k === 'vid' ? b.s : 0; stopAt.current = b.k === 'clip' || b.k === 'vid' ? b.e : step.len;
        el.play().catch(() => {});
      });
      // Filet de sécurité : une source qui ne répond pas ne bloque pas l'aperçu
      timer = window.setTimeout(next, (step.len + 10) * 1000);
    } else {
      el.pause(); enter();
      timer = window.setTimeout(next, step.len * 1000);
    }
    return () => { gone = true; clearTimeout(timer); if (lay) lay.style.opacity = ''; };
  }, [i, run, playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (done) { music.current?.pause(); setPlaying(false); } }, [done]);

  /** Fin d'un passage avec replay : ses dernières secondes rejouées au ralenti (×0,5) ; false s'il n'y en a pas */
  const startReplay = (el: HTMLVideoElement) => {
    if (!b || (b.k !== 'clip' && b.k !== 'vid') || !b.replay || replaying.current || stopAt.current == null) return false;
    replaying.current = true; setInReplay(true); el.currentTime = Math.max(b.s, b.e - b.replay); el.playbackRate = 0.5; el.play().catch(() => {}); return true;
  };
  const restart = (k = 0) => { stopAt.current = null; setI(k); setRun((x) => x + 1); setPlaying(true); };
  const cur = steps[Math.min(i, steps.length - 1)];
  const b = cur && 'b' in cur ? cur.b : null;
  const showVideo = !done && !!b && (b.k === 'clip' || b.k === 'moment' || b.k === 'vid');
  const total = steps.reduce((a, x) => a + x.len, 0) || 1;
  // Plein écran : recadré à pos (gauche → droite) et py (haut → bas), agrandi de zf (même calcul qu'au montage)
  const full = ((b?.k === 'clip' && st.format === 'v') || b?.k === 'vid') && b.fit === 'full', zf = full ? b.zf ?? 1 : 1;
  const at = full ? `${(b.pos ?? 0.5) * 100}% ${(b.py ?? 0.5) * 100}%` : '50% 50%';
  const fit = full ? { objectFit: 'cover' as const, objectPosition: at, transformOrigin: at } : { objectFit: 'contain' as const };
  // Points de cadrage : le cadre suit l'action à chaque image (glissement fluide, comme au montage)
  const kb = full && b && (b.k === 'clip' || b.k === 'vid') && b.keys?.length ? b : null;
  useEffect(() => {
    if (!kb?.keys) return; let id = 0;
    const tick = () => { const el = vRef.current; if (el) el.style.objectPosition = el.style.transformOrigin = `${keyPos(kb.keys!, el.currentTime - kb.s) * 100}% ${(kb.py ?? 0.5) * 100}%`; id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [kb]);
  const zfx = b && (b.k === 'clip' || b.k === 'vid') && b.zoom != null && !inReplay && rel > b.zoom - 0.5 && rel < b.zoom + 1.6 ? 1.3 : 1;

  return (
    <div className="st-pv" role="dialog" aria-label={t('Aperçu')}>
      <div className="st-pv-top">
        <button className="btn ghost small" onClick={onClose}><Ico n="close" />{t('Fermer')}</button>
        <span className="muted st-pv-note">{t('Aperçu rapide : la vidéo finale sera plus fluide.')}</span>
      </div>
      <div className={`st-stage ${st.format}`}>
        <canvas ref={ghost} className="st-ghost" aria-hidden />
        <div ref={layer} className="st-layer">
          <video ref={vRef} playsInline crossOrigin="use-credentials" style={{ ...fit, visibility: showVideo ? 'visible' : 'hidden', transition: 'transform .25s linear',
            transform: zf * zfx > 1.001 ? `scale(${zf * zfx})` : 'none' }}
            onTimeUpdate={(e) => { const el = e.currentTarget;
              if (b && (b.k === 'clip' || b.k === 'vid') && !replaying.current) setRel(el.currentTime - b.s);
              // Replay au ralenti : à la fin du passage, ses dernières secondes rejouées à vitesse ×0,5
              if (stopAt.current != null && el.currentTime >= stopAt.current - 0.05 && startReplay(el)) return;
              if (stopAt.current != null && el.currentTime >= stopAt.current - 0.05) next(); }} onEnded={(e) => { const el = e.currentTarget;
              // Fin du fichier : ignorée si la vidéo a déjà été replacée (replay lancé juste avant) ou si l'élément a changé
              if (showVideo && stopAt.current != null && el.currentTime >= stopAt.current - 0.05 && !startReplay(el)) next(); }} />
          {!done && b && (b.k === 'clip' || b.k === 'vid') && (() => {
            const tx = inReplay ? undefined : (b.texts ?? []).find((x) => rel >= x.t && rel < x.t + (x.k === 'hit' ? 1.6 : 2.6));
            return <div className="fx-live" style={{ left: 0, width: '100%' }} aria-hidden>
              {tx && <div key={`${i}-${tx.t}${tx.w}`} className={`fx-t ${tx.k} ${tx.y}`}><span>{tx.w}</span></div>}
              {inReplay && <div className="fx-tag"><i />REPLAY</div>}</div>;
          })()}
          {!done && b?.k === 'photo' && <div key={`p${i}-${run}`} className="st-pphoto" style={{ backgroundImage: `url(${mediaUrl(b.key)})` }}>
            <img src={mediaUrl(b.key)} alt="" className={`st-move-${b.m ?? 'in'}`} style={{ animationDuration: `${b.d}s` }} /></div>}
          {!done && b?.k === 'text' && <div key={`t${i}-${run}`} className={`st-tprev st-ptext ${b.st} ${b.bg}`}><span>{b.t}</span></div>}
          {!done && cur && 'end' in cur && (() => { const e = st.end ?? { t: st.title, st: 'impact' as const, bg: 'black' as const };
            return <div key={`e${run}`} className={`st-tprev st-ptext st-endprev ${e.st} ${e.bg}`}>{e.t.trim() && <span>{e.t}</span>}<EndLogo bg={e.bg} solo={!e.t.trim()} /></div>; })()}
          {done && <div className="st-pend"><button className="btn volt" onClick={() => restart()}><Ico n="play" />{t('Revoir')}</button></div>}
        </div>
        <div ref={veil} className="st-veil" aria-hidden />
        <div ref={wave} className="st-pwave" aria-hidden />
        {wait && playing && !done && <span className="st-pwait" aria-hidden />}
      </div>
      <div className="st-pbar" role="group" aria-label={t('Éléments')}>
        {steps.map((x, k) => <button key={k} className={`st-pseg${k < i ? ' past' : k === i ? ' on' : ''}`} style={{ flexGrow: x.len / total }} onClick={() => restart(k)} aria-label={t('Élément {n}', { n: k + 1 })} />)}
      </div>
      <div className="st-pctrl">
        <button className="icon-btn" onClick={() => restart()} aria-label={t('Recommencer')}><Ico n="chevLeft" /></button>
        <button className="btn volt st-pplay" onClick={() => (done ? restart() : setPlaying((p) => !p))} aria-label={playing ? t('Pause') : t('Lecture')}><Ico n={playing && !done ? 'pause' : 'play'} /></button>
        <span className="st-pnum">{Math.min(i + 1, steps.length)}/{steps.length}</span>
      </div>
      {st.music && !st.music.audio && <p className="muted" style={{ textAlign: 'center', fontSize: 12.5, margin: '6px 0 0' }}>{t('La musique n’est pas jouée dans l’aperçu : choisis-la à nouveau pour l’entendre.')}</p>}
    </div>
  );
}

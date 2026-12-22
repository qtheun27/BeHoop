// Studio : aperçu du montage dans l'appli, avant le rendu. Mêmes enchaînements que la vidéo finale :
// deux lecteurs qui se chevauchent pendant chaque transition (TR_LEN), cadrage, effets, bruitages, carte de fin.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { mediaUrl } from '../lib/api';
import { keyPos } from '../lib/autoframe';
import { EndLogo } from '../ui/EndLogo';
import { timeline, blockLen, overlaps, STUDIO_END, TR_LEN, type Block, type Studio, type TrId } from '../../../shared/studio';
import type { SrcMoment, SrcVideo } from './Studio';

type Step = { b: Block; len: number } | { end: true; len: number };
const sfxUrl = (id: string) => `${import.meta.env.BASE_URL}sfx/${id}.m4a`;

/** Entrée de l'élément suivant (par-dessus le précédent qui continue), selon la transition : comme la vidéo finale */
const IN: Partial<Record<TrId, Keyframe[]>> = {
  fade: [{ opacity: 0 }, { opacity: 1 }], dissolve: [{ opacity: 0, filter: 'contrast(2)' }, { opacity: 1, filter: 'none' }],
  pixelize: [{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'none' }], hblur: [{ opacity: 0, filter: 'blur(10px)', transform: 'scaleX(1.2)' }, { opacity: 1, filter: 'none', transform: 'none' }],
  slideleft: [{ transform: 'translateX(100%)' }, { transform: 'none' }], smoothleft: [{ transform: 'translateX(100%)' }, { transform: 'none' }],
  slideright: [{ transform: 'translateX(-100%)' }, { transform: 'none' }], slideup: [{ transform: 'translateY(100%)' }, { transform: 'none' }],
  wipeleft: [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }], circleopen: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(80% at 50% 50%)' }],
  radial: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(80% at 50% 50%)' }], zoomin: [{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'none' }],
  diagtl: [{ clipPath: 'polygon(0 0, 0 0, 0 0)' }, { clipPath: 'polygon(0 0, 220% 0, 0 220%)' }], horzopen: [{ clipPath: 'inset(50% 0 50% 0)' }, { clipPath: 'inset(0 0 0 0)' }],
  squeezeh: [{ transform: 'scaleX(0)' }, { transform: 'none' }],
  // Fondu au noir / flash blanc : l'image suivante apparaît au milieu, sous le voile
  fadeblack: [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }],
  fadewhite: [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }],
};
/** Sortie de l'élément précédent pendant les glissements (les deux images bougent ensemble) */
const OUT: Partial<Record<TrId, Keyframe[]>> = {
  slideleft: [{ transform: 'none' }, { transform: 'translateX(-100%)' }], smoothleft: [{ transform: 'none' }, { transform: 'translateX(-100%)' }],
  slideright: [{ transform: 'none' }, { transform: 'translateX(100%)' }], slideup: [{ transform: 'none' }, { transform: 'translateY(-100%)' }],
};

/** État d'un des deux lecteurs : élément chargé (idx), en cours (live), prêt (première image), replay en cours */
type Info = { idx: number | null; live: boolean; start: number; ready: Promise<void>; isReady: boolean; replaying: boolean; fired: boolean; broken: boolean; src: string; hls: { destroy(): void } | null };
const mk = (): Info => ({ idx: null, live: false, start: 0, ready: Promise.resolve(), isReady: true, replaying: false, fired: false, broken: false, src: '', hls: null });
type Slot = { idx: number | null; live: boolean; n: number };

export default function Preview({ st, videos, moments, onClose }: { st: Studio; videos: Map<string, SrcVideo>; moments: Map<string, SrcMoment>; onClose: () => void }) {
  const steps: Step[] = useMemo(() => {
    const ml = (id: string) => moments.get(id)?.net ?? 4;
    const l: Step[] = st.items.filter((b) => b.k !== 'note').map((b) => ({ b, len: Math.max(0.5, blockLen(b, ml)) }));
    if (st.endCard !== false && l.length) l.push({ end: true, len: STUDIO_END });
    return l;
  }, [st, moments]);
  const starts = useMemo(() => timeline(st.items.filter((b) => b.k !== 'note'), (id) => moments.get(id)?.net ?? 4, st.endCard !== false).starts, [st, moments]);
  const [slots, setSlots] = useState<Slot[]>([{ idx: null, live: false, n: 0 }, { idx: null, live: false, n: 0 }]);
  const [top, setTop] = useState(0), [i, setI] = useState(0), [playing, setPlaying] = useState(true), [wait, setWait] = useState(true), [done, setDone] = useState(false);
  // Temps dans le passage (textes, zoom) et replay en cours, par lecteur
  const [rels, setRels] = useState([0, 0]), [tags, setTags] = useState([false, false]);
  const v0 = useRef<HTMLVideoElement>(null), v1 = useRef<HTMLVideoElement>(null), l0 = useRef<HTMLDivElement>(null), l1 = useRef<HTMLDivElement>(null);
  const vids = [v0, v1], lays = [l0, l1];
  const veil = useRef<HTMLDivElement>(null), wave = useRef<HTMLDivElement>(null);
  const info = useRef<Info[]>([mk(), mk()]), relsRef = useRef([0, 0]);
  // Horloge de l'aperçu (s) : avance seulement en lecture ; gen : invalide les enchaînements en cours après « Recommencer »
  const clock = useRef(0), run = useRef(false), waiting = useRef(false), gen = useRef(0), nSlot = useRef(0), anims = useRef<Animation[]>([]);
  const music = useRef<HTMLAudioElement | null>(null), sfx = useRef<HTMLAudioElement | null>(null);

  const blockAt = (idx: number | null) => { const s = idx != null ? steps[idx] : null; return s && 'b' in s ? s.b : null; };
  const isMedia = (b: Block | null) => !!b && (b.k === 'clip' || b.k === 'vid' || b.k === 'moment');
  const range = (idx: number) => { const b = blockAt(idx)!; return b.k === 'clip' || b.k === 'vid' ? { a: b.s, z: b.e } : { a: 0, z: steps[idx].len }; };
  const setSlot = (k: number, p: Partial<Slot>) => setSlots((s) => s.map((x, j) => (j === k ? { ...x, ...p } : x)));
  const play = (el: HTMLVideoElement) => el.play().catch(() => { el.muted = true; el.play().catch(() => {}); }); // lecture refusée avec le son : sans le son
  const track = (a: Animation) => { anims.current.push(a); a.finished.catch(() => {}).finally(() => { anims.current = anims.current.filter((x) => x !== a); }); if (!run.current) a.pause(); return a; };

  // Musique (si le lien d'écoute est connu)
  useEffect(() => {
    if (!st.music?.audio) return;
    const a = new Audio(st.music.audio); a.volume = 0.8; music.current = a;
    return () => { a.pause(); music.current = null; };
  }, [st.music?.audio]);

  // Source vidéo d'un lecteur : HLS des matchs (hls.js si le navigateur ne le lit pas seul), mp4 des Moments et des vidéos de l'appareil
  const attach = (k: number, src: string, isHls: boolean) => new Promise<void>((ok) => {
    const el = vids[k].current!, inf = info.current[k];
    if (inf.src === src && el.readyState >= 1) { ok(); return; }
    inf.hls?.destroy(); inf.hls = null; inf.src = src;
    el.addEventListener('loadedmetadata', () => ok(), { once: true });
    if (!isHls || el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; return; }
    import('hls.js').then(({ default: Hls }) => {
      if (inf.src !== src) return;
      if (!Hls.isSupported()) { el.src = src; return; }
      const h = new Hls({ xhrSetup: (r) => { r.withCredentials = true; }, capLevelToPlayerSize: true });
      h.loadSource(src); h.attachMedia(el); inf.hls = { destroy: () => h.destroy() };
    });
  });

  /** Prépare l'élément idx dans le lecteur k (vidéo chargée et placée au début, en pause, cachée) */
  const load = (k: number, idx: number) => {
    const inf = info.current[k], b = blockAt(idx), el = vids[k].current!;
    Object.assign(inf, { idx, live: false, replaying: false, fired: false, broken: false });
    setSlot(k, { idx, live: false, n: ++nSlot.current }); relsRef.current[k] = 0;
    setTags((x) => x.map((y, j) => (j === k ? false : y)));
    if (!b || !isMedia(b)) { inf.ready = Promise.resolve(); inf.isReady = true; return; }
    const v = b.k === 'clip' ? videos.get(b.v) : undefined, mo = b.k === 'moment' ? moments.get(b.id) : undefined;
    const src = v ? mediaUrl(v.master) : mo ? mediaUrl(mo.key) : b.k === 'vid' ? mediaUrl(b.key) : '';
    if (!src) { inf.broken = true; inf.ready = Promise.resolve(); inf.isReady = true; return; }
    el.pause(); el.playbackRate = 1;
    el.muted = ((b.k === 'clip' || b.k === 'vid') && b.snd === false) || (!!st.music && st.matchSound === false);
    el.volume = st.music ? 0.45 : 1;
    inf.isReady = false;
    const g = gen.current, at = range(idx).a;
    inf.ready = attach(k, src, b.k === 'clip').then(() => new Promise<void>((ok) => {
      if (Math.abs(el.currentTime - at) < 0.02 && el.readyState >= 2) { ok(); return; }
      let d = false; const f = () => { if (!d) { d = true; ok(); } };
      el.addEventListener('seeked', f, { once: true }); setTimeout(f, 4000); el.currentTime = at;
    })).then(() => { if (gen.current === g && info.current[k].idx === idx) inf.isReady = true; });
  };

  /** Lance l'élément préparé dans le lecteur k */
  const begin = (k: number) => {
    const inf = info.current[k], idx = inf.idx!, b = blockAt(idx);
    inf.live = true; inf.start = clock.current; setSlot(k, { live: true }); setI(idx);
    if (isMedia(b) && !inf.broken && run.current) play(vids[k].current!);
    if (b?.sfx) { sfx.current?.pause(); sfx.current = new Audio(sfxUrl(b.sfx)); sfx.current.volume = 0.9; if (run.current) sfx.current.play().catch(() => {}); }
    const m = music.current;
    if (m && st.music) { const want = st.music.start + (starts[idx] ?? 0); if (Math.abs(m.currentTime - want) > 0.6) m.currentTime = want; if (run.current) m.play().catch(() => {}); }
  };
  const retire = (k: number) => { const inf = info.current[k]; vids[k].current?.pause(); Object.assign(inf, { idx: null, live: false, replaying: false }); setSlot(k, { idx: null, live: false }); };

  /** Fin (ou début de la transition de sortie) de l'élément du lecteur k : enchaîne sur le suivant dans l'autre lecteur */
  const advance = async (k: number) => {
    const g = gen.current, idx = info.current[k].idx!, nx = idx + 1;
    if (nx >= steps.length) { setDone(true); setI(steps.length); music.current?.pause(); return; }
    const o = 1 - k, oi = info.current[o];
    if (oi.idx !== nx) load(o, nx);
    if (!oi.isReady) { waiting.current = true; setWait(true); vids[k].current?.pause(); await oi.ready; if (gen.current !== g) return; waiting.current = false; setWait(false); if (run.current && info.current[k].live && isMedia(blockAt(idx))) play(vids[k].current!); }
    const tr = blockAt(idx)?.tr ?? 'cut';
    begin(o); setTop(o);
    const ms = TR_LEN * 1000;
    if (overlaps(tr)) {
      const fx = [track(lays[o].current!.animate(IN[tr] ?? IN.fade!, { duration: ms, easing: tr === 'smoothleft' ? 'cubic-bezier(.6,0,.2,1)' : 'ease-in-out' }))];
      if (OUT[tr]) fx.push(track(lays[k].current!.animate(OUT[tr]!, { duration: ms, easing: tr === 'smoothleft' ? 'cubic-bezier(.6,0,.2,1)' : 'ease-in-out' })));
      if (tr === 'fadeblack' || tr === 'fadewhite') { veil.current!.style.background = tr === 'fadeblack' ? '#000' : '#fff'; fx.push(track(veil.current!.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { duration: ms }))); }
      await Promise.all(fx.map((a) => a.finished.catch(() => {})));
      if (gen.current !== g) return;
    } else if (tr === 'wave') track(wave.current!.animate([{ transform: 'translateX(-130%) skewX(-12deg)' }, { transform: 'translateX(130%) skewX(-12deg)' }], { duration: 650, easing: 'ease-in-out' }));
    retire(k);
    if (nx + 1 < steps.length) load(k, nx + 1);
  };

  /** Replay au ralenti : à la fin du passage, ses dernières secondes rejouées à vitesse ×0,5 */
  const startReplay = (k: number, b: Extract<Block, { k: 'clip' | 'vid' }>) => {
    const el = vids[k].current!, inf = info.current[k];
    inf.replaying = true; setTags((x) => x.map((y, j) => (j === k ? true : y)));
    el.currentTime = Math.max(b.s, b.e - (b.replay ?? 0)); el.playbackRate = 0.5; if (run.current) play(el);
  };

  // Boucle d'image : horloge, cadrage qui suit les points, fin de chaque élément (en avance de la durée de la transition)
  useEffect(() => {
    let id = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      if (run.current && !waiting.current) clock.current += dt;
      for (const k of [0, 1]) {
        const inf = info.current[k]; if (!inf.live || inf.idx == null || inf.fired) continue;
        const idx = inf.idx, step = steps[idx], b = blockAt(idx), el = vids[k].current!;
        const lead = idx + 1 < steps.length && overlaps(b?.tr) ? TR_LEN : 0;
        if (b && isMedia(b) && !inf.broken) {
          const { a, z } = range(idx), m = el.currentTime;
          if ((b.k === 'clip' || b.k === 'vid') && b.keys?.length && el.style.objectFit === 'cover') el.style.objectPosition = el.style.transformOrigin = `${keyPos(b.keys, m - b.s) * 100}% ${(b.py ?? 0.5) * 100}%`;
          if (!inf.replaying && Math.abs(m - a - relsRef.current[k]) >= 0.1) { relsRef.current[k] = m - a; setRels([...relsRef.current]); }
          const rp = (b.k === 'clip' || b.k === 'vid') && b.replay ? b : null;
          if (rp && !inf.replaying && m >= z - 0.03) { startReplay(k, rp); continue; }
          const rate = inf.replaying ? 0.5 : 1, final = !rp || inf.replaying;
          if ((final && m >= z - lead * rate - 0.02) || el.ended || clock.current - inf.start > step.len + 10) { inf.fired = true; void advance(k); }
        } else if (clock.current - inf.start >= step.len - lead) { inf.fired = true; void advance(k); }
      }
      // L'élément qui sort s'arrête sur sa dernière image (fin du chevauchement)
      for (const k of [0, 1]) { const inf = info.current[k], b = blockAt(inf.idx); if (inf.fired && inf.live && b && isMedia(b) && !vids[k].current!.paused && vids[k].current!.currentTime >= range(inf.idx!).z) vids[k].current!.pause(); }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [steps]); // eslint-disable-line react-hooks/exhaustive-deps

  /** (Re)commence la lecture à l'élément k0 */
  const restart = (k0 = 0) => {
    const g = ++gen.current;
    anims.current.forEach((a) => a.cancel()); anims.current = [];
    retire(0); retire(1); setTop(0); setDone(false); setPlaying(true); run.current = true;
    waiting.current = true; setWait(true); clock.current = 0;
    if (!steps.length) return;
    load(0, k0);
    void info.current[0].ready.then(() => {
      if (gen.current !== g) return;
      waiting.current = false; setWait(false); begin(0);
      if (k0 + 1 < steps.length) load(1, k0 + 1);
    });
  };
  useEffect(() => { restart(0); const inf = info.current; return () => { gen.current++; inf.forEach((x) => x.hls?.destroy()); sfx.current?.pause(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pause / lecture : vidéos en cours, transitions, musique
  useEffect(() => {
    run.current = playing && !done;
    for (const k of [0, 1]) { const inf = info.current[k], el = vids[k].current; if (!el || !inf.live || !isMedia(blockAt(inf.idx)) || inf.broken) continue; if (run.current && !(inf.fired && el.currentTime >= range(inf.idx!).z)) play(el); else el.pause(); }
    anims.current.forEach((a) => (run.current ? a.play() : a.pause()));
    if (run.current) music.current?.play().catch(() => {}); else music.current?.pause();
  }, [playing, done]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = steps.reduce((a, x) => a + x.len, 0) || 1;
  const end = st.end ?? { t: st.title, st: 'impact' as const, bg: 'black' as const };
  return (
    <div className="st-pv" role="dialog" aria-label={t('Aperçu')}>
      <div className="st-pv-top">
        <button className="btn ghost small" onClick={onClose}><Ico n="close" />{t('Fermer')}</button>
        <span className="muted st-pv-note">{t('Aperçu rapide : la vidéo finale sera plus fluide.')}</span>
      </div>
      <div className={`st-stage ${st.format}${playing && !done ? '' : ' paused'}`} style={{ '--w1': st.wave?.[0] ?? '#f26a1b', '--w2': st.wave?.[1] ?? '#3d8fdb' } as React.CSSProperties}>
        {[0, 1].map((k) => {
          const sl = slots[k], step = sl.idx != null ? steps[sl.idx] : null, b = blockAt(sl.idx), rel = rels[k], inReplay = tags[k];
          // Plein écran : recadré à pos (gauche → droite) et py (haut → bas), agrandi de zf (même calcul qu'au montage)
          const full = !!b && ((b.k === 'clip' && st.format === 'v') || b.k === 'vid') && b.fit === 'full';
          const zf = full && (b.k === 'clip' || b.k === 'vid') ? b.zf ?? 1 : 1;
          // Lumière et couleurs réglées au montage (vidéo de l'appareil, ou match d'avant ce réglage) : effet approché ici
          const graded = !!b && (b.k === 'vid' || (b.k === 'clip' && !videos.get(b.v)?.look));
          const at = full && (b.k === 'clip' || b.k === 'vid') ? `${(b.pos ?? 0.5) * 100}% ${(b.py ?? 0.5) * 100}%` : '50% 50%';
          const zfx = b && (b.k === 'clip' || b.k === 'vid') && b.zoom != null && !inReplay && rel > b.zoom - 0.5 && rel < b.zoom + 1.6 ? 1.3 : 1;
          const tx = b && (b.k === 'clip' || b.k === 'vid') && !inReplay ? (b.texts ?? []).find((x) => rel >= x.t && rel < x.t + (x.k === 'hit' ? 1.6 : 2.6)) : undefined;
          return (
            <div key={k} ref={lays[k]} className="st-layer" style={{ zIndex: top === k ? 2 : 1, visibility: sl.live ? 'visible' : 'hidden' }}>
              <video ref={vids[k]} playsInline crossOrigin="use-credentials" style={{ objectFit: full ? 'cover' : 'contain', objectPosition: at, transformOrigin: at, visibility: isMedia(b) ? 'visible' : 'hidden',
                filter: graded ? 'saturate(1.18) contrast(1.05) brightness(1.03)' : undefined, transition: 'transform .25s linear', transform: zf * zfx > 1.001 ? `scale(${zf * zfx})` : 'none' }} />
              {sl.live && b && (b.k === 'clip' || b.k === 'vid') && <div className="fx-live" style={{ left: 0, width: '100%' }} aria-hidden>
                {tx && <div key={`${sl.n}-${tx.t}${tx.w}`} className={`fx-t ${tx.k} ${tx.y}`}><span>{tx.w}</span></div>}
                {inReplay && <div className="fx-tag"><i />REPLAY</div>}</div>}
              {sl.live && b?.k === 'photo' && <div key={`p${sl.n}`} className="st-pphoto" style={{ backgroundImage: `url(${mediaUrl(b.key)})` }}>
                <img src={mediaUrl(b.key)} alt="" className={`st-move-${b.m ?? 'in'}`} style={{ animationDuration: `${b.d}s` }} /></div>}
              {sl.live && b?.k === 'text' && <div key={`t${sl.n}`} className={`st-tprev st-ptext ${b.st} ${b.bg}`}><span>{b.t}</span></div>}
              {sl.live && step && 'end' in step && <div key={`e${sl.n}`} className={`st-tprev st-ptext st-endprev ${end.st} ${end.bg}`}>{end.t.trim() && <span>{end.t}</span>}<EndLogo bg={end.bg} solo={!end.t.trim()} /></div>}
            </div>);
        })}
        {done && <div className="st-pend" style={{ zIndex: 3 }}><button className="btn volt" onClick={() => restart()}><Ico n="play" />{t('Revoir')}</button></div>}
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

// Studio : régler un passage (match ou vidéo de l'appareil) en quatre onglets : Couper, Cadrer, Effets, Son.
// Couper et Cadrer montrent la vidéo d'origine (on peut chercher hors du passage) ; Effets et Son montrent le montage.
import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent as PE, type ReactNode } from 'react';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { haptic } from '../lib/util';
import { mediaUrl } from '../lib/api';
import { useSession } from '../lib/session';
import { followAction, trackPlayer, keyPos, type Key } from '../lib/autoframe';
import { CLIP_MIN, CLIP_MAX, FX_WORDS, SLOW_SRC, fmtTime, parseTime, passLen, retime, toOut, toSrc, type ClipScore, type BClip, type BVid, type ClipText } from '../../../shared/studio';
import { secs, SfxPick, type SrcVideo } from './studioLib';
import type { StageCtl } from './StudioPreview';

export type PassTab = 'cut' | 'frame' | 'fx' | 'snd';
export const PASS_TABS: [PassTab, string][] = [['cut', 'Couper'], ['frame', 'Cadrer'], ['fx', 'Effets'], ['snd', 'Son']];
type Pass = BClip | BVid;
export interface SrcCtl { toggle(): void; pause(): void }
const C = 16 / 9, r1 = (x: number) => Math.round(x * 10) / 10, clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const TEXT_LEN = { hit: 1.6, free: 2.6 } as const;

export function Passage({ b, v, format, start, now, tab, setTab, set, head, foot, stage, ctl, onTime, onPlaying }: { b: Pass; v?: SrcVideo; format: 'v' | 'h'; /** début du passage dans le montage */ start: number; /** tête de lecture du montage */ now: number;
  tab: PassTab; setTab: (x: PassTab) => void; set: (f: (b: Pass) => Pass, tag?: string) => void; head: ReactNode; foot: ReactNode;
  stage: MutableRefObject<StageCtl | null>; ctl: MutableRefObject<SrcCtl | null>; onTime: (t: number) => void; onPlaying: (p: boolean) => void }) {
  const s0 = useSession(), ref = useRef<HTMLVideoElement>(null);
  const url = b.k === 'vid' ? mediaUrl(b.key) : undefined, len = b.e - b.s;
  const [dur0, setDur0] = useState(v?.duration || (b.k === 'vid' ? b.n : 0) || 0);
  const [ar, setAr] = useState(C), [cur0, setCur] = useState(() => b.s + toSrc(b, clamp(now - start, 0, passLen(b)))), [playing, setPlaying] = useState(false);
  const stopAt = useRef<number | null>(null), bRef = useRef(b); bRef.current = b;
  const view = tab === 'cut' || tab === 'frame', used = useRef(false); if (view) used.current = true;
  const cur = view ? cur0 : b.s + toSrc(b, clamp(now - start, 0, passLen(b))), curRef = useRef(cur); curRef.current = cur;
  const [scan, setScan] = useState<number | null>(null), [pick, setPick] = useState(false), [selKey, setSelKey] = useState<number | null>(null);
  const [txtY, setTxtY] = useState<ClipText['y']>('mid'), [free, setFree] = useState('');

  // Vidéo d'origine chargée seulement quand on en a besoin
  const on = used.current, src = url ?? mediaUrl(v?.master ?? '');
  useEffect(() => {
    if (!on || (!url && !v)) return;
    const el = ref.current!; let h: { destroy(): void } | null = null, gone = false;
    el.crossOrigin = src.startsWith('blob:') ? null : 'use-credentials';
    const go = () => { el.currentTime = curRef.current; };
    if (url || el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; el.addEventListener('loadedmetadata', go, { once: true }); }
    else import('hls.js').then(({ default: Hls }) => { if (gone || !Hls.isSupported()) return;
      const x = new Hls({ xhrSetup: (r) => { r.withCredentials = true; }, startPosition: curRef.current, capLevelToPlayerSize: true }); x.loadSource(src); x.attachMedia(el); h = x; });
    return () => { gone = true; h?.destroy(); };
  }, [src, on]); // eslint-disable-line react-hooks/exhaustive-deps
  // D'une vue à l'autre : même instant, l'autre lecteur s'arrête
  const was = useRef(view);
  useEffect(() => {
    if (was.current === view) return; was.current = view;
    if (view) { stage.current?.pause(); const x = b.s + toSrc(b, clamp(now - start, 0, passLen(b))); setCur(x); if (ref.current) ref.current.currentTime = x; }
    else { ref.current?.pause(); stage.current?.seek(start + toOut(b, clamp(cur0 - b.s, 0, Math.max(0, len - 0.05)))); }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const seek = (x: number) => {
    if (!view) { stage.current?.pause(); stage.current?.seek(start + toOut(bRef.current, clamp(x - bRef.current.s, 0, Math.max(0, len - 0.05)))); return; }
    const z = clamp(x, 0, dur0 || 1e6); if (ref.current) ref.current.currentTime = z; setCur(z); report(z);
  };
  const report = (x: number) => { const p = bRef.current; if (x >= p.s - 0.05 && x <= p.e + 0.05) onTime(start + toOut(p, clamp(x - p.s, 0, p.e - p.s))); };
  const pause = () => { ref.current?.pause(); stopAt.current = null; if (!view) stage.current?.pause(); };
  const play = (from?: number) => { const el = ref.current; if (!el) return; const p = bRef.current; if (from != null) el.currentTime = from;
    const at = from ?? el.currentTime; stopAt.current = at >= p.s - 0.1 && at < p.e - 0.1 ? p.e : null; el.play().catch(() => {}); };
  ctl.current = view ? { toggle: () => { const el = ref.current, p = bRef.current; if (!el) return; if (!el.paused) pause(); else play(Math.abs(el.currentTime - p.e) < 0.15 ? p.s : undefined); }, pause } : null;
  useEffect(() => () => { ctl.current = null; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view) onPlaying(playing); }, [playing, view]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Couper
  const cutTo = (s: number, e: number, tag?: string, base = bRef.current) => set((x) => ({ ...retime(base, Math.round(s * 100) / 100, Math.round(e * 100) / 100), tr: x.tr }) as Pass, tag);
  const setStart = (x: number) => { const a = clamp(r1(x), 0, Math.max(0, (dur0 || 1e6) - CLIP_MIN)); let e = b.e; if (e - a < CLIP_MIN || e - a > CLIP_MAX) e = Math.min(a + 5, dur0 || a + 5); haptic(); cutTo(a, e); };
  const setEnd = (x: number) => { const e = r1(dur0 ? Math.min(x, dur0) : x); if (e - b.s < CLIP_MIN || e - b.s > CLIP_MAX) { s0.toast(t('Un passage dure de {a} à {b} secondes.', { a: CLIP_MIN, b: CLIP_MAX })); return false; } haptic(); cutTo(b.s, e); return true; };
  // Fenêtre visible autour du passage : on tire ses bords, ou on glisse le passage entier
  const around = (x: Pass) => { const p = Math.max(4, (x.e - x.s) * 0.6), a = Math.max(0, x.s - p); return [a, Math.min(dur0 || 1e6, x.e + p)] as const; };
  const [win, setWin] = useState(() => around(b)), drag = useRef<{ m: 'l' | 'r' | 'all' | 'seek'; x: number; w: number; b: Pass; tag: string } | null>(null);
  useEffect(() => { if (!drag.current) setWin(around(b)); }, [b.s, b.e, dur0]); // eslint-disable-line react-hooks/exhaustive-deps
  const wl = Math.max(0.1, win[1] - win[0]), at = (x: number) => `${clamp(((x - win[0]) / wl) * 100, 0, 100)}%`;
  const down = (m: 'l' | 'r' | 'all' | 'seek') => (ev: PE<HTMLElement>) => { ev.stopPropagation(); ev.preventDefault(); pause();
    const box = (ev.currentTarget.closest('.clip-track') as HTMLElement).getBoundingClientRect(); ev.currentTarget.setPointerCapture(ev.pointerId);
    drag.current = { m, x: ev.clientX, w: box.width, b, tag: `drag${Date.now()}` }; if (m === 'seek') seek(win[0] + ((ev.clientX - box.left) / box.width) * wl); };
  const moveD = (ev: PE<HTMLElement>) => { const d = drag.current; if (!d) return; const dt = ((ev.clientX - d.x) / d.w) * wl, max = dur0 || 1e6;
    if (d.m === 'l') { const s = clamp(d.b.s + dt, Math.max(0, d.b.e - CLIP_MAX), d.b.e - CLIP_MIN); cutTo(s, d.b.e, d.tag, d.b); peek(s); }
    else if (d.m === 'r') { const e = clamp(d.b.e + dt, d.b.s + CLIP_MIN, Math.min(max, d.b.s + CLIP_MAX)); cutTo(d.b.s, e, d.tag, d.b); peek(e - 0.04); }
    else if (d.m === 'all') { const s = clamp(d.b.s + dt, 0, max - (d.b.e - d.b.s)); if (Math.abs(dt) > 0.05) { cutTo(s, s + d.b.e - d.b.s, d.tag, d.b); peek(s); } }
    else { const box = (ev.currentTarget as HTMLElement).getBoundingClientRect(); seek(win[0] + clamp((ev.clientX - box.left) / box.width, 0, 1) * wl); } };
  const lastPeek = useRef(0), peek = (x: number) => { setCur(x); const n = performance.now(); if (n - lastPeek.current > 90 && ref.current) { lastPeek.current = n; ref.current.currentTime = x; } };
  const up = () => { const d = drag.current; drag.current = null; if (!d) return; setWin(around(bRef.current)); if (d.m !== 'seek' && ref.current) ref.current.currentTime = d.m === 'r' ? bRef.current.e - 0.04 : bRef.current.s; };
  const hl = v?.highlights ?? [], nextHl = hl.filter((h) => h.a > cur + 0.5).sort((x, y) => x.a - y.a)[0], prevHl = hl.filter((h) => h.a < cur - 0.5).sort((x, y) => y.a - x.a)[0];

  // ---- Cadrer (mêmes calculs qu'au montage)
  const fit = b.fit ?? 'fit', zf = b.zf ?? 1, py = b.py ?? 0.5, pos = b.pos ?? 0.5, keys: Key[] = b.keys ?? [];
  const O = format === 'v' ? 9 / 16 : C, can = format === 'v' || !!url, full = fit === 'full' && can, z = full ? zf : 1;
  const cwF = Math.min(1, O / ar) / z, chF = Math.min(1, ar / O) / z, cropW = cwF * 100, slide = full && cwF < 0.99, slideY = full && chF < 0.99;
  const vw = ar >= C ? 100 : (ar / C) * 100, vh = ar >= C ? (C / ar) * 100 : 100, vx = (100 - vw) / 2, vy = (100 - vh) / 2;
  const rel = Math.floor(clamp(cur - b.s, 0, len) * 10 + 1e-6) / 10, inside = cur >= b.s - 0.05 && cur <= b.e + 0.05;
  const shown = keys.length ? keyPos(keys, clamp(cur - b.s, 0, len)) : pos;
  const upsert = (p: number) => set((x) => { const k = x.keys ?? [], nr = k.find((y) => Math.abs(y.t - rel) < 0.4), ks = [...k.filter((y) => y !== nr), { t: nr?.t ?? rel, pos: p }].sort((x1, y1) => x1.t - y1.t).slice(0, 30); return { ...x, pos: ks[0].pos, keys: ks }; }, 'frame');
  const auto = async (f: (el: HTMLVideoElement) => Promise<Key[]>, done: string) => {
    const el = ref.current; if (!el || scan != null) return;
    pause(); haptic(); setScan(0);
    try { const k = await f(el); if (k.length) { set((x) => ({ ...x, keys: k.slice(0, 30), pos: k[0].pos })); s0.toast(done); } }
    catch { s0.toast(t('Analyse impossible sur cet appareil : place les points à la main.')); }
    finally { setScan(null); seek(b.s); }
  };
  const fd = useRef<{ r: DOMRect; x0: number; y0: number; moved?: boolean } | null>(null);
  const inImg = (r: DOMRect, x: number, y: number) => ({ fx: clamp((((x - r.left) / r.width) * 100 - vx) / vw, 0, 1), fy: clamp((((y - r.top) / r.height) * 100 - vy) / vh, 0, 1) });
  const r2 = (x: number) => Math.round(clamp(x, 0, 1) * 100) / 100;
  const frameAt = (x: number, y: number, r: DOMRect) => { const { fx, fy } = inImg(r, x, y);
    if (slide) upsert(r2((fx - cwF / 2) / (1 - cwF)));
    if (slideY) set((q) => ({ ...q, py: r2((fy - chF / 2) / (1 - chF)) }), 'frame'); };
  const touchDown = (ev: PE<HTMLDivElement>) => {
    ev.preventDefault(); if (scan != null) return; const r = ev.currentTarget.getBoundingClientRect();
    if (!inside) { seek(b.s); return; }
    if (pick) { setPick(false); const { fx, fy } = inImg(r, ev.clientX, ev.clientY);
      auto((el) => trackPlayer(el, b.s, b.e, fx, fy, cropW, setScan), t('Joueur suivi : vérifie avec la lecture, corrige si besoin.')); return; }
    pause(); haptic(); ev.currentTarget.setPointerCapture(ev.pointerId); fd.current = { r, x0: ev.clientX, y0: ev.clientY }; frameAt(ev.clientX, ev.clientY, r);
  };
  const touchMove = (ev: PE) => { const d = fd.current; if (!d) return; if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 4) return; d.moved = true; frameAt(ev.clientX, ev.clientY, d.r); };
  const box: CSSProperties = slide || slideY ? { left: `${vx + shown * (1 - cwF) * vw}%`, width: `${cwF * vw}%`, top: `${vy + py * (1 - chF) * vh}%`, height: `${chF * vh}%` } : { left: 0, width: '100%', top: 0, height: '100%' };

  // ---- Effets
  const texts = b.texts ?? [], replay = b.replay ?? 0, zoom = b.zoom;
  const addText = (w: string, k: ClipText['k']) => { haptic(); const T = Math.min(rel, r1(len) - 0.1); set((x) => ({ ...x, texts: [...(x.texts ?? []).filter((y) => Math.abs(y.t - T) > 0.05), { t: T, w, k, y: txtY }].sort((p, q) => p.t - q.t).slice(0, 8) })); };
  const here = () => Math.max(0, Math.min(rel, r1(len) - 0.1)), see = (r: number) => stage.current?.seek(start + Math.max(0, toOut(b, r) - 1), true);
  /** Effet posé à un instant du passage : « ici », puis voir ou retirer */
  const spot = (title: string, hint: string, at: number | undefined, add: string, put: (r: number) => void, clear: () => void, ok = true) => <>
    <div className="fx-sec"><b>{title}</b><span className="muted">{at != null ? t('À {t} dans le passage', { t: fmtTime(at) }) : hint}</span></div>
    <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
      <button className={`btn small${at != null ? ' secondary' : ''}`} disabled={!ok} onClick={() => { haptic(); put(here()); }}>{at == null && <Ico n="plus" />}{at != null ? t('Déplacer ici') : add}</button>
      {at != null && <><button className="btn ghost small" onClick={() => see(at)}>{t('Voir')}</button><button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={clear}>{t('Retirer')}</button></>}
    </div></>;
  // Score proposé : celui du début du quart joué (fin du quart d'avant, seulement s'il a été renseigné), à ajuster
  const quarter = Number(/^Q([1-4])$/.exec(v?.chapters.find((c) => b.s >= c.start && b.s < c.end)?.title ?? '')?.[1] ?? 0) || undefined;
  const known = (n: number): [number, number] | null => { const x = v?.scores?.[n]; return x && (x[0] || x[1]) ? x : null; }, base = quarter && quarter > 1 ? known(quarter - 2) : null, final = known(3);
  const score = b.score, setScore = (p: Partial<ClipScore>, tag?: string) => set((x) => (x.score ? { ...x, score: { ...x.score, ...p } } : x), tag);
  const [nm, setNm] = useState(b.freeze?.n ?? ''); useEffect(() => { setNm((x) => (x.trim() === (b.freeze?.n ?? '') ? x : b.freeze?.n ?? '')); }, [b.freeze?.n]);
  const scrub = useRef(false), lineAt = (ev: PE<HTMLDivElement>) => { const r = ev.currentTarget.getBoundingClientRect(); seek(b.s + clamp((ev.clientX - r.left) / r.width, 0, 1) * len); };
  const line = (kids: ReactNode) => <div className="key-line" onPointerDown={(ev) => { pause(); scrub.current = true; ev.currentTarget.setPointerCapture(ev.pointerId); lineAt(ev); setSelKey(null); }}
    onPointerMove={(ev) => scrub.current && lineAt(ev)} onPointerUp={() => { scrub.current = false; }} onPointerCancel={() => { scrub.current = false; }}>
    <div className="ph" style={{ left: `${clamp(((cur - b.s) / Math.max(0.1, len)) * 100, 0, 100)}%` }} />{kids}</div>;

  const frame = tab === 'frame' && (slide || slideY), live = texts.find((x) => cur - b.s >= x.t && cur - b.s < x.t + TEXT_LEN[x.k]);
  const posAt = full ? `${shown * 100}% ${py * 100}%` : '50% 50%';
  return <>
    <div className={`sx-pre${view ? '' : ' off'}`}>
      <div className={frame ? 'st-vid sx-src' : `st-stage sx-stage ${format}`}>
        <video ref={ref} playsInline poster={v?.poster ? mediaUrl(v.poster) : undefined} style={frame ? undefined : { objectFit: full ? 'cover' : 'contain', objectPosition: posAt, transformOrigin: posAt, transform: z > 1 ? `scale(${z})` : undefined }}
          onLoadedMetadata={(x) => { const el = x.currentTarget; if (el.videoWidth && el.videoHeight) setAr(el.videoWidth / el.videoHeight); if (!dur0 && Number.isFinite(el.duration)) setDur0(el.duration); }}
          onTimeUpdate={(x) => { if (!view || drag.current || scan != null) return; const tt = x.currentTarget.currentTime; setCur(tt); report(tt); if (stopAt.current != null && tt >= stopAt.current) { x.currentTarget.pause(); stopAt.current = null; } }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        {frame && <span className="st-crop" style={box} aria-hidden />}
        {live && inside && <div className="fx-live" style={frame ? box : { left: 0, width: '100%' }} aria-hidden><div key={`${live.t}${live.w}`} className={`fx-t ${live.k} ${live.y}`}><span>{live.w}</span></div></div>}
        {!inside && <span className="sx-out">{t('Hors du passage')}</span>}
        {frame ? <div className={`st-croptouch${pick ? ' pick' : ''}${slide && slideY ? ' xy' : slide ? '' : ' y'}`} onPointerDown={touchDown} onPointerMove={touchMove} onPointerUp={() => { fd.current = null; }} onPointerCancel={() => { fd.current = null; }} />
          : <button className={`sx-play${playing ? ' go' : ''}`} onClick={() => ctl.current?.toggle()} aria-label={playing ? t('Pause') : t('Lecture')}><Ico n="play" /></button>}
        {scan != null && <div className="sx-scan"><b>{t('Analyse… {n} %', { n: scan })}</b><i style={{ width: `${scan}%` }} /></div>}
      </div>
    </div>
    <div className="sx-pan">
      {head}
      <div className="seg sx-tabs" role="tablist">{PASS_TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} disabled={scan != null} onClick={() => setTab(k)}>{t(l)}</button>)}</div>

      {tab === 'cut' && <div className="sx-cols">
        <div>
          <div className="clip-track sx-track" onPointerDown={down('seek')} onPointerMove={moveD} onPointerUp={up} onPointerCancel={up}>
            <div className="clip-sel" style={{ left: at(b.s), width: `${(len / wl) * 100}%` }} onPointerDown={down('all')} onPointerMove={moveD} onPointerUp={up} onPointerCancel={up}>
              <i className="clip-h l" role="slider" aria-label={t('Début du passage')} aria-valuenow={b.s} onPointerDown={down('l')} /><i className="clip-h r" role="slider" aria-label={t('Fin du passage')} aria-valuenow={b.e} onPointerDown={down('r')} /></div>
            <div className="clip-now" style={{ left: at(cur) }} />
          </div>
          <div className="st-io sx-io">
            <label>{t('Début')}<input key={`s${b.s}`} className="field" defaultValue={fmtTime(b.s)} onKeyDown={(x) => x.key === 'Enter' && x.currentTarget.blur()} onBlur={(x) => { const n = parseTime(x.target.value); if (n != null && Math.abs(n - b.s) > 0.05) { setStart(n); seek(n); } else x.target.value = fmtTime(b.s); }} /></label>
            <b>{secs(len)}</b>
            <label>{t('Fin')}<input key={`e${b.e}`} className="field" defaultValue={fmtTime(b.e)} onKeyDown={(x) => x.key === 'Enter' && x.currentTarget.blur()} onBlur={(x) => { const n = parseTime(x.target.value); if (n == null || Math.abs(n - b.e) <= 0.05 || !setEnd(n)) x.target.value = fmtTime(b.e); }} /></label>
          </div>
          <div className="sx-two"><button className="btn secondary small" onClick={() => setStart(cur)}>{t('Début ici')}</button><button className="btn secondary small" onClick={() => setEnd(cur)}>{t('Fin ici')}</button></div>
        </div>
        <div>
          <div className="fx-sec sx-find"><b>{t('Chercher dans la vidéo')}</b><span className="muted">{fmtTime(r1(cur))}{dur0 ? ` / ${fmtTime(Math.round(dur0))}` : ''}</span></div>
          {dur0 > 0 && <input type="range" className="sx-range" min={0} max={dur0} step={0.5} value={cur} aria-label={t('Chercher dans la vidéo')} onChange={(x) => { pause(); seek(Number(x.target.value)); }} />}
          <div className="st-ctrl">
            {[-5, -1].map((n) => <button key={n} className="btn ghost small" onClick={() => seek(cur + n)}>−{-n} s</button>)}
            <button className="btn small" onClick={() => ctl.current?.toggle()} aria-label={playing ? t('Pause') : t('Lecture')}><Ico n={playing ? 'pause' : 'play'} /></button>
            {[1, 5].map((n) => <button key={n} className="btn ghost small" onClick={() => seek(cur + n)}>+{n} s</button>)}
          </div>
          <div className="chips sx-chaps">
            <button className="chip" onClick={() => play(b.s)}><Ico n="play" />{t('Revoir le passage')}</button>
            {!!prevHl && <button className="chip" onClick={() => { pause(); seek(prevHl.a); }}><Ico n="chevLeft" />{t('Moment fort')}</button>}
            {!!nextHl && <button className="chip" onClick={() => { pause(); seek(nextHl.a); }}>{t('Moment fort')}<Ico n="chevRight" /></button>}
            {(v?.chapters.length ?? 0) > 1 && v!.chapters.map((c, i) => <button key={i} className="chip" onClick={() => { pause(); seek(c.start); }}>{c.title}</button>)}
          </div>
        </div></div>}

      {tab === 'frame' && (!can ? <p className="sx-hint">{t('Vidéo horizontale : l’image du match est gardée entière, rien à recadrer.')}</p> : <div className="sx-cols">
        <div>
          <div className="seg"><button className={fit === 'fit' ? 'on' : ''} onClick={() => set((x) => ({ ...x, fit: 'fit' }))}>{t('Image entière')}</button><button className={fit === 'full' ? 'on' : ''} onClick={() => set((x) => ({ ...x, fit: 'full' }))}>{t('Plein écran')}</button></div>
          <div className="fx-sec"><b>{t('Zoom du cadre')}</b></div>
          <div className="seg">{[1, 1.25, 1.5, 2].map((n) => <button key={n} className={z === n ? 'on' : ''} onClick={() => { haptic(); set((x) => ({ ...x, zf: n > 1 ? n : undefined, ...(n > 1 ? { fit: 'full' as const } : {}) })); }}>{n === 1 ? t('Non') : `×${String(n).replace('.', ',')}`}</button>)}</div>
          {slideY && !slide && <p className="sx-hint">{t('Touche la vidéo pour placer le cadre.')}</p>}
        </div>
        {slide && <div>
          <div className="sx-two">
            <button className={`btn small${pick ? ' secondary' : ''}`} disabled={scan != null} onClick={() => { pause(); if (!inside) seek(b.s); setPick((x) => !x); }}><Ico n="user" />{t('Suivre un joueur')}</button>
            <button className="btn small" disabled={scan != null} onClick={() => auto((el) => followAction(el, b.s, b.e, cropW, setScan), t('Cadrage calculé : vérifie avec la lecture, corrige si besoin.'))}><Ico n="bolt" />{t('Suivre l’action')}</button></div>
          <p className="sx-hint">{pick ? t('Touche le joueur sur la vidéo…') : t('À la main : choisis l’instant sur la frise, puis touche la vidéo là où est l’action. Le cadre glisse de point en point.')}</p>
          {line(keys.map((k) => <button key={k.t} className={`kd${selKey === k.t ? ' on' : ''}`} style={{ left: `${(k.t / Math.max(0.1, len)) * 100}%` }} aria-label={t('Point de cadrage')}
            onPointerDown={(ev) => { ev.stopPropagation(); haptic(); pause(); seek(b.s + k.t); setSelKey(k.t); }} />))}
          <div className="hstack" style={{ gap: 4, flexWrap: 'wrap' }}>
            <button className="btn ghost small" onClick={() => { haptic(); upsert(shown); }}><Ico n="plus" />{t('Point ici')}</button>
            <button className="btn ghost small" onClick={() => play(b.s)}><Ico n="play" />{t('Revoir le passage')}</button>
            {selKey != null && <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={() => { set((x) => { const ks = (x.keys ?? []).filter((y) => y.t !== selKey); return { ...x, keys: ks.length ? ks : undefined }; }); setSelKey(null); }}>{t('Supprimer ce point')}</button>}
            {keys.length > 0 && selKey == null && <button className="btn ghost small" onClick={() => set((x) => ({ ...x, keys: undefined }))}>{t('Effacer les points')}</button>}
          </div></div>}
      </div>)}

      {tab === 'fx' && <div className="sx-cols">
        <div>
          <div className="fx-sec"><b>{t('Textes')}</b><span className="muted">{t('Choisis l’instant sur la frise, puis touche un mot')}</span></div>
          {line(texts.map((x) => <button key={`${x.t}${x.w}`} className="kd txt" style={{ left: `${(x.t / Math.max(0.1, len)) * 100}%` }} aria-label={x.w} onPointerDown={(ev) => { ev.stopPropagation(); haptic(); seek(b.s + x.t); }}>T</button>))}
          <div className="fx-words">{FX_WORDS.map((w) => <button key={w} className="fx-word" disabled={texts.length >= 8} onClick={() => addText(w, 'hit')}>{w}</button>)}</div>
          <div className="hstack sx-free">
            <input className="field" value={free} maxLength={60} onChange={(x) => setFree(x.target.value)} placeholder={t('Texte libre — ex. : quelle passe de Hugo !')} aria-label={t('Texte libre')} />
            <button className="btn small" disabled={!free.trim() || texts.length >= 8} onClick={() => { addText(free.trim(), 'free'); setFree(''); }}>{t('Ajouter')}</button></div>
          <div className="seg fx-pos">{(['top', 'mid', 'low'] as const).map((k) => <button key={k} className={txtY === k ? 'on' : ''} onClick={() => setTxtY(k)}>{t(k === 'top' ? 'Haut' : k === 'low' ? 'Bas' : 'Milieu')}</button>)}</div>
          {texts.length > 0 && <div className="clip-parts">{texts.map((x) => (
            <div key={`${x.t}${x.w}`} className="clip-part"><button className="grow fx-item" onClick={() => seek(b.s + x.t)}>{fmtTime(x.t)} · <b>{x.w}</b> · {t(x.y === 'top' ? 'Haut' : x.y === 'low' ? 'Bas' : 'Milieu')}</button>
              <button className="btn ghost small" aria-label={t('Retirer')} onClick={() => set((q) => ({ ...q, texts: (q.texts ?? []).filter((y) => y.t !== x.t || y.w !== x.w) }))}><Ico n="close" /></button></div>))}</div>}
        </div>
        <div>
          <div className="fx-sec"><b>{t('Replay au ralenti')}</b><span className="muted">{t('Les dernières secondes du passage rejouées au ralenti')}</span></div>
          <div className="seg">{[0, 2, 3].map((n) => <button key={n} className={replay === n ? 'on' : ''} disabled={n > len} onClick={() => { haptic(); set((x) => ({ ...x, replay: n || undefined })); }}>{n ? t('{n} s', { n }) : t('Non')}</button>)}</div>
          {spot(t('Zoom sur l’action'), t('Place la vidéo sur le tir puis touche « Zoomer ici »'), zoom, t('Zoomer ici'), (r) => set((x) => ({ ...x, zoom: r })), () => set((x) => ({ ...x, zoom: undefined })))}
          {spot(t('Ralenti progressif'), len < SLOW_SRC ? t('Passage trop court pour un ralenti (2 s au moins)') : t('L’action freine, puis repart à vitesse normale'), b.slow, t('Ralentir ici'), (r) => set((x) => ({ ...x, slow: r })), () => set((x) => ({ ...x, slow: undefined })), len >= SLOW_SRC)}
          {spot(t('Arrêt sur image'), t('L’image se fige un instant, avec le prénom du joueur si tu veux'), b.freeze?.t, t('Figer ici'), (r) => set((x) => ({ ...x, freeze: { ...x.freeze, t: r } })), () => set((x) => ({ ...x, freeze: undefined })))}
          {b.freeze && <input className="field mt" value={nm} maxLength={20} placeholder={t('Prénom (facultatif)')} aria-label={t('Prénom (facultatif)')} onChange={(x) => { const n = x.target.value; setNm(n); set((q) => (q.freeze ? { ...q, freeze: { t: q.freeze.t, ...(n.trim() ? { n: n.trim() } : {}) } } : q), 'name'); }} />}
          <label className="fx-sec sx-swi"><span className="grow"><b>{t('Bandeau du score')}</b><span className="muted">{t('Affiché en haut pendant tout le passage')}</span></span>
            <input type="checkbox" className="switch" checked={!!score} onChange={(x) => { haptic(); const on1 = x.target.checked; set((q) => ({ ...q, score: on1 ? { h: (v?.home || t('Domicile')).slice(0, 24), a: (v?.away || t('Visiteurs')).slice(0, 24), hs: base?.[0] ?? 0, as: base?.[1] ?? 0, ...(quarter ? { q: quarter } : {}), ...(v?.colors?.[0] ? { hc: v.colors[0] } : {}), ...(v?.colors?.[1] ? { ac: v.colors[1] } : {}) } : undefined })); }} /></label>
          {score && <>
            <p className="sx-hint">{base ? t('Score du début du Q{q} : mets celui du moment.', { q: quarter! }) : t('Mets le score du moment.')}</p>
            {([{ n: 'h', p: 'hs' }, { n: 'a', p: 'as' }] as const).map(({ n, p }) => <div key={n} className="sx-score">
              <input className="field" value={score[n]} maxLength={24} aria-label={t('Nom affiché')} onFocus={(x) => x.target.select()} onChange={(x) => setScore({ [n]: x.target.value }, `sc${n}`)} onBlur={(x) => { if (!x.target.value.trim()) setScore({ [n]: n === 'h' ? v?.home || t('Domicile') : v?.away || t('Visiteurs') }); }} />
              <div className="stepper"><button onClick={() => setScore({ [p]: Math.max(0, score[p] - 1) }, `sc${p}`)} aria-label={t('Moins')}>−</button>
                <input inputMode="numeric" value={score[p]} onChange={(x) => setScore({ [p]: Math.min(250, Number(x.target.value.replace(/\D/g, '')) || 0) }, `sc${p}`)} aria-label={`${t('Score')} ${score[n]}`} />
                <button onClick={() => setScore({ [p]: Math.min(250, score[p] + 1) }, `sc${p}`)} aria-label={t('Plus')}>+</button></div></div>)}
            <div className="seg mt">{[0, 1, 2, 3, 4, 5].map((n) => <button key={n} className={(score.q ?? 0) === n ? 'on' : ''} onClick={() => { haptic(); setScore({ q: n || undefined }); }}>{n === 0 ? t('Sans') : n === 5 ? t('Prol.') : `Q${n}`}</button>)}</div>
            {final && (score.hs !== final[0] || score.as !== final[1]) && <button className="btn ghost small" onClick={() => { haptic(); setScore({ hs: final[0], as: final[1], q: undefined }); }}>{t('Mettre le score final ({h} – {a})', { h: final[0], a: final[1] })}</button>}
          </>}
        </div></div>}

      {tab === 'snd' && <>
        <label className="row st-switch"><div className="grow">{url ? t('Son de la vidéo') : t('Son du match')}</div><input type="checkbox" className="switch" checked={b.snd !== false} onChange={(x) => set((q) => ({ ...q, snd: x.target.checked }))} /></label>
        <SfxPick v={b.sfx} set={(sfx) => set((x) => ({ ...x, sfx }))} /></>}
      {foot}
    </div>
  </>;
}

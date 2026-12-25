// Studio : la vidéo montée, toujours visible dans l'éditeur, avant le rendu. Se cale où on veut et suit chaque modification. Mêmes enchaînements que la vidéo finale :
// deux lecteurs qui se chevauchent pendant chaque transition (TR_LEN), cadrage, effets, bruitages, carte de fin.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import type { OwnPlan } from '../../../shared/ownMusic';
import { mixGains } from '../../../shared/musicFit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { mediaUrl } from '../lib/api';
import { keyPos } from '../lib/autoframe';
import { EndLogo } from '../ui/EndLogo';
import { scoreHtml, SCORE_BOX } from '../../../shared/scoreBug';
import { posterHit } from '../../../shared/poster';
import { Drawn, type DrawnSpec } from './Drawn';
import { StageAudio } from '../lib/stageAudio';
import { attachHd, type HdLink } from '../lib/hdVideo';
import { FREEZE_LEN, freezeAt, paceAt, passLen, toOut, toSrc, timeline, blockLen, overlaps, STUDIO_END, TR_LEN, type Block, type Studio, type TextStyle, type TrId } from '../../../shared/studio';
import type { SrcMoment, SrcVideo } from './studioLib';

type Step = { b: Block; len: number } | { end: true; len: number };
/** L'appareil prévient à chaque image affichée d'une vidéo */
const FRAMES = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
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
type Info = { idx: number | null; live: boolean; start: number; ready: Promise<void>; isReady: boolean; replaying: boolean; /** arrêt sur image : heure de début, puis déjà passé */ hold: number | null; held: boolean; fired: boolean; broken: boolean; src: string; /** affiche ou texte à effet : prévenu quand le dessin est prêt */ drawn?: () => void; hls: HdLink | null; /** lecture en attente de données depuis (ms) */ stall: number };
const mk = (): Info => ({ idx: null, live: false, start: 0, ready: Promise.resolve(), isReady: true, replaying: false, hold: null, held: false, fired: false, broken: false, src: '', hls: null, stall: 0 });
type Slot = { idx: number | null; live: boolean; n: number };

/** Commandes de l'aperçu : lecture, pause, aller à t secondes de la vidéo montée */
export interface StageCtl { toggle(): void; pause(): void; seek(t: number, play?: boolean): void }
/** Coin du logo incrusté dans une vidéo de match, en % du cadre affiché (il est retiré au montage) */
const logoBox = (format: 'v' | 'h', full: boolean, pos: number, zf: number, py: number): CSSProperties => {
  const w = format === 'v' && full ? 316.05 * zf : 100, h = format === 'v' ? (full ? 100 * zf : 31.64) : 100;
  const x = full && format === 'v' ? -(w - 100) * pos : 0, y = format === 'v' ? (full ? -(h - 100) * py : 34.18) : 0;
  return { left: `${x + w * 0.915}%`, width: `${w * 0.07}%`, top: `${y + h * 0.022}%`, height: `${h * 0.115}%` };
};

/** Texte à la taille de la vidéo finale : même calcul qu'au montage (ops/render/studioCore.ts), réduit s'il dépasse */
function Fit({ t: txt, st, low }: { t: string; st: TextStyle; low?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const w = ref.current, box = w?.parentElement; if (!w || !box) return;
    const go = () => {
      const W = box.clientWidth, H = box.clientHeight, base = Math.min(W, H) * (st === 'clean' ? 0.085 : st === 'type' || st === 'band' ? 0.11 : 0.13); if (!W) return;
      let fs = base; const put = () => { w.style.fontSize = `${fs}px`; }; put();
      w.style.whiteSpace = 'pre'; while (w.scrollWidth > W * 0.86 && fs > base * 0.55) { fs *= 0.96; put(); }
      if (w.scrollWidth > W * 0.86) { w.style.whiteSpace = 'pre-line'; fs = base; put(); }
      while ((w.scrollWidth > W * 0.86 || w.scrollHeight > H * (low ? 0.55 : 0.7)) && fs > base * 0.15) { fs *= 0.96; put(); }
    };
    go(); const o = new ResizeObserver(go); o.observe(box); return () => o.disconnect();
  }, [txt, st, low]);
  return <span ref={ref}>{txt.replace(/ ([?!:;»])/g, '\u00a0$1')}</span>;
}

export default function Stage({ st, id, own, videos, moments, ctl, onTime, onPlaying }: { st: Studio; /** montage enregistré (adresse du QR code des affiches) */ id?: string | null; /** musique sur mesure du montage */ own?: OwnPlan | null; videos: Map<string, SrcVideo>; moments: Map<string, SrcMoment>; ctl: MutableRefObject<StageCtl | null>; onTime: (t: number) => void; onPlaying: (p: boolean) => void }) {
  const end = st.end ?? { t: st.title, st: 'impact' as const, bg: 'black' as const };
  const draws = useRef<((t: number) => void)[]>([]);
  const steps: Step[] = useMemo(() => {
    const ml = (id: string) => moments.get(id)?.net ?? 4;
    const l: Step[] = st.items.filter((b) => b.k !== 'note').map((b) => ({ b, len: Math.max(0.5, blockLen(b, ml)) }));
    if (st.endCard !== false && l.length) l.push({ end: true, len: STUDIO_END });
    return l;
  }, [st, moments]);
  const starts = useMemo(() => timeline(st.items.filter((b) => b.k !== 'note'), (id) => moments.get(id)?.net ?? 4, st.endCard !== false).starts, [st, moments]);
  const endAt = Math.max(0, (starts.at(-1) ?? 0) + (steps[starts.length - 1]?.len ?? 0) - (overlaps((steps[starts.length - 1] as { b?: Block } | undefined)?.b?.tr) ? TR_LEN : 0)), total1 = starts.length < steps.length ? endAt + STUDIO_END : endAt;
  const onTimeRef = useRef(onTime); onTimeRef.current = onTime;
  const u0 = useRef<HTMLSpanElement>(null), u1 = useRef<HTMLSpanElement>(null), unl = [u0, u1];
  const [slots, setSlots] = useState<Slot[]>([{ idx: null, live: false, n: 0 }, { idx: null, live: false, n: 0 }]);
  const [top, setTop] = useState(0), [playing, setPlaying] = useState(false), [wait, setWait] = useState(false), [done, setDone] = useState(false);
  // Temps dans le passage (textes, zoom) et replay en cours, par lecteur
  const [rels, setRels] = useState([0, 0]), [tags, setTags] = useState([false, false]);
  const v0 = useRef<HTMLVideoElement>(null), v1 = useRef<HTMLVideoElement>(null), l0 = useRef<HTMLDivElement>(null), l1 = useRef<HTMLDivElement>(null);
  const vids = [v0, v1], lays = [l0, l1];
  const veil = useRef<HTMLDivElement>(null), wave = useRef<HTMLDivElement>(null);
  const info = useRef<Info[]>([mk(), mk()]), relsRef = useRef([0, 0]);
  // Horloge de l'aperçu (s) : avance seulement en lecture ; gen : invalide les enchaînements en cours après « Recommencer »
  const lead0 = useRef(0), now = useRef(0), sent = useRef(-1); // élément en cours : son décalage de départ ; temps affiché dans la vidéo montée
  const clock = useRef(0), run = useRef(false), waiting = useRef(false), gen = useRef(0), nSlot = useRef(0), anims = useRef<Animation[]>([]);
  const audio = useRef<StageAudio | null>(null);

  const blockAt = (idx: number | null) => { const s = idx != null ? steps[idx] : null; return s && 'b' in s ? s.b : null; };
  /** Élément dessiné image par image (affiche, texte ou carte de fin à effet) */
  const specOf = (idx: number | null): DrawnSpec | null => { const s = idx != null ? steps[idx] : null; if (!s) return null; const b = 'b' in s ? s.b : null, e = b?.k === 'text' ? b : !b ? end : null;
    return b?.k === 'poster' ? { p: b.p, d: s.len, ...(b.p.qr && id ? { id } : {}) } : e?.fx ? { t: e.t, st: e.st, bg: e.bg, fx: e.fx, d: s.len, logo: !b } : null; };
  const isMedia = (b: Block | null) => !!b && (b.k === 'clip' || b.k === 'vid' || b.k === 'moment');
  const range = (idx: number) => { const b = blockAt(idx)!; return b.k === 'clip' || b.k === 'vid' ? { a: b.s, z: b.e } : { a: 0, z: steps[idx].len }; };
  const pass = (b: Block | null) => (b && (b.k === 'clip' || b.k === 'vid') ? b : null);
  /** Temps dans l'élément monté (ralenti, arrêt sur image et replay compris) */
  const locOf = (k: number) => {
    const inf = info.current[k], b = blockAt(inf.idx), el = vids[k].current!;
    if (!b || !isMedia(b) || inf.broken) return clock.current - inf.start;
    const p = pass(b), { a, z } = range(inf.idx!); if (!p) return el.currentTime - a;
    if (inf.replaying) return passLen(p) + (el.currentTime - (z - (p.replay ?? 0))) * 2;
    const f = freezeAt(p); if (f != null && inf.hold != null) return toOut(p, f) + Math.min(FREEZE_LEN, clock.current - inf.hold);
    return toOut(p, f == null ? el.currentTime - a : inf.held ? Math.max(f + 0.001, el.currentTime - a) : Math.min(f, el.currentTime - a));
  };
  const setSlot = (k: number, p: Partial<Slot>) => setSlots((s) => s.map((x, j) => (j === k ? { ...x, ...p } : x)));
  const play = (el: HTMLVideoElement) => el.play().catch(() => { el.muted = true; el.play().catch(() => {}); }); // lecture refusée avec le son : sans le son
  const track = (a: Animation) => { anims.current.push(a); a.finished.catch(() => {}).finally(() => { anims.current = anims.current.filter((x) => x !== a); }); if (!run.current) a.pause(); return a; };

  const gain = mixGains(st.music?.mix);
  const silent = st.mute === 'all', muteOf = (b: Block | null) => silent || ((b?.k === 'clip' || b?.k === 'vid') && b.snd === false) || (!!st.music && (st.matchSound === false || gain.video === 0));
  // Musique (si le lien d'écoute est connu) et bruitages : à part des lecteurs vidéo (voir lib/stageAudio.ts)
  useEffect(() => { const a = (audio.current = new StageAudio()); (window as unknown as { __stage?: StageAudio }).__stage = a; return () => { a.close(); audio.current = null; }; }, []);
  const ownKey = own ? JSON.stringify(own) : '', ownSet = useRef(false);
  useEffect(() => { if (!own) { ownSet.current = false; return; } const x = setTimeout(() => { ownSet.current = true; void audio.current?.setOwn(own, gain.music); }, ownSet.current ? 200 : 0); return () => clearTimeout(x); }, [ownKey, gain.music]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!own) void audio.current?.setMusic(st.music?.audio, st.music?.start ?? 0, total1, gain.music, st.music?.loop); vids.forEach((v) => { if (v.current && st.music) v.current.volume = gain.video; }); }, [st.music?.mix, st.music?.audio, st.music?.start, st.music?.loop?.join(), Math.ceil(total1), !own]); // eslint-disable-line react-hooks/exhaustive-deps
  // Son coupé ou remis pendant la lecture
  useEffect(() => { if (silent) audio.current?.stopSfx(); info.current.forEach((x, k) => { const el = vids[k].current; if (!x.live || !el) return; el.volume = st.music ? gain.video : 1; if (isMedia(blockAt(x.idx))) el.muted = muteOf(blockAt(x.idx)); }); }, [silent, st.matchSound, !st.music]); // eslint-disable-line react-hooks/exhaustive-deps
  const musicOn = (at: number) => { if (own) audio.current?.play(at); else if (st.music?.audio) audio.current?.play(st.music.start + at); };
  // Premier toucher dans le Studio : les deux lecteurs et le son sont permis d'un coup (un téléphone refuse le son, ou la lecture en
  // économie d'énergie, à un lecteur jamais lancé par un toucher : le passage suivant restait figé ou muet)
  useEffect(() => {
    const ev = ['click', 'touchend', 'keydown'] as const;
    const go = () => { audio.current?.unlock(); for (const v of vids) { const el = v.current; if (el?.paused) { el.play().catch(() => {}); el.pause(); } } off(); }, off = () => ev.forEach((e) => removeEventListener(e, go, true));
    ev.forEach((e) => addEventListener(e, go, true)); return off;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Source vidéo d'un lecteur : matchs en 1080p comme au montage (lib/hdVideo.ts), mp4 des Moments et des vidéos de l'appareil
  const attach = (k: number, src: string, isHls: boolean) => new Promise<void>((ok) => {
    const el = vids[k].current!, inf = info.current[k];
    if (inf.src === src && el.readyState >= 1) { ok(); return; }
    inf.hls?.destroy(); inf.hls = null; inf.src = src; inf.stall = 0;
    el.crossOrigin = src.startsWith('blob:') ? null : 'use-credentials';
    el.addEventListener('loadedmetadata', () => ok(), { once: true });
    if (!isHls) { el.addEventListener('error', () => ok(), { once: true }); setTimeout(ok, 8000); el.src = src; return; }
    const h = (inf.hls = attachHd(el, src)); setTimeout(() => { if (inf.hls === h && el.readyState < 1) h.lighten(); }, 4000); setTimeout(ok, 8000);
  });

  /** Prépare l'élément idx dans le lecteur k (vidéo chargée et placée au début, en pause, cachée) */
  const load = (k: number, idx: number, off = 0) => {
    const inf = info.current[k], b = blockAt(idx), el = vids[k].current!;
    Object.assign(inf, { idx, live: false, replaying: false, hold: null, held: false, fired: false, broken: false });
    setSlot(k, { idx, live: false, n: ++nSlot.current }); relsRef.current[k] = 0;
    setTags((x) => x.map((y, j) => (j === k ? false : y)));
    inf.drawn = undefined;
    if (specOf(idx)) { const g = gen.current; inf.isReady = false; inf.ready = new Promise<void>((ok) => { inf.drawn = ok; setTimeout(ok, 5000); }).then(() => { if (gen.current === g && info.current[k].idx === idx) inf.isReady = true; }); return; }
    if (b?.k === 'photo') { const g = gen.current, i = new Image(); i.src = mediaUrl(b.key); inf.isReady = false; inf.ready = Promise.race([i.decode().catch(() => {}), new Promise<void>((ok) => { setTimeout(ok, 4000); })]).then(() => { if (gen.current === g && info.current[k].idx === idx) inf.isReady = true; }); return; }
    if (!b || !isMedia(b)) { inf.ready = Promise.resolve(); inf.isReady = true; return; }
    const v = b.k === 'clip' ? videos.get(b.v) : undefined, mo = b.k === 'moment' ? moments.get(b.id) : undefined;
    const src = v ? mediaUrl(v.master) : mo ? mediaUrl(mo.key) : b.k === 'vid' ? mediaUrl(b.key) : '';
    if (!src) { inf.broken = true; inf.ready = Promise.resolve(); inf.isReady = true; return; }
    // Départ au milieu de l'élément : dans le passage, ou déjà dans son replay au ralenti
    const { a: a0, z: z0 } = range(idx), p = pass(b), L = p ? passLen(p) : z0 - a0, rp = p?.replay && off >= L ? p.replay : 0;
    const f = p ? freezeAt(p) : null, zf = p && f != null ? toOut(p, f) : null; inf.held = zf != null && off > zf;
    el.pause(); el.playbackRate = rp ? 0.5 : 1; inf.replaying = !!rp; if (rp) setTags((x) => x.map((y, j) => (j === k ? true : y)));
    relsRef.current[k] = rp ? 0 : off; setRels([...relsRef.current]);
    el.muted = true; // le son vient au départ (begin) : un seul lecteur sonore à la fois
    el.volume = st.music ? gain.video : 1;
    inf.isReady = false;
    const g = gen.current, at = rp ? z0 - rp + (off - L) * 0.5 : a0 + Math.min(p ? toSrc(p, off) : off, Math.max(0, z0 - a0 - 0.05));
    inf.ready = attach(k, src, b.k === 'clip').then(() => new Promise<void>((ok) => {
      if (Math.abs(el.currentTime - at) < 0.02 && el.readyState >= 2) { ok(); return; }
      let d = false; const f = () => { if (!d) { d = true; ok(); } }, h = inf.hls;
      if (h) setTimeout(() => { if (!d && inf.hls === h && gen.current === g) h.lighten(); }, 3000);
      el.addEventListener('seeked', f, { once: true }); setTimeout(f, 6000); el.currentTime = at;
    })).then(() => { if (gen.current === g && info.current[k].idx === idx) inf.isReady = true; });
  };

  /** Lance l'élément préparé dans le lecteur k */
  const begin = (k: number, off = 0) => {
    const inf = info.current[k], idx = inf.idx!, b = blockAt(idx);
    inf.live = true; inf.start = clock.current - off; lead0.current = k; setSlot(k, { live: true });
    const p = pass(b), f = p ? freezeAt(p) : null, zf = p && f != null ? toOut(p, f) : null;
    if (zf != null && off > zf && off < zf + FREEZE_LEN) inf.hold = clock.current - (off - zf); // départ pendant l'arrêt sur image
    // Le lecteur qui sort se tait d'abord : deux vidéos sonores en même temps se mettent en pause l'une l'autre sur téléphone
    const other = vids[1 - k].current; if (other) other.muted = true;
    if (isMedia(b)) vids[k].current!.muted = muteOf(b);
    if (isMedia(b) && !inf.broken && run.current && inf.hold == null) play(vids[k].current!);
    if (b?.sfx && !silent && off < 0.1 && run.current) void audio.current?.sfx(sfxUrl(b.sfx), b.k === 'poster' ? posterHit(b.p.s, b.d) : 0);
    const nx = blockAt(idx + 1); if (nx?.sfx) audio.current?.warm(sfxUrl(nx.sfx));
    if (run.current) musicOn((starts[idx] ?? endAt) + off);
  };
  /** Première image vraiment affichée par le lecteur (sinon l'enchaînement se ferait sur une image vide), 0,5 s au plus */
  const shown = (el: HTMLVideoElement) => new Promise<void>((ok) => { if (!run.current) { ok(); return; } setTimeout(ok, 500); if ('requestVideoFrameCallback' in el) el.requestVideoFrameCallback(() => ok()); else (el as HTMLVideoElement).addEventListener('timeupdate', () => ok(), { once: true }); });
  const retire = (k: number) => { const inf = info.current[k]; vids[k].current?.pause(); if (lays[k].current) lays[k].current!.style.opacity = ''; Object.assign(inf, { idx: null, live: false, replaying: false }); setSlot(k, { idx: null, live: false }); };

  /** Fin (ou début de la transition de sortie) de l'élément du lecteur k : enchaîne sur le suivant dans l'autre lecteur */
  const advance = async (k: number) => {
    const g = gen.current, idx = info.current[k].idx!, nx = idx + 1;
    if (nx >= steps.length) { setDone(true); setPlaying(false); audio.current?.stopMusic(); return; }
    const o = 1 - k, oi = info.current[o];
    if (oi.idx !== nx) load(o, nx);
    if (!oi.isReady) { waiting.current = true; setWait(true); vids[k].current?.pause(); audio.current?.stopMusic(); await oi.ready; if (gen.current !== g) return; waiting.current = false; setWait(false); if (run.current && info.current[k].live && info.current[k].hold == null && isMedia(blockAt(idx))) play(vids[k].current!); }
    const tr = blockAt(idx)?.tr ?? 'cut';
    const vid = isMedia(blockAt(nx)) && !oi.broken, lay = lays[o].current!; if (vid) lay.style.opacity = '0';
    begin(o); setTop(o);
    if (vid) { await shown(vids[o].current!); if (gen.current !== g) return; lay.style.opacity = ''; }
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

  // Images réellement affichées : le cadrage qui suit les joueurs change avec l'image, jamais entre deux (sinon ils se dédoublent)
  const shot = useRef([0, 0]), put = useRef([-1, -1]);
  useEffect(() => { if (!FRAMES) return; let gone = false; for (const k of [0, 1]) { const el = vids[k].current!, f = () => { if (gone) return; shot.current[k]++; el.requestVideoFrameCallback(f); }; el.requestVideoFrameCallback(f); } return () => { gone = true; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Boucle d'image : horloge, cadrage qui suit les points, fin de chaque élément (en avance de la durée de la transition)
  useEffect(() => {
    let id = 0, last = performance.now();
    const tick = (ms: number) => {
      const dt = Math.min(0.25, (ms - last) / 1000); last = ms;
      if (run.current && !waiting.current) clock.current += dt;
      // Ralenti progressif (vitesse) et arrêt sur image (lecteur en pause), aussi pendant la transition de sortie
      for (const k of [0, 1]) { const inf = info.current[k], p = pass(blockAt(inf.idx)), el = vids[k].current; if (!inf.live || !p || !el || inf.broken || inf.replaying) continue;
        const f = freezeAt(p), r = el.currentTime - p.s;
        if (f != null && !inf.held && r >= f - 0.015) { inf.held = true; if (inf.hold == null) inf.hold = clock.current; el.pause(); }
        if (inf.hold != null) { if (clock.current - inf.hold < FREEZE_LEN) { if (!el.paused) el.pause(); } else { inf.hold = null; if (run.current && !waiting.current) play(el); } }
        const v = Math.round(paceAt(p, r) * 20) / 20; if (Math.abs(el.playbackRate - v) > 0.01) el.playbackRate = v; }
      // Temps dans la vidéo montée (tête de lecture de la frise)
      { const inf = info.current[lead0.current], el = vids[lead0.current].current;
        if (inf.live && inf.idx != null && el && steps[inf.idx]) {
          const loc = locOf(lead0.current);
          now.current = (starts[inf.idx] ?? endAt) + Math.min(steps[inf.idx].len, Math.max(0, loc));
          if (run.current && Math.abs(now.current - sent.current) > 0.02) { sent.current = now.current; onTimeRef.current(now.current); }
        } }
      for (const k of [0, 1]) if (info.current[k].live) draws.current[k]?.(clock.current - info.current[k].start);
      for (const k of [0, 1]) {
        const inf = info.current[k]; if (!inf.live || inf.idx == null || inf.fired) continue;
        const idx = inf.idx, step = steps[idx], b = blockAt(idx), el = vids[k].current!;
        const lead = idx + 1 < steps.length && overlaps(b?.tr) ? TR_LEN : 0;
        if (b && isMedia(b) && !inf.broken) {
          const { z } = range(idx), m = el.currentTime, loc = locOf(k);
          // Connexion trop lente pour le 1080p : qualité automatique
          if (run.current && !waiting.current && !el.paused && el.readyState < 3) { inf.stall ||= ms; if (ms - inf.stall > 2500) { inf.stall = 0; inf.hls?.lighten(); } } else inf.stall = 0;
          if ((b.k === 'clip' || b.k === 'vid') && b.keys?.length && el.style.objectFit === 'cover' && (!FRAMES || el.paused || put.current[k] !== shot.current[k])) { put.current[k] = shot.current[k]; const p = keyPos(b.keys, m - b.s); el.style.objectPosition = el.style.transformOrigin = `${p * 100}% ${(b.py ?? 0.5) * 100}%`; const u = unl[k].current; if (u) u.style.left = String(logoBox(st.format, true, p, b.zf ?? 1, b.py ?? 0.5).left); }
          if (!inf.replaying && Math.abs(loc - relsRef.current[k]) >= 0.1) { relsRef.current[k] = loc; setRels([...relsRef.current]); }
          const rp = (b.k === 'clip' || b.k === 'vid') && b.replay ? b : null;
          if (rp && !inf.replaying && m >= z - 0.03) { startReplay(k, rp); continue; }
          const final = !rp || inf.replaying;
          if ((final && loc >= step.len - lead - 0.03) || el.ended || clock.current - inf.start > step.len + 10) { inf.fired = true; void advance(k); }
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
  const restart = (k0 = 0, off = 0, go = true) => {
    const g = ++gen.current;
    anims.current.forEach((a) => a.cancel()); anims.current = []; audio.current?.stopMusic(); audio.current?.stopSfx();
    retire(0); retire(1); setTop(0); setDone(false); setPlaying(go); run.current = go;
    clock.current = 0;
    if (!steps[k0]) return;
    waiting.current = true; setWait(true);
    // Lecteur qui a déjà la bonne vidéo : le saut est immédiat
    const b0 = blockAt(k0), src0 = b0?.k === 'clip' ? videos.get(b0.v)?.master : b0?.k === 'moment' ? moments.get(b0.id)?.key : b0?.k === 'vid' ? b0.key : '';
    const p = src0 && info.current[1].src === mediaUrl(src0) && info.current[0].src !== mediaUrl(src0) ? 1 : 0; setTop(p);
    load(p, k0, off);
    void info.current[p].ready.then(() => {
      if (gen.current !== g) return;
      waiting.current = false; setWait(false); begin(p, off); now.current = (starts[k0] ?? endAt) + off; onTimeRef.current(now.current);
      if (k0 + 1 < steps.length) load(1 - p, k0 + 1);
    });
  };
  const seek = (t: number, go = false) => {
    if (!steps.length) return;
    let k = 0; const at = (j: number) => starts[j] ?? endAt; for (let j = 1; j < steps.length; j++) if (t >= at(j) - 0.001) k = j;
    now.current = t; // retenu tout de suite : une modification pendant le chargement ne ramène pas en arrière
    restart(k, Math.max(0, Math.min(steps[k].len - 0.05, t - at(k))), go);
  };
  ctl.current = { toggle: () => { if (done || now.current >= total1 - 0.1) seek(0, true); else if (!info.current.some((x) => x.live) && !waiting.current) seek(now.current, true); else setPlaying((p) => !p); }, pause: () => setPlaying(false), seek };
  // Montage modifié (durées, ordre, sources) : l'aperçu reste au même instant, en pause
  const sig = JSON.stringify(st.items.map((b) => { const { keys: _k, pos: _p, texts: _t, zoom: _z, fit: _f, zf: _g, py: _y, sfx: _s, hit: _h, score: _c, freeze, ...x } = b as unknown as Record<string, unknown>; return b.k === 'text' ? { ...x, t: 0, st: 0, bg: 0, fx: 0 } : b.k === 'poster' ? { ...x, p: 0 } : { ...x, fz: (freeze as { t: number } | undefined)?.t }; })) + (st.endCard !== false);
  const sig0 = useRef(sig);
  useEffect(() => { if (sig0.current === sig) return; const x = setTimeout(() => { sig0.current = sig; seek(Math.min(now.current, total1 - 0.1), false); }, 160); return () => clearTimeout(x); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (run.current && !waiting.current) musicOn(now.current); }, [st.music?.start, st.music?.id, !own]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onPlaying(playing); }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { restart(0, 0, false); const inf = info.current; return () => { gen.current++; inf.forEach((x) => x.hls?.destroy()); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const h = () => { if (document.hidden) setPlaying(false); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, []);
  // Pause / lecture : vidéos en cours, transitions, musique
  useEffect(() => {
    run.current = playing && !done;
    for (const k of [0, 1]) { const inf = info.current[k], el = vids[k].current; if (!el || !inf.live || !isMedia(blockAt(inf.idx)) || inf.broken) continue; if (run.current && inf.hold == null && !(inf.fired && el.currentTime >= range(inf.idx!).z)) play(el); else el.pause(); }
    anims.current.forEach((a) => (run.current ? a.play() : a.pause()));
    if (!run.current) { audio.current?.stopMusic(); audio.current?.stopSfx(); } else if (!waiting.current && info.current.some((x) => x.live)) musicOn(now.current);
  }, [playing, done]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`st-stage sx-stage ${st.format}${playing && !done ? '' : ' paused'}`} style={{ '--w1': st.wave?.[0] ?? '#f26a1b', '--w2': st.wave?.[1] ?? '#3d8fdb' } as React.CSSProperties}>
        {[0, 1].map((k) => {
          const sl = slots[k], step = sl.idx != null ? steps[sl.idx] : null, b = blockAt(sl.idx), rel = rels[k], inReplay = tags[k], spec = specOf(sl.idx);
          // Plein écran : recadré à pos (gauche → droite) et py (haut → bas), agrandi de zf (même calcul qu'au montage)
          const full = !!b && ((b.k === 'clip' && st.format === 'v') || b.k === 'vid') && b.fit === 'full';
          const zf = full && (b.k === 'clip' || b.k === 'vid') ? b.zf ?? 1 : 1;
          // Lumière et couleurs réglées au montage (vidéo de l'appareil, ou match d'avant ce réglage) : effet approché ici
          const graded = !!b && (b.k === 'vid' || (b.k === 'clip' && !videos.get(b.v)?.look));
          const at = full && (b.k === 'clip' || b.k === 'vid') ? `${(b.pos ?? 0.5) * 100}% ${(b.py ?? 0.5) * 100}%` : '50% 50%';
          const p = pass(b), ps = p ? toSrc(p, rel) : rel, fzA = p && !inReplay && p.freeze ? toOut(p, freezeAt(p)!) : null, frozen = fzA != null && rel >= fzA && rel < fzA + FREEZE_LEN;
          const zfx = p && p.zoom != null && !inReplay && ps > p.zoom - 0.5 && ps < p.zoom + 1.6 ? 1.3 : 1;
          const tx = p && !inReplay ? (p.texts ?? []).find((x) => { const a = toOut(p, x.t); return rel >= a && rel < a + (x.k === 'hit' ? 1.6 : 2.6); }) : undefined;
          return (
            <div key={k} ref={lays[k]} className="st-layer" style={{ zIndex: top === k ? 2 : 1, visibility: sl.live ? 'visible' : 'hidden' }}>
              <video ref={vids[k]} playsInline crossOrigin="use-credentials" style={{ objectFit: full ? 'cover' : 'contain', objectPosition: at, transformOrigin: at, visibility: isMedia(b) ? 'visible' : 'hidden',
                filter: [graded ? 'saturate(1.18) contrast(1.05) brightness(1.03)' : '', frozen ? 'saturate(.45)' : ''].join(' ').trim() || undefined, transition: 'transform .25s linear', transform: zf * zfx > 1.001 ? `scale(${zf * zfx})` : 'none' }} />
              {sl.live && b?.k === 'clip' && videos.get(b.v)?.logo && <span ref={unl[k]} className="sx-unlogo" style={logoBox(st.format, full, b.keys?.length ? keyPos(b.keys, ps) : b.pos ?? 0.5, zf, b.py ?? 0.5)} aria-hidden />}
              {sl.live && b && (b.k === 'clip' || b.k === 'vid' || b.k === 'photo') && <img className="sx-logo" src="/icons/emblem-dark-128.webp" alt="" />}
              {sl.live && b && (b.k === 'clip' || b.k === 'vid') && <div className="fx-live" style={{ left: 0, width: '100%' }} aria-hidden>
                {p?.score && <div className="fx-score" style={{ top: `${(SCORE_BOX[st.format].y / (st.format === 'v' ? 1920 : 1080)) * 100}%`, left: `calc(var(--u) * ${SCORE_BOX[st.format].x})`, width: `calc(var(--u) * ${SCORE_BOX[st.format].w})`, height: `calc(var(--u) * ${SCORE_BOX[st.format].h})` }} dangerouslySetInnerHTML={{ __html: scoreHtml(p.score, st.format, (n) => `calc(var(--u) * ${n})`) }} />}
                {frozen && <div key={`fz${sl.n}`} className="fx-flash" />}
                {frozen && p?.freeze?.n && <div key={`nm${sl.n}`} className="fx-t name low"><span>{p.freeze.n}</span></div>}
                {tx && <div key={`${sl.n}-${tx.t}${tx.w}`} className={`fx-t ${tx.k} ${tx.y}`}><span>{tx.w}</span></div>}
                {inReplay && <div className={`fx-tag${p?.score ? ' sc' : ''}`}><i />REPLAY</div>}</div>}
              {sl.live && b?.k === 'photo' && <div key={`p${sl.n}`} className="st-pphoto" style={{ backgroundImage: `url(${mediaUrl(b.key)})` }}>
                <img src={mediaUrl(b.key)} alt="" className={`st-move-${b.m ?? 'in'}`} style={{ animationDuration: `${b.d}s` }} /></div>}
              {spec && <Drawn key={`d${sl.n}`} spec={spec} format={st.format} draw={(f) => { draws.current[k] = f; }} onReady={() => info.current[k].drawn?.()} />}
              {sl.live && b?.k === 'text' && !spec && <div key={`t${sl.n}`} className={`st-tprev st-ptext ${b.st} ${b.bg}`}><Fit t={b.t} st={b.st} /></div>}
              {sl.live && step && 'end' in step && !spec && <div key={`e${sl.n}`} className={`st-tprev st-ptext st-endprev ${end.st} ${end.bg}`}>{end.t.trim() && <Fit t={end.t} st={end.st} low />}<EndLogo bg={end.bg} solo={!end.t.trim()} /></div>}
            </div>);
        })}
        <div ref={veil} className="st-veil" aria-hidden />
        <div ref={wave} className="st-pwave" aria-hidden />
        {wait && playing && !done && <span className="st-pwait" aria-hidden />}
        {!!steps.length && <button className={`sx-play${playing ? ' go' : ''}`} onClick={() => ctl.current?.toggle()} aria-label={playing ? t('Pause') : t('Lecture')}><Ico n="play" /></button>}
    </div>
  );
}

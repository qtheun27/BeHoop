// Studio : types, libellés et petits réglages communs à l'éditeur (Studio.tsx), à ses panneaux et à l'aperçu.
import { useEffect, useRef, useState } from 'react';
import { mediaUrl } from '../lib/api';
import { trPaint } from '../lib/trPaint';
import { loadIndex, type Club } from '../lib/data';
import { useSession } from '../lib/session';
import { useAsync } from '../ui/kit';
import { Ico, type IconName } from '../ui/icons';
import { t } from '../lib/i18n';
import type { TextAlign, TextLay, TextPos, TextSize } from '../../../shared/textLay';
import type { Highlight } from '../../../shared/highlights';
import { TEXT_FX, type TextFx } from '../../../shared/poster';
import { classicText, SFX, TRANSITIONS, TEXT_STYLES, TEXT_BGS, CARD_MIN, CARD_MAX, type Block, type SfxId, type Studio as StudioData, type TextBg, type TextStyle, type TrId } from '../../../shared/studio';

export interface SrcVideo { id: string; title: string; date: string; poster: string | null; master: string; /** lumière et couleurs déjà réglées */ look?: boolean; /** logo BeHoop incrusté dans l'image */ logo?: boolean; duration: number; home: string; away: string; team?: number | null; teams?: number[];
  visibility?: string; teamIdPrivate?: number | null; chapters: { title: string; start: number; end: number }[]; highlights?: Highlight[]; /** couleurs des deux équipes et scores connus à chaque fin de quart (0–0 : pas renseigné) */ colors?: [string, string]; scores?: [number, number][] }
export interface SrcMoment { id: string; matchVideoId: string; title: string; poster: string | null; key: string; net: number; visibility?: string; teamIdPrivate?: number | null }
export interface Sources { videos: SrcVideo[]; moments: SrcMoment[]; photos: { key: string; at: number }[] }
export type Item = Block & { u: string };
export interface Draft extends Omit<StudioData, 'items'> { items: Item[] }

export const uid = () => Math.random().toString(36).slice(2, 10);
export const dur = (x: number) => { const r = Math.round(x); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; };
export const secs = (x: number) => `${(Math.round(x * 10) / 10).toString().replace('.', ',')} s`;
export const msg = (e: unknown) => ((e as Error)?.message && !/^\d/.test((e as Error).message) ? (e as Error).message : t('Action impossible. Réessaie.'));
export const trLabel = (id?: TrId) => t(TRANSITIONS.find((x) => x.id === (id ?? 'cut'))?.label ?? 'Coupe nette');
export const vName = (v?: SrcVideo) => (v ? (v.home && v.away ? `${v.home} – ${v.away}` : v.title || t('Match')) : t('Vidéo supprimée'));
/** Fichier de l'appareil encore en cours d'envoi (lu sur place en attendant) */
export const isLocal = (b: Block) => (b.k === 'photo' || b.k === 'vid') && b.key.startsWith('blob:');

/** Lecture d'un bruitage (un seul à la fois) */
let sfxAudio: HTMLAudioElement | null = null;
export const stopSfx = () => sfxAudio?.pause();
const playSfx = (id: string) => { try { sfxAudio?.pause(); sfxAudio = new Audio(`${import.meta.env.BASE_URL}sfx/${id}.m4a`); sfxAudio.play().catch(() => {}); } catch { /* pas de son */ } };

/** Choix d'un bruitage (écoute en le touchant) */
export function SfxPick({ v, set }: { v?: SfxId | null; set: (x: SfxId | null) => void }) {
  return <>
    <div className="group-title mt">{t('Bruitage au début')}</div>
    <div className="chips st-sfx">
      <button className={`chip${!v ? ' on' : ''}`} onClick={() => set(null)}>{t('Aucun')}</button>
      {SFX.map((x) => <button key={x.id} className={`chip${v === x.id ? ' on' : ''}`} onClick={() => { set(x.id); playSfx(x.id); }}><Ico n="volume" />{t(x.label)}</button>)}
    </div>
  </>;
}
export function Dur({ v, set }: { v: number; set: (x: number) => void }) {
  return <>
    <div className="group-title mt">{t('Durée')}</div>
    <div className="seg">{[...new Set([1.5, 2, 3, 4, 5, 6, 8, v])].sort((a, b) => a - b).filter((x) => x >= CARD_MIN && x <= CARD_MAX).map((x) => <button key={x} className={v === x ? 'on' : ''} onClick={() => set(x)}>{secs(x)}</button>)}</div>
  </>;
}


const STYLE_LABEL: Record<TextStyle, string> = Object.fromEntries(TEXT_STYLES.map((x) => [x.id, x.label])) as Record<TextStyle, string>;
const SIZES: [TextSize | undefined, string][] = [['s', 'Petit'], ['m', 'Moyen'], [undefined, 'Grand'], ['x', 'Maxi']];
const ALIGNS: [TextAlign, string, IconName][] = [['l', 'À gauche', 'alignL'], ['c', 'Centré', 'alignC'], ['r', 'À droite', 'alignR'], ['j', 'Justifié', 'alignJ']];
const PLACES: [TextPos | undefined, string][] = [['t', 'Haut'], [undefined, 'Milieu'], ['b', 'Bas']];
/** Texte, style et fond d'un écran de texte ou de la carte de fin (appliqués tout de suite, visibles dans l'aperçu) */
export function TextFields({ x, set, empty, hint, placeholder }: { x: { t: string; st: TextStyle; bg: TextBg; fx?: TextFx } & TextLay; set: (p: Partial<{ t: string; st: TextStyle; bg: TextBg; fx?: TextFx } & TextLay>, tag?: string) => void; /** texte vide permis (carte de fin : logo seul) */ empty?: boolean; hint: string; placeholder: string }) {
  const [v, setV] = useState(x.t), [last, setLast] = useState(x.t);
  if (x.t !== last) { setLast(x.t); if (x.t !== v.trim()) setV(x.t); } // annulé ou rétabli
  // Un nouveau style ou un nouveau fond a toujours un effet (« Classique » = l'animation d'origine, réservée aux premiers styles)
  const look = (p: { st?: TextStyle; bg?: TextBg }) => set({ ...p, ...(!x.fx && !classicText({ ...x, ...p }) ? { fx: 'slam' as TextFx } : {}) });
  const al = x.al ?? (x.st === 'type' ? 'l' : 'c');
  return <><div className="sx-cols">
    <div><textarea className="field sx-area" rows={2} maxLength={120} value={v} aria-label={t('Texte')} placeholder={placeholder} onBlur={() => !empty && !v.trim() && setV(x.t)}
      onChange={(e) => { setV(e.target.value); if (empty || e.target.value.trim()) set({ t: e.target.value.trim() }, 'txt'); }} />
      <p className="sx-hint">{hint}</p>
      {!!v.trim() && <><div className="group-title">{t('Taille du texte')}</div>
        <div className="seg" role="group" aria-label={t('Taille du texte')}>{SIZES.map(([k, n]) => <button key={n} className={x.sz === k ? 'on' : ''} aria-pressed={x.sz === k} onClick={() => set({ sz: k })}>{t(n)}</button>)}</div>
        {x.fx !== 'roll' && <div className="sx-lay"><div><div className="group-title">{t('Alignement')}</div>
          <div className="seg" role="group" aria-label={t('Alignement')}>{ALIGNS.map(([k, n, i]) => <button key={k} className={al === k ? 'on' : ''} aria-pressed={al === k} aria-label={t(n)} title={t(n)} onClick={() => set({ al: k })}><Ico n={i} /></button>)}</div></div>
          <div><div className="group-title">{t('Position')}</div>
          <div className="seg" role="group" aria-label={t('Position')}>{PLACES.map(([k, n]) => <button key={n} className={x.va === k ? 'on' : ''} aria-pressed={x.va === k} onClick={() => set({ va: k })}>{t(n)}</button>)}</div></div></div>}</>}</div>
    <div><div className="group-title mt">{t('Style')}</div>
      <div className="chips st-styles">{TEXT_STYLES.map((y) => <button key={y.id} className={`chip${x.st === y.id ? ' on' : ''}`} onClick={() => look({ st: y.id })}>{t(STYLE_LABEL[y.id])}</button>)}</div>
      <div className="group-title">{t('Fond')}</div>
      <div className="st-bgs">{TEXT_BGS.map((y) => <button key={y.id} className={`st-bg ${y.id}${x.bg === y.id ? ' on' : ''}`} onClick={() => look({ bg: y.id as TextBg })} aria-label={t(y.label)} aria-pressed={x.bg === y.id} />)}</div></div>
  </div>
  <div className="group-title">{t('Effet')}</div>
  <div className="chips st-styles sx-fxs">{classicText(x) && <button className={`chip${!x.fx ? ' on' : ''}`} onClick={() => set({ fx: undefined })}>{t('Classique')}</button>}
    {TEXT_FX.map((y) => <button key={y.id} className={`chip${x.fx === y.id ? ' on' : ''}`} aria-pressed={x.fx === y.id} onClick={() => set({ fx: y.id })}>{t(y.label)}</button>)}</div></>;
}

/** Couleurs de la vague (gauche, droite) : celles d'un club suivi en un geste, ou au choix ; l'orange BeHoop reste au centre */
const WAVE_DEF: [string, string] = ['#f26a1b', '#3d8fdb'];
/** Couleurs de la vague d'un club : ses deux couleurs (la 2e remplacée par la 1re si elles sont trop proches) */
const near = (a: string, b: string) => { const x = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), y = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16)); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 60; };
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Le logo BeHoop (blanc) passe sur la couleur 1 : la plus foncée des deux si la 1re du club est trop claire */
export const clubWave = (c: { c1: string; c2: string }): [string, string] => {
  const a = c.c1.toLowerCase(), b = /^#[0-9a-f]{6}$/i.test(c.c2) && !near(c.c1, c.c2) ? c.c2.toLowerCase() : a;
  return lum(a) > 0.6 && lum(b) < lum(a) ? [b, a] : [a, b];
};
/** Club du montage, deviné d'après ses passages de match et ses Moments : l'équipe de chaque vidéo, sinon parmi les deux
 *  clubs du match celui qu'on suit ou dont on est membre ; le plus présent l'emporte */
export function montageClub(items: Block[], src: Sources | undefined, clubs: Club[] | undefined, mine: number[], myTeams: number[]): Club | null {
  if (!src || !clubs) return null;
  const byTeam = new Map<number, Club>();
  for (const c of clubs) for (const x of c.teams ?? []) byTeam.set(x.id, c);
  const own = new Set([...mine, ...myTeams.map((x) => byTeam.get(x)?.id ?? 0)]);
  const n = new Map<Club, number>();
  for (const b of items) {
    const vid = b.k === 'clip' ? b.v : b.k === 'moment' ? src.moments.find((m) => m.id === b.id)?.matchVideoId : undefined;
    const v = vid ? src.videos.find((x) => x.id === vid) : undefined;
    if (!v) continue;
    const c = v.team ? byTeam.get(v.team) : (() => { const l = [...new Set((v.teams ?? []).map((x) => byTeam.get(x)).filter((x): x is Club => !!x && own.has(x.id)))]; return l.length === 1 ? l[0] : undefined; })();
    if (c && /^#[0-9a-f]{6}$/i.test(c.c1)) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function WaveColors({ v, set, club, myTeams }: { v: [string, string] | null; set: (w: [string, string] | null) => void; club: Club | null; myTeams: number[] }) {
  const s = useSession();
  const idx = useAsync(() => loadIndex(), []);
  // Le club du montage d'abord, puis ceux de ses équipes et les clubs suivis
  const all = idx.data?.clubs ?? [];
  const clubs = [...new Set([club, ...all.filter((c) => (c.teams ?? []).some((x) => myTeams.includes(x.id))), ...all.filter((c) => s.followedClubs.includes(c.id))])]
    .filter((c): c is Club => !!c && /^#[0-9a-f]{6}$/i.test(c.c1)).filter((c, i, l) => l.findIndex((y) => y.id === c.id) === i);
  const [c1, c2] = v ?? WAVE_DEF;
  const of = clubWave;
  const same = (w: [string, string]) => w[0] === c1 && w[1] === c2;
  return <>
    <div className="group-title mt">{t('Couleurs de la vague')}</div>
    <div className="st-wavebar" style={{ '--w1': c1, '--w2': c2 } as React.CSSProperties} aria-hidden><span>{t('Couleur 1')}</span><span>{t('Couleur 2')}</span></div>
    <div className="chips mt">
      <button className={`chip${!v ? ' on' : ''}`} onClick={() => set(null)}><span className="st-wdots" style={{ '--w1': WAVE_DEF[0], '--w2': WAVE_DEF[1] } as React.CSSProperties} />BeHoop</button>
      {clubs.map((c) => { const w = of(c); return <button key={c.id} className={`chip${v && same(w) ? ' on' : ''}`} onClick={() => set(w)}>
        <span className="st-wdots" style={{ '--w1': w[0], '--w2': w[1] } as React.CSSProperties} />{c.short || c.name}</button>; })}
    </div>
    <div className="st-wpick">
      <label>{t('Couleur 1')}<input type="color" value={c1} onChange={(e) => set([e.target.value, c2])} /></label>
      <label>{t('Couleur 2')}<input type="color" value={c2} onChange={(e) => set([c1, e.target.value])} /></label>
    </div>
    <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>{t('Les mêmes couleurs pour toutes les vagues du montage. Le logo BeHoop passe sur la couleur 1.')}</p>
  </>;
}

/** Bibliothèque de transitions : chaque vignette montre l'effet (deux images A → B qui se répètent) */
/** Vignette d'une transition : le même dessin que l'aperçu et la vidéo, en boucle. Animations réduites dans l'appareil : image
 *  arrêtée au milieu de l'effet, qui ne bouge que pour la transition choisie ou sous la souris. */
function TrTile({ id, on }: { id: TrId; on: boolean }) {
  const a = useRef<HTMLElement>(null), b = useRef<HTMLElement>(null), k = useRef<HTMLElement>(null), w = useRef<HTMLElement>(null), [over, setOver] = useState(false);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches && !on && !over;
  useEffect(() => {
    const draw = (p: number) => { trPaint(id, p, a.current, b.current, k.current); if (w.current) w.current.style.transform = `translateX(${(p * 2 - 1) * 130}%) skewX(-12deg)`; };
    if (still) { draw(id === 'cut' ? 1 : 0.45); return; }
    let f = 0; const t0 = performance.now(), go = (n: number) => { draw(Math.min(1, Math.max(0, (((n - t0) / 1000) % 1.8 - 0.3) / 1.1))); f = requestAnimationFrame(go); };
    f = requestAnimationFrame(go); return () => cancelAnimationFrame(f);
  }, [id, still]);
  return <span className={`st-anim tr-${id}`} aria-hidden onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}><i className="a" ref={a}>A</i><i className="b" ref={b}>B</i><i className="k" ref={k} />{id === 'wave' && <i className="w" ref={w} />}</span>;
}
export function TransitionPick({ cur, onPick, wave, setWave, club, myTeams }: { cur: TrId; onPick: (tr: TrId, all: boolean) => void; wave: [string, string] | null; setWave: (w: [string, string] | null) => void; club: Club | null; myTeams: number[] }) {
  return <>
    {cur === 'wave' && <WaveColors v={wave} set={setWave} club={club} myTeams={myTeams} />}
    <button className="btn secondary small block sx-all" onClick={() => onPick(cur, true)}><Ico n="copy" />{t('Utiliser partout')} · {trLabel(cur)}</button>
    <div className="st-trs" style={{ '--w1': wave?.[0] ?? '#f07a1a', '--w2': wave?.[1] ?? '#1f4fd1' } as React.CSSProperties}>{TRANSITIONS.map((x) => (
      <button key={x.id} className={`st-trt${cur === x.id ? ' on' : ''}`} aria-pressed={cur === x.id} onClick={() => onPick(x.id, false)}>
        <TrTile id={x.id} on={cur === x.id} />
        <span className="st-trn">{t(x.label)}</span></button>))}</div>
  </>;
}
export const posterStyle = (k?: string | null) => (k ? { backgroundImage: `url(${mediaUrl(k)})` } : undefined);

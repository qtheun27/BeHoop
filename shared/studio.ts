// Studio BeHoop : montage libre en story-board (passages de matchs, Moments, photos, écrans de texte),
// avec transitions, bruitages et musique. Rendu par ops/render/studio.ts ; rangé dans bestofs/{id} (kind « studio »).

import { cleanLay, type TextLay } from './textLay';
import { cleanPoster, TEXT_FX, type PosterData, type TextFx } from './poster';

export const STUDIO_MAX_ITEMS = 40, STUDIO_SECONDS = 180;
export const CLIP_MIN = 1, CLIP_MAX = 60, CARD_MIN = 1, CARD_MAX = 10;
/** Durée d'une transition (s) : les deux blocs se chevauchent pendant ce temps */
export const TR_LEN = 0.5;
export const STUDIO_END = 2.5;

/** Bruitages (fichiers web/public/sfx/{id}.m4a, générés par ops/sfx.ts) */
export const SFX = [
  { id: 'ballon', label: 'Ballon' }, { id: 'sifflet', label: 'Sifflet' }, { id: 'buzzer', label: 'Buzzer' }, { id: 'filet', label: 'Filet' },
  { id: 'applaudissements', label: 'Applaudissements' }, { id: 'crissement', label: 'Baskets' }, { id: 'whoosh', label: 'Whoosh' },
  { id: 'impact', label: 'Impact' }, { id: 'montee', label: 'Montée' }, { id: 'tambour', label: 'Roulement de tambour' },
  { id: 'coeur', label: 'Battements de cœur' }, { id: 'chrono', label: 'Chrono' }, { id: 'cloche', label: 'Cloche' },
  { id: 'declic', label: 'Appareil photo' }, { id: 'glitch', label: 'Glitch' },
  // Faits par ops/music/fx.py
  { id: 'dunk', label: 'Dunk' }, { id: 'trois-points', label: 'Trois points' }, { id: 'contre', label: 'Contre' }, { id: 'buzzer-beater', label: 'Buzzer beater' },
  { id: 'tribune', label: 'Tribune qui frappe' }, { id: 'foule', label: 'Foule en feu' }, { id: 'montee-impact', label: 'Montée et impact' },
] as const;
export type SfxId = (typeof SFX)[number]['id'];
const SFX_IDS = new Set<string>(SFX.map((s) => s.id));

/** Transitions : « cut » coupe nette, « wave » la vague BeHoop, les autres sont des transitions FFmpeg (xfade) */
export const TRANSITIONS = [
  { id: 'cut', label: 'Coupe nette' }, { id: 'wave', label: 'Vague BeHoop' }, { id: 'fade', label: 'Fondu' },
  { id: 'fadeblack', label: 'Fondu au noir' }, { id: 'fadewhite', label: 'Flash blanc' }, { id: 'dissolve', label: 'Dissolution' },
  { id: 'slideleft', label: 'Glisser à gauche' }, { id: 'slideright', label: 'Glisser à droite' }, { id: 'slideup', label: 'Glisser vers le haut' },
  { id: 'smoothleft', label: 'Balayage doux' }, { id: 'wipeleft', label: 'Volet' }, { id: 'circleopen', label: 'Cercle' },
  { id: 'zoomin', label: 'Zoom' }, { id: 'radial', label: 'Radar' }, { id: 'pixelize', label: 'Pixels' }, { id: 'hblur', label: 'Flou' },
  { id: 'diagtl', label: 'Diagonale' }, { id: 'horzopen', label: 'Rideau' }, { id: 'squeezeh', label: 'Écrasement' },
] as const;
export type TrId = (typeof TRANSITIONS)[number]['id'];
const TR_IDS = new Set<string>(TRANSITIONS.map((x) => x.id));
/** Transition à chevauchement (les deux blocs se superposent pendant TR_LEN) */
export const overlaps = (tr: TrId | undefined) => !!tr && tr !== 'cut' && tr !== 'wave';

export const TEXT_STYLES = [{ id: 'impact', label: 'Impact' }, { id: 'clean', label: 'Sobre' }, { id: 'neon', label: 'Néon' }, { id: 'stamp', label: 'Tampon' },
  { id: 'type', label: 'Machine à écrire' }, { id: 'band', label: 'Bandeau' },
  { id: 'brush', label: 'Pinceau' }, { id: 'torn', label: 'Papier déchiré' }, { id: 'college', label: 'College' }, { id: 'retro', label: 'Rétro' }, { id: 'comics', label: 'Comics' }, { id: 'chalk', label: 'Craie' },
  { id: 'gold', label: 'Or' }, { id: 'marker', label: 'Feutre' }, { id: 'outline', label: 'Contour' }] as const;
export type TextStyle = (typeof TEXT_STYLES)[number]['id'];
export const TEXT_BGS = [{ id: 'black', label: 'Noir' }, { id: 'orange', label: 'Orange' }, { id: 'blue', label: 'Bleu' }, { id: 'white', label: 'Blanc' },
  { id: 'red', label: 'Rouge' }, { id: 'green', label: 'Vert' }, { id: 'grad', label: 'Dégradé BeHoop' },
  { id: 'wood', label: 'Parquet' }, { id: 'brick', label: 'Briques' }, { id: 'slate', label: 'Ardoise' }, { id: 'paper', label: 'Papier' }, { id: 'ink', label: 'Encre' }, { id: 'arena', label: 'Aréna' }, { id: 'party', label: 'Fête' }] as const;
/** Styles et fonds d'avant la bibliothèque d'effets : sans effet choisi (fx), leur animation d'origine est gardée */
const OLD_ST = new Set<string>(TEXT_STYLES.slice(0, 6).map((x) => x.id)), OLD_BG = new Set<string>(TEXT_BGS.slice(0, 7).map((x) => x.id));
export const classicText = (x: { st: string; bg: string }) => OLD_ST.has(x.st) && OLD_BG.has(x.bg);
/** Effet gardé s'il est connu ; un nouveau style ou un nouveau fond en a toujours un */
const cleanTextFx = (fx: unknown, x: { st: string; bg: string }): { fx?: TextFx } => (TEXT_FX.some((y) => y.id === fx) ? { fx: fx as TextFx } : classicText(x) ? {} : { fx: 'slam' });
/** Mouvement d'une photo : zoom avant, zoom arrière, panoramique ou fixe */
export const PHOTO_MOVES = [{ id: 'in', label: 'Zoom avant' }, { id: 'out', label: 'Zoom arrière' }, { id: 'pan', label: 'Panoramique' }, { id: 'none', label: 'Fixe' }] as const;
export type PhotoMove = (typeof PHOTO_MOVES)[number]['id'];
export type TextBg = (typeof TEXT_BGS)[number]['id'];

interface Common { sfx?: SfxId | null; tr?: TrId; /** la musique sur mesure explose à cet instant de l'élément (s) ; un seul par montage */ hit?: number }
/** Passage d'une vidéo de match (temps en secondes dans la vidéo) */
export interface BClip extends Common, ClipFx { k: 'clip'; v: string; s: number; e: number; fit?: 'fit' | 'full'; pos?: number; keys?: CropPt[]; snd?: boolean; zf?: number; py?: number }
/** Effets d'un passage, comme dans les Moments : textes animés (t s depuis le début du passage), replay au ralenti des
 *  n dernières secondes (ajouté après le passage, dure 2n), zoom sur l'action à l'instant zoom */
export interface ClipText { t: number; w: string; k: 'hit' | 'free'; y: 'top' | 'mid' | 'low' }
export interface ClipFx { texts?: ClipText[]; replay?: number; zoom?: number;
  /** ralenti progressif autour de cet instant (s du passage) : la vitesse baisse de moitié puis remonte */ slow?: number;
  /** arrêt sur image à l'instant t, avec le prénom (facultatif) */ freeze?: ClipFreeze; /** bandeau du score pendant le passage */ score?: ClipScore }
export interface ClipFreeze { t: number; n?: string }
export interface ClipScore { h: string; a: string; hs: number; as: number; /** quart-temps, 5 = prolongation */ q?: number; hc?: string; ac?: string }
/** Arrêt sur image : durée ajoutée au passage */
export const FREEZE_LEN = 1.8;
/** Ralenti progressif : freinage (SLOW_R s de vidéo), moitié de vitesse (SLOW_H), reprise (SLOW_R) */
const SLOW_R = 0.4, SLOW_H = 1;
export const SLOW_SRC = 2 * SLOW_R + SLOW_H, SLOW_ADD = SLOW_R + SLOW_H;
type Timed = { s: number; e: number } & ClipFx;
/** Début du ralenti dans le passage (gardé entier dans le passage) ; null si aucun */
export const slowAt = (b: Timed) => (b.slow == null || b.e - b.s < SLOW_SRC ? null : Math.min(b.e - b.s - SLOW_SRC, Math.max(0, b.slow - SLOW_SRC / 2)));
/** Instant de l'arrêt sur image dans le passage ; null si aucun */
export const freezeAt = (b: Timed) => (b.freeze ? Math.min(b.e - b.s - 0.15, Math.max(0.05, b.freeze.t)) : null);
/** Temps ajouté par le ralenti après r s de passage (freinage et reprise en pente régulière) */
const slowAdd = (b: Timed, r: number) => { const a = slowAt(b); if (a == null) return 0; const x = r - a, y = SLOW_SRC - x;
  return x <= 0 ? 0 : x < SLOW_R ? (x * x) / (2 * SLOW_R) : x <= SLOW_R + SLOW_H ? x - SLOW_R / 2 : y > 0 ? SLOW_ADD - (y * y) / (2 * SLOW_R) : SLOW_ADD; };
/** Vitesse de lecture à r s du passage (1 normale, 0,5 au creux du ralenti) */
export const paceAt = (b: Timed, r: number) => { const a = slowAt(b); if (a == null) return 1; const x = r - a, y = SLOW_SRC - x; return x <= 0 || y <= 0 ? 1 : 1 / (1 + Math.min(1, x / SLOW_R, y / SLOW_R)); };
/** r s dans la vidéo d'origine du passage → temps dans le passage monté (ralenti et arrêt sur image compris) */
export const toOut = (b: Timed, r: number) => { const f = freezeAt(b); return r + slowAdd(b, r) + (f != null && r > f ? FREEZE_LEN : 0); };
/** Inverse de toOut : pendant l'arrêt sur image, l'instant de l'arrêt */
export const toSrc = (b: Timed, o: number) => {
  const f = freezeAt(b), len = b.e - b.s; let x = o;
  if (f != null) { const z = f + slowAdd(b, f); if (o > z) { if (o <= z + FREEZE_LEN) return f; x = o - FREEZE_LEN; } }
  let lo = 0, hi = len; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (m + slowAdd(b, m) < x) lo = m; else hi = m; }
  return Math.min(len, Math.max(0, hi));
};
/** Même calcul pour FFmpeg (T : temps de l'image) */
export const slowExpr = (b: Timed) => { const a = slowAt(b); if (a == null) return 'T'; const x = `(T-${a.toFixed(3)})`, y = `(${(a + SLOW_SRC).toFixed(3)}-T)`;
  return `T+if(lte(${x},0),0,if(lt(${x},${SLOW_R}),${x}*${x}/${2 * SLOW_R},if(lte(${x},${SLOW_R + SLOW_H}),${x}-${SLOW_R / 2},if(gt(${y},0),${SLOW_ADD}-${y}*${y}/${2 * SLOW_R},${SLOW_ADD}))))`; };
/** Durée d'un passage monté, sans son replay */
export const passLen = (b: Timed) => { const l = b.e - b.s; return l + (slowAt(b) != null ? SLOW_ADD : 0) + (b.freeze ? FREEZE_LEN : 0); };
export const FX_WORDS = ['SWISH !', 'AND ONE', '3 POINTS', 'DUNK !', 'CONTRE !', 'BUZZER BEATER', 'CROSSOVER', 'ALLEY-OOP', 'CLUTCH', 'ON FIRE', 'STEAL !', 'GAME WINNER', 'QUELLE PASSE !', 'BOOM !', 'MVP'];
/** Point de cadrage (plein écran vertical) : à t s du début du passage, cadre à pos (0 gauche → 1 droite) ; le cadre glisse de point en point */
export interface CropPt { t: number; pos: number }
/** Un de ses Moments, tel qu'il a été monté */
export interface BMoment extends Common { k: 'moment'; id: string }
/** Photo : de sa bibliothèque (photos/…) ou envoyée depuis l'appareil (clips/{uid}/studio/…) */
export interface BPhoto extends Common { k: 'photo'; key: string; d: number; m?: PhotoMove }
export interface BText extends Common, TextLay { k: 'text'; t: string; st: TextStyle; bg: TextBg; d: number; /** effet d'apparition (posterDraw.ts) ; absent = animation d'origine du style */ fx?: TextFx }
/** Affiche animée (match, score, tournoi, fête…) : voir poster.ts */
export interface BPoster extends Common { k: 'poster'; p: PosterData; d: number }
/** « À compléter » : repère venu d'un plan importé (ex. « affiche des demi-finales ») ; à remplacer avant le rendu */
export interface BNote extends Common { k: 'note'; t: string }
/** Vidéo envoyée depuis l'appareil (clips/{uid}/studio/…, privée) : passage s → e ; n = durée du fichier (affichage) */
export interface BVid extends Common, ClipFx { k: 'vid'; key: string; s: number; e: number; n?: number; fit?: 'fit' | 'full'; pos?: number; keys?: CropPt[]; snd?: boolean; zf?: number; py?: number }
export type Block = BClip | BMoment | BPhoto | BText | BNote | BVid | BPoster;
/** Clé d'une vidéo de l'appareil (dossier privé de l'auteur) */
export const VID_KEY = /^clips\/[\w-]+\/studio\/[\w-]+\.(mp4|mov|m4v|webm)$/;
/** Taille maximale d'une vidéo envoyée depuis l'appareil (1 Go) */
export const VID_MAX_BYTES = 1_000_000_000;
/** Fichiers envoyés depuis l'appareil pour ce montage (photos et vidéos du dossier privé de l'auteur) */
export const deviceKeys = (items: Block[] | undefined, uid: string) =>
  (items ?? []).flatMap((x) => ((x.k === 'photo' || x.k === 'vid') && x.key.startsWith(`clips/${uid}/studio/`) ? [x.key] : []));
/** Morceau du catalogue (titre et artiste gardés pour l'affichage ; le serveur relit le morceau au rendu) */
export interface StudioMusic { id: string; /** départ dans le morceau (s) ; négatif avec loop */ start: number; /** intro répétée [début, longueur] (s) : l'explosion tombe plus tard que dans le morceau (shared/musicFit.ts trackAt) */ loop?: [number, number]; title?: string; artist?: string; audio?: string; /** durée du morceau (s) */ dur?: number; /** équilibre musique (1) / vidéos (0), voir mixGains */ mix?: number; /** la musique baisse quand le son des vidéos monte (public, cris) */ duck?: boolean }
/** Carte de fin personnalisée : texte (sinon le titre), style et fond comme un écran de texte */
export interface StudioEnd extends TextLay { t: string; st: TextStyle; bg: TextBg; fx?: TextFx }
export type Mute = 'music' | 'all';
export interface Studio { title: string; text?: string; format: 'v' | 'h'; items: Block[]; music?: StudioMusic | null; matchSound?: boolean; /** son coupé dans la vidéo sans rien perdre des réglages : la musique seule, ou tout */ mute?: Mute; endCard?: boolean; end?: StudioEnd | null; /** Couleurs de la vague (gauche, droite) ; null = celles de BeHoop (choisi) ; absent = d'office celles du club du montage dans le Studio */ wave?: [string, string] | null }

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : NaN);
const r1 = (x: number) => Math.round(x * 10) / 10;
/** Début, fin et durées : au centième (coupes calées sur le rythme) */
const r2 = (x: number) => Math.round(x * 100) / 100;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** Effets valides d'un passage de durée len */
const cleanFx = (b: any, len: number): ClipFx => {
  const texts = (Array.isArray(b?.texts) ? b.texts : []).slice(0, 8).map((x: any) => ({ t: r1(num(x?.t)), w: String(x?.w ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
    k: x?.k === 'free' ? 'free' : 'hit', y: x?.y === 'top' || x?.y === 'low' ? x.y : 'mid' } as ClipText)).filter((x: ClipText) => x.w && x.t >= 0 && x.t <= len);
  const rp = num(b?.replay), z = num(b?.zoom), sl = num(b?.slow), fz = num(b?.freeze?.t), nm = String(b?.freeze?.n ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);
  const sc = b?.score && typeof b.score === 'object' ? b.score : null, name = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 24), pts = (x: unknown) => Math.min(250, Math.max(0, Math.round(num(x) || 0))), col = (x: unknown) => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : undefined);
  return { ...(texts.length ? { texts } : {}), ...(rp === 2 || rp === 3 ? { replay: Math.min(rp, Math.floor(len)) } : {}), ...(z >= 0 && z <= len ? { zoom: r1(z) } : {}),
    ...(sl >= 0 && sl <= len && len >= SLOW_SRC ? { slow: r1(sl) } : {}), ...(fz >= 0 && fz <= len ? { freeze: { t: r1(fz), ...(nm ? { n: nm } : {}) } } : {}),
    ...(sc && name(sc.h) && name(sc.a) ? { score: { h: name(sc.h), a: name(sc.a), hs: pts(sc.hs), as: pts(sc.as), ...([1, 2, 3, 4, 5].includes(sc.q) ? { q: sc.q } : {}), ...(col(sc.hc) ? { hc: col(sc.hc) } : {}), ...(col(sc.ac) ? { ac: col(sc.ac) } : {}) } } : {}) };
};
/** Recadrage zoomé (plein écran) : zf de 1 à 2 (agrandissement), py 0 haut → 1 bas (hauteur du cadre) */
const cleanFrame = (b: any): { zf?: number; py?: number } => {
  const z = Math.round(clamp(num(b?.zf) || 1, 1, 2) * 100) / 100, y = num(b?.py);
  return { ...(z > 1.01 ? { zf: z } : {}), ...(Number.isFinite(y) && Math.abs(y - 0.5) > 0.005 ? { py: Math.round(clamp(y, 0, 1) * 100) / 100 } : {}) };
};
/** Points de cadrage valides (30 au plus, dans le passage), triés ; absents si aucun */
const cleanKeys = (x: unknown, len: number): { keys?: CropPt[] } => {
  if (!Array.isArray(x)) return {};
  const k = x.slice(0, 30).map((p) => ({ t: r1(num(p?.t)), pos: Math.round(num(p?.pos) * 100) / 100 }))
    .filter((p) => p.t >= 0 && p.t <= len + 0.05 && p.pos >= 0 && p.pos <= 1).sort((a, b) => a.t - b.t)
    .filter((p, i, a) => i === 0 || p.t > a[i - 1].t);
  return k.length ? { keys: k } : {};
};

/** Départ de la musique, avec ou sans intro répétée */
const cleanStart = (m: any): { start: number; loop?: [number, number] } => { const s = num(m.start) || 0, a = num(m.loop?.[0]), l = num(m.loop?.[1]);
  return Array.isArray(m.loop) && a >= 0 && a <= 600 && l >= 1 && l <= 600 ? { start: r2(clamp(s, -STUDIO_SECONDS, 3600)), loop: [Math.round(a * 1000) / 1000, Math.round(l * 1000) / 1000] } : { start: Math.max(0, r2(s)) }; };
/** Nettoie un montage reçu (appli → serveur) ; null si invalide. Les durées des Moments sont vérifiées par le serveur. */
export function cleanStudio(x: any): { ok: true; s: Studio } | { ok: false; err: string } {
  if (!x || typeof x !== 'object') return { ok: false, err: 'Montage invalide' };
  const items: Block[] = [];
  const raw = Array.isArray(x.items) ? x.items : [];
  if (raw.length > STUDIO_MAX_ITEMS) return { ok: false, err: `${STUDIO_MAX_ITEMS} éléments au maximum` };
  for (const b of raw) {
    const c: Common = {};
    if (typeof b?.sfx === 'string' && SFX_IDS.has(b.sfx)) c.sfx = b.sfx as SfxId;
    if (typeof b?.tr === 'string' && TR_IDS.has(b.tr)) c.tr = b.tr as TrId;
    if (b?.hit != null && num(b.hit) >= 0 && !items.some((y) => y.hit != null)) c.hit = r2(Math.min(num(b.hit), CLIP_MAX * 2));
    if (b?.k === 'clip') {
      const s = num(b.s), e = num(b.e);
      if (typeof b.v !== 'string' || !/^[a-z0-9]{8,32}$/.test(b.v) || !(s >= 0) || !(e > s)) return { ok: false, err: 'Passage invalide' };
      if (e - s < CLIP_MIN - 0.01 || e - s > CLIP_MAX + 0.01) return { ok: false, err: `Un passage dure de ${CLIP_MIN} à ${CLIP_MAX} s` };
      items.push({ k: 'clip', v: b.v, s: r2(s), e: r2(e), fit: b.fit === 'full' ? 'full' : 'fit', pos: clamp(Number.isFinite(num(b.pos)) ? num(b.pos) : 0.5, 0, 1),
        ...(b.fit === 'full' ? { ...cleanKeys(b.keys, e - s), ...cleanFrame(b) } : {}), snd: b.snd !== false, ...cleanFx(b, e - s), ...c });
    } else if (b?.k === 'moment') {
      if (typeof b.id !== 'string' || !/^[a-f0-9]{16}$/.test(b.id)) return { ok: false, err: 'Moment invalide' };
      items.push({ k: 'moment', id: b.id, ...c });
    } else if (b?.k === 'photo') {
      if (typeof b.key !== 'string' || b.key.includes('..') || !/^(photos\/(public|team-\d+)\/|clips\/[\w-]+\/studio\/)[\w./-]+\.(jpe?g|png|webp)$/.test(b.key)) return { ok: false, err: 'Photo invalide' };
      items.push({ k: 'photo', key: b.key, d: r2(clamp(num(b.d) || 3, CARD_MIN, CARD_MAX)), m: PHOTO_MOVES.some((y) => y.id === b.m) ? b.m : 'in', ...c });
    } else if (b?.k === 'text') {
      const t = String(b.t ?? '').replace(/\s+\n/g, '\n').trim().slice(0, 120);
      if (!t) return { ok: false, err: 'Écran de texte vide' };
      const st = TEXT_STYLES.find((y) => y.id === b.st)?.id ?? 'impact', bg = TEXT_BGS.find((y) => y.id === b.bg)?.id ?? 'black';
      items.push({ k: 'text', t, st, bg, d: r2(clamp(num(b.d) || 3, CARD_MIN, CARD_MAX)), ...cleanTextFx(b.fx, { st, bg }), ...cleanLay(b), ...c });
    } else if (b?.k === 'poster') {
      const p = cleanPoster(b.p); if (!p) return { ok: false, err: 'Affiche vide : ajoute un titre ou un club' };
      items.push({ k: 'poster', p, d: r2(clamp(num(b.d) || 5, CARD_MIN, CARD_MAX)), ...c });
    } else if (b?.k === 'vid') {
      const s = num(b.s), e = num(b.e), n = num(b.n);
      if (typeof b.key !== 'string' || b.key.includes('..') || !VID_KEY.test(b.key) || !(s >= 0) || !(e > s)) return { ok: false, err: 'Vidéo invalide' };
      if (e - s < CLIP_MIN - 0.01 || e - s > CLIP_MAX + 0.01) return { ok: false, err: `Un passage dure de ${CLIP_MIN} à ${CLIP_MAX} s` };
      items.push({ k: 'vid', key: b.key, s: r2(s), e: r2(e), ...(n > 0 ? { n: r1(n) } : {}), fit: b.fit === 'full' ? 'full' : 'fit',
        pos: clamp(Number.isFinite(num(b.pos)) ? num(b.pos) : 0.5, 0, 1), ...(b.fit === 'full' ? { ...cleanKeys(b.keys, e - s), ...cleanFrame(b) } : {}), snd: b.snd !== false, ...cleanFx(b, e - s), ...c });
    } else if (b?.k === 'note') {
      items.push({ k: 'note', t: String(b.t ?? '').trim().slice(0, 200) || 'À compléter', ...c });
    } else return { ok: false, err: 'Élément inconnu' };
  }
  const music = x.music && typeof x.music.id === 'string' && /^(\d{1,12}|bh-[a-z]{3,12})$/.test(x.music.id)
    ? { id: x.music.id, ...cleanStart(x.music), title: String(x.music.title ?? '').slice(0, 120), artist: String(x.music.artist ?? '').slice(0, 120),
      // Lien d'écoute (aperçu dans l'appli seulement : le serveur relit le morceau au rendu)
      ...(typeof x.music.audio === 'string' && /^https:\/\/[a-z0-9.-]+\.jamendo\.com\/[^\s"'<>]{1,400}$/.test(x.music.audio) ? { audio: x.music.audio } : {}),
      ...(num(x.music.dur) > 0 ? { dur: Math.round(num(x.music.dur)) } : {}), ...(num(x.music.mix) >= 0 ? { mix: Math.min(1, r2(num(x.music.mix))) } : {}), ...(x.music.duck === true ? { duck: true } : {}) } : null;
  return { ok: true, s: { title: String(x.title ?? '').trim().slice(0, 80), text: String(x.text ?? '').trim().slice(0, 500), format: x.format === 'h' ? 'h' : 'v', items, music,
    matchSound: x.matchSound !== false, ...(x.mute === 'all' || (x.mute === 'music' && music) ? { mute: x.mute as Mute } : {}), endCard: x.endCard !== false,
    ...(Array.isArray(x.wave) && x.wave.length === 2 && x.wave.every((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ? { wave: [x.wave[0].toLowerCase(), x.wave[1].toLowerCase()] as [string, string] } : x.wave === null ? { wave: null } : {}),
    ...(x.end && typeof x.end === 'object' ? { end: { t: String(x.end.t ?? '').replace(/\s+\n/g, '\n').trim().slice(0, 120), st: TEXT_STYLES.some((y) => y.id === x.end.st) ? x.end.st : 'impact', bg: TEXT_BGS.some((y) => y.id === x.end.bg) ? x.end.bg : 'black', ...cleanTextFx(x.end.fx, { st: TEXT_STYLES.some((y) => y.id === x.end.st) ? x.end.st : 'impact', bg: TEXT_BGS.some((y) => y.id === x.end.bg) ? x.end.bg : 'black' }), ...cleanLay(x.end) } } : {}) } };
}

/** Montage tel qu'on l'entend : musique coupée = absente, ses réglages restent dans le montage enregistré */
export const heard = <T extends Pick<Studio, 'music' | 'mute'>>(s: T): T => (s.mute ? { ...s, music: null } : s);

/** Nouveau début ou fin d'un passage : textes, zoom et points de cadrage restent sur la même image de la vidéo */
export function retime<T extends BClip | BVid>(b: T, s: number, e: number): T {
  const d = b.s - s, len = e - s, r = (x: number) => Math.round((x + d) * 10) / 10;
  const texts = b.texts?.map((x) => ({ ...x, t: r(x.t) })).filter((x) => x.t >= 0 && x.t < len), z = b.zoom != null ? r(b.zoom) : undefined, sl = b.slow != null ? r(b.slow) : undefined, fz = b.freeze ? r(b.freeze.t) : undefined, hit = b.hit ? Math.max(0, r(b.hit)) : b.hit;
  let keys = b.keys?.map((x) => ({ ...x, t: r(x.t) }));
  if (keys?.length) { const before = keys.filter((x) => x.t < 0), inside = keys.filter((x) => x.t >= 0 && x.t <= len);
    // Le cadre garde la position d'avant la coupe
    keys = before.length && inside[0]?.t !== 0 ? [{ t: 0, pos: before[before.length - 1].pos }, ...inside] : inside.length ? inside : [{ t: 0, pos: keys[0].pos }]; }
  return { ...b, s, e, ...(hit != null ? { hit } : {}), texts: texts?.length ? texts : undefined, keys: keys?.length ? keys : undefined, zoom: z != null && z >= 0 && z < len ? z : undefined,
    slow: sl != null && sl >= 0 && sl < len && len >= SLOW_SRC ? sl : undefined, freeze: fz != null && fz >= 0 && fz < len ? { ...b.freeze!, t: fz } : undefined, replay: b.replay && b.replay <= len ? b.replay : undefined };
}

/** Durée d'un bloc (Moment : durée fournie, sans sa carte de fin) */
export const blockLen = (b: Block, momentLen: (id: string) => number) => (b.k === 'clip' || b.k === 'vid' ? passLen(b) + 2 * (b.replay ?? 0) : b.k === 'moment' ? momentLen(b.id) : b.k === 'note' ? 0 : b.d);

/** Ligne de temps : début de chaque bloc dans la vidéo finale et durée totale (transitions à chevauchement déduites) */
export function timeline(items: Block[], momentLen: (id: string) => number, endCard = true) {
  const starts: number[] = []; let t = 0;
  items.forEach((b, i) => {
    if (i > 0 && overlaps(items[i - 1].tr)) t -= TR_LEN;
    starts.push(Math.round(t * 100) / 100); t += blockLen(b, momentLen);
  });
  if (endCard && items.length) { if (overlaps(items[items.length - 1].tr)) t -= TR_LEN; t += STUDIO_END; }
  return { starts, total: Math.round(t * 100) / 100 };
}

/** Lecture d'un temps tapé comme dans un tableur : 39'19, 39:19, 1:02:03, 125 (secondes), 39'19"5 */
export function parseTime(s: string): number | null {
  const m = /^\s*(?:(\d+)\s*[:hH]\s*)?(\d+)\s*['’:mM]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["”sS])?\s*$/.exec(s) ?? null;
  if (m) { const h = Number(m[1] ?? 0), mi = Number(m[2]), se = Number(m[3].replace(',', '.')); return se < 60 ? h * 3600 + mi * 60 + se : null; }
  const n = /^\s*(\d+(?:[.,]\d+)?)\s*s?\s*$/.exec(s);
  return n ? Number(n[1].replace(',', '.')) : null;
}
/** « 39'19-39'24 » → [début, fin] */
export function parseRange(s: string): [number, number] | null {
  const p = s.split(/\s*[-–—à]\s*/);
  if (p.length !== 2) return null;
  const a = parseTime(p[0]), b = parseTime(p[1]);
  return a != null && b != null && b > a ? [a, b] : null;
}
export const fmtTime = (x: number) => { const m = Math.floor(x / 60), s = x - m * 60; return `${m}'${s < 10 ? '0' : ''}${Number.isInteger(s) ? s : s.toFixed(1)}`; };

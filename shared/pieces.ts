// Longues vidéos (match entier, mi-temps, quart d'une traite) : partagées en morceaux de quelques minutes, préparés puis
// assemblés en parallèle, et remis bout à bout sans fondu ni coupure visible. Rien ne change pour une vidéo courte.
import type { MediaItem } from './types';
import { quarterItems } from './quarters';

export const PIECE_MAX = 420, PIECE_LEN = 300;
/** Morceau : cut = son passage ; whole = passage complet dont il vient (lumière et volume mesurés dessus : mêmes réglages
 *  pour tous les morceaux) ; cont = suite directe du précédent ; exact = suivi d'une suite (durée exacte, sans fondu) */
export type Piece = MediaItem & { whole?: { start: number; end: number }; cont?: boolean; exact?: boolean };
export const pieceLen = (m: MediaItem) => (m.cut ? m.cut.end - m.cut.start : m.duration ?? 60);

export function splitLong(videos: MediaItem[], max = PIECE_MAX, size = PIECE_LEN): Piece[] {
  return videos.flatMap((m): Piece[] => {
    const start = m.cut?.start ?? 0, len = pieceLen(m);
    if (!m.cut && !m.duration || !(len > max)) return [m];
    const n = Math.ceil(len / size), step = Math.floor(len / n); // coupes à la seconde ronde : pile sur une image
    return Array.from({ length: n }, (_, i) => ({ ...m, id: `${m.id}_p${n}_${i}`, order: (m.order ?? 0) + i / 1e5, segs: null,
      // Dernier morceau d'une vidéo entière : jusqu'au bout du fichier (la durée annoncée peut être un peu courte)
      cut: { start: start + i * step, end: i < n - 1 ? start + (i + 1) * step : m.cut ? m.cut.end : start + len + 5 },
      whole: { start, end: start + len }, cont: i > 0, exact: i < n - 1 }));
  });
}

/** Séquence à assembler d'un seul tenant : tout un quart, ou une partie d'un quart long (coupée entre deux morceaux d'une
 *  même vidéo, jamais au milieu d'un fondu). at : début dans le quart (pour la suite de l'animation du logo) */
export interface Unit { q: number; items: Piece[]; at: number; head: boolean; tail: boolean; len: number }
export function unitsOf(videos: Piece[], max = PIECE_MAX): Unit[] {
  const out: Unit[] = [];
  for (let q = 1; q <= 4; q++) {
    const mine: Unit[] = [];
    for (const m of quarterItems(videos, q)) {
      const u = mine.at(-1), l = pieceLen(m);
      if (u && !(m.cont && u.len + l > max)) { u.items.push(m); u.len += l; }
      else mine.push({ q, items: [m], at: u ? u.at + u.len : 0, head: !u, tail: false, len: l });
    }
    if (mine.length) mine.at(-1)!.tail = true;
    out.push(...mine);
  }
  return out;
}
/** Répartit entre n machines, le plus long d'abord, chacun vers la moins chargée (même résultat sur toutes les machines) */
export function spread<T>(items: T[], n: number, len: (x: T) => number, id: (x: T) => string): T[][] {
  const out = Array.from({ length: n }, () => [] as T[]), load = Array(n).fill(0);
  for (const v of [...items].sort((a, b) => len(b) - len(a) || id(a).localeCompare(id(b)))) {
    const i = load.indexOf(Math.min(...load)); out[i].push(v); load[i] += len(v);
  }
  return out;
}

/** Planches de score du montage : celle du quart N seulement si le quart N+1 a été filmé. Une vidéo du match entier donne
 *  donc avant-match, vidéo, fin ; deux vidéos (une par mi-temps, Q1 et Q3) : le score de la mi-temps entre les deux. */
export function montageOrder(hasContent: (q: number) => boolean): { kind: 'planche' | 'quarter'; key: string; chapter: string }[] {
  const out: { kind: 'planche' | 'quarter'; key: string; chapter: string }[] = [{ kind: 'planche', key: 'pre', chapter: 'Avant-match' }];
  for (let q = 1; q <= 4; q++) {
    if (hasContent(q)) out.push({ kind: 'quarter', key: String(q), chapter: `Q${q}` });
    if (q < 4 && hasContent(q + 1)) out.push({ kind: 'planche', key: `q${q}`, chapter: `Q${q}` });
  }
  return [...out, { kind: 'planche', key: 'fin', chapter: 'Fin' }];
}

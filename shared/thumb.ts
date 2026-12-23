// Miniatures d'un montage du Studio : une image du début et une de la fin, avec le texte en entier (jamais au milieu de son animation).
import { blockLen, passLen, STUDIO_END, timeline, toOut, type Block } from './studio';

export const THUMBS = ['start', 'end'] as const;
export type ThumbId = (typeof THUMBS)[number];
export interface ThumbPlan { start: number; end: number; /** images sans aucune photo ni vidéo (texte, affiche, carte de fin) : seules montrées hors de l'appli pour une équipe Jeunes */ plain: ThumbId[] }

/** Texte posé, avant sa sortie (0,35 s) et avant la transition suivante (0,5 s) */
const calm = (len: number) => Math.max(len * 0.62, len - 0.65);
/** Instant à montrer dans un élément : écran de texte ou affiche complet ; passage : son premier (ou dernier) texte, sinon son bord */
function within(b: Block, len: number, last: boolean): number {
  if (b.k === 'text' || b.k === 'poster') return calm(len);
  const tx = b.k === 'clip' || b.k === 'vid' ? b.texts : undefined, x = tx?.length ? [...tx].sort((p, q) => p.t - q.t).at(last ? -1 : 0) : undefined;
  if (x && (b.k === 'clip' || b.k === 'vid')) return Math.min(passLen(b) - 0.05, toOut(b, x.t) + 0.8);
  return last ? Math.max(0, len - 0.15) : 0.04;
}
export function thumbPlan(items: Block[], momentLen: (id: string) => number, endCard: boolean): ThumbPlan | null {
  const l = items.filter((b) => b.k !== 'note'); if (!l.length) return null;
  const { starts, total } = timeline(l, momentLen, endCard), a = l[0], z = l[l.length - 1], r = (x: number) => Math.round(x * 100) / 100, flat = (b: Block) => b.k === 'text' || b.k === 'poster';
  return { start: r(within(a, blockLen(a, momentLen), false)), end: r(endCard ? total - STUDIO_END + calm(STUDIO_END) : starts[l.length - 1] + within(z, blockLen(z, momentLen), true)),
    plain: [...(flat(a) ? ['start' as const] : []), ...(endCard || flat(z) ? ['end' as const] : [])] };
}
/** Image montrée hors de l'appli (lien partagé) : celle choisie ; équipe Jeunes : seulement une image sans photo ; montage privé : aucune */
export function sharedThumb(b: { visibility?: string; posterKey?: string; thumb?: string; thumbs?: { start: string; end: string; plain?: string[] } | null }): string | null {
  if (b.visibility === 'public') return b.posterKey ?? null;
  const p = b.thumbs?.plain ?? [], k = b.thumb === 'end' ? 'end' : 'start'; if (b.visibility !== 'team' || !b.thumbs || !p.length) return null;
  return b.thumbs[p.includes(k) ? k : (p[0] as ThumbId)] ?? null;
}
/** Tous les fichiers d'un best-of ou d'un montage : vidéo, miniatures, vidéos à télécharger (une par miniature) */
export const bestofFiles = (b: { r2Key?: string; posterKey?: string; thumbs?: Partial<Record<ThumbId, string>> | null; files?: Partial<Record<ThumbId, string>> | null }): string[] =>
  [...new Set([b.r2Key, b.posterKey, b.thumbs?.start, b.thumbs?.end, b.files?.start, b.files?.end])].filter((k): k is string => typeof k === 'string' && !!k);
/** Vidéo à télécharger : sa première image est la miniature choisie */
export const downloadKey = (b: { r2Key?: string; thumb?: string; files?: Partial<Record<ThumbId, string>> | null }) => b.files?.[b.thumb === 'end' ? 'end' : 'start'] ?? b.r2Key;

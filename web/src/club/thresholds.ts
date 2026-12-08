// Seuils des couleurs (vert = point fort, bleu = correct, orange = à travailler), réglables par le coach pour son équipe
// (teamSettings/{équipe}.th). Valeurs en pour cent.
//  - rel : un chiffre par match comparé à la moyenne des joueurs de l'équipe (vert à partir de rel[0] %, orange sous rel[1] %) ;
//    pour les balles perdues et les fautes, c'est l'inverse (moins, c'est mieux).
//  - p2, p3, p1 : réussite au tir (vert à partir de [0] %, orange sous [1] %).
export type Level = 'fort' | 'ok' | 'travail';
export interface Th { rel: [number, number]; p2: [number, number]; p3: [number, number]; p1: [number, number] }
export const TH0: Th = { rel: [120, 75], p2: [45, 33], p3: [33, 22], p1: [65, 50] };
export const LEVEL_COLOR: Record<Level, string> = { fort: '#1f9d55', ok: '#3355ff', travail: '#f08c1e' };

const pair = (x: unknown, d: [number, number], max: number): [number, number] => {
  if (!Array.isArray(x) || x.length !== 2) return d;
  const [a, b] = x.map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && a > b && b >= 0 && a <= max ? [a, b] : d;
};
/** Seuils enregistrés, ou ceux par défaut (valeurs incohérentes ignorées) */
export function thOf(x: unknown, def: Th = TH0): Th {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return { rel: pair(o.rel, def.rel, 500), p2: pair(o.p2, def.p2, 100), p3: pair(o.p3, def.p3, 100), p1: pair(o.p1, def.p1, 100) };
}
/** v / moyenne de l'équipe ; low : moins, c'est mieux (seuils inversés) */
export function relLevel(rel: number, th: Th, low = false): Level {
  const [g, w] = th.rel.map((x) => x / 100);
  if (low) return rel <= 1 / g ? 'fort' : rel >= 1 / w ? 'travail' : 'ok';
  return rel >= g ? 'fort' : rel <= w ? 'travail' : 'ok';
}
/** Réussite au tir (0 à 1) */
export const pctLevel = (p: number, t: [number, number]): Level => (p * 100 >= t[0] ? 'fort' : p * 100 < t[1] ? 'travail' : 'ok');

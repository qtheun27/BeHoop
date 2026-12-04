// Notes sur 100 (Espace Club, coachs et admins seulement). Rien d'inventé : chaque note est un RANG réel.
// Joueur : moyennes par match (feuilles de stats) comparées aux joueurs de la même catégorie (tous les clubs BeHoop, de façon
// anonyme), ou à défaut aux joueurs de son équipe. 78 = mieux que 78 % des joueurs comparés.
// Équipe : résultats officiels (victoires, écart de points par match) comparés aux équipes de la même catégorie.
// Le serveur (ops/rating-refs.ts) garde par catégorie des listes de valeurs triées SÉPARÉMENT (aucun profil de joueur
// reconstituable, aucun nom) : ratingRefs/{catégorie}.

/** Matchs avec feuille de stats avant d'avoir une note */
export const RATING_MIN_GP = 3;
/** Joueurs notés dans la catégorie (tous clubs) avant de comparer à la catégorie ; sinon : à l'équipe */
export const REF_MIN = 30;
/** Joueurs notés dans l'équipe pour la comparaison avec l'équipe */
export const TEAM_MIN = 5;
/** Tirs tentés (2 et 3 points) dans la saison pour que l'adresse compte */
export const SHOT_MIN = 10;

export type Metric = 'pts' | 'reb' | 'pd' | 'in' | 'ct' | 'bp' | 'adr';
export const METRICS: Metric[] = ['pts', 'reb', 'pd', 'in', 'ct', 'bp', 'adr'];
/** Poids dans la note globale (affichés tels quels dans l'appli) */
export const WEIGHTS: Record<Metric, number> = { pts: 25, reb: 15, pd: 15, in: 10, ct: 5, bp: 10, adr: 20 };
/** Moins = mieux */
const LOW = new Set<Metric>(['bp']);

type L = { pts: number; ro: number; rd: number; r?: number; pd: number; in: number; ct: number; bp: number; m2: number; a2: number; m3: number; a3: number };
export type Metrics = Partial<Record<Metric, number>>;

/** Moyennes par match d'un joueur. tot : totaux ; sh : tirs dont les ratés sont connus (pour l'adresse) */
export function metricsOf(gp: number, tot: L, sh: L): Metrics | null {
  if (gp < RATING_MIN_GP) return null;
  const d = (x: number) => x / gp, a = sh.a2 + sh.a3;
  const m: Metrics = { pts: d(tot.pts), reb: d(tot.ro + tot.rd + (tot.r ?? 0)), pd: d(tot.pd), in: d(tot.in), ct: d(tot.ct), bp: d(tot.bp) };
  if (a >= SHOT_MIN) m.adr = (sh.m2 + sh.m3) / a;
  return m;
}

/** Rang (0–100) de x parmi des valeurs triées : % de valeurs en dessous (égalités comptées pour moitié) */
export function rank(x: number, sorted: number[]): number {
  if (!sorted.length) return 50;
  let below = 0, eq = 0;
  for (const v of sorted) { if (v < x - 1e-9) below++; else if (Math.abs(v - x) <= 1e-9) eq++; }
  return (100 * (below + eq / 2)) / sorted.length;
}

export interface Refs { n: number; m: Partial<Record<Metric, number[]>>; c: number[] }

/** Score de chaque critère (0–100) et score pondéré, par rapport à des listes de référence */
export function scoreOf(m: Metrics, refs: Pick<Refs, 'm'>): { attrs: Partial<Record<Metric, number>>; score: number } {
  const attrs: Partial<Record<Metric, number>> = {};
  let s = 0, w = 0;
  for (const k of METRICS) {
    const v = m[k], arr = refs.m[k];
    if (v === undefined || !arr?.length) continue;
    const r = LOW.has(k) ? 100 - rank(v, arr) : rank(v, arr);
    attrs[k] = Math.round(r); s += r * WEIGHTS[k]; w += WEIGHTS[k];
  }
  return { attrs, score: w ? s / w : 0 };
}

/** Listes de référence à partir des moyennes de joueurs (chaque liste triée à part) et des scores pondérés */
export function buildRefs(list: Metrics[]): Refs {
  const m: Partial<Record<Metric, number[]>> = {};
  for (const k of METRICS) { const v = list.map((x) => x[k]).filter((x): x is number => x !== undefined).map((x) => Math.round(x * 1000) / 1000).sort((a, b) => a - b); if (v.length) m[k] = v; }
  const c = list.map((x) => Math.round(scoreOf(x, { m }).score * 100) / 100).sort((a, b) => a - b);
  return { n: list.length, m, c };
}

/** Note finale : rang du score pondéré parmi ceux des joueurs comparés (0–100) */
export function rate(m: Metrics, refs: Refs): { ovr: number; attrs: Partial<Record<Metric, number>> } {
  const { attrs, score } = scoreOf(m, refs);
  return { ovr: Math.min(100, Math.max(0, Math.round(rank(Math.round(score * 100) / 100, refs.c)))), attrs };
}

/** Catégorie de comparaison des joueurs : âge + filles / garçons (mixte compté avec les garçons) ; seniors dames / messieurs.
 * Ex. « U14 Mixte A », « PU14H », « PU14HM B » → « U14-G » ; « U16 Filles A », « PU16D » → « U16-F ». null : pas une catégorie de club. */
export function catKey(cat: string): string | null {
  const c = cat.trim();
  const u = c.match(/^[PR]?U\s?0?(\d{1,2})([A-Z]*)(?:\s+([A-Za-zçé]+))?/i);
  if (u) {
    // « PU14D » : D collé au nombre ; « U14 Filles A » : mot entier (« PU8 D » = équipe D, pas dames)
    const f = /^(D|DM)$/i.test(u[2]) || /^(filles?|dames?|meisjes)$/i.test(u[3] ?? '');
    return `U${Number(u[1])}-${f ? 'F' : 'G'}`;
  }
  if (/^(dames|p\d\s?d|r\d\s?d|tdw)/i.test(c)) return 'SEN-F';
  if (/^(messieurs|p\d\s?h|r\d\s?h|tdm)/i.test(c)) return 'SEN-G';
  return null;
}

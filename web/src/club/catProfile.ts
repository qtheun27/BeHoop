// Profil d’une catégorie d’équipe : règles de sa fédération (shared/rules/belgium.ts, textes 2026-2027), niveau et seuils par défaut.
// Niveau : championnat régional des jeunes AWBB en niveaux Gold, Silver, Bronze (règlement des compétitions régionales de jeunes
// 2026-2027) ; « Elite » provinciale ; sinon provincial. Basketbal Vlaanderen : « Niveau 1 (1a, 1b) » à « Niveau 4 » dans le nom de la série.
// Les seuils par défaut sont une estimation BeHoop (pas des chiffres de la fédération) ; le coach peut les changer.
import { catKey } from '../../../shared/rating';
import { rulesFor, type CatRules, type Fed } from '../../../shared/rules/belgium';
import { TH0, type Th } from './thresholds';

export interface CatProfile {
  /** âge de la catégorie (U14 → 14), 99 pour les seniors, null si inconnu */ age: number | null;
  f: boolean; /** niveau de compétition (nom de la série, sinon R / P de la catégorie) */ level: Level | null;
  mini: boolean; threes: boolean; shotClock: boolean; /** écrans permis (voir shared/rules/belgium.ts) */ screens: CatRules['screens'];
  /** fautes d'équipe comptées (pénalité) */ teamFouls: boolean; fed: Fed | null; rules: CatRules | null;
}
/** Fédération d'une équipe d'après son identifiant officiel (voir dataSource) */
export const fedOf = (teamId?: string | number | null): Fed | null => { const n = Number(teamId); return !n ? null : n < 1e10 ? 'AWBB' : n < 20e9 ? 'VBL' : null; };
export type Level = 'gold' | 'silver' | 'bronze' | 'R' | 'elite' | 'P' | 'n1' | 'n2' | 'n3' | 'n4';
export const LEVEL_FR: Record<Level, string> = { gold: 'régional Gold', silver: 'régional Silver', bronze: 'régional Bronze', R: 'régional', elite: 'Élite provinciale', P: 'provincial', n1: '1 (Basketbal Vlaanderen)', n2: '2 (Basketbal Vlaanderen)', n3: '3 (Basketbal Vlaanderen)', n4: '4 (Basketbal Vlaanderen)' };
export function catProfile(cat?: string | null, serie?: string | null, fed: Fed | null = null): CatProfile {
  const k = cat ? catKey(cat) : null, c = (cat ?? '').trim();
  const age = !k ? null : k.startsWith('SEN') ? 99 : Number(k.slice(1, k.indexOf('-')));
  const sn = serie ?? '';
  const nv = sn.match(/niveau\s*([1-4])/i)?.[1];
  const level: Level | null = nv ? (`n${nv}` as Level) : /gold/i.test(sn) ? 'gold' : /silver/i.test(sn) ? 'silver' : /bronze/i.test(sn) ? 'bronze' : /[ée]lite/i.test(sn) ? 'elite' : /^R/i.test(c) ? 'R' : /^P/i.test(c) ? 'P' : null;
  const mini = age !== null && age <= 12, fiba = age === null || age >= 13, r = rulesFor(fed, age, /nation/i.test(sn));
  return { age, f: !!k?.endsWith('-F'), level, mini, fed, rules: r, threes: r?.threes ?? fiba, shotClock: r?.shotClock ?? fiba, screens: r ? r.screens : 'all', teamFouls: r?.teamFouls ?? (age === null || age >= 11) };
}

/** Points retirés aux seuils de tir selon le niveau (défenses plus fortes, tirs plus difficiles) : estimation BeHoop */
const LEVEL_DOWN: Record<Level, number> = { gold: 4, silver: 3, R: 3, bronze: 2, elite: 2, P: 0, n1: 4, n2: 3, n3: 2, n4: 0 };
/** Seuils par défaut selon l'âge et le niveau de compétition */
export function thDefault(cat?: string | null, serie?: string | null): Th {
  const p = catProfile(cat, serie), a = p.age;
  const base: Omit<Th, 'rel'> = a === null ? TH0
    : a <= 12 ? { p2: [35, 25], p3: [25, 15], p1: [45, 30] }
    : a <= 14 ? { p2: [40, 30], p3: [25, 15], p1: [55, 40] }
    : a <= 16 ? { p2: [42, 32], p3: [28, 18], p1: [60, 45] }
    : a <= 21 ? { p2: [45, 35], p3: [30, 20], p1: [65, 50] }
    : { p2: [48, 38], p3: [32, 22], p1: [70, 55] };
  const d = p.level && a !== null && a < 99 ? LEVEL_DOWN[p.level] : 0;
  const lo = (x: [number, number]): [number, number] => [x[0] - d, x[1] - d];
  return { rel: TH0.rel, p2: lo(base.p2), p3: lo(base.p3), p1: lo(base.p1) };
}

/** Série de championnat d'une équipe : la plus fréquente parmi ses matchs (le nom porte le niveau : Gold, Silver, Elite…) */
export function mainSerie(games: { sn: string }[]): string {
  const c = new Map<string, number>();
  for (const g of games) if (g.sn) c.set(g.sn, (c.get(g.sn) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

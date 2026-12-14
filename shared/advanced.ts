// Stats avancées (FIBA / NBA) d'un joueur ou d'une équipe sur la saison, à partir des lignes de match.
// Chaque stat dit pourquoi elle manque quand les données ne suffisent pas (feuille officielle importée sans tirs ratés,
// temps de jeu non suivi, rebonds non séparés, équipe non visible).
export interface AdvLine { pts: number; m2: number; a2: number; m3: number; a3: number; m1: number; a1: number; ro: number; rd: number; r?: number; pd: number; in: number; bp: number; ct: number; f: number }
/** known : tirs ratés notés pour ce match ; min : minutes jouées si suivies */
export interface AdvGame { line: AdvLine; known: boolean; min?: number; id?: string | number }
export type Why = 'miss' | 'min' | 'split' | 'team' | 'none';
export interface Adv { k: string; v: number | null; fmt: 'pct' | 'num' | 'ratio'; why?: Why }
export interface AdvGroup { k: 'tir' | 'creation' | 'rebond' | 'defense' | 'impact' | 'per40' | 'attaque'; items: Adv[]; origin?: { two: number; three: number; ft: number } }
/** Contexte d'équipe (staff) : totaux de toute l'équipe sur les mêmes matchs */
export interface TeamCtx { pts: number; use: number }

const sum = (g: AdvGame[], f: (l: AdvLine) => number) => g.reduce((a, x) => a + f(x.line), 0);
const div = (a: number, b: number) => (b > 0 ? a / b : null);
const reb = (l: AdvLine) => l.ro + l.rd + (l.r ?? 0);
/** Possessions utilisées (tirs, lancers francs, balles perdues) */
export const used = (l: AdvLine) => l.a2 + l.a3 + 0.44 * l.a1 + l.bp;
/** Game Score (John Hollinger) ; rebonds non séparés comptés comme défensifs */
export const gameScore = (l: AdvLine) => l.pts + 0.4 * (l.m2 + l.m3) - 0.7 * (l.a2 + l.a3) - 0.4 * (l.a1 - l.m1) + 0.7 * l.ro + 0.3 * (l.rd + (l.r ?? 0)) + l.in + 0.7 * l.pd + 0.7 * l.ct - 0.4 * l.f - l.bp;
/** Efficacité (PIR / « EFF » FIBA, sans les fautes provoquées ni les tirs contrés, absents des feuilles) */
export const pir = (l: AdvLine) => l.pts + reb(l) + l.pd + l.in + l.ct - (l.a2 - l.m2) - (l.a3 - l.m3) - (l.a1 - l.m1) - l.bp;

export function playerAdvanced(games: AdvGame[], team?: TeamCtx): AdvGroup[] {
  const gp = games.length, kn = games.filter((g) => g.known), kgp = kn.length;
  const per = (f: (l: AdvLine) => number) => (gp ? sum(games, f) / gp : null);
  const miss = (v: number | null): Pick<Adv, 'v' | 'why'> => (kgp ? { v } : { v: null, why: 'miss' });
  const fga = sum(kn, (l) => l.a2 + l.a3), fgm = sum(kn, (l) => l.m2 + l.m3), m3k = sum(kn, (l) => l.m3), fta = sum(kn, (l) => l.a1), ptsK = sum(kn, (l) => l.pts), bpK = sum(kn, (l) => l.bp);
  // Origine des points : paniers réussis, connus sur toutes les feuilles
  const two = 2 * sum(games, (l) => l.m2), three = 3 * sum(games, (l) => l.m3), ft = sum(games, (l) => l.m1), all = two + three + ft;
  const split = sum(games, (l) => l.r ?? 0) === 0 && sum(games, (l) => l.ro + l.rd) > 0;
  const timed = games.filter((g) => g.min !== undefined), mins = timed.reduce((a, g) => a + g.min!, 0);
  const p40 = (f: (l: AdvLine) => number): Pick<Adv, 'v' | 'why'> => (mins >= 20 ? { v: (sum(timed, f) / mins) * 40 } : { v: null, why: 'min' });
  return [
    { k: 'tir', origin: all ? { two: two / all, three: three / all, ft: ft / all } : undefined, items: [
      { k: 'fg', fmt: 'pct', ...miss(div(fgm, fga)) },
      { k: 'efg', fmt: 'pct', ...miss(div(fgm + 0.5 * m3k, fga)) },
      { k: 'ts', fmt: 'pct', ...miss(div(ptsK, 2 * (fga + 0.44 * fta))) },
      { k: 'ft', fmt: 'pct', ...miss(div(sum(kn, (l) => l.m1), fta)) },
      { k: '3par', fmt: 'pct', ...miss(div(sum(kn, (l) => l.a3), fga)) },
      { k: 'ftr', fmt: 'ratio', ...miss(div(fta, fga)) },
    ] },
    { k: 'creation', items: [
      { k: 'ast', fmt: 'num', v: per((l) => l.pd) },
      { k: 'astto', fmt: 'ratio', v: div(sum(games, (l) => l.pd), sum(games, (l) => l.bp)), ...(gp && sum(games, (l) => l.bp) === 0 ? { why: 'none' as Why } : {}) },
      { k: 'tov', fmt: 'pct', ...miss(div(bpK, fga + 0.44 * fta + bpK)) },
    ] },
    { k: 'rebond', items: [
      { k: 'reb', fmt: 'num', v: per(reb) },
      { k: 'orb', fmt: 'num', ...(split ? { v: per((l) => l.ro) } : { v: null, why: 'split' as Why }) },
      { k: 'drb', fmt: 'num', ...(split ? { v: per((l) => l.rd) } : { v: null, why: 'split' as Why }) },
    ] },
    { k: 'defense', items: [
      { k: 'stl', fmt: 'num', v: per((l) => l.in) },
      { k: 'blk', fmt: 'num', v: per((l) => l.ct) },
      { k: 'stocks', fmt: 'num', v: per((l) => l.in + l.ct) },
      { k: 'pf', fmt: 'num', v: per((l) => l.f) },
    ] },
    { k: 'impact', items: [
      { k: 'pir', fmt: 'num', ...miss(kgp ? sum(kn, pir) / kgp : null) },
      { k: 'gmsc', fmt: 'num', ...miss(kgp ? sum(kn, gameScore) / kgp : null) },
      { k: 'ptshare', fmt: 'pct', ...(team ? { v: div(sum(games, (l) => l.pts), team.pts) } : { v: null, why: 'team' as Why }) },
      { k: 'usage', fmt: 'pct', ...(!team ? { v: null, why: 'team' as Why } : miss(div(sum(kn, used), team.use))) },
    ] },
    { k: 'per40', items: [
      { k: 'pts40', fmt: 'num', ...p40((l) => l.pts) }, { k: 'reb40', fmt: 'num', ...p40(reb) },
      { k: 'ast40', fmt: 'num', ...p40((l) => l.pd) }, { k: 'stl40', fmt: 'num', ...p40((l) => l.in) },
    ] },
  ];
}
/** Totaux d'équipe pour les parts (points : tous les matchs ; possessions utilisées : matchs où les tirs ratés sont notés) */
export function teamCtx(players: AdvGame[][], only?: AdvGame[]): TeamCtx {
  const ids = only ? new Set(only.map((x) => x.id)) : null;
  const g = players.flat().filter((x) => !ids || ids.has(x.id));
  return { pts: sum(g, (l) => l.pts), use: sum(g.filter((x) => x.known), used) };
}

/** Stats avancées de l'équipe (somme des joueurs, par match) : possessions estimées, points par possession, facteurs FIBA/NBA */
export function teamAdvanced(games: { tot: AdvLine; known: boolean }[]): AdvGroup[] {
  const kn = games.filter((g) => g.known).map((g) => ({ line: g.tot, known: true }));
  const s = (f: (l: AdvLine) => number) => sum(kn, f), k = kn.length;
  const fga = s((l) => l.a2 + l.a3), fta = s((l) => l.a1), bp = s((l) => l.bp), ro = s((l) => l.ro);
  const split = s((l) => l.r ?? 0) === 0 && s((l) => l.ro + l.rd) > 0;
  // Possessions (formule usuelle) : tirs − rebonds offensifs + balles perdues + 0,44 × lancers francs
  const poss = fga - (split ? ro : 0) + bp + 0.44 * fta;
  const m = (v: number | null): Pick<Adv, 'v' | 'why'> => (k ? { v } : { v: null, why: 'miss' });
  return [{ k: 'attaque', items: [
    { k: 'poss', fmt: 'num', ...m(k ? poss / k : null), ...(k && !split ? { why: 'split' as Why } : {}) },
    { k: 'ppp', fmt: 'ratio', ...m(div(s((l) => l.pts), poss)) },
    { k: 'efg', fmt: 'pct', ...m(div(s((l) => l.m2 + l.m3) + 0.5 * s((l) => l.m3), fga)) },
    { k: 'ts', fmt: 'pct', ...m(div(s((l) => l.pts), 2 * (fga + 0.44 * fta))) },
    { k: 'tov', fmt: 'pct', ...m(div(bp, fga + 0.44 * fta + bp)) },
    { k: 'ftr', fmt: 'ratio', ...m(div(fta, fga)) },
    { k: 'astfg', fmt: 'pct', v: div(sum(games.map((g) => ({ line: g.tot, known: g.known })), (l) => l.pd), sum(games.map((g) => ({ line: g.tot, known: g.known })), (l) => l.m2 + l.m3)) },
  ] }];
}

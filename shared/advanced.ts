// Stats avancées (FIBA / NBA) d'un joueur ou d'une équipe sur la saison, à partir des lignes de match.
// Chaque stat garde les nombres de son calcul (n) pour l'afficher (« 437 points ÷ 742 possessions »), et dit pourquoi elle manque
// quand les données ne suffisent pas (feuille officielle sans tirs ratés, temps de jeu non suivi, rebonds non séparés…).
// Règle : pas de chiffre approximatif présenté comme juste. Si une donnée manque, la stat reste vide avec la raison.
export interface AdvLine { pts: number; m2: number; a2: number; m3: number; a3: number; m1: number; a1: number; ro: number; rd: number; r?: number; pd: number; in: number; bp: number; ct: number; f: number; fp?: number }
/** Sur le terrain (shared/court.ts) : +/-, rebonds de notre équipe (ro, rd) et de l'adversaire (oro, ord) pendant que le joueur jouait */
export interface CourtLine { pm: number; ro: number; rd: number; oro: number; ord: number }
/** known : tirs ratés notés pour ce match ; min : minutes jouées si suivies */
export interface AdvGame { line: AdvLine; known: boolean; min?: number; id?: string | number; court?: CourtLine }
export type Why = 'miss' | 'min' | 'split' | 'team' | 'none' | 'opp' | 'nofd' | 'res';
/** n : nombres du calcul (a, b, c…), affichés avec la formule */
export interface Adv { k: string; v: number | null; fmt: 'pct' | 'num' | 'ratio' | 'signed'; why?: Why; n?: Record<string, number> }
export interface AdvGroup { k: 'tir' | 'creation' | 'rebond' | 'defense' | 'impact' | 'per40' | 'attaque' | 'duel'; items: Adv[]; origin?: { two: number; three: number; ft: number } }
/** Contexte d'équipe (staff) : points et efficacité de toute l'équipe sur la saison ; attaques terminées sur les matchs joués par le joueur */
export interface TeamCtx { pts: number; eff: number; use: number }

const sum = (g: AdvGame[], f: (l: AdvLine) => number) => g.reduce((a, x) => a + f(x.line), 0);
const div = (a: number, b: number) => (b > 0 ? a / b : null);
const reb = (l: AdvLine) => l.ro + l.rd + (l.r ?? 0);
/** Possessions utilisées (tirs, lancers francs, balles perdues) */
export const used = (l: AdvLine) => l.a2 + l.a3 + 0.44 * l.a1 + l.bp;
/** Game Score (John Hollinger) ; rebonds non séparés comptés comme défensifs */
export const gameScore = (l: AdvLine) => l.pts + 0.4 * (l.m2 + l.m3) - 0.7 * (l.a2 + l.a3) - 0.4 * (l.a1 - l.m1) + 0.7 * l.ro + 0.3 * (l.rd + (l.r ?? 0)) + l.in + 0.7 * l.pd + 0.7 * l.ct - 0.4 * l.f - l.bp;
/** Efficacité (PIR / « EFF » FIBA, sans les fautes provoquées ni les tirs contrés, absents des feuilles) */
export const pir = (l: AdvLine) => l.pts + reb(l) + l.pd + l.in + l.ct - (l.a2 - l.m2) - (l.a3 - l.m3) - (l.a1 - l.m1) - l.bp;
/** Rebonds séparés offensifs / défensifs sur toutes ces lignes (aucun rebond « non précisé ») */
const isSplit = (g: AdvGame[]) => sum(g, (l) => l.r ?? 0) === 0 && sum(g, (l) => l.ro + l.rd) > 0;
const NA = (why: Why): Pick<Adv, 'v' | 'why'> => ({ v: null, why });
/** Moyenne par match d'un total : n = { a: total, b: matchs } */
const avg = (k: string, a: number, b: number): Adv => ({ k, fmt: 'num', v: div(a, b), n: { a, b } });

export function playerAdvanced(games: AdvGame[], team?: TeamCtx): AdvGroup[] {
  const gp = games.length, kn = games.filter((g) => g.known), kgp = kn.length;
  const miss = (v: number | null, n: Record<string, number>): Pick<Adv, 'v' | 'why' | 'n'> => (kgp ? { v, n } : NA('miss'));
  const fga = sum(kn, (l) => l.a2 + l.a3), fgm = sum(kn, (l) => l.m2 + l.m3), m3k = sum(kn, (l) => l.m3), fta = sum(kn, (l) => l.a1), ftm = sum(kn, (l) => l.m1), ptsK = sum(kn, (l) => l.pts), bpK = sum(kn, (l) => l.bp);
  // Origine des points : paniers réussis, connus sur toutes les feuilles
  const two = 2 * sum(games, (l) => l.m2), three = 3 * sum(games, (l) => l.m3), ft = sum(games, (l) => l.m1), all = two + three + ft;
  const split = isSplit(games);
  const timed = games.filter((g) => g.min !== undefined), mins = timed.reduce((a, g) => a + g.min!, 0);
  const p40 = (k: string, f: (l: AdvLine) => number): Adv => { const a = sum(timed, f); return { k, fmt: 'num', ...(mins >= 20 ? { v: (a / mins) * 40, n: { a, b: mins } } : NA('min')) }; };
  // Sur le terrain : matchs où l'adversaire et les changements sont suivis
  const ct = games.filter((g) => g.court), cs = (f: (c: CourtLine) => number) => ct.reduce((a, g) => a + f(g.court!), 0);
  const splitC = ct.length > 0 && sum(ct, (l) => l.r ?? 0) === 0;
  const onc = (a: number, b: number): Pick<Adv, 'v' | 'why' | 'n'> => (ct.length ? { v: div(a, b), n: { a, b } } : NA('opp'));
  const ast = sum(games, (l) => l.pd), bp = sum(games, (l) => l.bp), fpN = sum(games, (l) => l.fp ?? 0);
  return [
    { k: 'tir', origin: all ? { two: two / all, three: three / all, ft: ft / all } : undefined, items: [
      { k: 'fg', fmt: 'pct', ...miss(div(fgm, fga), { a: fgm, b: fga }) },
      { k: 'efg', fmt: 'pct', ...miss(div(fgm + 0.5 * m3k, fga), { a: fgm, c: m3k, b: fga }) },
      { k: 'ts', fmt: 'pct', ...miss(div(ptsK, 2 * (fga + 0.44 * fta)), { a: ptsK, b: fga, c: fta }) },
      { k: 'ft', fmt: 'pct', ...miss(div(ftm, fta), { a: ftm, b: fta }) },
      { k: '3par', fmt: 'pct', ...miss(div(sum(kn, (l) => l.a3), fga), { a: sum(kn, (l) => l.a3), b: fga }) },
      { k: 'ftr', fmt: 'ratio', ...miss(div(fta, fga), { a: fta, b: fga }) },
    ] },
    { k: 'creation', items: [
      avg('ast', ast, gp),
      { k: 'astto', fmt: 'ratio', ...(gp && !bp ? NA('none') : { v: div(ast, bp), n: { a: ast, b: bp } }) },
      { k: 'tov', fmt: 'pct', ...miss(div(bpK, fga + 0.44 * fta + bpK), { a: bpK, b: fga, c: fta }) },
      fpN ? avg('fd', fpN, gp) : { k: 'fd', fmt: 'num', ...NA('nofd') },
    ] },
    { k: 'rebond', items: [
      avg('reb', sum(games, reb), gp),
      split ? avg('orb', sum(games, (l) => l.ro), gp) : { k: 'orb', fmt: 'num', ...NA('split') },
      split ? avg('drb', sum(games, (l) => l.rd), gp) : { k: 'drb', fmt: 'num', ...NA('split') },
      { k: 'rebpct', fmt: 'pct', ...onc(sum(ct, reb), cs((c) => c.ro + c.rd + c.oro + c.ord)) },
      { k: 'orbpct', fmt: 'pct', ...(ct.length && !splitC ? NA('split') : onc(sum(ct, (l) => l.ro), cs((c) => c.ro + c.ord))) },
      { k: 'drbpct', fmt: 'pct', ...(ct.length && !splitC ? NA('split') : onc(sum(ct, (l) => l.rd), cs((c) => c.rd + c.oro))) },
    ] },
    { k: 'defense', items: [
      avg('stl', sum(games, (l) => l.in), gp), avg('blk', sum(games, (l) => l.ct), gp),
      avg('stocks', sum(games, (l) => l.in + l.ct), gp), avg('pf', sum(games, (l) => l.f), gp),
    ] },
    { k: 'impact', items: [
      { k: 'pir', fmt: 'num', ...miss(div(sum(kn, pir), kgp), { a: sum(kn, pir), b: kgp }) },
      { k: 'gmsc', fmt: 'num', ...miss(div(sum(kn, gameScore), kgp), { a: sum(kn, gameScore), b: kgp }) },
      { k: 'pm', fmt: 'signed', ...onc(cs((c) => c.pm), ct.length) },
      { k: 'effshare', fmt: 'pct', ...(!team ? NA('team') : miss(div(sum(kn, pir), team.eff), { a: sum(kn, pir), b: team.eff })) },
      { k: 'ptshare', fmt: 'pct', ...(team ? { v: div(sum(games, (l) => l.pts), team.pts), n: { a: sum(games, (l) => l.pts), b: team.pts } } : NA('team')) },
      { k: 'usage', fmt: 'pct', ...(!team ? NA('team') : miss(div(sum(kn, used), team.use), { a: sum(kn, used), b: team.use })) },
    ] },
    { k: 'per40', items: [p40('pts40', (l) => l.pts), p40('reb40', reb), p40('ast40', (l) => l.pd), p40('stl40', (l) => l.in)] },
  ];
}
/** Totaux d'équipe pour les parts : points et efficacité sur toute la saison (comme « Eff % équipe » de la carte) ;
 *  attaques terminées sur les matchs joués par le joueur (only) */
export function teamCtx(players: AdvGame[][], only?: AdvGame[]): TeamCtx {
  const ids = only ? new Set(only.map((x) => x.id)) : null, all = players.flat();
  const g = all.filter((x) => !ids || ids.has(x.id));
  return { pts: sum(all, (l) => l.pts), eff: sum(all.filter((x) => x.known), pir), use: sum(g.filter((x) => x.known), used) };
}

/** Un match de l'équipe : total de la feuille ; opp : ligne de l'adversaire si suivie (oppFull : avec ses tirs ratés) ;
 *  res : score officiel (nos points, les siens) */
export interface TeamGame { tot: AdvLine; known: boolean; opp?: AdvLine; oppFull?: boolean; res?: { us: number; them: number } }
/** Possessions (formule FIBA / NBA usuelle) : tirs − rebonds offensifs + balles perdues + 0,44 × lancers francs */
const possOf = (l: AdvLine) => l.a2 + l.a3 - l.ro + l.bp + 0.44 * l.a1;

/** Stats avancées de l'équipe (somme des joueurs, par match) */
export function teamAdvanced(games: TeamGame[]): AdvGroup[] {
  const all = games.map((g) => ({ line: g.tot, known: g.known })), gp = all.length;
  const kn = all.filter((g) => g.known), k = kn.length;
  const s = (f: (l: AdvLine) => number) => sum(kn, f), S = (f: (l: AdvLine) => number) => sum(all, f);
  const fga = s((l) => l.a2 + l.a3), fgm = s((l) => l.m2 + l.m3), fta = s((l) => l.a1), bp = s((l) => l.bp), ro = s((l) => l.ro), pts = s((l) => l.pts);
  const split = isSplit(kn);
  const m = (v: number | null, n: Record<string, number>): Pick<Adv, 'v' | 'why' | 'n'> => (k ? { v, n } : NA('miss'));
  // Possessions : impossibles à estimer juste sans les rebonds offensifs (un rebond offensif prolonge la même possession)
  const poss = fga - ro + bp + 0.44 * fta;
  const pp = (v: number | null, n: Record<string, number>): Pick<Adv, 'v' | 'why' | 'n'> => (!k ? NA('miss') : !split ? NA('split') : { v, n });
  const ast = S((l) => l.pd), tov = S((l) => l.bp);
  // Résultats officiels (points encaissés, écart)
  const rs = games.filter((g) => g.res), rus = rs.reduce((a, g) => a + g.res!.us, 0), rthem = rs.reduce((a, g) => a + g.res!.them, 0);
  return [
    { k: 'attaque', items: [
      { k: 'poss', fmt: 'num', ...pp(div(poss, k), { a: fga, b: ro, c: bp, d: fta, e: k }) },
      { k: 'ppp', fmt: 'ratio', ...pp(div(pts, poss), { a: pts, b: poss }) },
      { k: 'fg', fmt: 'pct', ...m(div(fgm, fga), { a: fgm, b: fga }) },
      { k: 'efg', fmt: 'pct', ...m(div(fgm + 0.5 * s((l) => l.m3), fga), { a: fgm, c: s((l) => l.m3), b: fga }) },
      { k: 'ts', fmt: 'pct', ...m(div(pts, 2 * (fga + 0.44 * fta)), { a: pts, b: fga, c: fta }) },
      { k: 'ft', fmt: 'pct', ...m(div(s((l) => l.m1), fta), { a: s((l) => l.m1), b: fta }) },
      { k: '3par', fmt: 'pct', ...m(div(s((l) => l.a3), fga), { a: s((l) => l.a3), b: fga }) },
      { k: 'ftr', fmt: 'ratio', ...m(div(fta, fga), { a: fta, b: fga }) },
    ] },
    { k: 'creation', items: [
      avg('ast', ast, gp),
      { k: 'astto', fmt: 'ratio', v: div(ast, tov), n: { a: ast, b: tov } },
      { k: 'astfg', fmt: 'pct', v: div(ast, S((l) => l.m2 + l.m3)), n: { a: ast, b: S((l) => l.m2 + l.m3) } },
      { k: 'tov', fmt: 'pct', ...m(div(bp, fga + 0.44 * fta + bp), { a: bp, b: fga, c: fta }) },
      avg('tovg', tov, gp),
    ] },
    { k: 'rebond', items: [
      avg('reb', S(reb), gp),
      isSplit(all) ? avg('orb', S((l) => l.ro), gp) : { k: 'orb', fmt: 'num', ...NA('split') },
      isSplit(all) ? avg('drb', S((l) => l.rd), gp) : { k: 'drb', fmt: 'num', ...NA('split') },
    ] },
    { k: 'defense', items: [
      rs.length ? avg('opts', rthem, rs.length) : { k: 'opts', fmt: 'num', ...NA('res') },
      { k: 'diff', fmt: 'signed', ...(rs.length ? { v: (rus - rthem) / rs.length, n: { a: rus, b: rthem, c: rs.length } } : NA('res')) },
      avg('stl', S((l) => l.in), gp), avg('blk', S((l) => l.ct), gp), avg('stocks', S((l) => l.in + l.ct), gp), avg('pf', S((l) => l.f), gp),
    ] },
    duel(games),
  ];
}
/** Face à l'adversaire (matchs où ses actions sont notées, tirs ratés compris) : notes pour 100 possessions, rebonds disputés, tir et pertes adverses */
function duel(games: TeamGame[]): AdvGroup {
  const g = games.filter((x) => x.known && x.opp && x.oppFull), n = g.length;
  const s = (f: (x: TeamGame) => number) => g.reduce((a, x) => a + f(x), 0);
  const us = s((x) => possOf(x.tot)), them = s((x) => possOf(x.opp!));
  const split = s((x) => x.tot.r ?? 0) === 0;
  const o = (v: number | null, nn: Record<string, number>, needSplit = false): Pick<Adv, 'v' | 'why' | 'n'> => (!n ? NA('opp') : needSplit && !split ? NA('split') : { v, n: nn });
  const pu = s((x) => x.tot.pts), po = s((x) => x.opp!.pts);
  const ortg = split ? div(100 * pu, us) : null, drtg = div(100 * po, them);
  const ofga = s((x) => x.opp!.a2 + x.opp!.a3), ofta = s((x) => x.opp!.a1), obp = s((x) => x.opp!.bp), om = s((x) => x.opp!.m2 + x.opp!.m3), om3 = s((x) => x.opp!.m3);
  return { k: 'duel', items: [
    { k: 'ortg', fmt: 'num', ...o(ortg, { a: pu, b: us }, true) }, { k: 'drtg', fmt: 'num', ...o(drtg, { a: po, b: them }) },
    { k: 'net', fmt: 'signed', ...o(ortg !== null && drtg !== null ? ortg - drtg : null, { a: ortg ?? 0, b: drtg ?? 0 }, true) },
    { k: 'orbpct', fmt: 'pct', ...o(div(s((x) => x.tot.ro), s((x) => x.tot.ro + x.opp!.rd)), { a: s((x) => x.tot.ro), b: s((x) => x.tot.ro + x.opp!.rd) }, true) },
    { k: 'drbpct', fmt: 'pct', ...o(div(s((x) => x.tot.rd), s((x) => x.tot.rd + x.opp!.ro)), { a: s((x) => x.tot.rd), b: s((x) => x.tot.rd + x.opp!.ro) }, true) },
    { k: 'oefg', fmt: 'pct', ...o(div(om + 0.5 * om3, ofga), { a: om, c: om3, b: ofga }) },
    { k: 'otov', fmt: 'pct', ...o(div(obp, ofga + 0.44 * ofta + obp), { a: obp, b: ofga, c: ofta }) },
  ] };
}

// ---------- Comparaison : points forts et points à améliorer ----------
// Chaque stat est comparée à une référence honnête et nommée : la médiane des coéquipiers (coach), ou les matchs précédents
// (« 3 derniers matchs comparés aux précédents »). Seuils : ±5 points pour un pourcentage, ±3 pour un écart (+/-),
// ±20 % (réglable) pour un chiffre par match, avec un écart minimum pour ne pas monter en épingle 0,2 contre 0,1.
export type Lvl = 'fort' | 'ok' | 'travail';
export interface Cmp { level: Lvl; v: number; ref: number; fmt: Adv['fmt']; /** importance de l'écart (pour trier le résumé) */ d: number }
/** Moins, c'est mieux */
const LOW = new Set(['tov', 'tovg', 'pf', 'opts', 'drtg', 'oefg']);
/** Pas jugées (style de jeu, parts, doublons d'autres stats) */
const NEUTRAL = new Set(['poss', '3par', 'usage', 'ptshare', 'effshare', 'stocks', 'gmsc', 'pts40', 'reb40', 'ast40', 'stl40']);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function compareAdv(cur: AdvGroup[], refs: AdvGroup[][], o: { minRefs?: number; rel?: [number, number] } = {}): Map<string, Cmp> {
  const out = new Map<string, Cmp>(), [g, w] = (o.rel ?? [120, 80]).map((x) => x / 100);
  for (const a of cur.flatMap((x) => x.items)) {
    if (a.v === null || NEUTRAL.has(a.k)) continue;
    // Trop peu de tentatives (moins de 10) : un pourcentage ne veut rien dire, on ne le juge pas
    if (a.fmt === 'pct' && a.n?.b !== undefined && a.n.b < 10 && ['fg', 'efg', 'ts', 'ft', 'oefg'].includes(a.k)) continue;
    const vals = refs.map((r) => r.flatMap((x) => x.items).find((x) => x.k === a.k)?.v).filter((v): v is number => typeof v === 'number');
    if (vals.length < (o.minRefs ?? 1)) continue;
    const ref = median(vals), low = LOW.has(a.k);
    let d: number;
    if (a.fmt === 'pct') d = (a.v - ref) / 0.05;
    else if (a.fmt === 'signed') d = (a.v - ref) / 3;
    else {
      if (ref <= 0 || Math.abs(a.v - ref) < (a.fmt === 'ratio' ? 0.1 : 0.5)) { out.set(a.k, { level: 'ok', v: a.v, ref, fmt: a.fmt, d: 0 }); continue; }
      const r = a.v / ref; d = r >= 1 ? (r - 1) / (g - 1) : -(1 - r) / (1 - w);
    }
    if (low) d = -d;
    out.set(a.k, { level: d >= 1 ? 'fort' : d <= -1 ? 'travail' : 'ok', v: a.v, ref, fmt: a.fmt, d });
  }
  return out;
}

// Constats tirés des feuilles de stats (Espace Club, staff seulement) : joueur, équipe, match.
// Rien d'inventé : chaque constat est une règle de calcul simple, avec un minimum de matchs, et donne ses chiffres.
// Fonctions pures (ops/test/insights.test.ts). Les textes sont des clés de traduction (note) avec leurs valeurs (v).
import { boxScore, emptyLine, forPct, noAttempts, reb, shotsKnown, type Line, type LiveStats, type RosterPlayer } from '../lib/stats';
import { TH0, type Th } from './thresholds';
import type { Goal } from '../hoopcamp/types';

export type Level = 'fort' | 'attention' | 'info';
export interface Insight {
  level: Level; note: string; v?: Record<string, string | number>;
  /** valeurs à traduire elles aussi (libellés) */ tv?: string[];
  /** exercice Hoop Camp proposé et accent du programme sur mesure */ ex?: string; goal?: Goal;
  /** priorité d'affichage */ score: number;
}
/** Exercices Hoop Camp proposés (identifiants vérifiés par le test) */
export const EX_NAME: Record<string, string> = {
  'mec-lf-routine': 'Ma routine de lancer franc', 'tir-lancers-francs': 'Lancers francs par 2', 'tir-trois-points': 'Tirs à 3 points',
  'tir-mikan-tir': 'Tirs tout près du cercle', 'dri-petit-espace': 'Dribble dans un mouchoir', 'pas-dribble-passe': 'Dribble puis passe sans arrêt',
  'def-position': 'Position de défense',
};

/** Minimum de matchs (feuilles terminées) avant un constat */
export const MIN_GAMES = 3;
const r1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1).replace('.0', '');
const pc = (m: number, a: number) => Math.round((m / a) * 100);
const ddmm = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
const QL = [['1', '1er'], ['2', '2e'], ['3', '3e'], ['4', '4e']];
const qLabel = (q: number) => QL[q - 1][1];
const STAT = [['pts', 'points'], ['reb', 'rebonds'], ['pd', 'passes décisives'], ['in', 'interceptions'], ['ct', 'contres'], ['bp', 'balles perdues'], ['ro', 'rebonds offensifs']];
const label = (k: string) => STAT.find((x) => x[0] === k)![1];
type M = 'pts' | 'reb' | 'pd' | 'in' | 'ct' | 'bp' | 'ro';
const val = (l: Line, k: M) => (k === 'reb' ? reb(l) : l[k]);
const add = (a: Line, b: Line) => { for (const k of Object.keys(a) as (keyof Line)[]) a[k] += b[k] ?? 0; };
const sortI = (l: Insight[]) => l.sort((a, b) => b.score - a.score);

/** Un match d'un joueur ou de l'équipe : sa ligne, tirs ratés connus ou non, points par quart-temps (si notés) */
export interface G { id: number; d?: string; opp?: string; l: Line; known: boolean; qp?: number[] }

/** Points par quart-temps (1 à 4) ; undefined si des points n'ont pas de quart-temps (import de la feuille officielle) */
function quarters(ev: LiveStats['ev'], p?: string): number[] | undefined {
  const q = [0, 0, 0, 0];
  for (const e of ev) {
    if (p !== undefined && e.p !== p) continue;
    const v = e.k === '2+' ? 2 : e.k === '3+' ? 3 : e.k === '1+' ? 1 : 0;
    if (!v) continue;
    if (e.q < 1) return undefined;
    if (e.q <= 4) q[e.q - 1] += v;
  }
  return q;
}
const byDate = (a: { d?: string }, b: { d?: string }) => (a.d ?? '').localeCompare(b.d ?? '');
const finals = (sheets: LiveStats[]) => sheets.filter((x) => x.status === 'final');

/** Matchs d'un joueur (clé de regroupement keyOf : la fiche reliée), du plus ancien au plus récent */
export function playerGames(sheets: LiveStats[], key: string, keyOf: (p: RosterPlayer) => string | undefined): G[] {
  const out: G[] = [];
  for (const sh of finals(sheets)) {
    const p = sh.roster.find((x) => keyOf(x) === key);
    if (!p) continue;
    const raw = boxScore(sh.ev).by.get(p.k);
    if (!raw) continue;
    const known = shotsKnown(sh);
    out.push({ id: sh.gameId, d: sh.date, opp: sh.opp, l: known ? raw : noAttempts(raw), known, qp: quarters(sh.ev, p.k) });
  }
  return out.sort(byDate);
}
export function teamGames(sheets: LiveStats[]): G[] {
  return finals(sheets).map((sh) => { const known = shotsKnown(sh), t = boxScore(sh.ev).tot; return { id: sh.gameId, d: sh.date, opp: sh.opp, l: known ? t : noAttempts(t), known, qp: quarters(sh.ev) }; }).sort(byDate);
}
function totals(games: G[]) {
  const tot = emptyLine(), sh = emptyLine();
  for (const g of games) { add(tot, g.l); if (g.known) add(sh, forPct(g.l)); }
  return { tot, sh };
}

/** Constats d'adresse (seuils de couleur réglés par le coach), communs au joueur et à l'équipe */
function shooting(sh: Line, th: Th, min: number, team: boolean): Insight[] {
  const out: Insight[] = [];
  if (sh.a1 >= min) {
    const p = pc(sh.m1, sh.a1);
    if (p < th.p1[1]) out.push({ level: 'attention', note: 'Lancers francs : {p} % ({m}/{a}), sous le seuil de {s} %.', v: { p, m: sh.m1, a: sh.a1, s: th.p1[1] }, ex: team ? 'tir-lancers-francs' : 'mec-lf-routine', goal: 'tir', score: 60 });
    else if (p >= th.p1[0]) out.push({ level: 'fort', note: 'Fiable aux lancers francs : {p} % ({m}/{a}).', v: { p, m: sh.m1, a: sh.a1 }, score: 45 });
  }
  if (sh.a3 >= min) {
    const p = pc(sh.m3, sh.a3);
    if (p >= th.p3[0]) out.push({ level: 'fort', note: 'Belle adresse à 3 pts : {p} % ({m}/{a}).', v: { p, m: sh.m3, a: sh.a3 }, score: 50 });
    else if (p < th.p3[1] && sh.a3 >= min * 1.5) out.push({ level: 'attention', note: 'Tirs à 3 pts : {p} % ({m}/{a}), sous le seuil de {s} %.', v: { p, m: sh.m3, a: sh.a3, s: th.p3[1] }, ex: 'tir-trois-points', goal: 'tir', score: 40 });
  }
  if (sh.a2 >= min * 1.5) {
    const p = pc(sh.m2, sh.a2);
    if (p < th.p2[1]) out.push({ level: 'attention', note: 'Tirs à 2 pts : {p} % ({m}/{a}), sous le seuil de {s} %.', v: { p, m: sh.m2, a: sh.a2, s: th.p2[1] }, ex: 'tir-mikan-tir', goal: 'finition', score: 55 });
    else if (p >= th.p2[0]) out.push({ level: 'fort', note: 'Belle adresse à 2 pts : {p} % ({m}/{a}).', v: { p, m: sh.m2, a: sh.a2 }, score: 40 });
  }
  return out;
}

/** Joueur. mates : moyennes par match des joueurs de l'équipe (≥ 3 matchs), pour « meilleur de l'équipe » */
export function playerInsights(games: G[], mates: Map<string, { gp: number; tot: Line }>, pid: string, th: Th = TH0): Insight[] {
  const n = games.length, out: Insight[] = [];
  if (n < MIN_GAMES) return out;
  const { tot, sh } = totals(games), a = (k: M) => val(tot, k) / n;
  // Meilleur de l'équipe (au moins 4 joueurs comparés)
  const peers = [...mates.entries()].filter(([, s]) => s.gp >= MIN_GAMES);
  if (peers.length >= 4) for (const k of ['pts', 'reb', 'pd', 'in', 'ct'] as M[]) {
    const mine = a(k);
    if (mine > 0 && peers.every(([id, s]) => id === pid || val(s.tot, k) / s.gp < mine)) out.push({ level: 'fort', note: 'N°1 de l’équipe aux {s} : {x} par match.', v: { s: label(k), x: r1(mine) }, tv: ['s'], score: 90 - ['pts', 'reb', 'pd', 'in', 'ct'].indexOf(k) });
  }
  // Forme : 3 derniers matchs comparés aux précédents
  if (n >= 5) {
    const last = games.slice(-3), before = games.slice(0, -3);
    const la = last.reduce((s, g) => s + g.l.pts, 0) / 3, ba = before.reduce((s, g) => s + g.l.pts, 0) / before.length;
    if (la - ba >= 2 && la >= ba * 1.3) out.push({ level: 'fort', note: 'En forme : {a} pts par match sur ses 3 derniers matchs, contre {b} avant.', v: { a: r1(la), b: r1(ba) }, score: 85 });
    else if (ba - la >= 2 && la <= ba * 0.7) out.push({ level: 'attention', note: 'Moins de points sur ses 3 derniers matchs : {a} par match, contre {b} avant.', v: { a: r1(la), b: r1(ba) }, score: 70 });
  }
  // Record et série
  const best = games.reduce((b, g) => (g.l.pts > b.l.pts ? g : b), games[0]);
  if (best.l.pts > 0) {
    if (best === games[n - 1] && games.slice(0, -1).every((g) => g.l.pts < best.l.pts)) out.push({ level: 'fort', note: 'Record personnel au dernier match : {n} pts contre {o}.', v: { n: best.l.pts, o: best.opp ?? '?' }, score: 88 });
    else out.push({ level: 'info', note: 'Record de la saison : {n} pts contre {o} ({d}).', v: { n: best.l.pts, o: best.opp ?? '?', d: ddmm(best.d) }, score: 20 });
  }
  for (const T of [20, 15, 10, 5]) {
    let c = 0;
    for (let i = n - 1; i >= 0 && games[i].l.pts >= T; i--) c++;
    if (c >= 3) { out.push({ level: 'fort', note: '{n} matchs d’affilée à {t} pts ou plus.', v: { n: c, t: T }, score: 80 }); break; }
  }
  // Son quart-temps (matchs dont les quarts-temps sont notés)
  const qg = games.filter((g) => g.qp);
  const qs = [0, 1, 2, 3].map((i) => qg.reduce((s, g) => s + g.qp![i], 0)), qt = qs.reduce((x, y) => x + y, 0);
  if (qg.length >= MIN_GAMES && qt >= 15) {
    const i = qs.indexOf(Math.max(...qs)), p = pc(qs[i], qt);
    if (p >= 40) out.push(i === 3
      ? { level: 'fort', note: 'Finit fort : {p} % de ses points au 4e quart-temps.', v: { p }, score: 65 }
      : { level: 'info', note: 'Son quart-temps : le {q} ({p} % de ses points).', v: { q: qLabel(i + 1), p }, tv: ['q'], score: 35 });
  }
  // Fautes
  const f = tot.f / n, f4 = games.filter((g) => g.l.f >= 4).length;
  if (f >= 3 && f4 >= 2) out.push({ level: 'attention', note: 'Fautes : {a} par match, et 4 ou plus dans {n} matchs sur {g}.', v: { a: r1(f), n: f4, g: n }, ex: 'def-position', goal: 'defense', score: 62 });
  // Balles perdues / passes
  const bp = tot.bp / n, pd = tot.pd / n;
  if (bp >= 2 && bp >= pd * 1.5) out.push({ level: 'attention', note: 'Plus de balles perdues ({b}) que de passes décisives ({p}) par match.', v: { b: r1(bp), p: r1(pd) }, ex: 'dri-petit-espace', goal: 'dribble', score: 58 });
  else if (pd >= 2.5 && pd >= bp * 2) out.push({ level: 'fort', note: 'Passes fiables : {p} passes décisives pour {b} balle(s) perdue(s) par match.', v: { p: r1(pd), b: r1(bp) }, score: 60 });
  if (tot.in / n >= 2) out.push({ level: 'fort', note: 'Défense active : {n} interceptions par match.', v: { n: r1(tot.in / n) }, score: 55 });
  if (tot.ro / n >= 2) out.push({ level: 'fort', note: 'Va chercher les rebonds offensifs : {n} par match.', v: { n: r1(tot.ro / n) }, score: 52 });
  // Adresse : seulement sur les matchs où les tirs ratés sont notés
  out.push(...shooting(sh, th, 10, false));
  return sortI(out);
}

/** Équipe. results : score officiel de chaque match (gameId → nous / eux), pour les clés des victoires ;
 *  streak : série de victoires en cours (résultats officiels) ; scorers : points par joueur (nom affiché) */
export function teamInsights(sheets: LiveStats[], o: { th?: Th; results?: Map<number, { us: number; them: number }>; streak?: number; keyOf: (p: RosterPlayer) => string | undefined; who: (key: string) => string }): Insight[] {
  const th = o.th ?? TH0, games = teamGames(sheets), n = games.length, out: Insight[] = [];
  if (o.streak && o.streak >= 3) out.push({ level: 'fort', note: '{n} victoires d’affilée.', v: { n: o.streak }, score: 95 });
  if (n < MIN_GAMES) return sortI(out);
  const { tot, sh } = totals(games);
  // Quarts-temps
  const qg = games.filter((g) => g.qp);
  if (qg.length >= MIN_GAMES) {
    const qa = [0, 1, 2, 3].map((i) => qg.reduce((s, g) => s + g.qp![i], 0) / qg.length);
    const lo = qa.indexOf(Math.min(...qa)), hi = qa.indexOf(Math.max(...qa));
    const rest = (i: number) => (qa.reduce((x, y) => x + y, 0) - qa[i]) / 3;
    if (rest(lo) - qa[lo] >= 2) out.push({ level: 'attention', note: 'Quart-temps le plus faible : le {q} ({a} pts en moyenne, contre {b} pour les autres).', v: { q: qLabel(lo + 1), a: r1(qa[lo]), b: r1(rest(lo)) }, tv: ['q'], score: 75 });
    if (qa[hi] - rest(hi) >= 2) out.push({ level: 'fort', note: 'Meilleur quart-temps : le {q} ({a} pts en moyenne, contre {b} pour les autres).', v: { q: qLabel(hi + 1), a: r1(qa[hi]), b: r1(rest(hi)) }, tv: ['q'], score: 60 });
  }
  // Clés des victoires : moyennes en victoire / en défaite (au moins 2 de chaque)
  if (o.results) {
    const w = games.filter((g) => { const r = o.results!.get(g.id); return r && r.us > r.them; }), l = games.filter((g) => { const r = o.results!.get(g.id); return r && r.us < r.them; });
    if (w.length >= 2 && l.length >= 2) {
      const keys = (['in', 'bp', 'reb', 'ro', 'pd'] as M[]).map((k) => {
        const aw = w.reduce((s, g) => s + val(g.l, k), 0) / w.length, al = l.reduce((s, g) => s + val(g.l, k), 0) / l.length;
        const good = k === 'bp' ? al - aw : aw - al;
        return { k, aw, al, good, rel: good / Math.max(1, Math.max(aw, al)) };
      }).filter((x) => x.good >= 1.5 && x.rel >= 0.2).sort((a, b) => b.rel - a.rel).slice(0, 2);
      for (const x of keys) out.push({ level: 'info', note: 'Clé des victoires : {a} {s} par match en victoire, contre {b} en défaite.', v: { a: r1(x.aw), s: label(x.k), b: r1(x.al) }, tv: ['s'], score: 85 - keys.indexOf(x) });
    }
  }
  // Répartition des points
  const pts = new Map<string, number>();
  let scorers = 0;
  for (const s of finals(sheets)) {
    const { by } = boxScore(s.ev);
    let c = 0;
    for (const p of s.roster) { const v = by.get(p.k)?.pts ?? 0; if (v > 0) c++; const k = o.keyOf(p) ?? `#${p.n} ${p.name}`; pts.set(k, (pts.get(k) ?? 0) + v); }
    scorers += c;
  }
  if (tot.pts >= 50) {
    const [top, v] = [...pts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0], p = pc(v, tot.pts);
    if (p >= 35) out.push({ level: 'info', note: '{p} marque {s} % des points de l’équipe.', v: { p: o.who(top), s: p }, score: 50 });
  }
  if (scorers / n >= 5) out.push({ level: 'fort', note: 'Attaque partagée : {n} marqueurs différents par match en moyenne.', v: { n: r1(scorers / n) }, score: 55 });
  // Progression : première moitié des matchs / seconde moitié
  if (n >= 6) {
    const h = Math.floor(n / 2), a1 = games.slice(0, h).reduce((s, g) => s + g.l.pts, 0) / h, a2 = games.slice(h).reduce((s, g) => s + g.l.pts, 0) / (n - h);
    if (a2 - a1 >= 4) out.push({ level: 'fort', note: 'Progression : {b} pts par match sur les {n} derniers matchs, contre {a} sur les premiers.', v: { a: r1(a1), b: r1(a2), n: n - h }, score: 80 });
    else if (a1 - a2 >= 4) out.push({ level: 'attention', note: 'Moins de points récemment : {b} par match sur les {n} derniers matchs, contre {a} sur les premiers.', v: { a: r1(a1), b: r1(a2), n: n - h }, score: 70 });
  }
  const bp = tot.bp / n, pd = tot.pd / n;
  if (bp >= 10 && bp >= pd * 2) out.push({ level: 'attention', note: 'Balles perdues : {b} par match, pour {p} passes décisives.', v: { b: r1(bp), p: r1(pd) }, ex: 'pas-dribble-passe', goal: 'passe', score: 65 });
  out.push(...shooting(sh, th, 20, true));
  return sortI(out);
}

/** Match terminé : records et premières, comparés aux autres matchs terminés de l'équipe (others) */
export function matchInsights(st: LiveStats, others: LiveStats[], keyOf: (p: RosterPlayer) => string | undefined, who: (k: string) => string): Insight[] {
  const out: Insight[] = [], prev = finals(others).filter((x) => x.gameId !== st.gameId);
  const { by, tot } = boxScore(st.ev);
  const MIN: Record<string, number> = { pts: 6, reb: 5, pd: 3, in: 3 };
  for (const p of st.roster) {
    const l = by.get(p.k), key = keyOf(p) ?? p.k;
    if (!l) continue;
    const pg = playerGames(prev, key, (x) => keyOf(x) ?? x.k);
    if (pg.length < 2) continue;
    if (l.pts > 0 && pg.every((g) => g.l.pts === 0)) { out.push({ level: 'fort', note: 'Premiers points de la saison pour {p} !', v: { p: who(p.k) }, score: 90 }); continue; }
    for (const k of ['pts', 'reb', 'pd', 'in'] as M[]) {
      const b = Math.max(...pg.map((g) => val(g.l, k))), c = val(l, k);
      if (c >= MIN[k] && c > b) { out.push({ level: 'fort', note: 'Record personnel pour {p} : {n} {s} (avant : {b}).', v: { p: who(p.k), n: c, s: label(k), b }, tv: ['s'], score: 80 - ['pts', 'reb', 'pd', 'in'].indexOf(k) }); break; }
    }
  }
  const tg = teamGames(prev);
  if (tg.length >= 2) {
    for (const k of 'pts in'.split(' ') as M[]) {
      const b = Math.max(...tg.map((g) => val(g.l, k))), c = val(tot, k);
      if (c > b) out.push({ level: 'fort', note: 'Meilleur total de la saison : {n} {s} (avant : {b}).', v: { n: c, s: label(k), b }, tv: ['s'], score: 85 });
    }
    const sc = st.roster.filter((p) => (by.get(p.k)?.pts ?? 0) > 0).length;
    const scPrev = Math.max(...finals(prev).map((s) => { const b2 = boxScore(s.ev).by; return s.roster.filter((p) => (b2.get(p.k)?.pts ?? 0) > 0).length; }));
    if (sc >= 5 && sc > scPrev) out.push({ level: 'fort', note: '{n} joueurs différents ont marqué : du jamais vu cette saison.', v: { n: sc }, score: 75 });
  }
  const q = quarters(st.ev);
  if (q && q.some((x) => x > 0)) { const i = q.indexOf(Math.max(...q)); out.push({ level: 'info', note: 'Meilleur quart-temps du match : le {q} ({n} pts).', v: { q: qLabel(i + 1), n: q[i] }, tv: ['q'], score: 30 }); }
  return sortI(out).slice(0, 6);
}

/** Hoop Camp sur mesure à partir des points à travailler : accents et exercices mis en avant (le coach relit avant d'envoyer) */
export function campPlan(items: Insight[]): { goals: Goal[]; focus: string[] } {
  const todo = items.filter((x) => x.level === 'attention');
  return { goals: [...new Set(todo.map((x) => x.goal).filter((g): g is Goal => !!g))], focus: [...new Set(todo.map((x) => x.ex).filter((e): e is string => !!e))] };
}

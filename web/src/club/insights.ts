// Constats tirés des feuilles de stats (Espace Club, staff seulement) : joueur, équipe, match.
// Rien d'inventé : chaque constat est une règle de calcul simple, avec un minimum de matchs, et donne ses chiffres.
// Fonctions pures (ops/test/insights.test.ts). Les textes sont des clés de traduction (note) avec leurs valeurs (v).
import { boxScore, emptyLine, forPct, noAttempts, reb, shotsKnown, type Line, type LiveStats, type RosterPlayer } from '../lib/stats';
import { TH0, type Th } from './thresholds';
import type { Goal } from '../hoopcamp/types';
import { LEVEL_FR, type CatProfile } from './catProfile';

export type Level = 'fort' | 'attention' | 'info';
export interface Insight {
  level: Level; note: string; v?: Record<string, string | number>;
  /** valeurs à traduire elles aussi (libellés ; « a|b » : liste de libellés) */ tv?: string[];
  /** exercices Hoop Camp proposés et accent du programme sur mesure */ ex?: string[]; goal?: Goal;
  /** conseil pour l'entraînement et pour les matchs (clés de traduction, mêmes valeurs v) */ train?: string; game?: string;
  /** thème du point à travailler (lf, p2, p3, f, bp, reg, reb, pd, in, pts, q) : commun à l'équipe ou propre au joueur */ theme?: string;
  /** priorité d'affichage */ score: number;
}
/** Exercices Hoop Camp proposés (identifiants vérifiés par le test) */
export const EX_NAME: Record<string, string> = {
  'mec-lf-routine': 'Ma routine de lancer franc', 'tir-lancers-francs': 'Lancers francs par 2', 'tir-trois-points': 'Tirs à 3 points',
  'tir-mikan-tir': 'Tirs tout près du cercle', 'dri-petit-espace': 'Dribble dans un mouchoir', 'pas-dribble-passe': 'Dribble puis passe sans arrêt',
  'def-position': 'Position de défense', 'def-glisse-laterale': 'Glissades défensives', 'def-boxout': 'Écran au rebond (box-out)', 'def-mains-actives': 'Mains actives',
  'pas-fixer-passer': 'Fixe et passe (lay-up ou passe ?)', 'tir-catch-shoot': 'Réception-tir au panier', 'tir-close-out': 'Tir après un sprint',
  'fin-lay-up-gauche': 'Lay-up main gauche', 'fin-power-layup': 'Power lay-up (deux pieds)', 'fin-defi-10-lay-ups': 'Défi 10 lay-ups',
};
// Consignes de match choisies selon le cas (valeurs = clés de traduction)
const INS_GAME = {
  q1: 'Préparer le début de match : échauffement plus intense, première attaque connue de tous.',
  q3: 'Soigner le retour des vestiaires : consignes simples à la mi-temps, première attaque préparée.',
  q: 'Préparer ce quart-temps : rotation prévue à l’avance, temps mort dès le premier mauvais passage.',
  bp: 'Objectif de match : {o} balles perdues au plus.',
  key: 'Objectif de match : {o} {s} ou plus.',
};
// Conseils de coach réutilisés (entraînement / match) pour chaque point à travailler
const ADV = {
  lf: { theme: 'lf', train: 'Lancers francs en fin de séance, fatigué, par séries de 2 avec toujours la même routine.', game: 'Même routine à chaque lancer franc : dribbles, respiration, regard sur l’avant du cercle.' },
  p2: { theme: 'p2', train: 'Finitions près du cercle des deux mains, en mouvement et après un contact (main faible, power lay-up).', game: 'Chercher les tirs faciles : contre-attaque, attaque du cercle, passe en plus vers le joueur libre ; éviter les tirs forcés en déséquilibre.' },
  p3: { theme: 'p3', train: 'Réception-tir les pieds prêts, à une distance où le geste reste propre, avant de reculer.', game: 'Ne prendre le 3 pts qu’en réception-tir, seul et équilibré, jamais en fin de dribble forcé.' },
  p2s: { theme: 'p2', train: 'Finitions près du cercle des deux mains, en mouvement et après un contact (main faible, power lay-up).', game: 'Chercher les tirs faciles : contre-attaque, écrans (porteur et non-porteur) pour libérer un joueur près du cercle, passe en plus ; éviter les tirs forcés.' },
  f: { theme: 'f', train: 'Défense sur porteur sans les mains (mains derrière le dos), glissades, puis contestation main haute.', game: 'Défendre avec les pieds, main haute sur le tir ; ne pas tendre les bras sur le dribbleur ni faire faute loin du panier.' },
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
/** Liste d'exercices (« a b » : écrit ainsi pour ne pas être pris pour un libellé à traduire) */
const X = (ids: string) => ids.split(' ');
const sortI = (l: Insight[]) => l.sort((a, b) => b.score - a.score);
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const sd = (x: number[]) => { const m = mean(x); return Math.sqrt(mean(x.map((v) => (v - m) ** 2))); };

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
// Sous le seuil orange : point à travailler ; entre l'orange et le vert, avec assez de tirs : sous l'objectif (le vert)
function shooting(sh: Line, th: Th, min: number, team: boolean, prof?: CatProfile): Insight[] {
  const out: Insight[] = [];
  if (sh.a1 >= min) {
    const p = pc(sh.m1, sh.a1), ex = team ? X('tir-lancers-francs mec-lf-routine') : X('mec-lf-routine tir-lancers-francs');
    if (p < th.p1[1]) out.push({ level: 'attention', note: 'Lancers francs : {p} % ({m}/{a}), sous le seuil de {s} %.', v: { p, m: sh.m1, a: sh.a1, s: th.p1[1] }, ex, goal: 'tir', ...ADV.lf, score: 60 });
    else if (p >= th.p1[0]) out.push({ level: 'fort', note: 'Fiable aux lancers francs : {p} % ({m}/{a}).', v: { p, m: sh.m1, a: sh.a1 }, score: 45 });
    else if (sh.a1 >= min * 2) out.push({ level: 'attention', note: 'Lancers francs : {p} % ({m}/{a}), sous l’objectif de {s} %.', v: { p, m: sh.m1, a: sh.a1, s: th.p1[0] }, ex, goal: 'tir', ...ADV.lf, score: 38 });
  }
  if (sh.a3 >= min && prof?.threes !== false) {
    const p = pc(sh.m3, sh.a3);
    if (p >= th.p3[0]) out.push({ level: 'fort', note: 'Belle adresse à 3 pts : {p} % ({m}/{a}).', v: { p, m: sh.m3, a: sh.a3 }, score: 50 });
    else if (p < th.p3[1] && sh.a3 >= min * 1.5) out.push({ level: 'attention', note: 'Tirs à 3 pts : {p} % ({m}/{a}), sous le seuil de {s} %.', v: { p, m: sh.m3, a: sh.a3, s: th.p3[1] }, ex: X('tir-catch-shoot tir-trois-points'), goal: 'tir', ...ADV.p3, score: 40 });
  }
  if (sh.a2 >= min * 1.5) {
    const p = pc(sh.m2, sh.a2), ex = team ? X('fin-defi-10-lay-ups fin-lay-up-gauche') : X('tir-mikan-tir fin-lay-up-gauche fin-power-layup');
    const adv = team && prof?.screens === 'all' ? ADV.p2s : ADV.p2;
    if (p < th.p2[1]) out.push({ level: 'attention', note: 'Tirs à 2 pts : {p} % ({m}/{a}), sous le seuil de {s} %.', v: { p, m: sh.m2, a: sh.a2, s: th.p2[1] }, ex, goal: 'finition', ...adv, score: 55 });
    else if (p >= th.p2[0]) out.push({ level: 'fort', note: 'Belle adresse à 2 pts : {p} % ({m}/{a}).', v: { p, m: sh.m2, a: sh.a2 }, score: 40 });
    else if (sh.a2 >= min * 3) out.push({ level: 'attention', note: 'Tirs à 2 pts : {p} % ({m}/{a}), sous l’objectif de {s} % : des paniers faciles manqués.', v: { p, m: sh.m2, a: sh.a2, s: th.p2[0] }, ex, goal: 'finition', ...adv, score: 50 });
  }
  return out;
}

/** Contexte de la catégorie (règles AWBB) quand il explique des points à travailler : tirs, balles perdues */
function context(out: Insight[], prof: CatProfile | undefined, team: boolean): Insight[] {
  if (!prof) return [];
  const todo = new Set(out.filter((x) => x.level === 'attention').map((x) => x.theme));
  const shots = todo.has('p2') || todo.has('p3') || todo.has('lf'), res: Insight[] = [];
  const a = prof.age;
  if (a === 14 && (shots || todo.has('bp'))) {
    res.push({ level: 'info', note: 'En U14 : paniers à 3,05 m, ballon taille 5 et 24 secondes. L’adresse et les balles perdues sont souvent en retrait, surtout en 1re année. Les seuils par défaut en tiennent compte.', score: 15 });
  }
  if (a === 14 && team) {
    if (prof.fed === 'AWBB') res.push({ level: 'info', note: 'Règles U14 AWBB 2026-2027 : défense individuelle obligatoire (pas de zone ni de zone press), écran seulement sur le porteur du ballon.', score: 13 });
    if (prof.fed === 'VBL' && prof.screens === 'none') res.push({ level: 'info', note: 'Règles U14 Basketbal Vlaanderen 2026-2027 : défense individuelle obligatoire (pas de zone ni de prise à deux), aucun écran (hand-off permis).', score: 13 });
    if (prof.fed === 'VBL' && prof.screens === 'ball') res.push({ level: 'info', note: 'Règles U14 Basketbal Vlaanderen, niveau national : défense individuelle obligatoire (pas de zone), écran seulement sur le porteur du ballon.', score: 13 });
  }
  if (a === 16 && shots && prof.f) res.push({ level: 'info', note: 'En U16 filles, passage au ballon taille 6 (taille 5 en U14) : l’adresse baisse souvent en début de saison.', score: 14 });
  if (a === 16 && shots && !prof.f) res.push({ level: 'info', note: 'En U16 garçons, passage au ballon taille 7 (taille 5 en U14) : l’adresse baisse souvent en début de saison.', score: 14 });
  if (prof.mini && shots) {
    if (prof.fed === 'AWBB' && a !== null && a >= 11) res.push({ level: 'info', note: 'U12 AWBB : paniers à 2,60 m, ballon taille 5, tir à 3 points permis, pas d’écran, défense individuelle obligatoire. Les seuils par défaut sont adaptés.', score: 14 });
    else if (prof.fed === 'VBL' && a !== null && a >= 9) res.push({ level: 'info', note: 'Minibasket Basketbal Vlaanderen : paniers à 2,60 m, tout panier vaut 2 points (même de loin), pas d’écran, défense individuelle obligatoire. Les seuils par défaut sont adaptés.', score: 14 });
    else res.push({ level: 'info', note: 'Mini-basket : paniers à 2,60 m. Les seuils par défaut sont adaptés.', score: 14 });
  }
  if (team && prof.level && prof.level !== 'P' && prof.age !== null && prof.age < 99) res.push({ level: 'info', note: 'Niveau {l} : les seuils de tir par défaut sont un peu plus bas (défenses plus solides).', v: { l: LEVEL_FR[prof.level] }, tv: ['l'], score: 12 });
  return res;
}

/** Joueur. mates : moyennes par match des joueurs de l'équipe (≥ 3 matchs), pour « meilleur de l'équipe » */
export function playerInsights(games: G[], mates: Map<string, { gp: number; tot: Line }>, pid: string, th: Th = TH0, prof?: CatProfile): Insight[] {
  const n = games.length, out: Insight[] = [];
  if (n < MIN_GAMES) return out;
  const { tot, sh } = totals(games), a = (k: M) => val(tot, k) / n;
  // Meilleur de l'équipe (au moins 4 joueurs comparés)
  const peers = [...mates.entries()].filter(([, s]) => s.gp >= MIN_GAMES);
  const top: M[] = [];
  if (peers.length >= 4) for (const k of ['pts', 'reb', 'pd', 'in', 'ct'] as M[]) {
    const mine = a(k);
    if (mine > 0 && peers.every(([id, s]) => id === pid || val(s.tot, k) / s.gp < mine)) top.push(k);
  }
  // Un seul constat « leader » (pas une ligne par statistique)
  if (top.length === 1) out.push({ level: 'fort', note: 'N°1 de l’équipe aux {s} : {x} par match.', v: { s: label(top[0]), x: r1(a(top[0])) }, tv: ['s'], score: 90 });
  else if (top.length > 1) out.push({ level: 'fort', note: 'Leader de l’équipe : n°1 aux {s} ({x} par match).', v: { s: top.map(label).join('|'), x: top.map((k) => r1(a(k))).join(' · ') }, tv: ['s'], score: 92 });
  // Moyenne d'un joueur de l'équipe (autres joueurs, au moins 3 matchs) pour situer balles perdues et fautes
  const others = peers.filter(([id]) => id !== pid), teamAvg = (k: M | 'f') => (others.length >= 3 ? mean(others.map(([, s]) => (k === 'f' ? s.tot.f : val(s.tot, k)) / s.gp)) : null);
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
  // Série : seulement si le seuil compte pour lui (pas « 5 pts d'affilée » pour un joueur à 15 de moyenne)
  const avgPts = tot.pts / n;
  for (const T of [20, 15, 10, 5].filter((x) => x >= avgPts * 0.5)) {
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
  // Irrégularité : écart-type des points élevé par rapport à sa moyenne
  const pts = games.map((g) => g.l.pts), pm = mean(pts);
  if (n >= 4 && pm >= 6 && sd(pts) / pm >= 0.55) {
    const lim = Math.round(pm * 0.6), low = pts.filter((x) => x < lim).length;
    if (low >= 2) out.push({ level: 'attention', note: 'Irrégulier : de {a} à {b} pts selon les matchs, moins de {t} pts dans {n} matchs sur {g}.', v: { a: Math.min(...pts), b: Math.max(...pts), t: lim, n: low, g: n },
      ex: X('tir-close-out'), goal: 'tir', theme: 'reg', train: 'Répéter ses tirs préférés en situation de match : fatigué, après un sprint, avec un défenseur.',
      game: 'L’impliquer dès le début : une première action jouée pour lui ou elle et des paniers faciles (contre-attaque, près du cercle) quand le tir ne rentre pas.', score: 64 });
  }
  // Fautes
  const f = tot.f / n, f4 = games.filter((g) => g.l.f >= 4).length, fm = teamAvg('f');
  if (f >= 3 && f4 >= 2) out.push({ level: 'attention', note: 'Fautes : {a} par match, et 4 ou plus dans {n} matchs sur {g}.', v: { a: r1(f), n: f4, g: n }, ex: X('def-glisse-laterale def-position'), goal: 'defense', ...ADV.f, score: 62 });
  else if (fm !== null && f >= 2.5 && f >= fm * 1.5) out.push({ level: 'attention', note: 'Fautes : {a} par match, contre {m} en moyenne dans l’équipe.', v: { a: r1(f), m: r1(fm) }, ex: X('def-glisse-laterale def-position'), goal: 'defense', ...ADV.f, score: 48 });
  // Balles perdues : nombre, comparé à l'équipe, et rapport passes décisives / balles perdues (un meneur fiable vise 2 pour 1)
  const bp = tot.bp / n, pd = tot.pd / n, bm = teamAvg('bp');
  const bpHigh = bp >= 3 || (bm !== null && bp >= 2 && bp >= (bm * 100) / th.rel[1]);
  const bpAdv = { ex: X('dri-petit-espace pas-fixer-passer'), goal: 'dribble' as Goal, theme: 'bp', train: 'Dribble sous pression avec un défenseur qui touche la balle, puis passe dès que l’aide arrive.',
    game: 'Protéger la balle (corps entre le défenseur et le ballon), ne s’arrêter de dribbler qu’avec une passe prête, choisir la passe simple.' };
  if (bpHigh && pd >= 2.5 && pd < bp * 2) out.push({ level: 'attention', note: 'Balles perdues : {b} par match pour {p} passes décisives (rapport {r} pour 1 ; un meneur fiable vise 2 pour 1).', v: { b: r1(bp), p: r1(pd), r: r1(pd / bp) }, ...bpAdv, score: 72 });
  else if (bpHigh && bm !== null) out.push({ level: 'attention', note: 'Balles perdues : {b} par match, contre {m} en moyenne dans l’équipe.', v: { b: r1(bp), m: r1(bm) }, ...bpAdv, score: 70 });
  else if (bpHigh) out.push({ level: 'attention', note: 'Balles perdues : {b} par match.', v: { b: r1(bp) }, ...bpAdv, score: 70 });
  else if (bp >= 2 && bp >= pd * 1.5) out.push({ level: 'attention', note: 'Plus de balles perdues ({b}) que de passes décisives ({p}) par match.', v: { b: r1(bp), p: r1(pd) }, ...bpAdv, score: 58 });
  else if (pd >= 2.5 && pd >= bp * 2) out.push({ level: 'fort', note: 'Passes fiables : {p} passes décisives pour {b} balle(s) perdue(s) par match.', v: { p: r1(pd), b: r1(bp) }, score: 60 });
  if (tot.in / n >= 2 && !top.includes('in')) out.push({ level: 'fort', note: 'Défense active : {n} interceptions par match.', v: { n: r1(tot.in / n) }, score: 55 });
  if (tot.ro / n >= 2) out.push({ level: 'fort', note: 'Va chercher les rebonds offensifs : {n} par match.', v: { n: r1(tot.ro / n) }, score: 52 });
  // Adresse : seulement sur les matchs où les tirs ratés sont notés
  out.push(...shooting(sh, th, 10, false, prof));
  // Toujours un axe de progression : la statistique la plus en retrait par rapport à l'équipe
  if (!out.some((x) => x.level === 'attention') && others.length >= 3) {
    const AX: Partial<Record<M, Pick<Insight, 'ex' | 'goal' | 'train' | 'game'>>> = {
      reb: { ex: X('def-boxout'), goal: 'defense', train: 'Écran au rebond (box-out) puis prise de balle à deux mains, au plus haut.', game: 'À chaque tir : trouver son adversaire, le bloquer, puis aller au ballon.' },
      pd: { ex: X('pas-fixer-passer'), goal: 'passe', train: 'Attaquer, fixer un défenseur et servir le joueur libre (2c1, 3c2).', game: 'Lever la tête après le premier dribble pour voir le joueur libre.' },
      in: { ex: X('def-mains-actives'), goal: 'defense', train: 'Mains actives dans les lignes de passe, en restant devant son joueur.', game: 'Main dans la ligne de passe quand son joueur est à une passe du ballon.' },
      pts: { ex: X('fin-defi-10-lay-ups'), goal: 'finition', train: 'Finitions en mouvement des deux côtés du panier.', game: 'Attaquer le cercle plus souvent quand le défenseur est trop près.' },
    };
    const lo = (Object.keys(AX) as M[]).map((k) => ({ k, m: teamAvg(k) ?? 0, x: a(k) })).filter((c) => c.m >= 1).map((c) => ({ ...c, r: c.x / c.m })).sort((p, q) => p.r - q.r)[0];
    if (lo && lo.r < 1) out.push({ level: 'attention', note: 'Axe de progression : les {s} ({x} par match, contre {m} en moyenne dans l’équipe).', v: { s: label(lo.k), x: r1(lo.x), m: r1(lo.m) }, tv: ['s'], ...AX[lo.k], theme: lo.k, score: 30 });
  }
  out.push(...context(out, prof, false));
  return sortI(out);
}

/** Équipe. results : score officiel de chaque match (gameId → nous / eux), pour les clés des victoires ;
 *  streak : série de victoires en cours (résultats officiels) ; scorers : points par joueur (nom affiché) */
export function teamInsights(sheets: LiveStats[], o: { prof?: CatProfile; th?: Th; results?: Map<number, { us: number; them: number }>; streak?: number; keyOf: (p: RosterPlayer) => string | undefined; who: (key: string) => string }): Insight[] {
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
    if (rest(lo) - qa[lo] >= 2) out.push({ level: 'attention', note: 'Quart-temps le plus faible : le {q} ({a} pts en moyenne, contre {b} pour les autres).', v: { q: qLabel(lo + 1), a: r1(qa[lo]), b: r1(rest(lo)) }, tv: ['q'], theme: 'q',
      game: lo === 0 ? INS_GAME.q1 : lo === 2 ? INS_GAME.q3 : INS_GAME.q, score: 75 });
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
      for (const x of keys) out.push({ level: 'info', note: 'Clé des victoires : {a} {s} par match en victoire, contre {b} en défaite.', v: { a: r1(x.aw), s: label(x.k), b: r1(x.al), o: Math.round(x.aw) }, tv: ['s'],
        game: x.k === 'bp' ? INS_GAME.bp : INS_GAME.key, score: 85 - keys.indexOf(x) });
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
    if (p >= 35) out.push({ level: 'info', note: '{p} marque {s} % des points de l’équipe.', v: { p: o.who(top), s: p }, game: 'Prévoir des actions pour les autres marqueurs : si {p} est bien défendu, l’équipe doit trouver d’autres solutions.', score: 50 });
  }
  if (scorers / n >= 5) out.push({ level: 'fort', note: 'Attaque partagée : {n} marqueurs différents par match en moyenne.', v: { n: r1(scorers / n) }, score: 55 });
  // Progression : première moitié des matchs / seconde moitié
  if (n >= 6) {
    const h = Math.floor(n / 2), a1 = games.slice(0, h).reduce((s, g) => s + g.l.pts, 0) / h, a2 = games.slice(h).reduce((s, g) => s + g.l.pts, 0) / (n - h);
    if (a2 - a1 >= 4) out.push({ level: 'fort', note: 'Progression : {b} pts par match sur les {n} derniers matchs, contre {a} sur les premiers.', v: { a: r1(a1), b: r1(a2), n: n - h }, score: 80 });
    else if (a1 - a2 >= 4) out.push({ level: 'attention', note: 'Moins de points récemment : {b} par match sur les {n} derniers matchs, contre {a} sur les premiers.', v: { a: r1(a1), b: r1(a2), n: n - h }, score: 70 });
  }
  const bp = tot.bp / n, pd = tot.pd / n;
  const mini = !!o.prof?.mini;
  if (bp >= 15 || (bp >= 10 && bp >= pd * 2)) out.push({ level: 'attention', note: 'Balles perdues : {b} par match, pour {p} passes décisives : autant de possessions sans tir.', v: { b: r1(bp), p: r1(pd) }, ex: X('pas-dribble-passe dri-petit-espace'), goal: 'passe', theme: 'bp',
    train: mini ? 'Jeux à 3 contre 3 avec 2 dribbles au plus ; passes courtes et démarquage vers le ballon.' : 'Jeux à 3 contre 3 ou 4 contre 4 avec 2 dribbles au plus et un point de pénalité par balle perdue ; passes sous pression.',
    game: mini ? 'Jouer simple : passes courtes, se démarquer vers le ballon, dribbler surtout pour avancer.' : 'Moins de dribbles : les joueurs viennent au-devant du ballon, passes à deux mains, attaque patiente ; tout le monde se replie vite après une perte.', score: 78 });
  // Fautes d'équipe : pénalité (2 lancers francs) dès la 5e faute d'équipe d'un quart-temps
  const f = tot.f / n;
  // Pénalité dès la 5e faute d'équipe : FIBA (U14 et plus) et U12 (AWBB et Flandre, textes 2026-2027) ; pas de fautes d'équipe en 4c4
  const fiba = o.prof?.teamFouls !== false && (!mini || o.prof?.rules?.teamFouls === true);
  if (f >= 16 && fiba) out.push({ level: 'attention', note: 'Fautes : {a} par match, soit {q} par quart-temps : l’adversaire tire vite des lancers francs (dès la 5e faute d’équipe du quart-temps).', v: { a: r1(f), q: r1(f / 4) }, theme: 'f',
    ex: X('def-glisse-laterale def-position'), goal: 'defense', train: 'Défense sur porteur sans les mains, glissades, aide et reprise sans contact.',
    game: 'Défendre avec les pieds ; éviter les fautes loin du panier et sur les tirs ; surveiller les fautes d’équipe à chaque quart-temps.', score: 68 });
  else if (f >= 16) out.push({ level: 'attention', note: 'Fautes : {a} par match.', v: { a: r1(f) }, theme: 'f', ex: X('def-glisse-laterale def-position'), goal: 'defense',
    train: 'Défense individuelle sans les mains : rester entre son joueur et le panier, glissades.', game: 'Défendre avec les pieds, sans toucher le porteur : le contact est interdit.', score: 66 });
  if (tot.in / n >= 12) out.push({ level: 'fort', note: 'Pression défensive : {n} interceptions par match.', v: { n: r1(tot.in / n) }, game: 'Garder cette pression : c’est une arme, surtout pour marquer en contre-attaque.', score: 58 });
  out.push(...shooting(sh, th, 20, true, o.prof));
  out.push(...context(out, o.prof, true));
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
  if (tg.length >= 2) {
    const bpa = mean(tg.map((g) => g.l.bp));
    if (tot.bp >= 8 && tot.bp >= bpa * 1.3) out.push({ level: 'attention', note: 'Balles perdues : {n} ce match, contre {m} en moyenne.', v: { n: tot.bp, m: r1(bpa) }, theme: 'bp', train: 'Prochain entraînement : jeux avec 2 dribbles au plus et passes sous pression.', score: 70 });
  }
  if (shotsKnown(st) && tot.a1 >= 8 && pc(tot.m1, tot.a1) < 50) out.push({ level: 'attention', note: 'Lancers francs : {m}/{a} ce match ({p} %).', v: { m: tot.m1, a: tot.a1, p: pc(tot.m1, tot.a1) }, theme: 'lf', train: ADV.lf.train, score: 60 });
  const q = quarters(st.ev);
  if (q && q.some((x) => x > 0)) { const i = q.indexOf(Math.max(...q)); out.push({ level: 'info', note: 'Meilleur quart-temps du match : le {q} ({n} pts).', v: { q: qLabel(i + 1), n: q[i] }, tv: ['q'], score: 30 }); }
  return sortI(out);
}

/** Thèmes travaillés par toute l'équipe (points à travailler des constats de l'équipe) */
export const teamThemes = (team: Insight[]) => new Set(team.filter((x) => x.level === 'attention' && x.theme).map((x) => x.theme!));

/** Plan du coach, simple : quelques conseils regroupés plutôt qu'un conseil par constat.
 *  - Équipe (shared absent) : entraînement collectif + consignes de match.
 *  - Joueur : un point propre au joueur → son Hoop Camp ; un point que toute l'équipe partage → l'entraînement collectif. */
export interface Advice { key: string; v?: Insight['v']; tv?: string[] }
export function coachPlan(items: Insight[], shared?: Set<string>): { train: Advice[]; camp: string[]; game: Advice[] } {
  const todo = items.filter((x) => x.level === 'attention');
  const solo = (x: Insight) => !!shared && !(x.theme && shared.has(x.theme));
  const uniq = (l: Advice[]) => l.filter((a, i) => l.findIndex((b) => b.key === a.key) === i).slice(0, 3);
  const adv = (x: Insight, k: 'train' | 'game'): Advice => ({ key: x[k]!, v: x.v, tv: x.tv });
  const train = uniq(todo.filter((x) => x.train && (!shared || !solo(x))).map((x) => adv(x, 'train')));
  const camp = shared ? [...new Set(todo.filter(solo).flatMap((x) => x.ex ?? []))].slice(0, 4) : [];
  const game = uniq([...todo, ...items.filter((x) => x.level !== 'attention')].filter((x) => x.game).map((x) => adv(x, 'game')));
  return { train, camp, game };
}

/** Hoop Camp sur mesure à partir des points à travailler : accents et exercices mis en avant (le coach relit avant d'envoyer).
 *  shared : thèmes de toute l'équipe (travaillés à l'entraînement collectif, pas dans le programme individuel) */
export function campPlan(items: Insight[], shared?: Set<string>): { goals: Goal[]; focus: string[] } {
  const all = items.filter((x) => x.level === 'attention'), own = all.filter((x) => !shared || !(x.theme && shared.has(x.theme)));
  const todo = own.length ? own : all;
  return { goals: [...new Set(todo.map((x) => x.goal).filter((g): g is Goal => !!g))], focus: [...new Set(todo.flatMap((x) => x.ex ?? []))].slice(0, 6) };
}

// Import de la feuille de match officielle (lue sur photo) : interprétation des colonnes, choix de l'équipe, fusion avec l'effectif.
// Fonctions pures (testées dans statsImport.test.ts) ; l'écran laisse toujours la personne vérifier et corriger avant d'enregistrer.

export interface RawPlayer { [k: string]: unknown }
export interface RawTeam { name?: unknown; score?: unknown; quarters?: unknown; players?: unknown }
/** Ligne à vérifier. Tirs : réussis (ft = lancers francs) et tentés (null = inconnu). Autres stats : 0 si absentes. */
export interface ImportRow {
  /** first : nom affiché — prénom, + début du nom seulement si deux joueurs ont le même prénom (« Hugo D. ») */
  n: string; first: string; starter: boolean; pts: number | null;
  ft: number; a1: number | null; m2: number; a2: number | null; m3: number; a3: number | null;
  ro: number; rd: number; r: number; pd: number; in: number; bp: number; ct: number; f: number; ok: boolean;
  /** Points du fichier ≠ paniers notés : calc = points des paniers notés ; k = ce qui a été ajusté (m2 : paniers à 2 pts, ft : lancers francs, none : rien, à corriger) */
  fix?: { calc: number; k: 'm2' | 'ft' | 'none'; was: number; now: number };
  /** minutes jouées (null : pas dans le fichier) ; observation du coach (import de saison, privée au coach) */
  min: number | null; obs: string;
}
/** Ce que le fichier contient (colonnes à montrer et à remplacer) */
export interface ImportHas { att: boolean; reb: boolean; pd: boolean; in: boolean; bp: boolean; ct: boolean; f: boolean }
export interface ImportTeam { name: string; score: number | null; quarters: number[]; rows: ImportRow[]; has: ImportHas }

import { sheetLabels } from './names';

const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
/** Prénom seulement : premier mot, initiale en majuscule (pas de nom de famille gardé) */
export const firstName = (v: unknown) => { const w = str(v, 40).split(/\s+/)[0] ?? ''; return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''; };

/** Colonnes +1 / +2 / +3 : nombres de paniers (feuille papier) ou points (feuille numérique AWBB : +2 = 4 → deux paniers).
 *  On garde l'interprétation qui retombe sur le total de points du joueur ; sinon la plus proche, signalée à vérifier. */
export function interpret(pts: number | null, c1: number, c2: number, c3: number) {
  const counts = { ft: c1, m2: c2, m3: c3 };
  const pointsOk = c2 % 2 === 0 && c3 % 3 === 0;
  const asPoints = pointsOk ? { ft: c1, m2: c2 / 2, m3: c3 / 3 } : null;
  const total = (x: { ft: number; m2: number; m3: number }) => x.ft + 2 * x.m2 + 3 * x.m3;
  if (pts === null) return { ...(asPoints && (c2 || c3) ? asPoints : counts), ok: false };
  if (asPoints && total(asPoints) === pts && (c2 || c3)) return { ...asPoints, ok: true };
  if (total(counts) === pts) return { ...counts, ok: true };
  if (asPoints && total(asPoints) === pts) return { ...asPoints, ok: true };
  const best = asPoints && Math.abs(total(asPoints) - pts) < Math.abs(total(counts) - pts) ? asPoints : counts;
  return { ...best, ok: false };
}

const cap = (v: number | null) => (v === null ? null : Math.min(v, 99));
/** Lignes cohérentes : tentés ≥ réussis ; total des tirs = points de la feuille quand on les a */
export const rowOk = (r: ImportRow) => (r.pts === null || rowPoints(r) === r.pts) && [[r.ft, r.a1], [r.m2, r.a2], [r.m3, r.a3]].every(([m, a]) => a === null || a >= (m ?? 0));

export function cleanTeams(raw: { teams?: unknown } | null): ImportTeam[] {
  const teams = Array.isArray(raw?.teams) ? (raw!.teams as RawTeam[]) : [];
  return teams.slice(0, 2).map((tm) => {
    const has: ImportHas = { att: false, reb: false, pd: false, in: false, bp: false, ct: false, f: false };
    const rows = (Array.isArray(tm?.players) ? (tm.players as RawPlayer[]) : []).slice(0, 30).map((p): ImportRow => {
      const g = (k: string) => cap(int(p?.[k]));
      const pts = g('pts');
      // Feuille complète (réussis / tentés) ou feuille officielle à colonnes +1 / +2 / +3
      const made = g('m1') !== null || g('m2') !== null || g('m3') !== null;
      const sh = made ? { ft: g('m1') ?? 0, m2: g('m2') ?? 0, m3: g('m3') ?? 0 } : interpret(pts, g('c1') ?? 0, g('c2') ?? 0, g('c3') ?? 0);
      const att = { a1: g('a1'), a2: g('a2'), a3: g('a3') };
      if (att.a1 !== null || att.a2 !== null || att.a3 !== null) has.att = true;
      const ro = g('ro'), rd = g('rd'), rb = g('reb');
      if (ro !== null || rd !== null || rb !== null) has.reb = true;
      const o = (k: 'pd' | 'in' | 'bp' | 'ct') => { const v = g(k); if (v !== null) has[k] = true; return v ?? 0; };
      const f = g('fouls'); if (f !== null) has.f = true;
      const row: ImportRow = { n: str(p?.n, 3), first: firstName(p?.first), starter: p?.starter === true, pts,
        ft: sh.ft, m2: sh.m2, m3: sh.m3, ...att, ro: ro ?? 0, rd: rd ?? 0, r: ro === null && rd === null ? rb ?? 0 : 0,
        pd: o('pd'), in: o('in'), bp: o('bp'), ct: o('ct'), f: Math.min(f ?? 0, 6), ok: true,
        min: (() => { const m = int(p?.min); return m === null ? null : Math.min(m, 60); })(), obs: str(p?.obs, 600) };
      // Sans total de points, seule une feuille complète (réussis donnés) est sûre ; colonnes +1/+2/+3 ambiguës → à vérifier
      row.ok = rowOk(row) && (pts !== null || made);
      return row;
    }).filter((r) => r.n || r.first);
    // Deux prénoms identiques : initiale du nom (ou lettres suivantes) — jamais plus que nécessaire
    const lis = (Array.isArray(tm?.players) ? (tm.players as RawPlayer[]) : []).slice(0, 30).filter((p) => str(p?.n, 3) || firstName(p?.first))
      .map((p) => str(p?.li, 3) || (str(p?.first, 60).split(/\s+/)[1] ?? '').slice(0, 3));
    sheetLabels(rows.map((r, i) => ({ first: r.first, last: lis[i] }))).forEach((l, i) => { rows[i].first = l.slice(0, 30); });
    if (rows.some((r) => r.f)) has.f = true;
    // Fichier avec les tentatives : une tentative absente vaut les réussis (aucun raté noté pour ce tir)
    if (has.att) for (const r of rows) { r.a1 ??= r.ft; r.a2 ??= r.m2; r.a3 ??= r.m3; r.ok = rowOk(r) && (r.pts !== null || r.ok); }
    return { name: str(tm?.name, 80), score: int(tm?.score), quarters: (Array.isArray(tm?.quarters) ? tm.quarters : []).map(int).filter((x): x is number => x !== null).slice(0, 8), rows, has };
  });
}

/** Actions de la feuille de stats pour une ligne importée (quart-temps inconnu : q = 0) */
export function rowEvents(r: ImportRow, p: string): { p: string; k: string }[] {
  const ev: { p: string; k: string }[] = [];
  const add = (k: string, n: number) => { for (let i = 0; i < Math.max(0, n); i++) ev.push({ p, k }); };
  add('2+', r.m2); add('3+', r.m3); add('1+', r.ft);
  if (r.a2 !== null) add('2-', r.a2 - r.m2);
  if (r.a3 !== null) add('3-', r.a3 - r.m3);
  if (r.a1 !== null) add('1-', r.a1 - r.ft);
  add('ro', r.ro); add('rd', r.rd); add('r', r.r); add('pd', r.pd); add('in', r.in); add('bp', r.bp); add('ct', r.ct); add('f', r.f);
  return ev;
}
/** Actions remplacées par l'import (celles que le fichier donne) ; les autres déjà notées sont gardées */
export function replacedKinds(h: ImportHas) {
  const k = ['1+', '2+', '3+'];
  if (h.att) k.push('1-', '2-', '3-');
  if (h.reb) k.push('ro', 'rd', 'r');
  for (const x of ['pd', 'in', 'bp', 'ct'] as const) if (h[x]) k.push(x);
  if (h.f) k.push('f');
  return k;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['bc', 'rbc', 'basket', 'basketball', 'royal', 'club', 'de', 'du', 'la', 'le', 'les', 'et', 'a', 'b', 'c', 'd']);
/** Ressemblance entre deux noms d'équipe (mots en commun, sans les mots trop courants) */
export function nameScore(a: string, b: string) {
  const wa = new Set(norm(a).split(' ').filter((w) => w.length > 1 && !STOP.has(w))), wb = norm(b).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
  return wb.filter((w) => wa.has(w)).length;
}
/** Index de notre équipe sur la feuille (nom le plus proche du nôtre, départagé par celui de l'adversaire) */
export function pickTeam(teams: ImportTeam[], us: string, them: string) {
  if (teams.length < 2) return 0;
  const sc = teams.map((tm) => nameScore(tm.name, us) - nameScore(tm.name, them));
  return sc[1] > sc[0] ? 1 : 0;
}

export const rowPoints = (r: Pick<ImportRow, 'ft' | 'm2' | 'm3'>) => r.ft + 2 * r.m2 + 3 * r.m3;

/** Effectif : joueurs existants retrouvés par numéro (puis prénom) — gardent leur clé, leurs comptes reliés et leur fiche club */
export function mergeRoster<P extends { k: string; n: string; name: string }>(roster: P[], rows: ImportRow[], newKey: (i: number) => string) {
  const out = [...roster], keys: string[] = [];
  rows.forEach((r, i) => {
    const hit = out.find((p) => r.n && p.n === r.n) ?? out.find((p) => r.first && !r.n && norm(p.name) === norm(r.first));
    if (hit) { if (!hit.name && r.first) Object.assign(hit, { name: r.first }); keys.push(hit.k); return; }
    const k = newKey(i); out.push({ k, n: r.n, name: r.first } as P); keys.push(k);
  });
  return { roster: out, keys };
}

/** Import de plusieurs matchs : effectif commun à toute la saison, retrouvé par le NOM d'abord (les numéros changent souvent chez
 *  les jeunes), par le numéro seulement si la ligne n'a pas de nom. Mêmes clés d'un match à l'autre → un joueur = une ligne de saison. */
export function mergeByName<P extends { k: string; n: string; name: string }>(roster: P[], rows: ImportRow[], newKey: (i: number) => string) {
  const out = [...roster], keys: string[] = [];
  rows.forEach((r, i) => {
    const hit = r.first ? out.find((p) => norm(p.name) === norm(r.first)) : out.find((p) => r.n && p.n === r.n);
    if (hit) { if (r.n && !hit.n) Object.assign(hit, { n: r.n }); keys.push(hit.k); return; }
    const k = newKey(i); out.push({ k, n: r.n, name: r.first } as P); keys.push(k);
  });
  return { roster: out, keys };
}

export interface SeasonGame { date: string; opp: string; home: boolean | null; us: number | null; them: number | null; team: ImportTeam; /** commentaire du coach sur le match */ note: string }
/** Réponse de la lecture « saison » → matchs propres (lignes vérifiées comme pour un match) */
/** Fichier de suivi : la colonne PTS fait foi. Si les tirs réussis ne retombent pas sur ce total (erreur de saisie dans le fichier),
 *  on ajuste les paniers à 2 points (puis les lancers francs) sans dépasser les tentatives notées ; sinon la ligne reste à vérifier. */
export function fitPoints(r: ImportRow) {
  if (r.pts === null || rowPoints(r) === r.pts) return;
  const calc = rowPoints(r), rest = r.pts - r.ft - 3 * r.m3;
  if (rest >= 0 && rest % 2 === 0 && (r.a2 === null || rest / 2 <= r.a2)) { r.fix = { calc, k: 'm2', was: r.m2, now: rest / 2 }; r.m2 = rest / 2; }
  else {
    const ft = r.pts - 2 * r.m2 - 3 * r.m3;
    if (ft >= 0 && (r.a1 === null || ft <= r.a1)) { r.fix = { calc, k: 'ft', was: r.ft, now: ft }; r.ft = ft; } else { r.fix = { calc, k: 'none', was: 0, now: 0 }; return; }
  }
  r.ok = rowOk(r);
}

export function cleanSeason(raw: { games?: unknown } | null): SeasonGame[] {
  const games = Array.isArray(raw?.games) ? (raw!.games as Record<string, unknown>[]) : [];
  return games.slice(0, 60).map((g) => {
    const date = typeof g?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.date) ? g.date : '';
    const [team] = cleanTeams({ teams: [{ name: '', score: g?.us, players: g?.players }] });
    team?.rows.forEach(fitPoints);
    return { date, opp: str(g?.opp, 80), home: typeof g?.home === 'boolean' ? g.home : null, us: int(g?.us), them: int(g?.them), team, note: str(g?.note, 3000) };
  }).filter((g) => g.team?.rows.length);
}

/** Match du calendrier officiel correspondant à un match du fichier : même date (adversaire pour départager), sinon ±3 jours avec le
 *  même adversaire, sinon même adversaire et même score. null : pas trouvé (match amical, autre compétition) → à choisir à la main. */
export function matchGame<G extends { id: number; d: string; opp: string; us: number | null; them: number | null }>(x: Pick<SeasonGame, 'date' | 'opp' | 'us' | 'them'>, games: G[]): G | null {
  const opp = (g: G) => (x.opp ? nameScore(g.opp, x.opp) : 0);
  const score = (g: G) => x.us !== null && x.them !== null && g.us === x.us && g.them === x.them;
  const best = (l: G[]) => [...l].sort((a, b) => opp(b) + (score(b) ? 2 : 0) - opp(a) - (score(a) ? 2 : 0))[0] ?? null;
  if (x.date) {
    const same = games.filter((g) => g.d === x.date);
    if (same.length === 1 || (same.length > 1 && best(same) && (opp(best(same)!) > 0 || score(best(same)!)))) return best(same);
    const days = (g: G) => Math.abs((Date.parse(g.d) - Date.parse(x.date)) / 864e5);
    const near = games.filter((g) => days(g) <= 3 && (opp(g) > 0 || score(g)));
    if (near.length) return best(near);
  }
  const byOppScore = games.filter((g) => opp(g) > 0 && score(g));
  if (byOppScore.length === 1) return byOppScore[0];
  // Adversaire seul : un seul match contre lui dans le calendrier, ou le plus proche de la date (7 jours max)
  const byOpp = games.filter((g) => opp(g) > 0);
  if (byOpp.length === 1) return byOpp[0];
  if (x.date && byOpp.length > 1) {
    const days = (g: G) => Math.abs((Date.parse(g.d) - Date.parse(x.date)) / 864e5);
    const near = byOpp.filter((g) => days(g) <= 7).sort((p, q) => days(p) - days(q));
    if (near.length && (near.length === 1 || days(near[0]) < days(near[1]))) return near[0];
  }
  return null;
}

// Feuille de stats (tablette) : un document par match et par équipe, lisible par le staff de l'équipe et la personne qui la tient.
// liveStats/{gameId}_{teamId} ; effectif réutilisé d'un match à l'autre : teamRosters/{teamId}.

/** Actions notées : tirs (réussi « + » / raté « - »), rebonds offensifs/défensifs (r : rebond non précisé, import d'une feuille
 *  qui ne donne que le total), passes décisives, interceptions, balles perdues, contres, fautes, fautes provoquées (fp) */
import type { QMark, Sub } from '../../../shared/minutes';
import type { OppEvent, Court } from '../../../shared/court';
export { courtStats, oppLine, oppReboundKind, type OppEvent, type OppKind, type Court } from '../../../shared/court';
import { catKey } from '../../../shared/rating';
import { rulesFor, type Fed } from '../../../shared/rules/belgium';
export { minutes, onCourt, running, efficiency, type QMark, type Sub } from '../../../shared/minutes';

export const KINDS = ['2+', '2-', '3+', '3-', '1+', '1-', 'ro', 'rd', 'r', 'pd', 'in', 'bp', 'ct', 'f', 'fp'] as const;
export type Kind = (typeof KINDS)[number];
export const POINTS: Partial<Record<Kind, number>> = { '2+': 2, '3+': 3, '1+': 1 };

/** uids : comptes du joueur ou de ses parents (voient ses lignes) ; pid : fiche joueur de l'Espace Club */
export interface RosterPlayer { k: string; n: string; name: string; uids?: string[]; pid?: string }
/** p : clé du joueur (k), '' = équipe ; q : quart-temps (5 et plus = prolongation ; 0 = inconnu, import de la feuille officielle) ; t : horodatage */
export interface StatEvent { p: string; k: Kind; q: number; t: number }
export interface LiveStats {
  gameId: number; teamId: number; roster: RosterPlayer[]; ev: StatEvent[]; q: number;
  keeper: string; keeperName: string; status: 'live' | 'final'; updatedAt?: unknown; date?: string; opp?: string; serie?: number;
  /** Pré-rempli depuis la feuille officielle (photo) : points et fautes ; scores par quart-temps relevés sur la feuille */
  imported?: boolean; quarters?: { us: number[]; them: number[] };
  /** Fichier importé avec les tirs tentés : les pourcentages sont fiables */
  shots?: boolean;
  /** Temps de jeu (shared/minutes.ts) : début / fin des quarts-temps, entrées / sorties, durée d'un QT ; minutes importées d'un fichier */
  qt?: QMark[]; sub?: Sub[]; qlen?: number; mins?: Record<string, number>;
  /** Match amical ou de tournoi (hors calendrier officiel) : compté à part du championnat */
  friendly?: boolean;
  /** Valeur des paniers selon le règlement de la catégorie (voir pointValues) ; absent : FIBA */
  pv?: PointValues;
  /** U9-U10 (4c4) : résultat par période (voir periodMode) ; oq : points de l'adversaire par période ; contest : concours AWBB (3 / 2 / 1) */
  pm?: PeriodMode; oq?: number[]; contest?: number;
  /** Import : lignes du fichier qui se contredisaient (points ≠ paniers notés), et ce qui a été ajusté (voir fitPoints) */
  checks?: ImportCheck[];
  /** Actions de l'adversaire (paniers, tirs ratés, rebonds, balles perdues) : +/-, rebonds disputés, stats défensives (shared/court.ts) */
  oev?: OppEvent[];
}
export interface ImportCheck { name: string; pts: number; calc: number; k: 'm2' | 'ft' | 'none'; was: number; now: number }
/** Résultat par période (3 pts victoire, 2 nul, 1 défaite) : AWBB 4c4 en 8 périodes (+ concours), Basketbal Vlaanderen U10 par quart-temps */
export interface PeriodMode { n: number; contest?: boolean }
/** ft : lancer franc réussi (2 en 4c4 AWBB) ; three : tir lointain (2 en minibasket Basketbal Vlaanderen, où tout panier vaut 2) */
export interface PointValues { ft?: number; three?: number }
/** Valeur des paniers d'une équipe : catégorie (« PU10 », « U12 Gemengd »…), fédération d'après l'identifiant officiel (AWBB < 1e10, VBL ensuite) */
export function pointValues(cat: string | null | undefined, teamId: number): PointValues | null {
  const k = cat ? catKey(cat) : null, age = !k ? null : k.startsWith('SEN') ? 99 : Number(k.slice(1, k.indexOf('-')));
  const fed: Fed | null = !teamId ? null : teamId < 1e10 ? 'AWBB' : teamId < 20e9 ? 'VBL' : null;
  const r = fed ? rulesFor(fed, age) : null, pv: PointValues = {};
  if (r?.ftPts === 2) pv.ft = 2;
  if (r?.threes === false) pv.three = 2;
  return pv.ft || pv.three ? pv : null;
}
/** Ligne d'un joueur pour un match, lisible par lui / ses parents : statLines/{match}_{équipe}_{clé} */
export interface StatLine { gameId: number; teamId: number; k: string; n: string; name: string; uids: string[]; line: Line; date: string; opp: string; pid?: string; serie?: number; /** minutes jouées (si suivies) */ min?: number; /** amical / tournoi */ friendly?: boolean; /** sur le terrain : +/-, rebonds disputés (si l'adversaire et les changements sont suivis) */ court?: Court }

export interface Line { pts: number; m2: number; a2: number; m3: number; a3: number; m1: number; a1: number; ro: number; rd: number; r: number; pd: number; in: number; bp: number; ct: number; f: number; /** fautes provoquées (absent sur les anciennes feuilles) */ fp?: number }
export const emptyLine = (): Line => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, m1: 0, a1: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, bp: 0, ct: 0, f: 0 });

export function addTo(l: Line, k: Kind, pv?: PointValues) {
  switch (k) {
    case '2+': l.m2++; l.a2++; l.pts += 2; break;
    case '2-': l.a2++; break;
    case '3+': l.m3++; l.a3++; l.pts += pv?.three ?? 3; break;
    case '3-': l.a3++; break;
    case '1+': l.m1++; l.a1++; l.pts += pv?.ft ?? 1; break;
    case '1-': l.a1++; break;
    default: l[k] = (l[k] ?? 0) + 1; // lignes publiées avant l'ajout de « r » : champ absent
  }
}

/** Fiche par joueur (clé '' = actions d'équipe) et total, éventuellement limitées à un quart-temps */
export function boxScore(ev: StatEvent[], q?: number, pv?: PointValues) {
  const by = new Map<string, Line>(), tot = emptyLine();
  for (const e of ev) {
    if (q && e.q !== q) continue;
    if (!by.has(e.p)) by.set(e.p, emptyLine());
    addTo(by.get(e.p)!, e.k, pv); addTo(tot, e.k, pv);
  }
  return { by, tot };
}

export const points = (ev: StatEvent[], pv?: PointValues) => ev.reduce((s, e) => s + (e.k === '3+' ? pv?.three ?? 3 : e.k === '1+' ? pv?.ft ?? 1 : POINTS[e.k] ?? 0), 0);
/** Mode « résultat par période » d'une équipe (4c4 : U9-U10) — AWBB : règlement mini-basket, feuille U10 (8 périodes, concours) ;
 *  Basketbal Vlaanderen : Spelregels U10 2026-2027 (points par quart-temps, score final non noté) */
export function periodMode(cat: string | null | undefined, teamId: number): PeriodMode | null {
  const k = cat ? catKey(cat) : null, age = !k ? null : k.startsWith('SEN') ? 99 : Number(k.slice(1, k.indexOf('-')));
  const fed: Fed | null = !teamId ? null : teamId < 1e10 ? 'AWBB' : teamId < 20e9 ? 'VBL' : null;
  if (!fed || rulesFor(fed, age)?.format !== '4c4') return null;
  return fed === 'AWBB' ? { n: 8, contest: true } : { n: 4 };
}
/** Points de période : pour chaque période jouée (1 à upto), 3 / 2 / 1 selon nos points et ceux de l'adversaire, plus le concours */
export function periodResult(st: Pick<LiveStats, 'ev' | 'pv' | 'oq' | 'contest'>, pm: PeriodMode, upto: number) {
  const rows: { q: number; us: number; them: number; pu: number; pt: number }[] = [];
  for (let q = 1; q <= Math.min(upto, pm.n); q++) {
    const us = points(st.ev.filter((e) => e.q === q), st.pv), them = st.oq?.[q - 1] ?? 0;
    const pu = us > them ? 3 : us === them ? 2 : 1;
    rows.push({ q, us, them, pu, pt: 4 - pu });
  }
  const c = pm.contest && st.contest ? st.contest : 0;
  return { rows, us: rows.reduce((a, r) => a + r.pu, 0) + c, them: rows.reduce((a, r) => a + r.pt, 0) + (c ? 4 - c : 0) };
}
/** Fiche d'une feuille avec la valeur des paniers de sa catégorie */
export const box = (st: Pick<LiveStats, 'ev' | 'pv'>, q?: number) => boxScore(st.ev, q, st.pv ?? undefined);
export const fouls = (ev: StatEvent[], p: string) => ev.filter((e) => e.p === p && e.k === 'f').length;
/** Fautes d'équipe du quart-temps en cours (pénalité à partir de la 5e) */
export const teamFouls = (ev: StatEvent[], q: number) => ev.filter((e) => e.k === 'f' && e.q === q).length;
export const pct = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)} %` : '–');

/** Les tirs ratés sont-ils notés ? Non pour une feuille seulement importée (la feuille officielle ne donne que les paniers réussis) */
export const shotsKnown = (st: Pick<LiveStats, 'imported' | 'ev' | 'shots'>) => !st.imported || !!st.shots || st.ev.some((e) => e.k === '2-' || e.k === '3-' || e.k === '1-');
/** Réussite réelle au tir (« true shooting », NBA / FIBA) : points ÷ (2 × (tirs tentés + 0,44 × lancers francs tentés)) ; null sans tir */
export const trueShooting = (pts: number, fga: number, fta: number) => (fga + fta > 0 ? pts / (2 * (fga + 0.44 * fta)) : null);
/** Total des rebonds (offensifs, défensifs, non précisés) */
export const reb = (l: Line) => l.ro + l.rd + (l.r ?? 0);
/** Ligne sans tentatives connues : paniers réussis gardés pour les points, mais rien pour les pourcentages */
export function noAttempts(l: Line): Line { return { ...l, a1: 0, a2: 0, a3: 0 }; }
/** Pour les pourcentages de la saison : une paire réussis / tentés incohérente (tentatives inconnues) ne compte pas */
export function forPct(l: Line): Line {
  const o = { ...l };
  if (o.a1 < o.m1) { o.m1 = 0; o.a1 = 0; }
  if (o.a2 < o.m2) { o.m2 = 0; o.a2 = 0; }
  if (o.a3 < o.m3) { o.m3 = 0; o.a3 = 0; }
  return o;
}

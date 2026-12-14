// Stats d'une équipe vues de l'Espace Club : feuilles de stats (liveStats) reliées aux fiches joueurs du club (players).
// Le lien nom de la feuille → fiche joueur est gardé dans teamRosters/{équipe}.links ({ clé du joueur sur la feuille : id de fiche }) :
// les clés restent les mêmes d'un match à l'autre (effectif réutilisé), donc un lien compte aussi pour les feuilles déjà faites.
import * as D from '../lib/db';
import { previewOn, blocked } from '../lib/preview';
import { type LiveStats, type Line, type RosterPlayer, type StatLine, box, emptyLine, forPct, noAttempts, shotsKnown, minutes, efficiency, courtStats, type Court } from '../lib/stats';
import type { Player } from './api';
import { api } from '../lib/api';
import { USE_EMULATOR } from '../lib/config';
import { matchPerson } from '../../../shared/names';
import { TH0, thOf, type Th } from './thresholds';
import { thDefault } from './catProfile';
import { teamIndex } from '../lib/data';

/** guests : fiches d'autres équipes du club reliées ici (joueur surclassé) → équipe principale de la fiche */
export interface TeamRosterDoc { roster: RosterPlayer[]; links: Record<string, string>; guests?: Record<string, string> }
export interface GameLine { gameId: number; date?: string; opp?: string; serie?: number; line: Line; final: boolean; /** match amical / de tournoi */ friendly?: boolean; /** minutes (si suivies) */ min?: number; /** efficacité (si les tirs ratés sont notés) */ eff?: number; /** sur le terrain : +/-, rebonds disputés */ court?: Court }
export interface PlayerSeason { pid: string; gp: number; tot: Line; sh: Line; games: GameLine[]; /** minutes sur minGp matchs suivis ; efficacité sur effGp matchs */ min: number; minGp: number; eff: number; effGp: number }
/** Nom vu sur les feuilles (une entrée par clé), avec la fiche reliée ou proposée */
export interface SheetName { k: string; n: string; name: string; games: number; pid?: string }

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().replace(/\s+/g, ' ');

export async function teamSheets(teamId: string): Promise<LiveStats[]> {
  const q = await D.getDocs(D.query(D.collection(D.db, 'liveStats'), D.where('teamId', '==', Number(teamId))));
  return q.docs.map((x) => x.data() as LiveStats).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}
export async function teamRosterDoc(teamId: string): Promise<TeamRosterDoc> {
  const s = await D.getDoc(D.doc(D.db, 'teamRosters', teamId)).catch(() => null);
  const d = s?.exists() ? s.data() : null;
  return { roster: (d?.roster ?? []) as RosterPlayer[], links: (d?.links ?? {}) as Record<string, string>, guests: (d?.guests ?? {}) as Record<string, string> };
}

/** Fiche reliée à un joueur d'une feuille : lien confirmé par le coach, sinon fiche créée depuis la feuille (pid), sinon même nom déjà relié */
export function pidOf(p: RosterPlayer, r: TeamRosterDoc): string | undefined {
  if (p.k in r.links) return r.links[p.k] || undefined; // '' = « pas de fiche » confirmé
  if (p.pid) return p.pid;
  const same = r.roster.find((x) => x.k === p.k)?.pid;
  if (same) return same;
  const nm = norm(p.name);
  if (!nm) return undefined;
  for (const [k, pid] of Object.entries(r.links)) if (pid && r.roster.some((x) => x.k === k && norm(x.name) === nm)) return pid;
  return undefined;
}

/** Stats comptées : championnat (par défaut), matchs amicaux / tournois, ou tout. Les amicaux ne se mélangent pas au championnat. */
export type Scope = 'champ' | 'amical' | 'all';
export const inScope = (sh: { friendly?: boolean }, s: Scope) => s === 'all' || (s === 'amical') === !!sh.friendly;

/** Saison de chaque fiche joueur : cumul des feuilles de l'équipe */
/** Cumul de la saison par fiche joueur (keyOf : clé de regroupement, la fiche reliée par défaut ; ou le nom sur la feuille) */
export function seasonByPlayer(sheets: LiveStats[], r: TeamRosterDoc, keyOf: (p: RosterPlayer) => string | undefined = (p) => pidOf(p, r)): Map<string, PlayerSeason> {
  const out = new Map<string, PlayerSeason>();
  for (const sh of sheets) {
    const { by } = box(sh), known = shotsKnown(sh), mins = minutes(sh), court = courtStats(sh);
    for (const p of sh.roster) {
      // Match joué : au moins une action notée, ou du temps de jeu (feuille avec les changements)
      const raw = by.get(p.k) ?? (mins?.get(p.k) ? emptyLine() : undefined), pid = keyOf(p);
      if (!raw || !pid) continue;
      const line = known ? raw : noAttempts(raw);
      const cur = out.get(pid) ?? { pid, gp: 0, tot: emptyLine(), sh: emptyLine(), games: [], min: 0, minGp: 0, eff: 0, effGp: 0 };
      cur.gp++; add(cur.tot, line); add(cur.sh, forPct(line));
      const min = mins?.get(p.k), eff = known ? efficiency(line) : undefined;
      if (min !== undefined) { cur.min += min; cur.minGp++; }
      if (eff !== undefined) { cur.eff += eff; cur.effGp++; }
      cur.games.push({ gameId: sh.gameId, date: sh.date, opp: sh.opp, serie: sh.serie, line, final: sh.status === 'final', ...(sh.friendly ? { friendly: true } : {}), ...(min !== undefined ? { min } : {}), ...(eff !== undefined ? { eff } : {}), ...(court ? { court: court.get(p.k) ?? { pm: 0, pts: 0, opts: 0, ro: 0, rd: 0, oro: 0, ord: 0 } } : {}) });
      out.set(pid, cur);
    }
  }
  return out;
}
/** Cumul de la saison à partir des lignes d'un joueur (ce que voient le joueur et ses parents), par nom sur la feuille */
export function seasonFromLines(lines: StatLine[]): Map<string, PlayerSeason & { name: string; n: string }> {
  const out = new Map<string, PlayerSeason & { name: string; n: string }>();
  for (const l of [...lines].sort((a, b) => a.date.localeCompare(b.date))) {
    const cur = out.get(l.k) ?? { pid: l.k, name: l.name, n: l.n, gp: 0, tot: emptyLine(), sh: emptyLine(), games: [], min: 0, minGp: 0, eff: 0, effGp: 0 };
    cur.name = l.name || cur.name; cur.n = l.n || cur.n;
    // Tirs ratés notés (réussis ≤ tentés) : sinon pas de pourcentage ni d'efficacité
    const known = l.line.a2 >= l.line.m2 && l.line.a3 >= l.line.m3 && l.line.a1 >= l.line.m1;
    const line = l.line, eff = known ? efficiency(l.line) : undefined;
    cur.gp++; add(cur.tot, line); add(cur.sh, forPct(line));
    if (l.min !== undefined) { cur.min += l.min; cur.minGp++; }
    if (eff !== undefined) { cur.eff += eff; cur.effGp++; }
    cur.games.push({ gameId: l.gameId, date: l.date, opp: l.opp, serie: l.serie, line, final: true, ...(l.friendly ? { friendly: true } : {}), ...(l.min !== undefined ? { min: l.min } : {}), ...(eff !== undefined ? { eff } : {}), ...(l.court ? { court: l.court } : {}) });
    out.set(l.k, cur);
  }
  return out;
}
const add = (a: Line, b: Line) => { for (const k of Object.keys(a) as (keyof Line)[]) a[k] += b[k] ?? 0; return a; };

/** Tous les noms vus sur les feuilles (et dans l'effectif gardé), avec leur fiche */
export function sheetNames(sheets: LiveStats[], r: TeamRosterDoc): SheetName[] {
  const m = new Map<string, SheetName>();
  const put = (p: RosterPlayer, played: boolean) => {
    const cur = m.get(p.k) ?? { k: p.k, n: p.n, name: p.name, games: 0, pid: pidOf(p, r) };
    if (played) cur.games++;
    if (!cur.name && p.name) cur.name = p.name;
    m.set(p.k, cur);
  };
  for (const sh of sheets) for (const p of sh.roster) put(p, sh.ev.some((e) => e.p === p.k));
  for (const p of r.roster) put(p, false);
  return [...m.values()].filter((x) => x.name || x.n).sort((a, b) => (+a.n || 999) - (+b.n || 999) || a.name.localeCompare(b.name));
}

/** Fiche proposée pour un nom de feuille : même prénom (+ début du nom si homonymes), une seule fiche possible */
export function suggest(name: string, players: Player[]): Player | undefined {
  const m = matchPerson(name, players);
  return m && m !== 'ambiguous' ? m : undefined;
}

/** Liaison automatique feuilles → fiches, faite par le serveur (fiches manquantes créées, homonymes laissés au coach).
 *  Rien en aperçu « Voir comme » ni en local (émulateurs sans serveur). Résultat null si indisponible. */
export async function autoLink(teamId: string | number): Promise<{ linked: number; created: number; ambiguous: string[]; writes: number } | null> {
  if (previewOn() || USE_EMULATOR) return null;
  return api<{ linked: number; created: number; ambiguous: string[]; writes: number }>('/club/link-stats', { teamId: Number(teamId) }).catch(() => null);
}

/** Comptes qui voient les lignes d'un joueur : son compte et ceux de ses parents (au plus 6, comme la règle statLines) */
export const uidsOf = (p?: Player) => (p ? [...new Set([p.account_uid, ...p.parent_uids].filter(Boolean))].slice(0, 6) : []);

/** Enregistre les liens confirmés par le coach : effectif gardé (pid et comptes pour les prochaines feuilles), et lignes déjà publiées
 *  des feuilles qu'il a tenues (le joueur et ses parents voient alors aussi ces matchs). */
export async function saveLinks(teamId: string, links: Record<string, string>, players: Player[], sheets: LiveStats[], myUid: string) {
  if (previewOn()) return blocked();
  const r = await teamRosterDoc(teamId);
  const all = { ...r.links, ...links };
  const card = (k: string) => players.find((p) => p.id === all[k]);
  const roster = r.roster.map((p) => (p.k in links ? { ...p, ...(all[p.k] ? { pid: all[p.k], uids: [...new Set([...(p.uids ?? []), ...uidsOf(card(p.k))])].slice(0, 6) } : { pid: undefined }) } : p))
    .map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as RosterPlayer);
  await D.setDoc(D.doc(D.db, 'teamRosters', teamId), { teamId: Number(teamId), roster, links: all, updatedAt: D.serverTimestamp() }, { merge: true });
  let lines = 0;
  for (const sh of sheets) {
    if (sh.keeper !== myUid || sh.status !== 'final') continue;
    for (const p of sh.roster) {
      const pid = all[p.k]; if (!(p.k in links) || !pid) continue;
      const uids = [...new Set([...(p.uids ?? []), ...uidsOf(card(p.k))])].slice(0, 6);
      await D.updateDoc(D.doc(D.db, 'statLines', `${sh.gameId}_${teamId}_${p.k}`), { uids, pid }).then(() => lines++).catch(() => {});
    }
  }
  return lines;
}

/** Tableau de bord de l'équipe : cumul des feuilles (actions de l'équipe comprises) */
export interface TeamTotals { games: number; tot: Line; sh: Line; known: number }
export function teamTotals(sheets: LiveStats[]): TeamTotals {
  const tot = emptyLine(), sh = emptyLine();
  let known = 0;
  for (const x of sheets) {
    const { tot: t } = box(x), k = shotsKnown(x);
    add(tot, k ? t : noAttempts(t));
    if (k) { add(sh, forPct(t)); known++; }
  }
  return { games: sheets.length, tot, sh, known };
}

/** Observations du coach sur un match : coachNotes/{match}_{équipe}. Privées : coachs de l'équipe seulement.
 *  note : sur le match ; players : par fiche joueur ; keys : par nom de feuille (import), reliées aux fiches par le serveur. */
export interface CoachNotes { id: string; teamId: number; gameId: number; note?: string; players?: Record<string, string>; keys?: Record<string, string>; date?: string; opp?: string }
export async function notesOf(teamId: string): Promise<CoachNotes[]> {
  const q = await D.getDocs(D.query(D.collection(D.db, 'coachNotes'), D.where('teamId', '==', Number(teamId))));
  return q.docs.map((x) => ({ id: x.id, ...(x.data() as Omit<CoachNotes, 'id'>) }));
}
export async function saveNotes(teamId: string, gameId: number, patch: { note?: string; players?: Record<string, string>; keys?: Record<string, string>; date?: string; opp?: string }, by: string) {
  if (previewOn()) return blocked();
  await D.setDoc(D.doc(D.db, 'coachNotes', `${gameId}_${teamId}`), { teamId: Number(teamId), gameId, ...patch, updated: D.serverTimestamp(), by }, { merge: true });
}

/** Visibilité des stats dans BeHoop, réglée par le coach : players = chacun voit ses stats (oui par défaut) ;
 *  team = les membres voient le bilan de l'équipe, sans noms (non par défaut). */
export interface TeamSettings { team: boolean; players: boolean; /** seuils des couleurs des jauges et anneaux */ th: Th }
/** Seuils : ceux du coach, sinon ceux de la catégorie de l'équipe (des seuils enregistrés identiques aux anciens par défaut
 *  n'ont pas été choisis par le coach : ils suivent aussi la catégorie) */
export async function teamSettingsOf(teamId: string | number, /** nom de la série de championnat (niveau) */ serie?: string): Promise<TeamSettings> {
  const [s, idx] = await Promise.all([D.getDoc(D.doc(D.db, 'teamSettings', String(teamId))).catch(() => null), teamIndex().catch(() => null)]);
  const d = s?.exists() ? s.data() : {};
  const def = thDefault(idx?.get(Number(teamId))?.team.cat, serie), th = thOf(d.th, def);
  return { team: d.team === true, players: d.players !== false, th: JSON.stringify(th) === JSON.stringify(TH0) ? def : th };
}
export async function saveTeamSettings(teamId: string | number, v: TeamSettings, by: string) {
  if (previewOn()) return blocked();
  await D.setDoc(D.doc(D.db, 'teamSettings', String(teamId)), { teamId: Number(teamId), team: v.team, players: v.players, th: v.th, by, updatedAt: D.serverTimestamp() });
}

/** Surclassement : joueurs d'autres équipes du club (prénom + initiale, équipe principale), cherchés par le serveur */
export interface GuestCard { pid: string; name: string; team_id: string }
export async function guestSearch(teamId: string, q: string): Promise<GuestCard[]> {
  if (USE_EMULATOR) return [];
  const r = await api<{ players: GuestCard[] }>('/club/guest-search', { teamId: Number(teamId), q }).catch(() => null);
  return r?.players ?? [];
}
/** Lignes d'un joueur dans toutes les équipes (coach de son équipe principale) : pour séparer ses stats par catégorie */
export async function linesOfPlayer(pid: string): Promise<StatLine[]> {
  const q = await D.getDocs(D.query(D.collection(D.db, 'statLines'), D.where('pid', '==', pid)));
  return q.docs.map((x) => x.data() as StatLine);
}

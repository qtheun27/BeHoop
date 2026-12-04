// Stats d'une équipe vues de l'Espace Club : feuilles de stats (liveStats) reliées aux fiches joueurs du club (players).
// Le lien nom de la feuille → fiche joueur est gardé dans teamRosters/{équipe}.links ({ clé du joueur sur la feuille : id de fiche }) :
// les clés restent les mêmes d'un match à l'autre (effectif réutilisé), donc un lien compte aussi pour les feuilles déjà faites.
import * as D from '../lib/db';
import { previewOn, blocked } from '../lib/preview';
import { type LiveStats, type Line, type RosterPlayer, boxScore, emptyLine, forPct, noAttempts, shotsKnown } from '../lib/stats';
import type { Player } from './api';
import { api } from '../lib/api';
import { USE_EMULATOR } from '../lib/config';
import { matchPerson } from '../../../shared/names';

export interface TeamRosterDoc { roster: RosterPlayer[]; links: Record<string, string> }
export interface GameLine { gameId: number; date?: string; opp?: string; serie?: number; line: Line; final: boolean }
export interface PlayerSeason { pid: string; gp: number; tot: Line; sh: Line; games: GameLine[] }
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
  return { roster: (d?.roster ?? []) as RosterPlayer[], links: (d?.links ?? {}) as Record<string, string> };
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

/** Saison de chaque fiche joueur : cumul des feuilles de l'équipe */
export function seasonByPlayer(sheets: LiveStats[], r: TeamRosterDoc): Map<string, PlayerSeason> {
  const out = new Map<string, PlayerSeason>();
  for (const sh of sheets) {
    const { by } = boxScore(sh.ev), known = shotsKnown(sh);
    for (const p of sh.roster) {
      const raw = by.get(p.k), pid = pidOf(p, r);
      if (!raw || !pid) continue;
      const line = known ? raw : noAttempts(raw);
      const cur = out.get(pid) ?? { pid, gp: 0, tot: emptyLine(), sh: emptyLine(), games: [] };
      cur.gp++; add(cur.tot, line); add(cur.sh, forPct(line));
      cur.games.push({ gameId: sh.gameId, date: sh.date, opp: sh.opp, serie: sh.serie, line, final: sh.status === 'final' });
      out.set(pid, cur);
    }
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

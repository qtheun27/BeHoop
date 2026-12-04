// Notes sur 100 dans l'Espace Club (coachs, admins, super admin) : voir shared/rating.ts.
// Joueur : comparé aux joueurs de sa catégorie (tous clubs, anonyme, ratingRefs) ; si trop peu de joueurs notés dans la
// catégorie, comparé aux joueurs de son équipe (mention affichée). Équipe : app-data/ratings.json (résultats officiels).
import * as D from '../lib/db';
import { loadRatings, type TeamRating } from '../lib/data';
import type { LiveStats } from '../lib/stats';
import { buildRefs, catKey, metricsOf, rate, REF_MIN, TEAM_MIN, type Metric, type Metrics, type Refs } from '../../../shared/rating';
import { seasonByPlayer, type TeamRosterDoc } from './teamStats';

export { WEIGHTS, METRICS, RATING_MIN_GP, type Metric } from '../../../shared/rating';
export interface PlayerRating { ovr: number; attrs: Partial<Record<Metric, number>>; /** comparé à : la catégorie (tous clubs) ou l'équipe */ ref: 'cat' | 'team'; n: number }

const refsCache = new Map<string, Promise<Refs | null>>();
function refsOf(key: string): Promise<Refs | null> {
  if (!refsCache.has(key)) refsCache.set(key, D.getDoc(D.doc(D.db, 'ratingRefs', key)).then((s) => (s.exists() ? (s.data() as Refs) : null)).catch(() => null));
  return refsCache.get(key)!;
}

/** Notes des joueurs d'une équipe, à partir de toutes ses feuilles de stats (amicaux compris ; les mêmes matchs que les cartes
 * « MJ » de l'Espace Club). Les références de la catégorie, elles, ne prennent que les feuilles terminées. */
export async function playerRatings(sheets: LiveStats[], roster: TeamRosterDoc, cat: string | undefined): Promise<Map<string, PlayerRating>> {
  const season = seasonByPlayer(sheets, roster);
  const mine = new Map<string, Metrics>();
  for (const [pid, s] of season) { const m = metricsOf(s.gp, s.tot, s.sh); if (m) mine.set(pid, m); }
  const out = new Map<string, PlayerRating>();
  if (!mine.size) return out;
  const key = cat ? catKey(cat) : null, refs = key ? await refsOf(key) : null;
  let use: Refs | null = null, ref: 'cat' | 'team' = 'cat';
  if (refs && refs.n >= REF_MIN) use = refs;
  else if (mine.size >= TEAM_MIN) { use = buildRefs([...mine.values()]); ref = 'team'; }
  if (!use) return out;
  for (const [pid, m] of mine) out.set(pid, { ...rate(m, use), ref, n: use.n });
  return out;
}

export async function teamRating(teamId: string | number): Promise<TeamRating | null> {
  const r = await loadRatings().catch(() => null);
  return r?.teams[String(teamId)] ?? null;
}
/** Note du club : moyenne des notes de ses équipes notées */
export async function clubRating(teamIds: (string | number)[]): Promise<{ r: number; teams: number; of: number } | null> {
  const r = await loadRatings().catch(() => null);
  if (!r) return null;
  const v = teamIds.map((id) => r.teams[String(id)]?.r).filter((x): x is number => x !== undefined);
  return v.length ? { r: Math.round(v.reduce((a, b) => a + b, 0) / v.length), teams: v.length, of: teamIds.length } : null;
}
/** Niveau de couleur d'une note (comme les cartes de jeux de basket) */
export const tier = (r: number) => (r >= 85 ? 'elite' : r >= 70 ? 'gold' : r >= 50 ? 'silver' : 'bronze');

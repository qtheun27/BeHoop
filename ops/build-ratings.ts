// Notes des équipes (app-data/ratings.json), à partir des classements officiels déjà publiés dans app-data/series/.
// Une équipe est comparée aux équipes de la même catégorie (même intitulé, ex. « PU14H A ») : victoires et écart de points
// par match, en championnat seulement (pas les coupes). Mini-basket : classement interne calculé à partir des scores. Note = rang réel (0–100) : 78 = mieux que 78 % des équipes.
// Lancé après ops/build-app-data.ts (update.yml). Uniquement des résultats publics : aucune donnée personnelle.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rank } from '../shared/rating';
import { isMini } from '../shared/mini';
import { unofficial } from '../web/src/lib/standings';
import type { Game } from '../web/src/lib/data';

/** Matchs joués avant d'avoir une note ; équipes notées dans la catégorie pour comparer */
const MIN_GP = 3, MIN_TEAMS = 5;
const out = 'app-data';
const idx = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')) as { clubs: { id: number; teams: { id: number; cat: string }[] }[] };
const catOf = new Map<number, string>();
for (const c of idx.clubs) for (const t of c.teams) catOf.set(t.id, t.cat);

type Row = { team: number; played: number; wins: number; losses: number; pf: number; pa: number };
const sum = new Map<number, { gp: number; w: number; pf: number; pa: number; u?: boolean }>();
for (const f of readdirSync(join(out, 'series'))) {
  const s = JSON.parse(readFileSync(join(out, 'series', f), 'utf8')) as { serie: { name?: string; unofficial?: string }; standings: Row[]; games: (Game & { ty?: string })[] };
  if (!s.games.some((g) => g.ty === 'championnat') || s.games.some((g) => g.ty === 'coupe')) continue;
  // Mini-basket : pas de classement officiel publié ; classement interne BeHoop calculé à partir des scores des matchs
  // (le même que celui affiché aux membres connectés, web/src/lib/standings.ts)
  const u = !s.standings?.length && !!s.serie?.unofficial;
  const rows: Row[] | null = u ? unofficial(s.games, s.serie.unofficial!) : isMini(s.serie?.name) ? null : s.standings;
  if (!rows?.length) continue;
  for (const r of rows) {
    if (!catOf.has(r.team) || !r.played) continue;
    const x = sum.get(r.team) ?? { gp: 0, w: 0, pf: 0, pa: 0 };
    x.gp += r.played; x.w += r.wins; x.pf += r.pf; x.pa += r.pa; if (u) x.u = true;
    sum.set(r.team, x);
  }
}
const byCat = new Map<string, { id: number; wp: number; diff: number; gp: number; w: number; u?: boolean }[]>();
for (const [id, x] of sum) {
  if (x.gp < MIN_GP) continue;
  const cat = catOf.get(id)!, l = byCat.get(cat) ?? [];
  l.push({ id, wp: x.w / x.gp, diff: (x.pf - x.pa) / x.gp, gp: x.gp, w: x.w, ...(x.u ? { u: true } : {}) });
  byCat.set(cat, l);
}
const teams: Record<string, { r: number; n: number; gp: number; w: number; d: number; v: number; e: number; u?: 1 }> = {};
for (const l of byCat.values()) {
  if (l.length < MIN_TEAMS) continue;
  const wps = l.map((x) => x.wp).sort((a, b) => a - b), diffs = l.map((x) => x.diff).sort((a, b) => a - b);
  const sc = l.map((x) => ({ x, s: (rank(x.wp, wps) + rank(x.diff, diffs)) / 2 }));
  const all = sc.map((y) => y.s).sort((a, b) => a - b);
  // u : mini-basket (classement interne) ; r : note ; n : équipes comparées ; v : rang des victoires ; e : rang de l'écart de points ; d : écart moyen par match
  for (const { x, s } of sc) teams[x.id] = { r: Math.round(rank(s, all)), n: l.length, gp: x.gp, w: x.w, d: Math.round(x.diff * 10) / 10, v: Math.round(rank(x.wp, wps)), e: Math.round(rank(x.diff, diffs)), ...(x.u ? { u: 1 as const } : {}) };
}
writeFileSync(join(out, 'ratings.json'), JSON.stringify({ generated_at: new Date().toISOString(), teams }));
console.log(`Notes d'équipes : ${Object.keys(teams).length} équipes notées`);

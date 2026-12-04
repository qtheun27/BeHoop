// Références anonymes pour les notes des joueurs (Espace Club, coachs et admins) : ratingRefs/{catégorie}.
// Toutes les feuilles de stats terminées (liveStats, status « final ») de tous les clubs BeHoop → moyennes par match de chaque
// joueur ayant au moins 3 matchs avec feuille → par catégorie (âge + filles / garçons, shared/rating.ts), une liste TRIÉE À PART
// pour chaque critère (points, rebonds, passes, interceptions, contres, balles perdues, adresse) et pour le score pondéré.
// Aucun nom, aucun identifiant, et les listes ne sont pas reliées entre elles : impossible de retrouver le profil d'un joueur.
// Lancé deux fois par jour (update.yml).
import { readFileSync } from 'node:fs';
import { admin, hasFirebase } from './lib/admin';
import { boxScore, emptyLine, forPct, noAttempts, shotsKnown, minutes, type LiveStats, type Line } from '../web/src/lib/stats';
import { buildRefs, catKey, metricsOf, type Metrics } from '../shared/rating';

if (!hasFirebase()) { console.log('Pas d’accès Firestore : références des notes non calculées'); process.exit(0); }
const { db } = admin();
const idx = JSON.parse(readFileSync('app-data/index.json', 'utf8')) as { clubs: { teams: { id: number; cat: string }[] }[] };
const catOf = new Map<number, string>();
for (const c of idx.clubs) for (const t of c.teams) catOf.set(t.id, t.cat);

const add = (a: Line, b: Line) => { for (const k of Object.keys(a) as (keyof Line)[]) a[k] += b[k] ?? 0; };
const snap = await db.collection('liveStats').where('status', '==', 'final').get();
const links = new Map<number, Record<string, string>>();
const acc = new Map<string, { cat: string; gp: number; tot: Line; sh: Line }>();
for (const d of snap.docs) {
  const sh = d.data() as LiveStats;
  const cat = catKey(catOf.get(sh.teamId) ?? '');
  if (!cat || !Array.isArray(sh.roster) || !Array.isArray(sh.ev)) continue;
  if (!links.has(sh.teamId)) links.set(sh.teamId, ((await db.doc(`teamRosters/${sh.teamId}`).get()).data()?.links ?? {}) as Record<string, string>);
  const lk = links.get(sh.teamId)!, { by } = boxScore(sh.ev), known = shotsKnown(sh), mins = minutes(sh);
  for (const p of sh.roster) {
    // Match joué : une action notée ou du temps de jeu (comme dans l'Espace Club)
    const raw = by.get(p.k) ?? (mins?.get(p.k) ? emptyLine() : undefined);
    if (!raw) continue;
    const line = known ? raw : noAttempts(raw), key = `${sh.teamId}|${lk[p.k] || p.pid || p.k}`;
    const x = acc.get(key) ?? { cat, gp: 0, tot: emptyLine(), sh: emptyLine() };
    x.gp++; add(x.tot, line); add(x.sh, forPct(line));
    acc.set(key, x);
  }
}
const byCat = new Map<string, Metrics[]>();
for (const x of acc.values()) { const m = metricsOf(x.gp, x.tot, x.sh); if (m) byCat.set(x.cat, [...(byCat.get(x.cat) ?? []), m]); }

const at = Date.now(), keep = new Set<string>();
for (const [cat, list] of byCat) { keep.add(cat); await db.doc(`ratingRefs/${cat}`).set({ ...buildRefs(list), at }); }
for (const d of (await db.collection('ratingRefs').get()).docs) if (!keep.has(d.id)) await d.ref.delete();
console.log(`Notes des joueurs : ${snap.size} feuilles, ${[...byCat].map(([c, l]) => `${c} ${l.length}`).join(', ') || 'aucune catégorie'}`);

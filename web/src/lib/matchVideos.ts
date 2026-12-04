// Vidéos de match prêtes, par match AWBB, en ne demandant que ce que la personne a le droit de lire
// (règle matchVideos : publique, réservée à une équipe dont elle est membre, ou la sienne).
// Une requête sans ces filtres est refusée en bloc par Firestore pour un compte non admin.
import { useEffect, useState } from 'react';
import * as D from './db';
import type { Query, QueryDocumentSnapshot } from 'firebase/firestore';

export interface GameVideo { id: string; gameId: number; title: string; posterKey?: string; duration?: number; team: boolean }

const cache = new Map<string, Promise<Map<number, GameVideo>>>();

async function run(q: Query): Promise<QueryDocumentSnapshot[]> {
  try { return (await D.getDocs(q)).docs; } catch { return []; }
}

export function loadGameVideos(gameIds: number[], who: { uid?: string; isAdmin: boolean; teams: number[] }): Promise<Map<number, GameVideo>> {
  const ids = [...new Set(gameIds)].sort((a, b) => a - b);
  const key = `${who.uid ?? ''}|${who.isAdmin}|${who.teams.join()}|${ids.join()}`;
  if (!ids.length || !who.uid) return Promise.resolve(new Map());
  if (!cache.has(key)) cache.set(key, (async () => {
    const col = D.collection(D.db, 'matchVideos');
    const qs: Query[] = [];
    for (let i = 0; i < ids.length; i += 10) {
      const chunk = ids.slice(i, i + 10), base = [D.where('matchAwbbId', 'in', chunk), D.where('status', '==', 'ready')];
      if (who.isAdmin) { qs.push(D.query(col, ...base)); continue; }
      qs.push(D.query(col, ...base, D.where('visibility', '==', 'public')));
      qs.push(D.query(col, ...base, D.where('authorUid', '==', who.uid)));
      for (const tm of who.teams) qs.push(D.query(col, ...base, D.where('teamIdPrivate', '==', tm)));
    }
    const seen = new Set<string>(), cands: GameVideo[] = [];
    for (const d of (await Promise.all(qs.map(run))).flat()) {
      const v = d.data() as { matchAwbbId: number; title?: string; inFeed?: boolean; visibility?: string; hls?: { posterKey?: string; duration?: number } };
      if (v.inFeed === false || seen.has(d.id)) continue; // l'auteur l'a retirée du fil : on ne la remet pas sur la carte
      seen.add(d.id);
      cands.push({ id: d.id, gameId: v.matchAwbbId, title: v.title ?? '', posterKey: v.hls?.posterKey, duration: v.hls?.duration, team: v.visibility === 'team' });
    }
    // Publication de la vidéo masquée (modération, signalement, retrait par un parent, auteur) : jamais dans la carte de résultat.
    // Publication illisible : on ne montre pas non plus (prudence).
    const ok = await Promise.all(cands.map(async (c) => {
      try { const p = await D.getDoc(D.doc(D.db, 'posts', `video-${c.id}`)); return !p.exists() || p.data().hidden !== true; } catch { return false; }
    }));
    const out = new Map<number, GameVideo>();
    cands.forEach((c, i) => { if (ok[i] && !out.has(c.gameId)) out.set(c.gameId, c); });
    return out;
  })());
  return cache.get(key)!;
}

/** Vidéos des matchs donnés (Map vide tant que ce n'est pas chargé) */
export function useGameVideos(gameIds: number[], who: { uid?: string; isAdmin: boolean; teams: number[] }) {
  const [m, setM] = useState<Map<number, GameVideo>>(new Map());
  const key = `${who.uid}|${who.isAdmin}|${who.teams.join()}|${[...new Set(gameIds)].sort((a, b) => a - b).join()}`;
  useEffect(() => { let on = true; loadGameVideos(gameIds, who).then((x) => on && setM(x)); return () => { on = false; }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return m;
}

// Une carte = un match : les demandes faites pendant le même rendu sont regroupées en une seule recherche
type Who = { uid?: string; isAdmin: boolean; teams: number[] };
const pending = new Map<string, { who: Who; ids: Set<number>; waiters: ((m: Map<number, GameVideo>) => void)[] }>();
function askOne(id: number, who: Who): Promise<Map<number, GameVideo>> {
  const k = `${who.uid}|${who.isAdmin}|${who.teams.join()}`;
  let b = pending.get(k);
  if (!b) {
    b = { who, ids: new Set(), waiters: [] }; pending.set(k, b);
    const batch = b;
    setTimeout(() => { pending.delete(k); loadGameVideos([...batch.ids], batch.who).then((m) => batch.waiters.forEach((w) => w(m))); }, 0);
  }
  b.ids.add(id);
  return new Promise((r) => b!.waiters.push(r));
}
/** Vidéo d'un match (undefined s'il n'y en a pas ou pas encore chargé) */
export function useGameVideo(gameId: number | null, who: Who) {
  const [v, setV] = useState<GameVideo | undefined>();
  useEffect(() => { if (!gameId || !who.uid) return; let on = true; askOne(gameId, who).then((m) => on && setV(m.get(gameId))); return () => { on = false; }; }, [gameId, who.uid, who.isAdmin, who.teams.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

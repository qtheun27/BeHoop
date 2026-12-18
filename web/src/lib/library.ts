// « Mes créations » : la fiche libraries/{uid} (1 lecture pour toute la galerie et les compteurs),
// gardée en mémoire pendant la session, et les Passes chargées une par une seulement quand elles s'affichent.
import * as D from './db';
import { api } from './api';
import { store } from './util';
import { LIB_V, libEntry, type LibEntry } from '../../../shared/library';

export type { LibEntry };
export interface Library { posts: LibEntry[]; fallback?: boolean }

const TTL = 10 * 60_000;
const libs = new Map<string, { at: number; p: Promise<Library> }>();
const posts = new Map<string, Promise<D.Post | null>>();
const staleKey = (uid: string) => `behoop.lib.stale.${uid}`;
export function invalidateLibrary() { libs.clear(); posts.clear(); }
addEventListener('behoop:lib-changed', invalidateLibrary);

/** Ma fiche : en mémoire si récente ; absente ou périmée → reconstruite par le serveur ; serveur ou règle indisponible → ancienne lecture (60 dernières) */
export function loadLibrary(uid: string, privTeams: number[]): Promise<Library> {
  const c = libs.get(uid);
  if (c && Date.now() - c.at < TTL) return c.p;
  const p = (async (): Promise<Library> => {
    try {
      const s = await D.getDoc(D.doc(D.db, 'libraries', uid));
      const d = s.exists() ? (s.data() as { v?: number; posts?: LibEntry[] }) : null;
      if (d && d.v === LIB_V && !store.get(staleKey(uid), false)) return { posts: d.posts ?? [] };
      const r = await api<{ posts: LibEntry[] }>('/library/rebuild', {});
      store.set(staleKey(uid), false);
      return { posts: r.posts ?? [] };
    } catch {
      const list = await D.myPosts(uid, privTeams);
      for (const x of list) posts.set(x.id, Promise.resolve(x));
      return { posts: list.map((x) => libEntry(x.id, x)).filter((e): e is LibEntry => !!e), fallback: true };
    }
  })();
  p.catch(() => libs.delete(uid));
  libs.set(uid, { at: Date.now(), p });
  return p;
}

/** Une Passe (lue une seule fois par session) */
export function libraryPost(id: string): Promise<D.Post | null> {
  let p = posts.get(id);
  if (!p) { p = D.getPost(id).catch(() => null); posts.set(id, p); }
  return p;
}

/** Après une publication : le serveur l'ajoute à ma fiche ; en cas d'échec, la fiche sera reconstruite à la prochaine ouverture */
export function libraryAdded(uid: string, postId: string) {
  api('/library/add', { postId }).catch(() => store.set(staleKey(uid), true))
    .finally(() => dispatchEvent(new Event('behoop:lib-changed')));
}

const vids = new Map<string, { at: number; p: Promise<D.MyVideo[]> }>();
addEventListener('behoop:lib-changed', () => vids.clear());
/** Mes montages : gardés en mémoire, sauf s'il y en a un en cours (son état doit se mettre à jour) */
export function loadVideos(uid: string): Promise<D.MyVideo[]> {
  const c = vids.get(uid);
  if (c && Date.now() - c.at < TTL) return c.p;
  const p = D.myVideos(uid);
  p.then((l) => { if (l.some((v) => v.status !== 'ready' && v.status !== 'error')) vids.delete(uid); }, () => vids.delete(uid));
  vids.set(uid, { at: Date.now(), p });
  return p;
}

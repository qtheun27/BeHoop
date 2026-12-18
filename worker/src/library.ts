// Fiche « Mes créations » (libraries/{uid}) : modifiée par le Worker quand une Passe est publiée ou effacée.
import type { Firestore } from './firestore';
import { LIB_V, type LibEntry } from '../../shared/library';

/** Lit, transforme et réécrit la liste. Fiche absente : rien (elle sera reconstruite entière à la prochaine ouverture). */
export async function libraryPatch(fs: Firestore, uid: string, f: (l: LibEntry[]) => LibEntry[]) {
  const d = await fs.get<{ v?: number; posts?: LibEntry[] }>(`libraries/${uid}`);
  if (!d || d.v !== LIB_V) return;
  await fs.set(`libraries/${uid}`, { posts: f(d.posts ?? []) as any, updatedAt: new Date() });
}

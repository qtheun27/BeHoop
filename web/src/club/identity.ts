// Identité d'un joueur (date et lieu de naissance) et validité du certificat médical : players/{fiche}/private/identity.
// Visible et modifiable seulement par le coach de l'équipe, l'admin du club, le joueur lui-même et ses parents
// (l'administrateur BeHoop peut lire). Aucun document médical n'est stocké : seulement la date jusqu'à laquelle le certificat est valable.
import { db, doc, getDoc, setDoc, deleteDoc, serverTimestamp } from '../lib/db';
import { previewOn, blocked } from '../lib/preview';
import { addDays, today } from '../hoopcamp/engine';

export interface Identity { birth_date?: string; birth_place?: string; cert_until?: string }
const ref = (pid: string) => doc(db, 'players', pid, 'private', 'identity');

export async function identityOf(pid: string): Promise<Identity | null> {
  const s = await getDoc(ref(pid)).catch(() => null);
  return s?.exists() ? (s.data() as Identity) : null;
}
/** Identités de plusieurs fiches (équipe du coach) ; les fiches illisibles sont ignorées */
export async function identitiesOf(pids: string[]): Promise<Record<string, Identity>> {
  const r = await Promise.all(pids.map(async (p) => [p, await identityOf(p)] as const));
  return Object.fromEntries(r.filter(([, x]) => !!x)) as Record<string, Identity>;
}
export async function saveIdentity(pid: string, x: Identity, by: string) {
  if (previewOn()) return blocked();
  const v = { birth_date: x.birth_date ?? '', birth_place: (x.birth_place ?? '').trim().slice(0, 80), cert_until: x.cert_until ?? '' };
  if (!v.birth_date && !v.birth_place && !v.cert_until) return deleteDoc(ref(pid));
  await setDoc(ref(pid), { ...v, by, at: serverTimestamp() });
}
export const deleteIdentity = (pid: string) => deleteDoc(ref(pid)).catch(() => undefined);

/** État du certificat : absent, expiré, expire dans les 30 jours, valable */
export type CertState = 'none' | 'expired' | 'soon' | 'ok';
export function certState(until?: string, now = today()): CertState {
  if (!until) return 'none';
  if (until < now) return 'expired';
  return until <= addDays(now, 30) ? 'soon' : 'ok';
}

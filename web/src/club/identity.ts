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
export const deleteIdentity = async (pid: string) => { await deleteDoc(ref(pid)).catch(() => undefined); await deleteDoc(doc(db, 'players', pid, 'private', 'photo')).catch(() => undefined); };

/** État du certificat : absent, expiré, expire dans les 30 jours, valable */
export type CertState = 'none' | 'expired' | 'soon' | 'ok';
export function certState(until?: string, now = today()): CertState {
  if (!until) return 'none';
  if (until < now) return 'expired';
  return until <= addDays(now, 30) ? 'soon' : 'ok';
}

// ---------- Photo du joueur (facultative) : players/{fiche}/private/photo ----------
// Petite image carrée (320 px, JPEG) gardée dans la fiche privée elle-même : mêmes personnes que l'identité, jamais de lien public.
const photoRef = (pid: string) => doc(db, 'players', pid, 'private', 'photo');
export async function photoOf(pid: string): Promise<string | null> {
  const s = await getDoc(photoRef(pid)).catch(() => null);
  return s?.exists() ? String(s.data().data ?? '') || null : null;
}
export async function photosOf(pids: string[]): Promise<Record<string, string>> {
  const r = await Promise.all(pids.map(async (p) => [p, await photoOf(p)] as const));
  return Object.fromEntries(r.filter(([, x]) => !!x)) as Record<string, string>;
}
/** Recadre au centre en carré de 320 px ; null si l'image n'est pas lisible par ce navigateur */
export async function squarePhoto(file: Blob): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const side = Math.min(bmp.width, bmp.height), out = 320;
    const c = document.createElement('canvas'); c.width = out; c.height = out;
    c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
    const url = c.toDataURL('image/jpeg', 0.82);
    return url.startsWith('data:image/jpeg;base64,') && url.length < 140_000 ? url : null;
  } catch { return null; }
}
export async function savePhoto(pid: string, data: string | null, by: string) {
  if (previewOn()) return blocked();
  if (!data) return deleteDoc(photoRef(pid));
  await setDoc(photoRef(pid), { data, by, at: serverTimestamp() });
}

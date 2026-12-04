// Événements du club (clubEvents/{id}) : pour tout le club (admin) ou pour plusieurs équipes (admin, ou coach pour ses équipes).
// Titre, dates, heures, lieu, description, liens, affiche (petite dans le document, grande dans media/poster),
// réponse « je viens / je ne viens pas » facultative (replies/{compte}, vue par la personne et par qui gère l'événement).
// Lus par les membres du club ; chaque écran ne montre que les événements de tout le club et ceux de ses équipes.
import { db, doc, getDoc, getDocs, setDoc, deleteDoc, collection, query, where, serverTimestamp } from '../lib/db';
import { api } from '../lib/api';
import { previewOn, blocked } from '../lib/preview';

export interface EvLink { label: string; url: string }
export interface ClubEvent { id: string; club_id: string; teams: string[]; title: string; date: string; end_date?: string; time?: string; end_time?: string;
  location?: string; desc?: string; links?: EvLink[]; thumb?: string; poster?: boolean; rsvp?: boolean; created_by: string; by_name?: string }
export interface EvReply { s: 'p' | 'a'; n?: number; name?: string }

const col = () => collection(db, 'clubEvents');

/** Événements du club à partir d'une date (tri chronologique) */
export async function clubEventsOf(clubId: string, from = ''): Promise<ClubEvent[]> {
  const q = await getDocs(query(col(), where('club_id', '==', clubId))).catch(() => null);
  return (q?.docs ?? []).map((d) => ({ id: d.id, ...d.data() } as ClubEvent)).filter((e) => (e.end_date || e.date) >= from)
    .sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
}
/** Ce qui me concerne : tout le club, ou une de mes équipes */
export const forTeams = (e: ClubEvent, teams: string[]) => !e.teams.length || e.teams.some((x) => teams.includes(x));

/** Lien sûr : http(s) seulement ; « www.x.be » devient « https://www.x.be » */
export function cleanUrl(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const u = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') && x.hostname.includes('.') && !/\s/.test(u) ? u.slice(0, 500) : null; } catch { return null; }
}

export async function saveClubEvent(e: Omit<ClubEvent, 'id'> & { id?: string }, poster: string | null | undefined): Promise<string> {
  if (previewOn()) return blocked();
  const { id, ...d } = e;
  const ref = id ? doc(col(), id) : doc(col());
  const data: Record<string, unknown> = { club_id: d.club_id, teams: d.teams, title: d.title.trim().slice(0, 100), date: d.date, rsvp: !!d.rsvp, created_by: d.created_by,
    links: (d.links ?? []).slice(0, 5), poster: poster === undefined ? !!d.poster : !!poster, updated_at: serverTimestamp(), ...(id ? {} : { created_at: serverTimestamp() }) };
  for (const k of ['end_date', 'time', 'end_time', 'location', 'desc', 'thumb', 'by_name'] as const) if (d[k]) data[k] = d[k];
  await setDoc(ref, data);
  if (poster) await setDoc(doc(ref, 'media', 'poster'), { data: poster, by: d.created_by, at: serverTimestamp() });
  else if (poster === null && id) await deleteDoc(doc(ref, 'media', 'poster')).catch(() => {});
  return ref.id;
}
export async function deleteClubEvent(e: ClubEvent) {
  if (previewOn()) return blocked();
  if (e.poster) await deleteDoc(doc(db, 'clubEvents', e.id, 'media', 'poster')).catch(() => {});
  const r = await getDocs(collection(db, 'clubEvents', e.id, 'replies')).catch(() => null);
  for (const x of r?.docs ?? []) await deleteDoc(x.ref).catch(() => {});
  await deleteDoc(doc(db, 'clubEvents', e.id));
}
export async function posterOf(id: string): Promise<string | null> {
  const s = await getDoc(doc(db, 'clubEvents', id, 'media', 'poster')).catch(() => null);
  return s?.exists() ? String(s.data().data ?? '') || null : null;
}

/** Prévenir les personnes concernées (le serveur vérifie qui envoie et calcule les destinataires) */
export const notifyClubEvent = (id: string) => api<{ sent: number }>('/notify/club-event', { id }).then((r) => r?.sent ?? 0).catch(() => -1);

export async function myEvReply(id: string, uid: string): Promise<EvReply | null> {
  const s = await getDoc(doc(db, 'clubEvents', id, 'replies', uid)).catch(() => null);
  return s?.exists() ? (s.data() as EvReply) : null;
}
export async function evRepliesOf(id: string): Promise<(EvReply & { uid: string })[]> {
  const q = await getDocs(collection(db, 'clubEvents', id, 'replies')).catch(() => null);
  return (q?.docs ?? []).map((d) => ({ uid: d.id, ...(d.data() as EvReply) }));
}
export async function saveEvReply(id: string, uid: string, s: 'p' | 'a', n: number, name: string) {
  if (previewOn()) return blocked();
  await setDoc(doc(db, 'clubEvents', id, 'replies', uid), { s, n: s === 'p' ? Math.max(1, Math.min(9, Math.round(n))) : 0, ...(name ? { name: name.slice(0, 40) } : {}), at: serverTimestamp() });
}

/** Image réduite en JPEG (côté le plus long ≤ max) ; null si illisible ou encore trop lourde */
export async function jpegOf(file: Blob, max: number, limit: number): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    for (const [m, q] of [[max, 0.82], [max, 0.7], [Math.round(max * 0.75), 0.7]] as const) {
      const r = Math.min(1, m / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * r)), h = Math.max(1, Math.round(bmp.height * r));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h);
      const url = c.toDataURL('image/jpeg', q);
      if (url.startsWith('data:image/jpeg;base64,') && url.length < limit) return url;
    }
    return null;
  } catch { return null; }
}

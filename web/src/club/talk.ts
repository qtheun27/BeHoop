// Annonces du club (annonces/{id}) et discussions entre adultes (discussions/{id}/msgs). Règles : firestore.rules.
import { addDoc, type Unsubscribe } from 'firebase/firestore';
import { db, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, orderBy, onSnapshot, serverTimestamp } from '../lib/db';
import { previewOn, blocked } from '../lib/preview';
import { api } from '../lib/api';
import type { Role } from './api';
import type { EvLink } from './events';

export type Aud = 'club_admin' | 'coach' | 'parent' | 'player';
export const AUD_FIELD: Record<Aud, 'to_admin' | 'to_coach' | 'to_parent' | 'to_player'> = { club_admin: 'to_admin', coach: 'to_coach', parent: 'to_parent', player: 'to_player' };
export interface Annonce { id: string; club_id: string; teams: string[]; to_admin?: boolean; to_coach?: boolean; to_parent?: boolean; to_player?: boolean; title: string; text?: string;
  links?: EvLink[]; thumb?: string; ack?: boolean; created_by: string; by_name?: string; created_at?: { toMillis?: () => number } | null }
export interface Lu { uid: string; name?: string; ok?: boolean }

const ms = (x?: { toMillis?: () => number } | null) => x?.toMillis?.() ?? Date.now();

/** Annonces que je peux lire dans un club : une requête par rôle que j'y ai, plus les miennes */
export async function annoncesOf(club: string, roles: Role[], me: string, all = false): Promise<Annonce[]> {
  if (all) return ((await getDocs(query(collection(db, 'annonces'), where('club_id', '==', club))).catch(() => null))?.docs ?? []).map((d) => ({ id: d.id, ...d.data() } as Annonce)).sort((a, b) => ms(b.created_at) - ms(a.created_at));
  const qs = [...new Set(roles.filter((r): r is Aud => r in AUD_FIELD))].map((r) => query(collection(db, 'annonces'), where('club_id', '==', club), where(AUD_FIELD[r], '==', true)));
  qs.push(query(collection(db, 'annonces'), where('club_id', '==', club), where('created_by', '==', me)));
  const res = await Promise.all(qs.map((q) => getDocs(q).catch(() => null)));
  const m = new Map<string, Annonce>();
  for (const r of res) for (const d of r?.docs ?? []) m.set(d.id, { id: d.id, ...d.data() } as Annonce);
  return [...m.values()].sort((a, b) => ms(b.created_at) - ms(a.created_at));
}
export async function annonceOf(id: string): Promise<Annonce | null> {
  const s = await getDoc(doc(db, 'annonces', id)).catch(() => null);
  return s?.exists() ? ({ id: s.id, ...s.data() } as Annonce) : null;
}
export async function saveAnnonce(a: Omit<Annonce, 'id' | 'created_at'> & { id?: string }): Promise<string> {
  if (previewOn()) return blocked();
  const data: Record<string, unknown> = { club_id: a.club_id, teams: a.teams, to_admin: !!a.to_admin, to_coach: !!a.to_coach, to_parent: !!a.to_parent, to_player: !!a.to_player,
    title: a.title.trim().slice(0, 100), text: (a.text ?? '').trim().slice(0, 3000), links: (a.links ?? []).slice(0, 5), ack: !!a.ack, created_by: a.created_by, by_name: (a.by_name ?? '').slice(0, 60), updated_at: serverTimestamp() };
  if (a.thumb) data.thumb = a.thumb;
  if (a.id) { await setDoc(doc(db, 'annonces', a.id), data, { merge: false }); return a.id; }
  return (await addDoc(collection(db, 'annonces'), { ...data, created_at: serverTimestamp() })).id;
}
export async function deleteAnnonce(id: string) {
  if (previewOn()) return blocked();
  for (const d of (await getDocs(collection(db, 'annonces', id, 'lus')).catch(() => null))?.docs ?? []) await deleteDoc(d.ref).catch(() => {});
  await deleteDoc(doc(db, 'annonces', id));
}
export const notifyAnnonce = (id: string) => api<{ sent: number }>('/notify/annonce', { id }).then((r) => r?.sent ?? 0).catch(() => -1);
export async function myLu(id: string, uid: string): Promise<Lu | null> {
  const s = await getDoc(doc(db, 'annonces', id, 'lus', uid)).catch(() => null);
  return s?.exists() ? ({ uid, ...s.data() } as Lu) : null;
}
export const setLu = (id: string, uid: string, name: string, ok: boolean) => (previewOn() ? Promise.resolve() : setDoc(doc(db, 'annonces', id, 'lus', uid), { name: name.slice(0, 40), ok, at: serverTimestamp() }));
export async function lusOf(id: string): Promise<Lu[]> {
  return ((await getDocs(collection(db, 'annonces', id, 'lus')).catch(() => null))?.docs ?? []).map((d) => ({ uid: d.id, ...d.data() } as Lu));
}

// ---------- Discussions ----------
export interface Disc { id: string; club_id: string; members: string[]; names?: Record<string, string>; title?: string; kind: 'direct' | 'group' | 'team'; team_id?: string | null;
  last?: { by: string; name?: string; text: string; at?: { toMillis?: () => number } | null } | null; at?: { toMillis?: () => number } | null; seen?: Record<string, { toMillis?: () => number } | null> }
export interface Msg { id: string; by: string; name?: string; text: string; at?: { toMillis?: () => number } | null }
export interface Contact { uid: string; name: string; roles: Role[]; teams: string[] }

export function watchDiscs(uid: string, cb: (l: Disc[]) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'discussions'), where('members', 'array-contains', uid)),
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() } as Disc)).sort((a, b) => ms(b.last?.at ?? b.at) - ms(a.last?.at ?? a.at))), () => cb([]));
}
export const unread = (d: Disc, uid: string) => !!d.last && d.last.by !== uid && ms(d.last.at) > (d.seen?.[uid]?.toMillis?.() ?? 0);
export const discTitle = (d: Disc, uid: string) => d.title || d.members.filter((u) => u !== uid).map((u) => d.names?.[u] ?? '—').join(', ') || '—';
export function watchMsgs(id: string, cb: (l: Msg[]) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'discussions', id, 'msgs'), orderBy('at', 'asc')), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() } as Msg))), () => cb([]));
}
export async function sendMsg(id: string, uid: string, name: string, text: string) {
  if (previewOn()) return blocked();
  const tx = text.trim().slice(0, 2000);
  await addDoc(collection(db, 'discussions', id, 'msgs'), { by: uid, name: name.slice(0, 40), text: tx, at: serverTimestamp() });
  await updateDoc(doc(db, 'discussions', id), { last: { by: uid, name: name.slice(0, 40), text: tx.slice(0, 140), at: serverTimestamp() }, at: serverTimestamp(), [`seen.${uid}`]: serverTimestamp() });
  api('/notify/msg', { id }).catch(() => {});
}
export const markSeen = (id: string, uid: string) => updateDoc(doc(db, 'discussions', id), { [`seen.${uid}`]: serverTimestamp() }).catch(() => {});
export const deleteMsg = (id: string, mid: string) => deleteDoc(doc(db, 'discussions', id, 'msgs', mid));
export async function leaveDisc(d: Disc, uid: string) { await updateDoc(doc(db, 'discussions', d.id), { members: d.members.filter((u) => u !== uid) }); }
export const contactsOf = (club: string) => api<{ contacts: Contact[] }>('/talk/contacts', { club_id: club }).then((r) => r.contacts);
export const newDisc = (club: string, p: { uids?: string[]; team_id?: string; team_label?: string; title?: string }) => api<{ id: string }>('/talk/new', { club_id: club, ...p }).then((r) => r.id);

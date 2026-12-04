// Convocations : le coach convoque des joueurs à un entraînement, un match ou un événement (convocations/{équipe}_{ref}).
// Les comptes de l'équipe voient les prénoms des convoqués ; chaque joueur (ou parent) répond présent / absent avec un motif,
// visible seulement par le coach (replies/{fiche}). Les réponses pré-remplissent les présences de l'entraînement.
import { db, doc, getDoc, getDocs, setDoc, collection, query, where, serverTimestamp } from '../lib/db';
import { api } from '../lib/api';
import { previewOn, blocked } from '../lib/preview';
import { t } from '../lib/i18n';
import type { Player, Mark } from './api';

export type ConvKind = 'training' | 'match' | 'event';
export interface Called { pid: string; name: string }
export interface Convocation { id: string; team_id: string; club_id: string; ref: string; kind: ConvKind; date: string; time?: string; title: string; location?: string;
  pids: string[]; called: Called[]; uids: string[]; by: string }
export interface Reply { pid: string; s: 'p' | 'a'; reason?: string; by: string }
/** Ce qu'on convoque (une ligne de l'Agenda) */
export interface ConvEvent { team_id: string; ref: string; kind: ConvKind; date: string; time?: string; title: string; location?: string }

export const convId = (team: string, ref: string) => `${team}_${ref}`;
export const convLabel = (c: { kind: ConvKind; title: string }) => (c.kind === 'training' ? t('Entraînement') : c.kind === 'match' ? `${t('Match')} · ${c.title}` : c.title);

/** Prénoms seulement ; initiale du nom pour distinguer deux joueurs au même prénom */
export function calledNames(ps: Player[]): Called[] {
  const first = (p: Player) => (p.prenom || '').trim() || '—';
  return ps.map((p) => {
    const same = ps.some((q) => q.id !== p.id && first(q).toLowerCase() === first(p).toLowerCase());
    return { pid: p.id, name: same && p.nom ? `${first(p)} ${p.nom.trim()[0].toUpperCase()}.` : first(p) };
  });
}

export async function convocationOf(id: string): Promise<Convocation | null> {
  const s = await getDoc(doc(db, 'convocations', id)).catch(() => null);
  return s?.exists() ? ({ id: s.id, ...s.data() } as Convocation) : null;
}
/** Convocations des équipes gérées (coach, admin du club) */
export async function convsOf(teams: string[]): Promise<Convocation[]> {
  const out: Convocation[] = [];
  for (const tm of teams) out.push(...await getDocs(query(collection(db, 'convocations'), where('team_id', '==', tm))).then((q) => q.docs.map((d) => ({ id: d.id, ...d.data() } as Convocation))).catch(() => []));
  return out;
}
/** Réponses (coach) */
export async function repliesOf(id: string): Promise<Record<string, Reply>> {
  const q = await getDocs(collection(db, 'convocations', id, 'replies')).catch(() => null);
  return Object.fromEntries((q?.docs ?? []).map((d) => [d.id, d.data() as Reply]));
}
/** Réponse d'un joueur (lui-même ou son parent) */
export async function replyOf(id: string, pid: string): Promise<Reply | null> {
  const s = await getDoc(doc(db, 'convocations', id, 'replies', pid)).catch(() => null);
  return s?.exists() ? (s.data() as Reply) : null;
}

/** Enregistre la convocation puis prévient les joueurs nouvellement convoqués (et leurs parents). Renvoie le nombre de comptes prévenus. */
export async function sendConvocation(ev: ConvEvent, clubId: string, team: Player[], picked: string[], prev: Convocation | null, by: string): Promise<number> {
  if (previewOn()) return blocked();
  const id = convId(ev.team_id, ev.ref);
  const chosen = team.filter((p) => picked.includes(p.id)).slice(0, 40);
  const uids = [...new Set(team.flatMap((p) => [p.account_uid, ...(p.parent_uids ?? [])]).filter(Boolean))].slice(0, 150);
  await setDoc(doc(db, 'convocations', id), {
    team_id: ev.team_id, club_id: clubId, ref: ev.ref, kind: ev.kind, date: ev.date, ...(ev.time ? { time: ev.time } : {}), title: ev.title.slice(0, 120),
    ...(ev.location ? { location: ev.location.slice(0, 120) } : {}), pids: chosen.map((p) => p.id), called: calledNames(chosen), uids, by,
    ...(prev ? {} : { created_at: serverTimestamp() }), updated_at: serverTimestamp() }, { merge: false });
  const fresh = chosen.map((p) => p.id).filter((p) => !prev?.pids.includes(p));
  if (!fresh.length) return 0;
  const r = await api<{ sent: number }>('/notify/convocation', { id, pids: fresh }).catch(() => null);
  return r?.sent ?? 0;
}

export async function saveReply(id: string, pid: string, s: 'p' | 'a', reason: string, by: string) {
  if (previewOn()) return blocked();
  await setDoc(doc(db, 'convocations', id, 'replies', pid), { pid, s, ...(s === 'a' && reason.trim() ? { reason: reason.trim().slice(0, 200) } : {}), by, at: serverTimestamp() });
}

/** Convocations à venir visibles par ce compte (joueur, parent, équipier) */
export async function myConvocations(uid: string, from: string): Promise<Convocation[]> {
  const q = await getDocs(query(collection(db, 'convocations'), where('uids', 'array-contains', uid), where('date', '>=', from)));
  return q.docs.map((d) => ({ id: d.id, ...d.data() } as Convocation)).sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
}

/** Présences pré-remplies depuis les réponses : présent → P, absent → E (excusé). Le coach confirme ou corrige. */
export const marksFromReplies = (r: Record<string, Reply>): Record<string, Mark> => Object.fromEntries(Object.entries(r).map(([pid, x]) => [pid, x.s === 'p' ? 'p' : 'e']));

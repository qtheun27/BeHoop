// Cotisations : suivi simple. Le paiement se fait par virement sur le compte du club, en dehors de BeHoop :
// BeHoop ne reçoit aucun paiement ni donnée bancaire des familles (seul l'IBAN du club est affiché).
// feeSettings/{club} (réglages de la saison) et fees/{saison_fiche} (un joueur), règles dans firestore.rules.
import { db, doc, getDoc, getDocs, setDoc, deleteDoc, collection, query, where, serverTimestamp } from '../lib/db';
import { previewOn, blocked } from '../lib/preview';
import { api } from '../lib/api';
import type { Player } from './api';

export interface FeeSettings { season: string; iban: string; holder: string; due?: string; amount: number; amounts?: Record<string, number>; family?: number; note?: string }
export type FeeStatus = 'due' | 'partial' | 'paid' | 'exempt';
export interface Fee { id: string; club_id: string; player_id: string; team_id?: string | null; season: string; amount: number; discount?: number; paid?: number; status: FeeStatus; paid_at?: string; comm: string }

/** Saison en cours : de juillet à juin (« 2026-2027 ») */
export function curSeason(d = new Date()) { const y = d.getFullYear(), m = d.getMonth() + 1; return m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`; }

export async function feeSettingsOf(clubId: string): Promise<FeeSettings | null> {
  const s = await getDoc(doc(db, 'feeSettings', String(clubId))).catch(() => null);
  return s?.exists() ? (s.data() as FeeSettings) : null;
}
export async function saveFeeSettings(clubId: string, f: FeeSettings, by: string) {
  if (previewOn()) return blocked();
  const amounts = Object.fromEntries(Object.entries(f.amounts ?? {}).filter(([, v]) => Number.isFinite(v) && v >= 0).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  await setDoc(doc(db, 'feeSettings', String(clubId)), { season: f.season, iban: normIban(f.iban), holder: f.holder.trim().slice(0, 80), due: f.due ?? '', amount: Math.round((f.amount || 0) * 100) / 100,
    amounts, family: Math.round((f.family || 0) * 100) / 100, note: (f.note ?? '').trim().slice(0, 500), by, at: serverTimestamp() });
}
export const feesOf = async (clubId: string, season: string): Promise<Fee[]> =>
  (await getDocs(query(collection(db, 'fees'), where('club_id', '==', String(clubId)), where('season', '==', season)))).docs.map((d) => ({ id: d.id, ...d.data() } as Fee));
/** Cotisation d'un joueur (famille) : lecture directe par identifiant */
export async function feeOf(season: string, pid: string): Promise<Fee | null> {
  const s = await getDoc(doc(db, 'fees', `${season}_${pid}`)).catch(() => null);
  return s?.exists() ? ({ id: s.id, ...s.data() } as Fee) : null;
}
export async function saveFee(f: Omit<Fee, 'id'>, by: string) {
  if (previewOn()) return blocked();
  await setDoc(doc(db, 'fees', `${f.season}_${f.player_id}`), { club_id: String(f.club_id), player_id: f.player_id, team_id: f.team_id ?? null, season: f.season, amount: f.amount, discount: f.discount ?? 0,
    paid: f.paid ?? 0, status: f.status, paid_at: f.paid_at ?? '', comm: f.comm, by, at: serverTimestamp() });
}
/** Fiche joueur supprimée par l'admin : ses cotisations notées partent avec elle */
export async function deleteFeesOfPlayer(clubId: string, pid: string) {
  const q = await getDocs(query(collection(db, 'fees'), where('club_id', '==', String(clubId)), where('player_id', '==', pid)));
  for (const d of q.docs) await deleteDoc(d.ref);
}
export const deleteFee = (id: string) => (previewOn() ? blocked() : deleteDoc(doc(db, 'fees', id)));
/** Rappel (notification) aux familles des joueurs choisis : destinataires vérifiés et calculés par le serveur */
export const remindFees = (clubId: string, season: string, pids: string[]) => api<{ sent: number }>('/notify/fees', { club_id: String(clubId), season, pids }).then((r) => r?.sent ?? 0);

export const normIban = (s: string) => s.replace(/\s+/g, '').toUpperCase().slice(0, 34);
export const fmtIban = (s: string) => normIban(s).replace(/(.{4})/g, '$1 ').trim();
/** IBAN valable (contrôle modulo 97) */
export function ibanOk(s: string) {
  const x = normIban(s);
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{8,30}$/.test(x)) return false;
  const r = (x.slice(4) + x.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0; for (const ch of r) m = (m * 10 + Number(ch)) % 97;
  return m === 1;
}
/** Communication structurée belge (+++123/4567/89012+++) : 10 chiffres tirés de la saison et de la fiche, + 2 chiffres de contrôle (modulo 97) */
export function structComm(clubId: string, season: string, pid: string) {
  let h = 2166136261;
  for (const c of `${clubId}|${season}|${pid}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const base = String(h % 10_000_000_000).padStart(10, '0');
  const chk = Number(BigInt(base) % 97n) || 97;
  return base + String(chk).padStart(2, '0');
}
export const fmtComm = (c: string) => `+++${c.slice(0, 3)}/${c.slice(3, 7)}/${c.slice(7, 12)}+++`;
export const eur = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString('fr-BE', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} €`;

/** Montant attendu de chaque joueur : montant de son équipe (ou du club), moins la réduction famille à partir du 2e enfant
 *  d'un même parent (le plus cher payé en entier). Un enregistrement (fee) garde le montant choisi par l'admin. */
export function expected(players: Player[], st: FeeSettings): Map<string, { amount: number; discount: number }> {
  const base = (p: Player) => (p.team_id && st.amounts?.[String(p.team_id)] != null ? st.amounts[String(p.team_id)] : st.amount) || 0;
  const out = new Map<string, { amount: number; discount: number }>();
  const fam = new Map<string, Player[]>();
  for (const p of players) { const k = p.parent_uids?.[0]; if (k) (fam.get(k) ?? fam.set(k, []).get(k)!).push(p); }
  const second = new Set<string>();
  if (st.family) for (const l of fam.values()) if (l.length > 1) [...l].sort((a, b) => base(b) - base(a) || a.id.localeCompare(b.id)).slice(1).forEach((p) => second.add(p.id));
  for (const p of players) { const b = base(p), d = second.has(p.id) ? Math.min(b, st.family ?? 0) : 0; out.set(p.id, { amount: b, discount: d }); }
  return out;
}
export const due = (f: { amount: number; discount?: number }) => Math.max(0, (f.amount || 0) - (f.discount || 0));
export const statusOf = (amount: number, discount: number, paid: number): FeeStatus => (paid <= 0 ? 'due' : paid >= Math.max(0, amount - discount) ? 'paid' : 'partial');

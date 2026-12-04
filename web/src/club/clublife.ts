// Vie du club : créneaux de bénévoles (benevoles/{id}, inscriptions dans inscrits/{uid}) et documents du club
// (clubDocs/{id}, PDF éventuel dans file/pdf). Règles : firestore.rules.
import { addDoc } from 'firebase/firestore';
import { db, doc, getDoc, getDocs, setDoc, deleteDoc, collection, query, where, serverTimestamp } from '../lib/db';
import { previewOn, blocked } from '../lib/preview';

export interface Slot { id: string; club_id: string; teams: string[]; title: string; date: string; time?: string; end_time?: string; need: number; note?: string; created_by: string; by_name?: string }
export interface Inscrit { uid: string; name: string }
export interface ClubDoc { id: string; club_id: string; title: string; url?: string; file?: boolean; size?: number; created_by: string }

export const slotsOf = async (club: string): Promise<Slot[]> =>
  (await getDocs(query(collection(db, 'benevoles'), where('club_id', '==', String(club))))).docs.map((d) => ({ id: d.id, ...d.data() } as Slot))
    .sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`));
export async function saveSlot(x: Omit<Slot, 'id'> & { id?: string }) {
  if (previewOn()) return blocked();
  const data = { club_id: String(x.club_id), teams: x.teams.slice(0, 40), title: x.title.trim().slice(0, 80), date: x.date, time: x.time ?? '', end_time: x.end_time ?? '',
    need: Math.max(1, Math.min(30, Math.round(x.need) || 1)), note: (x.note ?? '').trim().slice(0, 300), created_by: x.created_by, by_name: (x.by_name ?? '').slice(0, 60), created_at: serverTimestamp() };
  if (x.id) await setDoc(doc(db, 'benevoles', x.id), data); else await addDoc(collection(db, 'benevoles'), data);
}
export async function deleteSlot(id: string) {
  if (previewOn()) return blocked();
  for (const d of (await getDocs(collection(db, 'benevoles', id, 'inscrits'))).docs) await deleteDoc(d.ref);
  await deleteDoc(doc(db, 'benevoles', id));
}
export const inscritsOf = async (id: string): Promise<Inscrit[]> =>
  (await getDocs(collection(db, 'benevoles', id, 'inscrits'))).docs.map((d) => ({ uid: d.id, name: String(d.data().name ?? '') }));
export const joinSlot = (id: string, uid: string, name: string) => (previewOn() ? blocked() : setDoc(doc(db, 'benevoles', id, 'inscrits', uid), { name: name.slice(0, 40) || '—', at: serverTimestamp() }));
export const leaveSlot = (id: string, uid: string) => (previewOn() ? blocked() : deleteDoc(doc(db, 'benevoles', id, 'inscrits', uid)));

/** PDF gardé dans le document (pas de stockage de fichiers) : 700 Ko au plus */
export const PDF_MAX = 700 * 1024;
export const docsOf = async (club: string): Promise<ClubDoc[]> =>
  (await getDocs(query(collection(db, 'clubDocs'), where('club_id', '==', String(club))))).docs.map((d) => ({ id: d.id, ...d.data() } as ClubDoc)).sort((a, b) => a.title.localeCompare(b.title));
export async function addClubDoc(club: string, by: string, title: string, url: string, pdf: string | null, size: number) {
  if (previewOn()) return blocked();
  const ref = await addDoc(collection(db, 'clubDocs'), { club_id: String(club), title: title.trim().slice(0, 100), url: pdf ? '' : url.trim(), file: !!pdf, size: pdf ? size : 0, created_by: by, at: serverTimestamp() });
  if (pdf) {
    try { await setDoc(doc(db, 'clubDocs', ref.id, 'file', 'pdf'), { data: pdf }); } catch (e) { await deleteDoc(ref).catch(() => {}); throw e; }
  }
}
export async function deleteClubDoc(d: ClubDoc) {
  if (previewOn()) return blocked();
  if (d.file) await deleteDoc(doc(db, 'clubDocs', d.id, 'file', 'pdf')).catch(() => {});
  await deleteDoc(doc(db, 'clubDocs', d.id));
}
export async function openPdf(id: string, title: string) {
  const s = await getDoc(doc(db, 'clubDocs', id, 'file', 'pdf'));
  const data = String(s.data()?.data ?? '');
  if (!data.startsWith('data:application/pdf;base64,')) throw new Error('pdf');
  const bin = atob(data.slice(data.indexOf(',') + 1)), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = `${title.replace(/[^\w\- ]+/g, '').trim() || 'document'}.pdf`; a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export const fileToDataUrl = (f: File) => new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsDataURL(f); });

/** Fichier CSV pour Excel (séparateur « ; », accents conservés). Les cellules qui commencent par = + - @ sont neutralisées. */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[;"\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `${name}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

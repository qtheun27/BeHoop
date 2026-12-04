// Observations du coach sur un joueur, hors feuille de stats : générales, entraînement, match, amical, tournoi (playerNotes/{id}).
// Privées comme les observations de match : coachs de l'équipe (écriture), administrateur BeHoop (lecture).
import { db, doc, getDocs, setDoc, deleteDoc, collection, query, where, serverTimestamp } from '../lib/db';
import { previewOn, blocked } from '../lib/preview';

export type ObsKind = 'general' | 'training' | 'match' | 'friendly' | 'tournament';
export const OBS_KINDS: { k: ObsKind; label: string }[] = [
  { k: 'general', label: 'Général' }, { k: 'training', label: 'Entraînement' }, { k: 'match', label: 'Match' }, { k: 'friendly', label: 'Amical' }, { k: 'tournament', label: 'Tournoi' }];
export interface PlayerNote { id: string; teamId: string; pid: string; text: string; kind: ObsKind; date: string; by: string; by_name?: string;
  /** Lien vers ce qui est observé : g:<match>, t:<entraînement>, e:<événement> ; label = texte affiché */ ref?: string; label?: string }

export async function playerNotesOf(teamId: string, pid: string): Promise<PlayerNote[]> {
  const q = await getDocs(query(collection(db, 'playerNotes'), where('teamId', '==', teamId), where('pid', '==', pid)));
  return q.docs.map((d) => ({ id: d.id, ...d.data() } as PlayerNote));
}
export async function savePlayerNote(n: Omit<PlayerNote, 'id'> & { id?: string }) {
  if (previewOn()) return blocked();
  const ref = n.id ? doc(db, 'playerNotes', n.id) : doc(collection(db, 'playerNotes'));
  await setDoc(ref, { teamId: n.teamId, pid: n.pid, text: n.text.trim().slice(0, 1500), kind: n.kind, date: n.date, by: n.by, ...(n.by_name ? { by_name: n.by_name.slice(0, 40) } : {}), ...(n.ref ? { ref: n.ref.slice(0, 80), label: (n.label ?? '').slice(0, 100) } : {}), at: serverTimestamp() });
}
export const deletePlayerNote = (id: string) => (previewOn() ? blocked() : deleteDoc(doc(db, 'playerNotes', id)));

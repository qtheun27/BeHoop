// Client du Worker Cloudflare (media.behoop.be) : authentifié par le jeton Firebase.
import { auth } from './firebase';
import { WORKER_URL, USE_EMULATOR } from './config';
import { previewOn, blocked } from './preview';

export async function api<T = unknown>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  // Aperçu « Voir comme » de l'Espace Club : rien n'est envoyé qui modifierait des données
  if (previewOn() && /^\/(club|notify|clip|upload)\b/.test(path)) return blocked();
  const token = await auth.currentUser?.getIdToken();
  const r = await fetch(`${WORKER_URL}/api${path}`, {
    method, credentials: 'include',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path.startsWith('/upload') ? 120_000 : path === '/stats-ocr' || path === '/moments/ocr' ? 90_000 : path === '/stats-season' ? 180_000 : 15_000),
  });
  if (!r.ok) throw new Error((await r.text().catch(() => '')) || `Erreur ${r.status}`);
  return r.json() as Promise<T>;
}

let cookieUntil = 0, cookieUid = '';
let clubTeams: number[] = [];
/** Équipes dont on voit le fil (les siennes et celles de son club), données par le serveur avec le cookie */
export const accessTeams = () => clubTeams;
/** Obtient (ou renouvelle) le cookie signé de lecture des médias (6 h) et la liste des équipes visibles (visibilité club). */
export async function ensureMediaCookie(force = false) {
  const u = auth.currentUser;
  if (USE_EMULATOR || !u) return; // en local : médias servis directement
  if (!force && u.uid === cookieUid && Date.now() < cookieUntil) return;
  try {
    const r = await api<{ exp: number; teams?: number[] }>('/media-cookie', {});
    cookieUntil = r.exp * 1000 - 10 * 60 * 1000; cookieUid = u.uid;
    clubTeams = Array.isArray(r.teams) ? r.teams.filter((n) => Number.isInteger(n)) : [];
  } catch { /* Worker indisponible : on garde ses propres équipes */ }
}
/** URL d'un média stocké sur R2 (ou URL directe pour la démo). */
export function mediaUrl(key: string) {
  if (/^(https?:|\/|data:|blob:)/.test(key)) return key;
  return `${WORKER_URL}/m/${key}`;
}

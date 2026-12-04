// Aperçu « Voir comme » de l'Espace Club (super admin) : tant qu'il est actif, aucune écriture n'est envoyée
// (Firestore depuis club/api.ts, appels au serveur depuis lib/api.ts). Lecture seule, pour ne rien modifier au nom d'un autre.
let on = false;
let notify: (() => void) | null = null;
export const previewOn = () => on;
export function setPreviewFlag(v: boolean, onBlocked?: () => void) { on = v; notify = onBlocked ?? null; }
export class PreviewError extends Error { constructor() { super('preview'); } }
/** Promesse refusée (jamais d'exception synchrone : les appelants gèrent déjà les refus) */
export function blocked(): Promise<never> { notify?.(); return Promise.reject(new PreviewError()); }
// Une action refusée pendant l'aperçu n'est pas une erreur : pas de « promesse rejetée non gérée » dans la console
if (typeof window !== 'undefined') window.addEventListener('unhandledrejection', (e) => { if (e.reason instanceof PreviewError) e.preventDefault(); });

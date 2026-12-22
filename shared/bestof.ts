// Best-of : 2 à 10 Moments de l'auteur, enchaînés en une seule vidéo verticale (ops/render/bestof.ts).
export const BESTOF_MIN = 2, BESTOF_MAX = 10, BESTOF_SECONDS = 180;
export type BestofVis = { visibility: 'public' | 'team' | 'private'; teamIdPrivate: number | null };

/**
 * Visibilité du best-of : celle du Moment le plus restreint.
 * Tous publics → public ; une seule équipe privée (avec ou sans Moments publics) → cette équipe ;
 * plusieurs équipes privées différentes → l'auteur seul (sinon des membres verraient les joueurs d'une autre équipe).
 */
export function bestofVisibility(src: { visibility?: string; teamIdPrivate?: number | null }[]): BestofVis {
  const teams = [...new Set(src.filter((s) => s.visibility === 'team').map((s) => Number(s.teamIdPrivate)))];
  if (!teams.length) return { visibility: 'public', teamIdPrivate: null };
  if (teams.length === 1 && Number.isFinite(teams[0]) && teams[0] > 0) return { visibility: 'team', teamIdPrivate: teams[0] };
  return { visibility: 'private', teamIdPrivate: null };
}

/** Fichier vidéo : mêmes règles d'accès que les Moments (worker/src/access.ts) ; best-of privé = dossier de l'auteur (clips/{uid}/) */
export function bestofKey(id: string, v: BestofVis, authorUid: string) {
  if (v.visibility === 'private') return `clips/${authorUid}/bestof/${id}.mp4`;
  return `moments/${v.visibility === 'team' ? `team-${v.teamIdPrivate}` : 'public'}/bestof/${id}.mp4`;
}

/** Rendu en attente ou en cours. Au-delà d'une heure (un rendu s'arrête à 40 min), il est perdu : on peut relancer */
export const rendering = (x: { status?: string; queuedAt?: unknown }, now = Date.now()) => {
  const q = x.queuedAt as { toMillis?: () => number } | number | null | undefined, at = typeof q === 'number' ? q : q?.toMillis?.() ?? 0;
  return (x.status === 'queued' || x.status === 'running') && !(at > 0 && now - at > 3600e3);
};

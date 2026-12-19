// Chaîne YouTube BeHoop : une seule chaîne pour tous, rangée par équipe et par saison.
// Seniors : vidéos et playlists publiques. Jeunes : non répertoriées (jamais publiques), après validation d'un responsable
// de l'équipe qui confirme l'accord des parents.

/** Saison de basket (août → juillet) d'une date AAAA-MM-JJ : « 2026-2027 » */
export function seasonOf(date: string, now = new Date()): string {
  const m = /^(\d{4})-(\d{2})/.exec(date ?? '');
  const y = m ? Number(m[1]) : now.getUTCFullYear(), mo = m ? Number(m[2]) : now.getUTCMonth() + 1;
  const s = mo >= 8 ? y : y - 1;
  return `${s}-${s + 1}`;
}
/** Nom de la playlist d'une équipe pour une saison (100 caractères au plus pour YouTube… on garde de la marge) */
export const playlistTitle = (team: string, season: string) => `${team.trim() || 'BeHoop'} — ${season}`.slice(0, 140);
/** Identifiant du registre ytPlaylists/{équipe}_{saison} */
export const playlistDocId = (teamId: number, season: string) => `${teamId}_${season}`;
/** Visibilité YouTube imposée par la catégorie (Jeunes : jamais publique) */
export const ytPrivacy = (youth: boolean): 'public' | 'unlisted' => (youth ? 'unlisted' : 'public');
/** Publication masquée qui doit aussi quitter YouTube (retrait par un parent, signalement, modération ; pas le simple retrait du fil par l'auteur) */
export const ytMustRemove = (p: { hidden?: boolean; hiddenReason?: string | null } | null) => !!p?.hidden && p.hiddenReason !== 'auteur';

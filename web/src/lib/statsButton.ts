// Où proposer la feuille de stats : seulement les matchs officiels belges (AWBB, Basketbal Vlaanderen — pas NBA, BNXT, Europe…)
// d'une équipe de mon Vestiaire (membre accepté) ou dont je suis coach / admin dans l'Espace Club. Jamais pour un compte enfant.
import { useSession } from './session';
import { useClubRoles } from '../club/roles';
import { dataSource } from './data';

export const statsSource = (gameId: number) => { const src = dataSource(gameId); return src === 'AWBB' || src === 'Basketbal Vlaanderen'; };

export function useStatsButton(g: { id: number; h: number; a: number } | null | undefined) {
  const s = useSession(), roles = useClubRoles();
  if (!g || !s.user || s.isChild || !statsSource(g.id)) return false;
  if (s.memberships.some((m) => m.status === 'accepted' && (m.teamId === g.h || m.teamId === g.a))) return true;
  return !!roles?.spaces.some((x) => (x.role === 'coach' || x.role === 'club_admin') && [g.h, g.a].some((tm) => (x.team_ids ?? []).includes(String(tm))));
}

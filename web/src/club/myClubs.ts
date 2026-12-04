// Mes clubs, mes rôles et mes équipes (coach, ma fiche, mes enfants) : utilisé par Messages et Vie du club.
import { useSession } from '../lib/session';
import { locale } from '../lib/i18n';
import { useAsync } from '../ui/kit';
import * as A from './api';
import { managedClub } from './ctx';

export const ADULT: A.Role[] = ['club_admin', 'coach', 'parent'];
export interface MyClub { id: string; name: string; roles: Set<A.Role>; coachTeams: Set<string>; teams: Set<string> }
/** « Prénom N. » */
export const short = (n?: string | null) => { const p = (n ?? '').trim().split(/\s+/).filter(Boolean); return p[0] ? `${p[0]}${p[1] ? ` ${p[1][0].toUpperCase()}.` : ''}` : ''; };
export const when = (x?: { toMillis?: () => number } | null) => {
  const m = x?.toMillis?.(); if (!m) return '';
  const d = new Date(m), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
};

export function useMyClubs() {
  const s = useSession();
  const uid = s.user?.uid;
  return useAsync(async () => {
    if (!uid) return [] as MyClub[];
    const [me, cards, kids] = await Promise.all([A.getMe(uid).catch(() => null), A.myPlayerCards(uid).catch(() => []), A.childrenOf(uid).catch(() => [])]);
    const m = new Map<string, MyClub>();
    const get = (id: string, name = '') => m.get(id) ?? m.set(id, { id, name, roles: new Set(), coachTeams: new Set(), teams: new Set() }).get(id)!;
    for (const sp of Object.values(A.spacesOf(me))) {
      if (!sp.club_id) continue;
      const c = get(String(sp.club_id), sp.club_name ?? ''); c.roles.add(sp.role); c.name ||= sp.club_name ?? '';
      if (sp.role === 'coach') for (const x of sp.team_ids ?? []) { c.coachTeams.add(String(x)); c.teams.add(String(x)); }
    }
    for (const p of [...cards, ...kids]) if (p.club_id) { const c = get(String(p.club_id)); if (p.team_id) c.teams.add(String(p.team_id)); }
    // Super admin : il agit comme admin du club qu'il gère dans l'Espace Club (les règles l'y autorisent)
    const mc = s.isAdmin ? managedClub() : '';
    if (mc) get(mc).roles.add('club_admin');
    return [...m.values()].filter((c) => c.roles.size);
  }, [uid, s.isAdmin]);
}

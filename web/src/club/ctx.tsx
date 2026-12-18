// Espace Club : qui je suis dans le club (rôle, équipes, joueurs liés), chargé une fois pour tout l'espace.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSession } from '../lib/session';
import { loadIndex, type Club, type Team } from '../lib/data';
import { AGES, type Age } from '../hoopcamp/types';
import * as A from './api';
import { api } from '../lib/api';
import { setPreviewFlag } from '../lib/preview';
import { t } from '../lib/i18n';
import { isDemoClub, demoClub } from '../lib/demoClub';

interface ClubCtx {
  loading: boolean;
  me: A.ClubUser | null;
  /** Invitation en attente pour mon e-mail (pas encore de compte club) */
  inv: A.Invitation | null;
  /** Fiche BeHoop du club (nom, logo, équipes) */
  club: Club | null;
  /** Mes joueurs : ma propre fiche (joueur) ou mes enfants (parent) */
  players: A.Player[];
  /** Équipes qui me concernent (coach : les siennes ; joueur/parent : celles des joueurs ; admin : toutes, les miennes d'abord) */
  teamIds: string[];
  /** Équipes que je coache dans ce club (un admin peut aussi être coach) */
  coachTeamIds: string[];
  /** Je gère tout le club (admin du club ou super admin) */
  isClubAdmin: boolean;
  /** Je peux gérer cette équipe (coach de l'équipe, admin du club) */
  canEdit: (teamId: string | null | undefined) => boolean;
  team: (id: string | null | undefined) => Team | undefined;
  clubName: (id: string) => string;
  reload: () => Promise<void>;
  /** Super admin : aperçu « Voir comme » en cours (lecture seule) */
  preview: Preview | null;
  setPreview: (p: Preview | null) => void;
  /** Super admin : choisir le club à gérer (null : revenir au choix du club) */
  manageClub: (id: string | null) => void;
}
/** Aperçu d'un rôle : coach d'une équipe, joueur ou parent d'une fiche joueur, admin du club */
export interface Preview { role: 'club_admin' | 'coach' | 'player' | 'parent'; team?: string; player?: string; label?: string }
const PREVIEW_KEY = 'espace-voir', MANAGE_KEY = 'espace-gerer';
/** Club que le super admin gère dans l'Espace Club (gardé sur l'appareil) */
export const managedClub = () => { try { return sessionStorage.getItem(MANAGE_KEY) ?? localStorage.getItem(MANAGE_KEY) ?? ''; } catch { return ''; } };
const readJson = <T,>(k: string): T | null => { try { return JSON.parse(sessionStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const Ctx = createContext<ClubCtx>(null as unknown as ClubCtx);
export const useClub = () => useContext(Ctx);

export function ClubProvider({ children }: { children: ReactNode }) {
  const s = useSession();
  const [preview, setPrev] = useState<Preview | null>(() => readJson<Preview>(PREVIEW_KEY));
  const [st, set] = useState<Omit<ClubCtx, 'reload' | 'team' | 'preview' | 'setPreview' | 'manageClub' | 'canEdit'>>({ loading: true, me: null, inv: null, club: null, players: [], teamIds: [], coachTeamIds: [], isClubAdmin: false, clubName: (id) => id });
  const load = useCallback(async () => {
    const u = s.user;
    if (!u) { set({ loading: false, me: null, inv: null, club: null, players: [], teamIds: [], coachTeamIds: [], isClubAdmin: false, clubName: (id) => id }); return; }
    const real = await A.getMe(u.uid).catch(() => null);
    // Super admin : toujours en mode « tous les clubs », séparé de ses rôles personnels (parent, joueur… qui sont dans le Vestiaire).
    // Il choisit le club à gérer (gardé sur l'appareil) ; club_id vide = écran de choix du club. Aucun rôle n'est ajouté à son compte.
    let manage = ''; try { manage = sessionStorage.getItem(MANAGE_KEY) ?? localStorage.getItem(MANAGE_KEY) ?? ''; } catch { /* */ }
    const pv = s.isAdmin && manage ? preview : null;
    let me: A.ClubUser | null = s.isAdmin ? { ...(real ?? {}), uid: u.uid, role: 'super_admin', club_id: manage, team_ids: [], children_player_ids: [], spaces: A.spacesOf(real) } as A.ClubUser : real;
    // Plusieurs rôles dans le même club (admin ET coach, coach ET parent…) : l'Espace Club réunit les rôles de gestion du club
    // actif (admin : tout le club ; coach : ses équipes, de tous ses espaces coach du club). Parent et joueur restent au Vestiaire.
    if (me && !s.isAdmin) {
      const here = Object.values(A.spacesOf(me)).filter((x) => x.club_id === me!.club_id);
      const adm = here.some((x) => x.role === 'club_admin'), coached = [...new Set(here.filter((x) => x.role === 'coach').flatMap((x) => x.team_ids ?? []))];
      if (adm || coached.length || here.some((x) => x.role === 'coach')) me = { ...me, role: adm ? 'club_admin' : 'coach', team_ids: coached } as A.ClubUser;
    }
    // Aperçu « Voir comme » : le club tel que le voit ce rôle (lecture seule)
    if (me && pv) me = { ...me, role: pv.role, team_ids: pv.role === 'coach' && pv.team ? [pv.team] : [], display_name: pv.label ?? '' } as A.ClubUser;
    // Invitation en attente (aussi pour un compte déjà dans un autre club : il pourra rejoindre ce club en plus)
    const pend = await A.pendingInvitation(u.email);
    const inv = pend && !A.spacesOf(me)[`${pend.club_id}~${pend.role}`] ? pend : null;
    const idx = await loadIndex().catch(() => null);
    const clubId = me?.club_id ?? inv?.club_id;
    const clubs = idx?.clubs ?? [];
    const club = isDemoClub(clubId) ? demoClub : clubId ? idx?.clubs.find((c) => String(c.id) === String(clubId)) ?? null : null;
    let players: A.Player[] = [];
    if (pv && (pv.role === 'player' || pv.role === 'parent')) { const p = pv.player ? await A.getPlayer(pv.player).catch(() => null) : null; players = p ? [p] : []; }
    else if (me?.role === 'player') players = (await A.myPlayerCards(u.uid).catch(() => [])).filter((p) => p.club_id === me.club_id);
    if (me?.role === 'parent') players = (await A.childrenOf(u.uid).catch(() => [])).filter((p) => p.club_id === me.club_id);
    // Super admin qui est aussi coach d'équipes de ce club (rôle ajouté dans Club › Membres) : il les gère comme un coach (observations…)
    const superCoach = [...new Set(Object.values(A.spacesOf(real)).filter((x) => x.role === 'coach' && String(x.club_id) === String(manage)).flatMap((x) => (x.team_ids ?? []).map(String)))];
    const coachTeamIds = me?.role === 'coach' || me?.role === 'club_admin' ? (me.team_ids ?? []).map(String) : me?.role === 'super_admin' ? superCoach : [];
    const isClubAdmin = me?.role === 'club_admin' || me?.role === 'super_admin';
    const teamIds = me?.role === 'coach' ? coachTeamIds
      : isClubAdmin ? [...new Set([...coachTeamIds, ...(club?.teams ?? []).map((t) => String(t.id))])]
        : [...new Set(players.map((p) => p.team_id).filter((x): x is string => !!x))];
    set({ loading: false, me, inv, club, players, teamIds, coachTeamIds, isClubAdmin, clubName: (id: string) => clubs.find((c) => String(c.id) === id)?.name ?? Object.values(A.spacesOf(me)).find((x) => x.club_id === id)?.club_name ?? id });
    // Liens Espace Club → Équipes BeHoop (coach = responsable, joueur/parent = membre), une fois par session
    if (me && !s.isAdmin) { const k = `club-sync-${u.uid}`; let done = false; try { done = !!sessionStorage.getItem(k); sessionStorage.setItem(k, '1'); } catch { /* */ }
      if (!done) api('/club/sync', {}).then(() => s.refresh()).catch(() => {}); }
  }, [s.user, s.isAdmin, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  // Lecture seule tant que l'aperçu est actif (et seulement dans l'Espace Club)
  useEffect(() => { setPreviewFlag(!!(s.isAdmin && preview), () => s.toast(t('Aperçu : rien n’est enregistré.'))); return () => setPreviewFlag(false); }, [s.isAdmin, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPreview = useCallback((p: Preview | null) => { try { if (p) sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(p)); else sessionStorage.removeItem(PREVIEW_KEY); } catch { /* */ } setPrev(p); }, []);
  const manageClub = useCallback((id: string | null) => {
    try { for (const st of [sessionStorage, localStorage]) { if (id) st.setItem(MANAGE_KEY, id); else st.removeItem(MANAGE_KEY); } sessionStorage.removeItem(PREVIEW_KEY); } catch { /* */ }
    setPrev(null); load();
  }, [load]);
  const team = useCallback((id: string | null | undefined) => (id ? st.club?.teams.find((t) => String(t.id) === String(id)) : undefined), [st.club]);
  const canEdit = useCallback((id: string | null | undefined) => !!id && (st.isClubAdmin ? st.teamIds.includes(String(id)) : st.coachTeamIds.includes(String(id))), [st.isClubAdmin, st.teamIds, st.coachTeamIds]);
  const v = useMemo(() => ({ ...st, reload: load, team, canEdit, preview: s.isAdmin ? preview : null, setPreview, manageClub }), [st, load, team, canEdit, preview, setPreview, manageClub, s.isAdmin]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

/** Catégorie d'âge Hoop Camp déduite de l'équipe (« U14 », « Minimes »…) ; seniors → U21 */
export function ageOfTeam(t?: Team): Age | null {
  if (!t) return null;
  const m = /\bU\s?(\d{1,2})\b/i.exec(`${t.cat} ${t.name}`);
  if (m) { const n = +m[1]; return (AGES.find((a) => +a.slice(1) >= n) ?? 'U21') as Age; }
  if (t.ag === 'seniors' || /senior|dame|heren|messieurs|r\d|p\d/i.test(`${t.cat} ${t.name}`)) return 'U21';
  return null;
}
export const ROLE_LABEL: Record<A.Role, string> = { super_admin: 'Administrateur BeHoop', club_admin: 'Admin du club', coach: 'Coach', player: 'Joueur', parent: 'Parent' };
/** Nom d'équipe lisible : « P1H JS Stambruges A » plutôt que « P1H A P1H JS Stambruges A » */
export const teamName = (tm?: Team) => (!tm ? '' : !tm.name || tm.name === tm.cat ? tm.cat : tm.name.includes(tm.cat) || tm.name.split(' ')[0] === tm.cat.split(' ')[0] ? tm.name : `${tm.cat} · ${tm.name}`);
export const playerName = (p: A.Player) => `${p.prenom}${p.nom ? ` ${p.nom}` : ''}`.trim() || '—';

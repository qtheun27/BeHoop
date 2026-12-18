// Saison, partie club (chargée à la demande) : « À faire » (convocations, cotisations, événements, exercices à valider,
// demandes d'accès), les tuiles du tableau de bord, et les pages Hoop Camp et Assist de mes joueurs.
import { useEffect, useState } from 'react';
import { t, tn } from '../lib/i18n';
import { Ico, type IconName } from '../ui/icons';
import { HoopCampCard } from './HoopCamp';
import { MyConvocations } from './Convoke';
import { MyClubEvents } from './ClubEvents';
import { MyFees } from './Fees';
import { useSession } from '../lib/session';
import { pendingOf } from './Validate';
import { watchDays, type Player } from './api';
import { watchDiscs, unread } from './talk';
import { addDays, today } from '../hoopcamp/engine';
import { AssistCard, AssistTip } from '../assist/Assist';
import { campContext } from '../assist/context';
import type { ClubRoles } from './roles';
import './space.css';

/** id : équipe choisie dans Saison ; club : son club ; mine : toutes mes équipes BeHoop (pour ne perdre aucun joueur) */
type Team = { id: number; club?: number; mine?: number[]; pending: number; members?: number; onMembers: () => void };

/** Joueurs de l'équipe choisie (ma fiche, mes enfants). Ceux d'une équipe que je n'ai pas dans BeHoop restent visibles partout. */
export function scopePlayers(players: Player[], team?: Team) {
  if (!team) return players;
  const mine = new Set((team.mine ?? []).map(String));
  return players.filter((p) => String(p.team_id ?? '') === String(team.id) || !mine.has(String(p.team_id ?? '')));
}

export default function SeasonClub({ part, roles, team }: { part: 'todo' | 'tiles' | 'camp' | 'assist'; roles: ClubRoles | null; team?: Team }) {
  const players = scopePlayers(roles?.players ?? [], team);
  if (part === 'camp') return <>{players.map((p) => <CampBlock key={p.id} p={p} />)}</>;
  if (part === 'assist') return <AssistList players={players} />;
  if (part === 'todo') return <Todo players={players} team={team} />;
  return <Tiles roles={roles} players={players} team={team} />;
}

/** Parent d'un de ces joueurs (adulte du club) */
const useAdult = (players: Player[]) => { const s = useSession(); return !!s.user && players.some((p) => p.parent_uids?.includes(s.user!.uid)); };
/** Parent qui valide les exercices de son enfant (enfant sans compte à lui) */
const validates = (p: Player) => !!p.parent_uids.length && !p.account_uid;

/** Ce qui attend une réponse : n'apparaît que s'il y a quelque chose (le titre se cache tout seul sinon, voir .todo) */
function Todo({ players, team }: { players: Player[]; team?: Team }) {
  const s = useSession();
  return (
    <section className="todo">
      <div className="todo-title"><Ico n="bell" />{t('À faire')}</div>
      {team && team.pending > 0 && <button className="row-card inbox-link todo-item" onClick={team.onMembers}>
        <Ico n="userAdd" /><span className="grow"><b>{tn(team.pending, '{n} demande d’accès à valider', '{n} demandes d’accès à valider')}</b><small>{t('Des parents ou joueurs veulent rejoindre l’équipe')}</small></span><span className="chev">›</span></button>}
      {players.filter((p) => validates(p) && p.parent_uids.includes(s.user?.uid ?? '')).map((p) => <PendingCamp key={p.id} p={p} />)}
      {players.length > 0 && <>
        <MyConvocations players={players} />
        <MyFees players={players} />
        <MyClubEvents clubs={[...new Set(players.map((p) => String(p.club_id ?? '')).filter(Boolean))]} teams={[...new Set(players.map((p) => String(p.team_id ?? '')).filter(Boolean))]} />
      </>}
    </section>
  );
}
function usePending(pid: string) {
  const [n, setN] = useState(0);
  useEffect(() => watchDays(pid, addDays(today(), -21), (d) => setN(pendingOf(d))), [pid]);
  return n;
}
function PendingCamp({ p }: { p: Player }) {
  const n = usePending(p.id);
  if (!n) return null;
  return (
    <a className="row-card inbox-link todo-item" href={`#/camp/valider/${p.id}`}>
      <Ico n="checkCircle" /><span className="grow"><b>{tn(n, '{n} exercice à valider', '{n} exercices à valider')}</b><small>{t('Hoop Camp de {n}', { n: p.prenom })}</small></span><span className="chev">›</span></a>
  );
}

type Tile = { k: string; ic: IconName; label: string; sub: string; href?: string; onClick?: () => void; badge?: number; tone?: string };
/** Tuiles du tableau de bord : chacune ouvre sa page */
function Tiles({ roles, players, team }: { roles: ClubRoles | null; players: Player[]; team?: Team }) {
  const s = useSession();
  // Espace Club : sur l'équipe choisie, seulement si j'y suis coach (ou admin de son club) ; ailleurs, dès que je gère quelque part
  const coachHere = !team || s.isAdmin || !!roles?.spaces.some((x) => (x.role === 'coach' && (x.team_ids ?? []).map(String).includes(String(team.id)))
    || ((x.role === 'club_admin' || x.role === 'super_admin') && String(x.club_id) === String(team.club ?? '')));
  const adult = useAdult(players);
  const [msgs, setMsgs] = useState(0);
  useEffect(() => (s.user && adult ? watchDiscs(s.user.uid, (l) => setMsgs(l.filter((d) => unread(d, s.user!.uid)).length)) : undefined), [s.user?.uid, adult]);
  const camp = useCampPending(players.filter((p) => validates(p) && p.parent_uids.includes(s.user?.uid ?? '')));
  const has = players.length > 0;
  const tiles: Tile[] = [
    { k: 'matchs', ic: 'calendar', label: t('Matchs'), sub: t('Calendrier et résultats'), href: team ? `#/matchs/calendrier/${team.id}` : '#/matchs/calendrier' },
    ...(has ? [{ k: 'msg', ic: 'comment' as IconName, label: t('Messages'), sub: adult ? t('Annonces et discussions') : t('Annonces du club'), href: '#/messages', badge: msgs }] : []),
    ...(has ? [{ k: 'camp', ic: 'stopwatch' as IconName, label: 'Hoop Camp', sub: t('Exercices et progrès'), href: team ? `#/matchs/camp/${team.id}` : '#/matchs/camp', badge: camp }] : []),
    ...(has ? [{ k: 'pb', ic: 'playbook' as IconName, label: 'Playbook', sub: t('Systèmes du coach'), href: '#/camp/playbook' }] : []),
    ...(has ? [{ k: 'assist', ic: 'sparkles' as IconName, label: 'Assist', sub: t('Conseils pour progresser'), href: team ? `#/matchs/assist/${team.id}` : '#/matchs/assist' }] : []),
    ...(team ? [{ k: 'stats', ic: 'stats' as IconName, label: t('Stats'), sub: t('Stats de la saison'), href: `#/stats-saison/${team.id}` }] : []),
    ...(team ? [{ k: 'members', ic: 'users' as IconName, label: t('Membres'), sub: team.members ? tn(team.members, '{n} membre', '{n} membres') : t('L’équipe'), onClick: team.onMembers, badge: team.pending }] : []),
    ...(has ? [{ k: 'life', ic: 'folder' as IconName, label: t('Vie du club'), sub: t('Bénévoles et documents'), href: '#/club-vie' }] : []),
    ...((roles?.manage && coachHere) || roles?.invited ? [{ k: 'space', ic: 'bolt' as IconName, label: t('Espace Club'), sub: t('Ton espace coach'), href: '#/espace', tone: 'club' }] : []),
  ];
  // Fan sans équipe ni joueur : la liste des matchs suit juste en dessous, pas besoin de tuiles
  if (!team && tiles.length < 2) return null;
  return (
    <nav className="tiles" aria-label={t('Ma saison')}>
      {tiles.map((x) => {
        const inner = <><span className="tile-ic" aria-hidden><Ico n={x.ic} /></span><b>{x.label}</b><small>{x.sub}</small>
          {!!x.badge && <span className="tile-badge" aria-label={tn(x.badge, '{n} nouveau', '{n} nouveaux')}>{x.badge > 9 ? '9+' : x.badge}</span>}</>;
        return x.href ? <a key={x.k} className={`tile ${x.tone ?? ''}`} href={x.href}>{inner}</a>
          : <button key={x.k} className={`tile ${x.tone ?? ''}`} onClick={x.onClick}>{inner}</button>;
      })}
    </nav>
  );
}
function useCampPending(list: Player[]) {
  const [m, setM] = useState<Record<string, number>>({});
  const ids = list.map((p) => p.id).join();
  useEffect(() => {
    const offs = list.map((p) => watchDays(p.id, addDays(today(), -21), (d) => setM((x) => ({ ...x, [p.id]: pendingOf(d) }))));
    return () => offs.forEach((o) => o?.());
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  return Object.values(m).reduce((a, b) => a + b, 0);
}

function CampBlock({ p }: { p: Player }) {
  const parent = validates(p);
  const n = usePending(p.id);
  return (
    <section className="child">
      {parent && <div className="child-head"><b>{p.prenom}</b>{n > 0 && <a className="pill-pend big" href={`#/camp/valider/${p.id}`}>{tn(n, '{n} exercice à valider', '{n} exercices à valider')} ›</a>}</div>}
      <HoopCampCard p={p} viewer={parent ? 'parent' : 'player'} />
    </section>
  );
}

/** Assist : parent = discussion pour accompagner son enfant ; joueur = un conseil tout fait */
function AssistList({ players }: { players: Player[] }) {
  const s = useSession();
  const mine = players.filter((p) => !!s.user && p.parent_uids.includes(s.user.uid));
  const self = players.some((p) => p.account_uid === s.user?.uid);
  return (
    <>
      {mine.map((p) => <section key={p.id} className="child">
        {mine.length > 1 && <div className="child-head"><b>{p.prenom}</b></div>}
        <AssistCard mode="camp" pid={p.id} sub={t('Des idées pour accompagner {n} dans ses progrès.', { n: p.prenom })} context={() => campContext(p)} />
      </section>)}
      {self && <AssistTip />}
    </>
  );
}

// Onglet « Saison » : le tableau de bord de ma saison, adapté à chacun (fan, joueur, parent, coach).
// En haut : pour qui (équipe de mon enfant, mon équipe, ou « Mes clubs »), le prochain rendez-vous et ce qui attend une action.
// Ensuite des tuiles, chacune ouvre sa page (avec retour) : plus besoin de descendre tout en bas pour trouver Hoop Camp ou le Playbook.
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { loadClub, teamIndex, teamLabel, isPlayed, type Game } from '../lib/data';
import { Screen, Empty, Skeleton, Disc, Sheet, useAsync } from '../ui/kit';
import { CalendarButton } from '../ui/CalendarButton';
import { MoreActions } from '../ui/MoreActions';
import { FollowStories } from '../ui/Follows';
import { MembersList, RELATION_FR } from './Explore';
import { Matches } from './Matches';
import { LiveScoreSheet, useLive } from './Live';
import { CarpoolSheet, CarpoolBadge } from './Carpool';
import { frDate, mapsUrl, store } from '../lib/util';
import { qs } from '../lib/router';
import { t } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { useClubRoles, type ClubRoles } from '../club/roles';
import { useStatsButton } from '../lib/statsButton';
// Partie « club » (convocations, cotisations, Hoop Camp, messages…) : chargée à la demande
const SeasonClub = lazy(() => import('../club/SeasonClub'));

export function Season({ sub, arg }: { sub?: string; arg?: string }) {
  const s = useSession();
  if (!s.user) return <Screen title={t('Saison')}><Empty ill="calendar" title={t('Ta saison')} text={t('Connecte-toi pour retrouver tes matchs, ton équipe et ton club au même endroit.')} action={<button className="btn" onClick={() => s.requireAuth()}>{t('Se connecter')}</button>} /></Screen>;
  // Lien d'une notification (#/matchs?g=…&car=1) : directement le match dans le calendrier
  if (sub === 'calendrier' || qs().get('g')) return <Matches teamId={arg ? +arg : undefined} />;
  if (sub === 'camp' || sub === 'assist') return <ClubPage part={sub} team={arg ? +arg : undefined} />;
  return <SeasonHome />;
}

/** Hoop Camp et Assist de mes joueurs (ma fiche, mes enfants) */
function ClubPage({ part, team }: { part: 'camp' | 'assist'; team?: number }) {
  const s = useSession();
  const roles = useClubRoles();
  const scope = team ? { id: team, mine: s.memberships.map((m) => m.teamId), pending: 0, onMembers: () => {} } : undefined;
  return (
    <Screen narrow title={part === 'camp' ? 'Hoop Camp' : 'Assist'} back="matchs">
      {!roles ? <Skeleton h={120} n={2} /> : !roles.players.length ? <Empty ill={part === "camp" ? "stopwatch" : "sparkles"} title={t('Rien ici pour l’instant')} text={t('Hoop Camp et Assist arrivent quand ton club t’ajoute (ou ajoute ton enfant) dans son équipe.')} />
        : <Suspense fallback={<Skeleton h={120} n={2} />}><SeasonClub part={part} roles={roles} team={scope} /></Suspense>}
    </Screen>
  );
}

function SeasonHome() {
  const s = useSession();
  const roles = useClubRoles();
  const idx = useAsync(teamIndex, []);
  const mine = s.memberships;
  const hasClubs = s.followedTeams.length > 0 || s.followedClubs.length > 0;
  // 0 = « Mes clubs » ; sinon l'équipe choisie (gardée d'une visite à l'autre)
  const [sel, setSel] = useState<number | undefined>(() => store.get<number | undefined>('behoop.equipe', undefined));
  const current = sel === 0 ? null : mine.find((m) => m.teamId === sel) ?? mine.find((m) => m.status === 'accepted') ?? mine[0] ?? null;
  const pick = (v: number) => { setSel(v); store.set('behoop.equipe', v); };
  const name = (m: D.Membership) => {
    const e = idx.data?.get(m.teamId);
    const team = e ? teamLabel(e.team) : `${t('Équipe')} ${m.teamId}`;
    return m.child ? `${m.child} · ${team}` : e ? `${e.club.short} · ${team}` : team;
  };
  const choices = mine.length + (hasClubs ? 1 : 0);
  // La puce choisie reste visible (plusieurs équipes : la rangée défile)
  useEffect(() => { document.querySelector('.season-pick .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [current?.teamId, choices]);
  return (
    <Screen narrow title={t('Saison')}>
      {choices > 1 && <div className="chips season-pick" role="tablist" aria-label={t('Pour qui ?')}>
        {mine.map((m) => <button key={m.teamId} role="tab" aria-selected={current?.teamId === m.teamId} className={`chip${current?.teamId === m.teamId ? ' on' : ''}`} onClick={() => pick(m.teamId)}>{name(m)}</button>)}
        {hasClubs && <button role="tab" aria-selected={!current} className={`chip${!current ? ' on' : ''}`} onClick={() => pick(0)}><Ico n="star" />{t('Mes clubs')}</button>}
      </div>}
      {current ? (current.status === 'accepted' ? <TeamHome key={current.teamId} m={current} roles={roles} chips={choices > 1} />
        : <Empty ill="hourglass" title={t('Demande envoyée : {name}', { name: name(current) })} text={t('Un responsable de l\'équipe doit valider ta demande. Tu recevras une notification.')} />)
        : <ClubsHome roles={roles} member={mine.length > 0} hasClubs={hasClubs} />}
    </Screen>
  );
}

/** « Mes clubs » : les matchs de tout ce que je suis (aujourd'hui, cette semaine, résultats), filtrables par club */
function ClubsHome({ roles, member, hasClubs }: { roles: ClubRoles | null; member: boolean; hasClubs: boolean }) {
  // Membre d'une équipe : sa partie club est dans la vue de l'équipe ; ici, seulement les matchs de ses clubs
  const club = !member && !!roles && (roles.players.length > 0 || roles.manage || roles.invited);
  return (
    <>
      {club && <Suspense fallback={null}><SeasonClub part="todo" roles={roles!} /><SeasonClub part="tiles" roles={roles!} /></Suspense>}
      {!member && <a className="row-card inbox-link" href="#/explorer">
        <Ico n="userAdd" /><span className="grow"><b>{t('Rejoindre une équipe')}</b><small>{t('Ton équipe ou celle de ton enfant : ouvre sa fiche et touche « Rejoindre ».')}</small></span><span className="chev">›</span></a>}
      {hasClubs ? <>
        <FollowStories />
        <Matches embed />
      </> : <Empty ill="star" title={t('Suis tes clubs')} text={t('Leurs matchs, résultats et nouvelles arrivent ici.')} action={<a className="btn" href="#/explorer">{t('Explorer')}</a>} />}
    </>
  );
}

/** Mon équipe (ou celle de mon enfant) : prochain rendez-vous, à faire, tuiles */
function TeamHome({ m, roles, chips }: { m: D.Membership; roles: ClubRoles | null; chips: boolean }) {
  const s = useSession();
  const data = useAsync(async () => {
    const e = (await teamIndex()).get(m.teamId); if (!e) throw new Error(t('Équipe introuvable'));
    const c = await loadClub(e.club.id);
    return { ...e, games: c.games.filter((g) => g.h === m.teamId || g.a === m.teamId) };
  }, [m.teamId]);
  const resp = m.role === 'responsable';
  const members = useAsync(() => D.teamMembersList(m.teamId), [m.teamId]);
  const [sheet, setSheet] = useState<null | { kind: 'car' | 'live' | 'members'; g?: Game }>(null);
  const today = new Date().toISOString().slice(0, 10);
  const next = useMemo(() => (data.data?.games ?? []).filter((g) => g.d >= today && !isPlayed(g))[0], [data.data, today]);
  const last = useMemo(() => (data.data?.games ?? []).filter(isPlayed).slice(-1)[0], [data.data]);
  if (data.error) return <Empty ill="alert" title={data.error} />;
  if (!data.data) return <Skeleton h={120} n={3} />;
  const { team, club } = data.data;
  const acc = (members.data ?? []).filter((x) => x.status === 'accepted');
  const pending = resp ? (members.data ?? []).filter((x) => x.status === 'pending').length : 0;
  const youth = team.ag === 'jeunes' ? team.id : null;
  const scope = { id: team.id, club: club.id, mine: s.memberships.map((x) => x.teamId), pending, onMembers: () => setSheet({ kind: 'members' }) };
  return (
    <>
      {!chips && <a className="hstack team-head" href={`#/equipe/${team.id}`}>
        <Disc src={club.logo} name={club.name} size={48} ring={club.c1} />
        <div className="grow"><div style={{ fontWeight: 800, fontSize: 18 }}>{teamLabel(team)}</div><div className="muted ellipsis">{club.name}</div></div>
        <span className="pill">{[m.relation ? t(RELATION_FR[m.relation]) : null, resp ? t('Responsable') : !m.relation ? t('Membre') : null].filter(Boolean).join(' · ')}</span>
      </a>}

      <div className="group-title"><Ico n="calendar" />{t('Prochain rendez-vous')}</div>
      {next ? <NextGame g={next} teamId={team.id} youth={youth} onCar={() => setSheet({ kind: 'car', g: next })} onLive={() => setSheet({ kind: 'live', g: next })} />
        : <div className="group"><div className="row muted">{t('Aucun match programmé.')}</div></div>}

      <Suspense fallback={<Skeleton h={96} />}>
        <SeasonClub part="todo" roles={roles} team={scope} />
        <SeasonClub part="tiles" roles={roles} team={{ ...scope, members: acc.length }} />
      </Suspense>

      {last && <a className="row group last-result" href={`#/matchs/calendrier/${team.id}?r=1`}>
        <div className="grow"><div className="sub">{t('Dernier résultat')} · {frDate(last.d, { day: 'numeric', month: 'short' })}</div>
          <div style={{ fontWeight: 600 }}>{last.hn} {last.hs} – {last.as} {last.an}</div></div><span className="chev">›</span></a>}

      {sheet?.kind === 'car' && sheet.g && <CarpoolSheet g={sheet.g} youthTeam={youth} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'live' && sheet.g && <LiveScoreSheet g={sheet.g} home={sheet.g.hn} away={sheet.g.an} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'members' && <Sheet title={t('Membres de l\'équipe')} onClose={() => setSheet(null)}>
        {resp ? <MembersList teamId={team.id} members={members.data ?? []} reload={members.reload} me={s.user!.uid} />
          : <div className="group">{acc.map((x) => <div key={x.uid} className="row"><div className="grow">{x.displayName} {x.relation && <span className="muted">· {t(RELATION_FR[x.relation])}</span>}</div>{x.role === 'responsable' && <span className="pill">{t('Responsable')}</span>}</div>)}</div>}
      </Sheet>}
    </>
  );
}

function NextGame({ g, teamId, youth, onCar, onLive }: { g: Game; teamId: number; youth: number | null; onCar: () => void; onLive: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const live = useLive(g.d === today ? g.id : null);
  const home = g.h === teamId;
  const kid = useSession().isChild;
  const statsOk = useStatsButton(g);
  return (
    <div className="card next-card">
      <div className="hstack" style={{ justifyContent: 'space-between' }}>
        <span className="muted" style={{ fontSize: 14 }}>{frDate(g.d)} · {g.t}</span>
        <span className="pill">{home ? t('Domicile') : t('Extérieur')}</span>
      </div>
      <div style={{ fontWeight: 700, fontSize: 18, marginTop: 6 }}>{home ? `vs ${g.an}` : `@ ${g.hn}`}</div>
      {live?.status === 'live' && <div className="pill live" style={{ marginTop: 6 }}><Ico n="live" />{live.home} – {live.away} · Q{live.quarter}</div>}
      {g.v && <a className="muted venue-link one-line" style={{ marginTop: 4 }} href={mapsUrl(`${g.v} ${g.adr}`, g.lat, g.lng)} target="_blank" rel="noopener"><Ico n="pin" /> {g.v}{g.adr ? ` — ${g.adr}` : ''}</a>}
      <div className="hstack" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {g.d === today && !kid && <button className="btn small" onClick={onLive}>{t('Score en direct')}</button>}
        {!home && !kid && <button className="btn small" onClick={onCar}><Ico n="car" />{t('Covoiturage')}</button>}
        {!home && !kid && <CarpoolBadge g={g} youthTeam={youth} />}
        {statsOk && <a className="btn small secondary" href={`#/stats/${g.s}/${g.id}`}><Ico n="stats" />{t('Feuille de stats')}</a>}
        <MoreActions>
          {g.v && <a className="btn small secondary" href={mapsUrl(`${g.v} ${g.adr}`, g.lat, g.lng)} target="_blank" rel="noopener">{t('Itinéraire')}</a>}
          <CalendarButton teamId={teamId} label={t('Calendrier')} compact />
        </MoreActions>
      </div>
    </div>
  );
}

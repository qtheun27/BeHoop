// Onglet « Équipes » : les équipes dont je fais partie (que je gère, de mon enfant, où je joue) — pas les équipes suivies.
// Tout l'essentiel au même endroit : prochain match, covoiturage, fil de l'équipe (privé compris), galerie, vidéos, membres.
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { mediaUrl, ensureMediaCookie } from '../lib/api';
import { loadClub, teamIndex, teamLabel, isPlayed, type Game } from '../lib/data';
import { Screen, Empty, Skeleton, Disc, Sheet, useAsync } from '../ui/kit';
import { CalendarButton } from '../ui/CalendarButton';
import { MoreActions } from '../ui/MoreActions';
import { PostCard } from './Feed';
import { MembersList, RELATION_FR } from './Explore';
import { LiveScoreSheet, useLive } from './Live';
import { CarpoolSheet, CarpoolBadge } from './Carpool';
import { frDate, mapsUrl, store } from '../lib/util';
import { t, tn } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { useClubRoles } from '../club/roles';
import { useStatsButton } from '../lib/statsButton';
// Hoop Camp (bibliothèque d'exercices) chargé seulement pour les joueurs et les parents
const VestiaireCamp = lazy(() => import('../club/VestiaireCamp'));

export function MyTeams({ id }: { id?: number }) {
  const s = useSession();
  const idx = useAsync(teamIndex, []);
  const mine = s.memberships;
  const [sel, setSel] = useState<number | undefined>(() => id ?? store.get<number | undefined>('behoop.equipe', undefined));
  const current = mine.find((m) => m.teamId === sel) ?? mine.find((m) => m.status === 'accepted') ?? mine[0];
  useEffect(() => { if (current) store.set('behoop.equipe', current.teamId); }, [current?.teamId]); // eslint-disable-line

  if (!s.user) return (
    <Screen title={t('Vestiaire')}><Empty ill="users" title={t('L\'espace de ton équipe')} text={t('Connecte-toi pour retrouver l\'équipe que tu gères, celle de ton enfant ou celle où tu joues : matchs, covoiturage, photos et vidéos.')}
      action={<button className="btn" onClick={() => s.requireAuth()}>{t('Se connecter')}</button>} /></Screen>);
  if (!mine.length) return (
    <Screen title={t('Vestiaire')}><VestiaireTop /><Favorites /><Empty ill="users" title={t('Tu ne fais encore partie d\'aucune équipe')} text={t('Ouvre la fiche de l\'équipe de ton enfant (ou celle que tu coaches) et touche « Rejoindre ». Un responsable validera ta demande.')}
      action={<a className="btn" href="#/explorer">{t('Trouver mon équipe')}</a>} /></Screen>);
  const name = (tid: number) => { const e = idx.data?.get(tid); return e ? `${e.club.short} · ${teamLabel(e.team)}` : `${t('Équipe')} ${tid}`; };
  return (
    <Screen narrow title={t('Vestiaire')}>
      <VestiaireTop part="top" />
      {mine.length > 1 && <div className="chips">{mine.map((m) => (
        <button key={m.teamId} className={`chip${current?.teamId === m.teamId ? ' on' : ''}`} onClick={() => setSel(m.teamId)}>{name(m.teamId)}</button>))}</div>}
      {current && (current.status === 'accepted' ? <TeamSpace key={current.teamId} m={current} /> : (
        <Empty ill="hourglass" title={t('Demande envoyée : {name}', { name: name(current.teamId) })} text={t('Un responsable de l\'équipe doit valider ta demande. Tu recevras une notification.')} />))}
      <VestiaireTop part="camp" />
    </Screen>
  );
}

function TeamSpace({ m }: { m: D.Membership }) {
  const s = useSession();
  const data = useAsync(async () => {
    const e = (await teamIndex()).get(m.teamId); if (!e) throw new Error(t('Équipe introuvable'));
    const c = await loadClub(e.club.id);
    await ensureMediaCookie();
    const posts = await D.postsForTeam(m.teamId, true);
    return { ...e, games: c.games.filter((g) => g.h === m.teamId || g.a === m.teamId), posts };
  }, [m.teamId]);
  const [sheet, setSheet] = useState<null | { kind: 'car' | 'live' | 'members'; g?: Game }>(null);
  const members = useAsync(() => D.teamMembersList(m.teamId), [m.teamId]);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = useMemo(() => (data.data?.games ?? []).filter((g) => g.d >= today && !isPlayed(g)).slice(0, 3), [data.data, today]);
  const last = useMemo(() => (data.data?.games ?? []).filter(isPlayed).slice(-1)[0], [data.data]);
  if (!data.data) return <Skeleton h={120} n={3} />;
  const { team, club, posts } = data.data;
  const resp = m.role === 'responsable';
  const photos = posts.filter((p) => p.type === 'photo' && !p.hidden).flatMap((p) => (p.payload.photos as { key: string }[]).map((ph) => ({ key: ph.key, post: p.id }))).slice(0, 12);
  const videos = posts.filter((p) => (p.type === 'video' || p.type === 'moment') && !p.hidden);
  const acc = (members.data ?? []).filter((x) => x.status === 'accepted');
  const pending = (members.data ?? []).filter((x) => x.status === 'pending');
  return (
    <>
      <a className="hstack" href={`#/equipe/${team.id}`} style={{ color: 'inherit', marginBottom: 18 }}>
        <Disc src={club.logo} name={club.name} size={60} ring={club.c1} />
        <div style={{ flex: 1 }}><div style={{ fontWeight: 800, fontSize: 19 }}>{teamLabel(team)}</div><div className="muted">{club.name}</div></div>
        <span className="pill">{[m.relation ? t(RELATION_FR[m.relation]) : null, resp ? t('Responsable') : !m.relation ? t('Membre') : null].filter(Boolean).join(' · ')}</span>
      </a>

      <div className="group-title">{t('Prochains matchs')}</div>
      {upcoming.length === 0 ? <div className="group"><div className="row muted">{t('Aucun match programmé.')}</div></div> : upcoming.map((g, i) => (
        <NextGame key={g.id} g={g} teamId={team.id} youth={team.ag === 'jeunes' ? team.id : null} big={i === 0} onCar={() => setSheet({ kind: 'car', g })} onLive={() => setSheet({ kind: 'live', g })} />))}
      {last && <a className="row group" href={`#/equipe/${team.id}`} style={{ color: 'inherit' }}>
        <div className="grow"><div className="sub">{t('Dernier résultat')} · {frDate(last.d, { day: 'numeric', month: 'short' })}</div>
          <div style={{ fontWeight: 600 }}>{last.hn} {last.hs} – {last.as} {last.an}</div></div><span className="chev">›</span></a>}

      {videos.length > 0 && <>
        <div className="group-title"><><Ico n="video" />{t('Vidéos de match')}</></div>
        <div className="group">{videos.slice(0, 5).map((p) => (
          <a key={p.id} className="row" href={p.type === 'video' ? `#/video/${p.payload.matchVideoId}` : `#/video/${p.payload.matchVideoId}/m-${p.payload.momentId}`} style={{ color: 'inherit' }}>
            <div className="thumb" style={{ width: 72, aspectRatio: '16/9', backgroundImage: p.payload.posterKey ? `url(${mediaUrl(p.payload.posterKey)})` : undefined }} />
            <div className="grow ellipsis">{p.type === 'moment' && <Ico n="bolt" style={{ marginRight: 4 }} />}{p.payload.title}<div className="sub">{p.payload.score}</div></div><span className="chev">›</span></a>))}</div>
      </>}

      {photos.length > 0 && <>
        <div className="group-title"><><Ico n="image" />{t('Galerie')}</></div>
        <div className="grid3" style={{ marginBottom: 22 }}>{photos.map((ph, i) => (
          <a key={i} className="thumb" href={`#/post/${ph.post}`} style={{ backgroundImage: `url(${mediaUrl(ph.key)})` }} aria-label={t('Voir la photo')} />))}</div>
      </>}

      <a className="row group" style={{ color: 'inherit' }} href={`#/stats-saison/${team.id}`}><Ico n="stats" size={20} style={{ color: 'var(--accent)' }} />
        <div className="grow"><b>{t('Stats de la saison')}</b><div className="sub">{resp ? t('Toute l’équipe') : t('Tes stats ou celles de ton enfant')}</div></div><span className="chev">›</span></a>

      <div className="group-title"><><Ico n="users" />{t('Membres')}</></div>
      <button className="row group" onClick={() => setSheet({ kind: 'members' })}>
        <div className="grow">{tn(acc.length, '{n} membre', '{n} membres')}{resp && pending.length > 0 && <span className="pill live" style={{ marginLeft: 8 }}>{tn(pending.length, '{n} demande', '{n} demandes')}</span>}</div>
        <span className="chev">›</span></button>

      <div className="hstack" style={{ justifyContent: 'space-between', margin: '6px 4px 8px' }}>
        <div className="group-title" style={{ margin: 0 }}>{t('Fil de l\'équipe')}</div>
        <a href="#/publier?photo=1" style={{ fontWeight: 600, fontSize: 15 }}>{t('＋ Publier')}</a>
      </div>
      {posts.length === 0 ? <Empty ill="ball" title={t('Rien pour l\'instant')} text={t('Les résultats, photos et vidéos de l\'équipe apparaîtront ici.')} /> : posts.slice(0, 10).map((p) => <PostCard key={p.id} post={p} />)}

      {sheet?.kind === 'car' && sheet.g && <CarpoolSheet g={sheet.g} youthTeam={team.ag === 'jeunes' ? team.id : null} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'live' && sheet.g && <LiveScoreSheet g={sheet.g} home={sheet.g.hn} away={sheet.g.an} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'members' && <Sheet title={t('Membres de l\'équipe')} onClose={() => setSheet(null)}>
        {resp ? <MembersList teamId={team.id} members={members.data ?? []} reload={members.reload} me={s.user!.uid} />
          : <div className="group">{acc.map((x) => <div key={x.uid} className="row"><div className="grow">{x.displayName} {x.relation && <span className="muted">· {t(RELATION_FR[x.relation])}</span>}</div>{x.role === 'responsable' && <span className="pill">{t('Responsable')}</span>}</div>)}</div>}
      </Sheet>}
    </>
  );
}

function NextGame({ g, teamId, youth, big, onCar, onLive }: { g: Game; teamId: number; youth: number | null; big: boolean; onCar: () => void; onLive: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const live = useLive(g.d === today ? g.id : null);
  const home = g.h === teamId;
  const kid = useSession().isChild;
  const statsOk = useStatsButton(g);
  return (
    <div className="card" style={{ padding: big ? 16 : 12 }}>
      <div className="hstack" style={{ justifyContent: 'space-between' }}>
        <span className="muted" style={{ fontSize: 14 }}>{frDate(g.d)} · {g.t}</span>
        <span className="pill">{home ? t('Domicile') : t('Extérieur')}</span>
      </div>
      <div style={{ fontWeight: 700, fontSize: big ? 18 : 16, marginTop: 6 }}>{home ? `vs ${g.an}` : `@ ${g.hn}`}</div>
      {live?.status === 'live' && <div className="pill live" style={{ marginTop: 6 }}><Ico n="live" />{live.home} – {live.away} · Q{live.quarter}</div>}
      {big && g.v && <a className="muted venue-link" style={{ marginTop: 4 }} href={mapsUrl(`${g.v} ${g.adr}`, g.lat, g.lng)} target="_blank" rel="noopener"><Ico n="pin" /> {g.v}{g.adr ? ` — ${g.adr}` : ''}</a>}
      <div className="hstack" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {g.d === today && !kid && <button className="btn small" onClick={onLive}>{t('Score en direct')}</button>}
        {!home && !kid && <button className="btn small" onClick={onCar}><><Ico n="car" />{t('Covoiturage')}</></button>}
        {!home && !kid && <CarpoolBadge g={g} youthTeam={youth} />}
        {statsOk && <a className="btn small secondary" href={`#/stats/${g.s}/${g.id}`}><Ico n="stats" />{t('Feuille de stats')}</a>}
        {big && <MoreActions>
          {g.v && <a className="btn small secondary" href={mapsUrl(`${g.v} ${g.adr}`, g.lat, g.lng)} target="_blank" rel="noopener">{t('Itinéraire')}</a>}
          <CalendarButton teamId={teamId} label={t('Calendrier')} compact />
        </MoreActions>}
      </div>
    </div>
  );
}

/** Haut du Vestiaire : Hoop Camp de mes joueurs (ma fiche, mes enfants) et, pour les coachs et admins, l'accès à l'Espace Club */
function VestiaireTop({ part }: { part?: 'top' | 'camp' }) {
  const roles = useClubRoles();
  if (!roles) return null;
  return (
    <>
      {roles.manage && part !== 'camp' && <SpaceEntry />}
      {roles.players.length > 0 && <Suspense fallback={null}><VestiaireCamp players={roles.players} part={part} /></Suspense>}
    </>
  );
}
/** Fan sans équipe : ses favoris (clubs et équipes suivis) */
function Favorites() {
  const s = useSession();
  const idx = useAsync(teamIndex, []);
  if (!s.followedClubs.length && !s.followedTeams.length) return null;
  const clubs = [...new Map([...(idx.data?.values() ?? [])].map((e) => [e.club.id, e.club])).values()].filter((c) => s.followedClubs.includes(c.id));
  return (
    <section className="mt">
      <h3 className="group-title">{t('Mes favoris')}</h3>
      <div className="group">
        {clubs.map((c) => <a key={c.id} className="row" href={`#/club/${c.id}`}><Disc src={c.logo} name={c.name} size={36} /><div className="grow">{c.name}</div><span className="chev">›</span></a>)}
        {s.followedTeams.filter((id) => !clubs.some((c) => c.id === idx.data?.get(id)?.club.id)).map((id) => { const e = idx.data?.get(id); return e ? (
          <a key={id} className="row" href={`#/equipe/${id}`}><Disc src={e.club.logo} name={e.club.name} size={36} /><div className="grow">{e.club.short} · {teamLabel(e.team)}</div><span className="chev">›</span></a>) : null; })}
      </div>
    </section>
  );
}

/** Accès à l'Espace Club (l'espace « travail » : Hoop Camp, entraînements, Tactique) */
function SpaceEntry() {
  return (
    <a className="space-entry" href="#/espace">
      <span className="se-court" aria-hidden />
      <span className="grow"><span className="se-badge">{t('Espace Club')}</span><b>{t('Ton espace coach est dans l’Espace Club')}</b>
        <small>{t('Joueurs, matchs et stats, agenda et présences, Hoop Camp, Playbook. Ici, le Vestiaire reste ton côté famille et supporter.')}</small></span>
      <span className="chev">›</span>
    </a>
  );
}

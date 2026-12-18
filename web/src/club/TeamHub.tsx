// Espace Club · Équipe : tout ce que le coach suit pour une équipe — Joueurs (fiches, stats de la saison, Hoop Camp),
// Matchs (calendrier, résultats, feuille de stats de chaque match), Stats (tableau de la saison, liens feuille → fiche), Hoop Camp.
// Les entraînements et les présences sont dans l'Agenda (un seul endroit).
import { AssistCard } from '../assist/Assist';
import { coachContext } from '../assist/context';
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn, locale } from '../lib/i18n';
import { loadClub, isPlayed, type Game } from '../lib/data';
import { statsSource } from '../lib/statsButton';
import { pct, reb, box, shotsKnown, oppLine, type Line } from '../lib/stats';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { addDays, today } from '../hoopcamp/engine';
import * as A from './api';
import { useClub, playerName, teamName } from './ctx';
import { NextGame, Roster, TeamCamp, fmtDay } from './Team';
import { pendingOf } from './Validate';
import { SeasonImport } from './SeasonImport';
import { TeamDash } from './TeamDash';
import { StatBoard, boardRows, Ovr } from './StatBoard';
import { playerRatings, teamRating } from './ratings';
import { guestSearch, linesOfPlayer, type GuestCard } from './teamStats';
import { PlayerCardNba } from './StatBoard';
import { thOf, type Th } from './thresholds';
import { catProfile, fedOf, mainSerie, thDefault } from './catProfile';
import { IdentityCard } from './IdentityCard';
import { InsightList } from './InsightList';
import { FeatChips, recsFor } from './Feats';
import { AdvStats, advGames, playerView, teamView } from './AdvStats';
import { teamCtx } from '../../../shared/advanced';
import { InsightActions } from './InsightShare';
import { playerGames, playerInsights, teamInsights, teamThemes } from './insights';
import { Observations } from './Observations';
import { photoOf, photosOf } from './identity';
import { inScope, teamSettingsOf, saveTeamSettings, type Scope, type TeamSettings } from './teamStats';
import { PreviewError } from '../lib/preview';
import { pidOf } from './teamStats';
import { teamSheets, teamRosterDoc, seasonByPlayer, sheetNames, suggest, saveLinks, autoLink, notesOf, saveNotes, type CoachNotes, type PlayerSeason, type TeamRosterDoc } from './teamStats';
import type { LiveStats, RosterPlayer, StatLine } from '../lib/stats';

type TabId = 'joueurs' | 'collectif' | 'matchs' | 'hoopcamp';
const TAB_KEY = 'espace-equipe-onglet';
const avg = (v: number, n: number) => (n ? (v / n).toFixed(1).replace('.0', '') : '–');

/** Feuilles de stats et liens nom → fiche d'une équipe (staff seulement ; null si refusé) */
export function useTeamStats(teamId: string, on: boolean) {
  // Une fois par session et par équipe : le serveur relie les feuilles déjà faites (rattrapage), puis on recharge si ça a changé
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const key = `liaison-stats-${teamId}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* */ }
    let live = true;
    autoLink(teamId).then((r) => { if (live && r?.writes) setTick((x) => x + 1); });
    return () => { live = false; };
  }, [teamId, on]);
  return useAsync(async () => {
    if (!on) return null;
    const [sheets, roster] = await Promise.all([teamSheets(teamId).catch(() => null), teamRosterDoc(teamId).catch(() => ({ roster: [], links: {} }) as TeamRosterDoc)]);
    return sheets ? { sheets, roster: await withMovedPlayers(teamId, sheets, roster) } : null;
  }, [teamId, on, tick]);
}

/** Joueur surclassé dont la fiche est dans une autre équipe du club (ex. fiche passée en U12 A, mais il joue aussi en U14) :
 * il reste dans les stats de cette équipe, avec la pastille de sa catégorie, comme s'il avait été relié comme surclassé. */
async function withMovedPlayers(teamId: string, sheets: LiveStats[], roster: TeamRosterDoc): Promise<TeamRosterDoc> {
  const linked = new Set<string>();
  for (const sh of sheets) for (const p of sh.roster) { const pid = pidOf(p, roster); if (pid) linked.add(pid); }
  const known = roster.guests ?? {}, todo = [...linked].filter((pid) => known[pid] === undefined);
  if (!todo.length) return roster;
  const mine = new Set((await A.playersOfTeam(teamId).catch(() => [] as A.Player[])).map((p) => p.id));
  const guests = { ...known };
  await Promise.all(todo.filter((pid) => !mine.has(pid)).map(async (pid) => {
    try { const c = await A.getPlayer(pid); if (c && c.team_id && c.team_id !== teamId) guests[pid] = c.team_id; }
    catch { guests[pid] = ''; } // fiche d'une équipe que je ne vois pas : « autre équipe » en attendant le serveur
  }));
  // Le serveur enregistre l'équipe principale de ces fiches (teamRosters.guests) : pastille exacte au prochain chargement
  if (Object.keys(guests).length > Object.keys(known).length) void autoLink(teamId).catch(() => null);
  return { ...roster, guests };
}

/** Observations des coachs de l'équipe (null si refusé : admin du club sans rôle de coach, etc.) */
export function useNotes(teamId: string, on: boolean) {
  return useAsync(async () => (on && teamId ? notesOf(teamId).catch(() => null) : null), [teamId, on]);
}

export function TeamSpace({ teamId }: { teamId: string }) {
  const k = useClub();
  const tm = k.team(teamId);
  const [tab, setTabS] = useState<TabId>(() => { try { const x = sessionStorage.getItem(TAB_KEY); return x === 'stats' ? 'collectif' : (x as TabId) || 'joueurs'; } catch { return 'joueurs'; } });
  const setTab = (x: TabId) => { setTabS(x); try { sessionStorage.setItem(TAB_KEY, x); } catch { /* */ } };
  const players = useAsync(() => A.playersOfTeam(teamId), [teamId]);
  const canEdit = k.canEdit(teamId);
  const st = useTeamStats(teamId, canEdit || k.me?.role === 'super_admin');
  const [scope, setScope] = useScope();
  const fsheets = useMemo(() => (st.data ? st.data.sheets.filter((x) => inScope(x, scope)) : []), [st.data, scope]);
  const season = useMemo(() => (st.data ? seasonByPlayer(fsheets, st.data.roster) : new Map<string, PlayerSeason>()), [st.data, fsheets]);
  const notes = useNotes(teamId, k.coachTeamIds.includes(teamId) || k.me?.role === 'super_admin');
  // Mes équipes d'abord (coach), puis les autres équipes du club (admin)
  const teams = [...k.coachTeamIds, ...k.teamIds.filter((x) => !k.coachTeamIds.includes(x))];
  const statsProps = st.data ? { teamId, sheets: fsheets, all: st.data.sheets, scopeUi: <ScopeSeg sheets={st.data.sheets} scope={scope} set={setScope} />, roster: st.data.roster,
    players: players.data ?? [], season, canEdit, reload: () => { st.reload(); players.reload(); } } : null;
  return (
    <>
      <section className="hc-hero small team-head">
        <div className="hc-kick"><Ico n="users" />{k.coachTeamIds.includes(teamId) ? t('Mon équipe') : t('Équipe du club')}</div>
        {teams.length > 1 ? (
          <select className="team-switch" aria-label={t('Changer d’équipe')} value={teamId} onChange={(e) => { location.hash = `/espace/equipe/${e.target.value}`; }}>
            {k.coachTeamIds.length > 0 && k.isClubAdmin ? <>
              <optgroup label={t('Mes équipes')}>{k.coachTeamIds.map((id) => <option key={id} value={id}>{teamName(k.team(id)) || id}</option>)}</optgroup>
              <optgroup label={t('Autres équipes du club')}>{teams.filter((x) => !k.coachTeamIds.includes(x)).map((id) => <option key={id} value={id}>{teamName(k.team(id)) || id}</option>)}</optgroup>
            </> : teams.map((id) => <option key={id} value={id}>{teamName(k.team(id)) || id}</option>)}
          </select>
        ) : <h2>{teamName(tm) || teamId}</h2>}
        {Number(teamId) > 0 && <p><a href={`#/equipe/${teamId}`}>{t('Fiche publique de l’équipe (classement, calendrier)')} ›</a></p>}
      </section>
      <NextGame teamId={teamId} />
      {canEdit && !k.preview && <AssistCard key={teamId} mode="coach" teamId={teamId} sub={t('Entraînements, stats et matchs de cette équipe.')} context={() => coachContext(k, teamId)} club={k} />}
      <div className="seg work-seg" role="tablist">
        {([['joueurs', 'Joueurs'], ['collectif', 'Collectif'], ['matchs', 'Matchs'], ['hoopcamp', 'Hoop Camp']] as const).map(([id, l]) => (
          <button key={id} role="tab" className={tab === id ? 'on' : ''} aria-selected={tab === id} onClick={() => setTab(id)}>{t(l)}</button>))}
      </div>
      {tab === 'joueurs' && <Roster teamId={teamId} players={players.data} reload={players.reload} canEdit={canEdit} season={season}
        hide={st.data && players.data ? new Set(players.data.filter((p) => season.get(p.id)).map((p) => p.id)) : undefined}
        top={st.data && players.data && players.data.some((p) => season.get(p.id)) ? <SeasonStats part="joueurs" {...statsProps!} /> : null} />}
      {tab === 'matchs' && <Matches teamId={teamId} sheets={st.data?.sheets ?? null} notes={canEdit ? notes.data ?? [] : null} players={players.data ?? []} reloadNotes={notes.reload} />}
      {tab === 'collectif' && (st.loading || players.loading ? <Skeleton n={3} /> : !st.data ? <Empty ill="lock" title={t('Stats réservées au coach de l’équipe')} />
        : <SeasonStats part="collectif" {...statsProps!} goPlayers={() => setTab('joueurs')} />)}
      {tab === 'hoopcamp' && (players.data ? <TeamCamp teamId={teamId} players={players.data} canEdit={canEdit} /> : <Skeleton n={2} />)}
    </>
  );
}

// ---------- Matchs ----------
function useTeamGames(teamId: string) {
  const k = useClub();
  return useAsync(async () => (k.club ? (await loadClub(k.club.id)).games.filter((g) => String(g.h) === teamId || String(g.a) === teamId) : []), [k.club?.id, teamId]);
}
/** Profil de la catégorie (règles, niveau de la série de championnat) et réglages de l'équipe avec les seuils par défaut de la catégorie */
function useTeamProfile(teamId: string) {
  const k = useClub(), games = useTeamGames(teamId);
  const serie = useMemo(() => mainSerie(games.data ?? []), [games.data]);
  const cat = k.team(teamId)?.cat;
  const prof = useMemo(() => catProfile(cat, serie, fedOf(teamId)), [cat, serie, teamId]);
  const settings = useAsync(() => (teamId && !games.loading ? teamSettingsOf(teamId, serie) : Promise.resolve(null)), [teamId, serie, games.loading]);
  return { prof, settings, def: thDefault(cat, serie), th: settings.data?.th ?? thDefault(cat, serie) };
}
function Matches({ teamId, sheets, notes, players, reloadNotes }: { teamId: string; sheets: LiveStats[] | null; notes: CoachNotes[] | null; players: A.Player[]; reloadNotes: () => void }) {
  const games = useTeamGames(teamId);
  const k = useClub();
  // Matchs amicaux et tournois ajoutés dans l'Agenda (les événements sans match n'apparaissent pas ici)
  const extra = useAsync(async () => (await A.extraGamesOf([teamId])).filter((x) => x.kind !== 'evenement').map((x) => A.extraAsGame(x, teamName(k.team(teamId)) || t('Nous'))), [teamId]);
  const [all, setAll] = useState(false);
  const [obs, setObs] = useState<Game | null>(null);
  if (games.loading || extra.loading) return <Skeleton n={3} />;
  const official = games.data ?? [], list = [...official, ...(extra.data ?? [])];
  const isDoneG = (g: Game) => isPlayed(g) || (A.isExtraId(g.id) && g.d <= today());
  const next = list.filter((g) => !isDoneG(g) && g.d >= today()).sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t));
  const done = list.filter(isDoneG).sort((a, b) => b.d.localeCompare(a.d));
  const sheetOf = (g: Game) => sheets?.find((x) => x.gameId === g.id);
  // Bilan : championnat seulement (les amicaux sont à part)
  const champ = official.filter(isPlayed);
  const wins = champ.filter((g) => (String(g.h) === teamId ? g.hs! > g.as! : g.as! > g.hs!)).length;
  return (
    <>
      {champ.length > 0 && <p className="muted" style={{ fontSize: 14 }}>{tn(wins, '{n} victoire', '{n} victoires')} · {tn(champ.length - wins, '{n} défaite', '{n} défaites')} · <a href={`#/equipe/${teamId}`}>{t('Classement')} ›</a></p>}
      <h3 className="group-title">{t('À venir')}</h3>
      {!next.length ? <p className="hint">{t('Aucun match prévu.')}</p> : <div className="group">{(all ? next : next.slice(0, 4)).map((g) => <GameRow key={g.id} g={g} teamId={teamId} />)}</div>}
      {next.length > 4 && !all && <button className="btn small ghost" onClick={() => setAll(true)}>{t('Tout le calendrier')} ({next.length})</button>}
      <h3 className="group-title mt">{t('Résultats')}</h3>
      {!done.length ? <p className="hint">{t('Aucun match joué pour l’instant.')}</p> : <div className="group">{done.map((g) => <GameRow key={g.id} g={g} teamId={teamId} sheet={sheetOf(g)} staff={!!sheets}
        note={notes ? notes.find((n) => n.gameId === g.id) ?? null : undefined} onNote={() => setObs(g)} />)}</div>}
      {obs && notes && <MatchNotes ro={!k.coachTeamIds.includes(teamId)} g={obs} teamId={teamId} players={players} cur={notes.find((n) => n.gameId === obs.id)} onClose={() => setObs(null)} onSaved={() => { setObs(null); reloadNotes(); }} />}
    </>
  );
}
const hasNote = (n?: CoachNotes | null) => !!n && (!!n.note || Object.values(n.players ?? {}).some(Boolean) || Object.values(n.keys ?? {}).some(Boolean));
function GameRow({ g, teamId, sheet, staff, note, onNote }: { g: Game; teamId: string; sheet?: LiveStats; staff?: boolean; note?: CoachNotes | null; onNote?: () => void }) {
  const extra = A.isExtraId(g.id), home = String(g.h) === teamId, scored = isPlayed(g), played = scored || (extra && g.d <= today());
  const us = home ? g.hs : g.as, them = home ? g.as : g.hs, opp = home ? g.an : g.hn;
  const win = scored && us! > them!, sheetOk = statsSource(g.id) || extra;
  return (
    <div className="row game-row">
      <span className="date-chip"><b>{+g.d.slice(8)}</b><small>{new Date(`${g.d}T12:00`).toLocaleDateString(locale(), { month: 'short' })}</small></span>
      <a className="grow" href={played && sheetOk ? `#/espace/stats/${g.s}-${g.id}` : extra ? undefined : `#/match/${g.s}/${g.id}`}><span className="nm ellipsis">{extra && <span className="ag-kind game">{t(g.ty === 'tournoi' ? 'Tournoi' : 'Amical')}</span>} {home ? t('vs {o}', { o: opp }) : t('à {o}', { o: opp })}</span>
        <span className="sub">{scored ? <b className={win ? 'res-w' : us === them ? '' : 'res-l'}>{win ? t('V') : us === them ? t('N') : t('D')} {us}-{them}</b> : g.t}{g.sn && !(extra && g.ty !== 'tournoi') ? ` · ${g.sn}` : ''}</span></a>
      {played && staff && sheetOk && <a className={`prep-pill${sheet ? ' ok' : ''}`} href={`#/espace/stats/${g.s}-${g.id}`}>{sheet ? `✓ ${t('Stats')}` : t('Feuille à faire')}</a>}
      {played && note !== undefined && <button className={`prep-pill${hasNote(note) ? ' ok' : ''}`} onClick={onNote} aria-label={t('Observations')} title={t('Observations')}>{hasNote(note) ? '✓ ' : ''}<Ico n="edit" /></button>}
    </div>
  );
}

/** Observations du coach sur un match : sur le match, et pour chaque joueur. Privées : coachs de l'équipe seulement. */
function MatchNotes({ ro, g, teamId, players, cur, onClose, onSaved }: { ro: boolean; g: Game; teamId: string; players: A.Player[]; cur?: CoachNotes; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const home = String(g.h) === teamId, opp = home ? g.an : g.hn;
  const [note, setNote] = useState(cur?.note ?? '');
  const [pl, setPl] = useState<Record<string, string>>(cur?.players ?? {});
  const [busy, setBusy] = useState(false);
  const list = [...players].sort((a, b) => playerName(a).localeCompare(playerName(b)));
  const save = async () => {
    setBusy(true);
    try { await saveNotes(teamId, g.id, { note: note.trim().slice(0, 3000), players: Object.fromEntries(list.map((p) => [p.id, (pl[p.id] ?? '').trim().slice(0, 600)])), date: g.d, opp }, s.user!.uid); s.toast(t('Observations enregistrées.')); onSaved(); }
    catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const pending = Object.values(cur?.keys ?? {}).filter(Boolean).length;
  return (
    <Sheet title={t('Observations')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ marginTop: 0 }}>{fmtDay(g.d)} · {home ? t('vs {o}', { o: opp }) : t('à {o}', { o: opp })} · {t('Visibles seulement par les coachs de l’équipe (et par l’administrateur BeHoop, en lecture).')}</p>
        <label className="lbl">{t('Sur le match')}<textarea className="field" rows={3} value={note} maxLength={3000} readOnly={ro} onChange={(e) => setNote(e.target.value)} /></label>
        {list.map((p) => <label key={p.id} className="lbl">{playerName(p)}<textarea className="field" rows={2} maxLength={600} readOnly={ro} value={pl[p.id] ?? ''} onChange={(e) => setPl({ ...pl, [p.id]: e.target.value })} /></label>)}
        {pending > 0 && <p className="hint">{tn(pending, '{n} observation importée attend que son nom soit relié à une fiche (Équipe › Stats).', '{n} observations importées attendent que leur nom soit relié à une fiche (Équipe › Stats).')}</p>}
        {ro ? <p className="hint">{t('Lecture seule : seuls les coachs de l’équipe écrivent les observations.')}</p>
          : <button className="btn volt" disabled={busy} onClick={save}>{t('Enregistrer')}</button>}
      </div>
    </Sheet>
  );
}

// ---------- Stats de la saison ----------
function SeasonStats({ part, goPlayers, teamId, sheets, all, scopeUi, roster, players, season, canEdit, reload }: { part: 'joueurs' | 'collectif'; goPlayers?: () => void; teamId: string; sheets: LiveStats[]; all: LiveStats[]; scopeUi: React.ReactNode; roster: TeamRosterDoc; players: A.Player[]; season: Map<string, PlayerSeason>; canEdit: boolean; reload: () => void }) {
  const k = useClub();
  const games = useTeamGames(teamId);
  const [per, setPer] = useState<'moy' | 'tot'>('moy');
  const [link, setLink] = useState(false);
  const [bulk, setBulk] = useState(false);
  const names = useMemo(() => sheetNames(all, roster), [all, roster]);
  const unlinked = names.filter((x) => !x.pid && x.games > 0);
  const missing = (games.data ?? []).filter((g) => isPlayed(g) && statsSource(g.id) && !all.some((x) => x.gameId === g.id)).sort((a, b) => b.d.localeCompare(a.d));
  const rows = players.map((p) => ({ p, s: season.get(p.id) })).filter((r) => r.s).sort((a, b) => b.s!.tot.pts / b.s!.gp - a.s!.tot.pts / a.s!.gp);
  const played = (games.data ?? []).filter(isPlayed), wins = played.filter((g) => (String(g.h) === teamId ? g.hs! > g.as! : g.as! > g.hs!)).length;
  const record = played.length ? { w: wins, l: played.length - wins } : undefined;
  const board = useMemo(() => boardRows(players, season, sheets, roster, (id) => k.team(id)?.cat), [players, season, sheets, roster]); // eslint-disable-line react-hooks/exhaustive-deps
  const { prof, th, settings: set } = useTeamProfile(teamId);
  // Surclassé (fiche d'une autre équipe du club) : sa fiche de stats de cette équipe
  const plLink = (r: { pid: string; guest?: boolean }) => (r.guest ? `#/espace/joueur/${r.pid}~${teamId}` : `#/espace/joueur/${r.pid}`);
  // Notes sur 100 : coachs de l'équipe, admins du club et super admin (jamais dans BeHoop)
  const staff = canEdit || k.me?.role === 'super_admin' || k.me?.role === 'club_admin';
  const cat = k.team(teamId)?.cat;
  const ratings = useAsync(() => (staff ? playerRatings(all, roster, cat) : Promise.resolve(undefined)), [all, roster, cat, staff]);
  const tr = useAsync(() => (staff ? teamRating(teamId) : Promise.resolve(null)), [teamId, staff]);
  // Constats de l'équipe : feuilles terminées, résultats officiels (clés des victoires, série de victoires)
  const teamIns = useMemo(() => {
    if (!staff) return [];
    const res = new Map<number, { us: number; them: number }>();
    for (const g of played) { const home = String(g.h) === teamId; res.set(g.id, { us: (home ? g.hs : g.as)!, them: (home ? g.as : g.hs)! }); }
    let streak = 0;
    for (const g of [...played].sort((a, b) => b.d.localeCompare(a.d))) { const r = res.get(g.id)!; if (r.us > r.them) streak++; else break; }
    const name = new Map(players.map((p) => [p.id, playerName(p)]));
    return teamInsights(sheets, { prof, th, results: res, streak, keyOf: (p) => pidOf(p, roster), who: (k) => name.get(k) ?? k });
  }, [staff, sheets, played.length, roster, players, th, teamId, prof]); // eslint-disable-line react-hooks/exhaustive-deps
  // Scores officiels (nos points, les siens) ; feuilles dont les points ne collent pas au score officiel (signalées au staff)
  const official = new Map(played.map((g) => { const home = String(g.h) === teamId; return [g.id, { us: (home ? g.hs : g.as)!, them: (home ? g.as : g.hs)! }] as const; }));
  const offBad = sheets.filter((sh) => !sh.pm && official.has(sh.gameId) && box(sh).tot.pts !== official.get(sh.gameId)!.us)
    .map((sh) => ({ id: sh.gameId, d: sh.date ?? '', opp: sh.opp ?? '', pts: box(sh).tot.pts, us: official.get(sh.gameId)!.us }));
  const seg = <div className="seg mini" role="tablist">
        <button className={per === 'moy' ? 'on' : ''} onClick={() => setPer('moy')}>{t('Par match')}</button>
        <button className={per === 'tot' ? 'on' : ''} onClick={() => setPer('tot')}>{t('Total')}</button></div>;
  const photos = useAsync(() => (canEdit || k.me?.role === 'super_admin' ? photosOf(players.map((p) => p.id)) : Promise.resolve({} as Record<string, string>)), [players.map((p) => p.id).join()]);
  const linkUi = <>
      {unlinked.length > 0 && <button className="prep-card" onClick={() => setLink(true)}>
        <Ico n="stats" /><span className="grow"><b>{tn(unlinked.length, '{n} nom de feuille à vérifier', '{n} noms de feuille à vérifier')}</b>
          <small>{t('Les noms des feuilles rejoignent seuls la fiche du joueur. Ceux-ci correspondent à plusieurs fiches (même prénom) : choisis la bonne.')}</small></span><span className="chev">›</span></button>}
      {link && <LinkSheet teamId={teamId} sheets={sheets} roster={roster} players={players} canEdit={canEdit} onClose={() => setLink(false)} onSaved={() => { setLink(false); reload(); }} />}
    </>;
  if (part === 'joueurs') return (
    <>
      {scopeUi}
      {linkUi}
      {rows.length > 0 && <StatBoard mode="cartes" link={plLink} rows={board} ratings={ratings.data ?? undefined} per={per} th={th} photos={photos.data ?? undefined} left={seg} />}
    </>
  );
  return (
    <>
      {scopeUi}
      {tr.data && <TeamRatingCard r={tr.data} cat={cat} />}
      <TeamDash sheets={sheets} record={record} th={th} />
      {staff && offBad.length > 0 && <div className="card sp warn-card"><b>{t('⚠ Points de la feuille différents du score officiel')}</b>
        <div className="muted" style={{ fontSize: 13.5 }}>{t('Les stats utilisent les points de la feuille de stats ; le score officiel sert seulement pour les points encaissés.')}</div>
        {offBad.map((x) => <div key={x.id} className="muted" style={{ fontSize: 13.5 }}>{t('{d} contre {o} : {a} pts sur la feuille, {b} au score officiel ({e}).', { d: fmtDay(x.d), o: x.opp, a: x.pts, b: x.us, e: x.pts > x.us ? `+${x.pts - x.us}` : `−${x.us - x.pts}` })}</div>)}
        <small className="muted">{t('Les stats des joueurs suivent la feuille : vérifie la ligne du fichier ou de la feuille de ce match.')}</small></div>}
      {sheets.length > 0 && <TeamAdv games={sheets.map((sh) => ({ d: sh.date, tot: box(sh).tot, known: shotsKnown(sh), ...(official.get(sh.gameId) ? { res: { us: box(sh).tot.pts, them: official.get(sh.gameId)!.them } } : {}), ...(sh.oev?.length ? { opp: oppLine(sh.oev, sh.pv), oppFull: sh.oev.some((e) => e.k.endsWith('-')) } : {}) }))} />}
      {staff && <InsightList items={teamIns} title="Constats de l’équipe" />}
      {rows.length > 0 && <>
        <h3 className="group-title mt">{t('Tableau des joueurs')}</h3>
        <StatBoard mode="tableau" link={plLink} rows={board} ratings={ratings.data ?? undefined} per={per} th={th} left={seg} />
      </>}
      <p className="muted" style={{ fontSize: 14 }}>{tn(sheets.length, '{n} feuille de stats', '{n} feuilles de stats')} · <a href={`#/espace/stats-saison/${teamId}`}>{t('Détail match par match')} ›</a></p>
      {unlinked.length === 0 && canEdit && names.length > 0 && <button className="btn small ghost" onClick={() => setLink(true)}>{t('Relier les noms des feuilles aux fiches')}</button>}
      {linkUi}
      {!sheets.length && <Empty ill="stats" title={t('Pas encore de stats')} text={t('Tiens la feuille de stats d’un match (onglet Matchs) ou importe ton fichier de la saison : les stats arrivent ici.')} />}
      {rows.length > 0 && <button className="row-card mt" onClick={goPlayers}><Ico n="users" /><span className="grow"><b>{t('Stats de chaque joueur')}</b><small>{t('Dans l’onglet Joueurs : une carte par joueur.')}</small></span><span className="chev">›</span></button>}
      {missing.length > 0 && <>
        <h3 className="group-title mt">{t('Matchs joués sans feuille de stats')}</h3>
        <div className="group">{missing.slice(0, 8).map((g) => <a key={g.id} className="row" href={`#/espace/stats/${g.s}-${g.id}`}>
          <span className="grow"><span className="nm ellipsis">{g.hn} – {g.an}</span><span className="sub">{fmtDay(g.d)} · {g.hs}-{g.as}</span></span><span className="prep-pill">{t('Feuille à faire')}</span></a>)}</div>
        <p className="hint">{t('Après le match : avec la vidéo, ou en important la feuille officielle (photo).')}</p>
      </>}
      {canEdit && <Visibility teamId={teamId} onSaved={set.reload} />}
      {canEdit && <button className="row-card mt" onClick={() => setBulk(true)}><Ico n="folder" /><span className="grow"><b>{t('Importer plusieurs matchs')}</b>
        <small>{t('Ton fichier de suivi de la saison (Excel, PDF, photo…) : tous les matchs d’un coup.')}</small></span><span className="chev">›</span></button>}
      {bulk && <SeasonImport teamId={teamId} games={games.data ?? []} sheets={sheets} onClose={() => setBulk(false)} onDone={() => { setBulk(false); reload(); }} />}
    </>
  );
}

/** Note de l'équipe : rang réel dans sa catégorie, d'après les résultats officiels */
function TeamRatingCard({ r, cat }: { r: import('../lib/data').TeamRating; cat?: string }) {
  return (
    <section className="card sp team-ovr">
      <Ovr v={r.r} label="Équipe" />
      <div className="grow">
        <b>{t('Note de l’équipe')}</b>
        <small>{t('Rang réel parmi les {n} équipes {c} : mieux que {r} % d’entre elles.', { n: r.n, c: cat ?? '', r: r.r })}</small>
        <div className="tovr-bars">
          <span><i style={{ width: `${r.v}%` }} /></span><em>{t('Victoires')} · {r.w}/{r.gp} · {r.v}</em>
          <span><i style={{ width: `${r.e}%` }} /></span><em>{t('Écart de points')} · {r.d > 0 ? '+' : ''}{r.d}/{t('match')} · {r.e}</em>
        </div>
        <small className="muted">{r.u ? t('Mini-basket : pas de classement officiel, donc classement interne BeHoop calculé à partir des scores des matchs (pas les coupes). Mise à jour deux fois par jour.') : t('Résultats officiels du championnat (pas les coupes). Mise à jour deux fois par jour.')}</small>
      </div>
    </section>
  );
}

/** Relier les noms des feuilles aux fiches : proposé par prénom, confirmé par le coach */
function LinkSheet({ teamId, sheets, roster, players, canEdit, onClose, onSaved }: { teamId: string; sheets: LiveStats[]; roster: TeamRosterDoc; players: A.Player[]; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const k = useClub();
  const names = useMemo(() => sheetNames(sheets, roster), [sheets, roster]);
  // Choix de départ : fiche déjà reliée, sinon fiche proposée (même prénom), sinon rien
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(names.map((x) => [x.k, x.pid ?? suggest(x.name, players)?.id ?? ''])));
  const [busy, setBusy] = useState(false);
  // Joueur surclassé : fiche d'une autre équipe du club (cherchée par le serveur : prénom + initiale, équipe)
  const [guestOf, setGuestOf] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<GuestCard[]>([]);
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(roster.guests ?? {}).map(([pid, tm]) => [pid, `${names.find((x) => x.pid === pid)?.name ?? '?'} · ${k.team(tm)?.cat ?? t('autre équipe')}`])));
  useEffect(() => { if (!guestOf || q.trim().length < 2) { setFound([]); return; } const id = setTimeout(() => { void guestSearch(teamId, q).then(setFound); }, 300); return () => clearTimeout(id); }, [q, guestOf, teamId]);
  const changed = names.filter((x) => (pick[x.k] ?? '') !== (x.pid ?? '') && (pick[x.k] || x.pid));
  const save = async () => {
    setBusy(true);
    try {
      const links: Record<string, string> = {}, cards = [...players];
      for (const x of changed) {
        let id = pick[x.k];
        if (id === 'new') { const ref = await A.addPlayer(k.me!.club_id, teamId, x.name.split(' ')[0] || x.name, x.name.split(' ').slice(1).join(' ')); id = (ref as { id: string }).id; cards.push({ id, club_id: k.me!.club_id, team_id: teamId, account_uid: '', parent_uids: [], prenom: x.name, nom: '' }); }
        links[x.k] = id;
      }
      const n = await saveLinks(teamId, links, cards, sheets, s.user!.uid);
      if (Object.values(links).some((id) => extra[id])) await autoLink(teamId); // surclassé : le serveur relie ses comptes et sa catégorie
      s.toast(n ? tn(n, 'Liens enregistrés · {n} ligne de match partagée avec le joueur', 'Liens enregistrés · {n} lignes de match partagées avec les joueurs') : t('Liens enregistrés.'));
      onSaved();
    } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Relier les feuilles aux fiches')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ marginTop: 0 }}>{t('Chaque nom est relié tout seul à la fiche du même prénom (avec l’initiale du nom si deux joueurs ont le même prénom), et la fiche est créée si elle n’existe pas. Ici, tu corriges ou tu choisis quand plusieurs fiches sont possibles. Le joueur et ses parents (s’ils ont un compte) voient ses stats, et seulement les siennes.')}</p>
        {names.map((x) => {
          const sug = !x.pid ? suggest(x.name, players) : undefined;
          return (
            <label key={x.k} className="link-line">
              <span className="ll-name"><b>{x.n ? `#${x.n} ` : ''}{x.name || '—'}</b><small>{tn(x.games, '{n} match', '{n} matchs')}{sug && pick[x.k] === sug.id ? ` · ${t('proposé')}` : ''}</small></span>
              <select className="field" disabled={!canEdit} value={pick[x.k] ?? ''} onChange={(e) => { if (e.target.value === 'guest') { setGuestOf(x.k); setQ(x.name.split(' ')[0] ?? ''); return; } setPick({ ...pick, [x.k]: e.target.value }); }}>
                <option value="">{t('Pas relié')}</option>
                {players.map((p) => <option key={p.id} value={p.id}>{playerName(p)}</option>)}
                {Object.entries(extra).map(([pid, l]) => <option key={pid} value={pid}>{l} ↑</option>)}
                {!!x.name && <option value="new">{t('+ Créer sa fiche')}</option>}
                <option value="guest">{t('Joueur d’une autre équipe du club (surclassé)…')}</option>
              </select>
              {guestOf === x.k && <div className="guest-pick">
                <input className="field" autoFocus placeholder={t('Prénom ou nom')} value={q} onChange={(e) => setQ(e.target.value)} />
                {found.map((g) => <button key={g.pid} type="button" className="row" onClick={() => { const l = `${g.name} · ${k.team(g.team_id)?.cat ?? t('autre équipe')}`; setExtra({ ...extra, [g.pid]: l }); setPick({ ...pick, [x.k]: g.pid }); setGuestOf(null); }}>
                  <span className="grow">{g.name}</span><span className="cat-badge">{k.team(g.team_id)?.cat ?? t('autre équipe')}</span></button>)}
                {q.trim().length >= 2 && !found.length && <small className="muted">{t('Aucun joueur trouvé dans les autres équipes du club.')}</small>}
                <button type="button" className="btn small ghost" onClick={() => setGuestOf(null)}>{t('Annuler')}</button>
              </div>}
            </label>
          );
        })}
        {canEdit && <button className="btn volt" disabled={busy || !changed.length} onClick={save}>{changed.length ? tn(changed.length, 'Enregistrer {n} lien', 'Enregistrer {n} liens') : t('Rien à changer')}</button>}
      </div>
    </Sheet>
  );
}

// ---------- Fiche joueur ----------
export function PlayerCard({ pid, ctx }: { pid: string; /** équipe d'où on l'ouvre (surclassé : ses stats dans cette équipe) */ ctx?: string }) {
  const k = useClub();
  const me = useSession().user?.uid ?? '';
  // Fiche d'une autre équipe que le coach ne voit pas : null (on montre quand même ses stats dans l'équipe ctx)
  const p = useAsync(() => A.getPlayer(pid).catch(() => null), [pid]);
  // Surclassé ouvert depuis l'équipe où il joue aussi : sa fiche de stats de cette équipe (ex. U12 qui joue en U14 → stats U14)
  const guest = !!ctx && !p.loading && p.data?.team_id !== ctx;
  const teamId = guest ? ctx! : p.data?.team_id ?? '';
  const staff = !!teamId && (k.canEdit(teamId) || k.me?.role === 'super_admin');
  const st = useTeamStats(teamId, staff);
  const pres = useAsync(async () => (staff ? (await A.attendanceOf([teamId])).filter((a) => a.marks[pid]) : []), [teamId, staff, pid]);
  const days = useAsync(() => A.daysSince(pid, addDays(today(), -28)).catch(() => []), [pid]);
  const [per, setPer] = useState<'moy' | 'tot'>('moy');
  const [scope, setScope] = useScope();
  const notes = useNotes(teamId, !!teamId && (k.coachTeamIds.includes(teamId) || k.me?.role === 'super_admin'));
  const noteRo = !k.coachTeamIds.includes(teamId);
  const { prof, th } = useTeamProfile(teamId);
  const photo = useAsync(() => photoOf(pid), [pid]);
  const [edit, setEdit] = useState<CoachNotes | null>(null);
  // Carte joueur et jauges : comparé aux autres joueurs de son équipe
  const mates = useAsync(() => (staff && teamId ? A.playersOfTeam(teamId).catch(() => [] as A.Player[]) : Promise.resolve([] as A.Player[])), [teamId, staff]);
  // Surclassement : ses lignes dans les autres équipes du club (coach de son équipe principale)
  const other = useAsync(async () => (teamId && (k.coachTeamIds.includes(teamId) || k.me?.role === 'super_admin') ? (await linesOfPlayer(pid).catch(() => [])).filter((l) => String(l.teamId) !== teamId) : []), [pid, teamId]);
  useEffect(() => { if (p.data) document.title = `${playerName(p.data)} · BeHoop`; }, [p.data]);
  if (p.loading) return <Skeleton n={3} />;
  if (guest) return <GuestPlayerCard pid={pid} teamId={teamId} pl={p.data ?? null} />;
  if (!p.data) return <Empty ill="lock" title={t('Fiche introuvable ou accès refusé.')} />;
  const pl = p.data, tm = k.team(pl.team_id);
  const se = st.data ? seasonByPlayer(st.data.sheets.filter((x) => inScope(x, scope)), st.data.roster).get(pid) : undefined;
  const trained = (days.data ?? []).filter((d) => d.items.some((i) => d.checks?.[i.ex])).length, pending = pendingOf(days.data ?? []);
  const marks = (pres.data ?? []).map((a) => a.marks[pid]), here = marks.filter((m) => m === 'p' || m === 'r').length;
  const v = (x: number) => (per === 'moy' ? avg(x, se!.gp) : String(x));
  return (
    <>
      <section className="hc-hero small">
        <div className="hc-kick"><Ico n="user" />{t('Fiche joueur')}</div>
        <h2 className="hstack" style={{ alignItems: 'center', gap: 12 }}>{photo.data && <img className="hero-photo" src={photo.data} alt="" />}{playerName(pl)}</h2>
        <p>{tm ? <a href={`#/espace/equipe/${tm.id}`}>{teamName(tm)}</a> : t('sans équipe')} · {pl.account_uid ? t('a son compte') : pl.parent_uids.length ? t('géré par un parent') : t('sans compte')}</p>
      </section>
      {teamId && (k.coachTeamIds.includes(teamId) || k.me?.role === 'super_admin') && <Observations pid={pid} teamId={teamId} name={pl.prenom || playerName(pl)} canWrite={!noteRo} matchNotes={notes.data ?? null} onEditMatch={setEdit} />}
      <div className="kpis">
        <div><b>{se ? avg(se.tot.pts, se.gp) : '–'}</b><span>{t('pts / match')}</span></div>
        <div><b>{se?.gp ?? 0}</b><span>{t('matchs (feuilles)')}</span></div>
        <div><b>{marks.length ? `${here}/${marks.length}` : '–'}</b><span>{t('présences')}</span></div>
        <div><b>{trained}</b><span>{t('jours Hoop Camp (4 sem.)')}</span></div>
      </div>
      {(() => {
        const own = !!me && (pl.account_uid === me || pl.parent_uids.includes(me));
        return (staff || own) && <IdentityCard pl={pl} canEdit={k.canEdit(teamId) || own} onRenamed={p.reload} photo={photo.data} onPhoto={photo.reload} />;
      })()}
      <h3 className="group-title mt">{t('Stats de la saison')}</h3>
      {staff && st.data && <ScopeSeg sheets={st.data.sheets} scope={scope} set={setScope} />}
      {!staff ? <p className="hint">{t('Les stats sont visibles par le coach de l’équipe.')}</p> : st.loading ? <Skeleton n={2} /> : !se ? <p className="hint">{t('Aucune stat sur cette fiche. Dans Équipe › Stats, relie son nom des feuilles de stats à sa fiche.')}</p> : <>
        <div className="seg mini" role="tablist">
          <button className={per === 'moy' ? 'on' : ''} onClick={() => setPer('moy')}>{t('Par match')}</button>
          <button className={per === 'tot' ? 'on' : ''} onClick={() => setPer('tot')}>{t('Total')}</button></div>
        <div className="kpis small">
          <div><b>{v(se.tot.pts)}</b><span>{t('Pts')}</span></div><div><b>{v(reb(se.tot))}</b><span>{t('Reb')}</span></div>
          <div><b>{v(se.tot.pd)}</b><span>{t('PD')}</span></div><div><b>{v(se.tot.in)}</b><span>{t('Int')}</span></div>
          <div><b>{v(se.tot.ct)}</b><span>{t('Contres')}</span></div><div><b>{v(se.tot.f)}</b><span>{t('Fautes')}</span></div>
          {se.minGp > 0 && <div><b>{per === 'moy' ? avg(se.min, se.minGp) : se.min}</b><span>{t('Minutes')}</span></div>}
          {se.effGp > 0 && <div><b>{per === 'moy' ? avg(se.eff, se.effGp) : se.eff}</b><span>{t('Efficacité')}</span></div>}
        </div>
        <p className="muted" style={{ fontSize: 13 }}>{t('Réussite : 2 pts {a} · 3 pts {b} · LF {c}', { a: pct(se.sh.m2, se.sh.a2), b: pct(se.sh.m3, se.sh.a3), c: pct(se.sh.m1, se.sh.a1) })}</p>
        {(() => {
          const rows = boardRows(mates.data ?? [pl], seasonByPlayer(st.data!.sheets.filter((x) => inScope(x, scope)), st.data!.roster), st.data!.sheets, st.data!.roster, (id) => k.team(id)?.cat);
          const me = rows.find((x) => x.pid === pid);
          return me ? <div className="pcards one"><PlayerCardNba r={me} all={rows} per={per} th={th} photo={photo.data ?? undefined} /></div> : null;
        })()}
        {(() => {
          const ss = seasonByPlayer(st.data!.sheets.filter((x) => inScope(x, scope)), st.data!.roster);
          { const v = playerView(se.games, { team: teamCtx([...ss.values()].map((x) => advGames(x.games)), advGames(se.games)), mates: [...ss].filter(([k]) => k !== pid).map(([, x]) => x.games), rel: th.rel }); return <AdvStats groups={v.groups} cmp={v.cmp} />; }
        })()}
        {(() => {
          const sh = st.data!.sheets.filter((x) => inScope(x, scope));
          const kf = (x: RosterPlayer) => pidOf(x, st.data!.roster);
          const items = playerInsights(playerGames(sh, pid, kf), seasonByPlayer(sh, st.data!.roster), pid, th, prof);
          // Points que toute l'équipe partage : entraînement collectif ; les autres : Hoop Camp du joueur
          const shared = teamThemes(teamInsights(sh, { prof, th, keyOf: kf, who: (x) => x }));
          return <><InsightList items={items} shared={shared} />{k.canEdit(teamId) && <InsightActions pl={pl} items={items} teamId={teamId} shared={shared} />}</>;
        })()}
        {!!other.data?.length && <OtherTeams lines={other.data} main={tm?.cat ?? ''} />}
        <h3 className="group-title mt">{t('Match par match')}</h3>
        <div className="group">{se.games.map((g) => <a key={g.gameId} className="row" href={g.serie != null ? `#/espace/stats/${g.serie}-${g.gameId}-${pid}` : undefined}>
          <span className="grow"><span className="nm ellipsis">{g.friendly && <span className="ag-kind game">{t('Amical')}</span>} {g.opp ? t('contre {o}', { o: g.opp }) : t('Match')}</span><span className="sub">{g.date ? fmtDay(g.date) : ''}{g.final ? '' : ` · ${t('en cours')}`}</span><FeatChips l={g.line} known={g.eff !== undefined} recs={recsFor(se.games, g)} /></span>
          <span className="line-mini">{lineMini(g.line)}{g.min !== undefined ? ` · ${g.min}′` : ''}{g.eff !== undefined ? ` · ${t('eff. {n}', { n: g.eff })}` : ''}</span></a>)}</div>
      </>}
      {edit && <NoteSheet n={edit} pid={pid} name={playerName(pl)} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); notes.reload(); }} />}
      <h3 className="group-title mt">Hoop Camp</h3>
      <a className="row-card" href={`#/espace/hoopcamp/${pid}`}><Ico n="bolt" /><span className="grow"><b>{t('Programme et progrès')}</b>
        <small>{tn(trained, '{n} jour d’entraînement sur 4 semaines', '{n} jours d’entraînement sur 4 semaines')}{pending ? ` · ${tn(pending, '{n} à valider', '{n} à valider')}` : ''}</small></span><span className="chev">›</span></a>
      {pending > 0 && k.coachTeamIds.includes(teamId) && <a className="btn volt mt" href={`#/espace/valider/${pid}`}>{tn(pending, 'Valider {n} exercice', 'Valider {n} exercices')}</a>}
    </>
  );
}
/** Surclassé vu depuis l'équipe où il joue aussi (ex. U12 en U14) : ses stats de cette équipe seulement, pour le coach de cette équipe.
 * Sa fiche principale (identité, présences, Hoop Camp) reste dans son équipe principale. */
function GuestPlayerCard({ pid, teamId, pl }: { pid: string; teamId: string; pl: A.Player | null }) {
  const k = useClub();
  const staff = k.canEdit(teamId) || k.me?.role === 'super_admin';
  const st = useTeamStats(teamId, staff);
  const { prof, th } = useTeamProfile(teamId);
  const mates = useAsync(() => (staff ? A.playersOfTeam(teamId).catch(() => [] as A.Player[]) : Promise.resolve([] as A.Player[])), [teamId, staff]);
  const [per, setPer] = useState<'moy' | 'tot'>('moy');
  const [scope, setScope] = useScope();
  const here = k.team(teamId), main = st.data?.roster.guests?.[pid] || pl?.team_id || '', mainTm = main ? k.team(main) : undefined;
  const sh = st.data ? st.data.sheets.filter((x) => inScope(x, scope)) : [];
  const season = st.data ? seasonByPlayer(sh, st.data.roster) : new Map<string, PlayerSeason>();
  const se = season.get(pid);
  const rows = st.data ? boardRows(mates.data ?? [], season, st.data.sheets, st.data.roster, (id) => k.team(id)?.cat) : [];
  const row = rows.find((x) => x.pid === pid);
  const name = pl ? playerName(pl) : row?.name ?? t('Joueur');
  useEffect(() => { document.title = `${name} · BeHoop`; }, [name]);
  const v = (x: number) => (per === 'moy' ? avg(x, se!.gp) : String(x));
  return (
    <>
      <section className="hc-hero small">
        <div className="hc-kick"><Ico n="user" />{t('Fiche de stats')}{here ? ` · ${here.cat}` : ''}</div>
        <h2>{name}</h2>
        <p>{here ? <a href={`#/espace/equipe/${here.id}`}>{teamName(here)}</a> : ''}{' · '}<span className="cat-badge" style={{ marginLeft: 0 }}>{mainTm?.cat ?? t('autre équipe')} ↑</span>{' '}
          {pl ? <a href={`#/espace/joueur/${pid}`}>{t('Fiche principale : {c}', { c: mainTm?.cat ?? t('autre équipe') })}</a> : t('Fiche principale : {c}', { c: mainTm?.cat ?? t('autre équipe') })}</p>
      </section>
      <h3 className="group-title mt">{t('Stats de la saison')}{here ? ` · ${here.cat}` : ''}</h3>
      {staff && st.data && <ScopeSeg sheets={st.data.sheets} scope={scope} set={setScope} />}
      {!staff ? <p className="hint">{t('Les stats sont visibles par le coach de l’équipe.')}</p> : st.loading ? <Skeleton n={2} /> : !se ? <p className="hint">{t('Aucune stat dans cette équipe.')}</p> : <>
        <div className="seg mini" role="tablist">
          <button className={per === 'moy' ? 'on' : ''} onClick={() => setPer('moy')}>{t('Par match')}</button>
          <button className={per === 'tot' ? 'on' : ''} onClick={() => setPer('tot')}>{t('Total')}</button></div>
        <div className="kpis small">
          <div><b>{v(se.tot.pts)}</b><span>{t('Pts')}</span></div><div><b>{v(reb(se.tot))}</b><span>{t('Reb')}</span></div>
          <div><b>{v(se.tot.pd)}</b><span>{t('PD')}</span></div><div><b>{v(se.tot.in)}</b><span>{t('Int')}</span></div>
          <div><b>{v(se.tot.ct)}</b><span>{t('Contres')}</span></div><div><b>{v(se.tot.f)}</b><span>{t('Fautes')}</span></div>
          {se.minGp > 0 && <div><b>{per === 'moy' ? avg(se.min, se.minGp) : se.min}</b><span>{t('Minutes')}</span></div>}
          {se.effGp > 0 && <div><b>{per === 'moy' ? avg(se.eff, se.effGp) : se.eff}</b><span>{t('Efficacité')}</span></div>}
        </div>
        <p className="muted" style={{ fontSize: 13 }}>{t('Réussite : 2 pts {a} · 3 pts {b} · LF {c}', { a: pct(se.sh.m2, se.sh.a2), b: pct(se.sh.m3, se.sh.a3), c: pct(se.sh.m1, se.sh.a1) })}</p>
        {row && <div className="pcards one"><PlayerCardNba r={row} all={rows} per={per} th={th} /></div>}
        {(() => {
          const kf = (x: RosterPlayer) => pidOf(x, st.data!.roster);
          const items = playerInsights(playerGames(sh, pid, kf), season, pid, th, prof);
          return <InsightList items={items} shared={teamThemes(teamInsights(sh, { prof, th, keyOf: kf, who: (x) => x }))} />;
        })()}
        <p className="hint">{t('Ces matchs ne sont pas comptés dans ses stats de {c}.', { c: mainTm?.cat ?? t('sa catégorie') })}</p>
        <h3 className="group-title mt">{t('Match par match')}</h3>
        <div className="group">{se.games.map((g) => <a key={g.gameId} className="row" href={g.serie != null ? `#/espace/stats/${g.serie}-${g.gameId}-${pid}` : undefined}>
          <span className="grow"><span className="nm ellipsis">{g.friendly && <span className="ag-kind game">{t('Amical')}</span>} {g.opp ? t('contre {o}', { o: g.opp }) : t('Match')}</span><span className="sub">{g.date ? fmtDay(g.date) : ''}{g.final ? '' : ` · ${t('en cours')}`}</span><FeatChips l={g.line} known={g.eff !== undefined} recs={recsFor(se.games, g)} /></span>
          <span className="line-mini">{lineMini(g.line)}{g.min !== undefined ? ` · ${g.min}′` : ''}{g.eff !== undefined ? ` · ${t('eff. {n}', { n: g.eff })}` : ''}</span></a>)}</div>
      </>}
    </>
  );
}
function NoteSheet({ n, pid, name, onClose, onSaved }: { n: CoachNotes; pid: string; name: string; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [v, setV] = useState(n.players?.[pid] ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await saveNotes(String(n.teamId), n.gameId, { players: { [pid]: v.trim().slice(0, 600) } }, s.user!.uid); onSaved(); } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Observation')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ marginTop: 0 }}>{name}{n.date ? ` · ${fmtDay(n.date)}` : ''}{n.opp ? ` · ${t('contre {o}', { o: n.opp })}` : ''}</p>
        <textarea className="field" rows={4} maxLength={600} value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn volt" disabled={busy} onClick={save}>{t('Enregistrer')}</button>
      </div>
    </Sheet>
  );
}
const lineMini = (l: Line) => `${l.pts} pts · ${reb(l)} reb · ${l.pd} pd`;

/** Portée des stats (gardée pendant la session) : championnat par défaut ; amicaux et tournois à part */
function useScope(): [Scope, (s: Scope) => void] {
  const [v, setV] = useState<Scope>(() => { try { return (sessionStorage.getItem('espace-stats-portee') as Scope) || 'champ'; } catch { return 'champ'; } });
  return [v, (x) => { setV(x); try { sessionStorage.setItem('espace-stats-portee', x); } catch { /* */ } }];
}
/** Choix Championnat / Amicaux / Tout : seulement s'il existe des feuilles de matchs amicaux ou de tournoi */
function ScopeSeg({ sheets, scope, set }: { sheets: LiveStats[]; scope: Scope; set: (s: Scope) => void }) {
  if (!sheets.some((x) => x.friendly)) return null;
  return <div className="seg mini" role="tablist" aria-label={t('Matchs comptés')}>{([['champ', 'Championnat'], ['amical', 'Amicaux et tournois'], ['all', 'Tout']] as const).map(([k, l]) =>
    <button key={k} role="tab" aria-selected={scope === k} className={scope === k ? 'on' : ''} onClick={() => set(k)}>{t(l)}</button>)}</div>;
}

/** Ce que joueurs et parents voient des stats dans BeHoop (Vestiaire › Stats de la saison) */
function Visibility({ teamId, onSaved }: { teamId: string; onSaved: () => void }) {
  const s = useSession();
  const { settings: cur, def } = useTeamProfile(teamId);
  const [v, setV] = useState<TeamSettings | null>(null);
  const [colors, setColors] = useState(false);
  const val = v ?? cur.data;
  if (!val) return null;
  const put = async (p: Partial<TeamSettings>) => {
    const next = { ...val, ...p };
    setV(next);
    try { await saveTeamSettings(teamId, next, s.user!.uid); if (next.team && !val.team) void autoLink(teamId); onSaved(); return true; }
    catch (e) { setV(val); if (!(e instanceof PreviewError)) s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.')); return false; }
  };
  return (<>
    <h3 className="group-title mt">{t('Visibilité dans BeHoop')}</h3>
    <div className="group">
      <label className="row"><span className="grow"><b>{t('Stats joueur')}</b><span className="sub">{t('Chaque joueur (et ses parents) voit ses propres stats. Jamais celles des autres.')}</span></span>
        <input type="checkbox" className="switch" checked={val.players} onChange={(e) => put({ players: e.target.checked })} /></label>
      <label className="row"><span className="grow"><b>{t('Stats équipe')}</b><span className="sub">{t('Les membres de l’équipe voient le bilan de l’équipe (points, rebonds, passes… par match), sans aucun nom de joueur.')}</span></span>
        <input type="checkbox" className="switch" checked={val.team} onChange={(e) => put({ team: e.target.checked })} /></label>
    </div>
    <p className="hint">{t('Le tableau de tous les joueurs reste réservé au staff de l’équipe (coachs, responsable).')}</p>
    <button className="row-card mt" onClick={() => setColors(true)}><Ico n="stats" /><span className="grow"><b>{t('Couleurs des jauges')}</b>
      <small>{t('Choisis à partir de quand un chiffre est vert (point fort) ou orange (à travailler).')}</small></span><span className="chev">›</span></button>
    {colors && <ThSheet th={val.th} def={def} onClose={() => setColors(false)} onSave={async (th) => { if (await put({ th })) { setColors(false); s.toast(t('Enregistré.')); } }} />}
  </>);
}

/** Joueur surclassé : ses stats dans chaque autre catégorie, à part de sa catégorie principale */
function OtherTeams({ lines, main }: { lines: StatLine[]; main: string }) {
  const k = useClub();
  const by = new Map<number, StatLine[]>();
  for (const l of lines) by.set(l.teamId, [...(by.get(l.teamId) ?? []), l]);
  return (<>
    <h3 className="group-title mt">{t('Aussi dans une autre catégorie')}</h3>
    <div className="group">{[...by.entries()].map(([tid, ls]) => {
      const n = ls.length, sum = (f: (l: Line) => number) => ls.reduce((a, l) => a + f(l.line), 0);
      return (<div key={tid} className="row"><span className="grow"><span className="nm"><span className="cat-badge" style={{ marginLeft: 0 }}>{k.team(String(tid))?.cat ?? t('autre équipe')} ↑</span> {tn(n, '{n} match', '{n} matchs')}</span>
        <span className="sub">{t('Par match : {p} pts · {r} reb · {a} PD', { p: avg(sum((l) => l.pts), n), r: avg(sum((l) => reb(l)), n), a: avg(sum((l) => l.pd), n) })}</span></span></div>);
    })}</div>
    <p className="hint">{t('Ces matchs ne sont pas comptés dans ses stats de {c} ci-dessus.', { c: main || t('sa catégorie') })}</p>
  </>);
}

/** Seuils des couleurs, en pour cent (vert à partir de…, orange sous…) */
function ThSheet({ th, def, onClose, onSave }: { th: Th; /** seuils par défaut de la catégorie */ def: Th; onClose: () => void; onSave: (th: Th) => void }) {
  const [f, setF] = useState(() => Object.fromEntries(Object.entries(th).map(([k, [a, b]]) => [k, [String(a), String(b)]])) as Record<keyof Th, [string, string]>);
  const [busy, setBusy] = useState(false);
  const next = thOf(Object.fromEntries(Object.entries(f).map(([k, [a, b]]) => [k, [Number(a), Number(b)]])));
  const bad = (Object.keys(f) as (keyof Th)[]).filter((k) => next[k][0] !== Number(f[k][0]) || next[k][1] !== Number(f[k][1]));
  const row = (k: keyof Th, l: string, sub: string) => (
    <div key={k} className="th-row"><b>{t(l)}</b><small className="muted">{t(sub)}</small>
      <div className="two"><label className="lbl">{t('Vert à partir de (%)')}<input className="field" type="number" inputMode="numeric" min={0} max={k === 'rel' ? 500 : 100} value={f[k][0]} onChange={(e) => setF({ ...f, [k]: [e.target.value, f[k][1]] })} /></label>
        <label className="lbl">{t('Orange en dessous de (%)')}<input className="field" type="number" inputMode="numeric" min={0} max={k === 'rel' ? 500 : 100} value={f[k][1]} onChange={(e) => setF({ ...f, [k]: [f[k][0], e.target.value] })} /></label></div>
      {bad.includes(k) && <small style={{ color: '#d64545' }}>{t('Le seuil vert doit être plus haut que le seuil orange.')}</small>}</div>);
  return (
    <Sheet title={t('Couleurs des jauges')} onClose={onClose}>
      <div className="form">
        {row('rel', 'Points, rebonds, passes, interceptions', 'Comparé à la moyenne des joueurs de l’équipe (100 % = dans la moyenne). Balles perdues et fautes : l’inverse, moins c’est mieux.')}
        {row('p2', 'Réussite à 2 points', 'Pourcentage de tirs réussis.')}
        {row('p3', 'Réussite à 3 points', 'Pourcentage de tirs réussis.')}
        {row('p1', 'Lancers francs', 'Pourcentage de lancers réussis.')}
        <p className="hint">{t('Entre les deux : bleu (correct). Ces couleurs servent pour toute l’équipe : cartes des joueurs, tableau de bord et fiches de match.')}</p>
        <div className="hstack"><button className="btn ghost" onClick={() => setF(Object.fromEntries(Object.entries(def).map(([k, [a, b]]) => [k, [String(a), String(b)]])) as Record<keyof Th, [string, string]>)}>{t('Valeurs par défaut')}</button>
          <button className="btn volt grow" disabled={busy || bad.length > 0} onClick={async () => { setBusy(true); await onSave(next); setBusy(false); }}>{t('Enregistrer')}</button></div>
      </div>
    </Sheet>
  );
}

/** Stats avancées de l'équipe et sa progression (3 derniers matchs contre les précédents) */
function TeamAdv({ games }: { games: Parameters<typeof teamView>[0] }) {
  const v = teamView(games);
  return <AdvStats title="Stats avancées de l’équipe" groups={v.groups} cmp={v.cmp} team />;
}

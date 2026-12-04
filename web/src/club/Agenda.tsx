// Espace Club · Agenda : un seul calendrier pour les entraînements et les matchs de mes équipes (filtre par équipe).
// C'est ici qu'on crée et prépare les entraînements, et qu'on prend les présences (attendance/{entraînement}).
import { useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn, locale } from '../lib/i18n';
import { loadClub, isPlayed, type Game } from '../lib/data';
import { statsSource } from '../lib/statsButton';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { addDays, today } from '../hoopcamp/engine';
import * as A from './api';
import { useClub, playerName, teamName } from './ctx';
import { TrainingSheet, planMin } from './Prep';
import { ExtraSheet, ExtraRow } from './Extra';
import { ConvokeSheet } from './Convoke';
import { EventSheet, EventCard, EventDetail, useEvRights } from './ClubEvents';
import { clubEventsOf, forTeams, type ClubEvent } from './events';
import { convsOf, repliesOf, convId, marksFromReplies, type ConvEvent, type Convocation } from './convoc';

const PAST = 21, AHEAD = 60;
type Item = { kind: 'ev'; d: string; time: string; e: ClubEvent } | { kind: 'tr'; d: string; time: string; tr: A.Training } | { kind: 'game'; d: string; time: string; g: Game } | { kind: 'x'; d: string; time: string; x: A.ExtraGame };

export function Agenda() {
  const k = useClub();
  const [team, setTeam] = useState<string>(() => { try { return sessionStorage.getItem('espace-agenda-equipe') ?? ''; } catch { return ''; } });
  const pickTeam = (x: string) => { setTeam(x); try { sessionStorage.setItem('espace-agenda-equipe', x); } catch { /* */ } };
  // Admin : toutes les équipes du club ; coach : les siennes. Équipes que je coache en premier.
  const all = [...k.coachTeamIds, ...k.teamIds.filter((x) => !k.coachTeamIds.includes(x))];
  const ids = team && all.includes(team) ? [team] : k.isClubAdmin && k.coachTeamIds.length ? k.coachTeamIds : all;
  const editable = ids.filter((x) => k.canEdit(x));
  const from = addDays(today(), -PAST);
  const tr = useAsync(() => (ids.length ? A.trainingsOf(ids, from) : Promise.resolve([])), [ids.join()]);
  const att = useAsync(() => (editable.length ? A.attendanceOf(editable) : Promise.resolve([])), [editable.join()]);
  const games = useAsync(async () => (k.club ? (await loadClub(k.club.id)).games : []), [k.club?.id]);
  // Matchs amicaux, tournois et événements ajoutés par les coachs (hors calendrier officiel)
  const extra = useAsync(() => (ids.length ? A.extraGamesOf(ids) : Promise.resolve([])), [ids.join()]);
  const [xOpen, setXOpen] = useState<A.ExtraGame | 'new' | null>(null);
  // Événements du club (tout le club ou plusieurs équipes)
  const evR = useEvRights();
  const evs = useAsync(() => (k.club ? clubEventsOf(String(k.club.id), from) : Promise.resolve([] as ClubEvent[])), [k.club?.id]);
  const [evEdit, setEvEdit] = useState<ClubEvent | 'new' | null>(null);
  const [evOpen, setEvOpen] = useState<ClubEvent | null>(null);
  const [open, setOpen] = useState<A.Training | 'new' | null>(null);
  const [pres, setPres] = useState<A.Training | null>(null);
  const [past, setPast] = useState(false);
  // Convocations des équipes que je gère (coach, admin) : bouton « Convoquer » sur ce qui arrive
  const convs = useAsync(() => (editable.length ? convsOf(editable) : Promise.resolve([] as Convocation[])), [editable.join()]);
  const [conv, setConv] = useState<ConvEvent | null>(null);
  const convOf = (team: string, ref: string) => (convs.data ?? []).find((c) => c.id === convId(team, ref));
  const items = useMemo<Item[]>(() => {
    const l: Item[] = (tr.data ?? []).map((x) => ({ kind: 'tr', d: x.date, time: x.start_time ?? '', tr: x }));
    for (const g of games.data ?? []) if ((ids.includes(String(g.h)) || ids.includes(String(g.a))) && g.d >= from && g.d <= addDays(today(), AHEAD)) l.push({ kind: 'game', d: g.d, time: g.t, g });
    for (const x of extra.data ?? []) if (x.date >= from) l.push({ kind: 'x', d: x.date, time: x.time ?? '', x });
    for (const e of evs.data ?? []) if (forTeams(e, team ? [team] : all)) l.push({ kind: 'ev', d: (e.end_date && e.date < today() && e.end_date >= today()) ? today() : e.date, time: e.time ?? '', e });
    return l.sort((a, b) => (a.d + a.time).localeCompare(b.d + b.time));
  }, [tr.data, games.data, extra.data, evs.data, ids.join(), team]); // eslint-disable-line react-hooks/exhaustive-deps
  const upcoming = items.filter((x) => x.d >= today()), before = items.filter((x) => x.d < today()).reverse();
  const todo = before.filter((x) => x.kind === 'tr' && k.canEdit(x.tr.team_id) && !(att.data ?? []).some((a) => a.id === x.tr.id)).length;
  if (!all.length) return <Empty ill="calendar" title={t('Aucune équipe liée à ton compte.')} text={t('L’admin du club t’attribue tes équipes.')} />;
  const convBtn = (ev: ConvEvent) => (ev.date >= today() && k.canEdit(ev.team_id) ? <ConvPill c={convOf(ev.team_id, ev.ref)} onClick={() => setConv(ev)} /> : null);
  const row = (x: Item) => x.kind === 'ev' ? <EventCard key={`e${x.e.id}`} e={x.e} onOpen={() => setEvOpen(x.e)} />
    : x.kind === 'tr' ? <TrainingRow key={`t${x.tr.id}`} x={x.tr} many={ids.length > 1} att={(att.data ?? []).find((a) => a.id === x.tr.id)} onOpen={() => setOpen(x.tr)} onPres={() => setPres(x.tr)} conv={convBtn(trEvent(x.tr))} />
    : x.kind === 'x' ? <ExtraRow key={`x${x.x.id}`} x={x.x} many={ids.length > 1} onOpen={() => setXOpen(x.x)} conv={convBtn(xEvent(x.x))} />
    : <GameItem key={`g${x.g.id}`} g={x.g} ids={ids} many={ids.length > 1} conv={(mine) => convBtn(gEvent(x.g, mine))} />;
  return (
    <>
      <section className="hc-hero small"><div className="hc-kick"><Ico n="calendar" />{t('Agenda')}</div><h2>{t('Entraînements et matchs')}</h2>
        <p>{t('Crée et prépare tes entraînements, prends les présences. Les matchs officiels viennent du calendrier ; ajoute toi-même les matchs amicaux, tournois et événements.')}</p></section>
      {all.length > 1 && <div className="chips">
        <button className={`chip${!team ? ' on' : ''}`} onClick={() => pickTeam('')}>{k.isClubAdmin && k.coachTeamIds.length ? t('Mes équipes') : t('Toutes')}</button>
        {all.map((id) => <button key={id} className={`chip${team === id ? ' on' : ''}`} onClick={() => pickTeam(id)}>{k.team(id)?.cat ?? id}</button>)}
      </div>}
      {editable.length > 0 && <div className="ag-add"><button className="btn volt" onClick={() => setOpen('new')}><Ico n="calendarAdd" />{t('Ajouter un entraînement')}</button>
        <button className="btn secondary" onClick={() => setXOpen('new')}><Ico n="scoreboard" />{t('Match amical, tournoi, événement')}</button>
        <button className="btn secondary" onClick={() => setEvEdit('new')}><Ico n="club" />{evR.admin ? t('Événement du club') : t('Événement pour mes équipes')}</button></div>}
      {todo > 0 && <button className="row-card mt" onClick={() => setPast(true)}><Ico n="checkCircle" /><span className="grow"><b>{tn(todo, '{n} entraînement sans présences', '{n} entraînements sans présences')}</b><small>{t('Dans les 3 dernières semaines')}</small></span><span className="chev">›</span></button>}
      <h3 className="group-title mt">{t('À venir')}</h3>
      {tr.loading || games.loading || extra.loading || evs.loading ? <Skeleton n={3} /> : !upcoming.length ? <p className="hint">{t('Rien de prévu pour l’instant.')}</p> : <div className="group">{upcoming.map(row)}</div>}
      <button className="btn small ghost mt" onClick={() => setPast(!past)}>{past ? t('Masquer le passé') : t('Voir les 3 dernières semaines')}</button>
      {past && (before.length ? <div className="group mt">{before.map(row)}</div> : <p className="hint">{t('Rien ces 3 dernières semaines.')}</p>)}
      {open && <TrainingSheet tr={open === 'new' ? undefined : open} teamIds={editable.length ? editable : ids} onClose={() => setOpen(null)} onSaved={() => tr.reload()} />}
      {xOpen && <ExtraSheet x={xOpen === 'new' ? undefined : xOpen} teamIds={editable.length ? editable : ids} onClose={() => setXOpen(null)} onSaved={() => extra.reload()} />}
      {evEdit && <EventSheet ev={evEdit === 'new' ? undefined : evEdit} onClose={() => setEvEdit(null)} onSaved={() => evs.reload()} />}
      {evOpen && <EventDetail e={evOpen} onClose={() => setEvOpen(null)} onEdit={() => { setEvEdit(evOpen); setEvOpen(null); }} />}
      {conv && <ConvokeSheet ev={conv} onClose={() => setConv(null)} onSaved={() => convs.reload()} />}
      {pres && <PresenceSheet tr={pres} cur={(att.data ?? []).find((a) => a.id === pres.id)} onClose={() => setPres(null)} onSaved={() => { setPres(null); att.reload(); }} />}
    </>
  );
}

const chip = (d: string) => <span className="date-chip"><b>{+d.slice(8)}</b><small>{new Date(`${d}T12:00`).toLocaleDateString(locale(), { month: 'short' })}</small></span>;
function TrainingRow({ x, many, att, onOpen, onPres, conv }: { x: A.Training; many: boolean; att?: A.Attendance; onOpen: () => void; onPres: () => void; conv?: React.ReactNode }) {
  const k = useClub();
  const edit = k.canEdit(x.team_id), n = x.plan?.length ?? 0, started = x.date <= today();
  const m = att ? Object.values(att.marks) : [], here = m.filter((v) => v === 'p' || v === 'r').length;
  return (
    <div className="row ag-row">
      {chip(x.date)}
      <button className="grow ag-main" onClick={edit ? onOpen : undefined} disabled={!edit}>
        <span className="nm"><span className="ag-kind tr">{t('Entraînement')}</span>{x.focus ? ` · ${x.focus}` : ''}{many && k.team(x.team_id) ? ` · ${k.team(x.team_id)!.cat}` : ''}</span>
        <span className="sub">{x.start_time}{x.end_time ? `–${x.end_time}` : ''}{x.location ? ` · ${x.location}` : ''}</span>
        {edit && !started && <span className={`prep-pill${n ? ' ok' : ''}`}>{n ? `✓ ${tn(n, '{n} exercice', '{n} exercices')} · ${planMin(x.plan)} min` : t('À préparer')}</span>}
      </button>
      {edit && started && <button className={`prep-pill${att ? ' ok' : ''}`} onClick={onPres}>{att ? `✓ ${here}/${m.length}` : t('Présences')}</button>}
      {!started && conv}
    </div>
  );
}
function GameItem({ g, ids, many, conv }: { g: Game; ids: string[]; many: boolean; conv?: (mine: string) => React.ReactNode }) {
  const k = useClub();
  const mine = ids.find((x) => x === String(g.h) || x === String(g.a))!, home = String(g.h) === mine, played = isPlayed(g);
  const us = home ? g.hs : g.as, them = home ? g.as : g.hs;
  return (
    <div className="row ag-row">
      {chip(g.d)}
      <a className="grow ag-main" href={played && statsSource(g.id) ? `#/espace/stats/${g.s}-${g.id}` : `#/match/${g.s}/${g.id}`}>
        <span className="nm ellipsis"><span className="ag-kind game">{t('Match')}</span> {home ? t('vs {o}', { o: g.an }) : t('à {o}', { o: g.hn })}</span>
        <span className="sub">{played ? `${us! > them! ? t('V') : t('D')} ${us}-${them}` : g.t}{many ? ` · ${k.team(mine)?.cat ?? ''}` : ''}{g.v ? ` · ${g.v}` : ''}</span>
      </a>
      {played && k.canEdit(mine) && statsSource(g.id) && <a className="prep-pill" href={`#/espace/stats/${g.s}-${g.id}`}>{t('Stats')}</a>}
      {!played && conv?.(mine)}
    </div>
  );
}

const MARKS: { m: A.Mark; label: string; short: string }[] = [{ m: 'p', label: 'Présent', short: 'P' }, { m: 'r', label: 'En retard', short: 'R' }, { m: 'e', label: 'Excusé', short: 'E' }, { m: 'a', label: 'Absent', short: 'A' }];
/** Présences d'un entraînement : un geste par joueur (présent par défaut avec « Tous présents ») */
function PresenceSheet({ tr, cur, onClose, onSaved }: { tr: A.Training; cur?: A.Attendance; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const k = useClub();
  const ps = useAsync(() => A.playersOfTeam(tr.team_id), [tr.team_id]);
  const [marks, setMarks] = useState<Record<string, A.Mark>>(cur?.marks ?? {});
  // Pas encore de présences : pré-remplies avec les réponses à la convocation (présent → P, absent → E) ; le coach confirme
  const pre = useAsync(async () => {
    if (cur) return 0;
    const m = marksFromReplies(await repliesOf(convId(tr.team_id, `t${tr.id}`)));
    if (Object.keys(m).length) setMarks((x) => (Object.keys(x).length ? x : m));
    return Object.keys(m).length;
  }, [tr.id]);
  const [busy, setBusy] = useState(false);
  const list = (ps.data ?? []).sort((a, b) => playerName(a).localeCompare(playerName(b)));
  const n = (m: A.Mark) => Object.values(marks).filter((x) => x === m).length;
  const save = async () => {
    setBusy(true);
    try { await A.saveAttendance(tr, Object.fromEntries(Object.entries(marks).filter(([id]) => list.some((p) => p.id === id))), s.user!.uid); s.toast(t('Présences enregistrées.')); onSaved(); }
    catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Présences')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ marginTop: 0 }}>{new Date(`${tr.date}T12:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })} · {teamName(k.team(tr.team_id))}{tr.start_time ? ` · ${tr.start_time}` : ''}</p>
        {ps.loading ? <Skeleton n={3} /> : !list.length ? <Empty ill="users" title={t('Aucun joueur dans l’équipe')} text={t('Ajoute les joueurs dans Équipe › Joueurs.')} /> : <>
          <div className="hstack"><button className="btn small secondary" onClick={() => setMarks(Object.fromEntries(list.map((p) => [p.id, marks[p.id] && marks[p.id] !== 'p' ? marks[p.id] : 'p'])))}>{t('Tous présents')}</button>
            <span className="muted" style={{ fontSize: 13 }}>{MARKS.map((x) => `${n(x.m)} ${t(x.label).toLowerCase()}`).join(' · ')}</span></div>
          <div className="group">{list.map((p) => (
            <div key={p.id} className="row pres-row"><span className="grow nm">{playerName(p)}</span>
              <span className="pres-seg" role="radiogroup" aria-label={playerName(p)}>{MARKS.map((x) => (
                <button key={x.m} role="radio" aria-checked={marks[p.id] === x.m} className={`pm pm-${x.m}${marks[p.id] === x.m ? ' on' : ''}`} title={t(x.label)} aria-label={t(x.label)}
                  onClick={() => setMarks({ ...marks, [p.id]: x.m })}>{t(x.short)}</button>))}</span></div>))}</div>
          {!!pre.data && <p className="hint">{t('Pré-rempli avec les réponses à la convocation (absent = excusé). Vérifie puis enregistre.')}</p>}
          <p className="hint">{t('P présent · R en retard · E excusé · A absent. Visible seulement par les coachs de l’équipe et l’admin du club.')}</p>
          <button className="btn volt" disabled={busy || !Object.keys(marks).length} onClick={save}>{t('Enregistrer')}</button>
        </>}
      </div>
    </Sheet>
  );
}

/** Ce que l'on convoque, pour chaque ligne de l'Agenda */
const trEvent = (x: A.Training): ConvEvent => ({ team_id: x.team_id, ref: `t${x.id}`, kind: 'training', date: x.date, time: x.start_time, title: x.focus ?? '', location: x.location });
const xEvent = (x: A.ExtraGame): ConvEvent => ({ team_id: x.team_id, ref: `x${x.gid}`, kind: x.kind === 'evenement' ? 'event' : 'match', date: x.date, time: x.time, title: x.opp, location: x.location });
const gEvent = (g: Game, mine: string): ConvEvent => ({ team_id: mine, ref: `g${g.id}`, kind: 'match', date: g.d, time: g.t || undefined, title: String(g.h) === mine ? g.an : g.hn, location: g.v || undefined });
function ConvPill({ c, onClick }: { c?: Convocation; onClick: () => void }) {
  return <button className={`prep-pill${c ? ' ok' : ''}`} onClick={onClick}>{c ? `✓ ${tn(c.pids.length, '{n} convoqué', '{n} convoqués')}` : t('Convoquer')}</button>;
}

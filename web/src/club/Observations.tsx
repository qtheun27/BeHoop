// Fiche joueur · Observations du coach : tout au même endroit, en haut de la fiche.
// Notes libres (générales, entraînement, match, amical, tournoi) + notes écrites sur une feuille de stats ou importées.
import { useState } from 'react';
import { useSession } from '../lib/session';
import { t } from '../lib/i18n';
import { PreviewError } from '../lib/preview';
import { Sheet, Skeleton, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { addDays, today } from '../hoopcamp/engine';
import { loadClub } from '../lib/data';
import { fmtDay } from './Team';
import { useClub } from './ctx';
import * as A from './api';
import { clubEventsOf, forTeams } from './events';
import type { CoachNotes } from './teamStats';
import { OBS_KINDS, playerNotesOf, savePlayerNote, deletePlayerNote, type ObsKind, type PlayerNote } from './obs';

const kindLabel = (k: ObsKind) => t(OBS_KINDS.find((x) => x.k === k)?.label ?? 'Général');
const short = (n?: string | null) => { const p = (n ?? '').trim().split(/\s+/); return p[0] ? `${p[0]}${p[1] ? ` ${p[1][0].toUpperCase()}.` : ''}` : ''; };

type Row = { key: string; date: string; badge: string; ctx: string; text: string; by?: string; free?: PlayerNote; match?: CoachNotes };

export function Observations({ pid, teamId, name, canWrite, matchNotes, onEditMatch }: { pid: string; teamId: string; name: string; canWrite: boolean;
  matchNotes: CoachNotes[] | null; onEditMatch: (n: CoachNotes) => void }) {
  const free = useAsync(() => playerNotesOf(teamId, pid).catch(() => null), [teamId, pid]);
  const [edit, setEdit] = useState<PlayerNote | 'new' | null>(null);
  if (free.loading) return <><h3 className="group-title mt">{t('Observations du coach')}</h3><Skeleton n={1} /></>;
  if (free.data === null && matchNotes === null) return null; // pas le droit de lire
  const rows: Row[] = [
    ...(free.data ?? []).map((n) => ({ key: `f${n.id}`, date: n.date, badge: kindLabel(n.kind), ctx: n.label ?? '', text: n.text, by: n.by_name, free: n })),
    ...(matchNotes ?? []).filter((n) => n.players?.[pid]).map((n) => ({ key: `m${n.id}`, date: n.date ?? '', badge: t('Match'), ctx: n.opp ? t('contre {o}', { o: n.opp }) : '', text: n.players![pid], match: n })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="obs">
      <div className="obs-head"><h3 className="group-title">{t('Observations du coach')}</h3><span className="obs-lock"><Ico n="lock" />{t('Privé')}</span></div>
      {canWrite && <button className="obs-new" onClick={() => setEdit('new')}><Ico n="edit" /><span><b>{t('Écrire une observation')}</b><small>{t('Générale, entraînement, match, amical ou tournoi')}</small></span><Ico n="plus" /></button>}
      {!rows.length ? <p className="hint">{canWrite ? t('Aucune observation pour {n} pour l’instant.', { n: name }) : t('Aucune observation.')}</p>
        : <div className="group">{rows.map((r) => (
          <button key={r.key} className="row note-row" disabled={!canWrite} onClick={() => (r.free ? setEdit(r.free) : r.match && onEditMatch(r.match))}>
            <span className="grow"><span className="sub"><span className="obs-badge">{r.badge}</span> {r.free?.label ? r.ctx : <>{r.date ? fmtDay(r.date) : ''}{r.ctx ? ` · ${r.ctx}` : ''}</>}{r.by ? ` · ${r.by}` : ''}</span>
              <span className="note-txt">{r.text}</span></span>{canWrite && <Ico n="edit" />}</button>))}</div>}
      {!canWrite && <p className="hint">{t('Lecture seule : seuls les coachs de l’équipe écrivent les observations.')}</p>}
      {edit && <ObsSheet n={edit === 'new' ? undefined : edit} pid={pid} teamId={teamId} name={name} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); free.reload(); }} />}
    </section>
  );
}

/** Ce qu'on peut relier à une observation : matchs (officiels, amicaux, tournois), entraînements, événements du club — des 4 derniers mois jusqu'à aujourd'hui */
interface Ctx { ref: string; kind: ObsKind; date: string; time: string; label: string }
function useObsCtx(teamId: string) {
  const k = useClub();
  const clubId = k?.club?.id;
  return useAsync(async (): Promise<Ctx[]> => {
    const from = addDays(today(), -120), to = today();
    const vs = (o: string) => (o ? ` · ${t('contre {o}', { o })}` : '');
    const [club, extra, tr, ev] = await Promise.all([
      clubId ? loadClub(clubId).then((c) => c.games).catch(() => []) : Promise.resolve([]),
      A.extraGamesOf([teamId]).catch(() => []), A.trainingsOf([teamId], from).catch(() => []),
      clubId ? clubEventsOf(String(clubId), from).catch(() => []) : Promise.resolve([])]);
    const out: Ctx[] = [
      ...club.filter((g) => String(g.h) === teamId || String(g.a) === teamId).map((g) => ({ ref: `g:${g.id}`, kind: 'match' as ObsKind, date: g.d, time: g.t ?? '',
        label: `${t('Match')} · ${fmtDay(g.d)}${vs(String(g.h) === teamId ? g.an : g.hn)}` })),
      ...extra.map((x) => ({ ref: `g:${x.gid}`, kind: (x.kind === 'amical' ? 'friendly' : x.kind === 'tournoi' ? 'tournament' : 'general') as ObsKind, date: x.date, time: x.time ?? '',
        label: `${x.kind === 'amical' ? t('Amical') : x.kind === 'tournoi' ? (x.tournament || t('Tournoi')) : t('Événement')} · ${fmtDay(x.date)}${vs(x.opp)}` })),
      ...tr.map((x) => ({ ref: `t:${x.id}`, kind: 'training' as ObsKind, date: x.date, time: x.start_time ?? '', label: `${t('Entraînement')} · ${fmtDay(x.date)}${x.start_time ? ` · ${x.start_time}` : ''}` })),
      ...ev.filter((e) => forTeams(e, [teamId])).map((e) => ({ ref: `e:${e.id}`, kind: 'general' as ObsKind, date: e.date, time: e.time ?? '', label: `${e.title} · ${fmtDay(e.date)}` })),
    ];
    return out.filter((c) => c.date >= from && c.date <= to).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }, [clubId, teamId]);
}

function ObsSheet({ n, pid, teamId, name, onClose, onSaved }: { n?: PlayerNote; pid: string; teamId: string; name: string; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [text, setText] = useState(n?.text ?? '');
  const [kind, setKind] = useState<ObsKind>(n?.kind ?? 'general');
  const [date, setDate] = useState(n?.date ?? today());
  const [busy, setBusy] = useState(false);
  const ctx = useObsCtx(teamId);
  // Lien : celui de l'observation, sinon (nouvelle) ce qui est le plus proche d'aujourd'hui (la liste est triée du plus récent au plus ancien)
  const [ref, setRef] = useState<string | null>(n ? n.ref ?? '' : null);
  const opts: Ctx[] = [...(ctx.data ?? [])];
  if (n?.ref && !opts.some((c) => c.ref === n.ref)) opts.unshift({ ref: n.ref, kind: n.kind, date: n.date, time: '', label: n.label ?? n.ref });
  const cur = ref === null ? (ctx.data?.[0] ?? null) : opts.find((c) => c.ref === ref) ?? null;
  const kindNow = cur ? cur.kind : kind, dateNow = cur ? cur.date : date;
  const pick = (r: string) => { setRef(r); const c = opts.find((x) => x.ref === r); if (c) { setKind(c.kind); setDate(c.date); } };
  const pickKind = (k: ObsKind) => { setKind(k); if (cur?.kind !== k) { const c = opts.find((x) => x.kind === k); setRef(c?.ref ?? ''); if (c) setDate(c.date); } };
  const save = async () => {
    setBusy(true);
    try { await savePlayerNote({ id: n?.id, teamId, pid, text, kind: kindNow, date: dateNow, by: n?.by ?? s.user!.uid, by_name: n?.by_name ?? short(s.profile?.displayName), ref: cur?.ref, label: cur?.label }); s.toast(t('Observation enregistrée.')); onSaved(); }
    catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!n || !confirm(t('Supprimer cette observation ?'))) return;
    try { await deletePlayerNote(n.id); onSaved(); } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); }
  };
  return (
    <Sheet title={t('Observation · {n}', { n: name })} onClose={onClose}>
      <div className="form">
        <div className="chips wrap" role="radiogroup">{OBS_KINDS.map((x) => <button key={x.k} role="radio" aria-checked={kindNow === x.k} className={`chip${kindNow === x.k ? ' on' : ''}`} onClick={() => pickKind(x.k)}>{t(x.label)}</button>)}</div>
        <label className="lbl">{t('Lié à')}
          {ctx.loading ? <Skeleton n={1} /> : <select className="field" value={cur?.ref ?? ''} onChange={(e) => pick(e.target.value)}>
            <option value="">{t('Rien de précis')}</option>
            {OBS_KINDS.filter((x) => opts.some((c) => c.kind === x.k)).map((x) => <optgroup key={x.k} label={t(x.label)}>
              {opts.filter((c) => c.kind === x.k).map((c) => <option key={c.ref} value={c.ref}>{c.label}</option>)}</optgroup>)}
          </select>}</label>
        {!cur && <label className="lbl">{t('Date')}<input className="field" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} /></label>}
        <textarea className="field" rows={6} autoFocus maxLength={1500} placeholder={t('Ce que tu as remarqué : points forts, à travailler, attitude…')} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="hint" style={{ marginTop: 0 }}>{t('Visible seulement par les coachs de l’équipe (et par l’administrateur BeHoop, en lecture). Ni le joueur ni ses parents ne la voient.')}</p>
        <button className="btn volt" disabled={busy || !text.trim()} onClick={save}>{t('Enregistrer')}</button>
        {n && <button className="btn ghost danger" onClick={del}>{t('Supprimer')}</button>}
      </div>
    </Sheet>
  );
}

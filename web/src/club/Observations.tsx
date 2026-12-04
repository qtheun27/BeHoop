// Fiche joueur · Observations du coach : tout au même endroit, en haut de la fiche.
// Notes libres (générales, entraînement, match, amical, tournoi) + notes écrites sur une feuille de stats ou importées.
import { useState } from 'react';
import { useSession } from '../lib/session';
import { t } from '../lib/i18n';
import { PreviewError } from '../lib/preview';
import { Sheet, Skeleton, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { today } from '../hoopcamp/engine';
import { fmtDay } from './Team';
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
    ...(free.data ?? []).map((n) => ({ key: `f${n.id}`, date: n.date, badge: kindLabel(n.kind), ctx: '', text: n.text, by: n.by_name, free: n })),
    ...(matchNotes ?? []).filter((n) => n.players?.[pid]).map((n) => ({ key: `m${n.id}`, date: n.date ?? '', badge: t('Match'), ctx: n.opp ? t('contre {o}', { o: n.opp }) : '', text: n.players![pid], match: n })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="obs">
      <div className="obs-head"><h3 className="group-title">{t('Observations du coach')}</h3><span className="obs-lock"><Ico n="lock" />{t('Privé')}</span></div>
      {canWrite && <button className="obs-new" onClick={() => setEdit('new')}><Ico n="edit" /><span><b>{t('Écrire une observation')}</b><small>{t('Générale, entraînement, match, amical ou tournoi')}</small></span><Ico n="plus" /></button>}
      {!rows.length ? <p className="hint">{canWrite ? t('Aucune observation pour {n} pour l’instant.', { n: name }) : t('Aucune observation.')}</p>
        : <div className="group">{rows.map((r) => (
          <button key={r.key} className="row note-row" disabled={!canWrite} onClick={() => (r.free ? setEdit(r.free) : r.match && onEditMatch(r.match))}>
            <span className="grow"><span className="sub"><span className="obs-badge">{r.badge}</span> {r.date ? fmtDay(r.date) : ''}{r.ctx ? ` · ${r.ctx}` : ''}{r.by ? ` · ${r.by}` : ''}</span>
              <span className="note-txt">{r.text}</span></span>{canWrite && <Ico n="edit" />}</button>))}</div>}
      {!canWrite && <p className="hint">{t('Lecture seule : seuls les coachs de l’équipe écrivent les observations.')}</p>}
      {edit && <ObsSheet n={edit === 'new' ? undefined : edit} pid={pid} teamId={teamId} name={name} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); free.reload(); }} />}
    </section>
  );
}

function ObsSheet({ n, pid, teamId, name, onClose, onSaved }: { n?: PlayerNote; pid: string; teamId: string; name: string; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [text, setText] = useState(n?.text ?? '');
  const [kind, setKind] = useState<ObsKind>(n?.kind ?? 'general');
  const [date, setDate] = useState(n?.date ?? today());
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await savePlayerNote({ id: n?.id, teamId, pid, text, kind, date, by: n?.by ?? s.user!.uid, by_name: n?.by_name ?? short(s.profile?.displayName) }); s.toast(t('Observation enregistrée.')); onSaved(); }
    catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!n || !confirm(t('Supprimer cette observation ?'))) return;
    try { await deletePlayerNote(n.id); onSaved(); } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); }
  };
  return (
    <Sheet title={t('Observation · {n}', { n: name })} onClose={onClose}>
      <div className="form">
        <div className="chips wrap" role="radiogroup">{OBS_KINDS.map((x) => <button key={x.k} role="radio" aria-checked={kind === x.k} className={`chip${kind === x.k ? ' on' : ''}`} onClick={() => setKind(x.k)}>{t(x.label)}</button>)}</div>
        <label className="lbl">{t('Date')}<input className="field" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} /></label>
        <textarea className="field" rows={6} autoFocus maxLength={1500} placeholder={t('Ce que tu as remarqué : points forts, à travailler, attitude…')} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="hint" style={{ marginTop: 0 }}>{t('Visible seulement par les coachs de l’équipe (et par l’administrateur BeHoop, en lecture). Ni le joueur ni ses parents ne la voient.')}</p>
        <button className="btn volt" disabled={busy || !text.trim()} onClick={save}>{t('Enregistrer')}</button>
        {n && <button className="btn ghost danger" onClick={del}>{t('Supprimer')}</button>}
      </div>
    </Sheet>
  );
}

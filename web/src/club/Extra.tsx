// Espace Club · matchs hors calendrier officiel : match amical, tournoi, autre événement (stage, réunion…).
// Ajoutés par le coach dans l'Agenda (collection extraGames). Un match amical / de tournoi a sa feuille de stats (série 0),
// comptée à part du championnat. Un événement n'a pas de stats.
import { useState } from 'react';
import { useSession } from '../lib/session';
import { t, locale } from '../lib/i18n';
import { Sheet } from '../ui/kit';
import { today } from '../hoopcamp/engine';
import * as A from './api';
import { useClub, teamName } from './ctx';

export const KIND_LABEL: Record<A.ExtraGame['kind'], string> = { amical: 'Amical', tournoi: 'Tournoi', evenement: 'Événement' };
const num = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.min(250, Math.round(Number(v)))) );

export function ExtraSheet({ x, kind0, teamIds, onClose, onSaved }: { x?: A.ExtraGame; kind0?: A.ExtraGame['kind']; teamIds: string[]; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const k = useClub();
  const [f, setF] = useState({ team_id: x?.team_id ?? teamIds[0] ?? '', kind: x?.kind ?? kind0 ?? 'amical', date: x?.date ?? today(), time: x?.time ?? '',
    opp: x?.opp ?? '', tournament: x?.tournament ?? '', home: x?.home ?? true, location: x?.location ?? '',
    us: x?.us != null ? String(x.us) : '', them: x?.them != null ? String(x.them) : '' });
  const [busy, setBusy] = useState(false);
  const ev = f.kind === 'evenement', past = f.date <= today();
  const ok = !!f.team_id && !!f.date && !!f.opp.trim() && (ev || f.us.trim() === '' === (f.them.trim() === ''));
  const save = async () => {
    if (!k.club) return;
    setBusy(true);
    try {
      await A.saveExtraGame({ id: x?.id, team_id: f.team_id, club_id: String(k.club.id), kind: f.kind, date: f.date, time: f.time || undefined, opp: f.opp.trim().slice(0, 80),
        home: ev ? true : f.home, location: f.location.trim().slice(0, 120) || undefined, tournament: f.kind === 'tournoi' ? f.tournament.trim().slice(0, 80) || undefined : undefined,
        us: ev ? null : num(f.us), them: ev ? null : num(f.them), gid: x?.gid ?? A.newGid(), created_by: x?.created_by ?? s.user!.uid });
      s.toast(t('Enregistré.')); onSaved(); onClose();
    } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!x || !confirm(t('Supprimer de l’agenda ? La feuille de stats éventuelle reste enregistrée.'))) return;
    try { await A.deleteExtraGame(x.id); onSaved(); onClose(); } catch { s.toast(t('Accès refusé.')); }
  };
  return (
    <Sheet title={x ? t(KIND_LABEL[x.kind]) : t('Ajouter à l’agenda')} onClose={onClose}>
      <div className="form">
        {!x && <div className="seg" role="radiogroup">{(['amical', 'tournoi', 'evenement'] as const).map((kd) => (
          <button key={kd} role="radio" aria-checked={f.kind === kd} className={f.kind === kd ? 'on' : ''} onClick={() => setF({ ...f, kind: kd })}>{t(kd === 'amical' ? 'Match amical' : KIND_LABEL[kd])}</button>))}</div>}
        {teamIds.length > 1 && !x && <label className="lbl">{t('Équipe')}<select className="field" value={f.team_id} onChange={(e) => setF({ ...f, team_id: e.target.value })}>{teamIds.map((id) => <option key={id} value={id}>{teamName(k.team(id)) || id}</option>)}</select></label>}
        {f.kind === 'tournoi' && <input className="field" placeholder={t('Nom du tournoi')} value={f.tournament} maxLength={80} onChange={(e) => setF({ ...f, tournament: e.target.value })} />}
        <input className="field" placeholder={ev ? t('Quoi ? (stage, réunion, fête du club…)') : t('Adversaire')} value={f.opp} maxLength={80} onChange={(e) => setF({ ...f, opp: e.target.value })} />
        <div className="two"><label className="lbl">{t('Date')}<input className="field" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="lbl">{t('Heure')}<input className="field" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label></div>
        {!ev && <div className="seg" role="radiogroup">{[true, false].map((h) => <button key={String(h)} role="radio" aria-checked={f.home === h} className={f.home === h ? 'on' : ''} onClick={() => setF({ ...f, home: h })}>{h ? t('À domicile') : t('À l’extérieur')}</button>)}</div>}
        <input className="field" placeholder={t('Lieu (salle, adresse)')} value={f.location} maxLength={120} onChange={(e) => setF({ ...f, location: e.target.value })} />
        {!ev && past && <><div className="two">
          <label className="lbl">{t('Nos points')}<input className="field" inputMode="numeric" value={f.us} onChange={(e) => setF({ ...f, us: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
          <label className="lbl">{t('Points adverses')}<input className="field" inputMode="numeric" value={f.them} onChange={(e) => setF({ ...f, them: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label></div>
          <p className="hint" style={{ marginTop: 0 }}>{t('Score final (facultatif). Les stats de ce match sont comptées à part du championnat.')}</p></>}
        <button className="btn volt" disabled={busy || !ok} onClick={save}>{t('Enregistrer')}</button>
        {x && <button className="btn ghost danger" onClick={del}>{t('Supprimer')}</button>}
      </div>
    </Sheet>
  );
}

/** Ligne d'agenda d'un match amical / tournoi / événement */
export function ExtraRow({ x, many, onOpen, conv }: { x: A.ExtraGame; many: boolean; onOpen?: () => void; conv?: React.ReactNode }) {
  const k = useClub();
  const played = x.us != null && x.them != null, ev = x.kind === 'evenement', after = x.date <= today();
  const edit = k.canEdit(x.team_id);
  return (
    <div className="row ag-row">
      <span className="date-chip"><b>{+x.date.slice(8)}</b><small>{new Date(`${x.date}T12:00`).toLocaleDateString(locale(), { month: 'short' })}</small></span>
      <button className="grow ag-main" onClick={edit ? onOpen : undefined} disabled={!edit}>
        <span className="nm ellipsis"><span className={`ag-kind ${ev ? 'tr' : 'game'}`}>{t(KIND_LABEL[x.kind])}</span> {ev ? x.opp : x.home ? t('vs {o}', { o: x.opp }) : t('à {o}', { o: x.opp })}</span>
        <span className="sub">{played ? `${x.us! > x.them! ? t('V') : x.us! < x.them! ? t('D') : t('N')} ${x.us}-${x.them}` : x.time ?? ''}{x.kind === 'tournoi' && x.tournament ? ` · ${x.tournament}` : ''}{many && k.team(x.team_id) ? ` · ${k.team(x.team_id)!.cat}` : ''}{x.location ? ` · ${x.location}` : ''}</span>
      </button>
      {!ev && after && edit && <a className="prep-pill" href={`#/espace/stats/0-${x.gid}`}>{t('Stats')}</a>}
      {conv}
    </div>
  );
}

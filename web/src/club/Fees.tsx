// Cotisations : écran de l'admin du club (Club › Cotisations) et carte de la famille (Vestiaire).
// Paiement par virement, en dehors de BeHoop ; l'admin coche ce qu'il reçoit.
import { useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn } from '../lib/i18n';
import { PreviewError } from '../lib/preview';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { today } from '../hoopcamp/engine';
import * as A from './api';
import { useClub, playerName } from './ctx';
import { fmtDay } from './Team';
import { curSeason, feeSettingsOf, saveFeeSettings, feesOf, feeOf, saveFee, deleteFee, remindFees, expected, due, statusOf, structComm, fmtComm, fmtIban, ibanOk, eur,
  type Fee, type FeeSettings, type FeeStatus } from './fees';

const ST_LABEL: Record<FeeStatus | 'late', string> = { due: 'À payer', partial: 'Payé en partie', paid: 'Payé', exempt: 'Exonéré', late: 'En retard' };
interface Row { p: A.Player; amount: number; discount: number; paid: number; status: FeeStatus; late: boolean; fee?: Fee; comm: string }

// ---------- Admin ----------
export function FeesAdmin({ clubId }: { clubId: string }) {
  const s = useSession();
  const k = useClub();
  const d = useAsync(async () => {
    const st = await feeSettingsOf(clubId);
    const [players, fees] = await Promise.all([A.playersOfClub(clubId), st ? feesOf(clubId, st.season) : Promise.resolve([] as Fee[])]);
    return { st, players, fees };
  }, [clubId]);
  const [setup, setSetup] = useState(false);
  const [f, setF] = useState<'all' | 'todo' | 'late' | 'paid' | 'exempt'>('all');
  const [team, setTeam] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const rows: Row[] = useMemo(() => {
    if (!d.data?.st) return [];
    const { st, players, fees } = d.data, exp = expected(players, st), late = !!st.due && st.due < today();
    return players.map((p) => {
      const fee = fees.find((x) => x.player_id === p.id), e = exp.get(p.id)!;
      const amount = fee ? fee.amount : e.amount, discount = fee ? fee.discount ?? 0 : e.discount, paid = fee?.paid ?? 0;
      const status: FeeStatus = fee?.status === 'exempt' ? 'exempt' : due({ amount, discount }) === 0 ? 'exempt' : statusOf(amount, discount, paid);
      return { p, amount, discount, paid, status, late: late && (status === 'due' || status === 'partial'), fee, comm: fee?.comm || structComm(clubId, st.season, p.id) };
    }).sort((a, b) => playerName(a.p).localeCompare(playerName(b.p)));
  }, [d.data, clubId]);
  if (d.loading) return <Skeleton n={4} />;
  const st = d.data?.st;
  if (!st || setup) return <FeeSetup clubId={clubId} cur={st ?? null} onCancel={st ? () => setSetup(false) : undefined} onSaved={() => { setSetup(false); d.reload(); }} />;
  const owed = rows.filter((r) => r.status !== 'exempt');
  const total = owed.reduce((a, r) => a + due(r), 0), got = owed.reduce((a, r) => a + Math.min(r.paid, due(r)), 0);
  const todo = rows.filter((r) => r.status === 'due' || r.status === 'partial');
  const sq = q.trim().toLowerCase().replace(/[+/\s]/g, '');
  const shown = rows.filter((r) => (f === 'all' || (f === 'todo' ? r.status === 'due' || r.status === 'partial' : f === 'late' ? r.late : r.status === f))
    && (!team || String(r.p.team_id ?? '') === team) && (!sq || playerName(r.p).toLowerCase().includes(q.trim().toLowerCase()) || r.comm.includes(sq)));
  const reachable = todo.filter((r) => r.p.account_uid || r.p.parent_uids?.length);
  const remind = async (list: Row[]) => {
    if (!list.length || !confirm(tn(list.length, 'Envoyer un rappel (notification) à la famille de {n} joueur ?', 'Envoyer un rappel (notification) aux familles de {n} joueurs ?'))) return;
    setBusy(true);
    try { const n = await remindFees(clubId, st.season, list.map((r) => r.p.id)); s.toast(tn(n, 'Rappel envoyé à {n} personne.', 'Rappel envoyé à {n} personnes.')); }
    catch { s.toast(t('Envoi impossible pour l’instant.')); } finally { setBusy(false); }
  };
  const cnt = { all: rows.length, todo: todo.length, late: rows.filter((r) => r.late).length, paid: rows.filter((r) => r.status === 'paid').length, exempt: rows.filter((r) => r.status === 'exempt').length };
  return (
    <>
      <section className="fee-sum">
        <div className="fee-sum-top"><span>{t('Saison {s}', { s: st.season.replace('-', '–') })}</span><button className="btn small ghost" onClick={() => setSetup(true)}><Ico n="edit" />{t('Réglages')}</button></div>
        <b className="fee-big">{eur(got)} <small>/ {eur(total)}</small></b>
        <div className="fee-bar"><i style={{ width: `${total ? Math.round((got / total) * 100) : 0}%` }} /></div>
        <div className="fee-sum-l"><span>{t('Encaissé')} · {total ? Math.round((got / total) * 100) : 0} %</span><span>{t('Reste')} {eur(Math.max(0, total - got))}</span></div>
        {st.due && <small className="muted">{t('Échéance : {d}', { d: fmtDay(st.due) })}</small>}
      </section>
      {reachable.length > 0 && <button className="row-card" disabled={busy} onClick={() => remind(f === 'late' ? reachable.filter((r) => r.late) : reachable)}>
        <Ico n="bell" /><span className="grow"><b>{f === 'late' ? t('Rappeler les familles en retard') : t('Rappeler les familles qui doivent encore payer')}</b>
          <small>{tn(f === 'late' ? reachable.filter((r) => r.late).length : reachable.length, 'Notification à {n} famille', 'Notification à {n} familles')}</small></span><span className="chev">›</span></button>}
      <div className="mem-tools mt">
        <input className="field" type="search" placeholder={t('Rechercher…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field" value={team} onChange={(e) => setTeam(e.target.value)} aria-label={t('Équipe')}>
          <option value="">{t('Toutes les équipes')}</option>
          {(k.club?.teams ?? []).map((tm) => <option key={tm.id} value={String(tm.id)}>{tm.cat}</option>)}
        </select>
      </div>
      <div className="chips scroll" role="radiogroup">
        {(['all', 'todo', 'late', 'paid', 'exempt'] as const).map((x) => <button key={x} role="radio" aria-checked={f === x} className={`chip${f === x ? ' on' : ''}`} onClick={() => setF(x)}>
          {x === 'all' ? t('Tous') : x === 'todo' ? t('À payer') : t(ST_LABEL[x])} <small>{cnt[x]}</small></button>)}
      </div>
      {!rows.length ? <Empty ill="users" title={t('Aucun joueur')} text={t('Ajoute les joueurs dans Club › Joueurs : leur cotisation apparaît ici.')} />
        : !shown.length ? <p className="hint">{t('Personne ne correspond.')}</p> : (
          <div className="group">{shown.map((r) => (
            <button key={r.p.id} className="row" onClick={() => setOpen(r)}>
              <span className="grow"><span className="nm">{playerName(r.p)}</span>
                <span className="sub">{r.p.team_id && k.team(r.p.team_id) ? `${k.team(r.p.team_id)!.cat} · ` : ''}{r.status === 'exempt' ? t('Exonéré') : r.status === 'partial' ? t('{a} reçus sur {b}', { a: eur(r.paid), b: eur(due(r)) }) : eur(due(r))}{r.discount > 0 && r.status !== 'exempt' ? ` · ${t('réduction famille')}` : ''}</span></span>
              <span className={`fee-st s-${r.late ? 'late' : r.status}`}>{t(ST_LABEL[r.late ? 'late' : r.status])}</span>
            </button>))}</div>)}
      {open && <FeeSheet clubId={clubId} st={st} r={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); d.reload(); }} onRemind={() => remind([open])} />}
    </>
  );
}

function FeeSheet({ clubId, st, r, onClose, onSaved, onRemind }: { clubId: string; st: FeeSettings; r: Row; onClose: () => void; onSaved: () => void; onRemind: () => void }) {
  const s = useSession();
  const [amount, setAmount] = useState(String(r.amount));
  const [discount, setDiscount] = useState(String(r.discount));
  const [paid, setPaid] = useState(String(r.paid || ''));
  const [paidAt, setPaidAt] = useState(r.fee?.paid_at || today());
  const [exempt, setExempt] = useState(r.status === 'exempt' && !!r.fee);
  const [busy, setBusy] = useState(false);
  const num = (x: string) => Math.max(0, Math.round((Number(x.replace(',', '.')) || 0) * 100) / 100);
  const toPay = Math.max(0, num(amount) - num(discount));
  const save = async (over?: { paid?: number; exempt?: boolean }) => {
    const p = over?.paid ?? num(paid), ex = over?.exempt ?? exempt;
    setBusy(true);
    try {
      await saveFee({ club_id: String(clubId), player_id: r.p.id, team_id: r.p.team_id ?? null, season: st.season, amount: num(amount), discount: Math.min(num(discount), num(amount)), paid: p,
        status: ex ? 'exempt' : statusOf(num(amount), num(discount), p), paid_at: p > 0 ? paidAt : '', comm: r.comm }, s.user!.uid);
      s.toast(t('Enregistré.')); onSaved();
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const reset = async () => { if (!r.fee || !confirm(t('Effacer ce qui a été noté pour ce joueur (montant, paiement) ?'))) return; try { await deleteFee(r.fee.id); onSaved(); } catch { s.toast(t('Accès refusé.')); } };
  return (
    <Sheet title={playerName(r.p)} onClose={onClose}>
      <div className="form">
        <div className="fee-comm"><small>{t('Communication structurée')}</small><b>{fmtComm(r.comm)}</b></div>
        <div className="fee-2">
          <label className="lbl">{t('Montant (€)')}<input className="field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="lbl">{t('Réduction (€)')}<input className="field" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
        </div>
        <p className="hint" style={{ margin: 0 }}>{t('À payer : {a}', { a: eur(toPay) })}</p>
        <div className="fee-2">
          <label className="lbl">{t('Reçu (€)')}<input className="field" inputMode="decimal" placeholder="0" value={paid} onChange={(e) => setPaid(e.target.value)} /></label>
          <label className="lbl">{t('Reçu le')}<input className="field" type="date" max={today()} value={paidAt} onChange={(e) => setPaidAt(e.target.value || today())} /></label>
        </div>
        <label className="hstack" style={{ fontSize: 14 }}><input type="checkbox" checked={exempt} onChange={(e) => setExempt(e.target.checked)} />{t('Exonéré (rien à payer)')}</label>
        <button className="btn volt" disabled={busy} onClick={() => save({ paid: toPay, exempt: false })}><Ico n="check" />{t('Payé en entier ({a})', { a: eur(toPay) })}</button>
        <button className="btn secondary" disabled={busy} onClick={() => save()}>{t('Enregistrer')}</button>
        {(r.status === 'due' || r.status === 'partial') && (r.p.account_uid || r.p.parent_uids?.length) ? <button className="btn ghost" disabled={busy} onClick={onRemind}><Ico n="bell" />{t('Envoyer un rappel à la famille')}</button> : null}
        {r.fee && <button className="btn ghost danger" onClick={reset}>{t('Remettre à zéro')}</button>}
      </div>
    </Sheet>
  );
}

function FeeSetup({ clubId, cur, onCancel, onSaved }: { clubId: string; cur: FeeSettings | null; onCancel?: () => void; onSaved: () => void }) {
  const s = useSession();
  const k = useClub();
  const s0 = curSeason(), y = Number(s0.slice(0, 4));
  const [f, setF] = useState<FeeSettings>(cur ?? { season: s0, iban: '', holder: k.club?.name ?? '', due: '', amount: 0, amounts: {}, family: 0, note: '' });
  const [am, setAm] = useState<Record<string, string>>(Object.fromEntries(Object.entries(cur?.amounts ?? {}).map(([a, b]) => [a, String(b)])));
  const [busy, setBusy] = useState(false);
  const num = (x: string) => Math.max(0, Math.round((Number(String(x).replace(',', '.')) || 0) * 100) / 100);
  const okIban = ibanOk(f.iban);
  const save = async () => {
    setBusy(true);
    try {
      const amounts = Object.fromEntries(Object.entries(am).filter(([, v]) => v.trim() !== '').map(([a, v]) => [a, num(v)]));
      await saveFeeSettings(clubId, { ...f, amounts }, s.user!.uid); s.toast(t('Enregistré.')); onSaved();
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const wipe = async () => {
    if (!cur || !confirm(t('Effacer tout le suivi des cotisations de la saison {s} (montants et paiements notés) ? Les réglages restent.', { s: cur.season }))) return;
    try { for (const x of await feesOf(clubId, cur.season)) await deleteFee(x.id); s.toast(t('Suivi effacé.')); onSaved(); } catch { s.toast(t('Accès refusé.')); }
  };
  return (
    <div className="form card-form">
      <h3 className="group-title" style={{ margin: 0 }}>{cur ? t('Réglages des cotisations') : t('Suivre les cotisations')}</h3>
      {!cur && <p className="hint" style={{ margin: 0 }}>{t('Chaque famille verra dans l’appli le montant, l’IBAN du club et une communication structurée propre à son enfant. Le paiement se fait par virement : tu coches ici ce que tu reçois.')}</p>}
      <label className="lbl">{t('Saison')}<select className="field" value={f.season} onChange={(e) => setF({ ...f, season: e.target.value })}>
        {[`${y - 1}-${y}`, s0, `${y + 1}-${y + 2}`].map((x) => <option key={x} value={x}>{x.replace('-', '–')}</option>)}</select></label>
      <label className="lbl">{t('Titulaire du compte')}<input className="field" value={f.holder} maxLength={80} onChange={(e) => setF({ ...f, holder: e.target.value })} /></label>
      <label className="lbl">{t('IBAN du club')}<input className="field" value={f.iban} placeholder="BE.. .... .... ...." onChange={(e) => setF({ ...f, iban: e.target.value })} onBlur={() => okIban && setF({ ...f, iban: fmtIban(f.iban) })} /></label>
      {f.iban.trim() && !okIban && <p className="hint" style={{ margin: 0, color: '#d64545' }}>{t('IBAN non valable : vérifie-le.')}</p>}
      <div className="fee-2">
        <label className="lbl">{t('Montant par joueur (€)')}<input className="field" inputMode="decimal" value={f.amount || ''} onChange={(e) => setF({ ...f, amount: num(e.target.value) })} /></label>
        <label className="lbl">{t('À payer avant le')}<input className="field" type="date" value={f.due ?? ''} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
      </div>
      <details className="fee-teams"><summary>{t('Montant différent selon l’équipe')}{Object.values(am).some((v) => v.trim()) ? ` · ${tn(Object.values(am).filter((v) => v.trim()).length, '{n} équipe', '{n} équipes')}` : ''}</summary>
        {(k.club?.teams ?? []).map((tm) => <label key={tm.id} className="fee-team"><span>{tm.cat}</span><input className="field" inputMode="decimal" placeholder={f.amount ? String(f.amount) : '—'} value={am[String(tm.id)] ?? ''} onChange={(e) => setAm({ ...am, [String(tm.id)]: e.target.value })} /></label>)}
      </details>
      <label className="lbl">{t('Réduction famille, à partir du 2e enfant (€)')}<input className="field" inputMode="decimal" value={f.family || ''} placeholder="0" onChange={(e) => setF({ ...f, family: num(e.target.value) })} /></label>
      <label className="lbl">{t('Message pour les familles (facultatif)')}<textarea className="field" rows={2} maxLength={500} value={f.note ?? ''} placeholder={t('Ex. : l’assurance est comprise ; paiement en deux fois possible, contacte le trésorier.')} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <button className="btn volt" disabled={busy || !okIban || !f.holder.trim()} onClick={save}>{t('Enregistrer')}</button>
      {onCancel && <button className="btn ghost" onClick={onCancel}>{t('Annuler')}</button>}
      {cur && <button className="btn ghost danger" onClick={wipe}>{t('Effacer le suivi de la saison {s}', { s: cur.season.replace('-', '–') })}</button>}
    </div>
  );
}

// ---------- Famille (Vestiaire) ----------
/** Cotisation de mes joueurs (ma fiche, mes enfants) : montant, IBAN du club, communication structurée à recopier */
export function MyFees({ players }: { players: A.Player[] }) {
  const s = useSession();
  const d = useAsync(async () => {
    const clubs = [...new Set(players.map((p) => String(p.club_id ?? '')).filter(Boolean))];
    const out: { p: A.Player; st: FeeSettings; amount: number; paid: number; status: FeeStatus; comm: string }[] = [];
    for (const c of clubs) {
      const st = await feeSettingsOf(c);
      if (!st) continue;
      const mine = players.filter((p) => String(p.club_id) === c), exp = expected(mine, st);
      for (const p of mine) {
        const fee = await feeOf(st.season, p.id), e = exp.get(p.id)!;
        const amount = fee ? due(fee) : due(e), paid = fee?.paid ?? 0;
        const status: FeeStatus = fee?.status ?? (amount === 0 ? 'exempt' : 'due');
        if (status === 'exempt' || amount === 0) continue;
        out.push({ p, st, amount, paid, status, comm: fee?.comm || structComm(c, st.season, p.id) });
      }
    }
    return out;
  }, [players.map((p) => p.id).join()]);
  if (!d.data?.length) return null;
  const copy = async (x: string) => { try { await navigator.clipboard.writeText(x); s.toast(t('Copié.')); } catch { /* */ } };
  return (
    <>{d.data.map(({ p, st, amount, paid, status, comm }) => {
      const left = Math.max(0, amount - paid), late = !!st.due && st.due < today() && status !== 'paid';
      return (
        <section key={p.id} className={`fee-card${status === 'paid' ? ' ok' : late ? ' late' : ''}`}>
          <div className="fee-card-h"><span aria-hidden>💶</span><b>{t('Cotisation {s}', { s: st.season.replace('-', '–') })} · {p.prenom}</b>
            <span className={`fee-st s-${late ? 'late' : status}`}>{t(ST_LABEL[late ? 'late' : status])}</span></div>
          {status === 'paid' ? <p className="hint" style={{ margin: 0 }}>{t('Merci ! Le club a bien reçu {a}.', { a: eur(amount) })}</p> : <>
            <div className="fee-amount">{eur(left)}{paid > 0 && <small>{t('déjà reçu : {a}', { a: eur(paid) })}</small>}{st.due && <small>{t('avant le {d}', { d: fmtDay(st.due) })}</small>}</div>
            <button className="fee-copy" onClick={() => copy(st.iban.replace(/\s/g, ''))}><small>{t('IBAN')} · {st.holder}</small><b>{fmtIban(st.iban)}</b><span className="fee-cp">{t('Copier')}</span></button>
            <button className="fee-copy" onClick={() => copy(fmtComm(comm))}><small>{t('Communication structurée (obligatoire)')}</small><b>{fmtComm(comm)}</b><span className="fee-cp">{t('Copier')}</span></button>
            {st.note && <p className="hint" style={{ margin: 0 }}>{st.note}</p>}
            <p className="hint" style={{ margin: 0 }}>{t('Paie par virement depuis ton app bancaire. Le club coche la cotisation quand il reçoit le virement.')}</p>
          </>}
        </section>);
    })}</>
  );
}

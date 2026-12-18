// Convocations : la feuille du coach (Agenda › Convoquer) et la réponse des joueurs / parents (Vestiaire).
import { useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn, locale } from '../lib/i18n';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { PreviewError } from '../lib/preview';
import { today } from '../hoopcamp/engine';
import * as A from './api';
import { useClub, playerName, teamName } from './ctx';
import { convId, convLabel, convocationOf, repliesOf, replyOf, saveReply, sendConvocation, myConvocations, type ConvEvent, type Convocation, type Reply } from './convoc';

const when = (date: string, time?: string) => `${new Date(`${date}T12:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}${time ? ` · ${time}` : ''}`;

/** Coach : choisir les convoqués (toute l'équipe par défaut pour un entraînement), voir les réponses */
export function ConvokeSheet({ ev, onClose, onSaved }: { ev: ConvEvent; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const k = useClub();
  const id = convId(ev.team_id, ev.ref);
  const d = useAsync(async () => {
    const [ps, c, r] = await Promise.all([A.playersOfTeam(ev.team_id), convocationOf(id), repliesOf(id)]);
    return { ps: ps.sort((a, b) => playerName(a).localeCompare(playerName(b))), c, r };
  }, [id]);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const c = d.data?.c ?? null, r = d.data?.r ?? {}, ps = d.data?.ps ?? [];
  const sel = picked ?? (c ? c.pids : ev.kind === 'training' ? ps.map((p) => p.id) : []);
  const toggle = (pid: string) => setPicked(sel.includes(pid) ? sel.filter((x) => x !== pid) : [...sel, pid]);
  const yes = c ? c.pids.filter((p) => r[p]?.s === 'p').length : 0, no = c ? c.pids.filter((p) => r[p]?.s === 'a').length : 0;
  const noAccount = ps.filter((p) => sel.includes(p.id) && !p.account_uid && !p.parent_uids.length).length;
  const save = async () => {
    if (!k.club) return;
    setBusy(true);
    try {
      await sendConvocation(ev, String(k.club.id), ps, sel, c, s.user!.uid);
      s.toast(c ? t('Convocation mise à jour.') : t('Convocation envoyée.')); onSaved(); onClose();
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Convocation')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ marginTop: 0 }}><b>{convLabel(ev)}</b> · {when(ev.date, ev.time)} · {teamName(k.team(ev.team_id))}</p>
        {d.loading ? <Skeleton n={3} /> : !ps.length ? <Empty ill="users" title={t('Aucun joueur dans l’équipe')} text={t('Ajoute les joueurs dans Équipe › Joueurs.')} /> : <>
          {c && <div className="card sp"><b>{t('{p} présents · {a} absents · {n} sans réponse', { p: yes, a: no, n: c.pids.length - yes - no })}</b></div>}
          <div className="hstack"><button className="btn small secondary" onClick={() => setPicked(ps.map((p) => p.id))}>{t('Toute l’équipe')}</button>
            <button className="btn small ghost" onClick={() => setPicked([])}>{t('Personne')}</button>
            <span className="muted" style={{ fontSize: 13 }}>{tn(sel.length, '{n} convoqué', '{n} convoqués')}</span></div>
          <div className="group">{ps.map((p) => {
            const x = c?.pids.includes(p.id) ? r[p.id] : undefined;
            return (
              <label key={p.id} className="row"><span className="grow"><span className="nm">{playerName(p)}</span>
                {c?.pids.includes(p.id) && <span className="sub" style={{ color: x?.s === 'p' ? '#1f9d55' : x?.s === 'a' ? '#d64545' : undefined }}>
                  {x?.s === 'p' ? t('✓ Présent') : x?.s === 'a' ? `${t('✗ Absent')}${x.reason ? ` · ${x.reason}` : ''}` : t('Pas encore de réponse')}</span>}</span>
                <input type="checkbox" className="switch" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} /></label>);
          })}</div>
          {noAccount > 0 && <p className="hint">{tn(noAccount, '{n} joueur convoqué n’a pas de compte relié (ni joueur ni parent) : pas de notification pour lui.', '{n} joueurs convoqués n’ont pas de compte relié (ni joueur ni parent) : pas de notification pour eux.')}</p>}
          <p className="hint">{t('Les joueurs convoqués et leurs parents reçoivent une notification et répondent présent ou absent. L’équipe voit les prénoms des convoqués ; les réponses et les motifs, seulement les coachs et l’admin du club.')}</p>
          <button className="btn volt" disabled={busy || !sel.length} onClick={save}>{c ? t('Mettre à jour la convocation') : t('Envoyer la convocation')}</button>
        </>}
      </div>
    </Sheet>
  );
}

/** Vestiaire : convocations à venir de mon équipe ; je réponds pour moi ou pour mon enfant */
export function MyConvocations({ players }: { players: A.Player[] }) {
  const s = useSession();
  const d = useAsync(() => (s.user ? myConvocations(s.user.uid, today()) : Promise.resolve([])), [s.user?.uid]);
  // Seulement les convocations de ces joueurs (Saison : ceux de l'équipe choisie)
  const ids = new Set(players.map((p) => p.id));
  const list = (d.data ?? []).filter((c) => c.pids.some((x) => ids.has(x)));
  if (!list.length) return null;
  return (<>
    <div className="group-title">{t('Convocations')}</div>
    {list.map((c) => <ConvCard key={c.id} c={c} mine={players.filter((p) => c.pids.includes(p.id))} />)}
  </>);
}
function ConvCard({ c, mine }: { c: Convocation; mine: A.Player[] }) {
  return (
    <div className="card sp conv-card">
      <b>{convLabel(c)}</b>
      <div className="muted" style={{ fontSize: 14 }}>{when(c.date, c.time)}{c.location ? ` · ${c.location}` : ''}</div>
      <div style={{ fontSize: 14, marginTop: 6 }}>{t('Convoqués : {l}', { l: c.called.map((x) => x.name).join(', ') })}</div>
      {mine.map((p) => <Answer key={p.id} c={c} p={p} many={mine.length > 1} />)}
    </div>
  );
}
function Answer({ c, p, many }: { c: Convocation; p: A.Player; many: boolean }) {
  const s = useSession();
  const cur = useAsync(() => replyOf(c.id, p.id), [c.id, p.id]);
  const [v, setV] = useState<Reply | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const r = v ?? cur.data ?? null, why = reason ?? r?.reason ?? '';
  const send = async (st: 'p' | 'a') => {
    setBusy(true);
    try { await saveReply(c.id, p.id, st, why, s.user!.uid); setV({ pid: p.id, s: st, reason: st === 'a' ? why.trim() : undefined, by: s.user!.uid }); s.toast(t('Réponse envoyée au coach.')); }
    catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.')); } finally { setBusy(false); }
  };
  const self = p.account_uid === s.user?.uid;
  return (
    <div className="conv-answer">
      <div className="hstack" style={{ alignItems: 'center' }}>
        <span className="grow" style={{ fontSize: 14 }}>{self && !many ? t('Ta réponse') : t('Réponse pour {n}', { n: p.prenom })}</span>
        <div className="seg mini" role="radiogroup">
          <button role="radio" aria-checked={r?.s === 'p'} className={r?.s === 'p' ? 'on' : ''} disabled={busy} onClick={() => send('p')}>{t('Présent')}</button>
          <button role="radio" aria-checked={r?.s === 'a'} className={r?.s === 'a' ? 'on' : ''} disabled={busy} onClick={() => send('a')}>{t('Absent')}</button>
        </div>
      </div>
      {r?.s === 'a' && <div className="hstack mt"><input className="field grow" placeholder={t('Motif (facultatif, vu seulement par les coachs et l’admin du club)')} maxLength={200} value={why} onChange={(e) => setReason(e.target.value)} />
        {why.trim() !== (r.reason ?? '') && <button className="btn small secondary" disabled={busy} onClick={() => send('a')}>{t('Envoyer')}</button>}</div>}
    </div>
  );
}

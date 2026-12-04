// Fiche joueur › Identité et certificat médical (coach de l'équipe, admin du club, le joueur, ses parents ; l'administrateur BeHoop lit).
// Aucun document : seulement la date de fin de validité du certificat, pour être prêt les jours de match.
import { useState } from 'react';
import { useSession } from '../lib/session';
import { t, locale } from '../lib/i18n';
import { Sheet, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { PreviewError } from '../lib/preview';
import * as A from './api';
import { certState, identityOf, saveIdentity, savePhoto, squarePhoto, type CertState, type Identity } from './identity';

export const longDate = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
export const certColor: Record<CertState, string | undefined> = { none: undefined, expired: '#d64545', soon: '#f08c1e', ok: '#1f9d55' };
export const certText = (until?: string) => {
  const s = certState(until);
  return s === 'none' ? t('Certificat médical : pas renseigné') : s === 'expired' ? t('Certificat médical expiré le {d}', { d: longDate(until!) })
    : t('Certificat médical valable jusqu’au {d}', { d: longDate(until!) });
};

export function IdentityCard({ pl, canEdit, onRenamed, photo, onPhoto }: { pl: A.Player; canEdit: boolean; onRenamed: () => void; photo?: string | null; onPhoto: () => void }) {
  const s = useSession();
  const d = useAsync(() => identityOf(pl.id), [pl.id]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const x = d.data ?? {};
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const url = await squarePhoto(f);
      if (!url) { s.toast(t('Photo illisible : choisis une photo JPEG ou PNG.')); return; }
      await savePhoto(pl.id, url, s.user!.uid); s.toast(t('Photo enregistrée.')); onPhoto();
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await savePhoto(pl.id, null, s.user!.uid); s.toast(t('Photo retirée.')); onPhoto(); }
    catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (<>
    <h3 className="group-title mt">{t('Identité et certificat médical')}</h3>
    <div className="group">
      <div className="row id-photo">{photo ? <img src={photo} alt="" /> : <span className="id-ph"><Ico n="user" /></span>}
        <span className="grow"><span className="nm">{t('Photo du joueur')}</span><span className="sub">{photo ? t('Visible sur sa fiche et sa carte.') : t('Facultative.')}</span></span>
        {canEdit && <span className="hstack">
          <label className={`btn small secondary${busy ? ' disabled' : ''}`}>{photo ? t('Changer') : t('Ajouter')}<input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
          {photo && <button className="btn small ghost" disabled={busy} onClick={remove}>{t('Retirer')}</button>}</span>}
      </div>
      <button className="row" disabled={!canEdit} onClick={() => setOpen(true)}>
        <span className="grow"><span className="nm">{pl.numero ? `#${pl.numero} ` : ''}{[pl.prenom, pl.nom].filter(Boolean).join(' ')}</span>
          <span className="sub">{x.birth_date ? t('Né(e) le {d}', { d: longDate(x.birth_date) }) : t('Date de naissance : pas renseignée')}{x.birth_place ? ` · ${t('à {l}', { l: x.birth_place })}` : ''}</span>
          <span className="sub" style={{ color: certColor[certState(x.cert_until)], fontWeight: certState(x.cert_until) === 'ok' ? undefined : 600 }}>{certText(x.cert_until)}
            {certState(x.cert_until) === 'soon' ? ` · ${t('à renouveler')}` : ''}</span></span>
        {canEdit && <Ico n="edit" />}</button>
    </div>
    <p className="hint">{t('Visible seulement par les coachs de l’équipe, l’admin du club, le joueur et ses parents. BeHoop ne garde aucun document : ni certificat, ni carte d’identité.')}
      {' '}{t('Photo : seulement avec l’accord du joueur et de ses parents ; elle peut être retirée à tout moment.')}</p>
    {open && <IdentitySheet pl={pl} cur={x} onClose={() => setOpen(false)} onSaved={(renamed) => { setOpen(false); d.reload(); if (renamed) onRenamed(); }} />}
  </>);
}

function IdentitySheet({ pl, cur, onClose, onSaved }: { pl: A.Player; cur: Identity; onClose: () => void; onSaved: (renamed: boolean) => void }) {
  const s = useSession();
  const [f, setF] = useState({ prenom: pl.prenom ?? '', nom: pl.nom ?? '', numero: pl.numero ?? '', birth_date: cur.birth_date ?? '', birth_place: cur.birth_place ?? '', cert_until: cur.cert_until ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      const numero = f.numero.trim().slice(0, 3);
      const renamed = f.prenom.trim() !== (pl.prenom ?? '') || f.nom.trim() !== (pl.nom ?? '') || numero !== (pl.numero ?? '');
      if (renamed) await A.updatePlayer(pl.id, { prenom: f.prenom.trim(), nom: f.nom.trim(), numero });
      await saveIdentity(pl.id, f, s.user!.uid);
      s.toast(t('Enregistré.')); onSaved(renamed);
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Identité et certificat médical')} onClose={onClose}>
      <div className="form">
        <div className="two"><label className="lbl">{t('Prénom')}<input className="field" maxLength={40} value={f.prenom} onChange={set('prenom')} /></label>
          <label className="lbl">{t('Nom')}<input className="field" maxLength={60} value={f.nom} onChange={set('nom')} /></label></div>
        <label className="lbl">{t('Numéro de maillot')}<input className="field" style={{ maxWidth: 120 }} inputMode="numeric" maxLength={3} value={f.numero} onChange={set('numero')} /></label>
        <div className="two"><label className="lbl">{t('Date de naissance')}<input className="field" type="date" max={new Date().toISOString().slice(0, 10)} value={f.birth_date} onChange={set('birth_date')} /></label>
          <label className="lbl">{t('Lieu de naissance')}<input className="field" maxLength={80} value={f.birth_place} onChange={set('birth_place')} /></label></div>
        <label className="lbl">{t('Certificat médical valable jusqu’au')}<input className="field" type="date" value={f.cert_until} onChange={set('cert_until')} /></label>
        <p className="hint">{t('Le certificat reste chez le club ou les parents : note seulement sa date de fin de validité. Un rappel s’affiche dans l’équipe 30 jours avant.')}</p>
        <button className="btn volt" disabled={busy || !f.prenom.trim()} onClick={save}>{t('Enregistrer')}</button>
      </div>
    </Sheet>
  );
}

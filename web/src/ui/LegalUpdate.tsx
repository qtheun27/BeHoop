import { useEffect, useState } from 'react';
import * as D from '../lib/db';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { CGU_VERSION } from '../lib/config';
import { LEGAL_UPDATED } from '../legalDocs';

/** Changement des conditions ou de la politique de confidentialité : annoncé une fois dans l'appli (promesse des conditions),
 *  avec un lien pour les lire ; « J'ai compris » enregistre la version vue. */
export function LegalUpdate() {
  const s = useSession();
  const [show, setShow] = useState(false);
  const uid = s.user?.uid;
  useEffect(() => {
    if (!uid || !s.profile || s.isChild) { setShow(false); return; }
    D.getDoc(D.doc(D.db, 'legalAcceptances', uid)).then((d) => setShow(!d.exists() || String(d.data()?.cguVersion ?? '') < CGU_VERSION)).catch(() => {});
  }, [uid, !!s.profile, s.isChild]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show) return null;
  const ok = () => { setShow(false); if (uid) D.setDoc(D.doc(D.db, 'legalAcceptances', uid), { cguVersion: CGU_VERSION, acceptedAt: D.serverTimestamp() }, { merge: true }).catch(() => {}); };
  return (
    <div className="banner legal-update" role="status">
      <div style={{ flex: 1, fontSize: 14 }}>{t('Nos conditions d’utilisation et notre politique de confidentialité ont été mises à jour le {d}.', { d: LEGAL_UPDATED })}{' '}
        <a href="#/legal/confidentialite" onClick={ok}>{t('Les lire')}</a></div>
      <button className="btn small" onClick={ok}>{t('J’ai compris')}</button>
    </div>
  );
}

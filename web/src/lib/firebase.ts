import { lang } from './i18n';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { firebaseConfig, USE_EMULATOR } from './config';

export const app = initializeApp(USE_EMULATOR ? { ...firebaseConfig, projectId: 'demo-behoop', apiKey: 'demo-key' } : firebaseConfig);
// Anti-robots (Firebase App Check, reCAPTCHA Enterprise) : prouve que les requêtes viennent de l'appli BeHoop.
// Désactivé tant que la clé de site (publique) n'est pas renseignée ; à activer avec la mention dans la politique de confidentialité.
const APP_CHECK_SITE_KEY = '';
if (APP_CHECK_SITE_KEY && !USE_EMULATOR)
  void import('firebase/app-check').then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) =>
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true })).catch(() => {});
export const auth = getAuth(app);
auth.languageCode = lang();
export const db = initializeFirestore(app, USE_EMULATOR ? {} : { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
if (USE_EMULATOR) {
  const host = location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
}

// Dernière étape d'un rendu en échec : si le document attend encore (outils non installés, machine perdue…), il passe en
// erreur pour que l'auteur puisse relancer. Sans aucune dépendance (npm ci est peut-être ce qui a échoué) : API REST de Firestore.
// Usage : node ops/render-failed.mjs bestofs|moments|renderJobs <id>
import { createSign } from 'node:crypto';

const [, , col, id] = process.argv, MSG = 'Le montage n’a pas pu démarrer. Relance-le.';
if (!['bestofs', 'moments', 'renderJobs'].includes(col) || !/^[a-z0-9]{8,32}$/.test(id ?? '')) throw new Error('paramètres invalides');
/** Champs à écrire selon l'état actuel ; null : rien à faire (l'échec a déjà été noté par le rendu, ou une version est en ligne) */
export function failedPatch(kind, f) {
  if (!['queued', 'running'].includes(f.status?.stringValue)) return null;
  const s = (stringValue) => ({ stringValue });
  // Vidéo modifiée : l'ancienne version, toujours en ligne, reste visible
  if (kind !== 'renderJobs' && f.rev && f.r2Key?.stringValue) return { set: { status: s('ready'), error: s(MSG) }, unset: ['prevKeys'], ...(kind === 'bestofs' && f.kind?.stringValue === 'studio' ? { dirty: true } : {}) };
  return { set: { status: s('error'), error: s(MSG), ...(kind === 'renderJobs' ? { step: s('Erreur') } : {}) }, unset: [] };
}
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT), base = process.env.FIRESTORE_URL ?? 'https://firestore.googleapis.com';
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
async function token() {
  if (process.env.FIRESTORE_URL) return 'owner'; // émulateur
  const now = Math.floor(Date.now() / 1000), aud = 'https://oauth2.googleapis.com/token';
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud, iat: now, exp: now + 600 })}`;
  const jwt = `${body}.${createSign('RSA-SHA256').update(body).sign(sa.private_key).toString('base64url')}`;
  const r = await fetch(aud, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  if (!r.ok) throw new Error(`jeton ${r.status}`);
  return (await r.json()).access_token;
}
const url = `${base}/v1/projects/${sa.project_id}/databases/(default)/documents/${col}/${id}`, headers = { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' };
const g = await fetch(url, { headers }); if (!g.ok) throw new Error(`lecture ${g.status}`);
const doc = await g.json(), p = failedPatch(col, doc.fields ?? {});
if (!p) console.log('Rien à corriger');
else {
  const fields = { ...p.set, ...(p.dirty ? { dirty: { booleanValue: true } } : {}) }, name = doc.name;
  // Seulement si rien n'a changé depuis la lecture (l'auteur a pu relancer entre-temps)
  const w = await fetch(`${base}/v1/projects/${sa.project_id}/databases/(default)/documents:commit`, { method: 'POST', headers,
    body: JSON.stringify({ writes: [{ update: { name, fields }, updateMask: { fieldPaths: [...Object.keys(fields), ...p.unset] }, currentDocument: { updateTime: doc.updateTime } }] }) });
  if (!w.ok) throw new Error(`écriture ${w.status} ${(await w.text()).slice(0, 200)}`);
  console.log('Passé en erreur : peut être relancé');
}

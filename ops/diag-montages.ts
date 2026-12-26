// Diagnostic des montages récents (diag-montages.yml) : où en est chaque montage commencé ces derniers jours.
// Dépôt public : le journal ne contient que des états et des totaux (aucun identifiant, titre, nom ou fichier).
import { admin, hasFirebase, R2 } from './lib/admin';
import { unitKey, videoOrder } from './render/run';
import { unitsOf } from '../shared/pieces';

if (!hasFirebase()) { console.log('Secrets absents'); process.exit(0); }
const { db } = admin();
const since = new Date(Date.now() - Number(process.env.DAYS || 3) * 24 * 3600e3);
const r2 = process.env.R2_ACCESS_KEY_ID ? new R2() : null;
const docs = (await db.collection('matchVideos').where('createdAt', '>=', since).get()).docs
  .sort((a, b) => (a.data().createdAt?.toMillis?.() ?? 0) - (b.data().createdAt?.toMillis?.() ?? 0));
console.log(`Montages commencés depuis ${since.toISOString().slice(0, 16)} : ${docs.length}`);
let i = 0;
/** Envois en cours (multipart pas encore terminé) : nombre, blocs de 10 Mo reçus, dernier bloc */
async function inflight(id: string): Promise<string> {
  if (!r2) return 'envois en cours ?';
  const c: any = (r2 as any).c, base: string = (r2 as any).base;
  const x = await (await c.fetch(`${base}?uploads&prefix=${encodeURIComponent(`rushes/${id}/`)}`)).text();
  const ups = [...x.matchAll(/<Upload>.*?<Key>([^<]+)<\/Key>.*?<UploadId>([^<]+)<\/UploadId>.*?<\/Upload>/gs)];
  let parts = 0, last = 0;
  for (const u of ups) {
    const p = await (await c.fetch(`${base}/${u[1].split('/').map(encodeURIComponent).join('/')}?uploadId=${encodeURIComponent(u[2])}&max-parts=1000`)).text();
    for (const m of p.matchAll(/<Part>.*?<LastModified>([^<]+)<\/LastModified>.*?<\/Part>/gs)) { parts++; last = Math.max(last, Date.parse(m[1]) || 0); }
  }
  return `envois en cours ${ups.length} (${parts} blocs reçus${last ? `, dernier ${new Date(last).toISOString().slice(5, 16)}` : ''})`;
}
for (const d of docs) {
  const v = d.data(), job = (await db.doc(`renderJobs/${d.id}`).get()).data();
  const files = r2 ? await r2.list(`rushes/${d.id}/`) : [];
  const last = files.reduce((a, o: any) => Math.max(a, Date.parse(o.lastModified) || 0), 0);
  const media = (v.media ?? []) as any[];
  console.log([`#${++i}`, `créé ${v.createdAt?.toDate?.().toISOString().slice(5, 16)}`, `statut ${v.status}`,
    `médias déclarés ${media.length} (${media.filter((m) => m.kind === 'video').length} vidéos)`,
    `fichiers reçus ${files.length}${last ? ` (dernier ${new Date(last).toISOString().slice(5, 16)})` : ''}`,
    await inflight(d.id),
    `rendu ${job ? `${job.status} · ${String(job.step ?? '').slice(0, 40)}${job.error ? ' · erreur' : ''}` : 'aucun'}`].join(' | '));
  // Rendu en cours : séquences des tâches parallèles, et combien seraient reprises par le montage (même empreinte)
  if (r2 && job?.status === 'running') {
    const tmp = await r2.list(`render-tmp/${d.id}/`), units = unitsOf(videoOrder(media)), have = new Set(tmp.map((o: any) => o.key));
    const mo = (l: any[]) => Math.round(l.reduce((t, o) => t + (Number(o.size) || 0), 0) / 1e6), day = media.filter((m) => m.kind === 'photo');
    console.log(`   séquences ${units.length}, reprises ${units.filter((u) => have.has(unitKey(d.id, v, u, 1080)) && have.has(unitKey(d.id, v, u, 720))).length} | préparées ${tmp.filter((o: any) => /\/v3_/.test(o.key)).length} (${mo(tmp.filter((o: any) => /\/v3_/.test(o.key)))} Mo) | assemblées ${tmp.filter((o: any) => /\/u1_/.test(o.key)).length} (${mo(tmp.filter((o: any) => /\/u1_/.test(o.key)))} Mo)`);
    console.log(`   photos par quart ${[1, 2, 3, 4].map((q) => day.filter((m) => m.quarter === q && !m.excluded).length).join('/')}, vidéos par quart ${[1, 2, 3, 4].map((q) => media.filter((m) => m.kind === 'video' && m.quarter === q && !m.excluded).length).join('/')} | modifié il y a ${Math.round((Date.now() - d.updateTime.toMillis()) / 60e3)} min`);
  }
}

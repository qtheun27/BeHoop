// Diagnostic des montages récents (diag-montages.yml) : où en est chaque montage commencé ces derniers jours.
// Dépôt public : le journal ne contient que des états et des totaux (aucun identifiant, titre, nom ou fichier).
import { admin, hasFirebase, R2 } from './lib/admin';

if (!hasFirebase()) { console.log('Secrets absents'); process.exit(0); }
const { db } = admin();
const since = new Date(Date.now() - Number(process.env.DAYS || 3) * 24 * 3600e3);
const r2 = process.env.R2_ACCESS_KEY_ID ? new R2() : null;
const docs = (await db.collection('matchVideos').where('createdAt', '>=', since).get()).docs
  .sort((a, b) => (a.data().createdAt?.toMillis?.() ?? 0) - (b.data().createdAt?.toMillis?.() ?? 0));
console.log(`Montages commencés depuis ${since.toISOString().slice(0, 16)} : ${docs.length}`);
let i = 0;
for (const d of docs) {
  const v = d.data(), job = (await db.doc(`renderJobs/${d.id}`).get()).data();
  const files = r2 ? await r2.list(`rushes/${d.id}/`) : [];
  const last = files.reduce((a, o: any) => Math.max(a, Date.parse(o.lastModified) || 0), 0);
  const media = (v.media ?? []) as any[];
  console.log([`#${++i}`, `créé ${v.createdAt?.toDate?.().toISOString().slice(5, 16)}`, `statut ${v.status}`,
    `médias déclarés ${media.length} (${media.filter((m) => m.kind === 'video').length} vidéos)`,
    `fichiers reçus ${files.length}${last ? ` (dernier ${new Date(last).toISOString().slice(5, 16)})` : ''}`,
    `rendu ${job ? `${job.status} · ${String(job.step ?? '').slice(0, 40)}${job.error ? ' · erreur' : ''}` : 'aucun'}`].join(' | '));
}

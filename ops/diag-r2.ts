// Diagnostic du stockage R2 des montages (diag-r2.yml) : de quoi sont faits les Go du dossier videos/.
// Option « purge » : lance d'abord la purge quotidienne (ops/purge-storage.ts).
// Dépôt public : le journal ne contient que des totaux (aucun nom de fichier, identifiant ou titre).
import { AwsClient } from 'aws4fetch';
import { admin, hasFirebase, R2 } from './lib/admin';
import { purgeStorage } from './purge-storage';

const env = process.env;
if (!hasFirebase() || !env.R2_ACCESS_KEY_ID) { console.log('Secrets absents'); process.exit(0); }
const { db } = admin();
if (env.PURGE === 'oui') { console.log('Purge du stockage des montages…'); await purgeStorage(db, new R2()); }
const c = new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY!, service: 's3', region: 'auto' });
const base = `https://${env.R2_ACCOUNT_ID}.${env.R2_JURISDICTION ?? 'eu'}.r2.cloudflarestorage.com/${env.R2_BUCKET}`;

const objs: { key: string; size: number }[] = [];
let token = '';
do {
  const r = await c.fetch(`${base}?list-type=2&max-keys=1000&prefix=videos/${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`);
  if (!r.ok) throw new Error(`liste R2 → ${r.status}`);
  const x = await r.text();
  for (const m of x.matchAll(/<Contents>(.*?)<\/Contents>/gs))
    objs.push({ key: /<Key>([^<]*)<\/Key>/.exec(m[1])?.[1] ?? '', size: Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? 0) });
  token = /<NextContinuationToken>([^<]+)</.exec(x)?.[1] ?? '';
} while (token);

const ids = [...new Set(objs.map((o) => o.key.split('/')[2]).filter(Boolean))];
const mvs = new Map<string, any>();
for (let i = 0; i < ids.length; i += 100) {
  const snaps = await db.getAll(...ids.slice(i, i + 100).map((id) => db.doc(`matchVideos/${id}`)));
  snaps.forEach((s) => { if (s.exists) mvs.set(s.id, s.data()); });
}

const G = (b: number) => `${(b / 1e9).toFixed(2)} Go`;
const kind: Record<string, number> = {}, state: Record<string, number> = {};
const add = (m: Record<string, number>, k: string, v: number) => { m[k] = (m[k] ?? 0) + v; };
let curBytes = 0;
for (const o of objs) {
  const [, , id, ver, ...rest] = o.key.split('/');
  const r = rest.join('/');
  add(kind, r.startsWith('1080p/') ? 'HLS 1080p' : r.startsWith('720p/') ? 'HLS 720p' : r === 'film_720p.mp4' ? 'MP4 720p' : r === 'film_1080p.mp4' ? 'MP4 1080p' : 'images et listes', o.size);
  const mv = mvs.get(id);
  const st = !mv ? 'vidéo supprimée (fichiers orphelins)' : ver !== `v${mv.version}` ? 'ancienne version (remontage)' : 'version en ligne';
  add(state, st, o.size);
  if (st === 'version en ligne') curBytes += o.size;
}
const live = [...mvs.values()].filter((m) => m.status === 'ready' && m.hls?.duration);
const hours = live.reduce((s, m) => s + m.hls.duration, 0) / 3600;
console.log(`Total videos/ : ${G(objs.reduce((s, o) => s + o.size, 0))}, ${objs.length} fichiers, ${ids.length} montages`);
console.log('Par type :'); Object.entries(kind).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${k} : ${G(v)}`));
console.log('Par état :'); Object.entries(state).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${k} : ${G(v)}`));
console.log(`Montages en ligne : ${live.length}, ${hours.toFixed(1)} h de vidéo, ${hours ? G(curBytes / hours) : '-'} par heure`);
console.log(`Avec MP4 1080p : ${live.filter((m) => m.hls?.mp4Key1080).length} ; avec MP4 720p : ${live.filter((m) => m.hls?.mp4Key).length}`);

// Purge du stockage des montages, appelée une fois par jour par notify.ts (et à la demande par diag-r2.yml).
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { R2 } from './lib/admin';

/** Seulement les montages concernés (MP4 présent, ou version refaite pas encore nettoyée) : peu d'opérations R2. */
export async function purgeStorage(db: Firestore, r2: R2) {
  // Les fichiers MP4 (copies des vidéos déjà en ligne, pour le téléchargement et YouTube) sont
  // effacés 7 jours après leur création ; l'appli les refait à la demande sans refaire le montage (mp4.ts). Les anciennes
  // versions d'un montage refait sont effacées. Jamais pendant une préparation ou une publication en cours.
  // Journal public : totaux seulement.
  const week = Date.now() - 7 * 24 * 3600e3;
  let mp4s = 0, olds = 0;
  for (const d of (await db.collection('matchVideos').where('status', '==', 'ready').get()).docs) {
    const mv = d.data();
    const oldDone = !(mv.version > 1) || mv.oldVersionsPurged === mv.version;
    if (oldDone && !mv.hls?.mp4Key && !mv.hls?.mp4Key1080) continue;
    const cur = String(mv.hls?.masterKey ?? '').replace(/master\.m3u8$/, '');
    if (!/^videos\/[^/]+\/[^/]+\/v\d+\/$/.test(cur)) continue;
    const running = (st: unknown) => st === 'queued' || st === 'running' || st === 'preparing' || st === 'uploading';
    if (running(mv.youtube?.status) || running(mv.mp4Status) || running(mv.mp4Status1080)) continue;
    const objs = await r2.list(cur.replace(/v\d+\/$/, ''));
    const del: Record<string, unknown> = {};
    if (!oldDone) { for (const o of objs) if (!o.key.startsWith(cur)) { await r2.remove(o.key); olds++; } del.oldVersionsPurged = mv.version; }
    for (const [field, st] of [['mp4Key', 'mp4Status'], ['mp4Key1080', 'mp4Status1080']] as const) {
      const key = mv.hls?.[field] as string | undefined;
      const o = key && objs.find((x) => x.key === key);
      if (!key || (o && Date.parse(o.lastModified) > week)) continue;
      if (o) { await r2.remove(key); mp4s++; }
      Object.assign(del, { [`hls.${field}`]: FieldValue.delete(), [st]: FieldValue.delete(), [`${st}Since`]: FieldValue.delete() });
    }
    if (Object.keys(del).length) await d.ref.update(del);
  }
  if (mp4s || olds) console.log(`stockage des montages : ${mp4s} fichier(s) MP4 de plus de 7 jours et ${olds} fichier(s) d'anciennes versions effacés`);
}

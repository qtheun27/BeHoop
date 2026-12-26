// Préparation des vidéos d'un montage en parallèle (render.yml, tâches « norm » 0 à N-1) : chaque tâche prend sa part des
// vidéos (répartie par durée, la plus longue d'abord), les prépare (1080p30, HDR → SDR, débruitage) et les dépose dans R2
// (render-tmp/{id}/). Le montage (run.ts) les récupère ensuite ; une vidéo manquante (tâche en échec) y est préparée.
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { prepare, videoOrder, normKey } from './run';
import { meter } from './meter';
import { spread, pieceLen } from '../../shared/pieces';
import type { MediaItem } from '../../shared/types';

if (import.meta.url === `file://${process.argv[1]}`) {
  const [id, k, n] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
  if (!id || !/^[a-z0-9]{8,32}$/.test(id) || !(k >= 0 && k < n)) throw new Error('paramètres invalides');
  const { admin, R2 } = await import('../lib/admin');
  const { db } = admin();
  const r2 = new R2();
  const mv = (await db.doc(`matchVideos/${id}`).get()).data();
  if (!mv) throw new Error('Montage introuvable');
  const all = videoOrder(mv.media as MediaItem[]);
  const mine = spread(all, n, pieceLen, (v) => v.id)[k];
  const work = join(resolve(import.meta.dirname, '../..'), 'out', 'norm', id); mkdirSync(work, { recursive: true });
  // Avancement commun à toutes les tâches (5 → 55 %), vidéo en cours comprise
  const mt = meter(db.doc(`renderJobs/${id}`), { phase: 'norm', label: 'Préparation des vidéos', lo: 5, hi: 55, secs: all.reduce((t, m) => t + pieceLen(m), 0), count: all.length }, k);
  console.log(`tâche ${k + 1}/${n} : ${mine.length} vidéo(s) sur ${all.length}`);
  // Dès le départ : l'appli affiche la préparation (sinon « En file d'attente · 0 % » jusqu'à la fin de la première vidéo, longue en 4K)
  await mt.start();
  for (const m of mine) {
    const t0 = Date.now();
    const out = join(work, `norm_${m.id}.mp4`);
    await prepare(m, work, out, { fetchMedia: (x, to) => r2.download(x.r2Key, to), sourceUrl: (x) => r2.signedUrl(x.r2Key) }, (f) => mt.part(pieceLen(m), f));
    await r2.upload(normKey(id, m.id), out, 'video/mp4', 'no-store');
    rmSync(out, { force: true });
    console.log(`  vidéo de ${Math.round(pieceLen(m))} s prête en ${Math.round((Date.now() - t0) / 1000)} s`);
    await mt.done(pieceLen(m));
  }
  rmSync(work, { recursive: true, force: true });
}

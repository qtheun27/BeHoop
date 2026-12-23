// Miniatures (début et fin) et vidéos à télécharger qui commencent par elles, pour les montages du Studio déjà faits : images prises dans la vidéo en ligne. Workflow studio-thumbs.yml, à lancer une fois.
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { admin, R2 } from '../lib/admin';
import { thumbPlan } from '../../shared/thumb';
import { END_LEN } from '../../shared/ffmpeg';
import { coverFile, grabThumb } from './studioCore';

const { db } = admin(), r2 = new R2(), work = resolve(import.meta.dirname, '../../out/studio-thumbs'); mkdirSync(work, { recursive: true });
let n = 0, skip = 0, fail = 0;
for (const d of (await db.collection('bestofs').where('kind', '==', 'studio').get()).docs) {
  const b = d.data(); if (b.status !== 'ready' || !b.r2Key || (b.thumbs && b.files) || !b.studio?.items) continue;
  try {
    const ml = new Map<string, number>();
    for (const x of b.studio.items) if (x.k === 'moment') { const m = (await db.doc(`moments/${x.id}`).get()).data(); ml.set(x.id, Math.max(1, Number(m?.duration ?? 0) - (m?.endCard !== false ? END_LEN : 0))); }
    const p = thumbPlan(b.studio.items, (i) => ml.get(i) ?? 1, b.studio.endCard !== false), f = join(work, 'v.mp4');
    await r2.download(b.r2Key, f);
    const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
    // Montage modifié depuis sa vidéo : les instants ne correspondraient plus, ses miniatures viendront avec sa mise à jour
    if (!p || b.dirty || !(p.end < dur)) { skip++; continue; }
    const base = String(b.r2Key).replace(/\.mp4$/, ''), keys = { start: `${base}-debut.jpg`, end: `${base}-fin.jpg` }, files = { start: `${base}-debut.mp4`, end: `${base}-fin.mp4` };
    for (const k of ['start', 'end'] as const) { const j = join(work, `${k}.jpg`); await grabThumb(f, p[k], b.studio.format === 'h', j); await r2.upload(keys[k], j, 'image/jpeg'); const m = join(work, `${k}.mp4`); await coverFile(f, p[k], m); await r2.upload(files[k], m, 'video/mp4'); }
    const now = (await d.ref.get()).data(); if (now?.r2Key !== b.r2Key || now?.status !== 'ready') { for (const k of [...Object.values(keys), ...Object.values(files)]) await r2.remove(k); skip++; continue; } // refait entre-temps
    const poster = now.thumb === 'end' ? keys.end : keys.start; // choix de l'auteur gardé
    await d.ref.update({ thumbs: { ...keys, plain: p.plain }, files, posterKey: poster });
    const post = db.doc(`posts/bestof-${d.id}`); if ((await post.get()).exists) await post.update({ 'payload.posterKey': poster });
    if (b.posterKey && !Object.values(keys).includes(b.posterKey)) await r2.remove(b.posterKey).catch(() => {});
    n++;
  } catch { fail++; }
}
rmSync(work, { recursive: true, force: true });
console.log(`montages avec miniatures : ${n} · laissés : ${skip} · échecs : ${fail}`);
if (fail) process.exitCode = 1;

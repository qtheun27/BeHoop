// Temps de préparation et d'assemblage sur une vraie vidéo (30 s du dernier match), avant et après le rendu naturel et le
// montage en parallèle. Aucune écriture (ni Firestore, ni R2). Journal public : durées et nombres seulement.
import { join, resolve } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { admin, R2 } from './lib/admin';
import { FFMPEG, inOpts, probe, videoOrder } from './render/run';
import { measureLook } from './render/look';
import { normalizeArgs, segmentArgs } from '../shared/ffmpeg';

const SEC = 30, work = join(resolve(import.meta.dirname, '..'), 'out', 'essai');
const { db } = admin(), r2 = new R2();
const docs = (await db.collection('matchVideos').where('status', '==', 'ready').get()).docs.filter((d) => !d.data().rushesPurged && d.data().media?.length)
  .sort((a, b) => b.updateTime.toMillis() - a.updateTime.toMillis());
let key = '', total = 0;
for (const d of docs) {
  const have = new Set((await r2.list(`rushes/${d.id}/`)).map((x) => x.key)), l = videoOrder(d.data().media).filter((m) => have.has(m.r2Key));
  if (l.length) { key = l[0].r2Key; total = l.reduce((t, m) => t + (m.duration ?? 0), 0); break; }
}
if (!key) { console.log('aucun original encore disponible : essai impossible'); process.exit(0); }
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
const ff = (a: string[]) => { try { execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...a], { stdio: ['ignore', 'ignore', 'ignore'] }); } catch { throw new Error('ffmpeg a échoué'); } };
const time = async <T>(what: string, f: () => T | Promise<T>) => { const t = Date.now(), r = await f(), s = (Date.now() - t) / 1000; console.log(`${what} : ${s.toFixed(1)} s (${(s / SEC).toFixed(2)} s par seconde filmée)`); return r; };
const u = await r2.signedUrl(key), p = await probe(u), cut = { start: 60, end: 60 + SEC }, n = join(work, 'n.mp4');
console.log(`source ${p.width}×${p.height}, HDR ${p.hdr ? 'oui' : 'non'} ; ${Math.round(total)} s filmées dans ce match`);
const look = await time('mesure', () => measureLook({ input: u, start: cut.start, len: 300, hdr: p.hdr }));
for (let i = 0; i < 2; i++) {
  await time('préparation avant', () => ff(normalizeArgs(u, n, p, cut, {}, inOpts(u))));
  await time('préparation après', () => ff(normalizeArgs(u, n, p, cut, look, inOpts(u))));
}
const inp = [{ path: n, duration: SEC }], s = join(work, 's.mov');
await time('assemblage avant (1080p puis 720p)', () => { ff(segmentArgs(inp, s, {}).args.map((x) => (x === 'faster' ? 'medium' : x)));
  ff(['-y', '-i', s, '-vf', 'scale=-2:720', '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '2500k', '-an', join(work, 'a.mp4')]); });
await time('assemblage après (1080p et 720p)', () => ff(segmentArgs(inp, s, { out720: join(work, 'b.mp4') }).args));
rmSync(work, { recursive: true, force: true });
process.exit(0);

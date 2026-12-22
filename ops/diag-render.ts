// Essai du montage complet sur de vraies vidéos, sans rien publier : quelques secondes de chaque vidéo du dernier match dont
// les originaux sont encore là, lues directement dans R2, préparées, assemblées puis montées sur la machine de l'essai.
// Aucune écriture (ni Firestore, ni R2). Journal public : durées et nombres seulement.
import { join, resolve } from 'node:path';
import { rmSync } from 'node:fs';
import { admin, R2 } from './lib/admin';
import { render, renderUnits, videoOrder, probe, type Job } from './render/run';
import { measureLook } from './render/look';
import { copyFileSync } from 'node:fs';
import { settingsFromStore, type MediaItem } from '../shared/types';

const SEC = 12, ROOT = resolve(import.meta.dirname, '..');
const { db } = admin(), r2 = new R2();
const docs = (await db.collection('matchVideos').where('status', '==', 'ready').get()).docs.filter((d) => !d.data().rushesPurged && d.data().media?.length)
  .sort((a, b) => b.updateTime.toMillis() - a.updateTime.toMillis());
let mv: FirebaseFirestore.DocumentData | undefined, all: MediaItem[] = [];
for (const d of docs) {
  const have = new Set((await r2.list(`rushes/${d.id}/`)).map((x) => x.key));
  all = videoOrder(d.data().media).filter((m) => have.has(m.r2Key));
  if (all.length) { mv = d.data(); break; }
}
if (!mv) { console.log('aucun original encore disponible : essai impossible'); process.exit(0); }
console.log(`${all.length} vidéo(s) d'origine disponibles`);
// Une vidéo au plus par quart, SEC secondes chacune, en deux morceaux collés (comme une longue vidéo)
const pick = [1, 2, 3, 4].map((q) => all.find((m) => m.quarter === q)).filter((m): m is MediaItem => !!m);
const media = pick.flatMap((m, i) => {
  const s = Math.max(0, Math.floor((m.cut?.start ?? 0) + Math.min(20, Math.max(0, (m.duration ?? 40) - SEC - 5)))), whole = { start: s, end: s + SEC };
  return [0, 1].map((k) => ({ ...m, id: `t${i}${k}`, order: k, segs: null, cut: { start: s + (k * SEC) / 2, end: s + ((k + 1) * SEC) / 2 }, whole, cont: k === 1, exact: k === 0 }));
});
const job: Job = { id: 'essai', version: 1, settings: settingsFromStore(mv.settings), media, visibility: 'team', teamIdPrivate: null };
const time = async <T>(what: string, f: () => Promise<T>) => { const t = Date.now(); const r = await f(); console.log(`${what} : ${((Date.now() - t) / 1000).toFixed(1)} s`); return r; };
for (const m of pick) {
  const u = await r2.signedUrl(m.r2Key), p = await probe(u);
  console.log(`source ${p.width}×${p.height}, HDR ${p.hdr ? 'oui' : 'non'}, ${Math.round(p.duration)} s`);
  const l = await time('  mesure lumière et volume (lecture directe)', () => measureLook({ input: u, start: 0, len: Math.min(p.duration, 60), hdr: p.hdr }));
  console.log(`  réglages trouvés : image ${l.vf ? 'oui' : 'NON'}, volume ${l.af?.split(',')[0] ?? 'inchangé'}`);
}
const hooks = { fetchMedia: async () => { throw new Error('la lecture directe a échoué'); }, sourceUrl: (m: MediaItem) => r2.signedUrl(m.r2Key) };
const work = join(ROOT, 'out', 'essai');
const r = await time(`montage complet de ${pick.length} × ${SEC} s`, () => render(job, work, {
  ...hooks, progress: async () => {},
  fetchUnit: async (u, a, b) => { await time(`  séquence du quart ${u.q} (préparation et assemblage)`, () => renderUnits(job, [u], join(ROOT, 'out', 'essai-parts'), hooks, async (_, f) => { copyFileSync(f.path, a); copyFileSync(f.path720, b); })); return true; },
}));
for (const q of ['1080p', '720p']) { const p = await probe(join(r.hls, q, 'index.m3u8')); console.log(`${q} : ${p.width}×${p.height}, ${p.duration.toFixed(2)} s, son ${p.hasAudio ? 'oui' : 'NON'}`); }
console.log(`durée ${r.duration.toFixed(2)} s ; chapitres ${r.chapters.map((c) => `${c.title} ${c.start.toFixed(1)}–${c.end.toFixed(1)}`).join(' · ')}`);
rmSync(work, { recursive: true, force: true });
process.exit(0);

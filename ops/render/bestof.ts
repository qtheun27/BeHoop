// Rendu d'un best-of (bestofs/{id}) : ses Moments téléchargés de R2, assemblés (bestofCore.ts), envoyés dans R2 ;
// publication dans Highlights (sauf best-of privé : il mélange plusieurs Équipes 🔒) et ajout à « Mes créations ».
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { assembleBestof } from './bestofCore';
import { admin, R2, notifyUsers, libraryAdd } from '../lib/admin';
import { libEntry } from '../../shared/library';
import { bestofKey, type BestofVis } from '../../shared/bestof';
import { N } from '../../shared/notifText';

const ROOT = resolve(import.meta.dirname, '../..');
const id = process.argv[2];
const { db, FieldValue } = admin();
const r2 = new R2();
const ref = db.doc(`bestofs/${id}`);
try {
  const b = (await ref.get()).data()!;
  const work = join(ROOT, 'out', 'bestof', id); rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
  const step = (progress: number, label: string) => ref.update({ progress, step: label }).catch(() => {});
  await ref.update({ status: 'running', progress: 5, step: 'Préparation' });
  const inputs: { path: string; endCard: boolean }[] = [];
  for (const [i, mid] of (b.momentIds as string[]).entries()) {
    const m = (await db.doc(`moments/${mid}`).get()).data();
    if (!m?.r2Key) throw new Error('Moment introuvable');
    const path = join(work, `src_${i}.mp4`);
    await r2.download(m.r2Key, path);
    inputs.push({ path, endCard: m.endCard !== false });
  }
  let music: { path: string; start: number } | undefined;
  if (b.music?.audio) {
    const r = await fetch(b.music.audio);
    if (!r.ok) throw new Error(`bande son introuvable (${r.status})`);
    const mp = join(work, 'music.mp3'); writeFileSync(mp, Buffer.from(await r.arrayBuffer()));
    music = { path: mp, start: Number(b.music.start) || 0 };
  }
  const title = b.title || 'Best-of';
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  let res;
  try { res = await assembleBestof({ browser, work, inputs, title, music, step }); } finally { await browser.close(); }
  const vis: BestofVis = { visibility: b.visibility, teamIdPrivate: b.teamIdPrivate ?? null };
  const key = bestofKey(id, vis, b.authorUid), posterKey = key.replace(/\.mp4$/, '.jpg');
  await step(95, 'Envoi');
  await r2.upload(key, res.out, 'video/mp4');
  await r2.upload(posterKey, res.poster, 'image/jpeg');
  await ref.update({ status: 'ready', progress: 100, step: 'Prêt', r2Key: key, posterKey, duration: Math.round(res.duration * 10) / 10, readyAt: FieldValue.serverTimestamp() });
  if (vis.visibility !== 'private') {
    const payload = { bestofId: id, videoKey: key, title, ...(b.text ? { text: b.text } : {}), ...(b.music ? { music: { title: b.music.title, artist: b.music.artist, license: b.music.license, url: b.music.url } } : {}),
      duration: Math.round(res.duration), posterKey, count: (b.momentIds as string[]).length };
    await db.doc(`posts/bestof-${id}`).set({
      type: 'moment', authorUid: b.authorUid, authorName: b.authorName ?? '', clubId: null, teamIds: b.teamIds ?? [], targets: (b.teamIds ?? []).filter(Boolean).map((x: number) => `t:${x}`),
      visibility: vis.visibility, teamIdPrivate: vis.teamIdPrivate, hidden: b.inFeed === false, ...(b.inFeed === false ? { hiddenReason: 'auteur', hiddenBy: b.authorUid } : {}), reactions: {},
      createdAt: FieldValue.serverTimestamp(), payload,
    });
    await libraryAdd(db, b.authorUid, libEntry(`bestof-${id}`, { type: 'moment', createdAt: Date.now(), hidden: b.inFeed === false, hiddenReason: b.inFeed === false ? 'auteur' : null })).catch(() => {});
  }
  await notifyUsers([b.authorUid], { title: N.bestofReady, body: title, url: `/app/#/bestof/${id}` }, 'videoReady', null).catch(() => 0);
} catch (e) {
  console.error(e);
  await ref.update({ status: 'error', error: String((e as Error).message).slice(0, 300) }).catch(() => {});
  process.exitCode = 1;
}

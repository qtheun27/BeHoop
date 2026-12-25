// Rendu d'un montage du Studio (bestofs/{id}, kind « studio ») : sources téléchargées de R2 (seuls les segments utiles des
// vidéos de match), assemblage (studioCore.ts), envoi dans R2, publication dans Highlights (sauf montage privé) et « Mes créations ».
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { ownPlan, ownStyle } from '../../shared/ownMusic';
import { posterDates } from '../../shared/calendar';
import { bestofFiles, thumbPlan } from '../../shared/thumb';
import { loopWav, ownWav } from './ownWav';
import { coverFile, renderStudio, SFX_DIR, type LocalBlock } from './studioCore';
import { admin, R2, notifyUsers, libraryAdd } from '../lib/admin';
import { firstVideoPts } from './run';
import { libEntry } from '../../shared/library';
import { bestofKey, type BestofVis } from '../../shared/bestof';
import { END_LEN } from '../../shared/ffmpeg';
import { deviceKeys, STUDIO_SECONDS, type Studio } from '../../shared/studio';
import { N } from '../../shared/notifText';

const ROOT = resolve(import.meta.dirname, '../..');
const id = process.argv[2];
const { db, FieldValue } = admin();
const r2 = new R2();
const ref = db.doc(`bestofs/${id}`);
try {
  const b = (await ref.get()).data()!;
  if (b.kind !== 'studio') throw new Error('pas un montage du Studio');
  const st = b.studio as Studio;
  const work = join(ROOT, 'out', 'studio', id); rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
  const step = (progress: number, label: string) => ref.update({ progress, step: label }).catch(() => {});
  await ref.update({ status: 'running', progress: 3, step: 'Préparation' });

  // Vidéos de match : liste des segments 1080p (téléchargée une fois par vidéo)
  type Seg = { name: string; t: number; dur: number };
  const hls = new Map<string, { dir: string; head: string[]; segs: Seg[]; base: string; done: boolean; logo: boolean }>();
  const videoOf = async (vid: string) => {
    if (hls.has(vid)) return hls.get(vid)!;
    const mv = (await db.doc(`matchVideos/${vid}`).get()).data();
    if (!mv?.hls?.masterKey || mv.status !== 'ready') throw new Error('vidéo de match indisponible');
    const base = String(mv.hls.masterKey).replace('master.m3u8', '1080p/index.m3u8');
    const dir = join(work, `v_${vid}`); mkdirSync(dir, { recursive: true });
    await r2.download(base, join(dir, 'index.m3u8'));
    const list = readFileSync(join(dir, 'index.m3u8'), 'utf8').split('\n');
    const head = list.slice(0, list.findIndex((l) => l.startsWith('#EXTINF'))).filter((l) => l && !l.startsWith('#EXT-X-MEDIA-SEQUENCE') && !l.startsWith('#EXT-X-ENDLIST'));
    const segs: Seg[] = []; let t = 0;
    for (let i = 0; i < list.length; i++) { const d = /#EXTINF:([\d.]+)/.exec(list[i]); if (!d) continue; segs.push({ name: list[i + 1], t, dur: Number(d[1]) }); t += Number(d[1]); }
    const x = { dir, head, segs, base, done: !!mv.hls.look, logo: !!mv.hls.logo }; hls.set(vid, x); return x;
  };
  const got = new Set<string>();
  const sfx = (s?: string | null) => (s && existsSync(join(SFX_DIR, `${s}.m4a`)) ? join(SFX_DIR, `${s}.m4a`) : null);
  const blocks: LocalBlock[] = [];
  for (const [i, x] of st.items.entries()) {
    await step(3 + Math.round((i / st.items.length) * 7), 'Téléchargement des sources');
    const common = { tr: x.tr, sfx: sfx(x.sfx) };
    if (x.k === 'clip') {
      const v = await videoOf(x.v);
      // Seuls les segments du passage : petite liste à part (FFmpeg n'a pas à chercher dans tout le match)
      const own = v.segs.filter((g) => g.t + g.dur > x.s - 1 && g.t < x.e + 1);
      if (!own.length) throw new Error(`passage ${i + 1} hors de la vidéo`);
      for (const g of own) { const p = join(v.dir, g.name); if (!got.has(p)) { await r2.download(v.base.replace('index.m3u8', g.name), p); got.add(p); } }
      const pl = join(v.dir, `clip_${i}.m3u8`);
      writeFileSync(pl, [...v.head, ...own.flatMap((g) => [`#EXTINF:${g.dur.toFixed(6)},`, g.name]), '#EXT-X-ENDLIST', ''].join('\n'));
      // Découpe à l'image près, à partir de l'horodatage de la 1re image de cette petite liste
      const t0 = await firstVideoPts(join(v.dir, own[0].name)).catch(() => NaN);
      blocks.push({ k: 'clip', input: pl, t0: Number.isFinite(t0) ? t0 : undefined, done: v.done, logo: v.logo, start: x.s - own[0].t, len: x.e - x.s, fit: x.fit === 'full' ? 'full' : 'fit', pos: x.pos ?? 0.5, keys: x.keys, zf: x.zf, py: x.py, sound: x.snd !== false, texts: x.texts, replay: x.replay, zoom: x.zoom, slow: x.slow, freeze: x.freeze, score: x.score, ...common });
    } else if (x.k === 'moment') {
      const m = (await db.doc(`moments/${x.id}`).get()).data();
      if (!m?.r2Key) throw new Error('Moment introuvable');
      const p = join(work, `m_${i}.mp4`); await r2.download(m.r2Key, p);
      blocks.push({ k: 'video', input: p, len: Math.max(1, Number(m.duration ?? 0) - (m.endCard !== false ? END_LEN : 0)), ...common });
    } else if (x.k === 'photo') {
      const p = join(work, `ph_${i}.${x.key.split('.').pop()}`); await r2.download(x.key, p);
      blocks.push({ k: 'photo', input: p, len: x.d, move: x.m ?? 'in', ...common });
    } else if (x.k === 'vid') {
      const p = join(work, `dv_${i}.${x.key.split('.').pop()}`); await r2.download(x.key, p);
      blocks.push({ k: 'dev', input: p, start: x.s, len: x.e - x.s, fit: x.fit === 'full' ? 'full' : 'fit', pos: x.pos ?? 0.5, keys: x.keys, zf: x.zf, py: x.py, sound: x.snd !== false, texts: x.texts, replay: x.replay, zoom: x.zoom, slow: x.slow, freeze: x.freeze, score: x.score, ...common });
    } else if (x.k === 'text') blocks.push({ k: 'text', t: x.t, st: x.st, bg: x.bg, fx: x.fx, len: x.d, ...common });
    else if (x.k === 'poster') blocks.push({ k: 'poster', p: x.p, len: x.d, ...common });
    else throw new Error(`élément ${i + 1} à compléter`);
  }
  let music: { path: string; start: number; mix?: number; duck?: boolean; own?: boolean } | null = null;
  const own = st.mute ? undefined : ownStyle(st.music?.id); // musique coupée : ses réglages restent dans le montage
  if (own) {
    const mlen = new Map(blocks.flatMap((x, i) => { const y = st.items[i]; return y.k === 'moment' ? [[y.id, x.len] as const] : []; }));
    music = { path: ownWav(ownPlan(own.id, st.items, (mid) => mlen.get(mid) ?? 1, st.endCard !== false), join(work, 'music.wav')), start: 0, mix: st.music?.mix, duck: st.music?.duck, own: true };
  } else if (b.music?.audio && !st.mute) {
    const r = await fetch(b.music.audio);
    if (!r.ok) throw new Error(`bande son introuvable (${r.status})`);
    const mp = join(work, 'music.mp3'); writeFileSync(mp, Buffer.from(await r.arrayBuffer()));
    const loop = Array.isArray(b.music.loop) ? (b.music.loop as [number, number]) : null, long = Number(b.duration) || STUDIO_SECONDS;
    music = { path: loop ? loopWav(mp, Number(b.music.start) || 0, long + 1, loop, join(work, 'music.wav')) : mp, start: loop ? 0 : Number(b.music.start) || 0, mix: st.music?.mix, duck: st.music?.duck };
  }
  const mlOf = new Map(blocks.flatMap((x, i) => { const y = st.items[i]; return y.k === 'moment' ? [[y.id, x.len] as const] : []; })), plan = thumbPlan(st.items, (mid) => mlOf.get(mid) ?? 1, st.endCard !== false);
  // Dates annoncées par les affiches de cette vidéo : bouton « Ajouter au calendrier »
  const dates = posterDates(st.items, (mid) => mlOf.get(mid) ?? 1, st.endCard !== false), title = st.title || 'Montage';
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  let res;
  try {
    res = await renderStudio({ browser, work, id, format: st.format, blocks, title: st.title, endCard: st.endCard !== false, end: st.end, wave: st.wave, music, matchSound: !music || st.matchSound !== false, mute: st.mute === 'all', thumbs: plan, step });
  } finally { await browser.close(); }
  const vis: BestofVis = { visibility: b.visibility, teamIdPrivate: b.teamIdPrivate ?? null };
  // Nouvelle version d'un montage modifié → nouveau fichier (pas d'ancienne copie en cache)
  const key = bestofKey(id, vis, b.authorUid).replace(/\.mp4$/, b.rev ? `-${b.rev}.mp4` : '.mp4'), thumbs = { start: key.replace(/\.mp4$/, '-debut.jpg'), end: key.replace(/\.mp4$/, '-fin.jpg'), plain: plan?.plain ?? [] };
  await step(95, 'Envoi');
  await r2.upload(key, res.out, 'video/mp4');
  await r2.upload(thumbs.start, res.thumbs.start, 'image/jpeg'); await r2.upload(thumbs.end, res.thumbs.end, 'image/jpeg');
  // À télécharger : la première image du fichier est la miniature (sinon tout noir dans une messagerie si un texte n'est pas encore apparu)
  const files = { start: key.replace(/\.mp4$/, '-debut.mp4'), end: key.replace(/\.mp4$/, '-fin.mp4') }, clamp = (x: number) => Math.min(x, res.duration - 0.1);
  for (const [k, at] of [['start', plan?.start ?? 0.04], ['end', plan?.end ?? res.duration]] as const) { const f = join(work, `dl_${k}.mp4`); await coverFile(res.out, clamp(at), f); await r2.upload(files[k], f, 'video/mp4'); }
  // Choix de l'auteur gardé d'une version à l'autre (relu ici : il a pu changer pendant le montage)
  const posterKey = (await ref.get()).data()?.thumb === 'end' ? thumbs.end : thumbs.start;
  await ref.update({ status: 'ready', progress: 100, step: 'Prêt', r2Key: key, posterKey, thumbs, files, dates, duration: Math.round(res.duration * 10) / 10, readyAt: FieldValue.serverTimestamp(), error: FieldValue.delete(),
    // Photos et vidéos envoyées depuis l'appareil : effacées 48 h après le montage, comme les rushes (ops/purge-studio.ts)
    ...(deviceKeys(st.items, b.authorUid).length ? { purgeAfter: new Date(Date.now() + 48 * 3600e3) } : {}) });
  for (const k of (Array.isArray(b.prevKeys) ? b.prevKeys : []) as string[]) if (k && !bestofFiles({ r2Key: key, thumbs, files }).includes(k)) await r2.remove(k).catch(() => {});
  if (b.prevKeys) await ref.update({ prevKeys: FieldValue.delete() });
  const post = db.doc(`posts/bestof-${id}`);
  if (vis.visibility !== 'private') {
    const payload = { bestofId: id, studio: true, format: st.format, videoKey: key, title, ...(st.text ? { text: st.text } : {}),
      ...(b.music ? { music: { title: b.music.title, artist: b.music.artist, license: b.music.license, url: b.music.url } } : {}),
      duration: Math.round(res.duration), posterKey, count: st.items.length };
    const old = (await post.get()).data();
    // Montage modifié : la publication garde ses réactions, sa date et un éventuel masquage par la modération
    if (old) await post.update({ payload, visibility: vis.visibility, teamIdPrivate: vis.teamIdPrivate, teamIds: b.teamIds ?? [], targets: (b.teamIds ?? []).filter(Boolean).map((x: number) => `t:${x}`),
      ...(!old.hidden || old.hiddenReason === 'auteur' ? { hidden: b.inFeed === false, hiddenReason: b.inFeed === false ? 'auteur' : null } : {}) });
    else await post.set({
      type: 'moment', authorUid: b.authorUid, authorName: b.authorName ?? '', clubId: null, teamIds: b.teamIds ?? [], targets: (b.teamIds ?? []).filter(Boolean).map((x: number) => `t:${x}`),
      visibility: vis.visibility, teamIdPrivate: vis.teamIdPrivate, hidden: b.inFeed === false, ...(b.inFeed === false ? { hiddenReason: 'auteur', hiddenBy: b.authorUid } : {}), reactions: {},
      createdAt: FieldValue.serverTimestamp(), payload,
    });
    await libraryAdd(db, b.authorUid, libEntry(`bestof-${id}`, { type: 'moment', createdAt: old?.createdAt ?? Date.now(), hidden: b.inFeed === false, hiddenReason: b.inFeed === false ? 'auteur' : null })).catch(() => {});
  } else await post.delete().catch(() => {}); // devenu privé (nouvelle source privée d'une autre équipe) : plus de publication
  await notifyUsers([b.authorUid], { title: N.studioReady, body: title, url: `/app/#/bestof/${id}` }, 'videoReady', null).catch(() => 0);
} catch (e) {
  console.error(e);
  // Montage modifié : en cas d'échec, l'ancienne version (toujours en ligne) reste visible
  const cur = (await ref.get().catch(() => null))?.data();
  await ref.update(cur?.rev && cur?.r2Key ? { status: 'ready', dirty: true, prevKeys: FieldValue.delete(), error: String((e as Error).message).slice(0, 300) } : { status: 'error', error: String((e as Error).message).slice(0, 300) }).catch(() => {});
  process.exitCode = 1;
}

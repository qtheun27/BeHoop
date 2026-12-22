// Rendu d'un Moment : 1 à 6 passages (5–30 s chacun, 60 s au total) en vertical 9:16, plein écran recadré ou image entière
// sur fond flou, enchaînés par une vague ; bandeau score + logos des clubs, logo BeHoop animé sous le bandeau.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { ff, probe, firstVideoPts } from './run';
import { measureLook } from './look';
import { waveFrames, WAVE_CUT } from './wave';
import { bugTrack } from './bug';
import { cleanCorner, logoTrack } from './unlogo';
import { shareCard, endCard } from './shareCard';
import { momentClipArgs, momentJoinArgs, joinPairArgs, endCardArgs, END_LEN, type MomentLayout, type CropKey } from '../../shared/ffmpeg';
import { textFrames, TEXT_Y, type TextKind } from './textFx';
import { admin, R2, notifyUsers, libraryAdd } from '../lib/admin';
import { libEntry } from '../../shared/library';
import { settingsFromStore } from '../../shared/types';
import { N } from '../../shared/notifText';

const ROOT = resolve(import.meta.dirname, '../..');
const SITE = process.env.SITE_URL ?? 'https://behoop.be';
const id = process.argv[2];
const { db, FieldValue } = admin();
const r2 = new R2();
const ref = db.doc(`moments/${id}`);
try {
  const m = (await ref.get()).data()!;
  const mv = (await db.doc(`matchVideos/${m.matchVideoId}`).get()).data()!;
  const work = join(ROOT, 'out', 'moment', id); rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
  // Avancement suivi en direct dans l'appli (comme pour les vidéos de match)
  const step = (progress: number, label: string) => ref.update({ progress, step: label }).catch(() => {});
  await ref.update({ status: 'running', progress: 5, step: 'Préparation' });
  // Passages (plusieurs possibles, enchaînés par une vague) ; anciens Moments : un seul passage, image entière
  type FxText = { t: number; w: string; k: TextKind; y?: string };
  const clips: { start: number; end: number; keys?: CropKey[]; texts?: FxText[]; replay?: number; zoom?: number | null; score?: [number, number]; q?: number }[] = Array.isArray(m.clips) && m.clips.length ? m.clips : [{ start: m.start, end: m.end }];
  const layout: MomentLayout = m.layout === 'full' ? 'full' : 'fit';
  const pos = typeof m.pos === 'number' ? m.pos : 0.5;
  // Source : variante 1080p HLS (seuls les segments utiles sont téléchargés)
  const src1080 = mv.hls.masterKey.replace('master.m3u8', '1080p/index.m3u8');
  await r2.download(src1080, join(work, 'index.m3u8'));
  const list = readFileSync(join(work, 'index.m3u8'), 'utf8').split('\n');
  // Segments de la vidéo avec leur heure de début ; chaque passage aura sa propre petite liste (seuls ses segments,
  // téléchargés) : FFmpeg n'a plus à chercher dans la liste complète du match, où les autres segments manquent
  const head = list.slice(0, list.findIndex((l) => l.startsWith('#EXTINF'))).filter((l) => l && !l.startsWith('#EXT-X-MEDIA-SEQUENCE') && !l.startsWith('#EXT-X-ENDLIST'));
  const segs: { name: string; t: number; dur: number }[] = [];
  let t = 0;
  for (let i = 0; i < list.length; i++) {
    const d = /#EXTINF:([\d.]+)/.exec(list[i]); if (!d) continue;
    segs.push({ name: list[i + 1], t, dur: Number(d[1]) }); t += Number(d[1]);
  }
  const segsOf = (c: { start: number; end: number }) => segs.filter((g) => g.t + g.dur > c.start - 1 && g.t < c.end + 1);
  const need = [...new Set(clips.flatMap((c) => segsOf(c).map((g) => g.name)))];
  await step(10, 'Téléchargement des images');
  for (const s of need) await r2.download(src1080.replace('index.m3u8', s), join(work, s));
  // Bandeau du score 1080×300 rendu par Chromium. Logos des clubs : adresses du site (/logos/…) rendues absolues
  // (le bandeau est une page locale : une adresse relative ne trouverait pas l'image).
  const st = settingsFromStore(mv.settings); const [h, a] = st.scores[3];
  const abs = (u: string) => (/^\/[^/]/.test(u ?? '') ? `${SITE}${u}` : u ?? '');
  const logo = (u: string, c: string) => `<div class="l" style="box-shadow:0 0 0 5px ${c}">${u ? `<img src="${abs(u)}">` : ''}</div>`;
  // Bandeau : score final (par défaut), score au moment de chaque passage (avec le quart), ou aucun
  const scoreMode: 'final' | 'live' | 'none' = m.scoreMode === 'live' || m.scoreMode === 'none' ? m.scoreMode : 'final';
  const bannerHtml = (sh: number, sa: number, label = '') => `<html><head><style>body{margin:0;width:1080px;height:300px;background:linear-gradient(#0a0c12f0,#0a0c1200);font-family:Oswald,Arial;color:#fff;display:flex;align-items:center;justify-content:center;gap:28px;position:relative}
    .l{width:110px;height:110px;border-radius:50%;background:#fff;display:grid;place-items:center;overflow:hidden}.l img{width:78%;height:78%;object-fit:contain}
    .s{font-family:Anton,Impact;font-size:96px}.g{color:#f2c14e}.q{position:absolute;left:0;right:0;top:250px;text-align:center;font:700 30px Oswald,Arial;letter-spacing:.25em;color:#f2c14e}</style></head>
    <body>${logo(st.home.logo, st.home.color)}<div class="s ${sh > sa ? 'g' : ''}">${sh}</div><div class="s" style="opacity:.5">–</div>
    <div class="s ${sa > sh ? 'g' : ''}">${sa}</div>${logo(st.away.logo, st.away.color)}${label ? `<div class="q">${label}</div>` : ''}</body></html>`;
  const qLabel = (q: number) => (q >= 1 && q <= 4 ? `Q${q}` : '');
  const bannerSpecs: { key: string; html: string }[] = scoreMode === 'none' ? []
    : scoreMode === 'final' ? [{ key: 'banner', html: bannerHtml(h, a) }]
    : clips.map((c, i) => ({ key: `banner_${i}`, html: bannerHtml(c.score?.[0] ?? h, c.score?.[1] ?? a, qLabel(c.q ?? 0)) }));
  const withEnd = m.endCard !== false;
  const b = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  let bug: string | undefined, wave: string | undefined, card: string | undefined;
  const fxFrames = new Map<string, string>();
  let endPng: string | undefined;
  try {
    const p = await b.newPage({ viewport: { width: 1080, height: 300 } });
    for (const x of bannerSpecs) {
      writeFileSync(join(work, `${x.key}.html`), x.html);
      await p.goto('file://' + join(work, `${x.key}.html`)); await p.waitForLoadState('networkidle');
      await p.screenshot({ path: join(work, `${x.key}.png`), omitBackground: true });
    }
    await p.close();
    if (withEnd) endPng = await endCard(b, st, join(work, 'end.png'), m.title || st.title).catch((e) => { console.error('carte de fin', e); return undefined; });
    // Logo BeHoop animé sous le bandeau ; celui incrusté dans la vidéo du match est retiré de chaque passage (il serait
    // coupé par le recadrage) : un seul logo à l'écran, entier
    bug = await bugTrack(b, work);
    if (clips.length > 1 || withEnd) wave = await waveFrames(b, work, [st.home.color, st.away.color]);
    card = await shareCard(b, st, join(work, 'share.jpg'), m.title || 'Moment').catch(() => undefined);
    // Textes animés (une séquence par mot différent) et étiquette « REPLAY » des ralentis
    for (const x of clips.flatMap((c) => c.texts ?? [])) {
      const id = `${x.k}:${x.w}`; if (fxFrames.has(id)) continue;
      fxFrames.set(id, await textFrames(b, join(work, `txt_${fxFrames.size}`), x.w, x.k === 'free' ? 'free' : 'hit'));
    }
    for (const n of new Set(clips.map((c) => c.replay ?? 0).filter((n) => n > 0))) fxFrames.set(`tag:${n}`, await textFrames(b, join(work, `tag_${n}`), 'REPLAY', 'tag', n * 2));
  } finally { await b.close(); }
  // Chaque passage au format vertical, puis assemblage (une seule passe finale)
  const parts: { path: string; duration: number }[] = [], mainLen: number[] = [];
  const tk = mv.hls.logo && bug ? await logoTrack(bug) : undefined;
  let filmLogo = false; // logo du match resté dans l'image (retrait impossible)
  const noLogo = async (pl: string, t0: number | undefined, a0: number, z0: number, output: string) => {
    if (!tk) return undefined;
    if (t0 == null) { filmLogo = true; return undefined; }
    return (await cleanCorner({ input: pl, from: t0 + a0, len: z0 - a0, output }, tk).catch((e) => { console.error('logo', e); filmLogo = true; return null; })) ?? undefined;
  };
  for (const [i, c] of clips.entries()) {
    const f = join(work, `clip_${i}.mp4`);
    const own = segsOf(c); if (!own.length) throw new Error(`passage ${i + 1} hors de la vidéo`);
    const pl = join(work, `clip_${i}.m3u8`);
    writeFileSync(pl, [...head, ...own.flatMap((g) => [`#EXTINF:${g.dur.toFixed(6)},`, g.name]), '#EXT-X-ENDLIST', ''].join('\n'));
    const t0 = await firstVideoPts(join(work, own[0].name)).catch(() => undefined); // découpe exacte à l'image près
    const s0 = c.start - own[0].t, e0 = c.end - own[0].t, keys = c.keys?.length ? c.keys : pos;
    // Lumière et volume : déjà réglés dans les vidéos de match récentes ; sinon mesurés sur le passage
    const look = mv.hls.look ? undefined : await measureLook({ input: pl, start: s0, len: e0 - s0 });
    const patch = await noLogo(pl, t0, s0, e0, join(work, `clip_${i}_l.mp4`));
    const zoomAt = typeof c.zoom === 'number' && c.zoom >= 0 && c.zoom <= c.end - c.start ? c.zoom : null;
    if (c.replay && c.replay > 0) {
      // Replay au ralenti des dernières secondes, juste après le passage (cadrage décalé d'autant)
      const n = Math.min(c.replay, c.end - c.start), off = c.end - c.start - n;
      const rk = typeof keys === 'number' ? keys : (() => { const ks = keys.map((k) => ({ t: k.t - off, pos: k.pos })); const before = ks.filter((k) => k.t <= 0).at(-1); return [...(before ? [{ t: 0, pos: before.pos }] : []), ...ks.filter((k) => k.t > 0)]; })();
      const fm = join(work, `clip_${i}_a.mp4`), fr = join(work, `clip_${i}_r.mp4`);
      await ff(momentClipArgs(pl, s0, e0, layout, keys, fm, { zoomAt, t0, look, patch }));
      await ff(momentClipArgs(pl, e0 - n, e0, layout, typeof rk === 'number' || rk.length ? rk : pos, fr, { slow: 0.5, t0, look, patch: await noLogo(pl, t0, e0 - n, e0, join(work, `clip_${i}_lr.mp4`)) }));
      await ff(joinPairArgs(fm, fr, f));
      mainLen.push((await probe(fm)).duration);
    } else { await ff(momentClipArgs(pl, s0, e0, layout, keys, f, { zoomAt, t0, look, patch })); mainLen.push(c.end - c.start); }
    await step(30 + Math.round(((i + 1) / clips.length) * 50), `Passage ${i + 1}/${clips.length}`);
    const d = (await probe(f)).duration;
    if (!(d > 1)) throw new Error(`passage ${i + 1} vide (${c.start}–${c.end} s)`);
    parts.push({ path: f, duration: d });
  }
  // Retrait impossible et logo du match visible (image entière, ou cadrage tout à droite) : jamais deux logos à l'écran
  if (filmLogo && (layout === 'fit' || pos > 0.85)) bug = undefined;
  await step(85, 'Assemblage');
  const out = join(work, 'moment.mp4');
  const whoosh = join(ROOT, 'render/assets/whoosh.m4a');
  // Bande son du catalogue (facultative) : elle remplace le son du match
  let music: { path: string; start: number } | undefined;
  if (m.music?.audio) {
    const r = await fetch(m.music.audio);
    if (!r.ok) throw new Error(`bande son introuvable (${r.status})`);
    const mp = join(work, 'music.mp3'); writeFileSync(mp, Buffer.from(await r.arrayBuffer()));
    music = { path: mp, start: Number(m.music.start) || 0 };
  }
  // Carte de fin (2,5 s) après le dernier passage, précédée de la vague
  const nClips = parts.length;
  if (endPng) { const ev = join(work, 'end.mp4'); await ff(endCardArgs(endPng, ev)); parts.push({ path: ev, duration: END_LEN }); }
  const endAt = parts.slice(0, nClips).reduce((x, p) => x + p.duration, 0);
  // Bandeaux du score : sur les passages seulement (pas sur la carte de fin)
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((x, p) => x + p.duration, 0));
  const banners = scoreMode === 'none' ? [] : scoreMode === 'final' ? [{ path: join(work, 'banner.png'), from: 0, to: endPng ? endAt : 1e6 }]
    : clips.map((_, i) => ({ path: join(work, `banner_${i}.png`), from: i === 0 ? 0 : starts[i], to: i === nClips - 1 ? (endPng ? endAt : 1e6) : starts[i + 1] }));
  // Textes et étiquettes REPLAY placés sur la ligne de temps finale du Moment
  const overlays: { frames: string; at: number; x: number; y: number }[] = [];
  let at0 = 0;
  for (const [i, c] of clips.entries()) {
    for (const x of c.texts ?? []) { const fr = fxFrames.get(`${x.k}:${x.w}`); if (fr) overlays.push({ frames: fr, at: at0 + Math.min(Math.max(0, x.t), Math.max(0, mainLen[i] - 0.3)), x: 0, y: TEXT_Y[x.y ?? 'mid'] ?? TEXT_Y.mid }); }
    const tg = c.replay ? fxFrames.get(`tag:${c.replay}`) : undefined; if (tg) overlays.push({ frames: tg, at: at0 + mainLen[i], x: 40, y: 320 });
    at0 += parts[i].duration;
  }
  const joined = momentJoinArgs({ overlays, clips: parts, banners, bugUntil: endPng ? endAt : undefined, output: out, bug, wave, waveCut: WAVE_CUT, whoosh: existsSync(whoosh) ? whoosh : undefined, music });
  await ff(joined.args);
  // Affiche du Moment : une image de son premier passage (et non l'affiche du match, recadrée au mauvais endroit)
  const poster = join(work, 'poster.jpg');
  await ff(['-y', '-ss', String(Math.min(2.5, parts[0].duration / 2)), '-i', out, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', poster]);
  const vis = mv.visibility === 'team' ? `team-${mv.teamIdPrivate}` : 'public';
  const key = `moments/${vis}/${m.matchVideoId}/${id}${m.rev ? `-${m.rev}` : ''}.mp4`; // nouvelle version → nouveau fichier (pas d'ancienne copie en cache)
  await r2.upload(key, out, 'video/mp4');
  const posterKey = key.replace(/\.mp4$/, '.jpg');
  await r2.upload(posterKey, poster, 'image/jpeg');
  if (card) await r2.upload(`share/m/${id}.jpg`, card, 'image/jpeg').catch(() => {});
  await ref.update({ status: 'ready', progress: 100, step: 'Prêt', r2Key: key, posterKey, duration: Math.round(joined.duration * 10) / 10, readyAt: FieldValue.serverTimestamp() });
  // Ancienne version (Moment modifié) : fichiers supprimés une fois la nouvelle en ligne
  for (const k of (Array.isArray(m.prevKeys) ? m.prevKeys : []) as string[]) if (k && k !== key && k !== posterKey) await r2.remove(k).catch(() => {});
  if (m.prevKeys) await ref.update({ prevKeys: FieldValue.delete() });
  const payload = { matchVideoId: m.matchVideoId, momentId: id, title: m.title || st.title, ...(m.text ? { text: m.text } : {}), ...(m.music ? { music: { title: m.music.title, artist: m.music.artist, license: m.music.license, url: m.music.url } } : {}), duration: Math.round(joined.duration), posterKey, score: `${h} – ${a}` };
  // Moment modifié : la publication existante garde ses réactions, sa date et sa visibilité ; seul son contenu change
  const post = db.doc(`posts/moment-${id}`);
  const old = m.rev ? (await post.get()).data() : undefined;
  if (old) await post.update({ payload, ...(!old.hidden || old.hiddenReason === 'auteur' ? { hidden: m.inFeed === false, hiddenReason: m.inFeed === false ? 'auteur' : null } : {}) }); // masquage par la modération conservé
  else await post.set({
    type: 'moment', authorUid: m.authorUid, authorName: m.authorName ?? '', clubId: null, teamIds: mv.teamIds, targets: mv.teamIds.filter(Boolean).map((x: number) => `t:${x}`),
    visibility: mv.visibility, teamIdPrivate: mv.teamIdPrivate ?? null, hidden: m.inFeed === false, ...(m.inFeed === false ? { hiddenReason: 'auteur', hiddenBy: m.authorUid } : {}), reactions: {}, createdAt: FieldValue.serverTimestamp(),
    payload,
  });
  // « Mes créations » de l'auteur : le Moment rejoint sa fiche (sinon elle sera reconstruite à sa prochaine ouverture)
  await libraryAdd(db, m.authorUid, libEntry(`moment-${id}`, { ...(old ?? {}), type: 'moment', createdAt: old?.createdAt ?? Date.now(), hidden: m.inFeed === false, hiddenReason: m.inFeed === false ? 'auteur' : null })).catch(() => {});
  await notifyUsers([m.authorUid], { title: N.momentReady, body: m.title || st.title, url: `/app/#/video/${m.matchVideoId}/m-${id}` }, 'videoReady', null).catch(() => 0);
} catch (e) {
  console.error(e);
  // Moment modifié : en cas d'échec, l'ancienne version (toujours en ligne) reste visible
  const cur = (await ref.get().catch(() => null))?.data();
  await ref.update(cur?.rev && cur?.r2Key ? { status: 'ready', prevKeys: FieldValue.delete(), error: String((e as Error).message).slice(0, 300) } : { status: 'error', error: String((e as Error).message).slice(0, 300) }); process.exitCode = 1;
}

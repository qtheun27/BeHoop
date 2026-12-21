// Diagnostic du cadrage des montages du Studio (diag-studio-sync.yml) : pour le dernier montage prêt, compare l'instant
// de chaque passage de match entre la vidéo vue dans l'éditeur (renditions plus légères) et celle du rendu (1080p).
// Dépôt public : le journal ne contient que des nombres (aucun identifiant, titre, nom ou fichier).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { admin, hasFirebase, R2 } from './lib/admin';
import { clipPartArgs } from './render/studioCore';
import { cropPosExpr } from '../shared/ffmpeg';

if (!hasFirebase()) { console.log('Secrets absents'); process.exit(0); }
const { db } = admin();
const r2 = new R2();
const tmp = join(process.cwd(), 'out', 'diag-sync'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
const list = (await db.collection('bestofs').where('kind', '==', 'studio').get()).docs.map((d) => d.data())
  .filter((b) => b.status === 'ready' && b.studio?.items?.length).sort((a, b) => (b.readyAt?.toMillis?.() ?? 0) - (a.readyAt?.toMillis?.() ?? 0));
const b = list[Number(process.env.NTH || 0)];
if (!b) { console.log('Aucun montage prêt'); process.exit(0); }
console.log(`format ${b.studio.format} · ${b.studio.items.length} éléments · modifié depuis la vidéo : ${b.dirty ? 'oui' : 'non'} · rendu il y a ${Math.round((Date.now() - (b.readyAt?.toMillis?.() ?? 0)) / 60000)} min`);
const text = async (key: string) => { const f = join(tmp, 'x.m3u8'); await r2.download(key, f); return (await import('node:fs')).readFileSync(f, 'utf8'); };
const segs = (m: string) => { const out: { name: string; t: number; dur: number }[] = []; let t = 0; const l = m.split('\n');
  for (let i = 0; i < l.length; i++) { const d = /#EXTINF:([\d.]+)/.exec(l[i]); if (d) { out.push({ name: l[i + 1], t, dur: Number(d[1]) }); t += Number(d[1]); } } return out; };
const dims = (f: string) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,sample_aspect_ratio,display_aspect_ratio:stream_side_data=rotation', '-of', 'csv=p=0', f]).toString().trim().replace(/\n/g, ' ');
const firstPts = async (key: string) => { const f = join(tmp, 's.ts'); await r2.download(key, f);
  return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-read_intervals', '%+#1', '-of', 'csv=p=0', f]).toString().trim().split('\n')[0]); };
let n = 0;
for (const x of b.studio.items as any[]) {
  n++;
  if (x.k !== 'clip') { console.log(`#${n} ${x.k}`); continue; }
  const mv = (await db.doc(`matchVideos/${x.v}`).get()).data();
  const master = String(mv?.hls?.masterKey ?? ''); if (!master) { console.log(`#${n} vidéo absente`); continue; }
  const m = await text(master);
  const rends = m.split('\n').filter((l) => l && !l.startsWith('#'));
  const row: string[] = [`#${n} passage ${(x.e - x.s).toFixed(1)} s`, `cadrage ${x.fit ?? 'fit'}${x.zf ? ` ×${x.zf}` : ''}`, `points ${x.keys?.length ?? 0}`,
    `effets ${[x.zoom != null ? 'zoom' : '', x.replay ? 'replay' : '', x.texts?.length ? 'textes' : ''].filter(Boolean).join('+') || 'aucun'}`];
  for (const r of rends) {
    const key = master.replace('master.m3u8', r);
    const sg = segs(await text(key)); const i = sg.findIndex((g) => g.t + g.dur > x.s); if (i < 0) { row.push(`${r.split('/')[0]} hors`); continue; }
    const dir = key.replace(/[^/]+$/, '');
    const p0 = await firstPts(dir + sg[0].name), pi = await firstPts(dir + sg[i].name), dm = dims(join(tmp, 's.ts'));
    row.push(`${r.split('/')[0]} : liste ${sg[i].t.toFixed(2)} s, réel ${(pi - p0).toFixed(2)} s, écart ${(pi - p0 - sg[i].t).toFixed(2)} s, image ${dm}, total ${sg.reduce((a, g) => a + g.dur, 0).toFixed(1)} s`);
  }
  console.log(row.join(' | '));
  if (x.fit !== 'full' || (process.env.ITEM && Number(process.env.ITEM) !== n)) continue;
  // Mesure : le passage recadré comme au rendu, puis, à quelques instants, position réelle du cadre dans l'image entière
  const key = master.replace('master.m3u8', '1080p/index.m3u8'), dir = key.replace(/[^/]+$/, '');
  const m1 = await text(key), sg = segs(m1), own = sg.filter((g) => g.t + g.dur > x.s - 1 && g.t < x.e + 1);
  const lines = m1.split('\n'), head = lines.slice(0, lines.findIndex((l) => l.startsWith('#EXTINF'))).filter((l) => l && !l.startsWith('#EXT-X-MEDIA-SEQUENCE') && !l.startsWith('#EXT-X-ENDLIST'));
  for (const g of own) await r2.download(dir + g.name, join(tmp, g.name));
  const fsx = await import('node:fs'); const pl = join(tmp, 'clip.m3u8');
  fsx.writeFileSync(pl, [...head, ...own.flatMap((g) => [`#EXTINF:${g.dur.toFixed(6)},`, g.name]), '#EXT-X-ENDLIST', ''].join('\n'));
  const W = 1080, H = 1920, len = x.e - x.s, start = x.s - own[0].t, out = join(tmp, 'part.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', ...clipPartArgs({ input: pl, start, len, W, H, fit: 'full', pos: x.pos ?? 0.5, keys: x.keys, zf: x.zf, py: x.py, sound: false, output: out })]);
  const z = Math.min(2, Math.max(1, x.zf ?? 1)), FW = 640, FH = 360, cw = Math.round(FW * (9 / 16) / (16 / 9) / z), ch = Math.round(FH / z);
  const gray = (args: string[], w: number, h: number) => execFileSync('ffmpeg', ['-loglevel', 'error', ...args, '-frames:v', '1', '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 24 });
  const kp = (t: number) => { const k = x.keys as { t: number; pos: number }[] | undefined; if (!k?.length) return x.pos ?? 0.5;
    if (t <= k[0].t) return k[0].pos; for (let i = 0; i < k.length - 1; i++) if (t < k[i + 1].t) { const u = (t - k[i].t) / Math.max(0.05, k[i + 1].t - k[i].t); return k[i].pos + (k[i + 1].pos - k[i].pos) * u * u * (3 - 2 * u); } return k[k.length - 1].pos; };
  // Même passage dans la version 720p (celle que l'éditeur affiche)
  const k7 = master.replace('master.m3u8', '720p/index.m3u8'), d7 = k7.replace(/[^/]+$/, ''), m7 = await text(k7), sg7 = segs(m7), own7 = sg7.filter((g) => g.t + g.dur > x.s - 1 && g.t < x.e + 1);
  const l7 = m7.split('\n'), h7 = l7.slice(0, l7.findIndex((l) => l.startsWith('#EXTINF'))).filter((l) => l && !l.startsWith('#EXT-X-MEDIA-SEQUENCE') && !l.startsWith('#EXT-X-ENDLIST'));
  mkdirSync(join(tmp, 'p7'), { recursive: true });
  for (const g of own7) await r2.download(d7 + g.name, join(tmp, 'p7', g.name));
  const pl7 = join(tmp, 'p7', 'clip.m3u8'), start7 = x.s - own7[0].t;
  fsx.writeFileSync(pl7, [...h7, ...own7.flatMap((g) => [`#EXTINF:${g.dur.toFixed(6)},`, g.name]), '#EXT-X-ENDLIST', ''].join('\n'));
  // Découpe : recherche rapide avant l'entrée (rendu actuel) vs lecture depuis le début du segment (exacte), image entière
  {
    const cut = (args: string[], o: string) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args, '-an', '-vf', 'setpts=PTS-STARTPTS,scale=320:180,fps=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', o]);
    const A = join(tmp, 'a.mp4'), B = join(tmp, 'b.mp4');
    cut(['-ss', start.toFixed(3), '-i', pl, '-t', len.toFixed(3)], A);
    cut(['-i', pl, '-ss', start.toFixed(3), '-t', len.toFixed(3)], B);
    const t0 = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-read_intervals', '%+#1', '-of', 'csv=p=0', join(tmp, own[0].name)]).toString());
    const C = join(tmp, 'c.mp4');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-copyts', '-i', pl, '-an', '-t', len.toFixed(3), '-vf', `trim=start=${(t0 + start).toFixed(3)}:duration=${len.toFixed(3)},setpts=PTS-STARTPTS,scale=320:180,fps=30`, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', C]);
    const fr = (f: string, tt: number) => execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', tt.toFixed(3), '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 22 });
    const diff = (a: Buffer, b: Buffer) => { let e = 0; for (let i = 0; i < a.length; i++) e += Math.abs(a[i] - b[i]); return e / a.length; };
    const out2: string[] = [];
    for (const tt of [0.5, 1.5, 2.5, 3.5]) {
      for (const [nm, F] of [['ancien', A], ['nouveau', C]] as const) {
        const a = fr(F, tt); let bd = 1e9, bt = 0;
        for (let d = -1.5; d <= 1.51; d += 1 / 30) { const v = tt + d; if (v < 0 || v > len - 0.05) continue; const e = diff(a, fr(B, v)); if (e < bd) { bd = e; bt = d; } }
        out2.push(`t=${tt} ${nm} ${bt >= 0 ? '+' : ''}${bt.toFixed(2)} s (diff ${bd.toFixed(1)})`);
      }
    }
    console.log(`   découpe #${n} : ${out2.join(' · ')}`);
  }
  const res: string[] = [];
  for (let t = 0.2; t < len; t += Math.max(0.5, len / 6)) {
    const full = gray(['-ss', (start + t).toFixed(3), '-i', pl], FW, FH), crop = gray(['-ss', t.toFixed(3), '-i', out], cw, ch);
    const y0 = Math.round((FH - ch) * (x.py ?? 0.5)); let best = 1e18, bx = 0;
    for (let px = 0; px <= FW - cw; px++) { let d = 0; for (let yy = 0; yy < ch; yy += 2) for (let xx = 0; xx < cw; xx += 2) d += Math.abs(full[(y0 + yy) * FW + px + xx] - crop[yy * cw + xx]); if (d < best) { best = d; bx = px; } }
    // Décalage du contenu : instant de l'image entière qui ressemble le plus à l'image du rendu, au même endroit
    // Instant de l'image source (1080p du rendu, 720p de l'éditeur) la plus proche de l'image du rendu, au même endroit
    const near = (list: string, st0: number) => { let bd = 1e18, dt = 0;
      for (let d = -2.5; d <= 2.51; d += 0.1) {
        const f2 = gray(['-ss', Math.max(0, st0 + t + d).toFixed(3), '-i', list], FW, FH); let e = 0;
        for (let yy = 0; yy < ch; yy += 2) for (let xx = 0; xx < cw; xx += 2) e += Math.abs(f2[(y0 + yy) * FW + bx + xx] - crop[yy * cw + xx]);
        if (e < bd) { bd = e; dt = d; }
      } return `${dt >= 0 ? '+' : ''}${dt.toFixed(1)}`; };
    res.push(`t=${t.toFixed(1)} prévu ${kp(t).toFixed(2)} mesuré ${(bx / (FW - cw)).toFixed(2)} image 1080p ${near(pl, start)} s, 720p ${near(pl7, start7)} s`);
  }
  console.log(`   cadre #${n} : ${res.join(' · ')}`);
  // Horodatage des images 1080p du passage : sauts (trou ou retour en arrière) et cadence
  for (const g of own) {
    const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time,pkt_dts_time', '-of', 'csv=p=0', join(tmp, g.name)], { maxBuffer: 1 << 26 }).toString().trim().split('\n').map((l) => parseFloat(l));
    const jumps = pts.slice(1).map((p, i) => p - pts[i]).map((d, i) => ({ d, i })).filter((x) => x.d > 0.1 || x.d <= 0);
    console.log(`   segment ${g.t.toFixed(2)} s (${g.dur.toFixed(2)} s) : ${pts.length} images, de ${(pts[0] - pts[0]).toFixed(2)} à ${(pts[pts.length - 1] - pts[0]).toFixed(2)} s, sauts ${jumps.length}${jumps.length ? ' : ' + jumps.slice(0, 6).map((x) => `${x.d.toFixed(2)} s à l'image ${x.i + 1}`).join(', ') : ''}`);
  }
  void cropPosExpr;
}
rmSync(tmp, { recursive: true, force: true });

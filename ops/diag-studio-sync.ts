// Diagnostic du cadrage des montages du Studio (diag-studio-sync.yml) : pour le dernier montage prêt, compare l'instant
// de chaque passage de match entre la vidéo vue dans l'éditeur (renditions plus légères) et celle du rendu (1080p).
// Dépôt public : le journal ne contient que des nombres (aucun identifiant, titre, nom ou fichier).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { admin, hasFirebase, R2 } from './lib/admin';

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
}
rmSync(tmp, { recursive: true, force: true });

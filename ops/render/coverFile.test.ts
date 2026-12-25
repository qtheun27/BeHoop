import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { coverFile, studioJoinArgs } from './studioCore';
import { ff } from './run';

const d = mkdtempSync(join(tmpdir(), 'cover-')); afterAll(() => rmSync(d, { recursive: true, force: true }));
/** Luminosité moyenne de chaque image */
const luma = (f: string) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'scale=1:1,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }); return [...b]; };
const times = (f: string, s: string) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', s, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', f]).toString().trim().split('\n').map(Number).sort((a, b) => a - b);
it('fichier à télécharger : première image = la miniature, tout le reste identique', async () => {
  // Deux secondes noires puis deux secondes claires, comme un texte qui n'est pas encore apparu
  const part = async (c: string, n: string) => { const p = join(d, n); await ff(['-y', '-f', 'lavfi', '-i', `color=${c}:s=216x384:r=30:d=2`, '-f', 'lavfi', '-i', 'sine=440:r=48000:d=2', '-pix_fmt', 'yuv420p', '-ac', '2', '-c:a', 'aac', '-shortest', p]); return p; };
  const v = join(d, 'v.mp4'), a = await part('black', 'a.mp4'), b = await part('white', 'b.mp4');
  await ff(studioJoinArgs({ parts: [{ path: a, duration: 2 }, { path: b, duration: 2 }], output: v, W: 216, H: 384 }).args);
  const ref = luma(v); expect(ref[0]).toBeLessThan(30);
  const o = join(d, 'o.mp4'); expect(await coverFile(v, 3, o)).toBe('copy');
  const got = luma(o); expect(got[0]).toBeGreaterThan(220); expect(got.slice(1)).toEqual(ref.slice(1));
  const t0 = times(v, 'v:0'), t1 = times(o, 'v:0'); expect(t1.length).toBe(t0.length); expect(Math.abs(t1[0] - t0[0])).toBeLessThan(0.002); t1.forEach((x, i) => expect(Math.abs(x - t1[0] - i / 30)).toBeLessThan(0.002)); expect(times(o, 'a:0')).toEqual(times(v, 'a:0'));
  // Vidéo faite avant (deuxième image dépendante) : réencodée, même résultat
  const old = join(d, 'old.mp4'); await ff(['-y', '-i', v, '-c:v', 'libx264', '-c:a', 'copy', old]);
  expect(await coverFile(old, 3, o)).toBe('full'); const g2 = luma(o); expect(g2[0]).toBeGreaterThan(220); expect(g2[1]).toBeLessThan(30); expect(g2.length).toBe(ref.length);
}, 60000);
it('sans aucun son : piste présente mais vide, bruitages et musique compris ; image identique', async () => {
  const p = join(d, 's.mp4'), m = join(d, 'm.wav'); await ff(['-y', '-f', 'lavfi', '-i', 'color=white:s=216x384:r=30:d=2', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=2', '-pix_fmt', 'yuv420p', '-ac', '2', '-c:a', 'aac', '-shortest', p]); await ff(['-y', '-f', 'lavfi', '-i', 'sine=880:r=48000:d=3', m]);
  const run = async (mute: boolean) => { const o = join(d, `mu${mute}.mp4`); await ff(studioJoinArgs({ parts: [{ path: p, duration: 2, sfx: m }, { path: p, duration: 2 }], output: o, W: 216, H: 384, music: { path: m, start: 0 }, matchSound: true, mute }).args);
    const a = execFileSync('ffmpeg', ['-v', 'error', '-i', o, '-f', 's16le', '-ac', '1', '-'], { maxBuffer: 1e8 }); let top = 0; for (let i = 0; i + 1 < a.length; i += 2) top = Math.max(top, Math.abs(a.readInt16LE(i))); return { top, n: a.length, luma: luma(o) }; };
  const on = await run(false), off = await run(true); expect(on.top).toBeGreaterThan(3000); expect(off.top).toBeLessThan(3); expect(off.n).toBe(on.n); expect(off.luma).toEqual(on.luma);
}, 60000);

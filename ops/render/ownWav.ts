// Musique sur mesure d'un montage → fichier WAV (assemblée par shared/ownMusic.ts, comme dans l'aperçu de l'appli)
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { trackAt } from '../../shared/musicFit';
import { mixOwn, ownStyle, type OwnPlan } from '../../shared/ownMusic';

const RATE = 48000, DIR = join(import.meta.dirname, '../../web/public/music');
export const ownBank = (file: string) => decode(join(DIR, `${file}.m4a`));
function decode(path: string): Float32Array[] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-'], { maxBuffer: 1 << 30 }), n = Math.floor(raw.length / 8), l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = raw.readFloatLE(i * 8); r[i] = raw.readFloatLE(i * 8 + 4); }
  return [l, r];
}
export const ownWav = (p: OwnPlan, path: string) => save(mixOwn(p, ownBank(ownStyle(p.id)!.file), RATE), path);
/** Morceau du catalogue dont l'intro est répétée → WAV de la durée du montage */
export const loopWav = (src: string, start: number, total: number, loop: [number, number], path: string) => save(trackAt(decode(src), RATE, start, total, loop), path);
function save([l, r]: Float32Array[], path: string): string {
  const n = l.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(l[i] * 32767), 44 + i * 4); b.writeInt16LE(Math.round(r[i] * 32767), 46 + i * 4); }
  writeFileSync(path, b); return path;
}

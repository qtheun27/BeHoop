// Mesure la lumière et le volume d'un passage (quelques images prises au fil de la vidéo) et en tire les réglages du rendu
// (shared/look.ts). Une mesure impossible ne bloque jamais le montage : la vidéo garde alors son image ou son son d'origine.
import { spawn } from 'node:child_process';
import { FFMPEG, inOpts } from './run';
import { TONEMAP } from '../../shared/ffmpeg';
import { gainFilter, lookFilter, lookStats, type Look } from '../../shared/look';

const W = 160, H = 90;
function exec(args: string[]): Promise<{ out: Buffer; err: string }> {
  return new Promise((ok, ko) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-nostats', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const o: Buffer[] = []; let err = '';
    p.stdout.on('data', (d) => o.push(d)); p.stderr.on('data', (d) => (err = (err + d).slice(-6000)));
    p.on('error', ko); p.on('close', (c) => (c === 0 ? ok({ out: Buffer.concat(o), err }) : ko(new Error(err.slice(-300)))));
  });
}
export interface LookSource { input: string; start: number; len: number; hdr?: boolean; sound?: boolean }
export async function measureLook(s: LookSource): Promise<Look> {
  const n = Math.min(8, Math.max(3, Math.round(s.len / 2)));
  const shot = (i: number) => exec(['-loglevel', 'error', '-ss', (s.start + (s.len * (i + 0.5)) / n).toFixed(2), ...inOpts(s.input), '-i', s.input, '-an', '-frames:v', '1',
    '-vf', `scale=${W}:${H}:flags=area,${s.hdr ? `${TONEMAP},` : ''}scale=out_range=tv,format=yuv444p`, '-f', 'rawvideo', '-']).then((r) => r.out).catch(() => Buffer.alloc(0));
  const image = (async () => {
    const all: Buffer[] = [];
    for (let i = 0; i < n; i += 4) all.push(...await Promise.all(Array.from({ length: Math.min(4, n - i) }, (_, k) => shot(i + k))));
    const st = lookStats(Buffer.concat(all.filter((b) => b.length === W * H * 3)), W, H);
    return st ? lookFilter(st) : undefined;
  })().catch(() => undefined);
  // Volume : tout le passage, ou huit extraits de 15 s d'une longue vidéo (pas besoin de la lire en entier)
  const loud = (start: number, len: number) => exec(['-loglevel', 'info', '-ss', start.toFixed(2), '-t', len.toFixed(2), ...inOpts(s.input), '-i', s.input, '-vn', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'])
    .then((r) => { const m = [...r.err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1); return m ? Number(m[1]) : NaN; }).catch(() => NaN);
  const audio = s.sound === false ? Promise.resolve(undefined) : (async () => {
    if (s.len <= 300) return gainFilter(await loud(s.start, s.len));
    const l: number[] = [];
    for (let i = 0; i < 8; i++) l.push(await loud(s.start + (s.len * (i + 0.5)) / 8 - 7.5, 15));
    const ok = l.filter((x) => x > -60);
    return ok.length ? gainFilter(10 * Math.log10(ok.reduce((t, x) => t + 10 ** (x / 10), 0) / ok.length)) : undefined;
  })().catch(() => undefined);
  const [vf, af] = await Promise.all([image, audio]);
  return { vf, af };
}

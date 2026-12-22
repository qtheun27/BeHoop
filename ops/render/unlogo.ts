// Logo BeHoop incrusté dans le coin des vidéos de match : retiré des passages repris dans un Moment ou un montage (sinon il
// apparaît coupé par le recadrage vertical), puis le logo est posé proprement sur la vidéo finale.
// Le dessin, la place et la transparence du logo sont connus image par image (bug.ts) : sous ses bords et son ombre l'image
// d'origine est recalculée (inverse de la superposition) ; seuls les traits opaques, fins, sont reconstruits d'après leurs voisins.
import { spawn } from 'node:child_process';
import { FFMPEG } from './run';
import { BUG_ANIM, BUG_PERIOD, BUG_W, BUG_H } from './bug';

/** Coin de l'image 1920×1080 couvert par le logo (même place que BUG_POS dans shared/ffmpeg.ts) */
export const LOGO_X = 1920 - BUG_W - 36, LOGO_Y = 20;
const W = BUG_W, H = BUG_H, CW = W / 2, CH = H / 2, YS = W * H, CS = CW * CH, FR = YS + 2 * CS;
const PERIOD = BUG_PERIOD * 30, ANIM = Math.round(BUG_ANIM * 30) + 1;
/** Au-delà de cette opacité, l'image d'origine est perdue : pixel reconstruit */
const HOLE = 0.45;

const read = (args: string[], onData: (b: Buffer) => void) => new Promise<void>((ok, ko) => {
  const p = spawn(FFMPEG, ['-v', 'error', '-nostdin', ...args]); let err = '';
  p.stdout.on('data', onData); p.stderr.on('data', (d) => { err = (err + d).slice(-800); });
  p.on('error', ko); p.on('close', (c) => (c ? ko(new Error(`logo : ffmpeg ${c} ${err}`)) : ok()));
});

/** Trous d'un plan : pour chaque pixel à reconstruire, ses voisins connus de part et d'autre dans 8 directions */
interface Plane { w: number; h: number; a: Float32Array; l: Uint8Array; soft: Int32Array; holes: Int32Array; near: Int32Array; dist: Float32Array }
const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]];
export function makePlane(w: number, h: number, a: Float32Array, l: Uint8Array): Plane {
  // Bord d'un pixel ajouté autour des traits (compression : le trait déborde un peu)
  const hole = new Uint8Array(w * h), soft: number[] = [], holes: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) m = Math.max(m, a[Y * w + X]); }
    const i = y * w + x; if (m > HOLE) { hole[i] = 1; holes.push(i); } else if (a[i] > 0.004) soft.push(i);
  }
  const near = new Int32Array(holes.length * 16).fill(-1), dist = new Float32Array(holes.length * 16);
  holes.forEach((i, n) => { const x = i % w, y = (i - x) / w;
    DIRS.forEach(([dx, dy], d) => [1, -1].forEach((s, k) => { const u = Math.hypot(dx, dy);
      for (let r = 1; r * u < 60; r++) { const X = x + s * dx * r, Y = y + s * dy * r; if (X < 0 || Y < 0 || X >= w || Y >= h) break;
        if (!hole[Y * w + X]) { near[n * 16 + d * 2 + k] = Y * w + X; dist[n * 16 + d * 2 + k] = r * u; break; } } })); });
  return { w, h, a, l, soft: Int32Array.from(soft), holes: Int32Array.from(holes), near, dist };
}
/** Retire le logo d'un plan, sur place */
export function cleanPlane(p: Plane, s: Uint8Array | Buffer) {
  for (const i of p.soft) { const a = p.a[i], v = (s[i] - a * p.l[i]) / (1 - a); s[i] = v < 0 ? 0 : v > 255 ? 255 : v + 0.5; }
  const out = new Uint8Array(p.holes.length);
  for (let n = 0; n < p.holes.length; n++) {
    // Directions courtes et dont les deux côtés se ressemblent : on prolonge les lignes du décor au lieu de les flouter
    let sum = 0, wt = 0;
    for (let d = 0; d < 8; d++) { const j = n * 16 + d * 2, A = p.near[j], B = p.near[j + 1], da = p.dist[j], db = p.dist[j + 1];
      if (A >= 0 && B >= 0) { const df = Math.abs(s[A] - s[B]), k = 1 / ((da + db) ** 2 * (1 + df * df / 30)); sum += k * (s[A] * db + s[B] * da) / (da + db); wt += k; }
      else if (A >= 0 || B >= 0) { const r = A >= 0 ? da : db, k = 0.02 / (4 * r * r); sum += k * s[A >= 0 ? A : B]; wt += k; } }
    out[n] = wt ? sum / wt + 0.5 : s[p.holes[n]];
  }
  p.holes.forEach((i, n) => { s[i] = out[n]; });
}

interface Tpl { planes: [Plane, Plane, Plane]; ref: Int32Array; y: Uint8Array }
export interface LogoTrack { at(k: number): Tpl }
/** Dessin du logo image par image, lu dans la piste incrustée (bug.mov) */
export async function logoTrack(bug: string): Promise<LogoTrack> {
  const FA = FR + YS, chunks: Buffer[] = [];
  await read(['-i', bug, '-frames:v', String(ANIM), '-pix_fmt', 'yuva420p', '-f', 'rawvideo', 'pipe:1'], (b) => chunks.push(b));
  const all = Buffer.concat(chunks), n = Math.floor(all.length / FA), memo = new Map<number, Tpl>();
  if (!n) throw new Error('logo : piste vide');
  return { at(k) {
    const i = Math.min(n - 1, k); let t = memo.get(i); if (t) return t;
    const f = all.subarray(i * FA, (i + 1) * FA), y = new Uint8Array(f.subarray(0, YS)), al = f.subarray(FR), a = new Float32Array(YS), ca = new Float32Array(CS), ref: number[] = [];
    for (let j = 0; j < YS; j++) { a[j] = al[j] / 255; if (al[j] > 245) ref.push(j); }
    for (let v = 0; v < CH; v++) for (let u = 0; u < CW; u++) { const j = v * 2 * W + u * 2; ca[v * CW + u] = (a[j] + a[j + 1] + a[j + W] + a[j + W + 1]) / 4; }
    t = { y, ref: Int32Array.from(ref), planes: [makePlane(W, H, a, y), makePlane(CW, CH, ca, new Uint8Array(f.subarray(YS, YS + CS))), makePlane(CW, CH, ca, new Uint8Array(f.subarray(YS + CS, FR)))] };
    memo.set(i, t); return t;
  } };
}
/** Écart moyen entre l'image et le logo, sur ses pixels opaques (faible : le logo est bien là) */
const gap = (f: Uint8Array | Buffer, t: Tpl) => { let s = 0, n = 0; for (let j = 0; j < t.ref.length; j += 7) { s += Math.abs(f[t.ref[j]] - t.y[t.ref[j]]); n++; } return n ? s / n : 255; };
const SAME = 22;
/** Où en est l'animation du logo à la première image (0 → PERIOD - 1), retrouvé en comparant l'image à chaque instant possible */
export function findPhase(frames: (Uint8Array | Buffer)[], tk: LogoTrack): number {
  const n = frames.length; let best = ANIM, bg = SAME;
  // L'animation passe à l'écran si elle commence entre « déjà presque finie » et la dernière image
  for (let s = -ANIM + 6; s < n - 6; s++) {
    let g = 0, c = 0; const a = Math.max(0, s + 12), z = Math.min(n - 1, s + ANIM - 14), st = Math.max(4, Math.floor((z - a) / 7));
    for (let i = a; i <= z; i += st) { g += gap(frames[i], tk.at(i - s)); c++; if (c > 2 && g / c > 60) break; }
    if (c && g / c < bg) { bg = g / c; best = -s; }
  }
  // Pas d'animation dans le passage : n'importe quel instant du logo fixe qui y reste jusqu'au bout
  return bg < SAME ? ((best % PERIOD) + PERIOD) % PERIOD : -1;
}

/**
 * Coin de l'image sans le logo, pour un passage (mêmes images que clipPartArgs / momentClipArgs en découpe exacte), à reposer
 * en (LOGO_X, LOGO_Y). null si aucun logo n'est reconnu : le passage est alors gardé tel quel.
 */
export async function cleanCorner(o: { input: string; from: number; len: number; output: string }, tk: LogoTrack): Promise<string | null> {
  const frames: Buffer[] = []; let rest: Buffer = Buffer.alloc(0);
  await read(['-copyts', '-i', o.input, '-filter_complex', `[0:v]trim=start=${o.from.toFixed(3)}:duration=${o.len.toFixed(3)},setpts=PTS-STARTPTS,crop=${W}:${H}:${LOGO_X}:${LOGO_Y},format=yuv420p[v]`,
    '-map', '[v]', '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'], (b) => {
    rest = rest.length ? Buffer.concat([rest, b]) : b;
    while (rest.length >= FR) { frames.push(Buffer.from(rest.subarray(0, FR))); rest = rest.subarray(FR); }
  });
  if (!frames.length) return null;
  const ph = findPhase(frames, tk); let seen = 0;
  frames.forEach((f, i) => {
    const t = tk.at(ph < 0 ? ANIM : Math.min(ANIM, (ph + i) % PERIOD));
    if (gap(f, t) > 45) return; // planche, début d'un quart : pas de logo sur cette image
    seen++; cleanPlane(t.planes[0], f.subarray(0, YS)); cleanPlane(t.planes[1], f.subarray(YS, YS + CS)); cleanPlane(t.planes[2], f.subarray(YS + CS, FR));
  });
  if (!seen) return null;
  await new Promise<void>((ok, ko) => {
    const p = spawn(FFMPEG, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', '30', '-i', 'pipe:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', '-pix_fmt', 'yuv420p', o.output]);
    let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-800); }); p.stdin.on('error', () => {});
    p.on('error', ko); p.on('close', (c) => (c ? ko(new Error(`logo : ffmpeg ${c} ${err}`)) : ok()));
    (async () => { for (const f of frames) if (!p.stdin.write(f)) await new Promise((r) => p.stdin.once('drain', r)); p.stdin.end(); })().catch(ko);
  });
  return o.output;
}

// Bruitages du Studio (montage) : générés par synthèse, sans enregistrement extérieur → créés pour BeHoop, libres de droits.
// npx tsx ops/sfx.ts  → web/public/sfx/{id}.m4a (écoute dans l'appli + rendu des montages). Résultat identique à chaque lancement.
import { mkdirSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { SFX } from '../shared/studio';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'web/public/sfx');
const SR = 48000;

// Bruit pseudo-aléatoire reproductible
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const noise = () => rnd() * 2 - 1;
const buf = (sec: number) => new Float32Array(Math.round(sec * SR));
const at = (t: number) => Math.round(t * SR);
/** Filtre passe-bande (biquad RBJ) appliqué en place */
function bandpass(x: Float32Array, f: number | ((i: number) => number), q = 1) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const fr = typeof f === 'number' ? f : f(i);
    const w = (2 * Math.PI * fr) / SR, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
    const b0 = al / a0, b2 = -al / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
    const y = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}
function lowpass(x: Float32Array, f: number) { const a = Math.exp((-2 * Math.PI * f) / SR); let y = 0; for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i] + a * y; x[i] = y; } return x; }
/** Ajoute src dans dst à partir de t secondes */
function mix(dst: Float32Array, src: Float32Array, t = 0, g = 1) { const o = at(t); for (let i = 0; i < src.length && o + i < dst.length; i++) dst[o + i] += src[i] * g; return dst; }
/** Petite réverbération (salle de sport) : quelques échos amortis */
function room(x: Float32Array, wet = 0.25, size = 1) {
  const taps = [0.023, 0.041, 0.067, 0.089, 0.113, 0.149].map((d) => at(d * size));
  const y = Float32Array.from(x);
  for (let i = 0; i < x.length; i++) for (const [k, d] of taps.entries()) if (i - d >= 0) y[i] += y[i - d] * wet * (0.8 - k * 0.1) * 0.5;
  return y;
}
function normalize(x: Float32Array, peak = 0.89) { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m; return x; }
function fade(x: Float32Array, inS = 0.003, outS = 0.03) { const a = at(inS), b = at(outS); for (let i = 0; i < a; i++) x[i] *= i / a; for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b; return x; }

/** Un rebond de ballon sur le parquet : choc grave qui descend + claquement */
function bounce(amp: number) {
  const x = buf(0.35); let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (2 * Math.PI * (75 + 110 * Math.exp(-t * 40))) / SR; x[i] = Math.sin(ph) * Math.exp(-t * 26) * amp; }
  const n = buf(0.05); for (let i = 0; i < n.length; i++) n[i] = noise() * Math.exp(-(i / SR) * 160);
  return mix(x, bandpass(n, 1400, 0.8), 0, 0.9 * amp);
}
/** Un claquement de mains (applaudissements) */
function clap() { const n = buf(0.06); for (let i = 0; i < n.length; i++) n[i] = noise() * Math.exp(-(i / SR) * (90 + rnd() * 60)); return bandpass(n, 1100 + rnd() * 1400, 1.2); }
/** Coup de caisse claire */
function snare(amp: number) {
  const x = buf(0.2); let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (2 * Math.PI * 190) / SR; x[i] = (Math.sin(ph) * Math.exp(-t * 40) * 0.6 + noise() * Math.exp(-t * 22) * 0.7) * amp; }
  return x;
}

const gen: Record<string, () => Float32Array> = {
  ballon: () => room(mix(mix(mix(buf(1.3), bounce(1), 0), bounce(0.72), 0.42), bounce(0.5), 0.76), 0.3),
  sifflet: () => {
    const x = buf(0.75); let ph = 0;
    for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (2 * Math.PI * (2750 + 90 * Math.sin(2 * Math.PI * 38 * t))) / SR; x[i] = Math.sin(ph) * (0.8 + 0.2 * Math.sin(2 * Math.PI * 38 * t)); }
    const br = buf(0.75); for (let i = 0; i < br.length; i++) br[i] = noise();
    mix(x, bandpass(br, 2900, 3), 0, 0.35);
    return room(fade(x, 0.02, 0.08), 0.2);
  },
  buzzer: () => {
    const x = buf(1.2); let p1 = 0, p2 = 0;
    for (let i = 0; i < x.length; i++) { p1 += 220 / SR; p2 += 331 / SR; x[i] = ((p1 % 1) < 0.5 ? 1 : -1) * 0.5 + ((p2 % 1) < 0.5 ? 1 : -1) * 0.3; }
    return room(fade(lowpass(x, 3500), 0.01, 0.06), 0.25, 1.6);
  },
  filet: () => {
    const x = buf(0.45); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = noise() * Math.min(1, t / 0.04) * Math.exp(-t * 9); }
    return fade(bandpass(x, (i) => 2000 + 5000 * (i / x.length), 1.4), 0.005, 0.05);
  },
  impact: () => {
    const x = buf(1.6); let ph = 0;
    for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (2 * Math.PI * (34 + 50 * Math.exp(-t * 9))) / SR; x[i] = Math.tanh(2.2 * Math.sin(ph) * Math.exp(-t * 3.2)); }
    const n = buf(0.4); for (let i = 0; i < n.length; i++) n[i] = noise() * Math.exp(-(i / SR) * 18);
    return room(mix(x, lowpass(n, 900), 0, 0.8), 0.3, 2);
  },
  montee: () => {
    const L = 2.2, x = buf(L); for (let i = 0; i < x.length; i++) x[i] = noise() * Math.pow(i / x.length, 2.2);
    bandpass(x, (i) => 300 * Math.pow(5500 / 300, i / x.length), 2.5);
    let ph = 0; const s = buf(L); for (let i = 0; i < s.length; i++) { const r = i / s.length; ph += (2 * Math.PI * (180 * Math.pow(7, r))) / SR; s[i] = Math.sin(ph) * r * r; }
    return fade(mix(x, s, 0, 0.25), 0.05, 0.015);
  },
  applaudissements: () => {
    const L = 2.8, x = buf(L);
    for (let t = 0; t < L - 0.07; t += 1 / (55 + rnd() * 40)) mix(x, clap(), t, 0.35 + rnd() * 0.65);
    for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / 0.25) * Math.min(1, (L - t) / 0.9); }
    return room(x, 0.35, 1.8);
  },
  crissement: () => {
    const sq = (len: number, f0: number, f1: number) => { const x = buf(len); let ph = 0;
      for (let i = 0; i < x.length; i++) { const r = i / x.length; ph += (2 * Math.PI * (f0 + (f1 - f0) * r)) / SR; x[i] = (Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph)) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 95 * i / SR)) * Math.sin(Math.PI * r); }
      return x; };
    return room(mix(mix(buf(0.7), sq(0.16, 2100, 2700), 0), sq(0.12, 2500, 2200), 0.3, 0.8), 0.2);
  },
  coeur: () => {
    const beat = (amp: number) => { const x = buf(0.25); let ph = 0; for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (2 * Math.PI * (48 + 30 * Math.exp(-t * 30))) / SR; x[i] = Math.sin(ph) * Math.exp(-t * 16) * amp; } return x; };
    const x = buf(1.7); for (const s of [0, 0.85]) { mix(x, beat(1), s); mix(x, beat(0.7), s + 0.22); }
    return x;
  },
  chrono: () => {
    const tick = (f: number) => { const x = buf(0.03); for (let i = 0; i < x.length; i++) x[i] = noise() * Math.exp(-(i / SR) * 400); return bandpass(x, f, 4); };
    const x = buf(2.1); for (let k = 0; k < 4; k++) mix(x, tick(k % 2 ? 2300 : 3300), k * 0.5);
    return room(x, 0.15);
  },
  declic: () => {
    const c = (len: number, d: number) => { const x = buf(len); for (let i = 0; i < x.length; i++) x[i] = noise() * Math.exp(-(i / SR) * d); return x; };
    return mix(mix(buf(0.3), bandpass(c(0.03, 250), 3200, 1), 0), bandpass(c(0.05, 120), 1600, 1), 0.07, 0.8);
  },
  tambour: () => {
    const L = 1.6, x = buf(L);
    for (let t = 0, k = 0; t < 1.15; t += 1 / 22, k++) mix(x, snare(0.25 + 0.6 * (t / 1.15)), t);
    mix(x, snare(1.3), 1.2);
    return room(x, 0.3, 1.4);
  },
  glitch: () => {
    const x = buf(0.5); let v = 0;
    for (let i = 0; i < x.length; i++) { if (i % 900 === 0) v = rnd() < 0.3 ? 0 : (rnd() * 2 - 1); const f = 200 + 1800 * Math.abs(v); x[i] = v * ((Math.floor((i * f) / SR) % 2) ? 1 : -1) * 0.7; }
    return fade(lowpass(x, 6000), 0.002, 0.02);
  },
  cloche: () => {
    const x = buf(1.8), parts: [number, number, number][] = [[1, 1, 2.2], [2.76, 0.5, 3.5], [5.4, 0.25, 5], [8.93, 0.12, 7]];
    for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = parts.reduce((s, [r, a, d]) => s + Math.sin(2 * Math.PI * 1046 * r * t) * a * Math.exp(-t * d), 0) * Math.min(1, t / 0.002); }
    return x;
  },
};

mkdirSync(OUT, { recursive: true });
const tmp = join(tmpdir(), 'behoop-sfx'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
for (const s of SFX) {
  if (!gen[s.id] && s.id !== 'whoosh') continue; // ops/music/fx.py
  if (s.id === 'whoosh') { copyFileSync(join(ROOT, 'render/assets/whoosh.m4a'), join(OUT, 'whoosh.m4a')); continue; }
  seed = 12345 + s.id.length * 977;
  const x = normalize(gen[s.id]());
  // WAV 16 bits mono
  const pcm = Buffer.alloc(44 + x.length * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + x.length * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  const wav = join(tmp, `${s.id}.wav`); writeFileSync(wav, pcm);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-ac', '2', '-ar', '48000', '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', '-fflags', '+bitexact', join(OUT, `${s.id}.m4a`)]);
  console.log(s.id, (x.length / SR).toFixed(2), 's');
}
writeFileSync(join(OUT, 'LICENCE.txt'), 'Bruitages générés par synthèse (ops/sfx.ts) — créés pour BeHoop, libres de droits.\nDunk, trois points, contre, buzzer beater, tribune, foule, montée et impact, et musiques de ../music (ops/music) : créés pour BeHoop, avec des échantillons de batterie du domaine public (CC0, collection Sonic Pi).\n');

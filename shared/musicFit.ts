// Caler une musique sur un montage : meilleur moment du morceau, rythme, équilibre avec le son des vidéos.
import { blockLen, overlaps, SLOW_SRC, TR_LEN, type Block } from './studio';

/** Équilibre musique / vidéos (0 → 1). 0,64 par défaut : musique à 0,8, son des vidéos à 0,45 */
export const MIX_DEF = 0.64;
export const mixGains = (mix?: number) => { const m = Math.min(1, Math.max(0, mix ?? MIX_DEF)), r = (x: number) => Math.round(Math.min(1, x * 1.25) * 100) / 100; return { music: r(m), video: r(1 - m) }; };

/** Meilleur départ dans le morceau pour une vidéo de total s : passage fort, qui démarre sur une montée (refrain, reprise) */
export function fitStart(peaks: number[], duration: number, total: number): number {
  const n = peaks.length, room = duration - total; if (n < 8 || !(room > 0.5)) return 0;
  const dt = duration / n, sum = [0]; for (const p of peaks) sum.push(sum[sum.length - 1] + p);
  const mean = (a: number, b: number) => { const i = Math.max(0, Math.min(n, Math.round(a / dt))), j = Math.max(0, Math.min(n, Math.round(b / dt))); return j > i ? (sum[j] - sum[i]) / (j - i) : 0; };
  const all = sum[n] / n || 1; let best = 0, bs = -Infinity;
  for (let i = 0; i * dt <= room; i++) { const t = i * dt;
    // Force du passage, montée à l'entrée (comparée aux 4 s d'avant), fin qui ne tombe pas dans un silence
    const s = mean(t, t + total) / all + 0.45 * Math.max(-0.5, Math.min(1, (mean(t, t + 3) - mean(t - 4, t)) / all)) + 0.15 * Math.min(1, mean(t + total - 2, t + total) / all);
    if (s > bs + 1e-6) { bs = s; best = t; } }
  return Math.round(best * 10) / 10;
}

/** Seconde où un morceau explose : passage calme, puis fort et qui tient. null : pas de montée nette */
export function findDrop(peaks: number[], duration: number): number | null {
  const n = peaks.length, dt = duration / n; if (n < 60 || duration < 30) return null;
  const mean = (a: number, b: number) => { const l = peaks.slice(Math.max(0, Math.round(a / dt)), Math.max(1, Math.round(b / dt))); return l.length ? l.reduce((x, y) => x + y, 0) / l.length : 0; };
  const top = [...peaks].sort((a, b) => b - a)[Math.floor(n * 0.1)] || 1; let best = 0, br = 1.6;
  for (let t = 8; t < duration - 14; t += dt) { const after = Math.min(mean(t, t + 6), mean(t + 5, t + 14)); if (after < top * 0.75) continue;
    const r = after / Math.max(8, mean(t - 12, t)); if (r > br * 1.02) { br = r; best = t; } }
  return best ? Math.round(best * 10) / 10 : null;
}
/** Toutes les explosions d'un morceau (s), dans l'ordre : la principale et les reprises après une accalmie */
export function findDrops(peaks: number[], duration: number): number[] {
  const main = findDrop(peaks, duration); if (main == null) return [];
  const n = peaks.length, dt = duration / n, mean = (a: number, b: number) => { const l = peaks.slice(Math.max(0, Math.round(a / dt)), Math.max(1, Math.round(b / dt))); return l.length ? l.reduce((x, y) => x + y, 0) / l.length : 0; };
  const top = [...peaks].sort((a, b) => b - a)[Math.floor(n * 0.1)] || 1, c: { t: number; r: number }[] = [];
  for (let t = 8; t < duration - 10; t += dt) { const after = mean(t, t + 6), r = after / Math.max(8, mean(t - 5, t)); if (after >= top * 0.75 && r >= 1.5) c.push({ t, r }); }
  const out = [main]; for (const x of c.sort((a, b) => b.r - a.r)) if (out.every((o) => Math.abs(o - x.t) > 12)) out.push(Math.round(x.t * 10) / 10);
  return out.sort((a, b) => a - b);
}
/** Départ du morceau pour que l'explosion tombe à l'instant at du montage. Négatif : le morceau explose trop tôt, son intro doit être
 *  répétée (trackAt). null : il finirait avant la vidéo */
export function startFor(drops: number[], at: number, duration: number, total: number, /** calme jusqu'à l'explosion : la première du morceau, intro répétée s'il le faut ; sinon le morceau tel quel */ calm = true): { drop: number; start: number } | null {
  const l = drops.map((drop) => ({ drop, start: Math.round((drop - at) * 100) / 100 })).filter((x) => x.start + total <= duration + 0.05); if (!l.length) return null;
  if (calm) return l.find((x) => x.drop === Math.min(...drops)) ?? l[0];
  // Celle choisie doit être la première entendue ; sinon l'intro est répétée avant la première explosion du morceau
  return l.find((x) => x.start >= 0 && !drops.some((d) => d < x.drop && d > x.start)) ?? l[0];
}
/** Partie de l'intro à répéter [début, longueur] : sans le silence du départ, nombre entier de mesures quand le rythme est net */
export function introLoop(peaks: number[], duration: number, drop: number, beat: Beat | null): [number, number] {
  const dt = duration / peaks.length, l = peaks.slice(0, Math.max(1, Math.floor(drop / dt))), avg = l.reduce((a, b) => a + b, 0) / l.length, r = (x: number) => Math.round(x * 1000) / 1000;
  const a = Math.min(drop / 2, Math.max(0, l.findIndex((x) => x >= avg * 0.6)) * dt), room = Math.max(1, drop - 0.3 - a), m = beat && beat.conf >= BEAT_OK ? beat.period * 4 : 0;
  return [r(a), r(m && m <= room ? Math.floor(room / m) * m : room)];
}
/** Musique du montage tirée du morceau décodé (canaux) : len secondes à partir de start ; tout ce qui précède le début de la boucle
 *  est rempli en la répétant. Même code pour l'aperçu et la vidéo finale */
export function trackAt(ch: Float32Array[], rate: number, start: number, len: number, loop: [number, number]): Float32Array[] {
  const n = Math.round(len * rate), s0 = Math.round(start * rate), A = Math.round(loop[0] * rate), L = Math.max(1, Math.round(loop[1] * rate)), F = Math.min(L, Math.round(0.08 * rate));
  return ch.map((x) => { const y = new Float32Array(n), at = (i: number) => x[i] ?? 0;
    for (let i = 0; i < n; i++) { const p = s0 + i, k = p - A;
      if (k >= F) { y[i] = at(p); continue; }
      // Raccord : la suite naturelle du tour précédent s'efface pendant que le suivant commence
      const q = ((k % L) + L) % L; y[i] = q < F ? at(A + q) * (q / F) + at(A + L + q) * (1 - q / F) : at(A + q); }
    return y; });
}
/** Forme du son de ce que le montage joue (n niveaux) */
export const peaksAt = (peaks: number[], duration: number, start: number, total: number, loop?: [number, number], n = 160) => Array.from({ length: n }, (_, i) => { let p = start + (i / n) * total; if (loop && p < loop[0]) p = loop[0] + ((((p - loop[0]) % loop[1]) + loop[1]) % loop[1]); return peaks[Math.floor((p / duration) * peaks.length)] ?? 0; });
/** Moment du montage où l'explosion tombe d'office : l'enchaînement le plus proche du milieu (un peu avant) que le morceau permet.
 *  cuts : débuts des éléments (s). null : le morceau explose trop tôt ou trop tard pour ce montage */
export function hitAt(drop: number, duration: number, total: number, cuts: number[]): number | null {
  const ok = (c: number) => drop - c >= 0 && drop - c <= duration - total, l = cuts.filter((c) => c >= Math.min(3, total * 0.2) && c <= total * 0.8 && ok(c));
  if (l.length) return l.reduce((a, b) => (Math.abs(b - total * 0.45) < Math.abs(a - total * 0.45) ? b : a));
  return ok(total * 0.45) ? total * 0.45 : null;
}

export interface Beat { /** s entre deux temps */ period: number; /** premier temps (s depuis le début de l'extrait) */ offset: number; /** netteté du rythme (≥ BEAT_OK : fiable) */ conf: number }
export const BEAT_OK = 2.2;
/** Rythme d'un extrait (mono) : attaques du son, puis battement régulier qui tombe le mieux dessus */
export function findBeat(x: Float32Array, rate: number): Beat | null {
  const hop = Math.round(rate / 100), n = Math.floor(x.length / hop); if (n < 400) return null;
  const on = new Float32Array(n); let lp = 0, pf = 0, pl = 0; const k = 1 - Math.exp(-2 * Math.PI * 150 / rate);
  for (let i = 0; i < n; i++) { let f = 0, l = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) { lp += k * (x[j] - lp); f += x[j] * x[j]; l += lp * lp; }
    const F = Math.log(1e-5 + f / hop), L = Math.log(1e-5 + l / hop); if (i) on[i] = Math.max(0, F - pf) + Math.max(0, L - pl); pf = F; pl = L; }
  const avg = on.reduce((a, b) => a + b, 0) / n; if (!(avg > 0)) return null;
  let best: Beat | null = null, bs = 0;
  for (let bpm = 70; bpm <= 160; bpm += 0.1) {
    const p = (60 * rate) / hop / bpm, m = Math.round(p), bin = new Float32Array(m), cnt = new Float32Array(m);
    for (let i = 0; i < n; i++) { const q = Math.min(m - 1, Math.floor(((i % p) / p) * m)); bin[q] += on[i]; cnt[q]++; }
    for (let q = 0; q < m; q++) { const a = (q + m - 1) % m, b = (q + 1) % m, v = (bin[q] + bin[a] * 0.5 + bin[b] * 0.5) / (cnt[q] + cnt[a] * 0.5 + cnt[b] * 0.5) / avg;
      if (v > bs) { bs = v; best = { period: 60 / bpm, offset: ((q + 0.5) / m) * (60 / bpm), conf: v }; } }
  }
  return best;
}

/** Cale chaque enchaînement sur le temps le plus proche en allongeant ou raccourcissant l'élément d'avant (au plus un demi-temps).
 *  Un Moment garde sa durée ; max : durée de la vidéo source d'un passage. n : nombre d'enchaînements calés */
export function snapCuts(items: Block[], beat: Beat, momentLen: (id: string) => number, max: (b: Block) => number, /** décalage voulu après l'élément i : l'action qui suit tombe sur le temps, pas la coupe */ aim: (i: number) => number = () => 0): { items: Block[]; n: number } {
  const r2 = (x: number) => Math.round(x * 100) / 100, P = beat.period; let t = 0, n = 0;
  const out = items.map((b, i) => {
    const ov = overlaps(b.tr) ? TR_LEN : 0, len = blockLen(b, momentLen); let x = b;
    if (b.k !== 'moment' && b.k !== 'note') {
      const cut = t + len - ov / 2 + aim(i), d = Math.round((cut - beat.offset) / P) * P + beat.offset - cut;
      for (const e of Math.abs(d) < 0.005 ? [] : [d, d > 0 ? d - P : d + P]) {
        if (b.k === 'clip' || b.k === 'vid') { const z = r2(b.e + e), l = z - b.s; if (l < Math.max(1, b.replay ?? 0, b.slow != null ? SLOW_SRC : 0, b.freeze ? b.freeze.t + 0.2 : 0) || l > 60 || z > max(b)) continue; x = { ...b, e: z }; }
        else { const l = r2(b.d + e); if (l < 1 || l > 10) continue; x = { ...b, d: l }; }
        break;
      }
      n++;
    }
    t += blockLen(x, momentLen) - ov; return x;
  });
  return { items: out, n };
}

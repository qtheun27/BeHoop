// Musique sur mesure : une « banque » par style (web/public/music/{style}.m4a, faite par ops/music/styles.py) contient intro, montée,
// explosion et coup final. Elle est assemblée ici à la durée du montage, l'explosion pile sur l'action choisie, le final sur la carte de fin.
// Même code pour l'aperçu (appli) et la vidéo finale (ops/render/studio.ts) : on entend exactement le résultat.
import { blockLen, overlaps, STUDIO_END, timeline, toOut, TR_LEN, type Block } from './studio';
import { snapCuts } from './musicFit';
import type { Highlight } from './highlights';

/** intro, drop (mesures) et bpm : les mêmes que dans ops/music/styles.py */
export const OWN = [
  { id: 'bh-trap', file: 'trap', label: 'Trap', sub: 'Cloches sombres, grosses basses', bpm: 144, intro: 8, drop: 16 },
  { id: 'bh-drill', file: 'drill', label: 'Drill', sub: 'Sombre, basses qui glissent', bpm: 142, intro: 8, drop: 16 },
  { id: 'bh-jersey', file: 'jersey', label: 'Jersey club', sub: 'Rebonds, baskets, ça danse', bpm: 140, intro: 8, drop: 16 },
  { id: 'bh-playground', file: 'playground', label: 'Playground', sub: 'Rap à l’ancienne et scratch', bpm: 92, intro: 4, drop: 12 },
  { id: 'bh-electro', file: 'electro', label: 'Électro de salle', sub: 'Gros accords, basse qui gronde', bpm: 150, intro: 8, drop: 16 },
] as const;
export type OwnId = (typeof OWN)[number]['id'];
export const ownStyle = (id: unknown) => OWN.find((o) => o.id === id);
const MARK = 0.1, HEAD = 0.5, BUILD = 4, LOOP = 8, GAP = 0.25, TAIL = 2.6;

export interface OwnPlan { id: OwnId; total: number; /** explosions (s), dans l'ordre ; main : celle choisie */ hits: number[]; main: number; /** coup final (s) ; null : fondu */ end: number | null }
const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** Instant visible du début de chaque élément : milieu de la transition qui l'amène */
export const visible = (items: Block[], starts: number[]) => starts.map((s, i) => r3(s + (i > 0 && overlaps(items[i - 1].tr) ? TR_LEN / 2 : 0)));

/** Musique d'un montage : où tombent les explosions et la fin */
export function ownPlan(id: OwnId, items: Block[], momentLen: (id: string) => number, endCard: boolean): OwnPlan {
  const { starts, total } = timeline(items, momentLen, endCard), cuts = visible(items, starts), bar = 240 / ownStyle(id)!.bpm, i = items.findIndex((b) => b.hit != null);
  let main: number;
  if (i >= 0) { const h = Math.min(items[i].hit!, Math.max(0, blockLen(items[i], momentLen) - 0.2)); main = h > 0 ? starts[i] + h : cuts[i]; }
  else { const goal = Math.min(total * 0.4, 16), l = cuts.filter((c) => c >= Math.min(3, total * 0.2) && c <= total * 0.7); main = l.length ? l.reduce((a, b) => (Math.abs(b - goal) < Math.abs(a - goal) ? b : a)) : goal; }
  main = r3(main);
  // Fin : le demi-temps fort le plus proche de la carte de fin, avec la place de laisser résonner
  const last = total - 0.8, goal = endCard ? total - STUDIO_END + 0.2 : total - 1.4, endOf = (d: number) => { const h = bar / 2, k = Math.min(Math.round((goal - d) / h), Math.floor((last - d) / h)); return k >= 2 ? r3(d + k * h) : null; };
  const end = endOf(main), stop = end ?? total, hits = [main];
  // Long montage : la musique redescend puis explose à nouveau, sur l'enchaînement le plus proche d'une mesure
  const pick = (from: number, dir: 1 | -1, max: number) => { let best = 12, bs = Infinity; for (let n = 12; n <= max; n++) { const t = from + dir * n * bar, s = Math.min(1, ...cuts.map((c) => Math.abs(c - t))) + Math.abs(n - 16) * 0.03; if (s < bs) { bs = s; best = n; } } return r3(from + dir * best * bar); };
  for (let d = main; stop - d >= 20 * bar;) { d = pick(d, 1, Math.min(24, Math.floor((stop - d) / bar) - 6)); hits.push(d); }
  for (let d = main; d >= 20 * bar;) { d = pick(d, -1, Math.min(24, Math.floor(d / bar) - 4)); hits.unshift(d); }
  return { id, total, hits, main, end };
}
/** Battement de la musique, pour caler les coupes */
export const ownBeat = (p: OwnPlan) => { const period = 60 / ownStyle(p.id)!.bpm; return { period, offset: p.main % period, conf: 9 }; };

/** Morceaux de banque à poser : à l'instant t, len secondes prises à partir de src */
export function ownParts(p: OwnPlan): { t: number; src: number; len: number }[] {
  const o = ownStyle(p.id)!, bar = 240 / o.bpm, at = (r: number) => HEAD + r * bar, dr = o.intro + BUILD, out: { t: number; src: number; len: number }[] = [];
  const put = (t: number, src: number, len: number) => { const cut = Math.max(0, -t), l = Math.min(len - cut, p.total - t - cut); if (l > 0.001) out.push({ t: t + cut, src: src + cut, len: l }); };
  // Avant la première explosion : montée, puis l'intro répétée à rebours jusqu'au début
  for (let t = p.hits[0] - BUILD * bar; t > 0; t -= o.intro * bar) put(t - o.intro * bar, HEAD, o.intro * bar);
  p.hits.forEach((d, i) => {
    put(d - BUILD * bar, at(o.intro), BUILD * bar);
    const stop = i + 1 < p.hits.length ? p.hits[i + 1] - BUILD * bar : p.end ?? p.total; let t = d;
    for (let first = true; t < stop - 0.001; first = false) { const n = Math.min(stop - t, (first ? o.drop : LOOP) * bar); put(t, at(first ? dr : dr + o.drop - LOOP), n); t += n; }
  });
  if (p.end != null) put(p.end, at(dr + o.drop) + GAP, TAIL);
  return out.sort((a, b) => a.t - b.t);
}

/** Assemble la musique ; bank : fichier du style décodé (canaux), rate : sa fréquence */
export function mixOwn(p: OwnPlan, bank: Float32Array[], rate: number): Float32Array[] {
  const n = Math.max(1, Math.round(p.total * rate)), F = Math.round(0.004 * rate), a = bank[0];
  // Clic repère : chaque décodeur ajoute son propre petit décalage au début
  let m = 0; for (let i = 0; i < Math.min(a.length, 0.35 * rate); i++) if (Math.abs(a[i]) > Math.abs(a[m])) m = i;
  const shift = m - MARK * rate, IN = 0.12 * rate, OUT = 0.45 * rate, parts = ownParts(p);
  return bank.map((b) => {
    const y = new Float32Array(n);
    for (const x of parts) { const t = Math.round(x.t * rate), s = Math.round(x.src * rate + shift), l = Math.round((x.t + x.len) * rate) - t;
      // Raccord : fondu de 4 ms juste avant chaque coupe, l'attaque du son reste entière
      for (let i = t > 0 ? -F : 0; i < l; i++) { const j = t + i, v = b[s + i]; if (j < 0 || j >= n || v === undefined) continue; y[j] += v * (i < 0 ? 1 + i / F : 1) * (i > l - F ? (l - i) / F : 1); } }
    for (let i = 0; i < Math.min(IN, n); i++) y[i] *= i / IN;
    for (let i = 0; i < Math.min(OUT, n); i++) y[n - 1 - i] *= i / OUT;
    for (let i = 0; i < n; i++) if (y[i] > 1) y[i] = 1; else if (y[i] < -1) y[i] = -1;
    return y;
  });
}
/** Forme du son pour la frise : n niveaux de 0 à 100 */
export function peaksOf(ch: Float32Array, n = 240): number[] {
  const h = ch.length / n, out: number[] = []; for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.floor(i * h); j < (i + 1) * h; j += 16) { s += ch[j] * ch[j]; c++; } out.push(Math.round(Math.sqrt(s / Math.max(1, c)) * 200)); } return out;
}
/** Coupes calées sur le battement : l'action choisie (au milieu d'un passage) tombe elle aussi sur un temps fort */
export function snapOwn<T extends Block>(id: OwnId, items: T[], momentLen: (id: string) => number, endCard: boolean, max: (b: Block) => number): { items: T[]; n: number } {
  const h = items.findIndex((b) => b.hit != null), hit = h > 0 ? items[h].hit! : 0, aim = (i: number) => (i === h - 1 && hit > 0 ? hit - (overlaps(items[i].tr) ? TR_LEN / 2 : 0) : 0);
  // La musique suit l'action quand elle bouge : recalé jusqu'à ce que plus rien ne change
  let r = { items: items as Block[], n: 0 }, last = 0;
  for (let k = 0; k < 4; k++) { const b = ownBeat(ownPlan(id, r.items, momentLen, endCard)); if (k) { const d = Math.abs(((b.offset - last + b.period * 1.5) % b.period) - b.period / 2); if (d < 0.02) break; } last = b.offset; r = snapCuts(items, b, momentLen, max, aim); }
  return r as { items: T[]; n: number };
}
/** Action la plus forte repérée dans les passages, ni au tout début ni à la toute fin : l'explosion y tombe d'office. null : choix par défaut */
export function strongest(items: Block[], videos: { id: string; highlights?: Highlight[] }[], momentLen: (id: string) => number): { i: number; hit: number } | null {
  const { starts, total } = timeline(items, momentLen, false), vid = new Map(videos.map((v) => [v.id, v.highlights ?? []])); let best: { i: number; hit: number } | null = null, bs = -Infinity;
  items.forEach((b, i) => { if (b.k !== 'clip') return;
    for (const h of vid.get(b.v) ?? []) { if (h.t < b.s + 0.3 || h.t > b.e - 0.3) continue; const hit = Math.round(toOut(b, h.t - b.s) * 100) / 100, t = starts[i] + hit; if (t >= Math.min(4, total * 0.2) && t <= total * 0.75 && h.s > bs) { bs = h.s; best = { i, hit }; } } });
  return best;
}
/** Un seul élément porte l'explosion */
export const withHit = <T extends Block>(items: T[], i: number, hit: number): T[] => items.map((b, j) => { const { hit: _h, ...x } = b; return (j === i ? { ...x, hit } : x) as T; });

import { describe, expect, it } from 'vitest';
import { splitLong, unitsOf, spread, montageOrder, pieceLen, PIECE_MAX } from './pieces';
import { assignQuarters, longTakes, moveCut, numberSegs, segsFromCuts } from './quarters';
import { segmentArgs } from './ffmpeg';
import { lookCurve, lookFilter, lookParams, lookStats, gainFilter, type LookStats } from './look';
import type { MediaItem } from './types';

const vid = (id: string, duration: number, quarter: 1 | 2 | 3 | 4 = 1, x: Partial<MediaItem> = {}): MediaItem => ({ id, r2Key: id, kind: 'video', name: `${id}.mov`, takenAt: 0, duration, quarter, order: 0, ...x });
const boards = (qs: number[]) => montageOrder((q) => qs.includes(q)).map((x) => x.key).join(' ');

describe('longues vidéos : morceaux préparés et assemblés en parallèle', () => {
  it('match entier d’une seule vidéo : morceaux jointifs qui couvrent tout, mesurés sur la vidéo entière', () => {
    const p = splitLong([vid('m', 4803.4)]);
    expect(p.length).toBe(17);
    p.forEach((x, i) => { if (i) expect(x.cut!.start).toBe(p[i - 1].cut!.end); expect(x.cut!.start % 1).toBe(0); expect(x.whole).toEqual({ start: 0, end: 4803.4 }); });
    expect(p[0].cut!.start).toBe(0); expect(p.at(-1)!.cut!.end).toBeGreaterThan(4803.4);
    expect(p[0].cont).toBe(false); expect(p[0].exact).toBe(true); expect(p.at(-1)!.exact).toBe(false);
    const u = unitsOf(p), load = spread(u, 6, (x) => x.len, (x) => x.items[0].id).map((l) => l.reduce((t, x) => t + x.len, 0));
    expect(u.filter((x) => x.head).length).toBe(1); expect(u.filter((x) => x.tail).length).toBe(1); expect(u[0].head).toBe(true); expect(u.at(-1)!.tail).toBe(true);
    expect(Math.max(...load)).toBeLessThan(1000); // aucune machine ne porte tout le match
  });
  it('vidéo courte ou durée inconnue : inchangée ; vidéo coupée : bornes du passage respectées', () => {
    const s = vid('a', PIECE_MAX); expect(splitLong([s])).toEqual([s]);
    const n = vid('b', 0, 1, { duration: undefined }); expect(splitLong([n])).toEqual([n]);
    const p = splitLong([vid('c', 5000, 2, { cut: { start: 600.5, end: 1500.5 } })]);
    expect(p[0].cut!.start).toBe(600.5); expect(p.at(-1)!.cut!.end).toBe(1500.5); expect(p.every((x) => x.quarter === 2)).toBe(true);
    expect(p.reduce((t, x) => t + pieceLen(x), 0)).toBeCloseTo(900);
  });
  it('un quart fait de clips courts n’est jamais coupé au milieu d’un fondu', () => {
    const u = unitsOf(splitLong([vid('a', 400), vid('b', 400, 1, { order: 1 }), vid('c', 900, 1, { order: 2 }), vid('d', 60, 3)]));
    expect(u[0].items.map((x) => x.id)).toEqual(['a', 'b', 'c_p3_0']);
    expect(u.slice(1).every((x) => x.items[0].cont || x.head)).toBe(true); expect(u.at(-1)!.q).toBe(3);
  });
  it('planches : jamais deux scores à la suite ; score de la mi-temps entre deux mi-temps', () => {
    expect(boards([1, 2, 3, 4])).toBe('pre 1 q1 2 q2 3 q3 4 fin');
    expect(boards([1])).toBe('pre 1 fin'); expect(boards([1, 3])).toBe('pre 1 q2 3 fin');
  });
  it('classement : une vidéo du match → Q1 ; deux mi-temps → Q1 et Q3, photos avec leur mi-temps ; sinon comme avant', () => {
    expect(assignQuarters([vid('m', 5000)])[0].quarter).toBe(1);
    const ph = (id: string, takenAt: number): MediaItem => ({ id, r2Key: id, kind: 'photo', name: id, takenAt });
    const r = assignQuarters([vid('h2', 2200, 1, { takenAt: 3600e3 }), ph('p1', 600e3), vid('h1', 2100), ph('p2', 4000e3)]);
    expect(Object.fromEntries(r.map((m) => [m.id, m.quarter]))).toEqual({ h1: 1, p1: 1, h2: 3, p2: 3 });
    expect(assignQuarters([vid('a', 900), vid('b', 900, 1, { takenAt: 1500e3 })]).map((m) => m.quarter)).toEqual([1, 2]);
  });
  it('vidéo coupée : quarts à la suite sans la mi-temps exclue, photos dans le quart où elles ont été prises', () => {
    const cuts = segsFromCuts([1200, 2400, 3300, 4500], 5700, null, 1).map((x, i) => (i === 2 ? { ...x, off: true } : x));
    const segs = numberSegs(cuts, 1);
    expect(segs.filter((x) => !x.off).map((x) => x.quarter)).toEqual([1, 2, 3, 4]);
    expect(numberSegs(segsFromCuts([1200], 2400, null, 3), 3).map((x) => x.quarter)).toEqual([3, 4]);
    const t0 = 1e12, ph = (min: number) => ({ id: `p${min}`, r2Key: 'x', kind: 'photo', name: 'p.jpg', takenAt: t0 + min * 60e3 }) as MediaItem;
    const all = [{ id: 'v', r2Key: 'v', kind: 'video', name: 'v.mov', takenAt: t0, duration: 5700, segs } as MediaItem, ...[-5, 10, 30, 45, 60, 80, 120].map(ph)];
    expect(longTakes(all)!.filter((m) => m.kind === 'photo').map((m) => m.quarter)).toEqual([1, 1, 2, 2, 3, 4, 4]);
  });
  it('assemblage : morceaux recollés sans fondu, fondu entre deux vidéos, logo dans la continuité', () => {
    const { args, duration } = segmentArgs([{ path: 'a', duration: 300, exact: true }, { path: 'b', duration: 200, cont: true }, { path: 'c', duration: 100 }], 'o.mov', { bug: 'g.mov', bugAt: 610, out720: 's.mp4' });
    const s = args.join(' ');
    expect(duration).toBe(599.75); expect(s).toContain('concat=n=2:v=1:a=1[cv0][ga0]'); expect(s.match(/xfade/g)!.length).toBe(1); expect(s).toContain('offset=499.750');
    expect(s).toContain('trim=start=9.200'); expect(s).toContain('scale=-2:720[v7]'); expect(s).toContain('pcm_s16le');
  });
});

describe('rendu naturel : lumière, couleurs, volume', () => {
  const base: LookStats = { p2: 0.08, p50: 0.42, p98: 0.98, u: 0, v: 0, chroma: 12 };
  const cases: LookStats[] = [base, { ...base, p50: 0.12, p98: 0.5 }, { ...base, p2: 0.3, p50: 0.6, p98: 0.8 }, { ...base, p50: 0.9 }, { p2: 0, p50: 0, p98: 0, u: 40, v: -40, chroma: 60 }];
  it('courbe toujours croissante, noir et blanc gardés, quelle que soit la salle', () => {
    for (const s of cases) {
      let prev = -1;
      for (let i = 0; i <= 200; i++) { const y = lookCurve(s, i / 200); expect(y).toBeGreaterThanOrEqual(prev - 1e-9); prev = y; }
      expect(lookCurve(s, 0)).toBe(0); expect(lookCurve(s, 1)).toBeCloseTo(1, 2);
    }
  });
  it('salle sombre : éclaircie davantage, netteté réduite ; dominante corrigée à moitié et bornée', () => {
    expect(lookCurve(cases[1], 0.15) - 0.15).toBeGreaterThan(lookCurve(base, 0.15) - 0.15);
    expect(lookParams(cases[1]).sharp).toBeLessThan(lookParams(base).sharp);
    expect(lookParams({ ...base, u: -6, v: 2 })).toMatchObject({ du: 3, dv: -1 }); expect(lookParams(cases[4]).du).toBe(-4);
    expect(lookFilter(base)).not.toMatch(/NaN|undefined/);
  });
  it('mesures sur une image unie ; volume borné, silence laissé tel quel', () => {
    const w = 4, h = 2, raw = new Uint8Array(24).fill(128); raw.fill(180, 0, 8); raw.fill(122, 8, 16);
    expect(lookStats(raw, w, h)).toMatchObject({ u: -6, v: 0 }); expect(lookStats(new Uint8Array(3), w, h)).toBeNull();
    expect(gainFilter(-24)).toContain('volume=6.0dB'); expect(gainFilter(-45)).toContain('volume=9.0dB'); expect(gainFilter(-5)).toContain('volume=-8.0dB');
    expect(gainFilter(-70)).toBeUndefined(); expect(gainFilter(NaN)).toBeUndefined(); expect(gainFilter(-18.2)).toBeUndefined();
  });
});

it('coupure déplacée au dixième : les deux morceaux suivent, quarts et exclusion gardés, jamais moins d’une seconde', () => {
  const l = [{ start: 0, end: 60, quarter: 1 as const }, { start: 60, end: 62, quarter: 1 as const, off: true }, { start: 62, end: 100, quarter: 2 as const }];
  expect(moveCut(l, 2, -0.1)).toEqual([l[0], { ...l[1], end: 61.9 }, { ...l[2], start: 61.9 }]);
  expect(moveCut(moveCut(l, 2, -0.1), 2, 0.1)).toEqual(l);
  expect(moveCut(l, 2, -5)[2].start).toBe(61); expect(moveCut(l, 1, 5)[1].start).toBe(61); expect(moveCut(l, 0, 1)).toBe(l);
});

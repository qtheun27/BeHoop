import { describe, expect, it } from 'vitest';
import { findDrops, introLoop, peaksAt, startFor, trackAt, BEAT_OK, findBeat, findDrop, fitStart, hitAt, mixGains, snapCuts } from './musicFit';
import { autoEdit, fromHighlights } from './autoEdit';
import { cleanStudio, retime, timeline, type Block } from './studio';
const clip = (s: number, e: number, x = {}): Block => ({ k: 'clip', v: 'abcdefgh', s, e, tr: 'cut', ...x });
describe('musique calée sur le montage', () => {
  it('part sur le passage fort, à sa montée', () => {
    const p = Array.from({ length: 200 }, (_, i) => (i >= 80 && i < 130 ? 90 : 35));
    expect(fitStart(p, 200, 30)).toBeGreaterThanOrEqual(79); expect(fitStart(p, 200, 30)).toBeLessThanOrEqual(82);
    expect(fitStart(p, 20, 30)).toBe(0);
  });
  it('explosion : trouvée après un départ calme, posée sur un enchaînement', () => {
    const p = Array.from({ length: 240 }, (_, i) => (i < 60 ? 25 + (i % 3) : 90)), d = findDrop(p, 240)!;
    expect(Math.abs(d - 60)).toBeLessThan(2); expect(findDrop(Array(240).fill(80), 240)).toBeNull(); expect(findDrop([1, 2, 3], 60)).toBeNull();
    expect(hitAt(60, 240, 40, [0, 8, 19, 33])).toBe(19); expect(hitAt(10, 240, 40, [0, 8, 19, 33])).toBe(8);
    expect(hitAt(60, 240, 40, [0])).toBe(18); expect(hitAt(5, 240, 40, [0, 19])).toBeNull(); expect(hitAt(235, 240, 40, [0, 19])).toBeNull();
  });
  it('trouve un battement net, se méfie d’un bruit continu', () => {
    const r = 11025, n = r * 24, x = new Float32Array(n), per = 60 / 104; let z = 1; const rnd = () => (z = (z * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let i = 0; i < n; i++) x[i] = rnd() * 0.02;
    const noise = findBeat(x, r)!; expect(noise.conf).toBeLessThan(BEAT_OK);
    for (let t = 0.21; t < 24; t += per) for (let j = 0; j < 900; j++) { const i = Math.floor(t * r) + j; if (i < n) x[i] += Math.sin(j * 0.05) * Math.exp(-j / 250) * 0.8; }
    const b = findBeat(x, r)!; expect(b.conf).toBeGreaterThan(BEAT_OK); expect(Math.abs(b.period - per)).toBeLessThan(0.0008);
    const d = (((b.offset - 0.21) % per) + per) % per; expect(Math.min(d, per - d)).toBeLessThan(0.04);
  });
  it('cale les coupes sur les temps, sans dépasser la source ni toucher aux Moments', () => {
    const it0: Block[] = [clip(10, 14.3), clip(20, 23.4, { tr: 'fade' }), { k: 'moment', id: 'a'.repeat(16) }, clip(50, 54.2)], beat = { period: 0.5, offset: 0.1, conf: 9 };
    const r = snapCuts(it0, beat, () => 7.77, () => 54.2), tl = timeline(r.items, () => 7.77, false);
    const off = (x: number) => Math.abs(x - Math.round(x)); // écart au temps le plus proche
    expect(off((tl.starts[1] - 0.1) / 0.5)).toBeLessThan(0.03); expect(off((tl.starts[2] + 0.25 - 0.1) / 0.5)).toBeLessThan(0.03);
    expect(r.items[2]).toBe(it0[2]); expect((r.items[3] as any).e).toBeLessThanOrEqual(54.2);
  });
  it('équilibre par défaut inchangé', () => { expect(mixGains()).toEqual({ music: 0.8, video: 0.45 }); expect(mixGains(1)).toEqual({ music: 1, video: 0 }); });
});
describe('recouper un passage', () => {
  it('garde textes, zoom et cadre sur la même image', () => {
    const b = clip(10, 20, { texts: [{ t: 1, w: 'A', k: 'hit', y: 'mid' }, { t: 6, w: 'B', k: 'hit', y: 'mid' }], zoom: 6, replay: 3, keys: [{ t: 0, pos: 0.2 }, { t: 6, pos: 0.8 }] }) as any;
    const r = retime(b, 14, 16.5); expect(r.texts).toEqual([{ t: 2, w: 'B', k: 'hit', y: 'mid' }]); expect(r.zoom).toBe(2); expect(r.replay).toBeUndefined();
    expect(r.keys).toEqual([{ t: 0, pos: 0.2 }, { t: 2, pos: 0.8 }]);
    expect(cleanStudio({ items: [r] }).ok).toBe(true);
  });
});
describe('Monte pour moi', () => {
  const v = { id: 'abcdefgh', date: '2026-01-01', duration: 900, chapters: [{ title: 'Q1', start: 0, end: 300 }, { title: 'Q2', start: 300, end: 900 }] };
  it('garde chaque passage choisi tel quel et reste valide', () => {
    const src: Block[] = [clip(400, 405, { texts: [{ t: 1, w: 'MVP', k: 'hit', y: 'mid' }] }), clip(20, 26), { k: 'photo', key: 'photos/public/a.jpg', d: 3 }];
    for (const s of ['best', 'hype', 'emo', 'recap'] as const) { const r = autoEdit(src, s, { title: 'Finale', videos: [v] });
      expect(r.items).toHaveLength(4); expect(cleanStudio({ items: r.items, format: 'v' }).ok).toBe(true);
      const cl = r.items.filter((b) => b.k === 'clip') as any[]; expect(cl.map((c) => c.e - c.s).sort()).toEqual([5, 6]); expect(cl.find((c) => c.s === 400).texts).toHaveLength(1);
      expect(autoEdit(r.items, s, { title: 'Finale', videos: [v] }).items).toHaveLength(4); }
    expect((autoEdit(src, 'recap', { title: '', videos: [v] }).items[0] as any).s).toBe(20);
  });
  it('propose des passages depuis les moments forts, sans doublon', () => {
    const h = [10, 12, 100, 899].map((t, i) => ({ t, a: t - 3, b: t + 2, s: 10 - i })) as any, b = fromHighlights(v, h, 'best', 'v') as any[];
    expect(b).toHaveLength(3); expect(b.every((x) => x.e <= 900 && x.e - x.s >= 1)).toBe(true);
  });
});

const mx = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
describe('explosion sur n’importe quel passage', () => {
  // 180 s : silence 1 s, calme jusqu'à 13 s, fort, accalmie 80–92 s, fort
  const D = 180, peaks = Array.from({ length: 720 }, (_, i) => { const t = i / 4; return t < 1 ? 0 : t < 13 || (t >= 80 && t < 92) ? 25 : t > 176 ? 5 : 95; });
  it('trouve les deux explosions, et un départ pour chaque instant d’une vidéo de 49 s', () => {
    const d = findDrops(peaks, D); expect(d.length).toBe(2); expect(d[0]).toBeCloseTo(13, 0); expect(d[1]).toBeCloseTo(92, 0);
    for (let at = 1; at < 47; at++) { const x = startFor(d, at, D, 49, false)!, c = startFor(d, at, D, 49)!; expect(c.drop).toBe(d[0]); expect(c.start + at).toBeCloseTo(d[0], 1); expect(x, `${at}`).not.toBeNull(); expect(x.start + at).toBeCloseTo(x.drop, 1); expect(x.start + 49).toBeLessThanOrEqual(D + 0.1); expect(d.filter((y) => y > x.start && y < x.drop)).toEqual([]); }
    expect(startFor([13], 28, D, 49)).toEqual({ drop: 13, start: -15 });
  });
  it('intro répétée : mesures entières, aucun trou, explosion à sa place, raccord sans claquement', () => {
    const R = 8000, P = 60 / 140, loop = introLoop(peaks, D, 13, { period: P, offset: 0, conf: 5 }); expect(loop[0]).toBeCloseTo(1, 1); expect(loop[1] / (P * 4)).toBeCloseTo(Math.round(loop[1] / (P * 4)), 2); expect(loop[0] + loop[1]).toBeLessThan(13);
    const x = new Float32Array(60 * R).map((_, i) => (i < R ? 0 : (i < 13 * R ? 0.2 : 0.9) * Math.sin(i * 0.05))), [y] = trackAt([x], R, -15, 40, loop); let quiet = 0, jump = 0;
    for (let i = 0; i < y.length; i++) { if (i % 400 === 399) { const m = mx(y.subarray(i - 399, i + 1)); if (m < 0.08) quiet++; } if (i && i < 27.9 * R) jump = Math.max(jump, Math.abs(y[i] - y[i - 1])); }
    expect(quiet).toBe(0); expect(jump).toBeLessThan(0.03); expect(mx(y.subarray(0, 27.9 * R))).toBeLessThan(0.45); expect(mx(y.subarray(28 * R, 28.2 * R))).toBeGreaterThan(0.8);
    expect(peaksAt(peaks, D, -15, 40, loop).slice(0, 110).every((p) => p === 25)).toBe(true);
  });
  it('serveur : intro répétée gardée, départ négatif refusé sans elle', () => {
    const c = (music: object) => { const r = cleanStudio({ items: [{ k: 'text', t: 'x', d: 3 }], music: { id: '12', ...music } }); return r.ok ? r.s.music : null; };
    expect(c({ start: -15, loop: [1, 10.286] })).toMatchObject({ start: -15, loop: [1, 10.286] }); expect(c({ start: -15 })!.start).toBe(0); expect(c({ start: -15, loop: ['a', 2] })).not.toHaveProperty('loop');
  });
});

import { describe, it, expect } from 'vitest';
import { segsFromCuts, validSegs, expandSegs, quartersOf } from './quarters';
import { normalizeArgs } from './ffmpeg';
import type { MediaItem } from './types';

const vid = (p: Partial<MediaItem> = {}): MediaItem => ({ id: 'v1', r2Key: 'rushes/x/a.mov', kind: 'video', name: 'a.mov', takenAt: 0, duration: 600, quarter: 3, order: 2, ...p });

describe('vidéo coupée', () => {
  it('coupures → morceaux, dans l’ordre, avec le quart de la vidéo par défaut', () => {
    expect(segsFromCuts([420, 0.5, 420.04, 599.6], 600, null, 3)).toEqual([{ start: 0, end: 420, quarter: 3 }, { start: 420, end: 600, quarter: 3 }]);
  });
  it('garde le quart et l’exclusion des morceaux existants', () => {
    const prev = [{ start: 0, end: 300, quarter: 1 as const }, { start: 300, end: 600, quarter: 2 as const, off: true }];
    expect(segsFromCuts([300, 450], 600, prev, 1)).toEqual([{ start: 0, end: 300, quarter: 1 }, { start: 300, end: 450, quarter: 2, off: true }, { start: 450, end: 600, quarter: 2, off: true }]);
  });
  it('rejette des morceaux incohérents', () => {
    expect(validSegs(vid({ segs: [{ start: 0, end: 600, quarter: 3 }] }))).toBeNull();
    expect(validSegs(vid({ segs: [{ start: 0, end: 400, quarter: 3 }, { start: 300, end: 600, quarter: 4 }] }))).toBeNull();
    expect(validSegs(vid({ segs: [{ start: 0, end: 400, quarter: 3 }, { start: 400, end: 600, quarter: 5 as 4 }] }))).toBeNull();
  });
  it('au rendu : un média par morceau, dans son quart, exclus compris', () => {
    const m = vid({ segs: [{ start: 0, end: 420, quarter: 3 }, { start: 420, end: 500, quarter: 4, off: true }, { start: 500, end: 600, quarter: 4 }] });
    const e = expandSegs([m, vid({ id: 'p', kind: 'photo' })]);
    expect(e.map((x) => [x.id, x.quarter, x.excluded, x.cut])).toEqual([
      ['v1_0_4200', 3, false, { start: 0, end: 420 }], ['v1_4200_5000', 4, true, { start: 420, end: 500 }], ['v1_5000_6000', 4, false, { start: 500, end: 600 }], ['p', 3, undefined, undefined]]);
    expect(e.every((x) => x.r2Key === 'rushes/x/a.mov')).toBe(true);
    expect(quartersOf(m)).toEqual([3, 4]);
    expect(quartersOf(vid())).toEqual([3]);
  });
  it('FFmpeg : seulement le passage demandé', () => {
    const a = normalizeArgs('in.mov', 'out.mp4', { width: 1920, height: 1080, rotation: 0, hasAudio: true, duration: 600 }, { start: 420, end: 500 });
    expect(a.slice(0, 7)).toEqual(['-y', '-ss', '420.00', '-t', '80.00', '-i', 'in.mov']);
    expect(normalizeArgs('in.mov', 'out.mp4', { width: 1920, height: 1080, rotation: 0, hasAudio: true, duration: 600 }).slice(0, 3)).toEqual(['-y', '-i', 'in.mov']);
  });
});

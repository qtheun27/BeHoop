import { describe, expect, it } from 'vitest';
import { bestofVisibility, bestofKey } from './bestof';

describe('best-of', () => {
  it('visibilité : la plus restreinte', () => {
    expect(bestofVisibility([{ visibility: 'public' }, { visibility: 'public' }])).toEqual({ visibility: 'public', teamIdPrivate: null });
    expect(bestofVisibility([{ visibility: 'public' }, { visibility: 'team', teamIdPrivate: 51656 }])).toEqual({ visibility: 'team', teamIdPrivate: 51656 });
    expect(bestofVisibility([{ visibility: 'team', teamIdPrivate: 51656 }, { visibility: 'team', teamIdPrivate: 51656 }])).toEqual({ visibility: 'team', teamIdPrivate: 51656 });
    expect(bestofVisibility([{ visibility: 'team', teamIdPrivate: 51656 }, { visibility: 'team', teamIdPrivate: 51650 }])).toEqual({ visibility: 'private', teamIdPrivate: null });
    expect(bestofVisibility([{ visibility: 'team', teamIdPrivate: null }])).toEqual({ visibility: 'private', teamIdPrivate: null });
  });
  it('fichier', () => {
    expect(bestofKey('abc', { visibility: 'public', teamIdPrivate: null }, 'u1')).toBe('moments/public/bestof/abc.mp4');
    expect(bestofKey('abc', { visibility: 'team', teamIdPrivate: 7 }, 'u1')).toBe('moments/team-7/bestof/abc.mp4');
    expect(bestofKey('abc', { visibility: 'private', teamIdPrivate: null }, 'u1')).toBe('clips/u1/bestof/abc.mp4');
  });
});

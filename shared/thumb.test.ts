import { describe, expect, it } from 'vitest';
import { bestofFiles, downloadKey, sharedThumb, thumbPlan } from './thumb';
import type { Block } from './studio';
const T = (d: number): Block => ({ k: 'text', t: 'Un groupe', st: 'impact', bg: 'black', d, tr: 'fade' }), C = (o = {}): Block => ({ k: 'clip', v: 'abcdefgh', s: 10, e: 16, tr: 'cut', ...o }), ml = () => 4;
describe('miniatures d’un montage', () => {
  it('texte en entier au début, carte de fin complète', () => {
    const p = thumbPlan([T(3), C()], ml, true)!; expect(p.start).toBeCloseTo(2.35, 2); expect(p.end).toBeCloseTo(2.5 + 6 + 1.85, 2); expect(p.plain).toEqual(['start', 'end']);
  });
  it('passage : première image, ou son premier texte ; sans carte de fin : dernière image', () => {
    const p = thumbPlan([C(), C()], ml, false)!; expect(p.start).toBe(0.04); expect(p.end).toBeCloseTo(11.85, 2); expect(p.plain).toEqual([]);
    expect(thumbPlan([C({ texts: [{ t: 2, w: 'BIM', k: 'hit', y: 'mid' }] })], ml, true)!.start).toBeCloseTo(2.8, 2);
  });
  it('hors de l’appli : jamais une image avec photo pour une équipe Jeunes, rien pour un montage privé', () => {
    const t = { start: 'a', end: 'z', plain: ['end'] };
    expect(sharedThumb({ visibility: 'team', posterKey: 'a', thumb: 'start', thumbs: t })).toBe('z'); expect(sharedThumb({ visibility: 'team', posterKey: 'a', thumbs: { ...t, plain: [] } })).toBeNull(); expect(sharedThumb({ visibility: 'team', posterKey: 'a' })).toBeNull();
    expect(sharedThumb({ visibility: 'private', posterKey: 'a', thumbs: t })).toBeNull(); expect(sharedThumb({ visibility: 'public', posterKey: 'a', thumbs: t })).toBe('a');
  });
});
describe('fichiers d’un montage', () => {
  it('téléchargement selon la miniature, sinon la vidéo ; tous les fichiers sont connus pour être effacés', () => {
    const b = { r2Key: 'v', posterKey: 'a', thumbs: { start: 'a', end: 'z' }, files: { start: 'va', end: 'vz' } };
    expect(downloadKey(b)).toBe('va'); expect(downloadKey({ ...b, thumb: 'end' })).toBe('vz'); expect(downloadKey({ r2Key: 'v', thumb: 'end' })).toBe('v'); expect(bestofFiles(b)).toEqual(['v', 'a', 'z', 'va', 'vz']);
  });
});

import { describe, it, expect } from 'vitest';
import { libEntry, thumbKey } from './library';

describe('Mes créations', () => {
  it('garde les Passes et Moments, pas les vidéos ni les scores', () => {
    expect(libEntry('a', { type: 'photo', createdAt: 5, payload: { photos: [{ key: 'photos/public/a/0.jpg' }, { key: 3 as unknown }] } }))
      .toEqual({ id: 'a', at: 5, type: 'photo', photos: ['photos/public/a/0.jpg'] });
    expect(libEntry('m', { type: 'moment', createdAt: new Date(7) })?.at).toBe(7);
    expect(libEntry('v', { type: 'video' })).toBeNull();
    expect(libEntry('s', { type: 'score' })).toBeNull();
  });
  it('masquée par la modération : marquée ; retirée du fil par l’auteur : non', () => {
    expect(libEntry('a', { type: 'message', hidden: true, hiddenReason: 'signalements' })?.off).toBe(true);
    expect(libEntry('a', { type: 'message', hidden: true, hiddenReason: 'auteur' })?.off).toBeUndefined();
  });
  it('vignette : seulement pour les photos stockées', () => {
    expect(thumbKey('photos/team-12/x/0.jpg')).toBe('photos/team-12/x/0_t.jpg');
    expect(thumbKey('photos/team-12/x/0_t.jpg')).toBe('photos/team-12/x/0_t.jpg');
    expect(thumbKey('/docs/test/photos/q1_1.jpg')).toBe('/docs/test/photos/q1_1.jpg');
    expect(thumbKey('data:image/jpeg;base64,xx')).toBe('data:image/jpeg;base64,xx');
  });
});

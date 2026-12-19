import { describe, it, expect } from 'vitest';
import { seasonOf, playlistTitle, playlistDocId, ytPrivacy, ytMustRemove } from './ytBehoop';

describe('chaîne YouTube BeHoop', () => {
  it('saison d’août à juillet', () => {
    expect(seasonOf('2026-12-19')).toBe('2026-2027');
    expect(seasonOf('2027-03-05')).toBe('2026-2027');
    expect(seasonOf('2027-08-20')).toBe('2027-2028');
    expect(seasonOf('', new Date('2027-01-10'))).toBe('2026-2027');
  });
  it('nom et identifiant de playlist', () => {
    expect(playlistTitle('JS Stambruges — U12 B', '2026-2027')).toBe('JS Stambruges — U12 B — 2026-2027');
    expect(playlistDocId(51656, '2026-2027')).toBe('51656_2026-2027');
  });
  it('Jeunes jamais publiques ; retrait YouTube sauf simple retrait du fil par l’auteur', () => {
    expect(ytPrivacy(true)).toBe('unlisted');
    expect(ytPrivacy(false)).toBe('public');
    expect(ytMustRemove({ hidden: true, hiddenReason: 'parent' })).toBe(true);
    expect(ytMustRemove({ hidden: true, hiddenReason: 'auteur' })).toBe(false);
    expect(ytMustRemove({ hidden: false })).toBe(false);
    expect(ytMustRemove(null)).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { licenseOf, moodOf, moodQuery, moodTracks, reducePeaks, type MusicTrack } from './music';
describe('licences de musique', () => {
  it('garde BY, BY-SA et CC0', () => {
    expect(licenseOf('http://creativecommons.org/licenses/by/3.0/')).toBe('CC BY 3.0');
    expect(licenseOf('https://creativecommons.org/licenses/by-sa/4.0/')).toBe('CC BY-SA 4.0');
    expect(licenseOf('https://creativecommons.org/publicdomain/zero/1.0/')).toBe('CC0');
  });
  it('refuse NC et ND', () => {
    for (const k of ['by-nc', 'by-nd', 'by-nc-sa', 'by-nc-nd']) expect(licenseOf(`http://creativecommons.org/licenses/${k}/3.0/`)).toBeNull();
    expect(licenseOf('')).toBeNull();
  });
});

const tr = (id: number, genre?: string, speed?: string) => ({ id: String(id), genre, speed }) as MusicTrack;
it('ambiance : genre principal respecté, tous gardés si le catalogue est trop court', () => {
  const l = [tr(0, 'pop'), tr(1, 'jazz'), ...Array.from({ length: 12 }, (_, i) => tr(i + 2, i % 2 ? 'rap' : 'hiphop'))];
  expect(moodTracks('hiphop', l).map((x) => x.genre)).not.toContain('pop');
  expect(moodTracks('hiphop', l)).toHaveLength(12);
  expect(moodTracks('electro', [tr(1, 'pop'), tr(2, 'house')]).map((x) => x.id)).toEqual(['2', '1']);
  expect(moodTracks('trap', [...Array.from({ length: 10 }, (_, i) => tr(i, 'trap', 'high')), tr(99, 'trap', 'low')])).toHaveLength(10);
});
it('« Ça monte » : seulement les morceaux qui explosent, instrumentaux devant ; reprises et titres crus écartés', () => {
  const x = (id: number, o: object) => ({ id: String(id), title: 'Titre', artist: 'Artiste', genre: 'rap', ...o }) as MusicTrack;
  expect(moodTracks('monte', [x(1, { drop: 20, voice: true }), x(2, {}), x(3, { drop: 30, voice: false }), x(4, { drop: 9, title: 'Drake - Truc (reprod.)' }), x(5, { drop: 9, title: 'Fuck it' }), x(6, { drop: 9, title: 'Class Act', voice: false }), x(7, { drop: 9, title: 'Christmas Jingle Bell', voice: false })]).map((y) => y.id)).toEqual(['3', '6', '1']);
  expect(['energie', 'rock', 'epique', 'trap', undefined].map(moodOf)).toEqual(['monte', 'edm', 'trap', 'trap', 'monte']);
});
it('recherche : par pertinence, jamais triée par popularité seule', () => {
  expect(moodQuery('hiphop')).toMatchObject({ tags: 'hiphop', boost: 'popularity_month' });
  expect(moodQuery('monte')).toMatchObject({ fuzzytags: 'sport hiphop trap' });
  expect(moodQuery('rap')).not.toHaveProperty('order');
});
it('forme du son : 240 points au plus, les pics sont gardés, donnée illisible refusée', () => {
  const l = Array.from({ length: 960 }, (_, i) => (i === 500 ? 100 : 10)), r = reducePeaks(l)!;
  expect(r).toHaveLength(240); expect(Math.max(...r)).toBe(r[125]); expect(r[125]).toBeGreaterThan(r[0]);
  expect(reducePeaks([1, 2])).toBeNull(); expect(reducePeaks('x')).toBeNull();
});

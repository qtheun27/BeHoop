import { expect, it } from 'vitest';
import { moodQuery, moodTracks, type MusicTrack } from './music';
const tr = (id: number, genre?: string, speed?: string) => ({ id: String(id), genre, speed }) as MusicTrack;
it('ambiance : genre principal respecté, tous gardés si le catalogue est trop court', () => {
  const l = [tr(0, 'pop'), tr(1, 'jazz'), ...Array.from({ length: 12 }, (_, i) => tr(i + 2, i % 2 ? 'rap' : 'hiphop'))];
  expect(moodTracks('hiphop', l).map((x) => x.genre)).not.toContain('pop');
  expect(moodTracks('hiphop', l)).toHaveLength(12);
  expect(moodTracks('rock', [tr(1, 'pop'), tr(2, 'rock')]).map((x) => x.id)).toEqual(['2', '1']);
  expect(moodTracks('energie', [...Array.from({ length: 10 }, (_, i) => tr(i, 'rock', 'high')), tr(99, 'rock', 'low')])).toHaveLength(10);
});
it('recherche : par pertinence, jamais triée par popularité seule', () => {
  expect(moodQuery('hiphop')).toMatchObject({ tags: 'hiphop', boost: 'popularity_month' });
  expect(moodQuery('epique')).toMatchObject({ fuzzytags: 'epic cinematic' });
  expect(moodQuery('rock')).not.toHaveProperty('order');
});

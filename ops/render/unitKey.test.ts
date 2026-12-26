import { expect, it } from 'vitest';
import { unitKey, videoOrder } from './run';
import { unitsOf } from '../../shared/pieces';

it('séquence reprise : la même empreinte une fois les photos téléchargées, une autre si le montage change', () => {
  const media = [{ id: 'v1', kind: 'video', quarter: 1, order: 0, duration: 900 }, { id: 'p1', kind: 'photo', quarter: 1, order: 1 }] as any[], u = unitsOf(videoOrder(media))[1], st = { title: 'a', scores: [1, 2] };
  const k = unitKey('m', { settings: st, media }, u, 1080);
  expect(unitKey('m', { settings: st, media: media.map((m) => ({ ...m, local: '/tmp/x.jpg' })) }, u, 1080)).toBe(k);
  expect(unitKey('m', { settings: { ...st, scores: [1, 3] }, media }, u, 1080)).not.toBe(k);
  expect(unitKey('m', { settings: st, media: media.map((m) => ({ ...m, order: 5 })) }, u, 1080)).not.toBe(k);
});

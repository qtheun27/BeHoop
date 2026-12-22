import { expect, it } from 'vitest';
import { OWN, ownPlan, snapOwn, strongest, visible, withHit } from './ownMusic';
import { cleanStudio, retime, timeline, type BClip, type Block } from './studio';

const clip = (len: number, o: object = {}) => ({ k: 'clip', v: 'v'.repeat(12), s: 10, e: 10 + len, ...o }) as Block, one = () => 1;
it('coupes et action choisie tombent sur les temps de la musique', () => {
  for (const o of OWN) for (const hit of [0, 2.37]) {
    const l = withHit([clip(5.3), clip(4.1, { tr: 'fade' }), clip(6.2, { tr: 'wave' }), clip(5.7), clip(4)], 2, hit), r = snapOwn(o.id, l, one, true, () => 999), p = ownPlan(o.id, r.items, one, true), P = 60 / o.bpm;
    const cuts = visible(r.items, timeline(r.items, one).starts).slice(1), off = (t: number) => { const d = (((t - p.main) % P) + P) % P; return Math.min(d, P - d); };
    // La coupe juste avant l'action se règle sur l'action
    cuts.forEach((c, i) => { if (!(hit && i === 1)) expect(off(c), `${o.id} ${hit} ${i}`).toBeLessThan(0.03); });
    expect(p.main).toBeCloseTo(timeline(r.items, one).starts[2] + (hit || 0.25), 1);
  }
});
it('l’explosion va d’office sur l’action la plus forte, et suit son élément', () => {
  const v = [{ id: 'v'.repeat(12), highlights: [{ t: 12, s: 9 }, { t: 23, s: 5 }] as never }], l = [clip(5), clip(6, { s: 20, e: 26 }), clip(5, { s: 40, e: 45 })];
  expect(strongest(l, v, one)).toEqual({ i: 1, hit: 3 }); // t = 12 : trop tôt dans la vidéo
  const m = withHit(l, 1, 3); expect(ownPlan('bh-trap', m, one, true).main).toBe(8); expect(ownPlan('bh-trap', [m[1], m[0], m[2]], one, true).main).toBe(3);
  expect(retime(m[1] as BClip, 21, 26).hit).toBe(2); expect(withHit(m, 0, 0).filter((b) => b.hit != null)).toHaveLength(1);
});
it('serveur : musique sur mesure et action gardées, une seule action', () => {
  const r = cleanStudio({ items: [clip(5, { hit: 1.234 }), clip(5, { hit: 2 })], music: { id: 'bh-trap', title: 'Trap' } });
  expect(r.ok && r.s.items.map((b) => b.hit)).toEqual([1.23, undefined]); expect(r.ok && r.s.music?.id).toBe('bh-trap');
  const x = cleanStudio({ items: [clip(5)], music: { id: '../x' } }); expect(x.ok && x.s.music).toBeNull();
});

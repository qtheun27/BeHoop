import { describe, it, expect } from 'vitest';
import { featsOf, seasonFeats } from './feats';
const L = (o: Partial<Record<string, number>>) => ({ pts: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, ct: 0, m1: 0, a1: 0, m2: 0, a2: 0, m3: 0, a3: 0, ...o });
const ks = (l: ReturnType<typeof L>, known = true) => featsOf(l, known).map((f) => f.k);
describe('exploits', () => {
  it('double-double points + rebonds (rebonds offensifs, défensifs et non précisés additionnés)', () => expect(ks(L({ pts: 12, ro: 3, rd: 5, r: 2 }))).toEqual(['dd']));
  it('9 ne suffit pas', () => expect(ks(L({ pts: 12, rd: 9 }))).toEqual([]));
  it('triple-double', () => expect(ks(L({ pts: 10, rd: 10, pd: 10 }))).toEqual(['td']));
  it('quadruple-double', () => expect(ks(L({ pts: 10, rd: 10, pd: 10, in: 10 }))).toEqual(['qd4', 'in5']));
  it('double-double avec interceptions et contres', () => expect(ks(L({ in: 10, ct: 10 }))).toEqual(['dd', 'in5', 'ct5']));
  it('5x5', () => expect(ks(L({ pts: 5, rd: 5, pd: 5, in: 5, ct: 5 }))).toEqual(['x5', 'in5', 'ct5']));
  it('20 / 30 / 40 points', () => { expect(ks(L({ pts: 20 }))).toEqual(['p20']); expect(ks(L({ pts: 34 }))).toEqual(['p30']); expect(ks(L({ pts: 41 }))).toEqual(['p40']); });
  it('3 paniers à 3 pts', () => expect(ks(L({ m3: 3, a3: 6, pts: 9 }))).toEqual(['t3']));
  it('100 % au tir seulement si les tirs ratés sont notés et 5 tentatives', () => {
    expect(ks(L({ m2: 3, a2: 3, m1: 2, a1: 2, pts: 8 }))).toEqual(['perfect']);
    expect(ks(L({ m2: 3, a2: 3, m1: 2, a1: 2, pts: 8 }), false)).toEqual([]);
    expect(ks(L({ m2: 2, a2: 2, m1: 2, a1: 2, pts: 6 }))).toEqual([]);
    expect(ks(L({ m2: 3, a2: 4, m1: 2, a1: 2, pts: 8 }))).toEqual([]);
  });
  it('bilan de la saison : exploits majeurs comptés, le plus rare d’abord', () => expect(seasonFeats([
    { l: L({ pts: 10, rd: 10 }), known: true }, { l: L({ pts: 10, rd: 10, pd: 10 }), known: true }, { l: L({ pts: 15, pd: 11 }), known: false }, { l: L({ pts: 25 }), known: true },
  ])).toEqual([{ k: 'td', label: 'Triple-double', n: 1 }, { k: 'dd', label: 'Double-double', n: 2 }]));
});

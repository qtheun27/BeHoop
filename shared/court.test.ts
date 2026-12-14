import { describe, it, expect } from 'vitest';
import { courtStats, oppLine, oppReboundKind } from './court';

describe('adversaire et +/-', () => {
  const sub = [{ p: 'a', on: true, t: 0 }, { p: 'b', on: true, t: 0 }, { p: 'b', on: false, t: 50 }, { p: 'c', on: true, t: 50 }];
  const ev = [{ p: 'a', k: '2+', t: 10 }, { p: 'b', k: 'rd', t: 20 }, { p: 'c', k: '3+', t: 60 }, { p: 'a', k: '2-', t: 70 }];
  const oev = [{ k: '2+' as const, q: 1, t: 30 }, { k: '1+' as const, q: 1, t: 55 }, { k: 'rd' as const, q: 1, t: 71 }];
  it('+/- et rebonds sur le terrain', () => {
    const c = courtStats({ ev, oev, sub })!;
    expect(c.get('a')).toEqual({ pm: 2, pts: 5, opts: 3, ro: 0, rd: 1, oro: 0, ord: 1 });
    expect(c.get('b')).toEqual({ pm: 0, pts: 2, opts: 2, ro: 0, rd: 1, oro: 0, ord: 0 });
    expect(c.get('c')).toEqual({ pm: 2, pts: 3, opts: 1, ro: 0, rd: 0, oro: 0, ord: 1 });
  });
  it('rien sans adversaire ou sans entrées / sorties', () => {
    expect(courtStats({ ev, sub })).toBeNull();
    expect(courtStats({ ev, oev })).toBeNull();
  });
  it('rebond adverse : offensif après son tir raté, défensif après le nôtre', () => {
    expect(oppReboundKind(ev, [])).toBe('rd');
    expect(oppReboundKind(ev, [{ k: '3-', q: 1, t: 80 }])).toBe('ro');
  });
  it('ligne de l’adversaire', () => {
    const l = oppLine([...oev, { k: '3-', q: 1, t: 1 }, { k: 'bp', q: 1, t: 2 }]);
    expect(l).toMatchObject({ pts: 3, m2: 1, a2: 1, m1: 1, a1: 1, a3: 1, rd: 1, bp: 1 });
  });
});

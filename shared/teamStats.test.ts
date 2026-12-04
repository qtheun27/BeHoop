import { describe, it, expect } from 'vitest';
import { teamStatsOf } from './teamStats';

const L = (p: Record<string, number>) => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, m1: 0, a1: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, bp: 0, ct: 0, f: 0, ...p });
describe('teamStatsOf', () => {
  it('additionne les lignes par match, sans nom, du plus récent au plus ancien', () => {
    const g = teamStatsOf([
      { gameId: 1, date: '2026-10-01', opp: 'A', line: L({ pts: 4, m2: 2, a2: 5 }) },
      { gameId: 1, date: '2026-10-01', opp: 'A', line: L({ pts: 3, m3: 1, a3: 2, rd: 2 }) },
      { gameId: 2, date: '2026-11-01', opp: 'B', friendly: true, line: L({ pts: 2, m2: 1, a2: 0 }) },
    ]);
    expect(g.map((x) => x.g)).toEqual([2, 1]);
    expect(g[1]).toMatchObject({ d: '2026-10-01', o: 'A', s: true, l: { pts: 7, m2: 2, a2: 5, m3: 1, a3: 2, rd: 2 } });
    expect(g[1].f).toBeUndefined();
    expect(g[0]).toMatchObject({ f: true, s: false }); // tirs ratés pas notés
    expect(JSON.stringify(g)).not.toMatch(/name|uids|pid/);
  });
});

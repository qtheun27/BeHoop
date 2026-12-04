import { describe, expect, it } from 'vitest';
import { minutes, onCourt, running, efficiency } from './minutes';

const M = 60_000;
describe('temps de jeu', () => {
  it('prorata du temps réel de chaque quart-temps, ramené à sa durée officielle', () => {
    // QT1 : 20 min réelles pour 10 min de jeu. A joue tout, B la 1re moitié, C la 2e moitié ; QT2 (10 min réelles) : B seul
    const qt = [{ q: 1, t: 0 }, { q: 1, t: 20 * M, end: true }, { q: 2, t: 30 * M }, { q: 2, t: 40 * M, end: true }];
    const sub = [{ p: 'A', on: true, t: 0 }, { p: 'B', on: true, t: 0 }, { p: 'B', on: false, t: 10 * M }, { p: 'C', on: true, t: 10 * M },
      { p: 'A', on: false, t: 20 * M }, { p: 'C', on: false, t: 20 * M }, { p: 'B', on: true, t: 25 * M }];
    // La mi-temps (20 → 30 min) ne compte pour personne, même pour B resté « sur le terrain »
    expect(Object.fromEntries(minutes({ qt, sub, qlen: 10 })!)).toEqual({ A: 10, B: 15, C: 5 });
  });
  it('quart-temps en cours, prolongation de 5 min, minutes importées, rien de suivi', () => {
    expect(minutes({ qt: [{ q: 5, t: 0 }, { q: 5, t: 9 * M, end: true }], sub: [{ p: 'A', on: true, t: 0 }] })!.get('A')).toBe(5);
    // QT en cours : temps réel (pas encore de prorata), plafonné à la durée du QT
    expect(minutes({ qt: [{ q: 1, t: 0 }], sub: [{ p: 'A', on: true, t: 0 }], qlen: 10 }, 4 * M)!.get('A')).toBe(4);
    expect(minutes({ qt: [{ q: 1, t: 0 }], sub: [{ p: 'A', on: true, t: 0 }], qlen: 10 }, 14 * M)!.get('A')).toBe(10);
    expect(minutes({ mins: { A: 22 } })!.get('A')).toBe(22);
    expect(minutes({})).toBeNull();
  });
  it('joueurs sur le terrain et quart-temps en cours', () => {
    expect([...onCourt([{ p: 'A', on: true, t: 1 }, { p: 'B', on: true, t: 2 }, { p: 'A', on: false, t: 3 }])]).toEqual(['B']);
    expect(running([{ q: 1, t: 0 }])).toBe(1);
    expect(running([{ q: 1, t: 0 }, { q: 1, t: 5, end: true }])).toBe(0);
  });
});

describe('efficacité', () => {
  it('comme le fichier du coach : Jimmy 11 pts, 3 reb, 1 PD, 3 BP, 5/10 tirs, 1/2 LF → 6', () => {
    expect(efficiency({ pts: 11, m2: 5, a2: 10, m3: 0, a3: 0, m1: 1, a1: 2, ro: 0, rd: 0, r: 3, pd: 1, in: 0, ct: 0, bp: 3 })).toBe(6);
  });
});

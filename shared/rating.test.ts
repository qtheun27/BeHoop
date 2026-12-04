import { describe, it, expect } from 'vitest';
import { rank, catKey, metricsOf, buildRefs, rate, RATING_MIN_GP } from './rating';

const L = (o: Partial<Record<string, number>> = {}) => ({ pts: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, ct: 0, bp: 0, m2: 0, a2: 0, m3: 0, a3: 0, ...o });

describe('notes sur 100', () => {
  it('rang réel : % de valeurs en dessous, égalités pour moitié', () => {
    expect(rank(5, [1, 2, 3, 4])).toBe(100);
    expect(rank(0, [1, 2, 3, 4])).toBe(0);
    expect(rank(2, [1, 2, 3, 4])).toBe(37.5);
  });
  it('catégories : âge + filles / garçons ; « PU8 D » est l’équipe D, pas des dames', () => {
    expect(catKey('PU14H A')).toBe('U14-G');
    expect(catKey('U14 Mixte A')).toBe('U14-G');
    expect(catKey('PU16D')).toBe('U16-F');
    expect(catKey('U16 Filles B')).toBe('U16-F');
    expect(catKey('PU8 D')).toBe('U8-G');
    expect(catKey('RU18H A')).toBe('U18-G');
    expect(catKey('Dames Seniors A')).toBe('SEN-F');
    expect(catKey('P2H B')).toBe('SEN-G');
    expect(catKey('BNXT League')).toBeNull();
  });
  it('pas de note avant 3 matchs ; adresse seulement avec assez de tirs', () => {
    expect(metricsOf(RATING_MIN_GP - 1, L({ pts: 10 }), L())).toBeNull();
    expect(metricsOf(3, L({ pts: 30 }), L({ m2: 2, a2: 4 }))?.adr).toBeUndefined();
    expect(metricsOf(3, L({ pts: 30 }), L({ m2: 5, a2: 10 }))?.adr).toBe(0.5);
  });
  it('le meilleur partout est en haut, le moins bon en bas ; les listes ne gardent aucun lien entre critères', () => {
    const list = Array.from({ length: 20 }, (_, i) => metricsOf(4, L({ pts: 4 * i, rd: 2 * i, pd: i, in: i, ct: i, bp: 40 - i * 2 }), L({ m2: i, a2: 20 }))!);
    const refs = buildRefs(list);
    expect(refs.n).toBe(20);
    expect(refs.m.pts).toEqual([...refs.m.pts!].sort((a, b) => a - b));
    expect(rate(list[19], refs).ovr).toBeGreaterThanOrEqual(95);
    expect(rate(list[0], refs).ovr).toBeLessThanOrEqual(5);
    expect(rate(list[0], refs).attrs.bp).toBeLessThan(10); // le plus de balles perdues
  });
});

import { describe, it, expect } from 'vitest';
import { catProfile, fedOf, mainSerie, thDefault } from '../../web/src/club/catProfile';
import { rulesFor } from '../../shared/rules/belgium';
import { TH0 } from '../../web/src/club/thresholds';
import { playerGames, playerInsights, teamInsights } from '../../web/src/club/insights';
import { type LiveStats, type StatEvent } from '../../web/src/lib/stats';

describe('profil de catégorie', () => {
  it('âge, filles, niveau et règles', () => {
    const u12 = catProfile('PU12', 'U12 Mixte B');
    expect(u12).toMatchObject({ age: 12, mini: true, threes: false, screens: 'none', shotClock: false, teamFouls: true, level: 'P' });
    expect(catProfile('PU10').teamFouls).toBe(false);
    const u14 = catProfile('RU14D', 'U14 Dames Gold A');
    expect(u14).toMatchObject({ age: 14, f: true, mini: false, threes: true, shotClock: true, level: 'gold' });
    expect(catProfile('PU16', 'U16 Hommes A Elite').level).toBe('elite');
    expect(catProfile('R1H').age).toBe(99);
    expect(catProfile(null)).toMatchObject({ age: null, threes: true, level: null });
  });
  it('seuils par défaut : plus bas chez les jeunes et en niveau fort, seniors inchangés par le niveau', () => {
    expect(thDefault()).toEqual(TH0);
    const u14p = thDefault('PU14'), u14g = thDefault('RU14', 'U14 Gold A'), u18 = thDefault('PU18');
    expect(u14p.p2[0]).toBeLessThan(u18.p2[0]);
    expect(u14g.p2[0]).toBe(u14p.p2[0] - 4);
    expect(thDefault('R1H').p2).toEqual(thDefault('P2H').p2);
  });
  it('série principale : la plus fréquente', () => {
    expect(mainSerie([{ sn: 'Coupe' }, { sn: 'U14 Gold A' }, { sn: 'U14 Gold A' }])).toBe('U14 Gold A');
    expect(mainSerie([])).toBe('');
  });
});

const roster = [{ k: 'a', n: '4', name: 'Léo' }, { k: 'b', n: '7', name: 'Noah' }, { k: 'c', n: '9', name: 'Tom' }, { k: 'd', n: '11', name: 'Adam' }];
let T = 0;
function sheet(id: number, plan: Record<string, Partial<Record<StatEvent['k'], number>>>): LiveStats {
  const ev: StatEvent[] = [];
  for (const [p, acts] of Object.entries(plan)) for (const [k, n] of Object.entries(acts)) for (let i = 0; i < n!; i++) ev.push({ p, k: k as StatEvent['k'], q: 1, t: T++ });
  return { gameId: id, teamId: 1, roster, ev, q: 4, keeper: '', keeperName: '', status: 'final', date: `2026-10-0${id}`, opp: `Adv ${id}` };
}
const keyOf = (p: { k: string }) => p.k, who = (k: string) => k;

describe('constats selon la catégorie', () => {
  // Joueur qui rate beaucoup à 2 et 3 points
  const s = [1, 2, 3, 4].map((i) => sheet(i, { a: { '2+': 2, '2-': 8, '3+': 1, '3-': 9, f: 2 }, b: { '2+': 1 }, c: { '2+': 1 }, d: { '2+': 1 } }));
  const notes = (x: { note: string }[]) => x.map((i) => i.note).join('\n');
  it('U14 : note sur les paniers à 3,05 m', () => {
    const p = catProfile('PU14');
    expect(notes(playerInsights(playerGames(s, 'a', keyOf), new Map(), 'a', thDefault('PU14'), p))).toMatch(/En U14 : paniers à 3,05 m/);
  });
  it('mini-basket : pas de constat à 3 points, pas de règle FIBA des fautes', () => {
    const p = catProfile('PU12');
    const pl = notes(playerInsights(playerGames(s, 'a', keyOf), new Map(), 'a', thDefault('PU12'), p));
    expect(pl).toMatch(/Mini-basket/);
    expect(pl).not.toMatch(/Tirs à 3/);
    expect(notes(teamInsights(s, { prof: p, keyOf, who }))).not.toMatch(/5e faute/);
  });
  it('niveau Gold : note sur les seuils', () => {
    expect(notes(teamInsights(s, { prof: catProfile('RU16', 'U16H Gold A'), keyOf, who }))).toMatch(/Niveau \{l\}/);
  });
});

describe('règles par fédération (textes 2026-2027)', () => {
  it('U14 : AWBB écran sur porteur, Flandre aucun écran sauf niveau national, ballon 5, pas de zone', () => {
    expect(rulesFor('AWBB', 14)).toMatchObject({ screens: 'ball', zone: false, ball: 5, rim: 3.05, threes: true });
    expect(rulesFor('VBL', 14)).toMatchObject({ screens: 'none', zone: false, traps: false, ball: 5 });
    expect(rulesFor('VBL', 14, true)?.screens).toBe('ball');
    expect(catProfile('U14 Jongens', 'U14 Nationaal 1A', 'VBL').screens).toBe('ball');
  });
  it('U12 : 3 points comptés à l\'AWBB, pas en Flandre ; U10 Flandre sans fautes d\'équipe', () => {
    expect(rulesFor('AWBB', 12)?.threes).toBe(true);
    expect(rulesFor('VBL', 12)).toMatchObject({ threes: false, teamFouls: true, shotClock: false });
    expect(rulesFor('VBL', 10)).toMatchObject({ format: '4c4', teamFouls: false, ftPts: 1 });
    expect(rulesFor('AWBB', 10)?.ftPts).toBe(2);
    expect(rulesFor('VBL', 8)?.ball).toBe(4);
  });
  it('U16 et plus : FIBA ; fédération d\'après l\'identifiant de l\'équipe', () => {
    expect(rulesFor('VBL', 16)).toMatchObject({ screens: 'all', zone: true, rim: 3.05 });
    expect(fedOf('1234')).toBe('AWBB');
    expect(fedOf(10_000_000_123)).toBe('VBL');
    expect(fedOf('')).toBe(null);
  });
  it('profil : U12 AWBB compte les 3 points, U12 Flandre non', () => {
    expect(catProfile('PU12', '', 'AWBB').threes).toBe(true);
    expect(catProfile('U12 Gemengd', '', 'VBL').threes).toBe(false);
  });
});

import { boxScore, points, pointValues, periodMode, periodResult } from '../../web/src/lib/stats';
describe('valeur des paniers selon la catégorie', () => {
  const ev = [{ p: 'a', k: '3+' as const, q: 1, t: 1 }, { p: 'a', k: '1+' as const, q: 1, t: 2 }, { p: 'a', k: '2+' as const, q: 1, t: 3 }];
  it('FIBA par défaut, minibasket flamand : tout panier à 2, 4c4 AWBB : lancer franc à 2', () => {
    expect(pointValues('PU14', 1234)).toBe(null);
    expect(pointValues('U12 Gemengd', 10_000_000_001)).toEqual({ three: 2 });
    expect(pointValues('U10 Gemengd', 10_000_000_001)).toEqual({ three: 2 });
    expect(pointValues('PU10', 1234)).toEqual({ ft: 2, three: 2 });
    expect(pointValues('PU12', 1234)).toBe(null);
    expect(points(ev)).toBe(6);
    expect(points(ev, { three: 2 })).toBe(5);
    expect(boxScore(ev, undefined, { ft: 2 }).tot.pts).toBe(7);
  });
});


describe('U9-U10 : résultat par période', () => {
  it('AWBB 8 périodes + concours, Flandre par quart-temps, rien au-dessus', () => {
    expect(periodMode('PU10', 1234)).toEqual({ n: 8, contest: true });
    expect(periodMode('U10 Gemengd', 10_000_000_001)).toEqual({ n: 4 });
    expect(periodMode('PU12', 1234)).toBe(null);
    expect(periodMode('U12 Gemengd', 10_000_000_001)).toBe(null);
  });
  it('3 / 2 / 1 par période, concours compris', () => {
    const ev = [{ p: 'a', k: '2+' as const, q: 1, t: 1 }, { p: 'a', k: '2+' as const, q: 2, t: 2 }];
    const r = periodResult({ ev, oq: [0, 2, 6], contest: 3 }, { n: 8, contest: true }, 3);
    expect(r.rows.map((x) => [x.pu, x.pt])).toEqual([[3, 1], [2, 2], [1, 3]]);
    expect([r.us, r.them]).toEqual([9, 7]);
  });
});

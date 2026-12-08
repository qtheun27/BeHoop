import { describe, it, expect } from 'vitest';
import { catProfile, mainSerie, thDefault } from '../../web/src/club/catProfile';
import { TH0 } from '../../web/src/club/thresholds';
import { playerGames, playerInsights, teamInsights } from '../../web/src/club/insights';
import { type LiveStats, type StatEvent } from '../../web/src/lib/stats';

describe('profil de catégorie', () => {
  it('âge, filles, niveau et règles', () => {
    const u12 = catProfile('PU12', 'U12 Mixte B');
    expect(u12).toMatchObject({ age: 12, mini: true, threes: false, screens: false, shotClock: false, teamFouls: true, level: 'P' });
    expect(catProfile('PU10').teamFouls).toBe(false);
    const u14 = catProfile('RU14D', 'U14 Dames Gold A');
    expect(u14).toMatchObject({ age: 14, f: true, mini: false, threes: true, screens: true, shotClock: true, level: 'gold' });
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
    expect(notes(playerInsights(playerGames(s, 'a', keyOf), new Map(), 'a', thDefault('PU14'), p))).toMatch(/U14, passage aux paniers de 3,05 m/);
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

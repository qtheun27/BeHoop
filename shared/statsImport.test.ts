import { describe, it, expect } from 'vitest';
import { interpret, cleanTeams, pickTeam, mergeRoster, firstName, rowPoints } from './statsImport';

describe('Import feuille officielle', () => {
  it('colonnes en points (feuille numérique AWBB) : +2 = 4 → deux paniers', () => {
    expect(interpret(11, 1, 4, 6)).toEqual({ ft: 1, m2: 2, m3: 2, ok: true });
  });
  it('colonnes en nombres de paniers (feuille papier)', () => {
    expect(interpret(11, 1, 2, 2)).toEqual({ ft: 1, m2: 2, m3: 2, ok: true });
  });
  it('total incohérent : signalé à vérifier', () => {
    expect(interpret(20, 1, 4, 6).ok).toBe(false);
    expect(interpret(null, 0, 4, 0)).toEqual({ ft: 0, m2: 2, m3: 0, ok: false });
  });
  it('prénom seulement, jamais le nom', () => {
    expect(firstName('LÉO dupont')).toBe('Léo');
    expect(firstName(42)).toBe('42');
    expect(firstName(undefined)).toBe('');
  });
  it('nettoyage : valeurs illisibles, bornes, lignes vides retirées', () => {
    const t = cleanTeams({ teams: [{ name: 'Royal Blaregnies BC', score: 47, quarters: [12, 10, 12, 13], players: [
      { n: 7, first: 'Noah', starter: true, pts: 10, c1: 2, c2: 8, c3: 0, fouls: 3 }, { n: '', first: '' }, { n: '12', first: 'Tom', pts: null, c1: null, c2: 2, c3: 'x', fouls: 9 },
    ] }, { name: 'Union Mons-Hainaut', score: 97 }, { name: 'trop' }] });
    expect(t).toHaveLength(2);
    expect(t[0].rows).toHaveLength(2);
    expect(t[0].rows[0]).toEqual({ n: '7', first: 'Noah', starter: true, pts: 10, ft: 2, m2: 4, m3: 0, f: 3, ok: true });
    expect(t[0].rows[1]).toMatchObject({ n: '12', first: 'Tom', pts: null, ok: false, f: 6 });
    expect(rowPoints(t[0].rows[0])).toBe(10);
    expect(cleanTeams(null)).toEqual([]);
  });
  it('choix de notre équipe par le nom', () => {
    const teams = cleanTeams({ teams: [{ name: 'Royal Blaregnies BC' }, { name: 'Union Mons-Hainaut' }] });
    expect(pickTeam(teams, 'Union Mons Hainaut B', 'R. Blaregnies')).toBe(1);
    expect(pickTeam(teams, 'Blaregnies', 'Mons')).toBe(0);
  });
  it('fusion avec l’effectif : numéro retrouvé, clé et comptes gardés', () => {
    const roster = [{ k: 'a', n: '7', name: 'Noé', uids: ['u1'] }];
    const rows = cleanTeams({ teams: [{ players: [{ n: '7', first: 'Noah', pts: 2, c2: 2 }, { n: '9', first: 'Tom', pts: 0 }] }] })[0].rows;
    const m = mergeRoster(roster, rows, (i) => `new${i}`);
    expect(m.keys).toEqual(['a', 'new1']);
    expect(m.roster[0]).toEqual({ k: 'a', n: '7', name: 'Noé', uids: ['u1'] });
    expect(m.roster[1]).toEqual({ k: 'new1', n: '9', name: 'Tom' });
  });
});

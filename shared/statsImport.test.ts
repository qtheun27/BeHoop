import { describe, it, expect } from 'vitest';
import { interpret, cleanTeams, pickTeam, mergeRoster, firstName, rowPoints, rowEvents, replacedKinds, mergeByName, cleanSeason, matchGame } from './statsImport';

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
    expect(t[0].rows[0]).toMatchObject({ n: '7', first: 'Noah', starter: true, pts: 10, ft: 2, m2: 4, m3: 0, a1: null, a2: null, a3: null, f: 3, ok: true });
    expect(t[0].has).toMatchObject({ att: false, reb: false, f: true });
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
  it('feuille complète (tableur / scouting) : réussis, tentés, rebonds, passes…', () => {
    const [tm] = cleanTeams({ teams: [{ name: 'Nous', players: [
      { n: '5', first: 'Emma', pts: 12, m1: 2, a1: 4, m2: 2, a2: 6, m3: 2, a3: 5, ro: 1, rd: 3, pd: 4, in: 2, bp: 3, ct: 0, fouls: 2 },
      { n: '8', first: 'Lou', pts: 4, m2: 2, a2: null, reb: 6, fouls: 1 },
      { n: '9', first: 'Mia', pts: 2, m2: 1, a2: 0 },
    ] }] });
    expect(tm.has).toEqual({ att: true, reb: true, pd: true, in: true, bp: true, ct: true, f: true });
    expect(tm.rows[0]).toMatchObject({ ft: 2, a1: 4, m2: 2, a2: 6, m3: 2, a3: 5, ro: 1, rd: 3, r: 0, pd: 4, ok: true });
    expect(tm.rows[1]).toMatchObject({ m2: 2, a2: 2, r: 6, ro: 0, ok: true }); // tentatives absentes pour lui : aucun raté
    expect(tm.rows[2].ok).toBe(false); // 1 réussi pour 0 tenté : à corriger
    const ev = rowEvents(tm.rows[0], 'p5');
    const n = (k: string) => ev.filter((e) => e.k === k).length;
    expect([n('2+'), n('2-'), n('3+'), n('3-'), n('1+'), n('1-'), n('ro'), n('rd'), n('pd'), n('in'), n('bp'), n('f')]).toEqual([2, 4, 2, 3, 2, 2, 1, 3, 4, 2, 3, 2]);
    expect(rowEvents(tm.rows[1], 'p8').filter((e) => e.k === 'r')).toHaveLength(6);
    expect(replacedKinds(tm.has)).toEqual(['1+', '2+', '3+', '1-', '2-', '3-', 'ro', 'rd', 'r', 'pd', 'in', 'bp', 'ct', 'f']);
  });
  it('feuille officielle : seuls points et fautes sont remplacés', () => {
    const [tm] = cleanTeams({ teams: [{ players: [{ n: '4', first: 'Léo', pts: 5, c1: 1, c2: 4, c3: 0, fouls: 2 }] }] });
    expect(replacedKinds(tm.has)).toEqual(['1+', '2+', '3+', 'f']);
  });
});

describe('homonymes sur une feuille importée', () => {
  it('prénom seul, sauf deux prénoms identiques : initiale du nom (lettres suivantes si même initiale)', () => {
    const rows = cleanTeams({ teams: [{ players: [{ n: '4', first: 'Hugo', li: 'Dup', pts: 0 }, { n: '5', first: 'Hugo', li: 'Mar', pts: 0 }, { n: '6', first: 'Léa', li: 'Dur', pts: 0 },
      { n: '7', first: 'Tom Durand', pts: 0 }, { n: '8', first: 'Tom Dupont', pts: 0 }] }] })[0].rows;
    expect(rows.map((r) => r.first)).toEqual(['Hugo D.', 'Hugo M.', 'Léa', 'Tom Dur', 'Tom Dup']);
  });
});

describe('import de plusieurs matchs', () => {
  const cal = [
    { id: 1, d: '2026-11-29', opp: 'JS Cuesmes', us: 65, them: 75 },
    { id: 2, d: '2026-11-22', opp: 'CB Royale-Fraternité', us: 50, them: 40 },
    { id: 3, d: '2026-11-15', opp: 'JS Fermoba Péruwelz', us: 30, them: 60 },
  ];
  it('retrouve le match du calendrier : date, date proche + adversaire, adversaire + score ; sinon rien', () => {
    expect(matchGame({ date: '2026-11-29', opp: 'Cuesmes', us: null, them: null }, cal)?.id).toBe(1);
    expect(matchGame({ date: '2026-11-14', opp: 'Fermoba Péruwelz', us: null, them: null }, cal)?.id).toBe(3);
    expect(matchGame({ date: '', opp: 'Royale Fraternité', us: 50, them: 40 }, cal)?.id).toBe(2);
    expect(matchGame({ date: '2026-10-01', opp: 'Amical Mons', us: 40, them: 40 }, cal)).toBeNull();
  });
  it('colonne PTS prioritaire sur les tirs réussis quand le fichier se contredit (Cyril : 10 pts, 6 tirs notés)', () => {
    const [g] = cleanSeason({ games: [{ date: '2026-11-01', players: [{ first: 'Cyril', pts: 10, m2: 6, a2: 14, m1: 0, a1: 0 }, { first: 'Léa', pts: 5, m2: 1, a2: 3, m1: 0, a1: 3, m3: 0 }] }] });
    expect(g.team.rows.map((r) => [r.m2, r.ft, rowPoints(r), r.ok])).toEqual([[5, 0, 10, true], [1, 3, 5, true]]);
    // la correction est signalée (pour le coach) : 6 paniers notés = 12 pts, gardé 10 pts → 5 paniers
    expect(g.team.rows[0].fix).toEqual({ calc: 12, k: 'm2', was: 6, now: 5 });
    expect(g.team.rows[1].fix).toEqual({ calc: 2, k: 'ft', was: 0, now: 3 });
  });
  it('date fausse de plusieurs semaines : retrouvé par l’adversaire (seul match contre lui, ou le plus proche)', () => {
    expect(matchGame({ date: '2026-12-27', opp: 'Cuesmes', us: null, them: null }, cal)?.id).toBe(1);
    const two = [...cal, { id: 4, d: '2027-02-07', opp: 'JS Cuesmes', us: null, them: null }];
    expect(matchGame({ date: '2026-12-02', opp: 'Cuesmes', us: null, them: null }, two)?.id).toBe(1);
    expect(matchGame({ date: '2026-12-27', opp: 'Cuesmes', us: null, them: null }, two)).toBeNull();
  });
  it('lignes de chaque match nettoyées ; un joueur garde la même clé d’un match à l’autre (par le nom)', () => {
    const s = cleanSeason({ games: [{ date: '2026-11-29', opp: 'JS Cuesmes', us: 65, players: [{ n: '4', first: 'Hugo', pts: 4, m2: 2 }, { first: 'Henri', pts: 0 }] },
      { date: 'hier', players: [{ n: '9', first: 'hugo', pts: 2, m2: 1 }] }, { date: '2026-11-01', players: [] }] });
    expect(s).toHaveLength(2);
    expect(s[1].date).toBe('');
    const a = mergeByName([] as { k: string; n: string; name: string }[], s[0].team.rows, (i) => `a${i}`), b = mergeByName(a.roster, s[1].team.rows, (i) => `b${i}`);
    expect(b.keys).toEqual(['a0']);
    expect(b.roster.map((p) => p.name)).toEqual(['Hugo', 'Henri']);
  });
});

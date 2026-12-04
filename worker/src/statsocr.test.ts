import { describe, it, expect } from 'vitest';
import { parseStatSheet, STATS_PROMPT } from './index';

describe('Lecture de la feuille officielle', () => {
  it('JSON extrait même entouré de texte ; deux équipes au plus', () => {
    expect(parseStatSheet('Voici :\n{"teams":[{"name":"A"},{"name":"B"},{"name":"C"}]}\nfin')).toEqual({ teams: [{ name: 'A' }, { name: 'B' }] });
    expect(parseStatSheet('null')).toBeNull();
    expect(parseStatSheet('{"x":1}')).toBeNull();
    expect(parseStatSheet('{oops')).toBeNull();
  });
  it('ne demande jamais le nom de famille', () => {
    expect(STATS_PROMPT).toMatch(/PRÉNOM seulement \(jamais le nom de famille/);
    expect(STATS_PROMPT).not.toMatch(/"last"/);
  });
});

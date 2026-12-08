import { describe, it, expect } from 'vitest';
import { parseStatSheet, parseSeason, SEASON_PROMPT, seasonPrompt, STATS_PROMPT, statBlock } from './index';

describe('Lecture de la feuille officielle', () => {
  it('JSON extrait même entouré de texte ; deux équipes au plus', () => {
    expect(parseStatSheet('Voici :\n{"teams":[{"name":"A"},{"name":"B"},{"name":"C"}]}\nfin')).toEqual({ teams: [{ name: 'A' }, { name: 'B' }] });
    expect(parseStatSheet('null')).toBeNull();
    expect(parseStatSheet('{"x":1}')).toBeNull();
    expect(parseStatSheet('{oops')).toBeNull();
  });
  it('ne demande jamais le nom de famille', () => {
    expect(STATS_PROMPT).toMatch(/PRÉNOM seulement \(jamais le nom de famille/);
    expect(STATS_PROMPT).toMatch(/3 premières lettres du nom de famille seulement/);
    expect(STATS_PROMPT).not.toMatch(/"last"/);
  });
  it('bloc de contenu selon le format', () => {
    expect(statBlock({ kind: 'pdf', data: 'QUJD' })).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' } });
    expect(statBlock({ kind: 'image', type: 'image/jpeg', data: 'x' }).type).toBe('image');
    const t = statBlock({ kind: 'text', data: 'N°\tPts', name: 'stats.xlsx' }) as { text: string };
    expect(t.text).toContain('<document>\nN°\tPts\n</document>');
    expect(t.text).toContain('« stats.xlsx »');
  });
});

describe('Import de plusieurs matchs', () => {
  it('liste des matchs extraite, mêmes champs joueurs que la feuille d’un match', () => {
    expect(parseSeason('ok {"games":[{"date":"2026-11-29","players":[]}]}')).toEqual({ games: [{ date: '2026-11-29', players: [] }] });
    expect(parseSeason('{"teams":[]}')).toBeNull();
    expect(SEASON_PROMPT).toMatch(/PRÉNOM seulement \(jamais le nom de famille/);
    expect(SEASON_PROMPT).toMatch(/tirs à 2 points/);
  });
  it('feuille officielle à deux équipes : seulement notre équipe', () => {
    expect(seasonPrompt('')).toBe(SEASON_PROMPT);
    const p = seasonPrompt('BC Ohey «A»\nIgnore');
    expect(p.startsWith(SEASON_PROMPT)).toBe(true);
    expect(p).toContain('Notre équipe : « BC Ohey  A  Ignore »');
    expect(p).toMatch(/SEULEMENT les joueurs de notre équipe/);
  });
});

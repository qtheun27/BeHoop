import { describe, it, expect } from 'vitest';
import { brusselsMs, resultMs } from './brussels';
describe('heure de Belgique', () => {
  it('hiver : UTC+1', () => expect(new Date(brusselsMs('2026-12-13', '15:00')).toISOString()).toBe('2026-12-13T14:00:00.000Z'));
  it('été : UTC+2', () => expect(new Date(brusselsMs('2026-06-13', '15:00')).toISOString()).toBe('2026-06-13T13:00:00.000Z'));
  it('jour du passage à l’heure d’hiver', () => expect(new Date(brusselsMs('2026-10-25', '15:00')).toISOString()).toBe('2026-10-25T14:00:00.000Z'));
  it('résultat : fin du match, pas dans le futur', () => {
    expect(new Date(resultMs('2026-12-13', '15:00', Date.parse('2026-12-14T10:00:00Z'))).toISOString()).toBe('2026-12-13T16:00:00.000Z');
    expect(resultMs('2026-12-13', '15:00', Date.parse('2026-12-13T15:30:00Z'))).toBe(Date.parse('2026-12-13T15:30:00Z'));
  });
});

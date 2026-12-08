import { describe, it, expect } from 'vitest';
import { cleanAssist, assistSystem, rulesText, assistAllowed } from './assist';

describe('Assist', () => {
  it('refuse un mode inconnu ou une conversation qui ne finit pas par une question', () => {
    expect(cleanAssist({ mode: 'x', messages: [{ role: 'user', content: 'a' }] })).toBeNull();
    expect(cleanAssist({ mode: 'club', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] })).toBeNull();
    expect(cleanAssist({ mode: 'club', messages: [] })).toBeNull();
  });
  it('garde les 12 derniers messages, coupe les textes et commence par la personne', () => {
    const msgs = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(3000) }));
    msgs.push({ role: 'user', content: 'dernière' });
    const a = cleanAssist({ mode: 'coach', teamId: '51656', messages: msgs, context: 'c'.repeat(20000), lang: 'nl' })!;
    expect(a.messages.length).toBeLessThanOrEqual(12);
    expect(a.messages[0]!.role).toBe('user');
    expect(a.messages.at(-1)!.content).toBe('dernière');
    expect(a.messages.every((m) => m.content.length <= 2000)).toBe(true);
    expect(a.context.length).toBe(10000);
    expect(a.lang).toBe('nl');
  });
  it('consignes : langue, interdiction d’inventer, règles officielles et contexte', () => {
    const s = assistSystem('camp', 'en', 'Enfant : Léo', '2026-12-08');
    expect(s).toContain('anglais');
    expect(s).toContain('N\'invente jamais');
    expect(s).toContain('Enfant : Léo');
    expect(rulesText()).toContain('AWBB U12 : 5c5');
  });
  it('fermé à tous sauf le super admin tant que la politique n’est pas publiée', async () => {
    const fs = { get: async () => ({ role: 'club_admin', club_id: '1', admin_club_ids: ['1'] }) } as any;
    expect(await assistAllowed(fs, 'u', true, 'club', '', '')).toBe(true);
    expect(await assistAllowed(fs, 'u', false, 'club', '', '')).toBe(false);
  });
});

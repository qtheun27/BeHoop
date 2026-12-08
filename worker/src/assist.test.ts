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
  it('outils : garde les échanges de la question en cours, compte les tours, refuse un outil inconnu', () => {
    const msgs = [{ role: 'user', content: 'Classement ?' },
      { role: 'assistant', content: [{ type: 'text', text: 'Je regarde.' }, { type: 'tool_use', id: 't1', name: 'competitions_equipe', input: { team_id: 51656 } }, { type: 'tool_use', id: 't2', name: 'supprimer', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x'.repeat(20000) }] }];
    const a = cleanAssist({ mode: 'coach', teamId: '51656', messages: msgs })!;
    expect(a.rounds).toBe(1);
    expect((a.messages[1]!.content as any[]).map((b) => b.name ?? b.type)).toEqual(['text', 'competitions_equipe']);
    expect((a.messages[2]!.content as any[])[0].content.length).toBe(12000);
    expect(cleanAssist({ mode: 'coach', messages: [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a' }] }] })).toBeNull();
    expect(assistSystem('coach', 'fr', '', '2026-12-08')).toContain('competitions_equipe');
    expect(assistSystem('camp', 'fr', '', '2026-12-08')).not.toContain('competitions_equipe');
  });
  it('consignes : langue, interdiction d’inventer, règles officielles et contexte', () => {
    const s = assistSystem('camp', 'en', 'Enfant : Léo', '2026-12-08');
    expect(s).toContain('anglais');
    expect(s).toContain('N\'invente jamais');
    expect(s).toContain('Enfant : Léo');
    expect(rulesText()).toContain('AWBB U12 : 5c5');
  });
  it('assistant club : admin de club oui, coach seul non ; Hoop Camp : seulement le parent de l’enfant', async () => {
    const admin = { get: async () => ({ role: 'club_admin', club_id: '1', admin_club_ids: ['1'] }) } as any;
    const coach = { get: async (p: string) => (p.startsWith('users/') ? { role: 'coach', club_id: '1', team_ids: ['7'] } : p === 'players/k1' ? { parent_uids: ['par'] } : { club_id: '1' }) } as any;
    expect(await assistAllowed(admin, 'u', false, 'club', '', '')).toBe(true);
    expect(await assistAllowed(coach, 'u', false, 'club', '', '')).toBe(false);
    expect(await assistAllowed(coach, 'u', false, 'coach', '7', '')).toBe(true);
    expect(await assistAllowed(coach, 'u', false, 'coach', '8', '')).toBe(false);
    expect(await assistAllowed(coach, 'par', false, 'camp', '', 'k1')).toBe(true);
    expect(await assistAllowed(coach, 'u', false, 'camp', '', 'k1')).toBe(false);
  });
});

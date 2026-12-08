import { describe, it, expect } from 'vitest';
import { suspicious } from './club';

const teams = new Map([['t1', 'c1'], ['t2', 'c1'], ['x9', 'c2']]);
describe('droits suspects (console super admin)', () => {
  it('compte normal : rien', () => {
    expect(suspicious({ role: 'coach', club_id: 'c1', team_ids: ['t1'], coach_team_ids: ['t1'], club_ids: ['c1'], admin_club_ids: [] }, teams)).toEqual([]);
    expect(suspicious({ role: 'parent', club_id: 'c1' }, teams)).toEqual([]);
  });
  it('droits cachés plus larges que les espaces visibles', () => {
    const a = suspicious({ role: 'parent', club_id: 'c1', coach_team_ids: ['x9'], admin_club_ids: ['c2'], club_ids: ['c1', 'c2'] }, teams).map((x) => x.code);
    expect(a).toEqual(['hidden_coach', 'hidden_admin', 'hidden_club']);
  });
  it('équipe d’un autre club', () => {
    expect(suspicious({ role: 'coach', club_id: 'c1', team_ids: ['t1', 'x9'] }, teams)).toEqual([{ code: 'foreign_team', detail: 'x9 (club c2) → c1' }]);
  });
  it('rôle super admin, sauf le vrai super admin', () => {
    expect(suspicious({ role: 'super_admin', club_id: 'c1' }, teams).map((x) => x.code)).toEqual(['super_role']);
    expect(suspicious({ role: 'super_admin', club_id: 'c1' }, teams, true)).toEqual([]);
  });
});

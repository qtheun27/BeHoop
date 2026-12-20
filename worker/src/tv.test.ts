import { describe, it, expect } from 'vitest';
import { tvCanShow } from './tv';

const ready = { status: 'ready', hls: { masterKey: 'videos/public/x/master.m3u8' } };
describe('BeHoop TV : vidéos montrées', () => {
  it('foyer : publique, la sienne, ou une Équipe 🔒 visible par le compte', () => {
    const c = { mode: 'foyer' as const, uid: 'u1', teams: [10] };
    expect(tvCanShow({ ...ready, visibility: 'public' }, c)).toBe(true);
    expect(tvCanShow({ ...ready, visibility: 'team', teamIdPrivate: 10 }, c)).toBe(true);
    expect(tvCanShow({ ...ready, visibility: 'team', teamIdPrivate: 11 }, c)).toBe(false);
    expect(tvCanShow({ ...ready, visibility: 'team', teamIdPrivate: 11, authorUid: 'u1' }, c)).toBe(true);
  });
  it('jamais une vidéo pas prête ou retirée du fil', () => {
    const c = { mode: 'foyer' as const, uid: 'u1', teams: [] };
    expect(tvCanShow({ visibility: 'public', status: 'rendering' }, c)).toBe(false);
    expect(tvCanShow({ ...ready, visibility: 'public', inFeed: false }, c)).toBe(false);
  });
  it('club : Seniors du club ; Jeunes seulement avec l’accord des parents de la saison', () => {
    const ok = new Set(['20_2026-2027']);
    const c = { mode: 'club' as const, clubTeams: [10, 20, 30], consent: (t: number, s: string) => ok.has(`${t}_${s}`) };
    expect(tvCanShow({ ...ready, visibility: 'public', teamIds: [10, 99] }, c)).toBe(true);
    expect(tvCanShow({ ...ready, visibility: 'public', teamIds: [98, 99] }, c)).toBe(false);
    expect(tvCanShow({ ...ready, visibility: 'team', teamIdPrivate: 20, teamIds: [20, 99], settings: { date: '2026-11-14' } }, c)).toBe(true);
    expect(tvCanShow({ ...ready, visibility: 'team', teamIdPrivate: 20, teamIds: [20, 99], settings: { date: '2026-03-14' } }, c)).toBe(false);
    expect(tvCanShow({ ...ready, visibility: 'team', teamIdPrivate: 30, teamIds: [30, 99], settings: { date: '2026-11-14' } }, c)).toBe(false);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { clubApi } from '../src/club';

/** Firestore en mémoire (chemins complets) : get, set (fusion), delete, query (EQUAL, ARRAY_CONTAINS ; sous-collections) */
function memFs(init: Record<string, any>) {
  const db = new Map<string, any>(Object.entries(init));
  const coll = (p: string) => p.split('/').slice(-2)[0];
  return {
    db,
    get: async (p: string) => (db.has(p) ? { ...db.get(p) } : null),
    set: async (p: string, d: any, merge = true) => { db.set(p, merge ? { ...(db.get(p) ?? {}), ...d } : { ...d }); },
    delete: async (p: string) => { db.delete(p); },
    increment: async () => {},
    query: async (c: string, where: [string, string, any][], o: { allDescendants?: boolean } = {}) =>
      [...db.entries()].filter(([p]) => (o.allDescendants ? coll(p) === c : p.split('/').length === 2 && p.startsWith(`${c}/`)))
        .filter(([, d]) => where.every(([f, op, v]) => (op === 'EQUAL' ? d[f] === v : op === 'ARRAY_CONTAINS' ? (d[f] ?? []).includes(v) : false)))
        .map(([p, d]) => ({ ...d, _path: p })),
  };
}
const call = (fs: any, path: string, uid: string, body: any = {}, isAdmin = false) =>
  clubApi(path, { fs, env: { SITE_URL: 'https://site', FIREBASE_PROJECT_ID: 'p', FIREBASE_SERVICE_ACCOUNT: '' }, user: { uid } as any, profile: { displayName: 'Moi' }, isAdmin, body,
    json: (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s }) });
const m = (team: number, uid: string, x: any) => ({ [`teamMembers/${team}/members/${uid}`]: { uid, teamId: team, status: 'accepted', ...x } });

describe('rôles du club → équipes BeHoop, dans les deux sens', () => {
  it('ajoute les accès du rôle, retire ceux d’un rôle disparu, rétrograde un responsable injustifié, garde les membres sur demande', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ clubs: [] }))));
    const fs = memFs({
      'users/u1': { spaces: { '7~coach': { club_id: '7', role: 'coach', team_ids: ['100'] } } },
      ...m(100, 'u1', { role: 'membre', relation: 'autre' }),        // devient responsable (coach)
      ...m(200, 'u1', { role: 'responsable', relation: 'autre' }),   // ancien statut sans rôle : redevient membre
      ...m(300, 'u1', { role: 'membre', source: 'club', relation: 'joueur' }), // venait d'un rôle disparu : retiré
      ...m(400, 'u1', { role: 'membre', relation: 'parent' }),       // accepté sur demande : gardé
    });
    await call(fs, '/club/sync', 'u1');
    expect(fs.db.get('teamMembers/100/members/u1')).toMatchObject({ role: 'responsable', source: 'club' });
    expect(fs.db.get('teamMembers/200/members/u1')).toMatchObject({ role: 'membre' });
    expect(fs.db.has('teamMembers/300/members/u1')).toBe(false);
    expect(fs.db.get('teamMembers/400/members/u1')).toMatchObject({ role: 'membre' });
    vi.unstubAllGlobals();
  });

  it('retirer le rôle coach (super admin) retire l’accès responsable de l’équipe', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ clubs: [] }))));
    const fs = memFs({ 'users/u2': { spaces: { '7~coach': { club_id: '7', role: 'coach', team_ids: ['100'] } } }, 'teams/100': { coach_uids: ['u2'] } });
    await call(fs, '/club/sync', 'u2');
    expect(fs.db.get('teamMembers/100/members/u2')).toMatchObject({ role: 'responsable' });
    await call(fs, '/admin/set-role', 'admin', { uid: 'u2', club_id: '7', role: null, old_role: 'coach' }, true);
    expect(fs.db.has('teamMembers/100/members/u2')).toBe(false);
    vi.unstubAllGlobals();
  });

  it('remise en ordre : le super admin n’est responsable d’aucune équipe sans rôle de club, par lots', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ clubs: [] }))));
    const fs = memFs({ 'users/sa': { spaces: { '1~super_admin': { club_id: '1', role: 'super_admin' } } }, ...m(500, 'sa', { role: 'responsable' }),
      ...Object.assign({}, ...[1, 2, 3, 4].map((i) => m(600, `x${i}`, { role: 'responsable' }))) });
    let after: string | null = '', calls = 0;
    while (after != null) { after = (await (await call(fs, '/admin/clean-responsables', 'sa', { after }, true))!.json() as any).next; calls++; }
    expect(calls).toBe(2);
    expect(fs.db.get('teamMembers/500/members/sa')).toMatchObject({ role: 'membre' });
    for (const i of [1, 2, 3, 4]) expect(fs.db.get(`teamMembers/600/members/x${i}`)).toMatchObject({ role: 'membre' });
    vi.unstubAllGlobals();
  });

  it('liste des équipes du club indisponible : on n’enlève rien à un admin du club', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    const fs = memFs({ 'users/a': { spaces: { '7~club_admin': { club_id: '7', role: 'club_admin' } } }, ...m(100, 'a', { role: 'responsable', source: 'club' }) });
    await call(fs, '/club/sync', 'a');
    expect(fs.db.get('teamMembers/100/members/a')).toMatchObject({ role: 'responsable' });
    vi.unstubAllGlobals();
  });
});

describe('Résumés multi-rôle (lus par les règles Firestore)', () => {
  it('équipes coachées et clubs administrés de tous les espaces', async () => {
    const { summary } = await import('../src/club');
    expect(summary({
      'c1~parent': { club_id: 'c1', role: 'parent' }, 'c1~coach': { club_id: 'c1', role: 'coach', team_ids: ['t2', 't3'] },
      'c2~coach': { club_id: 'c2', role: 'coach', team_ids: ['t9'] }, 'c4~club_admin': { club_id: 'c4', role: 'club_admin' }, 'c5~player': { club_id: 'c5', role: 'player' },
    })).toEqual({ club_ids: ['c1', 'c2', 'c4', 'c5'], coach_team_ids: ['t2', 't3', 't9'], admin_club_ids: ['c4'] });
  });
});

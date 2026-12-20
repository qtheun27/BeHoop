// BeHoop TV (behoop.be/tv) : une télévision affiche un code, qu'une personne connectée confirme dans l'appli.
// - mode « foyer » : la TV voit ce que voit le compte (ses équipes, les vidéos de son club), en lecture seule ;
// - mode « club » (écran de la salle, posé par un responsable d'équipe du club) : résultats, calendrier, classements
//   (données publiques, lues par la page) et vidéos du club : Seniors, et Jeunes seulement avec l'accord des parents
//   confirmé pour la saison et sans refus d'un parent de l'équipe.
// La TV n'a pas de compte Firebase : elle s'identifie par « identifiant.secret » (seule l'empreinte du secret est stockée).
// Déconnexion depuis le profil à tout moment ; TV inutilisée 90 jours → déconnectée automatiquement.
import type { Firestore } from './firestore';
import type { FirebaseUser } from './google';
import { kidCode, newCode } from './kids';
import { signCookie } from './access';
import { seasonOf } from '../../shared/ytBehoop';
import { spacesOf } from './club';

export const TV_PAIR_TTL = 10 * 60 * 1000;
export const TV_IDLE = 90 * 86400e3;
const COOKIE_TTL = 6 * 3600;
const MAX_DEVICES = 10;

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const rand = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const DEV_ID = /^tv_[a-f0-9]{24}$/;

export interface TvVideo { id: string; youth: boolean; teamIds: number[]; teamId: number | null; teamIdPrivate: number | null; authorUid: string; date: string }
/** Vidéo montrée sur la TV : foyer = ce que le compte peut lire ; club = Seniors, Jeunes seulement si l'équipe a l'accord des parents */
export function tvCanShow(v: any, c: { mode: 'foyer'; uid: string; teams: number[] } | { mode: 'club'; clubTeams: number[]; consent: (teamId: number, season: string) => boolean }): boolean {
  if (!v || v.status !== 'ready' || !v.hls?.masterKey || v.inFeed === false) return false;
  if (c.mode === 'foyer') return v.visibility === 'public' || v.authorUid === c.uid || (v.teamIdPrivate != null && c.teams.includes(Number(v.teamIdPrivate)));
  const ids = [v.teamId, ...(v.teamIds ?? [])].map(Number);
  if (!ids.some((t) => c.clubTeams.includes(t))) return false;
  if (v.visibility === 'public') return true;
  const t = Number(v.teamIdPrivate);
  return c.clubTeams.includes(t) && c.consent(t, seasonOf(String(v.settings?.date ?? '')));
}
const dateOf = (v: any) => String(v.settings?.date ?? '') || new Date(Number(v.createdAt) || 0).toISOString().slice(0, 10);

interface Deps {
  fs: Firestore; env: { MEDIA_COOKIE_SECRET: string };
  json: (d: unknown, status?: number, headers?: Record<string, string>) => Response; fail: (m: string, status?: number) => Response;
  teamConsent: (fs: Firestore, teamId: number, season: string) => Promise<{ by: string } | null>;
}

const memberTeams = async (fs: Firestore, uid: string) => (await fs.query('members', [['uid', 'EQUAL', uid], ['status', 'EQUAL', 'accepted']], { allDescendants: true }));
const teamsOfClub = async (fs: Firestore, clubId: number | string) =>
  (await fs.query('teamInfo', [['clubId', 'EQUAL', clubId]], { limit: 200 }).catch(() => [] as any[]))
    .map((d: any) => Number(d.awbbId ?? String(d._path).split('/').pop())).filter((n) => Number.isInteger(n) && n > 0);

/** Limite d'essais par empreinte (adresse IP salée ou compte), par heure */
async function tries(fs: Firestore, secret: string, who: string, max: number) {
  const h = (await sha(`${secret}|tv|${who}`)).slice(0, 24), hour = new Date().toISOString().slice(0, 13).replace(/\D/g, '');
  const path = `tvTries/${h}_${hour}`, n = Number((await fs.get<any>(path).catch(() => null))?.n ?? 0);
  return { over: n >= max, add: () => fs.set(path, { n: n + 1, at: new Date() } as any, false).catch(() => {}) };
}

/** Routes sans compte (la TV) : /tv/code, /tv/poll, /tv/feed */
export async function tvPublic(req: Request, path: string, d: Deps): Promise<Response> {
  const { fs, env, json, fail } = d;
  const body: any = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const ip = req.headers.get('CF-Connecting-IP') ?? '?';

  if (path === '/tv/code') {
    const t = await tries(fs, env.MEDIA_COOKIE_SECRET, `code|${ip}`, 30);
    if (t.over) return fail('Trop de codes demandés. Réessaie dans une heure.', 429);
    await t.add();
    const secret = rand(24), hash = await sha(secret);
    for (let i = 0; i < 4; i++) {
      const code = newCode();
      if (await fs.get(`tvPair/${code}`)) continue;
      await fs.set(`tvPair/${code}`, { hash, exp: Date.now() + TV_PAIR_TTL, at: new Date() } as any, false);
      return json({ code, secret, ttl: TV_PAIR_TTL });
    }
    return fail('Réessaie', 503);
  }

  if (path === '/tv/poll') {
    const code = kidCode(String(body.code ?? '')), secret = String(body.secret ?? '');
    if (!code || !/^[a-f0-9]{48}$/.test(secret)) return fail('Code invalide');
    const p = await fs.get<any>(`tvPair/${code}`);
    if (!p || p.hash !== await sha(secret)) return json({ expired: true });
    if (p.deviceId) { await fs.delete(`tvPair/${code}`).catch(() => {}); return json({ device: `${p.deviceId}.${secret}` }); }
    if (Number(p.exp) < Date.now()) { await fs.delete(`tvPair/${code}`).catch(() => {}); return json({ expired: true }); }
    return json({ waiting: true });
  }

  if (path === '/tv/feed') {
    const [id, secret] = (req.headers.get('Authorization') ?? '').replace(/^TV /, '').split('.');
    if (!DEV_ID.test(id ?? '') || !/^[a-f0-9]{48}$/.test(secret ?? '')) return fail('TV déconnectée', 401);
    const dev = await fs.get<any>(`tvDevices/${id}`);
    if (!dev || dev.hash !== await sha(secret)) return fail('TV déconnectée', 401);
    if (Date.now() - Number(dev.lastUsed ?? 0) > TV_IDLE) { await fs.delete(`tvDevices/${id}`).catch(() => {}); return fail('TV déconnectée', 401); }
    if (Date.now() - Number(dev.lastUsed ?? 0) > 3600e3) await fs.set(`tvDevices/${id}`, { lastUsed: Date.now() } as any).catch(() => {});
    const owner = await fs.get<any>(`profiles/${dev.uid}`);
    if (!owner || owner.banned) return fail('TV déconnectée', 401);

    let shown: number[] = [], cookieTeams: number[] = [], cand: any[] = [], clubId: number | null = null;
    const byTeams = async (teams: number[]) => {
      const out: any[] = [];
      for (let i = 0; i < teams.length; i += 30) out.push(...await fs.query('matchVideos', [['teamIds', 'ARRAY_CONTAINS_ANY', teams.slice(i, i + 30)]], { limit: 300 }).catch(() => [] as any[]));
      return out;
    };
    // Accord des parents (écran du club) : une lecture par équipe Jeunes et par saison
    const memo = new Map<string, boolean>();
    const consent = async (team: number, season: string) => {
      const k = `${team}_${season}`;
      if (!memo.has(k)) memo.set(k, !!(await d.teamConsent(fs, team, season)));
      return memo.get(k)!;
    };
    let club: number[] = [], mineT: number[] = [], ms: any[] = [];
    if (dev.mode === 'club') {
      clubId = Number(dev.clubId);
      club = await teamsOfClub(fs, dev.clubId);
      shown = club;
      const all = await byTeams(club);
      for (const v of all) if (v.visibility === 'team' && v.status === 'ready' && club.includes(Number(v.teamIdPrivate))) await consent(Number(v.teamIdPrivate), seasonOf(String(v.settings?.date ?? '')));
      const ctx = { mode: 'club' as const, clubTeams: club, consent: (t: number, s: string) => memo.get(`${t}_${s}`) === true };
      cand = all.filter((v) => tvCanShow(v, ctx));
      cookieTeams = [...new Set(cand.filter((v) => v.visibility === 'team').map((v) => Number(v.teamIdPrivate)))];
    } else {
      ms = await memberTeams(fs, dev.uid);
      const mine = mineT = [...new Set(ms.map((m: any) => Number(m.teamId)))].filter((n) => Number.isInteger(n) && n > 0);
      // Visibilité club (comme dans l'appli) : un membre accepté voit les vidéos de toutes les équipes de son club
      const infos: Map<string, any> = await fs.getMany(mine.map((t) => `teamInfo/${t}`)).catch(() => new Map());
      const clubs = [...infos.values()].map((x: any) => x?.clubId).filter((c) => c != null && c !== '');
      const clubT = (await Promise.all([...new Set(clubs)].slice(0, 5).map((c) => teamsOfClub(fs, c)))).flat();
      cookieTeams = [...new Set([...mine, ...clubT])];
      const followed = (await fs.query('items', [['type', 'EQUAL', 'team']], { parent: `follows/${dev.uid}` }).catch(() => [] as any[])).map((x: any) => Number(x.refId));
      shown = [...new Set([...mine, ...followed])].filter((n) => Number.isInteger(n) && n > 0).slice(0, 60);
      cand = (await byTeams(shown)).filter((v) => tvCanShow(v, { mode: 'foyer', uid: dev.uid, teams: cookieTeams }));
    }
    // Sans doublon, plus récentes d'abord ; publication masquée (modération, signalement, retrait par un parent) → jamais
    const seen = new Set<string>();
    cand = cand.map((v) => ({ ...v, _id: String(v._path).split('/').pop() })).filter((v) => !seen.has(v._id) && seen.add(v._id))
      .sort((a, b) => dateOf(b).localeCompare(dateOf(a))).slice(0, 120);
    const posts = await fs.getMany(cand.map((v) => `posts/video-${v._id}`)).catch(() => null);
    if (!posts) cand = []; else cand = cand.filter((v) => posts.get(`posts/video-${v._id}`)?.hidden !== true);
    const videos = cand.map((v) => ({
      id: v._id, title: String(v.title ?? ''), date: dateOf(v), season: seasonOf(dateOf(v)), teamIds: [...new Set([v.teamId, ...(v.teamIds ?? [])].map(Number).filter((n) => n > 0))],
      youth: v.visibility === 'team', poster: v.hls.posterKey ?? null, master: v.hls.masterKey, duration: Number(v.hls.duration ?? 0),
      chapters: (v.hls.chapters ?? []).map((c: any) => ({ title: String(c.title ?? ''), start: Number(c.start ?? 0), end: Number(c.end ?? 0) })),
      home: v.settings?.home ? { name: String(v.settings.home.name ?? ''), logo: v.settings.home.logo ?? null, color: v.settings.home.color ?? null } : null,
      away: v.settings?.away ? { name: String(v.settings.away.name ?? ''), logo: v.settings.away.logo ?? null, color: v.settings.away.color ?? null } : null,
      score: (() => { const s = v.settings?.scores; const l = Array.isArray(s) && s.length ? s[s.length - 1] : null; return l ? [Number(l.home ?? l[0] ?? 0), Number(l.away ?? l[1] ?? 0)] : null; })(),
    }));
    // Moments des vidéos gardées (même visibilité que leur vidéo)
    const ids = videos.slice(0, 60).map((v) => v.id);
    let moments: any[] = [];
    for (let i = 0; i < ids.length; i += 30) moments.push(...await fs.query('moments', [['matchVideoId', 'IN', ids.slice(i, i + 30)]], { limit: 300 }).catch(() => [] as any[]));
    moments = moments.map((m) => ({ ...m, _id: String(m._path).split('/').pop() })).filter((m) => m.status === 'ready' && m.r2Key && m.inFeed !== false);
    const mposts = await fs.getMany(moments.map((m) => `posts/moment-${m._id}`)).catch(() => null);
    moments = mposts ? moments.filter((m) => mposts.get(`posts/moment-${m._id}`)?.hidden !== true) : [];
    const vById = new Map(videos.map((v) => [v.id, v]));
    const outM = moments.sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0)).slice(0, 60).map((m) => ({
      id: m._id, video: String(m.matchVideoId), title: String(m.title || vById.get(String(m.matchVideoId))?.title || ''), key: m.r2Key, poster: m.posterKey ?? null,
      duration: Number(m.duration ?? 0), teamIds: vById.get(String(m.matchVideoId))?.teamIds ?? [], date: vById.get(String(m.matchVideoId))?.date ?? '',
    }));
    // Photos des équipes (mêmes règles que les vidéos) ; écran du club : sans texte ni nom d'auteur
    const pq: any[] = [];
    for (let i = 0; i < shown.length; i += 30) pq.push(...await fs.query('posts', [['teamIds', 'ARRAY_CONTAINS_ANY', shown.slice(i, i + 30)]], { limit: 300 }).catch(() => [] as any[]));
    const pseen = new Set<string>(), photos: any[] = [];
    for (const p of pq.sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0))) {
      const pid = String(p._path).split('/').pop()!;
      const keys = (p.payload?.photos ?? []).map((x: any) => x?.key).filter((k: unknown) => typeof k === 'string' && /^(photos|videos)\//.test(k as string));
      if (p.type !== 'photo' || p.hidden === true || !keys.length || pseen.has(pid)) continue;
      const date = new Date(Number(p.createdAt) || 0).toISOString().slice(0, 10);
      let ok: boolean;
      if (dev.mode === 'club') {
        ok = (p.teamIds ?? []).some((t: number) => club.includes(Number(t))) && (p.visibility === 'public'
          || (club.includes(Number(p.teamIdPrivate)) && await consent(Number(p.teamIdPrivate), seasonOf(date))));
      } else ok = p.visibility === 'public' || p.authorUid === dev.uid || cookieTeams.includes(Number(p.teamIdPrivate));
      if (!ok) continue;
      pseen.add(pid);
      if (dev.mode === 'club' && p.visibility === 'team') cookieTeams = [...new Set([...cookieTeams, Number(p.teamIdPrivate)])];
      photos.push({ id: pid, keys: keys.slice(0, 20), date, season: seasonOf(date), teamIds: (p.teamIds ?? []).map(Number), text: dev.mode === 'club' ? '' : String(p.payload?.text ?? '').slice(0, 200) });
      if (photos.length >= 40) break;
    }
    // Coach (« Ma TV ») : feuilles de stats des équipes qu'il encadre (responsable, coach de l'Espace Club, admin du club)
    let stats: any[] = [];
    if (dev.mode !== 'club') {
      const u = await fs.get<any>(`users/${dev.uid}`).catch(() => null);
      const sp = Object.values(spacesOf(u));
      const staff = new Set<number>(ms.filter((m: any) => m.role === 'responsable').map((m: any) => Number(m.teamId)));
      for (const x of sp) if (x.role === 'coach') for (const t of (x as any).team_ids ?? []) staff.add(Number(t));
      for (const t of u?.coach_team_ids ?? []) staff.add(Number(t));
      for (const x of sp.filter((x) => x.role === 'club_admin').slice(0, 3))
        for (const t of await fs.query('teams', [['club_id', 'EQUAL', String(x.club_id)]], { limit: 100 }).catch(() => [] as any[])) staff.add(Number(String(t._path).split('/').pop()));
      const st = [...staff].filter((n) => Number.isInteger(n) && n > 0).slice(0, 30);
      if (st.length) {
        const sheets = (await fs.query('liveStats', [['teamId', 'IN', st]], { limit: 400 }).catch(() => [] as any[])).filter((x: any) => Array.isArray(x.roster));
        const sets: Map<string, any> = await fs.getMany(st.map((t) => `teamSettings/${t}`)).catch(() => new Map());
        stats = st.map((t) => ({ teamId: t, th: sets.get(`teamSettings/${t}`)?.th ?? null,
          sheets: sheets.filter((x: any) => Number(x.teamId) === t).map(({ keeper, _path, ...rest }: any) => rest) })).filter((x) => x.sheets.length);
      }
    }
    const exp = Math.floor(Date.now() / 1000) + COOKIE_TTL;
    const cookie = await signCookie({ uid: dev.mode === 'club' ? id : String(dev.uid), teams: cookieTeams, exp }, env.MEDIA_COOKIE_SECRET);
    return json({ mode: dev.mode === 'club' ? 'club' : 'foyer', name: dev.mode === 'club' ? null : String(owner.displayName ?? ''), clubId, teams: shown, videos, moments: outM, photos, stats, exp },
      200, { 'Set-Cookie': `bh_tv=${cookie}; Path=/; Max-Age=${COOKIE_TTL}; HttpOnly; Secure; SameSite=None`, 'Cache-Control': 'no-store' });
  }
  return fail('Route inconnue', 404);
}

/** Routes de l'appli (compte connecté) : connecter, lister, déconnecter ses TV */
export async function tvRoutes(path: string, body: any, d: Deps & { user: FirebaseUser; isAdmin: boolean }): Promise<Response> {
  const { fs, env, user, json, fail } = d;
  if ((user as any).child) throw new Error('FORBIDDEN');
  const mine = async () => (await fs.query('tvDevices', [['uid', 'EQUAL', user.uid]])).map((x: any) => ({ ...x, id: String(x._path).split('/').pop()! }));

  /** Clubs où la personne peut poser l'écran du club : responsable validé d'une de leurs équipes (admin : tous) */
  const respClubs = async () => {
    const resp = (await memberTeams(fs, user.uid)).filter((m: any) => m.role === 'responsable').map((m: any) => Number(m.teamId));
    const infos: Map<string, any> = await fs.getMany(resp.map((x) => `teamInfo/${x}`)).catch(() => new Map());
    return [...new Set([...infos.values()].map((x: any) => Number(x?.clubId)).filter((n) => Number.isInteger(n) && n > 0))];
  };
  if (path === '/tv/list') {
    const now = Date.now();
    return json({ clubs: await respClubs(), devices: (await mine()).filter((x) => now - Number(x.lastUsed ?? 0) <= TV_IDLE)
      .map((x) => ({ id: x.id, mode: x.mode, clubId: x.clubId ?? null, at: x.at ?? null, lastUsed: Number(x.lastUsed ?? 0) })) });
  }
  if (path === '/tv/link') {
    const t = await tries(fs, env.MEDIA_COOKIE_SECRET, `link|${user.uid}`, 10);
    if (t.over) return fail('Trop d’essais. Réessaie dans une heure.', 429);
    const code = kidCode(String(body.code ?? ''));
    const p = code ? await fs.get<any>(`tvPair/${code}`) : null;
    if (!p || p.deviceId || Number(p.exp) < Date.now()) { await t.add(); return fail('Code invalide ou expiré. Vérifie le code affiché sur la TV.'); }
    const mode = body.mode === 'club' ? 'club' : 'foyer';
    let clubId: number | null = null;
    if (mode === 'club') {
      clubId = Number(body.clubId);
      if (!Number.isInteger(clubId) || clubId <= 0) return fail('Club invalide');
      // Responsable (validé) d'une équipe de ce club, ou admin
      if (!d.isAdmin && !(await respClubs()).includes(clubId)) return fail('Seul un responsable d’une équipe du club peut connecter l’écran du club.', 403);
    }
    if ((await mine()).length >= MAX_DEVICES) return fail(`${MAX_DEVICES} TV au maximum. Déconnecte une ancienne TV.`);
    const id = `tv_${rand(12)}`;
    await fs.set(`tvDevices/${id}`, { uid: user.uid, hash: p.hash, mode, clubId, at: new Date(), lastUsed: Date.now() } as any, false);
    await fs.set(`tvPair/${code}`, { deviceId: id } as any);
    return json({ ok: true, id });
  }
  if (path === '/tv/unlink') {
    const id = String(body.id ?? '');
    const dv = DEV_ID.test(id) ? await fs.get<any>(`tvDevices/${id}`) : null;
    if (!dv) return json({ ok: true });
    if (dv.uid !== user.uid && !d.isAdmin) throw new Error('FORBIDDEN');
    await fs.delete(`tvDevices/${id}`);
    return json({ ok: true });
  }
  if (path === '/tv/unlink-all') {
    for (const x of await mine()) await fs.delete(`tvDevices/${x.id}`).catch(() => {});
    return json({ ok: true });
  }
  return fail('Route inconnue', 404);
}

/** Chaque nuit : TV inutilisées depuis 90 jours et codes expirés effacés */
export async function tvSweep(fs: Firestore) {
  const now = Date.now();
  for (const x of await fs.query('tvDevices', [['lastUsed', 'LESS_THAN', now - TV_IDLE]], { limit: 500 }).catch(() => [] as any[])) await fs.delete(x._path).catch(() => {});
  for (const x of await fs.query('tvPair', [['exp', 'LESS_THAN', now - 3600e3]], { limit: 500 }).catch(() => [] as any[])) await fs.delete(x._path).catch(() => {});
  for (const x of await fs.query('tvTries', [['at', 'LESS_THAN', new Date(now - 2 * 3600e3)]], { limit: 500 }).catch(() => [] as any[])) await fs.delete(x._path).catch(() => {});
}

// Espace Club côté serveur : comptes avec plusieurs « espaces » (un rôle dans un club : admin à Mons, coach ailleurs,
// parent dans un 3e club…), liens avec les Équipes BeHoop, adhésion par QR code, outils du super admin.
// users/{uid} garde l'espace actif à plat (role, club_id, team_ids, children_player_ids : ce que lisent les règles Firestore)
// et tous ses espaces dans `spaces` (clé « club~rôle »), plus club_ids (liste des clubs). Seul ce fichier écrit ces champs.
import type { Firestore } from './firestore';
import { accessToken, type FirebaseUser } from './google';
import { matchPerson, splitName } from '../../shared/names';
import { teamStatsOf } from '../../shared/teamStats';

export interface Space { club_id: string; role: string; club_name?: string; team_ids?: string[]; children_player_ids?: string[] }
const ROLES = ['club_admin', 'coach', 'player', 'parent', 'super_admin'];
export const key = (club: string, role: string) => `${club}~${role}`;

/** Résumés lus par les règles Firestore pour accorder les droits de TOUS les espaces d'un compte (pas seulement l'actif) */
export function summary(spaces: Record<string, Space>) {
  const v = Object.values(spaces);
  return {
    club_ids: [...new Set(v.map((s) => s.club_id))],
    coach_team_ids: [...new Set(v.filter((s) => s.role === 'coach').flatMap((s) => (s.team_ids ?? []).map(String)))],
    admin_club_ids: [...new Set(v.filter((s) => s.role === 'club_admin').map((s) => s.club_id))],
  };
}

/** Droits suspects d'un compte (console super admin) : champs lus par les règles qui donnent plus que ses espaces visibles,
 * équipe rattachée à un autre club, rôle super admin. teamClub : équipe → club (fiches teams). */
export interface Alert { code: 'hidden_coach' | 'hidden_admin' | 'hidden_club' | 'foreign_team' | 'super_role'; detail: string }
export function suspicious(u: any, teamClub: Map<string, string>, isSuper = false): Alert[] {
  const sp = spacesOf(u), sum = summary(sp), out: Alert[] = [];
  const extra = (have: unknown, ok: string[]) => (Array.isArray(have) ? have.map(String) : []).filter((x) => !ok.includes(x));
  const ct = extra(u?.coach_team_ids, sum.coach_team_ids), ac = extra(u?.admin_club_ids, sum.admin_club_ids), cl = extra(u?.club_ids, sum.club_ids);
  if (ct.length) out.push({ code: 'hidden_coach', detail: ct.join(', ') });
  if (ac.length) out.push({ code: 'hidden_admin', detail: ac.join(', ') });
  if (cl.length) out.push({ code: 'hidden_club', detail: cl.join(', ') });
  for (const s of Object.values(sp)) for (const t of (s.team_ids ?? []).map(String)) {
    const c = teamClub.get(t);
    if (c && String(c) !== String(s.club_id)) out.push({ code: 'foreign_team', detail: `${t} (club ${c}) → ${s.club_id}` });
  }
  if (!isSuper && Object.values(sp).some((s) => s.role === 'super_admin')) out.push({ code: 'super_role', detail: '' });
  return out;
}

/** Tous les espaces d'un compte (anciens formats compris : un seul rôle à plat, ou `clubs` par club) */
export function spacesOf(u: any): Record<string, Space> {
  const out: Record<string, Space> = {};
  for (const [k, m] of Object.entries<any>(u?.clubs ?? {})) { const club = k.split('~')[0]; out[key(club, m.role)] = { ...m, club_id: club }; }
  for (const [k, m] of Object.entries<any>(u?.spaces ?? {})) out[k] = m;
  if (u?.club_id && u.role) out[key(String(u.club_id), u.role)] = { club_id: String(u.club_id), role: u.role, club_name: u.club_name ?? '', team_ids: u.team_ids ?? [], children_player_ids: u.children_player_ids ?? [] };
  return out;
}

interface Ctx { fs: Firestore; env: { FIREBASE_SERVICE_ACCOUNT: string; FIREBASE_PROJECT_ID: string; SITE_URL: string }; user: FirebaseUser; profile: { displayName?: string } | null; isAdmin: boolean; body: any; json: (d: unknown, s?: number) => Response;
  /** Notification push (titre, texte, lien) ; type = préférence de notification */ notify?: (uids: string[], title: string, text: string, url: string) => Promise<void> }

export async function clubApi(path: string, c: Ctx): Promise<Response | null> {
  const { fs, env, user, profile, isAdmin, body, json } = c;

  /** Écrit les espaces d'un compte et active `active` (null : le premier restant ; aucun : plus de compte club) */
  const save = async (uid: string, u: any, spaces: Record<string, Space>, active: string | null, extra: Record<string, unknown> = {}) => {
    const keys = Object.keys(spaces);
    // Plus aucun espace : le compte reste (sans rôle), pour pouvoir lui en redonner un
    if (!keys.length) { await fs.set(`users/${uid}`, { role: '', club_id: '', club_name: '', team_ids: [], children_player_ids: [], spaces: {}, club_ids: [], coach_team_ids: [], admin_club_ids: [], email: u?.email ?? extra.email ?? '', display_name: u?.display_name || extra.name || '' } as any, false); return; }
    const a = spaces[active && spaces[active] ? active : keys.includes(key(String(u?.club_id), u?.role)) ? key(String(u.club_id), u.role) : keys[0]];
    await fs.set(`users/${uid}`, {
      role: a.role, club_id: a.club_id, club_name: a.club_name ?? '', team_ids: a.team_ids ?? [], children_player_ids: a.children_player_ids ?? [],
      spaces: spaces as any, ...summary(spaces),
      email: u?.email ?? extra.email ?? '', display_name: u?.display_name || extra.name || '', ...(u ? {} : { created_at: new Date() }),
    } as any, false);
  };
  const teamCoach = async (club: string, team: string, uid: string, on: boolean) => {
    const tm = await fs.get<any>(`teams/${team}`);
    const l = new Set<string>(tm?.coach_uids ?? []); if (on) l.add(uid); else l.delete(uid);
    await fs.set(`teams/${team}`, { club_id: club, coach_uids: [...l] } as any);
  };

  /** Rôles du club = référence unique pour les Équipes BeHoop (Vestiaire), dans les deux sens :
   *  coach → responsable de ses équipes ; admin du club → responsable de toutes les équipes du club ; joueur, parent → membre
   *  de l'équipe de la fiche. Ces accès sont marqués source « club » et retirés quand le rôle disparaît. Un responsable sans
   *  rôle qui le justifie redevient membre. Les membres acceptés sur demande (famille, supporters) restent. Le super admin
   *  n'est pas un rôle de club : il ne donne aucun accès d'équipe. */
  const sync = async (uid: string) => {
    const u = await fs.get<any>(`users/${uid}`);
    const sp = Object.values(spacesOf(u));
    // Comptes enregistrés avant les résumés multi-rôle : on les complète (même contenu, aucun droit en plus)
    if (u?.role && sp.length) {
      const sum = summary(spacesOf(u)), same = (a: unknown, b: string[]) => Array.isArray(a) && a.length === b.length && b.every((x) => a.map(String).includes(x));
      if (!same(u.coach_team_ids, sum.coach_team_ids) || !same(u.admin_club_ids, sum.admin_club_ids) || !same(u.club_ids, sum.club_ids) || !u.spaces)
        await fs.set(`users/${uid}`, { ...sum, spaces: spacesOf(u) } as any);
    }
    // Fiche équipe manquante (coach arrivé par une ancienne invitation) : les règles en ont besoin pour savoir de quel club est l'équipe
    // (horaires d'entraînement visibles par les membres du club)
    for (const s of sp) if (s.role === 'coach') for (const t of (s.team_ids ?? []).map(String))
      if (/^\w+$/.test(t) && !(await fs.get(`teams/${t}`))) await fs.set(`teams/${t}`, { club_id: String(s.club_id), coach_uids: [uid] } as any);
    const want = new Map<string, { role: 'responsable' | 'membre'; relation: string }>();
    let complete = true;
    for (const s of sp) if (s.role === 'coach') for (const t of s.team_ids ?? []) want.set(String(t), { role: 'responsable', relation: 'coach' });
    // Admin du club : responsable de toutes les équipes du club (il accepte les demandes quand une équipe n'a pas de coach)
    if (sp.some((s) => s.role === 'club_admin')) {
      const idx: any = await fetch(`${env.SITE_URL}/app-data/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!idx?.clubs) complete = false; // liste des équipes indisponible : on ajoute seulement, on ne retire rien
      for (const s of sp) if (s.role === 'club_admin') for (const t of idx?.clubs?.find((c: any) => String(c.id) === s.club_id)?.teams ?? []) if (!want.has(String(t.id))) want.set(String(t.id), { role: 'responsable', relation: 'autre' });
    }
    const add = (t: string | null, relation: string) => { if (t && !want.has(String(t))) want.set(String(t), { role: 'membre', relation }); };
    if (sp.some((s) => s.role === 'player')) for (const p of await fs.query('players', [['account_uid', 'EQUAL', uid]])) add(p.team_id, 'joueur');
    if (sp.some((s) => s.role === 'parent')) for (const p of await fs.query('players', [['parent_uids', 'ARRAY_CONTAINS', uid]])) add(p.team_id, 'parent');
    const name = uid === user.uid ? profile?.displayName : (await fs.get<any>(`profiles/${uid}`))?.displayName;
    const mine = new Map<string, any>((await fs.query('members', [['uid', 'EQUAL', uid]], { allDescendants: true })).map((m: any) => [String(m.teamId), m]));
    for (const [t, w] of want) {
      if (!/^\d+$/.test(t)) continue;
      const cur = mine.get(t);
      if (cur?.status === 'accepted' && cur.role === w.role && cur.source === 'club') continue;
      await fs.set(`teamMembers/${t}/members/${uid}`, { uid, teamId: Number(t), role: w.role, status: 'accepted', relation: cur?.relation && w.role === 'membre' ? cur.relation : w.relation, source: 'club',
        displayName: name ?? cur?.displayName ?? u?.display_name ?? '', ...(cur ? {} : { createdAt: new Date() }) } as any);
    }
    if (complete) for (const [t, m] of mine) {
      if (want.has(t)) continue;
      if (m.source === 'club') await fs.delete(m._path);
      else if (m.role === 'responsable') await fs.set(m._path, { role: 'membre' } as any);
    }
    return [...want.keys()];
  };
  /** Nouvelle fiche joueur (enfant sans compte, ou le joueur lui-même) */
  const newPlayer = async (club: string, team: string | null, d: { account?: string; parent?: string; prenom: string; nom?: string }) => {
    const id = d.account ? (await fs.get(`players/${d.account}`) ? `${d.account}_${club}` : d.account) : crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    await fs.set(`players/${id}`, { club_id: club, team_id: team, account_uid: d.account ?? '', parent_uids: d.parent ? [d.parent] : [], prenom: d.prenom, nom: d.nom ?? '', created_at: new Date() } as any);
    return id;
  };
  const pidOfDoc = (d: any) => String(d._path ?? '').split('/').pop() as string;
  const uidsOfCard = (p: any) => [p.account_uid, ...(p.parent_uids ?? [])].filter(Boolean).map(String);
  /** Club d'une équipe : fiche équipe (écrite quand un coach y est nommé), sinon liste des clubs du site */
  const clubOfTeam = async (team: string) => {
    const tm = await fs.get<any>(`teams/${team}`);
    if (tm?.club_id) return String(tm.club_id);
    const idx: any = await fetch(`${env.SITE_URL}/app-data/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const c = idx?.clubs?.find((x: any) => x.teams?.some((t: any) => String(t.id) === team));
    return c ? String(c.id) : '';
  };
  /** Fiche existante de l'équipe pour quelqu'un qui s'inscrit (même prénom, et même nom s'il est donné) : jamais une fiche déjà
   *  liée à un autre compte joueur. Plusieurs fiches possibles : aucune (le coach relie à la main). */
  const findCard = async (team: string | null, label: string, forAccount: boolean) => {
    if (!team || !label.trim()) return null;
    const cards = (await fs.query('players', [['team_id', 'EQUAL', team]])).filter((p: any) => !forAccount || !p.account_uid);
    const m = matchPerson(label, cards);
    return m && m !== 'ambiguous' ? m : null;
  };

  /** Feuilles de stats d'une équipe ↔ fiches joueurs du club, automatiquement : chaque nom des feuilles (et de l'effectif gardé)
   *  est relié à la fiche du même joueur (prénom, + nom si deux prénoms identiques) ; pas de fiche : elle est créée dans l'Espace
   *  Club ; plusieurs fiches possibles : le coach choisit. Les comptes de la fiche (joueur, parents) reçoivent les lignes des matchs.
   *  Un lien choisi par le coach (teamRosters.links) a toujours le dernier mot. Toutes les écritures en un seul envoi (limite Cloudflare). */
  const linkStats = async (team: string) => {
    const t = Number(team);
    const [sheets, cards0, rd, lines, notes, ts0] = await Promise.all([
      fs.query('liveStats', [['teamId', 'EQUAL', t]]), fs.query('players', [['team_id', 'EQUAL', team]]),
      fs.get<any>(`teamRosters/${team}`), fs.query('statLines', [['teamId', 'EQUAL', t]]), fs.query('coachNotes', [['teamId', 'EQUAL', t]]), fs.get<any>(`teamStats/${team}`)]);
    const cards = [...cards0], links: Record<string, string> = { ...(rd?.links ?? {}) };
    // Surclassement : un nom relié à la fiche d'une autre équipe du même club (sa catégorie principale)
    let club = '';
    const guests: Record<string, string> = {};
    for (const pid of new Set(Object.values(links).filter((x) => x && !cards.some((c: any) => pidOfDoc(c) === x)))) {
      const c = await fs.get<any>(`players/${pid}`);
      if (club === '') club = (await clubOfTeam(team)) || '-';
      if (c && String(c.club_id) === club) { cards.push({ ...c, _path: `players/${pid}` }); guests[pid] = String(c.team_id ?? ''); }
    }
    let clubCards: any[] | null = null;
    const writes: { path: string; data: Record<string, any> }[] = [];
    const names = new Map<string, { name: string; pid?: string }>();
    for (const r of [rd?.roster ?? [], ...sheets.map((x: any) => x.roster ?? [])]) for (const p of r as any[]) {
      const cur = names.get(p.k) ?? { name: '' };
      if (!cur.name && p.name) cur.name = String(p.name);
      if (!cur.pid && p.pid) cur.pid = String(p.pid);
      names.set(p.k, cur);
    }
    let created = 0, linked = 0;
    const ambiguous: string[] = [], pidOf = new Map<string, string>();
    for (const [k, x] of names) {
      if (k in links) { if (links[k]) pidOf.set(k, links[k]); continue; } // choix du coach ('' = pas de fiche)
      if (x.pid) { pidOf.set(k, x.pid); continue; }
      if (!splitName(x.name).first || /^\d+$/.test(x.name.trim())) continue;
      const m = matchPerson(x.name, cards);
      if (m === 'ambiguous') { ambiguous.push(x.name); continue; }
      let id = m ? pidOfDoc(m) : '';
      if (!m) {
        // Nouvelle fiche dans le club de l'équipe (pas de club connu : on ne crée rien)
        if (club === '') club = (await clubOfTeam(team)) || '-';
        if (club === '-') continue;
        // Même prénom dans une autre équipe du club : peut-être un joueur surclassé → le coach choisit (pas de doublon)
        if (clubCards === null) clubCards = (await fs.query('players', [['club_id', 'EQUAL', club]])).filter((c: any) => String(c.team_id) !== team);
        const first = splitName(x.name).first.toLowerCase();
        if (clubCards.some((c: any) => splitName(String(c.prenom ?? '')).first.toLowerCase() === first)) { ambiguous.push(x.name); continue; }
        const w = x.name.trim().split(/\s+/), card = { club_id: club, team_id: team, account_uid: '', parent_uids: [], prenom: w[0].slice(0, 40), nom: w.slice(1).join(' ').slice(0, 40), source: 'stats', created_at: new Date() };
        id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
        writes.push({ path: `players/${id}`, data: card });
        cards.push({ ...card, _path: `players/${id}` });
        created++;
      }
      links[k] = id; pidOf.set(k, id); linked++;
    }
    // Comptes qui voient les lignes : ceux de la fiche (joueur, parents) + ceux déjà reliés à la main sur la feuille, au plus 6
    const uidsFor = (k: string, cur: string[] = []) => { const c = cards.find((p) => pidOfDoc(p) === pidOf.get(k)); return [...new Set([...(c ? uidsOfCard(c) : []), ...cur])].slice(0, 6); };
    const fix = (r: any[]) => r.map((p) => { if (!pidOf.has(p.k)) return p; const { _path, ...q } = p; return { ...q, pid: pidOf.get(p.k), uids: uidsFor(p.k, p.uids ?? []) }; });
    const same = (a: any[], b: any[]) => JSON.stringify(a) === JSON.stringify(b);
    const roster = fix(rd?.roster ?? []);
    if (!rd || !same(roster, rd.roster ?? []) || JSON.stringify(links) !== JSON.stringify(rd.links ?? {}) || JSON.stringify(guests) !== JSON.stringify(rd.guests ?? {}))
      writes.push({ path: `teamRosters/${team}`, data: { teamId: t, roster, links, guests } });
    for (const sh of sheets as any[]) { const r = fix(sh.roster ?? []); if (!same(r, sh.roster ?? [])) writes.push({ path: String(sh._path), data: { roster: r } }); }
    for (const l of lines as any[]) {
      if (!pidOf.has(l.k)) continue;
      const uids = uidsFor(l.k, l.uids ?? []);
      if (l.pid !== pidOf.get(l.k) || !same(uids, l.uids ?? [])) writes.push({ path: String(l._path), data: { pid: pidOf.get(l.k), uids } });
    }
    // Observations importées (par nom de feuille) → sur la fiche du joueur ; celles déjà écrites par le coach sur la fiche restent
    for (const n of notes as any[]) {
      const ks = Object.entries<string>(n.keys ?? {}).filter(([k]) => pidOf.has(k));
      if (!ks.length) continue;
      const players = { ...(n.players ?? {}) }, keys = { ...(n.keys ?? {}) };
      for (const [k, txt] of ks) { const id = pidOf.get(k)!; if (!players[id]) players[id] = txt; delete keys[k]; }
      writes.push({ path: String(n._path), data: { players, keys } });
    }
    // Bilan de l'équipe par match (somme des lignes des joueurs, sans aucun nom) : montré aux membres si le coach l'active
    const ts = teamStatsOf(lines as any[]);
    if (JSON.stringify(ts) !== JSON.stringify(ts0?.games ?? [])) writes.push({ path: `teamStats/${team}`, data: { teamId: t, games: ts } });
    if (writes.length) await fs.commit(writes as any);
    return { linked, created, ambiguous, writes: writes.length };
  };
  /** Après une inscription reliée à une fiche : les feuilles des équipes concernées se mettent à jour (lignes visibles) */
  /** Droits sur les stats d'une équipe : coach, admin du club, responsable, celui qui a tenu une feuille, super admin */
  const canStats = async (team: string) => {
    if (isAdmin) return true;
    const sp = Object.values(spacesOf(await fs.get<any>(`users/${user.uid}`)));
    if (sp.some((s) => s.role === 'coach' && (s.team_ids ?? []).map(String).includes(team))) return true;
    if (sp.some((s) => s.role === 'club_admin')) { const c = await clubOfTeam(team); if (c && sp.some((s) => s.role === 'club_admin' && s.club_id === c)) return true; }
    const m = await fs.get<any>(`teamMembers/${team}/members/${user.uid}`);
    if (m?.status === 'accepted' && m?.role === 'responsable') return true;
    return (await fs.query('liveStats', [['teamId', 'EQUAL', Number(team)], ['keeper', 'EQUAL', user.uid]], { limit: 1 })).length > 0;
  };
  const relink = async (teams: (string | null | undefined)[]) => { for (const t of new Set(teams.filter((x): x is string => !!x && /^\d+$/.test(x)))) await linkStats(t).catch((e) => console.error('link-stats', t, String(e))); };

  /** Ajoute un espace (rejoindre par QR ou par invitation) et l'active */
  const join = async (club: string, clubName: string, role: string, team: string | null, child?: { prenom: string; nom: string }, name?: string) => {
    const u = await fs.get<any>(`users/${user.uid}`), sp = spacesOf(u), k = key(club, role);
    const s: Space = sp[k] ?? { club_id: club, role, club_name: clubName, team_ids: [], children_player_ids: [] };
    s.club_name = clubName || s.club_name;
    if (role === 'coach' && team) { s.team_ids = [...new Set([...(s.team_ids ?? []), team])]; await teamCoach(club, team, user.uid, true); }
    // Fiche déjà créée dans l'équipe (par le coach ou depuis une feuille de stats) : on s'y relie au lieu d'en créer une deuxième
    if (role === 'parent' && child?.prenom) {
      const card = await findCard(team, `${child.prenom} ${child.nom ?? ''}`, false);
      if (card) await fs.set(card._path, { parent_uids: [...new Set([...(card.parent_uids ?? []), user.uid])], ...(!card.nom && child.nom ? { nom: child.nom } : {}) } as any);
      const pid = card ? pidOfDoc(card) : await newPlayer(club, team, { parent: user.uid, ...child });
      s.children_player_ids = [...new Set([...(s.children_player_ids ?? []), pid])];
    }
    if (role === 'player' && !(await fs.query('players', [['account_uid', 'EQUAL', user.uid]])).some((p: any) => p.club_id === club)) {
      const nm = name || u?.display_name || profile?.displayName || '', card = await findCard(team, nm, true);
      if (card) await fs.set(card._path, { account_uid: user.uid } as any);
      else await newPlayer(club, team, { account: user.uid, prenom: nm });
    }
    sp[k] = s;
    await save(user.uid, u, sp, k, { email: (user.email ?? '').toLowerCase(), name: name || profile?.displayName || '' });
    await sync(user.uid);
    if (role === 'player' || role === 'parent') await relink([team]);
  };

  /** Ajouter, modifier (old_role → role) ou retirer (role null) un espace d'un compte */
  const setRole = async (body: any) => {
    // Ajouter, modifier (old_role → role) ou retirer (role null) un espace d'un compte
    const uid = String(body.uid ?? '').replace(/[^\w-]/g, ''), club = String(body.club_id ?? '').replace(/\D/g, '');
    const role = body.role == null ? null : String(body.role), old = body.old_role ? String(body.old_role) : null;
    if (!uid || !club || (role && !ROLES.includes(role))) return false;
    const u = await fs.get<any>(`users/${uid}`), sp = spacesOf(u);
    const prev = old ? sp[key(club, old)] : undefined;
    if (old) delete sp[key(club, old)];
    if (prev?.role === 'coach') for (const t of prev.team_ids ?? []) if (role !== 'coach' || (Array.isArray(body.team_ids) && !body.team_ids.includes(t))) await teamCoach(club, t, uid, false);
    let k: string | null = null;
    if (role) {
      k = key(club, role);
      const base = sp[k] ?? (prev && prev.role === role ? prev : { club_id: club, role, team_ids: [], children_player_ids: role === 'parent' ? prev?.children_player_ids ?? [] : [] });
      sp[k] = { ...base, club_id: club, role, club_name: String(body.club_name ?? base.club_name ?? '').slice(0, 80), ...(Array.isArray(body.team_ids) ? { team_ids: body.team_ids.map(String) } : body.add_team ? { team_ids: [...new Set([...(base.team_ids ?? []), String(body.add_team)])] } : {}) };
      if (role === 'coach') for (const t of sp[k].team_ids ?? []) await teamCoach(club, t, uid, true);
      if (role === 'player') {
        // Joueur : sa fiche dans ce club (créée si besoin), avec son équipe
        const card = (await fs.query('players', [['account_uid', 'EQUAL', uid]])).find((p: any) => String(p.club_id) === club);
        const team = body.team_id === undefined ? undefined : body.team_id ? String(body.team_id) : null;
        if (card) { if (team !== undefined) await fs.set(card._path, { team_id: team } as any); }
        else {
          const nm = String(body.name ?? u?.display_name ?? ''), free = await findCard(team ?? null, nm, true);
          if (free) await fs.set(free._path, { account_uid: uid } as any);
          else await newPlayer(club, team ?? null, { account: uid, prenom: nm.split(' ')[0] || nm });
        }
        await relink([team || card?.team_id]);
      }
    }
    await save(uid, u, sp, k ?? (u ? key(String(u.club_id), u.role) : null), { email: String(body.email ?? ''), name: String(body.name ?? '') });
    await sync(uid);
    return true;
  };

  if (path === '/club/member') {
    // Admin du club (ou super admin) : rôles des membres de SON club
    const me = await fs.get<any>(`users/${user.uid}`), club = String(body.club_id ?? '').replace(/\D/g, '');
    if (!isAdmin && !spacesOf(me)[key(club, 'club_admin')]) return json({ ok: false }, 403);
    if (body.role === 'super_admin') return json({ ok: false }, 400);
    return json({ ok: await setRole(body) });
  }

  if (path === '/club/sync') return json({ ok: true, teams: await sync(user.uid) });

  if (path === '/club/guest-search') {
    // Surclassement : chercher un joueur d'une autre équipe du club (prénom + initiale du nom, équipe). Mêmes droits que link-stats.
    const team = String(body.teamId ?? '').replace(/\D/g, ''), q = String(body.q ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 40);
    if (!team || q.length < 2) return json({ ok: true, players: [] });
    if (!(await canStats(team))) return json({ ok: false }, 403);
    const club = await clubOfTeam(team);
    if (!club) return json({ ok: true, players: [] });
    const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const found = (await fs.query('players', [['club_id', 'EQUAL', club]])).filter((c: any) => String(c.team_id) !== team && norm(`${c.prenom ?? ''} ${c.nom ?? ''}`).includes(q)).slice(0, 8)
      .map((c: any) => ({ pid: pidOfDoc(c), name: `${c.prenom ?? ''}${c.nom ? ` ${String(c.nom).trim()[0].toUpperCase()}.` : ''}`.trim(), team_id: String(c.team_id ?? '') }));
    return json({ ok: true, players: found });
  }

  if (path === '/club/link-stats') {
    // Relier les feuilles de stats d'une équipe aux fiches joueurs : coach, admin du club, responsable, celui qui a tenu une feuille, super admin
    const team = String(body.teamId ?? '').replace(/\D/g, '');
    if (!team) return json({ ok: false }, 400);
    if (!(await canStats(team))) return json({ ok: false }, 403);
    return json({ ok: true, ...(await linkStats(team)) });
  }

  if (path === '/club/switch') {
    const u = await fs.get<any>(`users/${user.uid}`), sp = spacesOf(u), k = String(body.key ?? (body.clubId ? Object.keys(sp).find((x) => x.startsWith(`${body.clubId}~`)) : ''));
    if (!sp[k]) return json({ ok: false }, 400);
    await save(user.uid, u, sp, k);
    await sync(user.uid);
    return json({ ok: true });
  }

  if (path === '/club/join') {
    // Rejoindre par le code (QR) d'une équipe : joueur, ou parent qui ajoute un enfant
    const code = String(body.code ?? '').replace(/\W/g, ''), jc = await fs.get<any>(`joinCodes/${code}`);
    if (!jc || (jc.expires && jc.expires < Date.now())) return json({ ok: false, error: 'code' }, 400);
    const asParent = !!body.asParent, prenom = String(body.child?.prenom ?? '').trim().slice(0, 40), nom = String(body.child?.nom ?? '').trim().slice(0, 40);
    if (asParent && !prenom) return json({ ok: false, error: 'child' }, 400);
    await join(String(jc.club_id), jc.club_name ?? '', asParent ? 'parent' : 'player', jc.team_id ?? null, asParent ? { prenom, nom } : undefined, String(body.name ?? '').trim().slice(0, 60));
    return json({ ok: true });
  }

  if (path === '/club/claim') {
    // Invitation e-mail, aussi pour un compte qui a déjà d'autres espaces
    // Adresse prouvée seulement : sinon un compte e-mail + mot de passe créé à l'adresse d'une personne invitée prendrait son invitation
    if (user.email_verified !== true) return json({ ok: false, error: 'verify' }, 403);
    const email = (user.email ?? '').toLowerCase(), inv = email ? await fs.get<any>(`invitations/${email}`) : null;
    if (!inv || inv.status !== 'pending') return json({ ok: false }, 400);
    if (!['player', 'parent', 'coach', 'club_admin'].includes(inv.role)) return json({ ok: false }, 400);
    const asParent = inv.role === 'parent' || (inv.role === 'player' && !!body.asParent);
    const prenom = String(body.child?.prenom ?? '').trim().slice(0, 40), nom = String(body.child?.nom ?? '').trim().slice(0, 40);
    await join(String(inv.club_id), inv.club_name ?? '', asParent ? 'parent' : inv.role, inv.team_id ?? null, prenom ? { prenom, nom } : undefined, String(body.name ?? '').trim().slice(0, 60));
    await fs.set(`invitations/${email}`, { status: 'used' } as any);
    return json({ ok: true });
  }

  // ---------- Aide / Contact : conversations avec le super admin (support/{fil}, messages dans le fil) ----------
  const notify = c.notify ?? (async () => {});
  const thread = (id: unknown) => `support/${String(id ?? '').replace(/[^\w-]/g, '')}`;
  const adminUid = async () => (await fs.get<any>('config/superAdmin'))?.uid as string | undefined;
  const view = (d: any) => ({ id: d._path ? d._path.split('/').pop() : d.id, uid: d.uid, email: d.email, name: d.name, subject: d.subject, status: d.status, page: d.page,
    messages: d.messages ?? [], updated_at: d.updated_at, unread_admin: !!d.unread_admin, unread_user: !!d.unread_user });

  if (path === '/support/send') {
    // Nouveau fil (sujet + message) ou réponse dans un de mes fils
    const text = String(body.message ?? '').trim().slice(0, 3000);
    if (!text) return json({ ok: false }, 400);
    const now = new Date().toISOString();
    let id = body.thread ? String(body.thread).replace(/[^\w-]/g, '') : '';
    const cur = id ? await fs.get<any>(`support/${id}`) : null;
    if (id && cur?.uid !== user.uid) return json({ ok: false }, 403);
    if (!id) id = `${Date.now()}-${user.uid.slice(0, 8)}`;
    const msgs = [...(cur?.messages ?? []), { from: 'user', text, at: now }].slice(-200);
    await fs.set(`support/${id}`, { uid: user.uid, email: user.email ?? '', name: profile?.displayName ?? '', subject: cur?.subject ?? String(body.subject ?? '').trim().slice(0, 120),
      page: cur?.page ?? String(body.page ?? '').slice(0, 200), status: 'open', messages: msgs as any, updated_at: now, unread_admin: true, unread_user: false, ...(cur ? {} : { created_at: now }) } as any);
    const a = await adminUid();
    if (a && a !== user.uid) await notify([a], 'BeHoop · Aide / Contact', `${profile?.displayName ?? user.email ?? ''} : ${text.slice(0, 100)}`, '/app/#/moderation?tab=support').catch(() => {});
    return json({ ok: true, id });
  }
  if (path === '/support/mine') {
    const l = (await fs.query('support', [['uid', 'EQUAL', user.uid]])).map(view).sort((x, y) => String(y.updated_at).localeCompare(String(x.updated_at)));
    if (body.read) await fs.set(thread(body.read), { unread_user: false } as any);
    return json(l);
  }

  // ---------- Super admin ----------
  if (!path.startsWith('/admin/') || !['/admin/accounts', '/admin/invite-admin', '/admin/move-club', '/admin/remove-club-user', '/admin/set-role', '/admin/delete-account', '/admin/players', '/admin/link', '/admin/invitations', '/admin/support', '/admin/clean-responsables', '/admin/password-link'].includes(path)) return null;
  if (!isAdmin) throw new Error('FORBIDDEN');

  if (path === '/admin/accounts') {
    // Comptes BeHoop (profiles) et Espace Club (users) réunis
    const [ps, us, teams] = await Promise.all([fs.query('profiles', []), fs.query('users', []), fs.query('teams', []).catch(() => [])]);
    const teamClub = new Map<string, string>(teams.filter((t: any) => t.club_id).map((t: any) => [String(t._path.split('/').pop()), String(t.club_id)]));
    const out = new Map<string, any>();
    for (const p of ps) { const id = p._path.split('/').pop(); out.set(id, { uid: id, name: p.displayName ?? '?', avatar: p.avatarUrl ?? null, banned: !!p.banned, created: p.createdAt ?? null, profile: true }); }
    for (const u of us) {
      const id = u._path.split('/').pop(), o = out.get(id) ?? { uid: id, name: u.display_name ?? u.email ?? '?', profile: false };
      o.email = u.email ?? null; o.clubs = Object.values(spacesOf(u)).map((s) => ({ club_id: s.club_id, club_name: s.club_name, role: s.role, team_ids: s.team_ids ?? [] }));
      const al = suspicious(u, teamClub, id === user.uid); if (al.length) o.alerts = al;
      out.set(id, o);
    }
    // Comptes de connexion (Firebase Auth) qui n'ont ni profil BeHoop ni espace club : visibles aussi
    try {
      const tok = await accessToken(env.FIREBASE_SERVICE_ACCOUNT);
      let page = '';
      for (let i = 0; i < 20; i++) {
        const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:batchGet?maxResults=1000${page ? `&nextPageToken=${page}` : ''}`, { headers: { Authorization: `Bearer ${tok}` } });
        if (!r.ok) break;
        const d: any = await r.json();
        for (const a of d.users ?? []) { const o = out.get(a.localId); if (o) { o.email ??= a.email ?? null; continue; }
          out.set(a.localId, { uid: a.localId, name: a.displayName ?? a.email ?? '?', email: a.email ?? null, profile: false, clubs: [], created: a.createdAt ? Number(a.createdAt) : null }); }
        if (!d.nextPageToken) break; page = d.nextPageToken;
      }
    } catch { /* liste des connexions indisponible */ }
    const cards = await fs.query('players', [['account_uid', 'NOT_EQUAL', '']]).catch(() => []);
    for (const o of out.values()) for (const c of o.clubs ?? []) if (c.role === 'player') c.team_id = cards.find((p: any) => p.account_uid === o.uid && String(p.club_id) === String(c.club_id))?.team_id ?? null;
    const me = out.get(user.uid); if (me) me.superAdmin = true;
    return json([...out.values()]);
  }

  if (path === '/admin/set-role') return json({ ok: await setRole(body) }, 200);

  if (path === '/admin/players') {
    // Fiches joueurs d'un club (pour relier parents et joueurs)
    const club = String(body.club_id ?? '').replace(/\D/g, '');
    return json((await fs.query('players', [['club_id', 'EQUAL', club]])).map((p: any) => ({ id: p._path.split('/').pop(), prenom: p.prenom, nom: p.nom, team_id: p.team_id, account_uid: p.account_uid, parent_uids: p.parent_uids ?? [] })));
  }

  if (path === '/admin/link') {
    // Relier (on) ou délier un parent et une fiche joueur ; le parent reçoit l'espace « parent » de ce club si besoin
    const pid = String(body.player_id ?? '').replace(/[^\w-]/g, ''), parent = String(body.parent_uid ?? '').replace(/[^\w-]/g, ''), on = !!body.on;
    const p = await fs.get<any>(`players/${pid}`);
    if (!p || !parent) return json({ ok: false }, 400);
    const l = new Set<string>(p.parent_uids ?? []); if (on) l.add(parent); else l.delete(parent);
    await fs.set(`players/${pid}`, { parent_uids: [...l] } as any);
    const u = await fs.get<any>(`users/${parent}`), sp = spacesOf(u), k = key(String(p.club_id), 'parent');
    if (on || sp[k]) {
      const s = sp[k] ?? { club_id: String(p.club_id), role: 'parent', club_name: String(body.club_name ?? ''), team_ids: [], children_player_ids: [] };
      const kids = new Set(s.children_player_ids ?? []); if (on) kids.add(pid); else kids.delete(pid);
      sp[k] = { ...s, children_player_ids: [...kids] };
      await save(parent, u, sp, u ? key(String(u.club_id), u.role) : k, { email: String(body.email ?? ''), name: String(body.name ?? '') });
    }
    await sync(parent);
    await relink([p.team_id]);
    return json({ ok: true });
  }

  if (path === '/admin/invitations') {
    if (body.cancel) { await fs.delete(`invitations/${String(body.cancel).toLowerCase().replace(/[^\w@.+-]/g, '')}`); return json({ ok: true }); }
    return json((await fs.query('invitations', [['status', 'EQUAL', 'pending']])).map((d: any) => ({ email: d._path.split('/').pop(), role: d.role, club_id: d.club_id, club_name: d.club_name, status: d.status, created_at: d.created_at ?? null })));
  }

  if (path === '/admin/support') {
    // Le super admin reçoit les notifications des nouveaux messages
    if ((await adminUid()) !== user.uid) await fs.set('config/superAdmin', { uid: user.uid } as any);
    if (body.reply) {
      const cur = await fs.get<any>(thread(body.reply)), text = String(body.text ?? '').trim().slice(0, 3000);
      if (!cur || !text) return json({ ok: false }, 400);
      const now = new Date().toISOString();
      await fs.set(thread(body.reply), { messages: [...(cur.messages ?? []), { from: 'admin', text, at: now }].slice(-200) as any, updated_at: now, unread_user: true, unread_admin: false, status: 'open' } as any);
      await notify([cur.uid], 'BeHoop · Aide / Contact', `${'Réponse'} : ${text.slice(0, 100)}`, '/app/#/profil?aide=1').catch(() => {});
      return json({ ok: true });
    }
    if (body.close) { await fs.set(thread(body.close), { status: body.reopen ? 'open' : 'closed', unread_admin: false } as any); return json({ ok: true }); }
    if (body.read) await fs.set(thread(body.read), { unread_admin: false } as any);
    const l = (await fs.query('support', body.all ? [] : [['status', 'EQUAL', 'open']])).map(view).sort((x, y) => String(y.updated_at).localeCompare(String(x.updated_at)));
    return json(l);
  }


  if (path === '/admin/clean-responsables') {
    // Remise en ordre (à l'ouverture de la modération) : chaque compte qui a un rôle de club ou un accès « responsable »
    // repasse par la synchronisation rôles du club → équipes (le super admin compris : ce n'est pas un rôle de club)
    const uids = new Set<string>([...(await fs.query('users', [])).map((u: any) => u._path.split('/').pop() as string),
      ...(await fs.query('members', [['role', 'EQUAL', 'responsable']], { allDescendants: true })).map((m: any) => String(m.uid))]);
    // Par lots de 3 comptes (limite de 50 appels sortants par requête sur l'offre gratuite de Cloudflare) : l'appli rappelle avec `after` = `next`
    // Curseur = dernier compte traité (la liste rétrécit pendant la remise en ordre : un décalage numérique en sauterait)
    const after = String(body.after ?? ''), rest = [...uids].sort().filter((x) => x > after), batch = rest.slice(0, 3);
    for (const uid of batch) { try { await sync(uid); } catch (e) { console.error('sync', uid, String(e)); } }
    return json({ ok: true, next: rest.length > 3 ? batch[batch.length - 1] : null });
  }

  if (path === '/admin/invite-admin') {
    const email = String(body.email ?? '').trim().toLowerCase(), club = String(body.club_id ?? '').replace(/\D/g, '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !club) return json({ ok: false }, 400);
    await fs.set(`invitations/${email}`, { email, role: 'club_admin', club_id: club, club_name: String(body.club_name ?? '').slice(0, 80), team_id: null, status: 'pending', created_by: user.uid, created_at: new Date() } as any, false);
    await fs.set(`clubs/${club}`, { name: String(body.club_name ?? '').slice(0, 80), active: true } as any);
    return json({ ok: true });
  }

  if (path === '/admin/move-club') {
    // Rattacher tout un ancien club (identifiant périmé, club renommé) à son club actuel
    const from = String(body.from ?? ''), to = String(body.to ?? '').replace(/\D/g, ''), name = String(body.to_name ?? '').slice(0, 80);
    if (!from || !to || from === to) return json({ ok: false }, 400);
    let n = 0;
    for (const u of await fs.query('users', [])) {
      const sp = spacesOf(u);
      if (!Object.values(sp).some((s) => s.club_id === from)) continue;
      const moved = Object.fromEntries(Object.values(sp).map((s) => (s.club_id === from ? { ...s, club_id: to, club_name: name } : s)).map((s) => [key(s.club_id, s.role), s]));
      await save(u._path.split('/').pop(), u, moved, u.club_id === from ? key(to, u.role) : key(String(u.club_id), u.role));
      n++;
    }
    for (const col of ['players', 'teams', 'plays', 'invitations', 'hoopcamp_assign', 'joinCodes'])
      for (const d of await fs.query(col, [['club_id', 'EQUAL', from]])) { await fs.set(d._path, { club_id: to, ...(col === 'invitations' || col === 'joinCodes' ? { club_name: name } : {}) } as any); n++; }
    return json({ ok: true, n });
  }

  if (path === '/admin/remove-club-user') {
    const uid = String(body.uid ?? '').replace(/[^\w-]/g, '');
    if (!uid || uid === user.uid) return json({ ok: false }, 400);
    await fs.delete(`users/${uid}`);
    await sync(uid);
    return json({ ok: true });
  }

  if (path === '/admin/password-link') {
    // Mot de passe à (re)créer pour un compte : e-mail envoyé par Firebase, ou lien à transmettre soi-même (WhatsApp,
    // SMS) quand la messagerie de la personne bloque les e-mails. Le lien n'est ni enregistré ni journalisé.
    const uid = String(body.uid ?? '').replace(/[^\w-]/g, '');
    if (!uid) return json({ ok: false }, 400);
    const base = `https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts`;
    const headers = { Authorization: `Bearer ${await accessToken(env.FIREBASE_SERVICE_ACCOUNT)}`, 'Content-Type': 'application/json' };
    const look: any = await fetch(`${base}:lookup`, { method: 'POST', headers, body: JSON.stringify({ localId: [uid] }) }).then((r) => r.json()).catch(() => null);
    const email = look?.users?.[0]?.email;
    if (!email) return json({ ok: false, error: 'no-email' }, 404);
    const send = body.mode === 'email';
    const r = await fetch(`${base}:sendOobCode`, { method: 'POST', headers,
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, returnOobLink: !send, continueUrl: `${env.SITE_URL || 'https://behoop.be'}/app/` }) });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) return json({ ok: false, error: String(d?.error?.message ?? 'failed').slice(0, 60) }, 502);
    return json(send ? { ok: true } : { ok: true, link: d.oobLink ?? null });
  }

  if (path === '/admin/delete-account') {
    // Supprimer complètement un compte (connexion, profil BeHoop, espaces club)
    const uid = String(body.uid ?? '').replace(/[^\w-]/g, '');
    if (!uid || uid === user.uid) return json({ ok: false }, 400);
    await fs.delete(`users/${uid}`).catch(() => {});
    await fs.delete(`profiles/${uid}`).catch(() => {});
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:delete`, {
      method: 'POST', headers: { Authorization: `Bearer ${await accessToken(env.FIREBASE_SERVICE_ACCOUNT)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: uid }) });
    return json({ ok: true, auth: r.ok });
  }
  return null;
}

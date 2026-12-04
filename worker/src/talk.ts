// Annonces et discussions du club, côté serveur.
// Discussions : entre ADULTES seulement (admin du club, coachs, parents). Un joueur (et donc un enfant) n'y est jamais ajouté.
//  • coach : écrit aux autres coachs, aux admins et aux parents des joueurs de SES équipes ;
//  • admin du club : à tous les adultes du club ;
//  • parent : aux coachs des équipes de ses enfants et aux admins (pas aux autres parents, sauf dans un groupe créé par le staff).
import type { Firestore } from './firestore';
import { spacesOf } from './club';

type Role = 'club_admin' | 'coach' | 'parent' | 'player' | 'super_admin';
const ADULT: Role[] = ['club_admin', 'coach', 'parent'];
export interface Contact { uid: string; name: string; roles: Role[]; teams: string[] }

const idOf = (d: any) => String(d._path).split('/').pop()!;
/** « Prénom N. » : jamais le nom complet */
export const shortName = (n?: string) => { const p = String(n ?? '').trim().split(/\s+/).filter(Boolean); return p.length ? `${p[0].slice(0, 24)}${p[1] ? ` ${p[1][0].toUpperCase()}.` : ''}` : ''; };

/** Membres du club (comptes) avec leurs rôles et équipes dans CE club */
async function clubPeople(fs: Firestore, club: string) {
  const [a, b] = await Promise.all([fs.query('users', [['club_ids', 'ARRAY_CONTAINS', club]], { limit: 2000 }), fs.query('users', [['club_id', 'EQUAL', club]], { limit: 2000 })]);
  const out = new Map<string, { uid: string; name: string; roles: Set<Role>; coachTeams: Set<string> }>();
  for (const u of [...a, ...b]) {
    const uid = idOf(u);
    if (out.has(uid)) continue;
    const sp = Object.values(spacesOf(u)).filter((x: any) => String(x.club_id) === club);
    if (!sp.length) continue;
    out.set(uid, { uid, name: shortName(u.display_name), roles: new Set(sp.map((x: any) => x.role as Role)), coachTeams: new Set(sp.filter((x: any) => x.role === 'coach').flatMap((x: any) => (x.team_ids ?? []).map(String))) });
  }
  return out;
}

/** Les adultes à qui `me` peut écrire dans ce club (null : `me` n'est pas un adulte du club) */
export async function contactsOf(fs: Firestore, club: string, me: string, isAdmin: boolean): Promise<Contact[] | null> {
  const people = await clubPeople(fs, club), mine = people.get(me);
  const myRoles = mine?.roles ?? new Set<Role>();
  if (!isAdmin && !ADULT.some((r) => myRoles.has(r))) return null;
  const players = await fs.query('players', [['club_id', 'EQUAL', club]], { limit: 3000 });
  // Équipes de chaque parent (via les fiches de ses enfants)
  const parentTeams = new Map<string, Set<string>>();
  for (const p of players) for (const u of p.parent_uids ?? []) { if (!parentTeams.has(u)) parentTeams.set(u, new Set()); if (p.team_id) parentTeams.get(u)!.add(String(p.team_id)); }
  const isAdm = isAdmin || myRoles.has('club_admin'), isCoach = myRoles.has('coach');
  const myCoachTeams = mine?.coachTeams ?? new Set<string>(), myKidsTeams = parentTeams.get(me) ?? new Set<string>();
  const out: Contact[] = [];
  for (const p of people.values()) {
    if (p.uid === me) continue;
    const adultRoles = [...p.roles].filter((r) => ADULT.includes(r));
    if (!adultRoles.length) continue; // joueurs : jamais
    const pTeams = new Set([...p.coachTeams, ...(parentTeams.get(p.uid) ?? [])]);
    const staff = p.roles.has('club_admin') || p.roles.has('coach');
    let ok = isAdm;
    if (!ok && isCoach) ok = staff || [...(parentTeams.get(p.uid) ?? [])].some((t) => myCoachTeams.has(t));
    if (!ok && myRoles.has('parent')) ok = p.roles.has('club_admin') || [...p.coachTeams].some((t) => myKidsTeams.has(t));
    if (ok) out.push({ uid: p.uid, name: p.name || '—', roles: adultRoles, teams: [...pTeams] });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Nouvelle discussion (ou celle qui existe déjà entre les deux mêmes personnes) */
export async function newDiscussion(fs: Firestore, club: string, me: { uid: string; name: string }, isAdmin: boolean, body: any): Promise<{ id: string } | { error: string; status: number }> {
  const contacts = await contactsOf(fs, club, me.uid, isAdmin);
  if (!contacts) return { error: 'forbidden', status: 403 };
  const team = String(body.team_id ?? '').replace(/[^\w-]/g, '').slice(0, 40);
  let members: string[];
  let title = String(body.title ?? '').trim().slice(0, 80), kind = 'direct';
  if (team) {
    // Groupe « parents de l'équipe » : le coach de l'équipe ou l'admin du club
    const people = await clubPeople(fs, club), mine = people.get(me.uid);
    if (!isAdmin && !mine?.roles.has('club_admin') && !mine?.coachTeams.has(team)) return { error: 'forbidden', status: 403 };
    const [ps, tm] = await Promise.all([fs.query('players', [['team_id', 'EQUAL', team]], { limit: 200 }), fs.get<any>(`teams/${team}`)]);
    if (tm?.club_id && String(tm.club_id) !== club) return { error: 'forbidden', status: 403 };
    const ok = new Set(contacts.map((c) => c.uid));
    members = [...new Set([...ps.flatMap((p: any) => p.parent_uids ?? []), ...(tm?.coach_uids ?? [])].map(String).filter((u) => ok.has(u)))];
    kind = 'team';
    if (!title) title = String(body.team_label ?? '').slice(0, 60);
  } else {
    const want: string[] = (Array.isArray(body.uids) ? body.uids : []).map((x: unknown) => String(x)).slice(0, 30);
    const ok = new Map(contacts.map((c) => [c.uid, c]));
    members = [...new Set(want.filter((u) => ok.has(u)))];
    if (!members.length || members.length !== new Set(want).size) return { error: 'forbidden', status: 403 };
    if (members.length > 1) kind = 'group';
  }
  members = [...new Set([me.uid, ...members])];
  if (members.length < 2) return { error: 'empty', status: 400 };
  const names: Record<string, string> = { [me.uid]: me.name };
  for (const c of contacts) if (members.includes(c.uid)) names[c.uid] = c.name;
  if (kind === 'direct') {
    const other = members.find((u) => u !== me.uid)!;
    const mineAll = await fs.query('discussions', [['members', 'ARRAY_CONTAINS', me.uid]], { limit: 500 });
    const same = mineAll.find((d: any) => d.kind === 'direct' && String(d.club_id) === club && (d.members ?? []).length === 2 && d.members.includes(other));
    if (same) return { id: idOf(same) };
  }
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  await fs.set(`discussions/${id}`, { club_id: club, members, names, title, kind, team_id: team || null, by: me.uid, at: new Date(), seen: {} } as any, false);
  return { id };
}

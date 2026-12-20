// Envoi unique (yt-backfill.yml) des vidéos de match et Moments déjà dans BeHoop vers la chaîne YouTube BeHoop,
// rangés comme les nouvelles publications : playlist de l'équipe pour la saison, Seniors publics, Jeunes non répertoriés.
// MODE=compter (par défaut) : ne change rien, affiche seulement des totaux. MODE=envoyer : publie, une vidéo après l'autre
// (pas d'envois en parallèle : une playlist d'équipe n'est créée qu'une fois).
// Dépôt public : le journal ne contient que des totaux et des états (aucun identifiant, titre, nom ou adresse).
import { spawnSync } from 'node:child_process';
import { getAuth } from 'firebase-admin/auth';
import { admin, hasFirebase } from './lib/admin';
import { seasonOf, playlistTitle, ytPrivacy } from '../shared/ytBehoop';
import { teamLabel } from '../shared/teamLabel';

if (!hasFirebase()) { console.log('Secrets absents'); process.exit(0); }
const { db } = admin();
const SEND = process.env.MODE === 'envoyer';
const SUPER_ADMIN_EMAIL = 'q.theuninck@gmail.com';

if (!(await db.doc('config/ytChannel').get()).data()?.refreshToken) { console.log('Chaîne YouTube BeHoop non connectée : rien à faire.'); process.exit(0); }
const adminUid = (await getAuth().getUserByEmail(SUPER_ADMIN_EMAIL)).uid;

// Noms des équipes (club — équipe), comme les playlists créées par le serveur
const idx: any = await fetch('https://behoop.be/app-data/index.json').then((r) => r.json());
const teamName = new Map<number, string>();
for (const c of idx?.clubs ?? []) for (const t of c.teams ?? []) teamName.set(Number(t.id), `${c.name} — ${teamLabel(t)}`);
const titleOf = async (teamId: number) => teamName.get(teamId) ?? (await db.doc(`teamInfo/${teamId}`).get()).data()?.name ?? 'BeHoop';

const memberTeams = new Map<string, number[]>();
const teamsOf = async (uid: string) => {
  if (!memberTeams.has(uid)) memberTeams.set(uid, (await db.collectionGroup('members').where('uid', '==', uid).where('status', '==', 'accepted').get()).docs.map((d) => Number(d.data().teamId)));
  return memberTeams.get(uid)!;
};
const names = new Map<string, string>();
const nameOf = async (uid: string) => { if (!names.has(uid)) names.set(uid, String((await db.doc(`profiles/${uid}`).get()).data()?.displayName ?? '')); return names.get(uid)!; };

type Item = { path: string; vid: string; mid: string | null; teamId: number; youth: boolean; season: string; title: string; description: string; by: string };
const items: Item[] = [];
let already = 0, hidden = 0, noTeam = 0;
const videos = (await db.collection('matchVideos').where('status', '==', 'ready').get()).docs;
const byId = new Map(videos.map((d) => [d.id, d.data()]));
const isHidden = async (postId: string) => { const p = (await db.doc(`posts/${postId}`).get()).data(); return !!p?.hidden; };

async function teamFor(v: any): Promise<number> {
  let teamId = Number(v.teamIdPrivate ?? v.teamId ?? 0);
  if (!teamId) { const mine = await teamsOf(String(v.authorUid)); teamId = Number((v.teamIds ?? []).find((t: number) => mine.includes(Number(t))) ?? v.teamIds?.[0] ?? 0); }
  return teamId;
}
for (const d of videos) {
  const v = d.data();
  if (v.youtube?.channel === 'behoop' && ['done', 'queued', 'preparing', 'uploading', 'pending'].includes(v.youtube.status)) { already++; continue; }
  if (await isHidden(`video-${d.id}`)) { hidden++; continue; }
  const teamId = await teamFor(v); if (!teamId) { noTeam++; continue; }
  items.push({ path: `matchVideos/${d.id}`, vid: d.id, mid: null, teamId, youth: v.visibility === 'team', season: seasonOf(String(v.settings?.date ?? '')),
    title: String(v.title ?? 'Match').slice(0, 100), description: String(v.title ?? ''), by: String(v.authorUid) });
}
for (const d of (await db.collection('moments').where('status', '==', 'ready').get()).docs) {
  const m = d.data(), v = byId.get(String(m.matchVideoId));
  if (!v || !m.r2Key) continue;
  if (m.youtube?.channel === 'behoop' && ['done', 'queued', 'preparing', 'uploading', 'pending'].includes(m.youtube.status)) { already++; continue; }
  if (await isHidden(`moment-${d.id}`)) { hidden++; continue; }
  const teamId = await teamFor(v); if (!teamId) { noTeam++; continue; }
  items.push({ path: `moments/${d.id}`, vid: String(m.matchVideoId), mid: d.id, teamId, youth: v.visibility === 'team', season: seasonOf(String(v.settings?.date ?? '')),
    title: String(m.title || `${v.title} — Moment`).slice(0, 100), description: [m.text, v.title].filter(Boolean).join('\n\n'), by: String(m.authorUid ?? v.authorUid) });
}

// Totaux (aucune donnée personnelle)
const teams = [...new Set(items.map((x) => x.teamId))];
const youthTeams = [...new Set(items.filter((x) => x.youth).map((x) => x.teamId))];
let refusals = 0;
for (const t of youthTeams) refusals += (await db.collection(`teamMembers/${t}/members`).where('imageConsent', '==', false).get()).size;
console.log(`À envoyer : ${items.filter((x) => !x.mid).length} vidéos de match, ${items.filter((x) => x.mid).length} Moments`);
console.log(`  Jeunes (non répertoriées) : ${items.filter((x) => x.youth).length} · Seniors (publiques) : ${items.filter((x) => !x.youth).length}`);
console.log(`  Auteurs : ${new Set(items.map((x) => x.by)).size} · équipes : ${teams.length} (dont Jeunes : ${youthTeams.length}) · playlists : ${new Set(items.map((x) => `${x.teamId}_${x.season}`)).size}`);
console.log(`  Refus d'accord d'image enregistrés par des parents dans ces équipes Jeunes : ${refusals}`);
console.log(`Ignorées : déjà sur la chaîne BeHoop ${already}, masquées ${hidden}, équipe inconnue ${noTeam}`);
if (!SEND) { console.log('Mode compter : rien n’a été envoyé.'); process.exit(0); }

let ok = 0, ko = 0;
for (const [i, x] of items.entries()) {
  await db.doc(x.path).update({ youtube: { channel: 'behoop', status: 'queued', by: x.by, byName: await nameOf(x.by), reviewedBy: adminUid, teamId: x.teamId, youth: x.youth,
    privacy: ytPrivacy(x.youth), season: x.season, playlistTitle: playlistTitle(await titleOf(x.teamId), x.season), title: x.title, description: x.description, progress: 0, at: Date.now() } });
  const r = spawnSync('npx', ['tsx', 'ops/render/youtube.ts', x.vid, x.mid ?? ''], { stdio: 'inherit', env: process.env });
  const st = (await db.doc(x.path).get()).data()?.youtube?.status;
  if (r.status === 0 && st === 'done') ok++; else ko++;
  console.log(`[${i + 1}/${items.length}] ${x.mid ? 'Moment' : 'vidéo'} : ${st}`);
  if (/quota|Limite/i.test(String((await db.doc(x.path).get()).data()?.youtube?.error ?? ''))) { console.log('Limite YouTube du jour atteinte : arrêt, relancer demain.'); break; }
}
console.log(`Terminé : ${ok} publiées, ${ko} en erreur`);

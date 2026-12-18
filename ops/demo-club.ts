// Club de démonstration pour l'examen Google Play : le compte de test (et lui seul) devient coach de l'équipe seniors P3 du
// « BC Démo BeHoop », un club fictif (web/src/lib/demoClub.ts) avec des joueurs adultes inventés, des matchs amicaux et des entraînements.
// Aucune donnée réelle : prénoms inventés + initiale, adversaires inventés. Relancer le script remet les dates à jour.
// Le compte est retrouvé par l'empreinte SHA-256 de son adresse (l'adresse n'est pas écrite dans ce dépôt public).
// Journaux : totaux seulement.  Usage : npx tsx ops/demo-club.ts
import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { admin } from './lib/admin';

const EMAIL_SHA256 = '457218d794c58680e29abb90f03d232b42248cbfbfcc1068b433adb47cc0ae6d';
const CLUB = '-1', TEAM = '-11', CLUB_NAME = 'BC Démo BeHoop';
const GID0 = 8_000_000_000_000_001; // matchs amicaux de démo : 8e15 + 1…n (les vrais : 8e15 + horodatage × 100)

const { db } = admin();
const sha = (s: string) => createHash('sha256').update(s.trim().toLowerCase()).digest('hex');
let uid = '', email = '';
for (let page: string | undefined; !uid;) {
  const r = await getAuth().listUsers(1000, page);
  const u = r.users.find((x) => x.email && sha(x.email) === EMAIL_SHA256);
  if (u) { uid = u.uid; email = u.email!; }
  if (!(page = r.pageToken)) break;
}
if (!uid) { console.error('Compte de test introuvable (pas encore créé dans BeHoop ?).'); process.exit(1); }

const cur = (await db.doc(`users/${uid}`).get()).data();
if (cur?.club_id && String(cur.club_id) !== CLUB) { console.error('Ce compte est déjà membre d’un vrai club : rien n’est modifié.'); process.exit(1); }

const day = (n: number) => { const d = new Date(); d.setUTCHours(12, 0, 0, 0); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nextDow = (dow: number) => { const d = new Date(); return (dow - d.getUTCDay() + 7) % 7 || 7; }; // jours jusqu'au prochain jour « dow » (0 = dimanche)
const sat = nextDow(6), tue = nextDow(2), thu = nextDow(4);

// Remise à zéro des données de démo (seulement celles du club / de l'équipe de démo)
let removed = 0;
for (const [col, field, val] of [['players', 'club_id', CLUB], ['extraGames', 'team_id', TEAM], ['trainings', 'team_id', TEAM]] as const) {
  const q = await db.collection(col).where(field, '==', val).get();
  for (const d of q.docs) { await d.ref.delete(); removed++; }
}

const space = { club_id: CLUB, role: 'coach', club_name: CLUB_NAME, team_ids: [TEAM], children_player_ids: [] };
await db.doc(`users/${uid}`).set({
  role: 'coach', club_id: CLUB, club_name: CLUB_NAME, team_ids: [TEAM], display_name: 'Coach Démo', email,
  spaces: { [`${CLUB}~coach`]: space }, club_ids: [CLUB], coach_team_ids: [TEAM], admin_club_ids: [],
});
await db.doc(`teams/${TEAM}`).set({ club_id: CLUB, coach_uids: [uid] });

const players: [string, string, number][] = [['Thomas', 'M.', 4], ['Julien', 'V.', 5], ['Nicolas', 'D.', 7], ['Maxime', 'P.', 8], ['Antoine', 'R.', 9],
  ['Kevin', 'B.', 10], ['Olivier', 'L.', 11], ['Simon', 'G.', 12], ['Mehdi', 'F.', 13], ['Pierre', 'T.', 14]];
for (const [i, [prenom, nom, numero]] of players.entries())
  await db.doc(`players/demo-${i + 1}`).set({ club_id: CLUB, team_id: TEAM, account_uid: '', parent_uids: [], prenom, nom, numero });

const games: [number, string, boolean, number | null, number | null][] = [
  [sat - 21, 'Les Faucons', true, 58, 47], [sat - 14, 'Basket Rivière', false, 44, 51], [sat - 7, 'Étoile du Nord', true, 62, 39],
  [sat, 'Les Faucons', false, null, null], [sat + 7, 'Union des Collines', true, null, null], [sat + 14, 'Basket Rivière', true, null, null]];
for (const [i, [n, opp, home, us, them]] of games.entries())
  await db.collection('extraGames').add({ team_id: TEAM, club_id: CLUB, kind: 'amical', date: day(n), time: home ? '20:30' : '20:00', opp, home,
    location: home ? 'Salle de démonstration' : '', us, them, gid: GID0 + i, created_by: uid, created_at: new Date() });

let tr = 0;
for (const w of [0, 7, 14]) for (const [n, focus] of [[tue + w, 'Tirs et finitions'], [thu + w, 'Défense et transition']] as const) {
  await db.collection('trainings').add({ team_id: TEAM, date: day(n), start_time: '20:00', end_time: '21:30', location: 'Salle de démonstration',
    focus, created_by: uid, created_at: new Date() });
  tr++;
}
console.log(`Club de démo prêt : ${players.length} joueurs, ${games.length} matchs amicaux, ${tr} entraînements (anciens éléments retirés : ${removed}).`);

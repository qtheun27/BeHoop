// npm run seed:demo — remplit l'émulateur Firebase avec le match test (BC AMLL – Union Mons Hainaut, 10/10/2026, 11–94).
// Usage : firebase emulators:exec --only auth,firestore "npm run seed:demo && …"  (ou émulateurs déjà lancés)
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { demoSettings } from '../shared/demo';
import { settingsToStore } from '../shared/types';
import { chaptersToVtt } from '../shared/chapters';

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('⛔ seed:demo ne tourne que sur l’émulateur (FIRESTORE_EMULATOR_HOST).'); process.exit(1); }
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
initializeApp({ projectId: 'demo-behoop' });
const auth = getAuth(), db = getFirestore();
const users = JSON.parse(readFileSync('ops/fixtures/demo-users.json', 'utf8'));
const st = demoSettings('/docs/test');
const GAME = 465476, AMLL = 51656, MONS = 50757, CLUB_AMLL = 1374, CLUB_MONS = 1312;

const uid: Record<string, string> = {};
for (const k of ['responsable', 'parent', 'visiteur', 'joueur', 'admin']) {
  const u = users[k];
  const rec = await auth.getUserByEmail(u.email).catch(() => auth.createUser({ email: u.email, password: u.password, displayName: u.name, emailVerified: true }));
  uid[k] = rec.uid;
  await db.doc(`profiles/${rec.uid}`).set({ displayName: u.name, ageConfirmed: true, onboarded: true, notifPrefs: {}, createdAt: new Date() });
  for (const c of [CLUB_AMLL, CLUB_MONS]) await db.doc(`follows/${rec.uid}/items/club-${c}`).set({ type: 'club', refId: c, uid: rec.uid, mutedTeams: [], createdAt: new Date() });
}
for (const [t, c, n, cat] of [[AMLL, CLUB_AMLL, 'PU14H BC AMLL A', 'PU14H A'], [MONS, CLUB_MONS, 'PU14H Union Mons-Hainaut', 'PU14H']] as const)
  await db.doc(`teamInfo/${t}`).set({ awbbId: t, clubId: c, name: n, category: cat, ageGroup: 'jeunes' });
await db.doc(`teamMembers/${AMLL}/members/${uid.responsable}`).set({ uid: uid.responsable, teamId: AMLL, role: 'responsable', status: 'accepted', displayName: users.responsable.name, createdAt: new Date() });
await db.doc(`teamMembers/${AMLL}/members/${uid.parent}`).set({ uid: uid.parent, teamId: AMLL, role: 'membre', status: 'accepted', relation: 'parent', child: 'Léo', displayName: users.parent.name, message: 'Je suis la maman de Léo', createdAt: new Date() });

const base = { clubId: CLUB_AMLL, teamIds: [AMLL, MONS], targets: [`t:${AMLL}`, `t:${MONS}`, `c:${CLUB_AMLL}`, `c:${CLUB_MONS}`], hidden: false, reactions: {} };
await db.doc(`posts/score-${GAME}`).set({ ...base, type: 'score', authorUid: null, authorName: 'BeHoop', visibility: 'public', teamIdPrivate: null, createdAt: new Date('2026-10-10T15:00:00+02:00'),
  payload: { gameId: GAME, date: st.date, time: st.time, competition: st.competition, official: true,
    home: { id: AMLL, name: st.home.name, logo: st.home.logo, color: st.home.color, score: 11 }, away: { id: MONS, name: st.away.name, logo: st.away.logo, color: st.away.color, score: 94 } } });
await db.doc('posts/demo-photos').set({ ...base, teamIds: [AMLL], targets: [`t:${AMLL}`, `c:${CLUB_AMLL}`], type: 'photo', authorUid: uid.responsable, authorName: users.responsable.name,
  visibility: 'team', teamIdPrivate: AMLL, createdAt: new Date('2026-10-10T15:30:00+02:00'),
  payload: { text: 'Quelques photos du match de samedi 💪', teamLabel: 'BC AMLL · U14 A', photos: ['q1_1', 'q2_1', 'q3_1'].map((p) => ({ key: `/docs/test/photos/${p}.jpg` })) } });
await db.doc('posts/demo-message').set({ ...base, teamIds: [], targets: [`c:${CLUB_AMLL}`], type: 'message', authorUid: uid.responsable, authorName: users.responsable.name,
  visibility: 'public', teamIdPrivate: null, createdAt: new Date('2026-10-11T10:00:00+02:00'), payload: { text: 'Entraînement déplacé à 18 h mercredi.', teamLabel: 'BC AMLL (club)' } });
// Vidéo de match prête (fichiers HLS produits par « npm run render:local -- out/demo-job », servis en local)
const chapters = [{ title: 'Avant-match', start: 0, end: 6 }, { title: 'Q1', start: 6, end: 18.8 }, { title: 'Q2', start: 18.8, end: 31.6 }, { title: 'Q3', start: 31.6, end: 44.4 }, { title: 'Q4', start: 44.4, end: 52.2 }, { title: 'Fin', start: 52.2, end: 60.2 }];
void chaptersToVtt;
await db.doc('matchVideos/demo').set({ matchAwbbId: GAME, authorUid: uid.responsable, authorName: users.responsable.name, teamIds: [AMLL, MONS], visibility: 'team', teamIdPrivate: AMLL,
  status: 'ready', version: 1, title: st.title, settings: settingsToStore(st), media: [], voteUntil: new Date(Date.now() + 48 * 3600e3),
  hls: { masterKey: '/out/render/demo/hls/master.m3u8', posterKey: '/out/render/demo/hls/poster.jpg', duration: 60, chapters } });
await db.doc('renderJobs/demo').set({ matchVideoId: 'demo', authorUid: uid.responsable, status: 'done', progress: 100, step: 'Vidéo prête' });
await db.doc('posts/video-demo').set({ ...base, type: 'video', authorUid: uid.responsable, authorName: users.responsable.name, visibility: 'team', teamIdPrivate: AMLL,
  createdAt: new Date('2026-10-10T18:00:00+02:00'), payload: { matchVideoId: 'demo', title: st.title, duration: 60, posterKey: '/out/render/demo/hls/poster.jpg', score: '11 – 94' } });
// Espace Club (BC AMLL) : coach = responsable, parent de Léo (sans compte), joueur avec compte (Noah), admin du club
const T = String(AMLL), C = String(CLUB_AMLL);
await db.doc(`users/${uid.responsable}`).set({ role: 'coach', club_id: C, team_ids: [T], display_name: users.responsable.name, email: users.responsable.email });
await db.doc(`users/${uid.parent}`).set({ role: 'parent', club_id: C, children_player_ids: ['leo'], display_name: users.parent.name, email: users.parent.email });
await db.doc(`users/${uid.joueur}`).set({ role: 'player', club_id: C, display_name: users.joueur.name, email: users.joueur.email });
await db.doc(`users/${uid.admin}`).set({ role: 'club_admin', club_id: C, display_name: users.admin.name, email: users.admin.email });
await db.doc(`teams/${T}`).set({ club_id: C, coach_uids: [uid.responsable] });
// Discussion privée coach ↔ parent (créée par le serveur dans la vraie vie)
await db.doc('discussions/demo').set({ club_id: C, members: [uid.responsable, uid.parent], names: { [uid.responsable]: 'Quentin T.', [uid.parent]: 'Marie D.' }, title: '', kind: 'direct', team_id: null, by: uid.responsable, at: new Date(), seen: {} });
await db.doc('players/leo').set({ club_id: C, team_id: T, account_uid: '', parent_uids: [uid.parent], prenom: 'Léo', nom: 'D.' });
await db.doc(`players/${uid.joueur}`).set({ club_id: C, team_id: T, account_uid: uid.joueur, parent_uids: [], prenom: 'Noah', nom: 'B.' });
// Certificat médical expiré (rappel dans Équipe › Joueurs)
await db.doc(`players/${uid.joueur}/private/identity`).set({ birth_date: '2012-05-14', birth_place: 'Namur', cert_until: '2026-01-31', by: uid.responsable });
await db.doc(`invitations/${users.visiteur.email}`).set({ email: users.visiteur.email, role: 'player', club_id: C, club_name: 'BC AMLL', team_id: T, status: 'pending' });
const day0 = new Date(); const iso = (n: number) => new Date(day0.getTime() - n * 864e5).toISOString().slice(0, 10);
await db.doc(`hoopcamp/${uid.joueur}`).set({ player_id: uid.joueur, profile: { age: 'U14', level: 2, hand: 'droite', basket: 'panier', space: 'moyen', surface: 'exterieur', equip: ['ballon', 'mur', 'plots'], minutes: 30, days: 5, goals: ['dribble', 'tir'] },
  program: { id: 'camp-1', name: 'Camp Vacances 1 semaine', start: iso(2), end: null, from: 'player', by: uid.joueur } });
// Deux jours d'entraînement : un validé par le coach, un en attente
const it = (ex: string, phase: string) => ({ ex, phase, dose: { sets: 2, reps: 10, rest: 15 }, sec: 90, kind: 'new' });
await db.doc(`hoopcamp/${uid.joueur}/days/${iso(2)}`).set({ date: iso(2), program: 'camp-1', team_id: T, items: [it('ech-montees-genoux', 'echauffement'), it('dri-pound-bas', 'technique'), it('tir-mikan-tir', 'technique'), it('ret-quadriceps', 'retour')],
  checks: { 'ech-montees-genoux': 1, 'dri-pound-bas': 1, 'tir-mikan-tir': 1, 'ret-quadriceps': 1 }, note: 'Mon pound main gauche est encore trop haut.',
  ratings: { 'dri-pound-bas': { r: 'correct', by: uid.responsable, name: users.responsable.name, msg: 'Plus bas !' }, 'tir-mikan-tir': { r: 'maitrise', by: uid.responsable, name: users.responsable.name } } });
await db.doc(`hoopcamp/${uid.joueur}/days/${iso(1)}`).set({ date: iso(1), program: 'camp-1', team_id: T, items: [it('ech-talons-fesses', 'echauffement'), it('dri-crossover-sur-place', 'technique'), it('fin-mikan', 'technique'), it('ret-ischios', 'retour')],
  checks: { 'ech-talons-fesses': 1, 'dri-crossover-sur-place': 1, 'fin-mikan': 1 } });
await db.collection('trainings').doc('demo-tr').set({ team_id: T, date: iso(-2), start_time: '18:00', end_time: '19:30', location: 'Salle de Loncin', created_by: uid.responsable });
// Entraînement passé (il y a 3 jours) : présences à prendre
await db.collection('trainings').doc('demo-tr-passe').set({ team_id: T, date: iso(3), start_time: '18:00', end_time: '19:30', location: 'Salle de Loncin', created_by: uid.responsable });
// Feuilles de stats terminées (équipe AMLL) : pour le tableau de bord Stats de l'Espace Club et la fiche visuelle d'un match
{
  const roster = [{ k: 'leo', n: '4', name: 'Léo', pid: 'leo', uids: [uid.parent] }, { k: 'noah', n: '7', name: 'Noah', pid: uid.joueur, uids: [uid.joueur] },
    { k: 'tom', n: '9', name: 'Tom' }, { k: 'adam', n: '11', name: 'Adam' }, { k: 'sami', n: '14', name: 'Sami' }];
  // Actions par joueur : [2 réussis, 2 ratés, 3 réussis, 3 ratés, LF réussis, LF ratés, reb off, reb def, passes, interceptions, pertes, contres, fautes]
  const plan: Record<string, number[][]> = {
    465464: [[3, 4, 0, 1, 2, 1, 1, 3, 2, 1, 2, 0, 2], [1, 5, 1, 3, 0, 2, 0, 1, 4, 2, 3, 0, 1], [2, 2, 0, 0, 1, 1, 2, 5, 0, 0, 1, 1, 3], [1, 3, 0, 0, 0, 0, 0, 2, 1, 0, 2, 0, 1], [0, 2, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0]],
    465552: [[4, 3, 1, 1, 3, 1, 1, 4, 3, 2, 1, 0, 2], [2, 4, 0, 2, 1, 1, 0, 2, 5, 1, 2, 0, 2], [3, 3, 0, 0, 0, 2, 3, 6, 1, 0, 2, 2, 4], [0, 2, 0, 0, 2, 0, 0, 1, 0, 1, 1, 0, 0], [1, 1, 0, 0, 0, 0, 0, 2, 1, 0, 0, 0, 1]],
    [GAME]: [[5, 2, 1, 2, 2, 0, 2, 5, 3, 3, 1, 1, 1], [2, 3, 2, 2, 1, 1, 0, 2, 6, 2, 2, 0, 2], [2, 4, 0, 0, 1, 1, 2, 7, 1, 1, 1, 2, 3], [1, 1, 0, 1, 1, 1, 0, 1, 2, 0, 1, 0, 2], [1, 2, 0, 0, 0, 0, 1, 2, 0, 1, 0, 0, 1]],
  };
  const K = ['2+', '2-', '3+', '3-', '1+', '1-', 'ro', 'rd', 'pd', 'in', 'bp', 'ct', 'f'];
  const meta: Record<string, { s: number; d: string; o: string }> = { 465464: { s: 6357, d: '2026-09-12', o: 'JS Luttre' }, 465552: { s: 6357, d: '2026-09-05', o: "B.C. L'9 Flénu-Frameries" }, [GAME]: { s: 6357, d: '2026-10-10', o: 'Mons' } };
  const teamGames: { g: number; d: string; o: string; s: boolean; l: Record<string, number> }[] = [];
  for (const [gid, rows] of Object.entries(plan)) {
    const ev: { p: string; k: string; q: number; t: number }[] = [];
    rows.forEach((r, i) => r.forEach((n, j) => { for (let x = 0; x < n; x++) ev.push({ p: roster[i].k, k: K[j], q: 1 + (ev.length % 4), t: 1_700_000_000_000 + ev.length }); }));
    const m = meta[gid];
    await db.doc(`liveStats/${gid}_${AMLL}`).set({ gameId: Number(gid), teamId: AMLL, roster, ev, q: 4, keeper: uid.responsable, keeperName: users.responsable.name, status: 'final', date: m.d, opp: m.o, serie: m.s, updatedAt: new Date() });
    // Lignes lisibles par le joueur / le parent (publiées à la fin de la feuille), et bilan de l'équipe sans noms
    const line = (r: number[]) => ({ pts: 2 * r[0] + 3 * r[2] + r[4], m2: r[0], a2: r[0] + r[1], m3: r[2], a3: r[2] + r[3], m1: r[4], a1: r[4] + r[5], ro: r[6], rd: r[7], r: 0, pd: r[8], in: r[9], bp: r[10], ct: r[11], f: r[12] });
    for (const i of [0, 1]) {
      const p = roster[i];
      await db.doc(`statLines/${gid}_${AMLL}_${p.k}`).set({ gameId: Number(gid), teamId: AMLL, k: p.k, n: p.n, name: p.name, uids: p.uids, pid: p.pid, line: line(rows[i]), date: m.d, opp: m.o, serie: m.s });
    }
    const sum = rows.reduce((acc, r) => acc.map((x, j) => x + r[j]), new Array(13).fill(0));
    teamGames.push({ g: Number(gid), d: m.d, o: m.o, s: true, l: line(sum) });
  }
  await db.doc(`teamStats/${AMLL}`).set({ teamId: AMLL, games: teamGames });
  await db.doc(`teamSettings/${AMLL}`).set({ teamId: AMLL, team: true, players: true, by: uid.responsable, updatedAt: new Date() });
  // Sami : fiche en U12 (PU12HM A), surclassé en U14 → reste dans les stats U14 avec la pastille « PU12HM A ↑ »
  await db.doc('teams/51650').set({ club_id: C });
  await db.doc('players/sami').set({ club_id: C, team_id: '51650', account_uid: '', parent_uids: [], prenom: 'Sami', nom: 'L.' });
  await db.doc(`teamRosters/${AMLL}`).set({ teamId: AMLL, roster, links: { leo: 'leo', noah: uid.joueur, sami: 'sami' } });
}
console.log('✅ Démo chargée :', Object.entries(users).filter(([k]) => k !== '_note').map(([k, u]: any) => `${k} = ${u.email}`).join(' · '));

// Tests des règles Firestore sur l'émulateur : npm run test:rules
import { readFileSync } from 'node:fs';
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, getDocs, collection, collectionGroup, query, where, writeBatch, increment, deleteDoc, serverTimestamp, deleteField } from 'firebase/firestore';

let env: RulesTestEnvironment;
const U12 = 51653, SEN = 50741;
const ADMIN = { email: 'q.theuninck@gmail.com', email_verified: true };

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-behoop', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const u of ['alice', 'bob', 'carol', 'resp', 'banned']) await setDoc(doc(db, 'profiles', u), { displayName: u, ageConfirmed: true, banned: u === 'banned' });
    await setDoc(doc(db, 'teamInfo', String(U12)), { ageGroup: 'jeunes', awbbId: U12 });
    await setDoc(doc(db, 'teamInfo', String(SEN)), { ageGroup: 'seniors', awbbId: SEN });
    await setDoc(doc(db, 'teamMembers', String(U12), 'members', 'alice'), { uid: 'alice', teamId: U12, role: 'membre', status: 'accepted' });
    await setDoc(doc(db, 'teamMembers', String(U12), 'members', 'resp'), { uid: 'resp', teamId: U12, role: 'responsable', status: 'accepted' });
    await setDoc(doc(db, 'teamMembers', String(U12), 'members', 'carol'), { uid: 'carol', teamId: U12, role: 'membre', status: 'pending' });
    await setDoc(doc(db, 'posts', 'private1'), { type: 'photo', authorUid: 'alice', teamIds: [U12], targets: [`t:${U12}`], visibility: 'team', teamIdPrivate: U12, hidden: false, reactions: {}, payload: {} });
    await setDoc(doc(db, 'posts', 'score-1'), { type: 'score', authorUid: null, teamIds: [U12], targets: [`t:${U12}`], visibility: 'public', teamIdPrivate: null, hidden: false, reactions: {}, payload: {} });
  });
});
const as = (u: string, extra = {}) => env.authenticatedContext(u, extra).firestore();
const photoPost = (author: string, team: number, visibility: 'team' | 'public') => ({
  type: 'photo', authorUid: author, authorName: 'x', clubId: 1, teamIds: [team], targets: [`t:${team}`], visibility, teamIdPrivate: visibility === 'team' ? team : null,
  hidden: false, reactions: {}, payload: { text: 'Bravo', photos: [{ key: 'k' }] }, createdAt: new Date(),
});

describe('Visibilité Jeunes / Seniors', () => {
  it('un post 🔒 n’est lisible que par les membres acceptés', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'posts', 'private1')));
    await assertFails(getDoc(doc(as('bob'), 'posts', 'private1')));
    await assertFails(getDoc(doc(as('carol'), 'posts', 'private1'))); // demande en attente
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'posts', 'private1')));
    await assertSucceeds(getDoc(doc(as('x', ADMIN), 'posts', 'private1')));
  });
  it('requête du fil privé autorisée seulement pour les membres', async () => {
    const q = (db: ReturnType<typeof as>) => getDocs(query(collection(db, 'posts'), where('visibility', '==', 'team'), where('teamIdPrivate', 'in', [U12])));
    await assertSucceeds(q(as('alice')));
    await assertFails(q(as('bob')));
  });
  it('impossible de publier une photo de jeunes en public', async () => {
    await assertFails(setDoc(doc(as('alice'), 'posts', 'p1'), photoPost('alice', U12, 'public')));
    await assertSucceeds(setDoc(doc(as('alice'), 'posts', 'p2'), photoPost('alice', U12, 'team')));
  });
  it('un non-membre ne peut pas publier dans une Équipe 🔒', async () => {
    await assertFails(setDoc(doc(as('bob'), 'posts', 'p3'), photoPost('bob', U12, 'team')));
  });
  it('photo Seniors publique par tout compte ; équipe inconnue = Jeunes', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'posts', 'p4'), photoPost('bob', SEN, 'public')));
    await assertFails(setDoc(doc(as('bob'), 'posts', 'p5'), photoPost('bob', 99999, 'public')));
  });
  it('un compte banni ne publie pas ; on ne publie pas au nom d’un autre', async () => {
    await assertFails(setDoc(doc(as('banned'), 'posts', 'p6'), photoPost('banned', SEN, 'public')));
    await assertFails(setDoc(doc(as('bob'), 'posts', 'p7'), photoPost('alice', SEN, 'public')));
  });
  it('posts automatiques (score) : écriture interdite aux clients', async () => {
    await assertFails(setDoc(doc(as('bob'), 'posts', 'score-2'), { ...photoPost('bob', SEN, 'public'), type: 'score' }));
    await assertSucceeds(getDoc(doc(as('bob'), 'posts', 'score-1')));
  });
});

describe('Visibilité club (access/{uid} écrit par le serveur)', () => {
  const grant = (u: string, teams: number[], until = new Date(Date.now() + 3600_000)) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'access', u), { teams, until }));
  it('un membre du club (autre équipe) lit le fil, les vidéos et les Moments de l’équipe', async () => {
    await grant('bob', [SEN, U12]);
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'matchVideos', 'vc'), { authorUid: 'alice', visibility: 'team', teamIdPrivate: U12, status: 'ready', matchAwbbId: 7 });
      await setDoc(doc(c.firestore(), 'moments', 'm1'), { matchVideoId: 'vc', status: 'ready' });
    });
    await assertSucceeds(getDoc(doc(as('bob'), 'posts', 'private1')));
    await assertSucceeds(getDocs(query(collection(as('bob'), 'posts'), where('visibility', '==', 'team'), where('teamIdPrivate', 'in', [SEN, U12]))));
    await assertSucceeds(getDoc(doc(as('bob'), 'matchVideos', 'vc')));
    await assertSucceeds(getDoc(doc(as('bob'), 'moments', 'm1')));
  });
  it('accès expiré ou équipe absente de la liste : refusé', async () => {
    await grant('bob', [U12], new Date(Date.now() - 1000));
    await assertFails(getDoc(doc(as('bob'), 'posts', 'private1')));
    await grant('bob', [SEN]);
    await assertFails(getDoc(doc(as('bob'), 'posts', 'private1')));
  });
  it('la liste n’est lisible que par soi et jamais écrite par l’appli', async () => {
    await grant('bob', [SEN]);
    await assertSucceeds(getDoc(doc(as('bob'), 'access', 'bob')));
    await assertFails(getDoc(doc(as('alice'), 'access', 'bob')));
    await assertFails(setDoc(doc(as('bob'), 'access', 'bob'), { teams: [U12], until: new Date(Date.now() + 3600_000) }));
  });
  it('le club voit mais ne publie pas dans l’équipe', async () => {
    await grant('bob', [U12]);
    await assertFails(setDoc(doc(as('bob'), 'posts', 'pc'), photoPost('bob', U12, 'team')));
  });
});

describe('Playlists YouTube BeHoop', () => {
  it('Seniors : tout compte ; Jeunes : le club ; écriture serveur seulement', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'ytPlaylists', `${SEN}_2026-2027`), { teamId: SEN, season: '2026-2027', playlistId: 'PL1', url: 'u' });
      await setDoc(doc(c.firestore(), 'ytPlaylists', `${U12}_2026-2027`), { teamId: U12, season: '2026-2027', playlistId: 'PL2', url: 'u' });
    });
    await assertSucceeds(getDoc(doc(as('bob'), 'ytPlaylists', `${SEN}_2026-2027`)));
    await assertFails(getDoc(doc(as('bob'), 'ytPlaylists', `${U12}_2026-2027`)));
    await assertSucceeds(getDoc(doc(as('alice'), 'ytPlaylists', `${U12}_2026-2027`)));
    await assertSucceeds(getDocs(query(collection(as('alice'), 'ytPlaylists'), where('teamId', '==', U12))));
    await assertSucceeds(getDocs(query(collection(as('bob'), 'ytPlaylists'), where('teamId', '==', SEN))));
    await assertFails(setDoc(doc(as('alice'), 'ytPlaylists', 'x'), { teamId: U12 }));
  });
});

describe('Masquage', () => {
  it('retrait parent immédiat par un membre ; pas par un non-membre', async () => {
    const hide = (u: string) => updateDoc(doc(as(u), 'posts', 'private1'), { hidden: true, hiddenReason: 'parent', hiddenBy: u, hiddenAt: new Date() });
    await assertFails(hide('bob'));
    await assertSucceeds(hide('resp'));
  });
  it('seul le super admin réactive', async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), 'posts', 'private1'), { hidden: true }));
    await assertFails(updateDoc(doc(as('alice'), 'posts', 'private1'), { hidden: false }));
    await assertSucceeds(updateDoc(doc(as('x', ADMIN), 'posts', 'private1'), { hidden: false }));
  });
  it('un utilisateur ne masque pas le post d’un autre (public)', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'posts', 'score-1'), { hidden: true, hiddenReason: 'auteur', hiddenBy: 'bob', hiddenAt: new Date() }));
  });
});

describe('Réactions', () => {
  it('réaction + compteur dans la même écriture', async () => {
    const db = as('bob'); const b = writeBatch(db);
    b.set(doc(db, 'posts', 'score-1', 'reactions', 'bob'), { emoji: '🔥' });
    b.update(doc(db, 'posts', 'score-1'), { 'reactions.🔥': increment(1) });
    await assertSucceeds(b.commit());
  });
  it('compteur seul refusé', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'posts', 'score-1'), { 'reactions.🔥': increment(5) }));
  });
});

describe('Équipes 🔒', () => {
  it('demande pour soi uniquement, en attente', async () => {
    const req = (u: string, target: string, status = 'pending') => setDoc(doc(as(u), 'teamMembers', String(U12), 'members', target), { uid: target, teamId: U12, role: 'membre', status, message: 'Je suis le papa de…' });
    await assertSucceeds(req('bob', 'bob'));
    await assertFails(req('bob', 'dave'));
    await assertFails(setDoc(doc(as('bob'), 'teamMembers', String(SEN), 'members', 'bob'), { uid: 'bob', teamId: SEN, role: 'responsable', status: 'accepted' }));
  });
  it('seul un responsable accepte', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'teamMembers', String(U12), 'members', 'carol'), { status: 'accepted' }));
    await assertSucceeds(updateDoc(doc(as('resp'), 'teamMembers', String(U12), 'members', 'carol'), { status: 'accepted' }));
    // Il ne nomme pas de responsable : ce statut vient du rôle de coach ou d'admin du club
    await assertFails(updateDoc(doc(as('resp'), 'teamMembers', String(U12), 'members', 'carol'), { role: 'responsable' }));
  });
  it('un membre peut quitter, un responsable peut retirer', async () => {
    await assertSucceeds(deleteDoc(doc(as('alice'), 'teamMembers', String(U12), 'members', 'alice')));
    await assertSucceeds(deleteDoc(doc(as('resp'), 'teamMembers', String(U12), 'members', 'carol')));
  });
  it('le super admin liste toutes les demandes en attente, pas les autres', async () => {
    const q = (db: ReturnType<typeof as>) => getDocs(query(collectionGroup(db, 'members'), where('status', '==', 'pending')));
    await assertSucceeds(q(as('x', ADMIN)));
    await assertFails(q(as('bob')));
  });
  it('mes adhésions via collectionGroup', async () => {
    await assertSucceeds(getDocs(query(collection(as('alice'), 'teamMembers', String(U12), 'members'))));
  });
});

describe('Profils, signalements, score en direct', () => {
  it('profil privé ; pas d’auto-débannissement', async () => {
    await assertFails(getDoc(doc(as('bob'), 'profiles', 'alice')));
    await assertFails(updateDoc(doc(as('banned'), 'profiles', 'banned'), { banned: false }));
  });
  it('signalement', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'reports', 'score-1_bob'), { postId: 'score-1', reporterUid: 'bob', reason: 'Spam', status: 'open' }));
    await assertFails(getDocs(collection(as('bob'), 'reports')));
  });
  it('score en direct : valeurs plausibles, auteur = soi', async () => {
    const live = (u: string, home: number) => setDoc(doc(as(u), 'liveScores', '123'), { home, away: 2, quarter: 1, updatedBy: u, history: [], status: 'live' });
    await assertSucceeds(live('bob', 10));
    await assertFails(live('bob', -1));
    await assertFails(setDoc(doc(as('bob'), 'liveScores', '124'), { home: 1, away: 2, quarter: 1, updatedBy: 'alice', history: [] }));
  });
});

describe('Vidéos de match dans les cartes de résultat (requêtes de lib/matchVideos.ts)', () => {
  const mv = (vis: 'team' | 'public', team: number | null, author = 'resp') => ({ matchAwbbId: 123, status: 'ready', visibility: vis, teamIdPrivate: team, authorUid: author, teamIds: [team ?? SEN] });
  const base = (db: ReturnType<typeof as>) => [collection(db, 'matchVideos'), where('matchAwbbId', 'in', [123, 124]), where('status', '==', 'ready')] as const;
  it('membre : vidéo de son équipe ; non-membre : refusé ; publique : tout compte ; la requête sans filtre est refusée', async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'matchVideos', 'v1'), mv('team', U12)); await setDoc(doc(c.firestore(), 'matchVideos', 'v2'), mv('public', null)); });
    const team = (u: string) => { const [c, ...w] = base(as(u)); return getDocs(query(c, ...w, where('teamIdPrivate', '==', U12))); };
    const pub = (u: string) => { const [c, ...w] = base(as(u)); return getDocs(query(c, ...w, where('visibility', '==', 'public'))); };
    const mine = (u: string) => { const [c, ...w] = base(as(u)); return getDocs(query(c, ...w, where('authorUid', '==', u))); };
    const all = (u: string, x = {}) => { const [c, ...w] = base(as(u, x)); return getDocs(query(c, ...w)); };
    expect((await assertSucceeds(team('alice'))).size).toBe(1);
    await assertFails(team('bob'));
    expect((await assertSucceeds(pub('bob'))).size).toBe(1);
    await assertSucceeds(mine('resp'));
    await assertFails(all('alice'));
    expect((await assertSucceeds(all('x', ADMIN))).size).toBe(2);
  });
});

describe('Feuille de stats (option : stats des joueurs réservées)', () => {
  const sheet = (u: string, extra = {}) => ({ gameId: 123, teamId: U12, roster: [{ k: 'p1', n: '7', name: 'Léo', uids: ['bob'] }], ev: [{ p: 'p1', k: '2+', q: 1, t: 1 }], q: 1, keeper: u, keeperName: u, status: 'live', ...extra });
  const line = { gameId: 123, teamId: U12, k: 'p1', n: '7', name: 'Léo', uids: ['bob'], line: { pts: 2 }, date: '2026-12-01', opp: 'X' };
  it('avant création : un membre peut écouter ; un non-membre non', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'liveStats', `123_${U12}`)));
    await assertFails(getDoc(doc(as('bob'), 'liveStats', `123_${U12}`)));
  });
  it('feuille complète : celui qui la tient et le responsable ; pas les autres membres', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'liveStats', `123_${U12}`), sheet('alice')));
    await assertSucceeds(getDoc(doc(as('alice'), 'liveStats', `123_${U12}`)));
    await assertSucceeds(getDoc(doc(as('resp'), 'liveStats', `123_${U12}`)));
    await assertSucceeds(getDoc(doc(as('x', ADMIN), 'liveStats', `123_${U12}`)));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'teamMembers', String(U12), 'members', 'dave'), { uid: 'dave', teamId: U12, role: 'membre', status: 'accepted' }));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'profiles', 'dave'), { displayName: 'dave', ageConfirmed: true }));
    await assertFails(getDoc(doc(as('dave'), 'liveStats', `123_${U12}`)));
    await assertFails(getDoc(doc(as('carol'), 'liveStats', `123_${U12}`)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'liveStats', `123_${U12}`)));
  });
  it('liste de la saison : responsable seulement', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'liveStats', `123_${U12}`), sheet('alice')));
    const q = (u: string) => getDocs(query(collection(as(u), 'liveStats'), where('teamId', '==', U12)));
    await assertSucceeds(q('resp'));
    await assertFails(q('alice'));
  });
  it('reprise : le responsable oui, un simple membre non ; pas au nom d’un autre', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'liveStats', `123_${U12}`), sheet('alice')));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'teamMembers', String(U12), 'members', 'dave'), { uid: 'dave', teamId: U12, role: 'membre', status: 'accepted' }));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'profiles', 'dave'), { displayName: 'dave', ageConfirmed: true }));
    await assertFails(setDoc(doc(as('dave'), 'liveStats', `123_${U12}`), sheet('dave')));
    await assertFails(setDoc(doc(as('alice'), 'liveStats', `123_${U12}`), sheet('resp')));
    await assertFails(setDoc(doc(as('alice'), 'liveStats', `999_${U12}`), sheet('alice')));
    await assertSucceeds(setDoc(doc(as('resp'), 'liveStats', `123_${U12}`), sheet('resp')));
    await assertFails(setDoc(doc(as('bob'), 'liveStats', `124_${U12}`), sheet('bob')));
  });
  it('ligne d’un joueur : son compte relié et le responsable ; écrite par celui qui tient la feuille', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'liveStats', `123_${U12}`), sheet('alice')));
    await assertSucceeds(setDoc(doc(as('alice'), 'statLines', `123_${U12}_p1`), line));
    await assertFails(setDoc(doc(as('resp'), 'statLines', `123_${U12}_p1`), line)); // ne tient pas la feuille
    await assertSucceeds(getDoc(doc(as('bob'), 'statLines', `123_${U12}_p1`)));
    await assertSucceeds(getDoc(doc(as('resp'), 'statLines', `123_${U12}_p1`)));
    await assertFails(getDoc(doc(as('carol'), 'statLines', `123_${U12}_p1`)));
    await assertSucceeds(getDocs(query(collection(as('bob'), 'statLines'), where('uids', 'array-contains', 'bob'), where('teamId', '==', U12))));
  });
  it('visibilité des stats : réglée par le responsable ; « Stats joueur » coupé → le joueur ne voit plus ses lignes', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'liveStats', `123_${U12}`), sheet('alice')));
    await assertSucceeds(setDoc(doc(as('alice'), 'statLines', `123_${U12}_p1`), line));
    const set = { teamId: U12, team: true, players: false };
    await assertFails(setDoc(doc(as('alice'), 'teamSettings', String(U12)), { ...set, by: 'alice' })); // simple membre
    await assertFails(setDoc(doc(as('resp'), 'teamSettings', String(U12)), { ...set, by: 'alice' }));
    await assertSucceeds(setDoc(doc(as('resp'), 'teamSettings', String(U12)), { ...set, by: 'resp' }));
    await assertSucceeds(setDoc(doc(as('resp'), 'teamSettings', String(U12)), { ...set, by: 'resp', th: { rel: [130, 70], p2: [50, 35], p3: [35, 25], p1: [70, 55] } }));
    await assertFails(setDoc(doc(as('resp'), 'teamSettings', String(U12)), { ...set, by: 'resp', th: { rel: [70, 130] } })); // incohérent
    await assertFails(setDoc(doc(as('resp'), 'teamSettings', String(U12)), { ...set, by: 'resp', th: { autre: [1, 0] } }));
    await assertSucceeds(getDoc(doc(as('alice'), 'teamSettings', String(U12))));
    await assertFails(getDoc(doc(as('carol'), 'teamSettings', String(U12)))); // pas encore acceptée
    await assertFails(getDoc(doc(as('bob'), 'statLines', `123_${U12}_p1`)));
    await assertFails(getDocs(query(collection(as('bob'), 'statLines'), where('uids', 'array-contains', 'bob'), where('teamId', '==', U12))));
    await assertSucceeds(getDoc(doc(as('resp'), 'statLines', `123_${U12}_p1`)));
    // Bilan de l'équipe : lisible par les membres quand « Stats équipe » est activé ; jamais écrit par l'appli
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'teamStats', String(U12)), { teamId: U12, games: [] }));
    await assertSucceeds(getDoc(doc(as('alice'), 'teamStats', String(U12))));
    await assertFails(getDoc(doc(as('bob'), 'teamStats', String(U12))));
    await assertFails(setDoc(doc(as('resp'), 'teamStats', String(U12)), { teamId: U12 }));
    await assertSucceeds(setDoc(doc(as('resp'), 'teamSettings', String(U12)), { teamId: U12, team: false, players: true, by: 'resp' }));
    await assertFails(getDoc(doc(as('alice'), 'teamStats', String(U12))));
    await assertSucceeds(getDoc(doc(as('bob'), 'statLines', `123_${U12}_p1`)));
  });
  it('effectif : membres seulement', async () => {
    const r = { teamId: U12, roster: [{ k: 'p1', n: '7', name: 'Léo' }] };
    await assertSucceeds(setDoc(doc(as('alice'), 'teamRosters', String(U12)), r));
    await assertSucceeds(getDoc(doc(as('resp'), 'teamRosters', String(U12))));
    await assertFails(getDoc(doc(as('bob'), 'teamRosters', String(U12))));
    await assertFails(setDoc(doc(as('bob'), 'teamRosters', String(U12)), r));
    // Un simple membre ne relie pas un nom des feuilles à une fiche (il verrait les stats d'un autre enfant) ; le responsable oui
    await assertFails(setDoc(doc(as('alice'), 'teamRosters', String(U12)), { ...r, links: { p1: 'mon-enfant' } }, { merge: true }));
    await assertFails(setDoc(doc(as('alice'), 'teamRosters', String(U12)), { ...r, guests: { p1: '999' } }, { merge: true }));
    await assertSucceeds(setDoc(doc(as('resp'), 'teamRosters', String(U12)), { ...r, links: { p1: 'fiche-p1' } }, { merge: true }));
    await assertSucceeds(setDoc(doc(as('alice'), 'teamRosters', String(U12)), { ...r, roster: [{ k: 'p1', n: '8', name: 'Léo' }] }, { merge: true }));
    // Super admin (ni membre ni coach de l'équipe) : relie aussi les noms aux fiches
    await assertSucceeds(setDoc(doc(as('bob', ADMIN), 'teamRosters', String(U12)), { ...r, links: { p1: 'fiche-p2' } }, { merge: true }));
  });
});

describe('Fils de discussion (commentaires et réactions)', () => {
  const comment = (who: string, text = 'Beau match !') => ({ authorUid: who, authorName: who, text, createdAt: serverTimestamp(), hidden: false });
  const addComment = (db: ReturnType<typeof as>, key: string, id: string, who: string, text?: string) => {
    const b = writeBatch(db);
    b.set(doc(db, 'threads', key, 'comments', id), comment(who, text));
    b.set(doc(db, 'threads', key), { comments: increment(1) }, { merge: true });
    return b.commit();
  };
  const reactB = (db: ReturnType<typeof as>, key: string, who: string, emoji: string, n = 1) => {
    const b = writeBatch(db);
    b.set(doc(db, 'threads', key), { reactions: { [emoji]: increment(n) }, comments: increment(0) }, { merge: true });
    b.set(doc(db, 'threads', key, 'reactions', who), { emoji });
    return b.commit();
  };
  it('actus et matchs : tout le monde lit, un compte actif commente', async () => {
    await assertSucceeds(addComment(as('bob'), 'game-123', 'c1', 'bob'));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'threads', 'game-123', 'comments', 'c1')));
    await assertFails(addComment(as('banned'), 'game-123', 'c2', 'banned'));
    await assertFails(addComment(as('bob'), 'game-123', 'c3', 'alice')); // au nom d'un autre
    await assertFails(addComment(as('bob'), 'game-123', 'c4', 'bob', 'x'.repeat(501)));
    await assertFails(addComment(as('bob'), 'game-123', 'c5', 'bob', ''));
    await assertFails(addComment(as('bob'), 'autre-123', 'c6', 'bob')); // clé inconnue
  });
  it('publication 🔒 (équipe Jeunes) : aucun commentaire, même pour un membre ; réactions des membres seulement', async () => {
    await assertFails(addComment(as('alice'), 'post-private1', 'c1', 'alice'));
    await assertFails(addComment(as('bob'), 'post-private1', 'c2', 'bob'));
    await assertSucceeds(reactB(as('alice'), 'post-private1', 'alice', '🔥'));
    await assertFails(reactB(as('bob'), 'post-private1', 'bob', '🔥'));
  });
  it('réactions : une par personne, compteur ±1, pas de gonflage', async () => {
    await assertSucceeds(reactB(as('bob'), 'news-abc', 'bob', '🔥'));
    await assertFails(reactB(as('alice'), 'news-abc', 'alice', '🔥', 5));
    await assertFails(reactB(as('alice'), 'news-abc', 'alice', '💩'));
    // compteur modifié sans document de réaction
    await assertFails(setDoc(doc(as('carol'), 'threads', 'news-abc'), { reactions: { '🔥': increment(1) } }, { merge: true }));
  });
  it('réaction : champ uid accepté seulement s’il est le sien', async () => {
    const r = (db: ReturnType<typeof as>, who: string, uidField: string) => {
      const b = writeBatch(db);
      b.set(doc(db, 'threads', 'news-uid'), { reactions: { '🏀': increment(1) }, comments: increment(0) }, { merge: true });
      b.set(doc(db, 'threads', 'news-uid', 'reactions', who), { emoji: '🏀', uid: uidField });
      return b.commit();
    };
    await assertFails(r(as('bob'), 'bob', 'alice'));
    await assertSucceeds(r(as('bob'), 'bob', 'bob'));
  });
  it('commenter après une réaction (fil déjà créé)', async () => {
    await assertSucceeds(reactB(as('bob'), 'news-xyz', 'bob', '🔥'));
    await assertSucceeds(addComment(as('bob'), 'news-xyz', 'c1', 'bob'));
    await assertSucceeds(addComment(as('alice'), 'news-xyz', 'c2', 'alice'));
    let th: unknown;
    await env.withSecurityRulesDisabled(async (c) => { th = (await getDoc(doc(c.firestore(), 'threads', 'news-xyz'))).data(); });
    expect(th).toEqual({ reactions: { '🔥': 1 }, comments: 2 });
  });
  it('l’auteur supprime son commentaire, pas celui d’un autre ; l’admin masque', async () => {
    await assertSucceeds(addComment(as('bob'), 'game-9', 'c1', 'bob'));
    await assertFails(deleteDoc(doc(as('alice'), 'threads', 'game-9', 'comments', 'c1')));
    await assertFails(updateDoc(doc(as('alice'), 'threads', 'game-9', 'comments', 'c1'), { hidden: true }));
    await assertSucceeds(updateDoc(doc(as('x', ADMIN), 'threads', 'game-9', 'comments', 'c1'), { hidden: true }));
    await assertSucceeds(deleteDoc(doc(as('bob'), 'threads', 'game-9', 'comments', 'c1')));
  });
  it('liste personnelle des commentaires : la sienne seulement, et pour un vrai commentaire', async () => {
    const db = as('bob');
    const b = writeBatch(db);
    b.set(doc(db, 'threads', 'game-5', 'comments', 'k1'), comment('bob'));
    b.set(doc(db, 'threads', 'game-5'), { comments: increment(1) }, { merge: true });
    b.set(doc(db, 'myComments', 'bob', 'items', 'k1'), { thread: 'game-5' });
    await assertSucceeds(b.commit());
    await assertFails(setDoc(doc(as('alice'), 'myComments', 'bob', 'items', 'k2'), { thread: 'game-5' }));
    await assertFails(setDoc(doc(as('bob'), 'myComments', 'bob', 'items', 'nope'), { thread: 'game-5' })); // pas de commentaire
    await assertFails(getDoc(doc(as('alice'), 'myComments', 'bob', 'items', 'k1')));
  });
  it('signaler un commentaire', async () => {
    const id = 'c~game-9~c1';
    await assertSucceeds(setDoc(doc(as('alice'), 'reports', `${id}_alice`), { postId: id, reporterUid: 'alice', reason: 'Spam', status: 'open', createdAt: new Date() }));
  });
});

describe('Covoiturage', () => {
  const offer = (driver: string, team: number | null) => ({ kind: 'offer', driverUid: driver, driverName: driver, seats: 2, from: 'Mons', meet: '', time: '18:00', teamIdPrivate: team, requests: {}, gameDate: '2026-11-01', createdAt: new Date() });
  const path = (db: ReturnType<typeof as>, id = 'o1') => doc(db, 'carpools', '7', 'offers', id);
  it('jeunes : seuls les membres publient et lisent', async () => {
    await assertFails(setDoc(path(as('bob')), offer('bob', U12)));
    await assertSucceeds(setDoc(path(as('alice')), offer('alice', U12)));
    await assertFails(getDoc(path(as('bob'))));
  });
  it('demander, annuler sa demande ; pas celle d’un autre ; le conducteur modifie et accepte', async () => {
    await assertSucceeds(setDoc(path(as('alice')), offer('alice', null)));
    await assertSucceeds(updateDoc(path(as('bob')), { 'requests.bob': { status: 'pending', name: 'bob' } }));
    await assertFails(updateDoc(path(as('bob')), { 'requests.bob': { status: 'accepted', name: 'bob' } })); // s'accepter soi-même
    await assertFails(updateDoc(path(as('carol')), { 'requests.bob': deleteField() }));
    await assertSucceeds(updateDoc(path(as('alice')), { 'requests.bob.status': 'accepted', meet: 'Parking', seats: 3 }));
    await assertFails(updateDoc(path(as('alice')), { seats: 20 }));
    await assertSucceeds(updateDoc(path(as('bob')), { 'requests.bob': deleteField() }));
  });
  it('téléphone visible seulement après acceptation', async () => {
    await assertSucceeds(setDoc(path(as('alice')), offer('alice', null)));
    await assertSucceeds(setDoc(doc(as('alice'), 'carpools', '7', 'offers', 'o1', 'contacts', 'alice'), { phone: '0470', name: 'alice' }));
    await assertSucceeds(updateDoc(path(as('bob')), { 'requests.bob': { status: 'pending', name: 'bob' } }));
    const ph = (u: string) => getDoc(doc(as(u), 'carpools', '7', 'offers', 'o1', 'contacts', 'alice'));
    await assertFails(ph('bob'));
    await assertSucceeds(updateDoc(path(as('alice')), { 'requests.bob.status': 'accepted' }));
    await assertSucceeds(ph('bob'));
    await assertFails(ph('carol'));
  });
  it('liste personnelle myCarpools : moi seul', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'myCarpools', 'bob', 'items', 'o1'), { game: 7 }));
    await assertFails(setDoc(doc(as('alice'), 'myCarpools', 'bob', 'items', 'o2'), { game: 7 }));
    await assertFails(getDoc(doc(as('alice'), 'myCarpools', 'bob', 'items', 'o1')));
  });
});

describe('Résultats rapides', () => {
  it('lecture publique, aucune écriture depuis l’appli', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'results', '1'), { hs: 70, as: 60, d: '2026-10-24', s: 6142 }));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'results', '1')));
    await assertFails(setDoc(doc(as('alice'), 'results', '2'), { hs: 1, as: 0 }));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'resultsDay', '2026-10-24'), { r: { 1: { hs: 70, as: 60 } } }));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'resultsDay', '2026-10-24')));
    await assertFails(setDoc(doc(as('alice'), 'resultsDay', '2026-10-25'), { r: {} }));
  });
});

describe('Accès enfant (créé par un parent)', () => {
  const KID = { child: true, parent: 'alice' };
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'profiles', 'kid1'), { displayName: 'Léo', ageConfirmed: true, child: true, parentUid: 'alice' });
      await setDoc(doc(db, 'teamMembers', String(U12), 'members', 'kid1'), { uid: 'kid1', teamId: U12, role: 'membre', status: 'accepted', relation: 'enfant', child: true });
    });
  });
  const comment = { authorUid: 'kid1', authorName: 'Léo', text: 'Bravo', createdAt: serverTimestamp(), hidden: false };
  it('lit les publications de son équipe et réagit (🏀 🔥 👏)', async () => {
    const db = as('kid1', KID);
    await assertSucceeds(getDoc(doc(db, 'posts', 'private1')));
    const b = writeBatch(db);
    b.set(doc(db, 'threads', 'post-private1'), { reactions: { '🔥': increment(1) }, comments: increment(0) }, { merge: true });
    b.set(doc(db, 'threads', 'post-private1', 'reactions', 'kid1'), { emoji: '🔥' });
    await assertSucceeds(b.commit());
  });
  it('ne publie pas, ne commente pas, ne fait pas de covoiturage, ne rejoint aucune équipe', async () => {
    const db = as('kid1', KID);
    await assertFails(setDoc(doc(db, 'posts', 'k1'), photoPost('kid1', U12, 'team')));
    await assertFails(setDoc(doc(db, 'threads', 'game-1', 'comments', 'k1'), comment));
    await assertFails(setDoc(doc(db, 'carpools', '7', 'offers', 'k1'), { kind: 'offer', driverUid: 'kid1', driverName: 'Léo', seats: 2, from: 'x', meet: '', time: '18:00', teamIdPrivate: U12, requests: {}, gameId: 7 }));
    await assertFails(setDoc(doc(db, 'teamMembers', String(SEN), 'members', 'kid1'), { uid: 'kid1', teamId: SEN, role: 'membre', status: 'pending' }));
    await assertFails(setDoc(doc(db, 'liveScores', '7'), { home: 1, away: 0, updatedBy: 'kid1' }));
  });
  it('ne change ni son prénom ni son statut d’enfant', async () => {
    const db = as('kid1', KID);
    await assertFails(updateDoc(doc(db, 'profiles', 'kid1'), { displayName: 'Autre' }));
    await assertFails(updateDoc(doc(db, 'profiles', 'kid1'), { child: false }));
    await assertSucceeds(updateDoc(doc(db, 'profiles', 'kid1'), { lang: 'nl' }));
  });
  it('un adulte garde tous ses droits', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'posts', 'a1'), photoPost('alice', U12, 'team')));
  });
});

describe('Mes créations (libraries)', () => {
  it('fiche lisible par son propriétaire seulement, jamais écrite depuis l’appli', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'libraries', 'alice'), { v: 1, posts: [] }));
    await assertSucceeds(getDoc(doc(as('alice'), 'libraries', 'alice')));
    await assertFails(getDoc(doc(as('bob'), 'libraries', 'alice')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'libraries', 'alice')));
    await assertFails(setDoc(doc(as('alice'), 'libraries', 'alice'), { v: 1, posts: [] }));
    await assertFails(deleteDoc(doc(as('alice'), 'libraries', 'alice')));
  });
});

describe('Best-of (bestofs)', () => {
  it('auteur, public, membres de l’équipe ; jamais les autres pour un best-of privé ; jamais écrit depuis l’appli', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'teamMembers', '777', 'members', 'bob'), { uid: 'bob', teamId: 777, role: 'membre', status: 'accepted' });
      await setDoc(doc(db, 'bestofs', 'pub'), { authorUid: 'alice', visibility: 'public', teamIdPrivate: null });
      await setDoc(doc(db, 'bestofs', 'team'), { authorUid: 'alice', visibility: 'team', teamIdPrivate: 777 });
      await setDoc(doc(db, 'bestofs', 'priv'), { authorUid: 'alice', visibility: 'private', teamIdPrivate: null });
    });
    for (const id of ['pub', 'team', 'priv']) await assertSucceeds(getDoc(doc(as('alice'), 'bestofs', id)));
    await assertSucceeds(getDoc(doc(as('carol'), 'bestofs', 'pub')));
    await assertSucceeds(getDoc(doc(as('bob'), 'bestofs', 'team')));
    await assertFails(getDoc(doc(as('carol'), 'bestofs', 'team')));
    await assertFails(getDoc(doc(as('bob'), 'bestofs', 'priv')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'bestofs', 'pub')));
    await assertFails(setDoc(doc(as('alice'), 'bestofs', 'x'), { authorUid: 'alice', visibility: 'public' }));
    await assertFails(deleteDoc(doc(as('alice'), 'bestofs', 'pub')));
  });
});

describe('Moments à préparer (momentDrafts)', () => {
  it('lus et écrits par leur auteur seul, forme contrôlée', async () => {
    const ok = { matchVideoId: 'v1', title: 'Marco', clips: [{ start: 6, end: 15 }], order: 0, createdAt: 1 };
    await assertSucceeds(setDoc(doc(as('alice'), 'momentDrafts', 'alice', 'items', 'd1'), ok));
    await assertSucceeds(getDoc(doc(as('alice'), 'momentDrafts', 'alice', 'items', 'd1')));
    await assertFails(getDoc(doc(as('bob'), 'momentDrafts', 'alice', 'items', 'd1')));
    await assertFails(setDoc(doc(as('bob'), 'momentDrafts', 'alice', 'items', 'd2'), ok));
    await assertFails(setDoc(doc(as('alice'), 'momentDrafts', 'alice', 'items', 'd3'), { ...ok, extra: 1 }));
    await assertFails(setDoc(doc(as('alice'), 'momentDrafts', 'alice', 'items', 'd4'), { ...ok, clips: Array(7).fill({ start: 0, end: 5 }) }));
    await assertFails(deleteDoc(doc(as('bob'), 'momentDrafts', 'alice', 'items', 'd1')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'momentDrafts', 'alice', 'items', 'd1')));
  });
});

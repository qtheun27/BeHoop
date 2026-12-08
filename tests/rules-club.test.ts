// Non-régression : l'Espace Club fonctionne toujours avec le fichier de règles fusionné.
import { readFileSync } from 'node:fs';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';

let env: RulesTestEnvironment;
beforeAll(async () => { env = await initializeTestEnvironment({ projectId: 'demo-behoop-club', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } }); });
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'invitations', 'nouveau@club.be'), { status: 'pending', role: 'coach', club_id: 'c1', team_id: 't1' });
    await setDoc(doc(db, 'users', 'coach'), { role: 'coach', club_id: 'c1', team_ids: ['t1'] });
    await setDoc(doc(db, 'users', 'admin'), { role: 'club_admin', club_id: 'c1' });
    await setDoc(doc(db, 'teams', 't1'), { club_id: 'c1' });
  });
});
// Comptes Google : adresse confirmée (email_verified), comme en vrai
const as = (u: string, email = `${u}@club.be`) => env.authenticatedContext(u, { email, email_verified: true }).firestore();

describe('Espace Club inchangé', () => {
  it('inscription par invitation uniquement', async () => {
    await assertSucceeds(setDoc(doc(as('n1', 'nouveau@club.be'), 'users', 'n1'), { role: 'coach', club_id: 'c1' }));
    await assertFails(setDoc(doc(as('n2', 'intrus@x.be'), 'users', 'n2'), { role: 'coach', club_id: 'c1' }));
  });
  it('pas d’auto-promotion', async () => {
    await assertFails(updateDoc(doc(as('coach'), 'users', 'coach'), { role: 'super_admin' }));
  });
  it('coach : entraînements de son équipe', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'trainings', 'tr1'), { team_id: 't1', created_by: 'coach' }));
    await assertFails(setDoc(doc(as('coach'), 'trainings', 'tr2'), { team_id: 'autre', created_by: 'coach' }));
  });
  it('admin du club : équipes', async () => {
    await assertSucceeds(updateDoc(doc(as('admin'), 'teams', 't1'), { name: 'U14' }));
    await assertSucceeds(getDoc(doc(as('admin'), 'users', 'coach')));
  });
});

describe('Hoop Camp', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'joueur'), { role: 'player', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1', children_player_ids: ['enfant'] });
      await setDoc(doc(db, 'users', 'coach2'), { role: 'coach', club_id: 'c1', team_ids: ['t2'] });
      await setDoc(doc(db, 'users', 'solo'), { role: 'player', club_id: 'c1' });
      await setDoc(doc(db, 'teams', 't1'), { club_id: 'c1', coach_uids: ['coach'] });
      await setDoc(doc(db, 'teams', 't9'), { club_id: 'c1' });
      // Joueur avec compte, un parent lié, équipe t1 (coach « coach »)
      await setDoc(doc(db, 'players', 'joueur'), { club_id: 'c1', team_id: 't1', account_uid: 'joueur', parent_uids: ['parent'] });
      // Enfant sans compte, géré par le parent
      await setDoc(doc(db, 'players', 'enfant'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: ['parent'] });
      // Joueur seul : ni parent ni coach (équipe sans coach)
      await setDoc(doc(db, 'players', 'solo'), { club_id: 'c1', team_id: 't9', account_uid: 'solo', parent_uids: [] });
      await setDoc(doc(db, 'hoopcamp', 'joueur', 'days', '2026-10-26'), { date: '2026-10-26', items: [], checks: { a: 1 }, team_id: 't1' });
    });
  });
  const day = (u: string, pid: string, date = '2026-10-27') => doc(as(u), 'hoopcamp', pid, 'days', date);

  it('le joueur coche et écrit sa note, mais ne se valide jamais', async () => {
    await assertSucceeds(setDoc(day('joueur', 'joueur'), { date: '2026-10-27', items: [], checks: { a: 1 }, note: 'crossover ok', team_id: 't1' }));
    await assertSucceeds(updateDoc(day('joueur', 'joueur', '2026-10-26'), { checks: { a: 1, b: 2 } }));
    await assertFails(updateDoc(day('joueur', 'joueur', '2026-10-26'), { ratings: { a: { r: 'maitrise' } } }));
    await assertFails(setDoc(day('joueur', 'joueur'), { date: '2026-10-27', items: [], team_id: 't1', ratings: { a: { r: 'maitrise' } } }));
    // Auto-évaluation refusée : il a un parent et un coach
    await assertFails(updateDoc(day('joueur', 'joueur', '2026-10-26'), { selfRatings: { a: { r: 'maitrise' } } }));
  });
  it('équipe recopiée telle quelle (pas de fuite vers un autre coach)', async () => {
    await assertFails(setDoc(day('joueur', 'joueur'), { date: '2026-10-27', items: [], team_id: 't2' }));
  });
  it('parent lié et coach de l’équipe valident ; personne d’autre', async () => {
    await assertSucceeds(updateDoc(day('parent', 'joueur', '2026-10-26'), { ratings: { a: { r: 'correct', by: 'parent' } } }));
    await assertSucceeds(updateDoc(day('coach', 'joueur', '2026-10-26'), { ratings: { a: { r: 'maitrise', by: 'coach' } } }));
    await assertFails(updateDoc(day('coach2', 'joueur', '2026-10-26'), { ratings: { a: { r: 'maitrise' } } }));
    await assertFails(updateDoc(day('admin', 'joueur', '2026-10-26'), { ratings: { a: { r: 'maitrise' } } }));
    // Le valideur ne touche pas aux cases cochées
    await assertFails(updateDoc(day('coach', 'joueur', '2026-10-26'), { checks: {} }));
  });
  it('le coach ne lit que son équipe', async () => {
    await assertSucceeds(getDoc(day('coach', 'joueur', '2026-10-26')));
    await assertFails(getDoc(day('coach2', 'joueur', '2026-10-26')));
    await assertFails(getDoc(day('solo', 'joueur', '2026-10-26')));
    await assertFails(getDoc(day('admin', 'joueur', '2026-10-26')));
  });
  it('enfant sans compte : le parent coche et valide', async () => {
    await assertSucceeds(setDoc(day('parent', 'enfant'), { date: '2026-10-27', items: [], checks: { a: 1 }, team_id: 't1' }));
    await assertSucceeds(updateDoc(day('parent', 'enfant'), { ratings: { a: { r: 'correct' } } }));
  });
  it('auto-évaluation seulement sans parent ni coach', async () => {
    await assertSucceeds(setDoc(day('solo', 'solo'), { date: '2026-10-27', items: [], checks: { a: 1 }, team_id: 't9', selfRatings: { a: { r: 'correct' } } }));
    await assertFails(updateDoc(day('solo', 'solo'), { ratings: { a: { r: 'maitrise' } } }));
  });
  it('programme et profil : le joueur, ses parents ou son coach', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'hoopcamp', 'enfant'), { player_id: 'enfant', program: { id: 'camp-1' } }));
    await assertSucceeds(setDoc(doc(as('coach'), 'hoopcamp', 'joueur'), { player_id: 'joueur', program: { id: 'camp-1' }, profile: { age: 'U14' } }));
    await assertSucceeds(setDoc(doc(as('joueur'), 'hoopcamp', 'joueur'), { player_id: 'joueur', profile: { age: 'U14' }, program: { id: 'shooteur' } }));
    await assertFails(setDoc(doc(as('coach2'), 'hoopcamp', 'joueur'), { player_id: 'joueur', program: { id: 'camp-1' } }));
  });
  it('envoi d’équipe : le coach de l’équipe seulement, lisible par le club', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'hoopcamp_assign', 'a1'), { club_id: 'c1', team_id: 't1', program: { id: 'camp-1' } }));
    await assertFails(setDoc(doc(as('coach2'), 'hoopcamp_assign', 'a2'), { club_id: 'c1', team_id: 't1', program: { id: 'camp-1' } }));
    await assertSucceeds(getDoc(doc(as('joueur'), 'hoopcamp_assign', 'a1')));
  });
});

describe('Sécurité des invitations (audit 12/2026)', () => {
  it('adresse non confirmée (compte e-mail + mot de passe créé à l’adresse de quelqu’un) : ni lecture ni acceptation', async () => {
    const pirate = env.authenticatedContext('p1', { email: 'nouveau@club.be', email_verified: false }).firestore();
    await assertFails(getDoc(doc(pirate, 'invitations', 'nouveau@club.be')));
    await assertFails(setDoc(doc(pirate, 'users', 'p1'), { role: 'coach', club_id: 'c1' }));
    await assertFails(updateDoc(doc(pirate, 'invitations', 'nouveau@club.be'), { status: 'used', role: 'coach', club_id: 'c1', team_id: 't1' }));
  });
  it('à l’inscription : pas d’équipe, d’espace ou de club en plus de l’invitation', async () => {
    const n = as('n1', 'nouveau@club.be');
    await assertFails(setDoc(doc(n, 'users', 'n1'), { role: 'coach', club_id: 'c1', team_ids: ['t1', 'equipe-dun-autre-club'] }));
    await assertFails(setDoc(doc(n, 'users', 'n1'), { role: 'coach', club_id: 'c1', coach_team_ids: ['t9'] }));
    await assertFails(setDoc(doc(n, 'users', 'n1'), { role: 'coach', club_id: 'c1', admin_club_ids: ['c2'] }));
    await assertFails(setDoc(doc(n, 'users', 'n1'), { role: 'coach', club_id: 'c1', spaces: { 'c2~club_admin': { club_id: 'c2', role: 'club_admin' } } }));
    await assertFails(setDoc(doc(n, 'users', 'n1'), { role: 'coach', club_id: 'c1', email: 'autre@club.be' }));
    await assertSucceeds(setDoc(doc(n, 'users', 'n1'), { role: 'coach', club_id: 'c1', email: 'nouveau@club.be', display_name: 'Coach', team_ids: ['t1'] }));
  });
  it('l’admin d’un club n’invite jamais un super admin', async () => {
    await assertFails(setDoc(doc(as('admin'), 'invitations', 'x@club.be'), { status: 'pending', role: 'super_admin', club_id: 'c1' }));
    await assertSucceeds(setDoc(doc(as('admin'), 'invitations', 'y@club.be'), { status: 'pending', role: 'coach', club_id: 'c1', team_id: 't1' }));
    // Invitation « super_admin » déjà en base (ancienne) : inutilisable
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'invitations', 'z@club.be'), { status: 'pending', role: 'super_admin', club_id: 'c1' }); });
    await assertFails(setDoc(doc(as('z1', 'z@club.be'), 'users', 'z1'), { role: 'super_admin', club_id: 'c1' }));
  });
});

describe('Horaires d’entraînement', () => {
  it('membres du club et de l’équipe seulement, aussi en requête', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'teams', '51656'), { club_id: 'c1' });
      await setDoc(doc(db, 'trainings', 'tr1'), { team_id: '51656', date: '2026-12-10', location: 'Salle' });
      await setDoc(doc(db, 'users', 'par'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'teamMembers', '51656', 'members', 'fan'), { uid: 'fan', status: 'accepted', role: 'membre', teamId: 51656 });
    });
    const q = (u: string) => getDocs(query(collection(as(u), 'trainings'), where('team_id', 'in', ['51656'])));
    await assertSucceeds(q('par'));
    await assertSucceeds(q('fan'));
    await assertSucceeds(getDoc(doc(as('coach'), 'trainings', 'tr1')));
    await assertFails(q('inconnu'));
    await assertFails(getDoc(doc(as('inconnu'), 'trainings', 'tr1')));
  });
});

describe('Lien parent → enfant', () => {
  it('un parent du club ne se lie pas seul à un enfant sans parent ; le coach peut le relier', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'users', 'par'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(c.firestore(), 'players', 'seul'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: [] });
    });
    await assertFails(updateDoc(doc(as('par'), 'players', 'seul'), { parent_uids: ['par'] }));
    await assertSucceeds(updateDoc(doc(as('coach'), 'players', 'seul'), { parent_uids: ['par'] }));
  });
});

describe('Fiche joueur créée par soi-même', () => {
  it('seulement dans un club dont on est membre', async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'users', 'j1'), { role: 'player', club_id: 'c1' }); });
    await assertSucceeds(setDoc(doc(as('j1'), 'players', 'j1'), { club_id: 'c1', team_id: 't1', account_uid: 'j1', parent_uids: [], prenom: 'Jo' }));
    await assertFails(setDoc(doc(as('j1'), 'players', 'j1_c2'), { club_id: 'c2', team_id: 'x', account_uid: 'j1', parent_uids: [], prenom: 'Jo' }));
    await assertFails(setDoc(doc(as('inconnu', 'qui@x.be'), 'players', 'inconnu'), { club_id: 'c1', team_id: 't1', account_uid: 'inconnu', parent_uids: [], prenom: 'X' }));
  });
});

describe('Invitation joueur acceptée par un parent', () => {
  it('rôle parent permis, jamais coach ou admin', async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'invitations', 'maman@club.be'), { status: 'pending', role: 'player', club_id: 'c1', team_id: 't1' }); });
    await assertFails(setDoc(doc(as('m1', 'maman@club.be'), 'users', 'm1'), { role: 'coach', club_id: 'c1' }));
    await assertSucceeds(setDoc(doc(as('m1', 'maman@club.be'), 'users', 'm1'), { role: 'parent', club_id: 'c1' }));
  });
});

describe('Code d’équipe (QR)', () => {
  it('créé par le coach de l’équipe, pas par un autre ; lisible avec le code', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'joinCodes', 'ABCD2345'), { club_id: 'c1', team_id: 't1', created_by: 'coach', expires: Date.now() + 1e9 }));
    await assertFails(setDoc(doc(as('n1', 'x@y.be'), 'joinCodes', 'ZZZZ2345'), { club_id: 'c1', team_id: 't1', created_by: 'n1', expires: 0 }));
    await assertSucceeds(getDoc(doc(as('n1', 'x@y.be'), 'joinCodes', 'ABCD2345')));
  });
});

describe('Super admin BeHoop', () => {
  it('le compte de modération gère tous les clubs', async () => {
    const db = env.authenticatedContext('sa', { email: 'q.theuninck@gmail.com', email_verified: true }).firestore();
    await assertSucceeds(updateDoc(doc(db, 'teams', 't1'), { name: 'U14' }));
    await assertFails(updateDoc(doc(env.authenticatedContext('x', { email: 'q.theuninck@gmail.com', email_verified: false }).firestore(), 'teams', 't1'), { name: 'U14' }));
  });
});

describe('Compte avec plusieurs clubs', () => {
  it('visible par l’admin de chacun de ses clubs, pas par un autre', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'users', 'multi'), { role: 'coach', club_id: 'c2', club_ids: ['c2', 'c1'], team_ids: [] });
      await setDoc(doc(c.firestore(), 'users', 'admin9'), { role: 'club_admin', club_id: 'c9' });
    });
    await assertSucceeds(getDoc(doc(as('admin'), 'users', 'multi')));
    await assertFails(getDoc(doc(as('admin9'), 'users', 'multi')));
  });
});

describe('Préparation des séances', () => {
  it('le coach prépare la séance de son équipe (plan)', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'trainings', 'tr1'), { team_id: 't1', date: '2026-11-03' }));
    await assertSucceeds(updateDoc(doc(as('coach'), 'trainings', 'tr1'), { plan: [{ key: 'a', ref: 'd:fin-mikan', title: 'Mikan', min: 7 }], focus: 'Finitions' }));
    await assertFails(updateDoc(doc(as('joueur'), 'trainings', 'tr1'), { plan: [] }));
  });
  it('exercices du club : créés par un coach du club, lus par le club seulement', async () => {
    const d = { club_id: 'c1', name: 'Mon 3c3', theme: 'collectif', min: 12, desc: 'Règles…', created_by: 'coach' };
    await assertSucceeds(setDoc(doc(as('coach'), 'drills', 'x1'), d));
    await assertFails(setDoc(doc(as('coach'), 'drills', 'x2'), { ...d, club_id: 'c2' }));
    await assertFails(setDoc(doc(as('intrus'), 'drills', 'x3'), { ...d, created_by: 'intrus' }));
    await assertSucceeds(getDoc(doc(as('admin'), 'drills', 'x1')));
    await assertFails(getDoc(doc(as('intrus'), 'drills', 'x1')));
  });
  it('vidéo épinglée : chacun la sienne, liens YouTube / Instagram / TikTok seulement', async () => {
    await assertSucceeds(setDoc(doc(as('joueur'), 'exvideos', 'joueur_h-x'), { uid: 'joueur', ref: 'h-x', url: 'https://www.youtube.com/watch?v=abc' }));
    await assertFails(setDoc(doc(as('joueur'), 'exvideos', 'joueur_h-y'), { uid: 'joueur', ref: 'h-y', url: 'https://evil.example/x' }));
    await assertFails(setDoc(doc(as('coach'), 'exvideos', 'joueur_h-z'), { uid: 'joueur', ref: 'h-z', url: 'https://youtu.be/abc' }));
    await assertSucceeds(getDoc(doc(as('joueur'), 'exvideos', 'joueur_h-x')));
    await assertFails(getDoc(doc(as('coach'), 'exvideos', 'joueur_h-x')));
    // sa propre vidéo de galerie, pas celle d'un autre
    await assertSucceeds(setDoc(doc(as('joueur'), 'exvideos', 'joueur_h-c'), { uid: 'joueur', ref: 'h-c', url: 'clip:clips/joueur/abc123.mp4' }));
    await assertFails(setDoc(doc(as('joueur'), 'exvideos', 'joueur_h-d'), { uid: 'joueur', ref: 'h-d', url: 'clip:clips/coach/abc123.mp4' }));
  });
});

describe('Plusieurs rôles sur un même compte (tous les espaces comptent)', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      // Espace actif : parent dans c1 ; aussi coach de t2 (c1), joueur dans c3, admin de c4
      await setDoc(doc(db, 'users', 'multi'), { role: 'parent', club_id: 'c1', team_ids: [], club_ids: ['c1', 'c3', 'c4'],
        spaces: { 'c1~parent': { club_id: 'c1', role: 'parent' }, 'c1~coach': { club_id: 'c1', role: 'coach', team_ids: ['t2'] },
          'c3~player': { club_id: 'c3', role: 'player' }, 'c4~club_admin': { club_id: 'c4', role: 'club_admin' } },
        coach_team_ids: ['t2'], admin_club_ids: ['c4'] });
      await setDoc(doc(db, 'teams', 't2'), { club_id: 'c1', coach_uids: ['multi'] });
      await setDoc(doc(db, 'teams', 't4'), { club_id: 'c4' });
      await setDoc(doc(db, 'players', 'p2'), { club_id: 'c1', team_id: 't2', account_uid: '', parent_uids: [] });
      await setDoc(doc(db, 'players', 'p1'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: [] });
      await setDoc(doc(db, 'trainings', 'tr2'), { team_id: 't2', date: '2026-12-10' });
      await setDoc(doc(db, 'trainings', 'tr1'), { team_id: 't1', date: '2026-12-10' });
      await setDoc(doc(db, 'trainings', 'tr4'), { team_id: 't4', date: '2026-12-10' });
    });
  });
  it('coach de t2 même si l’espace actif est parent', async () => {
    await assertSucceeds(getDoc(doc(as('multi'), 'players', 'p2')));
    await assertSucceeds(setDoc(doc(as('multi'), 'trainings', 'trx'), { team_id: 't2', created_by: 'multi' }));
    await assertFails(setDoc(doc(as('multi'), 'trainings', 'try'), { team_id: 't1', created_by: 'multi' }));
    await assertFails(getDoc(doc(as('multi'), 'players', 'p1')));
  });
  it('admin de c4 même si l’espace actif est ailleurs ; pas admin de c1', async () => {
    await assertSucceeds(updateDoc(doc(as('multi'), 'teams', 't4'), { name: 'U16' }));
    await assertFails(updateDoc(doc(as('multi'), 'teams', 't2'), { name: 'U16' }));
  });
  it('parent dans c1 : ne se lie pas seul à une fiche enfant libre (audit 12/2026 : passe par le coach ou l’admin)', async () => {
    await assertFails(updateDoc(doc(as('multi'), 'players', 'p1'), { parent_uids: ['multi'] }));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'players', 'p9'), { club_id: 'c9', team_id: 't9', account_uid: '', parent_uids: [] }));
    await assertFails(updateDoc(doc(as('multi'), 'players', 'p9'), { parent_uids: ['multi'] }));
  });
  it('personne ne s’ajoute un rôle ou une équipe lui-même (ni l’admin du club)', async () => {
    await assertFails(updateDoc(doc(as('coach'), 'users', 'coach'), { team_ids: ['t1', 't9'] }));
    await assertFails(updateDoc(doc(as('coach'), 'users', 'coach'), { coach_team_ids: ['t9'] }));
    await assertFails(updateDoc(doc(as('coach'), 'users', 'coach'), { spaces: { 'c1~club_admin': { club_id: 'c1', role: 'club_admin' } } }));
    await assertFails(updateDoc(doc(as('multi'), 'users', 'multi'), { admin_club_ids: ['c4', 'c1'] }));
    await assertFails(updateDoc(doc(as('admin'), 'users', 'coach'), { team_ids: ['t1', 't9'] }));
    await assertSucceeds(updateDoc(doc(as('coach'), 'users', 'coach'), { display_name: 'Coach Max' }));
  });
  it('présences : coach de l’équipe et admin du club seulement', async () => {
    const m = { team_id: 't2', date: '2026-12-10', marks: { p2: 'p' } };
    await assertSucceeds(setDoc(doc(as('multi'), 'attendance', 'tr2'), m));
    await assertSucceeds(getDoc(doc(as('multi'), 'attendance', 'tr2')));
    await assertFails(setDoc(doc(as('multi'), 'attendance', 'tr1'), { ...m, team_id: 't1' }));
    // équipe qui ne correspond pas à l'entraînement
    await assertFails(setDoc(doc(as('multi'), 'attendance', 'tr1'), m));
    await assertFails(getDoc(doc(as('coach'), 'attendance', 'tr2')));
    await assertSucceeds(setDoc(doc(as('admin'), 'attendance', 'tr1'), { team_id: 't1', date: '2026-12-10', marks: { p1: 'a' } }));
    await assertFails(setDoc(doc(as('admin'), 'attendance', 'tr4'), { ...m, team_id: 't4' }));
    await assertSucceeds(setDoc(doc(as('multi'), 'attendance', 'tr4'), { ...m, team_id: 't4' }));
    await assertFails(setDoc(doc(as('multi'), 'attendance', 'tr2'), { ...m, extra: 1 }));
  });
});

describe('Observations du coach (privées)', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'coach5'), { role: 'coach', club_id: 'c1', team_ids: ['500'], coach_team_ids: ['500'] });
      await setDoc(doc(db, 'users', 'parent5'), { role: 'parent', club_id: 'c1', children_player_ids: ['p5'] });
      await setDoc(doc(db, 'teams', '500'), { club_id: 'c1' });
      await setDoc(doc(db, 'teamMembers', '500', 'members', 'resp'), { uid: 'resp', teamId: 500, role: 'responsable', status: 'accepted' });
    });
  });
  const n = { teamId: 500, gameId: 42, note: 'Bon match', players: { p5: 'Boxer avant le rebond' } };
  it('coachs de l’équipe seulement : ni admin du club, ni parent, ni responsable, ni autre coach', async () => {
    await assertSucceeds(setDoc(doc(as('coach5'), 'coachNotes', '42_500'), n));
    await assertSucceeds(getDoc(doc(as('coach5'), 'coachNotes', '42_500')));
    await assertFails(getDoc(doc(as('admin'), 'coachNotes', '42_500')));
    await assertFails(getDoc(doc(as('parent5'), 'coachNotes', '42_500')));
    await assertFails(getDoc(doc(as('resp'), 'coachNotes', '42_500')));
    await assertFails(getDoc(doc(as('coach'), 'coachNotes', '42_500')));
    await assertFails(setDoc(doc(as('coach'), 'coachNotes', '43_500'), { ...n, gameId: 43 }));
    // Super admin : lecture seule (contrôle), pas d'écriture
    const sa = env.authenticatedContext('sa', { email: 'q.theuninck@gmail.com', email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(sa, 'coachNotes', '42_500')));
    await assertFails(setDoc(doc(sa, 'coachNotes', '42_500'), { ...n, by: 'sa' }));
  });
  it('identifiant = match_équipe, champs connus seulement', async () => {
    await assertFails(setDoc(doc(as('coach5'), 'coachNotes', '41_500'), n));
    await assertFails(setDoc(doc(as('coach5'), 'coachNotes', '42_500'), { ...n, extra: 1 }));
    await assertFails(setDoc(doc(as('coach5'), 'coachNotes', '42_500'), { ...n, note: 'x'.repeat(3001) }));
  });
});

describe('Matchs amicaux, tournois et événements (extraGames)', () => {
  const x = { team_id: 't1', club_id: 'c1', kind: 'amical', date: '2026-12-20', opp: 'BC Ami', home: true, gid: 8_180_000_000_000_001, created_by: 'coach' };
  it('le coach de l’équipe ou l’admin du club ajoute ; un autre club non ; lisible par un connecté', async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'users', 'autre'), { role: 'coach', club_id: 'c2', team_ids: ['t9'] }); });
    await assertSucceeds(setDoc(doc(as('coach'), 'extraGames', 'a'), x));
    await assertSucceeds(setDoc(doc(as('admin'), 'extraGames', 'b'), { ...x, kind: 'evenement', opp: 'Stage de Noël' }));
    await assertFails(setDoc(doc(as('autre'), 'extraGames', 'c'), x));
    await assertSucceeds(getDoc(doc(as('autre'), 'extraGames', 'a')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'extraGames', 'a')));
  });
  it('type connu, identifiant de match hors calendrier et immuable, champs connus seulement', async () => {
    await assertFails(setDoc(doc(as('coach'), 'extraGames', 'a'), { ...x, kind: 'championnat' }));
    await assertFails(setDoc(doc(as('coach'), 'extraGames', 'a'), { ...x, gid: 12345 }));
    await assertFails(setDoc(doc(as('coach'), 'extraGames', 'a'), { ...x, note: 'x' }));
    await assertSucceeds(setDoc(doc(as('coach'), 'extraGames', 'a'), x));
    await assertFails(setDoc(doc(as('coach'), 'extraGames', 'a'), { ...x, gid: x.gid + 1 }));
    await assertSucceeds(setDoc(doc(as('coach'), 'extraGames', 'a'), { ...x, us: 50, them: 40 }));
    await assertSucceeds(deleteDoc(doc(as('coach'), 'extraGames', 'a')));
  });
});

describe('Convocations', () => {
  const id = 't1_ttr-1';
  const conv = { team_id: 't1', club_id: 'c1', ref: 'ttr-1', kind: 'training', date: '2026-12-20', title: 'Entraînement', pids: ['joueur', 'enfant'],
    called: [{ pid: 'joueur', name: 'Léo' }, { pid: 'enfant', name: 'Mia' }], uids: ['joueur', 'parent', 'equipier'], by: 'coach' };
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      for (const u of ['joueur', 'parent', 'equipier', 'intrus']) await setDoc(doc(db, 'users', u), { role: u === 'parent' ? 'parent' : 'player', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'coach2'), { role: 'coach', club_id: 'c1', team_ids: ['t2'] });
      await setDoc(doc(db, 'players', 'joueur'), { club_id: 'c1', team_id: 't1', account_uid: 'joueur', parent_uids: ['parent'] });
      await setDoc(doc(db, 'players', 'enfant'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: ['parent'] });
      await setDoc(doc(db, 'players', 'autre'), { club_id: 'c1', team_id: 't1', account_uid: 'equipier', parent_uids: [] });
    });
  });
  it('le coach de l’équipe convoque ; l’équipe voit les convoqués ; un autre coach ou un intrus non', async () => {
    await assertFails(setDoc(doc(as('coach2'), 'convocations', id), { ...conv, by: 'coach2' }));
    await assertFails(setDoc(doc(as('joueur'), 'convocations', id), { ...conv, by: 'joueur' }));
    await assertFails(setDoc(doc(as('coach'), 'convocations', 't1_tautre'), conv)); // identifiant ≠ équipe + ref
    await assertFails(setDoc(doc(as('coach'), 'convocations', id), { ...conv, note: 'x' }));
    await assertSucceeds(setDoc(doc(as('coach'), 'convocations', id), conv));
    await assertSucceeds(getDoc(doc(as('equipier'), 'convocations', id)));
    await assertSucceeds(getDoc(doc(as('admin'), 'convocations', id)));
    await assertFails(getDoc(doc(as('intrus'), 'convocations', id)));
  });
  it('réponse : le joueur convoqué ou son parent ; motif vu par le coach, pas par l’équipe', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'convocations', id), conv));
    const r = { pid: 'enfant', s: 'a', reason: 'Malade', by: 'parent' };
    await assertSucceeds(setDoc(doc(as('parent'), 'convocations', id, 'replies', 'enfant'), r));
    await assertSucceeds(setDoc(doc(as('joueur'), 'convocations', id, 'replies', 'joueur'), { pid: 'joueur', s: 'p', by: 'joueur' }));
    await assertFails(setDoc(doc(as('joueur'), 'convocations', id, 'replies', 'enfant'), { ...r, by: 'joueur' })); // pas son enfant
    await assertFails(setDoc(doc(as('equipier'), 'convocations', id, 'replies', 'autre'), { pid: 'autre', s: 'p', by: 'equipier' })); // pas convoqué
    await assertFails(setDoc(doc(as('parent'), 'convocations', id, 'replies', 'enfant'), { ...r, s: 'peut-être' }));
    await assertSucceeds(getDoc(doc(as('coach'), 'convocations', id, 'replies', 'enfant')));
    await assertSucceeds(getDoc(doc(as('parent'), 'convocations', id, 'replies', 'enfant')));
    await assertFails(getDoc(doc(as('equipier'), 'convocations', id, 'replies', 'enfant')));
    await assertFails(getDoc(doc(as('joueur'), 'convocations', id, 'replies', 'enfant')));
    await assertSucceeds(getDocs(collection(as('coach'), 'convocations', id, 'replies')));
    await assertFails(getDocs(collection(as('equipier'), 'convocations', id, 'replies')));
    await assertSucceeds(getDocs(query(collection(as('equipier'), 'convocations'), where('uids', 'array-contains', 'equipier'))));
    await assertSucceeds(getDocs(query(collection(as('coach'), 'convocations'), where('team_id', '==', 't1'))));
    await assertSucceeds(getDocs(query(collection(as('admin'), 'convocations'), where('team_id', '==', 't1'))));
    await assertFails(getDocs(query(collection(as('coach2'), 'convocations'), where('team_id', '==', 't1'))));
  });
});

describe('Joueur surclassé : lignes de stats dans une autre catégorie', () => {
  it('le coach de son équipe principale lit ses lignes ; un autre coach non', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'coach2'), { role: 'coach', club_id: 'c1', team_ids: ['t2'] });
      await setDoc(doc(db, 'players', 'leo'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: [], prenom: 'Léo' });
      await setDoc(doc(db, 'statLines', '9_777_s1'), { gameId: 9, teamId: 777, k: 's1', n: '4', name: 'Léo', uids: [], pid: 'leo', line: { pts: 4 }, date: '2026-11-01', opp: 'X' });
    });
    await assertSucceeds(getDoc(doc(as('coach'), 'statLines', '9_777_s1')));
    await assertSucceeds(getDocs(query(collection(as('coach'), 'statLines'), where('pid', '==', 'leo'))));
    await assertFails(getDoc(doc(as('coach2'), 'statLines', '9_777_s1')));
  });
});

describe('Identité et certificat médical', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'coach2'), { role: 'coach', club_id: 'c1', team_ids: ['t2'] });
      await setDoc(doc(db, 'users', 'mate'), { role: 'player', club_id: 'c1' });
      await setDoc(doc(db, 'players', 'enfant'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: ['parent'] });
      await setDoc(doc(db, 'players', 'mate'), { club_id: 'c1', team_id: 't1', account_uid: 'mate', parent_uids: [] });
      await setDoc(doc(db, 'players', 'enfant', 'private', 'identity'), { birth_date: '2013-04-02', birth_place: 'Liège', cert_until: '2027-06-30', by: 'coach' });
    });
  });
  const id = (u: string) => doc(as(u), 'players', 'enfant', 'private', 'identity');
  const ok = (by: string) => ({ birth_date: '2013-04-02', birth_place: 'Liège', cert_until: '2027-09-01', by, at: serverTimestamp() });
  it('coach de l’équipe, admin du club et parent lisent et modifient', async () => {
    for (const u of ['coach', 'admin', 'parent']) {
      await assertSucceeds(getDoc(id(u)));
      await assertSucceeds(setDoc(id(u), ok(u)));
    }
  });
  it('équipier, autre coach : refusé', async () => {
    for (const u of ['mate', 'coach2']) {
      await assertFails(getDoc(id(u)));
      await assertFails(setDoc(id(u), ok(u)));
    }
  });
  it('administrateur BeHoop : lecture seule', async () => {
    const sa = env.authenticatedContext('sa', { email: 'q.theuninck@gmail.com', email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(sa, 'players', 'enfant', 'private', 'identity')));
    await assertFails(setDoc(doc(sa, 'players', 'enfant', 'private', 'identity'), ok('sa')));
  });
  it('photo : petite image privée, mêmes personnes', async () => {
    const ph = (u: string) => doc(as(u), 'players', 'enfant', 'private', 'photo');
    const img = (by: string, data = 'data:image/jpeg;base64,' + 'A'.repeat(2000)) => ({ data, by, at: serverTimestamp() });
    await assertSucceeds(setDoc(ph('parent'), img('parent')));
    await assertSucceeds(getDoc(ph('coach')));
    await assertFails(getDoc(ph('mate')));
    await assertFails(setDoc(ph('coach2'), img('coach2')));
    await assertFails(setDoc(ph('coach'), img('coach', 'https://exemple.be/photo.jpg')));
    await assertFails(setDoc(ph('coach'), img('coach', 'data:image/jpeg;base64,' + 'A'.repeat(150000))));
    await assertSucceeds(deleteDoc(ph('coach')));
  });
  it('champs limités : pas de fichier, pas de champ en plus, dates valides', async () => {
    await assertFails(setDoc(id('coach'), { ...ok('coach'), certificat_url: 'https://x' }));
    await assertFails(setDoc(id('coach'), { ...ok('coach'), birth_date: '02/04/2013' }));
    await assertFails(setDoc(id('coach'), { ...ok('coach'), by: 'admin' }));
    await assertFails(setDoc(doc(as('coach'), 'players', 'enfant', 'private', 'autre'), ok('coach')));
  });
});

describe('Événements du club', () => {
  const ev = (o: Record<string, unknown> = {}) => ({ club_id: 'c1', teams: [], title: 'Souper du club', date: '2027-01-20', created_by: 'admin', rsvp: true, links: [{ label: 'Billets', url: 'https://exemple.be' }], ...o });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'dehors'), { role: 'parent', club_id: 'c2' });
      await setDoc(doc(db, 'users', 'coach2'), { role: 'coach', club_id: 'c1', team_ids: ['t2'] });
      await setDoc(doc(db, 'clubEvents', 'e0'), ev());
    });
  });
  it('admin : tout le club ; coach : ses équipes seulement', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), 'clubEvents', 'e1'), ev()));
    await assertFails(setDoc(doc(as('coach'), 'clubEvents', 'e2'), ev({ created_by: 'coach' })));
    await assertSucceeds(setDoc(doc(as('coach'), 'clubEvents', 'e3'), ev({ created_by: 'coach', teams: ['t1'] })));
    await assertFails(setDoc(doc(as('coach'), 'clubEvents', 'e4'), ev({ created_by: 'coach', teams: ['t1', 't2'] })));
    await assertFails(setDoc(doc(as('parent'), 'clubEvents', 'e5'), ev({ created_by: 'parent', teams: ['t1'] })));
    // un coach ne modifie pas un événement de tout le club
    await assertFails(updateDoc(doc(as('coach'), 'clubEvents', 'e0'), { title: 'x' }));
  });
  it('liens http(s) seulement, champs connus', async () => {
    await assertFails(setDoc(doc(as('admin'), 'clubEvents', 'e6'), ev({ links: [{ label: 'x', url: 'javascript:alert(1)' }] })));
    await assertFails(setDoc(doc(as('admin'), 'clubEvents', 'e7'), ev({ autre: 1 })));
  });
  it('lecture : membres du club seulement', async () => {
    await assertSucceeds(getDoc(doc(as('parent'), 'clubEvents', 'e0')));
    await assertSucceeds(getDocs(query(collection(as('parent'), 'clubEvents'), where('club_id', '==', 'c1'))));
    await assertFails(getDoc(doc(as('dehors'), 'clubEvents', 'e0')));
  });
  it('réponses : chacun la sienne ; le créateur les voit', async () => {
    await assertSucceeds(setDoc(doc(as('parent'), 'clubEvents', 'e0', 'replies', 'parent'), { s: 'p', n: 3, name: 'Marie' }));
    await assertFails(setDoc(doc(as('parent'), 'clubEvents', 'e0', 'replies', 'coach'), { s: 'p' }));
    await assertFails(setDoc(doc(as('dehors'), 'clubEvents', 'e0', 'replies', 'dehors'), { s: 'p' }));
    await assertSucceeds(getDocs(collection(as('admin'), 'clubEvents', 'e0', 'replies')));
    await assertFails(getDocs(collection(as('parent'), 'clubEvents', 'e0', 'replies')));
  });
  it('affiche : JPEG seulement, écrite par qui gère', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), 'clubEvents', 'e0', 'media', 'poster'), { data: 'data:image/jpeg;base64,AAAA', by: 'admin' }));
    await assertFails(setDoc(doc(as('parent'), 'clubEvents', 'e0', 'media', 'poster'), { data: 'data:image/jpeg;base64,AAAA', by: 'parent' }));
    await assertFails(setDoc(doc(as('admin'), 'clubEvents', 'e0', 'media', 'poster'), { data: 'data:image/svg+xml;base64,AAAA', by: 'admin' }));
    await assertSucceeds(getDoc(doc(as('parent'), 'clubEvents', 'e0', 'media', 'poster')));
  });
});

describe('Observations libres sur un joueur', () => {
  const n = (o: Record<string, unknown> = {}) => ({ teamId: 't1', pid: 'p1', text: 'Bon repli défensif', kind: 'training', date: '2026-12-03', by: 'coach', ...o });
  it('coach de l’équipe seulement ; lecture coach ou super admin', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'playerNotes', 'n1'), n()));
    await assertFails(setDoc(doc(as('admin'), 'playerNotes', 'n2'), n({ by: 'admin' })));
    await assertFails(setDoc(doc(as('coach'), 'playerNotes', 'n3'), n({ teamId: 't2' })));
    await assertFails(setDoc(doc(as('coach'), 'playerNotes', 'n4'), n({ kind: 'autre' })));
    await assertSucceeds(setDoc(doc(as('coach'), 'playerNotes', 'n5'), n({ ref: 't:abc', label: 'Entraînement · 3 déc.' })));
    await assertFails(setDoc(doc(as('coach'), 'playerNotes', 'n6'), n({ label: 'x'.repeat(101) })));
    await assertFails(setDoc(doc(as('coach'), 'playerNotes', 'n7'), n({ ref: 5 })));
    await assertSucceeds(getDocs(query(collection(as('coach'), 'playerNotes'), where('teamId', '==', 't1'), where('pid', '==', 'p1'))));
    await assertFails(getDoc(doc(as('admin'), 'playerNotes', 'n1')));
  });
});

describe('Cotisations', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1', children_player_ids: ['enfant'] });
      await setDoc(doc(db, 'users', 'autre'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'ext'), { role: 'parent', club_id: 'c2' });
      await setDoc(doc(db, 'players', 'enfant'), { club_id: 'c1', team_id: 't1', account_uid: '', parent_uids: ['parent'] });
    });
  });
  const st = (o: Record<string, unknown> = {}) => ({ season: '2026-2027', iban: 'BE68539007547034', holder: 'BC Test', due: '2026-10-01', amount: 200, amounts: { t1: 180 }, family: 20, note: '', by: 'admin', ...o });
  const fee = (o: Record<string, unknown> = {}) => ({ club_id: 'c1', player_id: 'enfant', team_id: 't1', season: '2026-2027', amount: 180, discount: 0, paid: 0, status: 'due', paid_at: '', comm: '123456789002', by: 'admin', ...o });
  it('réglages : écrits par l’admin, lus par les membres du club seulement', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), 'feeSettings', 'c1'), st()));
    await assertFails(setDoc(doc(as('coach'), 'feeSettings', 'c1'), st({ by: 'coach' })));
    await assertFails(setDoc(doc(as('admin'), 'feeSettings', 'c1'), st({ season: '2026' })));
    await assertFails(setDoc(doc(as('admin'), 'feeSettings', 'c1'), st({ secret: 1 })));
    await assertSucceeds(getDoc(doc(as('parent'), 'feeSettings', 'c1')));
    await assertFails(getDoc(doc(as('ext'), 'feeSettings', 'c1')));
  });
  it('cotisation d’un joueur : admin écrit ; famille lit ; coach et autres parents non', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), 'fees', '2026-2027_enfant'), fee()));
    await assertFails(setDoc(doc(as('admin'), 'fees', 'autre_id'), fee()));
    await assertFails(setDoc(doc(as('admin'), 'fees', '2026-2027_enfant'), fee({ status: 'gratuit' })));
    await assertFails(setDoc(doc(as('admin'), 'fees', '2026-2027_enfant'), fee({ comm: '12' })));
    await assertFails(setDoc(doc(as('coach'), 'fees', '2026-2027_enfant'), fee({ by: 'coach' })));
    await assertFails(setDoc(doc(as('parent'), 'fees', '2026-2027_enfant'), fee({ by: 'parent', status: 'paid' })));
    await assertSucceeds(getDoc(doc(as('parent'), 'fees', '2026-2027_enfant')));
    await assertFails(getDoc(doc(as('autre'), 'fees', '2026-2027_enfant')));
    await assertFails(getDoc(doc(as('coach'), 'fees', '2026-2027_enfant')));
    await assertSucceeds(getDocs(query(collection(as('admin'), 'fees'), where('club_id', '==', 'c1'), where('season', '==', '2026-2027'))));
    await assertFails(getDocs(query(collection(as('coach'), 'fees'), where('club_id', '==', 'c1'), where('season', '==', '2026-2027'))));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'fees', '2026-2027_enfant')));
  });
});

describe('Annonces et discussions entre adultes', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'joueur'), { role: 'player', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'ext'), { role: 'parent', club_id: 'c2' });
      await setDoc(doc(db, 'annonces', 'staff'), { club_id: 'c1', teams: [], to_coach: true, to_admin: true, title: 'Réunion staff', created_by: 'admin' });
      await setDoc(doc(db, 'annonces', 'fam'), { club_id: 'c1', teams: ['t1'], to_parent: true, to_player: true, title: 'Entraînement annulé', created_by: 'coach' });
      await setDoc(doc(db, 'discussions', 'd1'), { club_id: 'c1', members: ['coach', 'parent'], names: {}, title: '', kind: 'direct', by: 'coach' });
    });
  });
  const a = (o: Record<string, unknown> = {}) => ({ club_id: 'c1', teams: ['t1'], to_parent: true, title: 'Souper', text: 'Samedi', links: [], ack: false, created_by: 'coach', ...o });
  it('annonce : coach pour ses équipes, admin pour tout le club ; lecture par rôle visé', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'annonces', 'a1'), a()));
    await assertFails(setDoc(doc(as('coach'), 'annonces', 'a2'), a({ teams: [] })));
    await assertFails(setDoc(doc(as('coach'), 'annonces', 'a3'), a({ teams: ['t2'] })));
    await assertFails(setDoc(doc(as('coach'), 'annonces', 'a4'), a({ to_parent: false })));
    await assertSucceeds(setDoc(doc(as('admin'), 'annonces', 'a5'), a({ teams: [], created_by: 'admin' })));
    await assertFails(setDoc(doc(as('parent'), 'annonces', 'a6'), a({ created_by: 'parent' })));
    await assertSucceeds(getDoc(doc(as('parent'), 'annonces', 'fam')));
    await assertFails(getDoc(doc(as('parent'), 'annonces', 'staff')));
    await assertFails(getDoc(doc(as('joueur'), 'annonces', 'staff')));
    await assertFails(getDoc(doc(as('ext'), 'annonces', 'fam')));
    await assertSucceeds(getDocs(query(collection(as('parent'), 'annonces'), where('club_id', '==', 'c1'), where('to_parent', '==', true))));
    await assertFails(getDocs(query(collection(as('parent'), 'annonces'), where('club_id', '==', 'c1'))));
    await assertSucceeds(getDocs(query(collection(as('coach'), 'annonces'), where('club_id', '==', 'c1'), where('to_coach', '==', true))));
  });
  it('lu / bien reçu : par la personne visée ; lus par qui gère', async () => {
    await assertSucceeds(setDoc(doc(as('parent'), 'annonces', 'fam', 'lus', 'parent'), { name: 'Marie D.', ok: true, at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('parent'), 'annonces', 'staff', 'lus', 'parent'), { name: 'Marie D.', ok: true, at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('parent'), 'annonces', 'fam', 'lus', 'joueur'), { name: 'x', ok: true, at: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(as('coach'), 'annonces', 'fam', 'lus')));
    await assertFails(getDocs(collection(as('parent'), 'annonces', 'fam', 'lus')));
  });
  it('discussion : seulement ses participants ; jamais créée par l’appli', async () => {
    await assertFails(setDoc(doc(as('coach'), 'discussions', 'd2'), { club_id: 'c1', members: ['coach', 'joueur'], by: 'coach' }));
    await assertSucceeds(getDoc(doc(as('parent'), 'discussions', 'd1')));
    await assertFails(getDoc(doc(as('admin'), 'discussions', 'd1')));
    await assertSucceeds(getDocs(query(collection(as('parent'), 'discussions'), where('members', 'array-contains', 'parent'))));
    await assertSucceeds(setDoc(doc(as('parent'), 'discussions', 'd1', 'msgs', 'm1'), { by: 'parent', name: 'Marie D.', text: 'Bonjour coach', at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('admin'), 'discussions', 'd1', 'msgs', 'm2'), { by: 'admin', name: 'A', text: 'Intrus', at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('parent'), 'discussions', 'd1', 'msgs', 'm3'), { by: 'coach', name: 'X', text: 'Faux', at: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(as('coach'), 'discussions', 'd1', 'msgs')));
    await assertFails(getDocs(collection(as('admin'), 'discussions', 'd1', 'msgs')));
    await assertSucceeds(updateDoc(doc(as('parent'), 'discussions', 'd1'), { last: { by: 'parent', name: 'Marie D.', text: 'Bonjour coach', at: serverTimestamp() }, at: serverTimestamp(), 'seen.parent': serverTimestamp() }));
    await assertFails(updateDoc(doc(as('parent'), 'discussions', 'd1'), { 'seen.coach': serverTimestamp() }));
    await assertFails(updateDoc(doc(as('parent'), 'discussions', 'd1'), { members: ['coach', 'parent', 'ext'] }));
    await assertFails(deleteDoc(doc(as('coach'), 'discussions', 'd1', 'msgs', 'm1')));
    await assertSucceeds(deleteDoc(doc(as('parent'), 'discussions', 'd1', 'msgs', 'm1')));
    await assertSucceeds(updateDoc(doc(as('parent'), 'discussions', 'd1'), { members: ['coach'] }));
    await assertFails(getDoc(doc(as('parent'), 'discussions', 'd1')));
  });
});

describe('Bénévoles et documents du club', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'ext'), { role: 'parent', club_id: 'c2' });
      await setDoc(doc(db, 'benevoles', 'b0'), { club_id: 'c1', teams: [], title: 'Bar', date: '2026-12-12', need: 2, created_by: 'admin' });
      await setDoc(doc(db, 'clubDocs', 'd0'), { club_id: 'c1', title: 'ROI', url: '', file: true, size: 10, created_by: 'admin' });
    });
  });
  it('créneaux : staff crée ; membres du club lisent et s’inscrivent eux-mêmes', async () => {
    await assertSucceeds(setDoc(doc(as('coach'), 'benevoles', 'b1'), { club_id: 'c1', teams: ['t1'], title: 'Table de marque', date: '2026-12-12', need: 2, created_by: 'coach' }));
    await assertFails(setDoc(doc(as('parent'), 'benevoles', 'b2'), { club_id: 'c1', teams: [], title: 'X', date: '2026-12-12', need: 2, created_by: 'parent' }));
    await assertSucceeds(getDoc(doc(as('parent'), 'benevoles', 'b0')));
    await assertFails(getDoc(doc(as('ext'), 'benevoles', 'b0')));
    await assertSucceeds(setDoc(doc(as('parent'), 'benevoles', 'b0', 'inscrits', 'parent'), { name: 'Marie D.', at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('parent'), 'benevoles', 'b0', 'inscrits', 'coach'), { name: 'Faux', at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('ext'), 'benevoles', 'b0', 'inscrits', 'ext'), { name: 'Ext', at: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'benevoles', 'b0', 'inscrits', 'parent')));
  });
  it('documents : admin publie (lien ou PDF) ; membres du club lisent', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), 'clubDocs', 'd1'), { club_id: 'c1', title: 'Règlement', url: 'https://club.be/roi.pdf', file: false, size: 0, created_by: 'admin' }));
    await assertFails(setDoc(doc(as('coach'), 'clubDocs', 'd2'), { club_id: 'c1', title: 'X', url: '', file: false, size: 0, created_by: 'coach' }));
    await assertFails(setDoc(doc(as('admin'), 'clubDocs', 'd3'), { club_id: 'c1', title: 'X', url: 'javascript:alert(1)', file: false, size: 0, created_by: 'admin' }));
    await assertSucceeds(setDoc(doc(as('admin'), 'clubDocs', 'd0', 'file', 'pdf'), { data: 'data:application/pdf;base64,AAAA' }));
    await assertFails(setDoc(doc(as('admin'), 'clubDocs', 'd0', 'file', 'pdf'), { data: 'data:text/html;base64,AAAA' }));
    await assertSucceeds(getDoc(doc(as('parent'), 'clubDocs', 'd0', 'file', 'pdf')));
    await assertFails(getDoc(doc(as('ext'), 'clubDocs', 'd0')));
    await assertSucceeds(getDocs(query(collection(as('parent'), 'clubDocs'), where('club_id', '==', 'c1'))));
  });
});

describe('Notes : références anonymes (ratingRefs)', () => {
  it('coachs, admins de club et super admin seulement ; jamais écrites par l’appli', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'ratingRefs', 'U14-G'), { n: 30, m: { pts: [1, 2] }, c: [10, 20] });
      await setDoc(doc(db, 'users', 'parent'), { role: 'parent', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'joueur'), { role: 'player', club_id: 'c1' });
      await setDoc(doc(db, 'users', 'multi'), { role: 'parent', club_id: 'c1', coach_team_ids: ['t1'] });
    });
    await assertSucceeds(getDoc(doc(as('coach'), 'ratingRefs', 'U14-G')));
    await assertSucceeds(getDoc(doc(as('admin'), 'ratingRefs', 'U14-G')));
    await assertSucceeds(getDoc(doc(as('multi'), 'ratingRefs', 'U14-G')));
    await assertSucceeds(getDoc(doc(env.authenticatedContext('sa', { email: 'q.theuninck@gmail.com', email_verified: true }).firestore(), 'ratingRefs', 'U14-G')));
    await assertFails(getDoc(doc(as('parent'), 'ratingRefs', 'U14-G')));
    await assertFails(getDoc(doc(as('joueur'), 'ratingRefs', 'U14-G')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'ratingRefs', 'U14-G')));
    await assertFails(getDocs(collection(as('coach'), 'ratingRefs')));
    await assertFails(setDoc(doc(as('admin'), 'ratingRefs', 'U14-G'), { n: 1 }));
  });
});

// Tâches planifiées (notify.yml, toutes les 30 min) :
//  • « Match dans 2 h » aux abonnés ; • rappel covoiturage la veille (18 h) ; • messages de plus de 12 mois effacés ; • créneaux de bénévoles de plus de 3 mois effacés ; • purge des rushes (et des fichiers du Studio) 48 h après le montage ; • MP4 des montages effacés après 7 jours (refaits à la demande) et anciennes versions.
import { admin, hasFirebase, notifyUsers, followers, R2 } from './lib/admin';
import { isPlayed } from './appData';
import { loadAll } from './allData';
import { N } from '../shared/notifText';
import { purgeStorage } from './purge-storage';
import { purgeStudio } from './purge-studio';

if (!hasFirebase()) { console.log('ℹ️  Pas de compte de service Firebase : rien à faire.'); process.exit(0); }
const { db } = admin();
const all = loadAll('.');
const tc = new Map<number, number>();
all.clubs.forEach((c) => c.teams.forEach((t) => tc.set(t.id, c.id)));
// Heure de Bruxelles
const nowBxl = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Brussels' }));
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const games = all.games.filter((g) => !isPlayed(g));

// 1. Match dans 2 h (fenêtre 1 h 45 – 2 h 15)
let n = 0;
for (const g of games.filter((g: any) => g.d === iso(nowBxl) && g.t)) {
  const [h, m] = g.t.split(':').map(Number);
  const diff = (h * 60 + m) - (nowBxl.getHours() * 60 + nowBxl.getMinutes());
  if (diff < 105 || diff >= 135) continue;
  const uids = await followers([g.h, g.a], tc);
  n += await notifyUsers(uids, { title: N.match2h(g.hn, g.an), body: `${g.t} · ${g.v}`, url: `/app/#/matchs?g=${g.id}` }, 'match2h', g.h, `m2h_${g.id}`);
}
// 2. Rappel covoiturage la veille, à 18 h
if (nowBxl.getHours() === 18 && nowBxl.getMinutes() < 30) {
  const tomorrow = iso(new Date(nowBxl.getTime() + 864e5));
  for (const g of games.filter((g: any) => g.d === tomorrow)) {
    const offers = await db.collection(`carpools/${g.id}/offers`).get();
    for (const o of offers.docs) {
      const d = o.data(); const riders = Object.entries(d.requests ?? {}).filter(([, r]: any) => r.status === 'accepted').map(([u]) => u);
      if (riders.length) n += await notifyUsers([d.driverUid, ...riders], { title: N.carpoolTomorrow, body: N.carpoolDetail(g.hn, g.an, d.time, d.from), url: `/app/#/matchs?g=${g.id}&car=1` }, 'carpool', null, `car_${o.id}`);
    }
  }
}
console.log(`${n} notification(s) envoyée(s)`);

// 3. Discussions entre adultes du club : messages effacés après 12 mois ; discussion sans plus aucun participant effacée

try {
  const year = new Date(Date.now() - 365 * 864e5);
  let n2 = 0;
  for (;;) {
    const old = await db.collectionGroup('msgs').where('at', '<', year).limit(300).get();
    if (old.empty) break;
    const b = db.batch(); old.docs.forEach((d) => b.delete(d.ref)); await b.commit(); n2 += old.size;
    if (old.size < 300) break;
  }
  for (const d of (await db.collection('discussions').where('members', '==', []).limit(100).get()).docs) {
    for (;;) { const m = await d.ref.collection('msgs').limit(300).get(); if (m.empty) break; const b = db.batch(); m.docs.forEach((x) => b.delete(x.ref)); await b.commit(); n2 += m.size; }
    await d.ref.delete();
  }
  if (n2) console.log(`${n2} ancien(s) message(s) effacé(s)`);
} catch (e) { console.error('Purge des messages reportée :', (e as Error).message); }

// 3b. Bénévoles : créneaux passés depuis plus de 3 mois effacés avec leurs inscriptions (prénom + initiale)
{
  const old = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  let n3 = 0;
  for (const d of (await db.collection('benevoles').where('date', '<', old).limit(200).get()).docs) {
    const ins = await d.ref.collection('inscrits').get();
    const b = db.batch(); ins.docs.forEach((x) => b.delete(x.ref)); b.delete(d.ref); await b.commit(); n3++;
  }
  if (n3) console.log(`${n3} ancien(s) créneau(x) de bénévoles effacé(s)`);
}

// 4. Purge des rushes vidéo 48 h après un montage réussi (les photos ont été copiées pour la galerie).
//    Le champ purgeAfter est retiré une fois la purge faite : la requête ne renvoie donc que des montages encore à purger.
if (process.env.R2_ACCESS_KEY_ID) {
  const { FieldValue } = await import('firebase-admin/firestore');
  const r2 = new R2();
  const purge = async (id: string) => { const objs = await r2.list(`rushes/${id}/`); for (const o of objs) await r2.remove(o.key); return objs.length; };
  // Vidéos préparées pour un montage qui n'a pas abouti (render-tmp/ ; après un montage réussi, elles sont déjà effacées) : 48 h aussi
  for (const o of await r2.list('render-tmp/').catch(() => [])) if (Date.now() - Date.parse(o.lastModified) > 48 * 3600e3) await r2.remove(o.key);
  const due = await db.collection('matchVideos').where('purgeAfter', '<', new Date()).limit(50).get();
  for (const d of due.docs) {
    const n = d.data().rushesPurged ? 0 : await purge(d.id);
    await d.ref.update({ rushesPurged: true, purgeAfter: FieldValue.delete() });
    if (n) console.log(`rushes purgés : ${d.id} (${n} fichiers)`);
  }
  // Montage jamais terminé : purgé quand le dernier fichier envoyé a plus de 30 jours (un envoi repris récemment est gardé)
  const old = Date.now() - 30 * 24 * 3600e3;
  for (const st of ['draft', 'uploading', 'queued']) {
    for (const d of (await db.collection('matchVideos').where('status', '==', st).limit(200).get()).docs) {
      if (d.data().rushesPurged) continue;
      const objs = await r2.list(`rushes/${d.id}/`);
      if (!objs.length || objs.some((o) => Date.parse(o.lastModified) > old)) continue;
      for (const o of objs) await r2.remove(o.key);
      await d.ref.update({ rushesPurged: true });
      console.log(`envois d'un montage jamais terminé purgés : ${d.id} (${objs.length} fichiers)`);
    }
  }

  // 5. Stockage des montages : MP4 de plus de 7 jours et anciennes versions (ops/purge-storage.ts), une fois par jour vers 3 h UTC
  if (new Date().getUTCHours() === 3 && new Date().getUTCMinutes() < 30) await purgeStorage(db, r2);
  // 6. Studio : photos et vidéos envoyées depuis l'appareil, effacées comme les rushes (ops/purge-studio.ts)
  await purgeStudio(db, r2, new Date().getUTCHours() === 3 && new Date().getUTCMinutes() < 30).catch((e) => console.error('purge Studio', String(e).slice(0, 200)));
}

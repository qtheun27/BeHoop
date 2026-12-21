// Photos et vidéos envoyées depuis l'appareil pour un montage du Studio (dossier privé clips/{uid}/studio/), comme les rushes
// (politique de confidentialité) : effacées 48 h après le montage (purgeAfter, posé par ops/render/studio.ts), celles d'un
// montage jamais terminé 30 jours après le dernier envoi. Envois abandonnés (dans aucun montage) : après 2 jours.
// Les montages qui les utilisaient le savent (purgedKeys) : l'appli propose de les remplacer. Journal public : totaux seulement.
import { FieldValue, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type { R2 } from './lib/admin';
import { deviceKeys } from '../shared/studio';

const H = 3600e3;
const busy = (st: unknown) => st === 'queued' || st === 'running';

export async function purgeStudio(db: Firestore, r2: R2, daily: boolean) {
  let n = 0;
  const docsOf = async (uid: string) => (await db.collection('bestofs').where('authorUid', '==', uid).get()).docs.filter((d) => d.data().kind === 'studio');
  /** Fichiers effacés : notés sur chaque montage de l'auteur qui les utilise (un montage dupliqué partage ses fichiers) */
  const mark = async (docs: QueryDocumentSnapshot[], uid: string, gone: string[]) => {
    for (const d of docs) {
      const used = deviceKeys(d.data().studio?.items, uid).filter((k) => gone.includes(k));
      if (used.length) await d.ref.update({ purgedKeys: FieldValue.arrayUnion(...used) });
    }
  };

  // 1. 48 h après un montage réussi : les fichiers de l'appareil qu'il a utilisés (pas ceux ajoutés depuis, pas encore montés)
  for (const d of (await db.collection('bestofs').where('purgeAfter', '<', new Date()).limit(50).get()).docs) {
    const b = d.data(), uid = String(b.authorUid ?? '');
    if (b.kind !== 'studio' || !uid) { await d.ref.update({ purgeAfter: FieldValue.delete() }); continue; }
    if (busy(b.status)) continue; // nouvelle version en préparation : on attend son résultat (elle repose purgeAfter)
    const ready = (b.readyAt?.toMillis?.() ?? Date.now()) + 5 * 60e3;
    const objs = new Map((await r2.list(`clips/${uid}/studio/`)).map((o) => [o.key, Date.parse(o.lastModified)]));
    const gone = deviceKeys(b.studio?.items, uid).filter((k) => objs.has(k) && objs.get(k)! <= ready);
    for (const k of gone) { await r2.remove(k); n++; }
    await d.ref.update({ purgeAfter: FieldValue.delete() });
    if (gone.length) await mark(await docsOf(uid), uid, gone);
  }

  // 2. Une fois par jour : montages jamais terminés (30 jours après le dernier envoi) et envois abandonnés (2 jours)
  if (daily) {
    const authors = new Set((await db.collection('bestofs').where('kind', '==', 'studio').get()).docs.map((d) => String(d.data().authorUid ?? '')).filter(Boolean));
    const now = Date.now();
    for (const uid of authors) {
      const objs = await r2.list(`clips/${uid}/studio/`);
      if (!objs.length) continue;
      const docs = await docsOf(uid);
      const gone: string[] = [];
      for (const o of objs) {
        const users = docs.filter((d) => deviceKeys(d.data().studio?.items, uid).includes(o.key));
        const age = now - Date.parse(o.lastModified);
        if (!users.length) { if (age > 48 * H) gone.push(o.key); continue; }
        // Gardé tant qu'un montage qui l'utilise est en préparation ou attend sa purge de 48 h ;
        // sinon effacé quand le dernier fichier envoyé pour ce montage a plus de 30 jours
        if (users.some((d) => busy(d.data().status) || d.data().purgeAfter)) continue;
        const last = Math.max(...users.flatMap((d) => deviceKeys(d.data().studio?.items, uid)).map((k) => Date.parse(objs.find((x) => x.key === k)?.lastModified ?? '') || 0));
        if (now - last > 30 * 24 * H) gone.push(o.key);
      }
      for (const k of gone) { await r2.remove(k); n++; }
      if (gone.length) await mark(docs, uid, gone);
    }
  }
  if (n) console.log(`Studio : ${n} fichier(s) envoyé(s) depuis l'appareil effacé(s)`);
}

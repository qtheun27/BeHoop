// Relevé des feuilles de stats d'une équipe (liveStats + teamRosters), pour vérifier les calculs de l'appli.
// Dépôt public : rien de lisible dans le journal. Le relevé est chiffré (AES-256-GCM, clé chiffrée RSA-OAEP) avec la clé publique
// donnée au lancement ; seule la personne qui a la clé privée peut le lire.
import { createCipheriv, publicEncrypt, randomBytes, constants } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { admin } from './lib/admin';

const team = Number(process.env.TEAM), pub = Buffer.from(process.env.PUB ?? '', 'base64').toString();
if (!team || !pub.includes('PUBLIC KEY')) throw new Error('TEAM et PUB requis');
const { db } = admin();
const sheets = (await db.collection('liveStats').where('teamId', '==', team).get()).docs.map((d) => {
  const x = d.data(); delete x.updatedAt; delete x.keeper; delete x.keeperName; return { id: d.id, ...x };
});
const r = (await db.doc(`teamRosters/${team}`).get()).data() ?? null;
const data = gzipSync(JSON.stringify({ team, sheets, roster: r ? { roster: r.roster ?? [], links: r.links ?? {} } : null }));
const key = randomBytes(32), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
const d = Buffer.concat([c.update(data), c.final()]);
const k = publicEncrypt({ key: pub, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, key);
console.log(`feuilles : ${sheets.length}`);
// En hexadécimal : le journal masque les secrets (« *** »), et une suite base64 peut en contenir une par hasard
console.log('ENC:' + Buffer.from(JSON.stringify({ k: k.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), d: d.toString('hex') })).toString('hex'));

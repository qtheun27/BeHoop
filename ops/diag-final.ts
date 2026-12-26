// Dernière étape du montage en cours (séquences reprises, planches, assemblage), rejouée et chronométrée sans rien écrire en
// ligne. Journal public : étapes, durées et tailles seulement.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { admin, R2 } from './lib/admin';
import { render, normKey, unitKey } from './render/run';
import { settingsFromStore } from '../shared/types';

const { db } = admin(), r2 = new R2(), t0 = Date.now(), log = (s: string) => console.log(`DIAG ${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s · ${s}`);
setTimeout(() => { log('arrêt de la mesure'); process.exit(0); }, Number(process.env.LIMIT || 480) * 1000);
const d = (await db.collection('renderJobs').where('status', '==', 'running').get()).docs[0]; if (!d) { log('aucun montage en cours'); process.exit(0); }
const id = d.id, mv = (await db.doc(`matchVideos/${id}`).get()).data() as any;
const get = async (what: string, key: string, to: string) => { const t = Date.now(); await r2.download(key, to); const mo = statSync(to).size / 1e6, s = (Date.now() - t) / 1000; log(`${what} : ${Math.round(mo)} Mo en ${s.toFixed(1)} s (${Math.round(mo / s)} Mo/s)`); };
try {
  const res = await render({ id, version: 0, settings: settingsFromStore(mv.settings), media: mv.media, visibility: mv.visibility, teamIdPrivate: mv.teamIdPrivate ?? null }, join(process.cwd(), 'out', 'diag'), {
    progress: async (p, s, sub) => log(`${p} % ${s}${sub === undefined ? '' : ` ${sub} %`}`),
    fetchMedia: (m, to) => get('photo', m.r2Key, to), sourceUrl: (m) => r2.signedUrl(m.r2Key),
    fetchNormalized: async (m, to) => { try { await get('vidéo préparée', normKey(id, m.id), to); return true; } catch { return false; } },
    fetchUnit: async (u, to, to720) => { await get('séquence 1080', unitKey(id, mv, u, 1080), to); await get('séquence 720', unitKey(id, mv, u, 720), to720); return true; },
  });
  log(`fini : ${Math.round(res.duration)} s de vidéo`);
} catch (e) { log(`erreur : ${(e as Error).name} ${/a échoué \(\d+\)/.exec((e as Error).message)?.[0] ?? ''}`); }
process.exit(0);

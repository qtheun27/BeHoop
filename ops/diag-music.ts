// Musique « calme puis à fond » : combien de morceaux du catalogue libre (Jamendo) ont vraiment cette forme. Aucune écriture ;
// l'identifiant Jamendo n'est jamais affiché. Journal public : titres du catalogue public et nombres seulement.
import { admin } from './lib/admin';
import { jamendo, jamendoWave, type MusicTrack } from '../worker/src/music';

const { db } = admin(), id = (await db.doc('config/jamendo').get()).data()?.clientId;
if (!id) { console.log('Catalogue non activé'); process.exit(0); }
/** Plus nette explosion du morceau : 8 s d'après contre 14 s d'avant, qui tient ensuite */
function rise(p: number[], dur: number) {
  const dt = dur / p.length, m = (a: number, b: number) => { const l = p.slice(Math.max(0, Math.round(a / dt)), Math.max(1, Math.round(b / dt))); return l.length ? l.reduce((x, y) => x + y, 0) / l.length : 0; };
  let best = { t: 0, r: 0 }; const top = [...p].sort((a, b) => b - a)[Math.floor(p.length * 0.1)] || 1;
  for (let t = 12; t < dur - 16; t += dt) { const before = m(t - 14, t), after = Math.min(m(t, t + 8), m(t + 6, t + 16)); if (after < top * 0.75) continue; const r = after / Math.max(8, before); if (r > best.r) best = { t, r }; }
  return best;
}
const Q: Record<string, Record<string, string>> = {
  sport: { fuzzytags: 'sport energetic' }, motivation: { fuzzytags: 'motivational uplifting' }, trap: { fuzzytags: 'trap hiphop' }, epichiphop: { fuzzytags: 'epic hiphop' },
  stomp: { fuzzytags: 'stomp clap' }, indie: { fuzzytags: 'indiepop happy' }, gospel: { fuzzytags: 'gospel soul' }, buildup: { fuzzytags: 'buildup drop' }, trailer: { fuzzytags: 'trailer powerful' }, dubstep: { fuzzytags: 'dubstep edm' },
};
for (const [k, q] of Object.entries(Q)) {
  const r = await jamendo(id, { ...q, boost: 'popularity_total', groupby: 'artist_id', limit: '60', durationbetween: '45_420' });
  if (!r.ok) { console.log(k, r.error); continue; }
  const l: { x: MusicTrack; t: number; r: number }[] = [];
  for (let i = 0; i < r.tracks.length; i += 10) await Promise.all(r.tracks.slice(i, i + 10).map(async (x) => { const w = await jamendoWave(id, x.id); if (w) l.push({ x, ...rise(w.peaks, x.duration) }); }));
  l.sort((a, b) => b.r - a.r);
  console.log(`\n== ${k} : ${r.tracks.length} morceaux utilisables, montée nette (x1,6) : ${l.filter((y) => y.r >= 1.6).length}`);
  for (const y of l.slice(0, 7)) console.log(`  x${y.r.toFixed(1)} à ${Math.round(y.t)} s / ${y.x.duration} s · ${y.x.title} — ${y.x.artist} · ${y.x.genre ?? '?'} · ${y.x.speed ?? '?'} · ${y.x.voice ? 'chanté' : 'instrumental'} · ${y.x.license}`);
}

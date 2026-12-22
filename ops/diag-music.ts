// Styles de musique du catalogue libre (Jamendo) : ce que donne chaque façon de chercher. Aucune écriture ; l'identifiant
// Jamendo n'est jamais affiché. Journal public : titres du catalogue public et nombres seulement.
import { admin } from './lib/admin';
import { jamendo, moodQuery, moodTracks, MUSIC_MOODS } from '../worker/src/music';

const { db } = admin(), id = (await db.doc('config/jamendo').get()).data()?.clientId;
if (!id) { console.log('catalogue non configuré'); process.exit(0); }
const ask = async (q: Record<string, string>) => {
  const p = new URLSearchParams({ client_id: id, format: 'json', audioformat: 'mp32', ccnc: 'false', ccnd: 'false', include: 'licenses+musicinfo', limit: '200', durationbetween: '30_420', ...q });
  const j: any = await fetch(`https://api.jamendo.com/v3.0/tracks/?${p.toString().replace('licenses%2Bmusicinfo', 'licenses+musicinfo')}`).then((r) => r.json()).catch(() => null);
  return (j?.results ?? []) as any[];
};
for (const mood of Object.keys(MUSIC_MOODS)) {
  const r = await jamendo(id, moodQuery(mood)); if (!r.ok) { console.log(mood, r.error); continue; }
  const l = moodTracks(mood, r.tracks), g = new Map<string, number>(); l.forEach((x) => g.set(x.genre ?? '?', (g.get(x.genre ?? '?') ?? 0) + 1));
  console.log(`${mood} : ${r.tracks.length} artistes, ${l.length} proposés ; ${[...g].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
}
const one = (await ask({ tags: 'hiphop', boost: 'popularity_month', limit: '5' }))[0];
const peaks = (() => { try { return JSON.parse(one.waveform).peaks as number[]; } catch { return null; } })();
console.log(`\nforme du son : ${peaks ? `${peaks.length} points, max ${Math.max(...peaks)}, morceau de ${one.duration} s` : 'absente'}`);
const h = await fetch(one.audio, { headers: { Origin: 'https://behoop.be', Range: 'bytes=0-99' } });
console.log(`lecture du son : ${h.status}, accès depuis l'appli : ${h.headers.get('access-control-allow-origin') ?? 'non'}, ${h.headers.get('content-type')}`);
process.exit(0);

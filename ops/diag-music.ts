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

// Rythme : le même tempo doit être trouvé dans deux extraits d'un morceau (ou son double / sa moitié), sinon le calage serait faux
const { execFileSync } = await import('node:child_process'), { findBeat, BEAT_OK } = await import('../shared/musicFit');
let bad = 0, sure = 0, same = 0, half = 0, seen = 0;
for (const mood of Object.keys(MUSIC_MOODS)) {
  const r = await jamendo(id, moodQuery(mood)); if (!r.ok) continue; let s0 = 0, s1 = 0, n = 0;
  await Promise.all(moodTracks(mood, r.tracks).filter((x) => x.duration > 80).slice(0, 10).map(async (x) => {
    try {
      const b = Buffer.from(await (await fetch(x.audio, { signal: AbortSignal.timeout(30000) })).arrayBuffer());
      const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '22050', '-f', 'f32le', 'pipe:1'], { input: b, maxBuffer: 1 << 28 }), f = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length - (pcm.length % 4)));
      const at = (a: number) => findBeat(f.slice(a * 22050, (a + 28) * 22050), 22050), p = at(15), q = at(45); n++; seen++; if (!p || !q || p.conf < BEAT_OK || q.conf < BEAT_OK) return;
      sure++; s0++; const k = p.period / q.period; if (Math.abs(k - 1) < 0.015) { same++; s1++; } else if ([2, 0.5].some((m) => Math.abs(k / m - 1) < 0.015)) half++;
    } catch (e) { if (!bad++) console.log('illisible :', (e as { code?: string }).code ?? (e as Error).name); }
  }));
  console.log(`rythme ${mood} : ${n} morceaux, net dans ${s0}, identique dans ${s1}`);
}
console.log(`rythme : ${seen} morceaux, net dans ${sure} ; même tempo ${same}, double ou moitié ${half}, différent ${sure - same - half}`);
process.exit(0);

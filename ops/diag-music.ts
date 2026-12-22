// Styles de musique du catalogue libre (Jamendo) : ce que donne chaque façon de chercher. Aucune écriture ; l'identifiant
// Jamendo n'est jamais affiché. Journal public : titres du catalogue public et nombres seulement.
import { admin } from './lib/admin';
import { licenseOf, MUSIC_MOODS } from '../worker/src/music';

const { db } = admin(), id = (await db.doc('config/jamendo').get()).data()?.clientId;
if (!id) { console.log('catalogue non configuré'); process.exit(0); }
const ask = async (q: Record<string, string>) => {
  const p = new URLSearchParams({ client_id: id, format: 'json', audioformat: 'mp32', ccnc: 'false', ccnd: 'false', include: 'licenses+musicinfo', limit: '200', durationbetween: '30_420', ...q });
  const j: any = await fetch(`https://api.jamendo.com/v3.0/tracks/?${p.toString().replace('licenses%2Bmusicinfo', 'licenses+musicinfo')}`).then((r) => r.json()).catch(() => null);
  return (j?.results ?? []) as any[];
};
const show = (name: string, l: any[]) => {
  const ok = l.filter((r) => licenseOf(r.license_ccurl)), g = new Map<string, number>();
  ok.slice(0, 40).forEach((r) => { const k = r.musicinfo?.tags?.genres?.[0] ?? '?'; g.set(k, (g.get(k) ?? 0) + 1); });
  console.log(`\n${name} : ${l.length} reçus, ${ok.length} utilisables ; 1er genre des 40 premiers : ${[...g].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  ok.slice(0, 6).forEach((r) => console.log(`   ${String(r.name).slice(0, 34)} | ${(r.musicinfo?.tags?.genres ?? []).join('/')} | ${(r.musicinfo?.tags?.vartags ?? []).slice(0, 4).join('/')} | ${r.musicinfo?.speed} | ${r.musicinfo?.vocalinstrumental}`));
};
for (const [mood, tags] of Object.entries(MUSIC_MOODS)) {
  show(`${mood} — actuel`, await ask({ fuzzytags: tags, order: 'popularity_week', limit: '60' }));
  show(`${mood} — tags + boost`, await ask({ [tags.includes('+') ? 'fuzzytags' : 'tags']: tags, boost: 'popularity_month' }));
}
const one = (await ask({ tags: 'hiphop', boost: 'popularity_month', limit: '5' }))[0];
const peaks = (() => { try { return JSON.parse(one.waveform).peaks as number[]; } catch { return null; } })();
console.log(`\nforme du son : ${peaks ? `${peaks.length} points, max ${Math.max(...peaks)}, morceau de ${one.duration} s` : 'absente'}`);
const h = await fetch(one.audio, { headers: { Origin: 'https://behoop.be', Range: 'bytes=0-99' } });
console.log(`lecture du son : ${h.status}, accès depuis l'appli : ${h.headers.get('access-control-allow-origin') ?? 'non'}, ${h.headers.get('content-type')}`);
process.exit(0);

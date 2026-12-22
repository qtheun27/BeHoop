// Musique « calme puis à fond » : combien de morceaux du catalogue libre (Jamendo) ont vraiment cette forme. Aucune écriture ;
// l'identifiant Jamendo n'est jamais affiché. Journal public : titres du catalogue public et nombres seulement.
import { admin } from './lib/admin';
import { licenseOf, reducePeaks } from '../worker/src/music';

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
  trap: { tags: 'trap' }, trapF: { fuzzytags: 'trap drill' }, drill: { tags: 'drill' }, rap: { tags: 'rap' }, hiphop: { tags: 'hiphop' }, boombap: { fuzzytags: 'boombap oldschool' }, boombapT: { tags: 'boombap' }, edm: { tags: 'edm' }, dubstep: { fuzzytags: 'dubstep bass' },
  jersey: { fuzzytags: 'jerseyclub club' }, electro: { tags: 'electronic' }, sportrap: { fuzzytags: 'sport hiphop trap' }, phonk: { fuzzytags: 'phonk' }, electrohop: { fuzzytags: 'glitchhop electrohop' },
};
for (const [k, q] of Object.entries(Q)) {
  // Les formes d'onde arrivent avec la liste : une seule demande par style
  const p = new URLSearchParams({ client_id: id, format: 'json', ccnc: 'false', ccnd: 'false', include: 'licenses musicinfo', ...q, boost: 'popularity_total', groupby: 'artist_id', limit: '200', durationbetween: '45_420' });
  const j: any = await fetch(`https://api.jamendo.com/v3.0/tracks/?${p}`).then((r) => r.json()).catch(() => null);
  if (!j?.results) { console.log(k, 'injoignable'); continue; }
  const l = j.results.flatMap((x: any) => { try { const w = reducePeaks(JSON.parse(x.waveform).peaks); if (!w || !licenseOf(x.license_ccurl)) return []; return [{ x, ...rise(w, Number(x.duration)) }]; } catch { return []; } });
  l.sort((a: any, b: any) => b.r - a.r);
  console.log(`\n== ${k} : ${l.length} morceaux utilisables, ${l.filter((y: any) => y.x.musicinfo?.vocalinstrumental === 'instrumental').length} instrumentaux, montée nette (x1,6) : ${l.filter((y: any) => y.r >= 1.6).length}`);
  for (const y of l.slice(0, 4)) console.log(`  x${y.r.toFixed(1)} à ${Math.round(y.t)} s / ${y.x.duration} s · ${y.x.name} — ${y.x.artist_name} · ${y.x.musicinfo?.tags?.genres?.[0] ?? '?'} · ${y.x.musicinfo?.speed ?? '?'} · ${y.x.musicinfo?.vocalinstrumental ?? '?'}`);
  const g: Record<string, number> = {}; for (const y of l) { const k2 = y.x.musicinfo?.tags?.genres?.[0] ?? '-'; g[k2] = (g[k2] ?? 0) + 1; } console.log('  genres', Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 10).map((e) => e.join(' ')).join(', '));
  await new Promise((r) => setTimeout(r, 1500));
}

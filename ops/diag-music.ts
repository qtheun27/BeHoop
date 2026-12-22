// Styles de musique du catalogue libre (Jamendo) : ce que l'appli propose vraiment, avec son propre code. Aucune écriture ; l'identifiant
// Jamendo n'est jamais affiché. Journal public : titres du catalogue public et nombres seulement.
import { admin } from './lib/admin';
import { jamendo, moodQuery, moodTracks, MUSIC_MOODS } from '../worker/src/music';

const { db } = admin(), id = (await db.doc('config/jamendo').get()).data()?.clientId;
if (!id) { console.log('Catalogue non activé'); process.exit(0); }
for (const mood of Object.keys(MUSIC_MOODS)) {
  const r = await jamendo(id, moodQuery(mood)); if (!r.ok) { console.log(mood, r.error); continue; }
  const l = moodTracks(mood, r.tracks);
  console.log(`\n== ${mood} : ${l.length} proposés sur ${r.tracks.length}, ${l.filter((x) => x.voice === false).length} instrumentaux, ${l.filter((x) => x.drop).length} qui explosent`);
  for (const x of l.slice(0, 12)) console.log(`  · ${x.title} — ${x.artist} · ${x.genre ?? '?'} · ${x.voice ? 'chanté' : 'instrumental'}${x.drop ? ` · explose à ${Math.round(x.drop)} s` : ''} / ${x.duration} s`);
  await new Promise((f) => setTimeout(f, 1200));
}

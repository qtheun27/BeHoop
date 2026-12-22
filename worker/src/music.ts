// Catalogue de musique libre pour les Moments : API Jamendo (morceaux sous licence Creative Commons).
// On ne garde que les licences qui permettent d'utiliser le morceau dans une vidéo, même monétisée (YouTube) :
// CC0, CC BY, CC BY-SA — jamais « NC » (pas d'usage commercial) ni « ND » (pas de modification, or on le coupe et on le monte).

/** Ambiances proposées dans l'appli → étiquettes Jamendo (espace : l'une ou l'autre) */
export const MUSIC_MOODS: Record<string, string> = {
  energie: 'energetic sport', hiphop: 'hiphop', electro: 'electronic', rock: 'rock', epique: 'epic cinematic', chill: 'chillout lofi',
};
/** Genre principal attendu : un morceau pop qui porte aussi l'étiquette « hiphop » n'est pas proposé dans Hip-hop */
const GENRES: Record<string, RegExp> = {
  hiphop: /hiphop|rap|trap|boombap|chillhop/, electro: /electr|house|techno|trance|edm|dubstep|drumnbass|dance|breakbeat|bass/, rock: /rock|metal|punk|grunge/,
  epique: /filmscore|soundtrack|trailer|classical|orchestral|symphonic|cinematic|production/, chill: /chill|lofi|downtempo|ambient|lounge|triphop/,
};
/** Recherche d'une ambiance : les plus pertinents d'abord (« boost ») — trier par popularité (« order ») ferait perdre la
 *  pertinence — et un seul morceau par artiste */
export const moodQuery = (mood: string): Record<string, string> => ({ [MUSIC_MOODS[mood].includes(' ') ? 'fuzzytags' : 'tags']: MUSIC_MOODS[mood],
  boost: 'popularity_month', groupby: 'artist_id', limit: '200', durationbetween: '30_420' });
/** Garde les morceaux dont le genre principal est le bon (tous, si le catalogue en a trop peu) ; Énergie : pas de morceau lent */
export function moodTracks(mood: string, tracks: MusicTrack[]): MusicTrack[] {
  const ok = tracks.filter((x) => (mood === 'energie' ? !/low/.test(x.speed ?? '') : GENRES[mood]?.test(x.genre ?? '') ?? true));
  return (ok.length >= 10 ? ok : [...ok, ...tracks.filter((x) => !ok.includes(x))]).slice(0, 60);
}

export interface MusicTrack { id: string; title: string; artist: string; duration: number; audio: string; image: string | null; license: string; licenseUrl: string; url: string; /** genre principal, vitesse (verylow → veryhigh) */ genre?: string; speed?: string; /** chanté (true) ou instrumental */ voice?: boolean }

/** Nom court de la licence (« CC BY 3.0 »), ou null si elle ne convient pas */
export function licenseOf(url: string): string | null {
  const m = /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)\/([\d.]+)?/i.exec(url ?? '');
  if (!m) return null;
  const k = m[2].toLowerCase();
  if (m[1] === 'publicdomain') return k === 'zero' || k === 'mark' ? 'CC0' : null;
  if (k.includes('nc') || k.includes('nd')) return null;
  return k === 'by' || k === 'by-sa' ? `CC ${k.toUpperCase()}${m[3] ? ' ' + m[3] : ''}` : null;
}

export async function jamendo(clientId: string, q: Record<string, string>): Promise<{ ok: true; tracks: MusicTrack[] } | { ok: false; error: string }> {
  const p = new URLSearchParams({ client_id: clientId, format: 'json', audioformat: 'mp32', imagesize: '200', ccnc: 'false', ccnd: 'false', include: 'licenses musicinfo', ...q });
  let j: any;
  try { const r = await fetch(`https://api.jamendo.com/v3.0/tracks/?${p}`); j = await r.json(); } catch { return { ok: false, error: 'Jamendo injoignable' }; }
  if (j?.headers?.status !== 'success') return { ok: false, error: `Jamendo : ${j?.headers?.error_message || 'erreur'}` };
  const tracks = (j.results ?? []).flatMap((r: any): MusicTrack[] => {
    const license = licenseOf(r.license_ccurl);
    if (!license || !r.audio || !(Number(r.duration) > 0)) return [];
    return [{ id: String(r.id), title: String(r.name ?? '').slice(0, 120), artist: String(r.artist_name ?? '').slice(0, 120), duration: Number(r.duration),
      audio: String(r.audio).replace(/^http:/, 'https:'), image: r.image ? String(r.image).replace(/^http:/, 'https:') : null, license, licenseUrl: String(r.license_ccurl), url: String(r.shareurl ?? `https://www.jamendo.com/track/${r.id}`),
      ...(r.musicinfo?.tags?.genres?.[0] ? { genre: String(r.musicinfo.tags.genres[0]).slice(0, 30) } : {}), ...(r.musicinfo?.speed ? { speed: String(r.musicinfo.speed).slice(0, 10) } : {}),
      ...(r.musicinfo?.vocalinstrumental ? { voice: r.musicinfo.vocalinstrumental === 'vocal' } : {}) }];
  });
  return { ok: true, tracks };
}

/** Forme du son d'un morceau, ramenée à 240 points de 0 à 100 */
export async function jamendoWave(clientId: string, id: string): Promise<{ peaks: number[]; dur: number } | null> {
  const p = new URLSearchParams({ client_id: clientId, format: 'json', id, limit: '1' });
  const j: any = await fetch(`https://api.jamendo.com/v3.0/tracks/?${p}`, { signal: AbortSignal.timeout(15000) }).then((r) => r.json()).catch(() => null);
  try { const peaks = reducePeaks(JSON.parse(j.results[0].waveform).peaks); return peaks && { peaks, dur: Number(j.results[0].duration) || 0 }; } catch { return null; }
}
export function reducePeaks(peaks: unknown): number[] | null {
  if (!Array.isArray(peaks) || peaks.length < 8) return null;
  const n = Math.min(240, peaks.length);
  return Array.from({ length: n }, (_, i) => { const l = peaks.slice(Math.floor((i * peaks.length) / n), Math.max(Math.floor((i * peaks.length) / n) + 1, Math.floor(((i + 1) * peaks.length) / n))).map((x) => Number(x) || 0); return Math.round(l.reduce((a, b) => a + b, 0) / l.length); });
}

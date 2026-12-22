// Catalogue de musique libre pour les Moments : API Jamendo (morceaux sous licence Creative Commons).
// On ne garde que les licences qui permettent d'utiliser le morceau dans une vidéo, même monétisée (YouTube) :
// CC0, CC BY, CC BY-SA — jamais « NC » (pas d'usage commercial) ni « ND » (pas de modification, or on le coupe et on le monte).

import { findDrop } from '../../shared/musicFit';

/** Styles proposés dans l'appli (l'univers du basket : rap et électro) → étiquettes Jamendo (espace : l'une ou l'autre) */
export const MUSIC_MOODS: Record<string, string> = {
  monte: 'sport hiphop trap', trap: 'trap', rap: 'rap', hiphop: 'hiphop', electro: 'electronic', edm: 'edm', chill: 'lofi chillhop',
};
/** Genre principal attendu : un morceau pop qui porte aussi l'étiquette « hiphop » n'est pas proposé dans Hip-hop */
const RAP = 'hiphop|rap|trap|boombap|chillhop', ELEC = 'electr|house|techno|trance|edm|dubstep|drumnbass|dance|breakbeat|bass';
const GENRES: Record<string, RegExp> = {
  monte: new RegExp(`${RAP}|${ELEC}`), trap: new RegExp(`${RAP}|${ELEC}`), rap: new RegExp(RAP), hiphop: new RegExp(RAP), electro: new RegExp(ELEC), edm: new RegExp(ELEC), chill: /chill|lofi|hiphop|downtempo|triphop/,
};
/** Styles où l'instrumental passe devant (on n'y vient pas pour des paroles, et elles peuvent être crues) */
const INSTRU = new Set(['monte', 'trap', 'hiphop']);
/** Titres écartés : musiques de Noël, reprises de morceaux connus (réclamations possibles), mots crus (appli de clubs, avec des jeunes) */
const NO = /\b(re-?prod|covers?|re-?mix(es)?|mash-?up|bootleg|nightcore|karaoke|tribute|drake|travis scott|lil pump|migos|eminem|kanye|jay-?z|kendrick|metro boomin|marshmello|avicii|skrillex|rihanna|beyonc[eé]|2pac|tupac|biggie|50 cent)\b|f+u+c+k|fbshit|\bshit|\bass\b|bitch|nigg|\bho(e|es)\b|\bsex|porn|\bpute|\bniqu|\bencul|\bbais(e|er)\b|cocain|\b(weed|lsd|ganja|cannabis|heroin)\b|\b(christmas|x-?mas|jingle|santa claus|no[eë]l|kerst|weihnacht\w*|navidad|halloween)\b/i;
/** Anciens noms de styles (appli pas encore mise à jour) */
export const moodOf = (x: unknown) => { const k = String(x); return MUSIC_MOODS[k] ? k : k === 'rock' ? 'edm' : k === 'epique' ? 'trap' : 'monte'; };
/** Recherche d'un style : les plus pertinents d'abord (« boost ») — trier par popularité (« order ») ferait perdre la
 *  pertinence — et un seul morceau par artiste */
export const moodQuery = (mood: string): Record<string, string> => ({ [MUSIC_MOODS[mood].includes(' ') ? 'fuzzytags' : 'tags']: MUSIC_MOODS[mood],
  boost: 'popularity_month', groupby: 'artist_id', limit: '200', durationbetween: '30_420' });
/** Garde les morceaux dont le genre principal est le bon (tous, si le catalogue en a trop peu).
 *  « Ça monte » : seulement ceux qui partent calmes puis explosent (voir findDrop) */
export function moodTracks(mood: string, all: MusicTrack[]): MusicTrack[] {
  const tracks = all.filter((x) => !NO.test(`${x.title} ${x.artist}`));
  const ok = tracks.filter((x) => (GENRES[mood]?.test(x.genre ?? '') ?? true) && (mood !== 'monte' || (x.drop != null && x.drop <= 120)) && (mood === 'chill' || !/low/.test(x.speed ?? '')));
  const l = ok.length >= 10 || mood === 'monte' ? ok : [...ok, ...tracks.filter((x) => !ok.includes(x))];
  return (INSTRU.has(mood) ? [...l.filter((x) => x.voice === false), ...l.filter((x) => x.voice !== false)] : l).slice(0, 60);
}

export interface MusicTrack { id: string; title: string; artist: string; duration: number; audio: string; image: string | null; license: string; licenseUrl: string; url: string; /** genre principal, vitesse (verylow → veryhigh) */ genre?: string; speed?: string; /** chanté (true) ou instrumental */ voice?: boolean; /** seconde où le morceau explose, s'il part calme (voir findDrop) */ drop?: number }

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
      ...(r.musicinfo?.vocalinstrumental ? { voice: r.musicinfo.vocalinstrumental === 'vocal' } : {}),
      ...dropOf(r.waveform, Number(r.duration)) }];
  });
  return { ok: true, tracks };
}

function dropOf(w: unknown, dur: number): { drop?: number } { try { const p = reducePeaks(JSON.parse(String(w)).peaks), d = p && findDrop(p, dur); return d ? { drop: d } : {}; } catch { return {}; } }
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

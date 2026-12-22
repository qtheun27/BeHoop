// Rythme d'un morceau, calculé sur l'appareil : l'extrait choisi est décodé puis analysé (shared/musicFit.ts).
import { findBeat, type Beat } from '../../../shared/musicFit';

export async function trackBeat(audio: string, start: number, len: number): Promise<Beat | null> {
  const buf = await fetch(audio, { cache: 'no-store', signal: AbortSignal.timeout(30_000) }).then((r) => { if (!r.ok) throw new Error('audio'); return r.arrayBuffer(); });
  const decode = (rate: number) => new OfflineAudioContext(1, 1, rate).decodeAudioData(buf.slice(0));
  const a = await decode(22050).catch(() => decode(44100)); // certains navigateurs refusent les fréquences basses
  const x = a.getChannelData(0), i = Math.floor(start * a.sampleRate);
  return findBeat(x.slice(i, i + Math.floor(Math.min(90, Math.max(12, len)) * a.sampleRate)), a.sampleRate);
}

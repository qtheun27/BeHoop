// Musique sur mesure dans l'appli : banque du style téléchargée une fois, puis assemblée sur l'appareil (shared/ownMusic.ts)
import { mixOwn, ownStyle, peaksOf, type OwnPlan } from '../../../shared/ownMusic';

const raw = new Map<string, Promise<ArrayBuffer>>();
const bytes = (file: string) => { let p = raw.get(file); if (!p) { p = fetch(`${import.meta.env.BASE_URL}music/${file}.m4a`).then((r) => { if (!r.ok) throw new Error('music'); return r.arrayBuffer(); }); raw.set(file, p); p.catch(() => raw.delete(file)); } return p; };
const chans = (b: AudioBuffer) => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
export async function decodeBank(c: BaseAudioContext, p: OwnPlan): Promise<AudioBuffer> { return c.decodeAudioData((await bytes(ownStyle(p.id)!.file)).slice(0)); }
export function buildOwn(c: BaseAudioContext, bank: AudioBuffer, p: OwnPlan): AudioBuffer {
  const y = mixOwn(p, chans(bank), bank.sampleRate), o = c.createBuffer(y.length, y[0].length, bank.sampleRate); y.forEach((d, i) => o.copyToChannel(d as Float32Array<ArrayBuffer>, i)); return o;
}
// Forme du son de la frise : version légère du style, gardée
const low = new Map<string, Promise<AudioBuffer>>();
export async function ownPeaks(p: OwnPlan): Promise<number[]> {
  let b = low.get(p.id); if (!b) { b = (async () => { const d = (r: number) => decodeBank(new OfflineAudioContext(1, 1, r), p); return d(22050).catch(() => d(44100)); })(); low.set(p.id, b); b.catch(() => low.delete(p.id)); }
  const k = await b; return peaksOf(mixOwn(p, [k.getChannelData(0)], k.sampleRate)[0]);
}

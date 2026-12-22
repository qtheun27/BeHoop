// Son de l'aperçu du Studio : musique et bruitages joués par Web Audio, à côté des vidéos. Sur téléphone, un lecteur vidéo qui démarre
// avec du son met en pause les autres lecteurs de la page : la musique dans un <audio> se coupait à chaque passage. Ici elle continue,
// et son volume se règle aussi sur les téléphones qui refusent le réglage du volume d'un lecteur.

import type { OwnPlan } from '../../../shared/ownMusic';
import { trackAt } from '../../../shared/musicFit';
import { buildOwn, decodeBank } from './ownMusic';

type Session = { type: string };
const session = () => (navigator as unknown as { audioSession?: Session }).audioSession;

export class StageAudio {
  private static n = 0;
  private ctx: AudioContext | null = null;
  private raw = new Map<string, Promise<ArrayBuffer | null>>();
  private url = ''; private lk = ''; private from = 0; private len = 0; private vol = 1; private token = 0;
  private buf: AudioBuffer | null = null; private src: AudioBufferSourceNode | null = null; private gain: GainNode | null = null;
  private t0 = 0; // instant du morceau joué à l'heure 0 du contexte
  private want: { pos: number; at: number } | null = null; // position demandée (morceau, heure) : lecture dès que le son est prêt
  private alt: HTMLAudioElement | null = null; // secours : morceau illisible par Web Audio
  private fx: AudioBufferSourceNode | null = null; private fxN = 0;

  private bank: { id: string; b: AudioBuffer } | null = null; // musique sur mesure : style décodé

  constructor() { StageAudio.n++; const s = session(); if (s) try { s.type = 'playback'; } catch { /* refusé : son normal */ } }
  private get c() { return (this.ctx ??= new AudioContext()); }
  /** À appeler pendant un toucher : le son est permis ensuite */
  unlock() { if (this.c.state !== 'running') void this.c.resume().catch(() => {}); }
  private bytes(url: string) { let p = this.raw.get(url); if (!p) { p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null); this.raw.set(url, p); void p.then((b) => { if (!b) this.raw.delete(url); }); } return p; }

  /** Morceau du montage : seule la partie utile est gardée décodée (un morceau entier prendrait ~80 Mo) */
  async setMusic(url: string | undefined, from: number, len: number, vol: number, loop?: [number, number]) {
    this.vol = vol; if (this.gain) this.gain.gain.value = vol; if (this.alt) this.alt.volume = vol;
    if (!url) { this.token++; this.stopMusic(); this.url = ''; this.buf = null; this.alt = null; return; }
    const lk = loop ? loop.join() : ''; if (url === this.url && lk === this.lk && from >= this.from && from + len <= this.from + this.len) return;
    const k = ++this.token, was = this.want ? this.pos() : null; if (url !== this.url) { this.halt(); this.buf = null; this.alt = null; }
    this.url = url; this.lk = lk; this.from = from; this.len = len + 4;
    const b = await this.bytes(url); let full: AudioBuffer | null = null;
    if (b) try { full = await this.c.decodeAudioData(b.slice(0)); } catch { /* format non lu */ }
    if (k !== this.token) return;
    if (!full) { const a = (this.alt = new Audio(url)); a.preload = 'auto'; a.volume = this.vol; if (this.want) this.play(this.pos()); return; }
    if (loop) { const y = trackAt(Array.from({ length: full.numberOfChannels }, (_, i) => full!.getChannelData(i)), full.sampleRate, this.from, this.len, loop), o = this.c.createBuffer(y.length, y[0].length, full.sampleRate); y.forEach((d, i) => o.copyToChannel(d as Float32Array<ArrayBuffer>, i));
      this.halt(); this.buf = o; if (this.want) this.play(this.pos()); return; }
    const r = full.sampleRate, i = Math.min(full.length - 1, Math.floor(this.from * r)), n = Math.max(1, Math.min(full.length - i, Math.ceil(this.len * r))), cut = this.c.createBuffer(full.numberOfChannels, n, r);
    for (let ch = 0; ch < full.numberOfChannels; ch++) cut.copyToChannel(full.getChannelData(ch).subarray(i, i + n), ch);
    this.halt(); this.buf = cut; if (this.want) this.play(was != null ? this.pos() : this.want.pos);
  }
  /** Musique sur mesure : refaite à chaque changement du montage ; l'ancienne joue jusqu'à ce que la nouvelle soit prête */
  async setOwn(p: OwnPlan, vol: number) {
    this.vol = vol; if (this.gain) this.gain.gain.value = vol; const key = JSON.stringify(p); if (key === this.url) return;
    const k = ++this.token; if (!this.url.startsWith(`{"id":"${p.id}"`)) { this.halt(); this.buf = null; } this.alt?.pause(); this.alt = null; this.url = key;
    try {
      if (this.bank?.id !== p.id) { const b = await decodeBank(this.c, p); if (k !== this.token) return; this.bank = { id: p.id, b }; }
      const b = buildOwn(this.c, this.bank!.b, p); this.halt(); this.buf = b; this.from = 0; this.len = p.total; if (this.want) this.play(this.pos());
    } catch { if (k === this.token) this.url = ''; }
  }
  private halt() { if (this.src) { try { this.src.stop(); } catch { /* déjà fini */ } this.src.disconnect(); this.src = null; } }
  private pos() { return this.want ? this.want.pos + (performance.now() - this.want.at) / 1000 : 0; }
  /** Joue le morceau à l'instant pos (s) ; déjà au bon endroit : ne touche à rien */
  play(pos: number) {
    this.want = { pos, at: performance.now() };
    if (this.alt) { const a = this.alt; pos = Math.max(0, pos); if (Math.abs(a.currentTime - pos) > 0.6) a.currentTime = pos; if (a.paused) void a.play().catch(() => {}); return; }
    if (!this.buf) return; const c = this.c; if (c.state !== 'running') void c.resume().catch(() => {});
    if (this.src && Math.abs(this.t0 + c.currentTime - pos) < 0.35) return;
    this.halt(); const off = pos - this.from; if (off < 0 || off >= this.buf.duration) return;
    this.gain ??= (() => { const g = c.createGain(); g.connect(c.destination); return g; })(); this.gain.gain.value = this.vol;
    const s = (this.src = c.createBufferSource()); s.buffer = this.buf; s.connect(this.gain); s.start(0, off); this.t0 = pos - c.currentTime;
  }
  stopMusic() { this.want = null; this.halt(); this.alt?.pause(); }
  /** Bruitage, delay secondes plus tard ; remplace le précédent */
  async sfx(url: string, delay = 0) {
    this.stopSfx(); const n = this.fxN, at = performance.now() + delay * 1000, b = await this.bytes(url); if (!b || n !== this.fxN) return;
    const d = await this.c.decodeAudioData(b.slice(0)).catch(() => null); if (!d || n !== this.fxN) return;
    const c = this.c, s = (this.fx = c.createBufferSource()), g = c.createGain(); g.gain.value = 0.9; s.buffer = d; s.connect(g); g.connect(c.destination); s.start(c.currentTime + Math.max(0, (at - performance.now()) / 1000));
  }
  /** Bruitage à venir préparé d'avance */
  warm(url: string) { void this.bytes(url); }
  stopSfx() { this.fxN++; if (this.fx) { try { this.fx.stop(); } catch { /* fini */ } this.fx = null; } }
  close() { this.token++; this.stopMusic(); this.stopSfx(); void this.ctx?.close().catch(() => {}); this.ctx = null; StageAudio.n--; const s = session(); if (s && !StageAudio.n) try { s.type = 'auto'; } catch { /* rien */ } }
  /** État pour les tests : musique qui joue, et où */
  get state() { return { on: !!this.src && this.ctx?.state === 'running', pos: this.src && this.ctx ? this.t0 + this.ctx.currentTime : null }; }
}

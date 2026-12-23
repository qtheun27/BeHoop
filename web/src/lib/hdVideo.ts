// Vidéo de match dans le Studio : lue en 1080p, comme le montage final. Le 720p (choisi d'office pour un petit lecteur) rend les
// joueurs en mouvement flous une fois recadrés en vertical. Connexion trop lente : retour à la qualité automatique.
let slow = false;
export interface HdLink { destroy(): void; /** lecture bloquée ou trop lente : qualité automatique, au même instant (true si changée) */ lighten(): boolean }
export const hdUrl = (master: string) => master.replace(/master\.m3u8(?=$|\?)/, '1080p/index.m3u8');
export function attachHd(el: HTMLVideoElement, master: string, start?: number): HdLink {
  let gone = false, h: { destroy(): void } | null = null, hd = false;
  if (el.canPlayType('application/vnd.apple.mpegurl')) {
    hd = !slow; el.src = hd ? hdUrl(master) : master;
    const err = () => { if (hd && el.error) link.lighten(); }; el.addEventListener('error', err);
    const link: HdLink = { destroy: () => { gone = true; el.removeEventListener('error', err); }, lighten: () => {
      if (!hd || gone) return false; hd = false; slow = true;
      const at = el.readyState ? el.currentTime : null, go = !el.paused, r = el.playbackRate; el.src = master;
      el.addEventListener('loadedmetadata', () => { if (gone) return; if (at != null) el.currentTime = at; el.playbackRate = r; if (go) el.play().catch(() => {}); }, { once: true }); return true; } };
    return link;
  }
  // hls.js s'adapte seul au débit : on part du 1080p, sans le limiter à la taille du lecteur
  void import('hls.js').then(({ default: Hls }) => { if (gone) return; if (!Hls.isSupported()) { el.src = master; return; }
    const x = new Hls({ xhrSetup: (r) => { r.withCredentials = true; }, abrEwmaDefaultEstimate: 12e6, ...(start != null ? { startPosition: start } : {}) }); x.loadSource(master); x.attachMedia(el); h = x; });
  return { destroy: () => { gone = true; h?.destroy(); }, lighten: () => false };
}

// Préparation des médias côté client : compression photo 2048 px, métadonnées (date de prise de vue, durée), vignettes.
import exifr from 'exifr';

export const ACCEPT = '.mov,.mp4,.m4v,.heic,.heif,.jpg,.jpeg,.png,.webp,video/*,image/*';
export const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(f.name);

/* Une photo d'iPhone récent (48 Mpx) décodée occupe environ 200 Mo : plusieurs décodages en même temps, ou des images
   jamais libérées, font fermer la page par le téléphone (la sélection semble « ne rien faire »). On décode donc une photo
   à la fois, on libère l'image tout de suite, et on n'attend jamais plus de 20 s. */
let chain: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = Promise.race([p, new Promise((r) => setTimeout(r, 25000))]).catch(() => undefined);
  return p;
}
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('délai')), ms))]);
interface Decoded { src: CanvasImageSource; width: number; height: number; close: () => void }
/** Décodage d'une photo : createImageBitmap, sinon (échec ou attente anormale sur certains téléphones) l'élément <img>. */
async function decode(file: File | Blob): Promise<Decoded> {
  try {
    const pending = createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const bmp = await within(pending, 8000).catch((e) => { pending.then((b) => b.close(), () => undefined); throw e; });
    return { src: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file); const img = new Image(); img.src = url;
    try { await within(img.decode(), 10000); } catch (e) { URL.revokeObjectURL(url); throw e; }
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, close: () => { img.src = ''; URL.revokeObjectURL(url); } };
  }
}
function draw(d: Decoded, max: number): HTMLCanvasElement {
  const r = Math.min(1, max / Math.max(d.width, d.height));
  const c = document.createElement('canvas'); c.width = Math.round(d.width * r); c.height = Math.round(d.height * r);
  try { c.getContext('2d')!.drawImage(d.src, 0, 0, c.width, c.height); } finally { d.close(); }
  return c;
}

export async function compressImage(file: File | Blob, max = 2048, quality = 0.86): Promise<Blob> {
  try {
    return await oneAtATime(async () => {
      const c = draw(await decode(file), max);
      const b = await new Promise<Blob>((res, rej) => c.toBlob((x) => (x ? res(x) : rej(new Error('compression'))), 'image/jpeg', quality));
      c.width = c.height = 0;
      return b;
    });
  } catch {
    return file; // HEIC non décodable par ce navigateur : converti dans le pipeline
  }
}

/** Vignette ≈10 Ko et dimensions d'une photo, en un seul décodage ; vignette vide si la photo ne se décode pas. */
async function photoInfo(file: File | Blob): Promise<{ thumb: string; width?: number; height?: number }> {
  try {
    return await oneAtATime(async () => {
      const d = await decode(file); const width = d.width, height = d.height;
      const c = draw(d, 240); const thumb = c.toDataURL('image/jpeg', .6); c.width = c.height = 0;
      return { thumb, width, height };
    });
  } catch { return { thumb: '' }; }
}

/** Lit la date « QuickTime creationdate » (atome mvhd) d'une vidéo MOV/MP4 sans tout charger. */
async function quicktimeDate(file: File): Promise<number | null> {
  const scan = async (start: number, len: number) => {
    const buf = new Uint8Array(await file.slice(start, start + len).arrayBuffer());
    for (let i = 0; i < buf.length - 20; i++) {
      if (buf[i] === 0x6d && buf[i + 1] === 0x76 && buf[i + 2] === 0x68 && buf[i + 3] === 0x64) { // 'mvhd'
        const dv = new DataView(buf.buffer, i + 4);
        const v = dv.getUint8(0);
        const secs = v === 1 ? Number(dv.getBigUint64(4)) : dv.getUint32(4);
        const ms = (secs - 2082844800) * 1000; // epoch 1904 → 1970
        return ms > 946684800000 ? ms : null;
      }
    }
    return null;
  };
  return (await scan(0, 512 * 1024)) ?? (file.size > 512 * 1024 ? await scan(Math.max(0, file.size - 4 * 1024 * 1024), 4 * 1024 * 1024) : null);
}

/** Petite vignette intégrée (≈10 Ko), conservée avec le brouillon du montage */
export async function thumbData(file: File | Blob): Promise<string> {
  return (await photoInfo(file)).thumb;
}

/** « com.apple.quicktime.creationdate » (ex. 2026-10-31T14:05:12+0100) : vraie date d'enregistrement d'une vidéo d'iPhone.
 *  La date du conteneur (mvhd) peut être celle de l'export au moment de la sélection. */
async function appleCreationDate(file: File): Promise<number | null> {
  const scan = async (start: number, len: number) => {
    const txt = new TextDecoder('latin1').decode(await file.slice(start, start + len).arrayBuffer());
    const i = txt.indexOf('com.apple.quicktime.creationdate');
    if (i < 0) return null;
    const m = /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:?\d{2}|Z)?)/.exec(txt.slice(i, i + 4000));
    const t = m ? Date.parse(m[1].replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN;
    return Number.isFinite(t) && t > 946684800000 ? t : null;
  };
  return (await scan(0, 1024 * 1024)) ?? (file.size > 1024 * 1024 ? await scan(Math.max(0, file.size - 4 * 1024 * 1024), 4 * 1024 * 1024) : null);
}

export interface Prepared { file: File; kind: 'video' | 'photo'; takenAt: number; duration?: number; width?: number; height?: number; thumb: string }

export async function prepare(file: File): Promise<Prepared> {
  if (isVideo(file)) {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = url;
    await new Promise((r) => { v.onloadedmetadata = r; v.onerror = r; setTimeout(r, 5000); });
    let thumb = '';
    try {
      // Vignette seulement si la vidéo se décode (sinon on n'attend pas pour rien) ; attente courte
      if (!v.error && v.videoWidth) {
        v.currentTime = Math.min(1, (v.duration || 2) / 2);
        // Vidéos 4K : le décodage de l'image peut prendre plusieurs secondes (sinon vignette noire)
        await new Promise((r) => { v.onseeked = r; v.onerror = r; setTimeout(r, 5000); });
      } else throw new Error('pas de décodage');
      const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * (v.videoHeight || 9) / (v.videoWidth || 16));
      const g = c.getContext('2d', { willReadFrequently: true })!;
      const dark = () => { const d = g.getImageData(0, 0, c.width, c.height).data; let sum = 0; for (let i = 0; i < d.length; i += 64) sum += d[i] + d[i + 1] + d[i + 2]; return sum / (d.length / 64) / 3 < 6; };
      g.drawImage(v, 0, 0, c.width, c.height);
      // Image encore noire (pas décodée à temps) : un second essai un peu plus loin, sinon pas de vignette plutôt qu'un carré noir
      if (dark()) { v.currentTime = Math.min(3, (v.duration || 6) / 2); await new Promise((r) => { v.onseeked = r; setTimeout(r, 5000); }); g.drawImage(v, 0, 0, c.width, c.height); }
      if (!dark()) thumb = c.toDataURL('image/jpeg', .6);
    } catch { /* vignette facultative */ }
    URL.revokeObjectURL(url);
    // Date de prise de vue de l'iPhone (métadonnée Apple, gardée quand Photos prépare la vidéo), sinon date du conteneur
    const takenAt = (await appleCreationDate(file).catch(() => null)) ?? (await quicktimeDate(file).catch(() => null)) ?? file.lastModified;
    return { file, kind: 'video', takenAt, duration: Number.isFinite(v.duration) ? v.duration : undefined, width: v.videoWidth, height: v.videoHeight, thumb };
  }
  const exif = await within(exifr.parse(file, ['DateTimeOriginal', 'CreateDate']), 8000).catch(() => null);
  const takenAt = (exif?.DateTimeOriginal ?? exif?.CreateDate)?.getTime?.() ?? file.lastModified;
  const { thumb, width, height } = await Promise.race([photoInfo(file), new Promise<{ thumb: string; width?: number; height?: number }>((r) => setTimeout(() => r({ thumb: '' }), 30000))]);
  return { file, kind: 'photo', takenAt, width, height, thumb };
}

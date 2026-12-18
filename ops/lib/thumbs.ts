// Vignettes de la galerie « Mes créations » : 480 px sur le petit côté (jamais agrandies), JPEG léger, suffixe _t.
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { R2 } from './admin';

const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const SCALE = 'scale=w=if(gt(iw\\,ih)\\,-2\\,min(480\\,iw)):h=if(gt(iw\\,ih)\\,min(480\\,ih)\\,-2)';

export function thumbFile(src: string, out: string): Promise<boolean> {
  return new Promise((res) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', SCALE, '-q:v', '5', out], { stdio: ['ignore', 'ignore', 'pipe'] });
    p.on('close', (c) => res(c === 0 && existsSync(out)));
    p.on('error', () => res(false));
  });
}

/** Télécharge la photo, fabrique sa vignette et l'envoie à côté (photos/…/x.jpg → photos/…/x_t.jpg) */
export async function makeThumb(r2: R2, key: string, dir: string, n = 0): Promise<boolean> {
  const a = join(dir, `thumb-src-${n}.jpg`), b = join(dir, `thumb-${n}.jpg`);
  try {
    await r2.download(key, a);
    if (!(await thumbFile(a, b))) return false;
    await r2.upload(key.replace(/\.jpg$/, '_t.jpg'), b, 'image/jpeg');
    return true;
  } catch { return false; } finally { rmSync(a, { force: true }); rmSync(b, { force: true }); }
}

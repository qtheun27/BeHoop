// Assemblage d'un best-of : Moments déjà rendus (MP4 verticaux 1080×1920, bandeau et logo inclus) mis bout à bout.
// Chaque Moment perd sa carte de fin ; la vague BeHoop couvre chaque coupure ; une carte de fin « Best-of » termine la vidéo.
// Séparé de bestof.ts (Firestore / R2) pour être testé en local sur des fichiers.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Browser } from '@playwright/test';
import { ff, probe } from './run';
import { waveFrames, WAVE_CUT } from './wave';
import { bestofEndCard } from './shareCard';
import { momentJoinArgs, endCardArgs, END_LEN } from '../../shared/ffmpeg';

const ROOT = resolve(import.meta.dirname, '../..');
export const BESTOF_WAVE: [string, string] = ['#f26a1b', '#3d8fdb'];

export async function assembleBestof(o: { browser: Browser; work: string; inputs: { path: string; endCard: boolean }[]; title: string;
  music?: { path: string; start: number }; step?: (p: number, label: string) => void }): Promise<{ out: string; poster: string; duration: number }> {
  const parts: { path: string; duration: number }[] = [];
  for (const [i, x] of o.inputs.entries()) {
    o.step?.(15 + Math.round((i / o.inputs.length) * 55), 'Préparation des Moments');
    const d = (await probe(x.path)).duration;
    const len = Math.max(1, x.endCard ? d - END_LEN : d);
    // Même format pour tous (concaténation) : 1080×1920, 30 i/s, son stéréo 48 kHz (piste muette si le fichier n'en a pas)
    const p = join(o.work, `part_${i}.mp4`);
    await ff(['-y', '-i', x.path, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', len.toFixed(3),
      '-filter_complex', '[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v];[0:a][1:a]amix=inputs=2:duration=first:normalize=0,aresample=48000[a]',
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', p])
      .catch(() => ff(['-y', '-i', x.path, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', len.toFixed(3),
        '-filter_complex', '[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v]',
        '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', p]));
    parts.push({ path: p, duration: (await probe(p)).duration });
  }
  o.step?.(75, 'Carte de fin');
  const png = await bestofEndCard(o.browser, join(o.work, 'end.png'), o.title, o.inputs.length);
  const wave = await waveFrames(o.browser, o.work, BESTOF_WAVE);
  const ev = join(o.work, 'end.mp4'); await ff(endCardArgs(png, ev)); parts.push({ path: ev, duration: END_LEN });
  o.step?.(85, 'Assemblage');
  const out = join(o.work, 'bestof.mp4');
  const whoosh = join(ROOT, 'render/assets/whoosh.m4a');
  const joined = momentJoinArgs({ clips: parts, output: out, wave, waveCut: WAVE_CUT, whoosh: existsSync(whoosh) ? whoosh : undefined, music: o.music });
  await ff(joined.args);
  const poster = join(o.work, 'poster.jpg');
  await ff(['-y', '-ss', String(Math.min(2.5, parts[0].duration / 2)), '-i', out, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', poster]);
  return { out, poster, duration: joined.duration };
}

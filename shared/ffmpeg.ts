// Génération des commandes FFmpeg du pipeline de montage (testées unitairement).
import type { Look } from './look';
export interface ProbeInfo { width: number; height: number; rotation: number; hasAudio: boolean; duration: number; hdr?: boolean }

const W = 1920, H = 1080;

/** Vidéo HDR de l'iPhone (HLG / PQ, BT.2020) → SDR BT.709 : sans cela, couleurs délavées et image terne */
export const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
/** Débruitage léger (grain des salles peu éclairées), appliqué après réduction en 1080p */
const DENOISE = 'hqdn3d=1.5:1.5:4:4';

/** Normalise une vidéo en 1080p30 H.264/AAC ; vidéos verticales sur fond flou ; silence si pas d'audio.
 *  4K et plus : réduction de qualité (lanczos) ; HDR converti en SDR ; débruitage léger. Fichier intermédiaire de haute
 *  qualité (CRF 16) : la qualité finale se joue à l'encodage des segments. */
export function normalizeArgs(input: string, output: string, p: ProbeInfo, cut?: { start: number; end: number }, look: Look = {}, inOpts: string[] = []): string[] {
  const lk = look.vf ? `,${look.vf}` : ''; // lumière, couleurs, netteté : sur l'image filmée, avant les bandes noires
  const rotated = Math.abs(p.rotation) % 180 === 90;
  const w = rotated ? p.height : p.width, h = rotated ? p.width : p.height;
  const vertical = h > w;
  // Grandes vidéos (4K, 8K…) : réduites d'abord à 1920 px sur le plus grand côté (lanczos, net) ; le reste du traitement
  // (conversion HDR, débruitage) porte ainsi sur 4 fois moins de pixels → bien plus rapide, même rendu
  const k = Math.min(1, W / Math.max(w, h)), tw = Math.round((w * k) / 2) * 2, th = Math.round((h * k) / 2) * 2;
  const pre = (k < 1 ? `scale=${tw}:${th}:flags=lanczos,` : '') + (p.hdr ? `${TONEMAP},` : '');
  const sc = 'flags=lanczos';
  const vf = vertical
    ? `[0:v]${pre}split=2[bg][fg];[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:2,eq=brightness=-0.12[b];` +
      `[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease:${sc},${DENOISE}${lk}[f];[b][f]overlay=(W-w)/2:(H-h)/2,fps=30,format=yuv420p,setsar=1[v]`
    : `[0:v]${pre}scale=${W}:${H}:force_original_aspect_ratio=decrease:${sc},${DENOISE}${lk},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p,setsar=1[v]`;
  // Morceau d'une vidéo coupée : seulement le passage start → end (recherche précise, la vidéo est réencodée)
  const args = ['-y', ...(cut ? ['-ss', cut.start.toFixed(2), '-t', Math.max(0.1, cut.end - cut.start).toFixed(2)] : []), ...inOpts, '-i', input];
  if (!p.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  args.push('-filter_complex', vf, '-map', '[v]', '-map', p.hasAudio ? '0:a:0' : '1:a:0');
  if (!p.hasAudio) args.push('-shortest'); else if (look.af) args.push('-af', look.af);
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', output);
  return args;
}

/** Clip de planche à partir d'une séquence d'images PNG (30 i/s), avec piste silencieuse. */
export function framesToClipArgs(pattern: string, output: string, duration: number): string[] {
  return ['-y', '-framerate', '30', '-i', pattern, '-f', 'lavfi', '-t', String(duration), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-shortest', output];
}

/** Clip photo (Ken Burns léger) pour un quart sans vidéo. */
export function photoClipArgs(input: string, output: string, duration = 3): string[] {
  const frames = Math.round(duration * 30);
  return ['-y', '-loop', '1', '-i', input, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', String(duration),
    '-filter_complex', `[0:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='min(zoom+0.0008,1.08)':d=${frames}:s=${W}x${H}:fps=30,format=yuv420p,setsar=1[v]`,
    '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-shortest', output];
}

/** Fondu enchaîné vidéo ↔ vidéo (0,25 s) + fondu audio, sur une liste de clips normalisés. */
export function xfadeChainArgs(inputs: { path: string; duration: number }[], output: string, fade = 0.25): string[] {
  if (inputs.length === 1) return ['-y', '-i', inputs[0].path, '-c', 'copy', output];
  const args = ['-y'];
  inputs.forEach((i) => args.push('-i', i.path));
  const parts: string[] = [];
  let vPrev = '[0:v]', aPrev = '[0:a]', offset = 0;
  for (let k = 1; k < inputs.length; k++) {
    offset += inputs[k - 1].duration - fade;
    const v = k === inputs.length - 1 ? '[v]' : `[v${k}]`, a = k === inputs.length - 1 ? '[a]' : `[a${k}]`;
    parts.push(`${vPrev}[${k}:v]xfade=transition=fade:duration=${fade}:offset=${offset.toFixed(3)}${v}`);
    parts.push(`${aPrev}[${k}:a]acrossfade=d=${fade}${a}`);
    vPrev = v; aPrev = a;
  }
  args.push('-filter_complex', parts.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', output);
  return args;
}

/**
 * Jonction planche ↔ vidéo avec la « vague » : coupe sèche à `cut` (milieu de la vague),
 * la séquence PNG transparente (0,6 s) est superposée centrée sur la coupe, whoosh mixé, fondu audio 0,2 s.
 */
export function wipeJoinArgs(a: string, aDur: number, b: string, wipePattern: string, output: string, whoosh?: string, wipeDur = 0.6): string[] {
  const start = Math.max(0, aDur - wipeDur / 2);
  const args = ['-y', '-i', a, '-i', b, '-framerate', '30', '-i', wipePattern];
  if (whoosh) args.push('-i', whoosh);
  const f = [
    `[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[cv][ca0]`,
    `[2:v]setpts=PTS-STARTPTS+${start.toFixed(3)}/TB[w]`,
    `[cv][w]overlay=0:0:eof_action=pass,format=yuv420p[v]`,
    `[ca0]afade=t=out:st=${(aDur - 0.2).toFixed(3)}:d=0.2,afade=t=in:st=${aDur.toFixed(3)}:d=0.2[ca]`,
  ];
  if (whoosh) f.push(`[3:a]adelay=${Math.round(start * 1000)}|${Math.round(start * 1000)},volume=0.6[wh]`, `[ca][wh]amix=inputs=2:duration=first:normalize=0[a]`);
  else f[3] = f[3].replace('[ca]', '[a]');
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', output);
  return args;
}

/** Concaténation sans réencodage (liste concat). */
export function concatListArgs(listFile: string, output: string): string[] {
  return ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', output];
}

/** 720p du streaming (débit limité pour les petites connexions) */
export const ENC_720 = ['-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-b:v', '2500k', '-maxrate', '2800k', '-bufsize', '5000k',
  '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-r', '30'];
/** HLS : 1080p et 720p recopiés sans réencodage (encodés avec chaque séquence, GOP de 2 s déjà fixé), segments de 6 s, master.m3u8. */
export function hlsArgs(input: string, input720: string, outDir: string): string[] {
  return ['-y', '-i', input, '-i', input720,
    '-map', '0:v', '-map', '0:a', '-map', '1:v', '-map', '0:a', '-c:v', 'copy', '-af', 'aresample=async=1000:min_hard_comp=0.02',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', `${outDir}/%v/seg_%04d.ts`, '-master_pl_name', 'master.m3u8',
    '-var_stream_map', 'v:0,a:0,name:1080p v:1,a:1,name:720p', `${outDir}/%v/index.m3u8`];
}

/** Encodage final du 1080p (segments) : qualité constante (CRF 20 ; préréglage « faster » : un tiers
 *  plus rapide que « medium » pour une qualité mesurée quasi identique),
 *  plafonnée à 8 Mb/s pour rester fluide en streaming (débit conseillé par YouTube pour du 1080p30). */
export const ENC_1080 = ['-c:v', 'libx264', '-preset', 'faster', '-profile:v', 'high', '-crf', '20', '-maxrate', '8000k', '-bufsize', '16000k',
  '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-r', '30',
  '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2']; // son non compressé (.mov) : bout à bout sans le moindre clic, compressé une seule fois à la fin

export interface SegmentOpts { fade?: number; head?: string; tail?: string; whoosh?: string; wipeHalf?: number; bug?: string; /** même séquence en 720p (image seule), encodée dans la même passe */ out720?: string; /** suite d'un quart : le logo reprend où il en était */ bugAt?: number }
/** Logo BeHoop (piste transparente d'une minute, en boucle) : coin haut droit, animation 0,8 s après le début de la séquence. */
export const BUG_DELAY = 0.8, BUG_LOOP = 60;
const BUG_POS = 'W-w-36:20';
/**
 * Encode un segment du film en une seule passe : fondus enchaînés vidéo↔vidéo (0,25 s) + fondu audio,
 * moitié « sortie » de la vague au début (head) et moitié « entrée » à la fin (tail), whoosh sur la vague.
 * Entrée « cont » : suite directe de la précédente (même vidéo), collée sans fondu ; « exact » : durée imposée.
 * Tous les segments ont les mêmes paramètres → concaténation finale sans réencodage.
 */
export function segmentArgs(inputs: { path: string; duration: number; cont?: boolean; exact?: boolean }[], output: string, o: SegmentOpts = {}): { args: string[]; duration: number } {
  const fade = o.fade ?? 0.25, half = o.wipeHalf ?? 10 / 30;
  const n = inputs.length;
  const args = ['-y'];
  inputs.forEach((i) => args.push('-i', i.path));
  let k = n;
  const hi = o.head ? (args.push('-framerate', '30', '-i', o.head), k++) : -1;
  const ti = o.tail ? (args.push('-framerate', '30', '-i', o.tail), k++) : -1;
  const wi = o.whoosh && o.tail ? (args.push('-i', o.whoosh), k++) : -1;
  const bi = o.bug ? (args.push('-stream_loop', '-1', '-i', o.bug), k++) : -1;
  const f: string[] = [];
  // Morceaux d'une même vidéo d'abord recollés ; puis fondus entre vidéos
  let clips = inputs.map((x, i) => ({ v: `[${i}:v]`, a: `[${i}:a]`, d: x.duration }));
  if (inputs.some((x) => x.cont || x.exact)) {
    const groups: number[][] = [];
    inputs.forEach((x, i) => { if (x.cont && i > 0) groups[groups.length - 1].push(i); else groups.push([i]); });
    clips = groups.map((g, k) => {
      for (const i of g) {
        const d = inputs[i].duration.toFixed(3), e = inputs[i].exact;
        f.push(e ? `[${i}:v]trim=end=${d}[pv${i}]` : `[${i}:v]null[pv${i}]`, e ? `[${i}:a]apad=whole_dur=${d},atrim=end=${d}[pa${i}]` : `[${i}:a]anull[pa${i}]`);
      }
      f.push(`${g.map((i) => `[pv${i}][pa${i}]`).join('')}concat=n=${g.length}:v=1:a=1[cv${k}][ga${k}]`, `[cv${k}]fps=30,settb=AVTB[gv${k}]`);
      return { v: `[gv${k}]`, a: `[ga${k}]`, d: g.reduce((t, i) => t + inputs[i].duration, 0) };
    });
  }
  let v = clips[0].v, a = clips[0].a, off = 0;
  for (let i = 1; i < clips.length; i++) {
    off += clips[i - 1].d - fade;
    f.push(`${v}${clips[i].v}xfade=transition=fade:duration=${fade}:offset=${off.toFixed(3)}[x${i}]`, `${a}${clips[i].a}acrossfade=d=${fade}[y${i}]`);
    v = `[x${i}]`; a = `[y${i}]`;
  }
  const T = clips.reduce((t, c) => t + c.d, 0) - fade * (clips.length - 1);
  // Logo sous les vagues de transition (posé avant elles)
  if (bi >= 0) { const ph = o.bugAt ? (((o.bugAt - BUG_DELAY) % BUG_LOOP) + BUG_LOOP) % BUG_LOOP : -1;
    f.push(ph >= 0 ? `[${bi}:v]trim=start=${ph.toFixed(3)},setpts=PTS-STARTPTS[bug]` : `[${bi}:v]setpts=PTS-STARTPTS+${BUG_DELAY}/TB[bug]`, `${v}[bug]overlay=${BUG_POS}:shortest=1[vl]`); v = '[vl]'; }
  if (hi >= 0) { f.push(`${v}[${hi}:v]overlay=0:0:eof_action=pass[vh]`); v = '[vh]'; }
  if (ti >= 0) { f.push(`[${ti}:v]setpts=PTS-STARTPTS+${(T - half).toFixed(3)}/TB[tw]`, `${v}[tw]overlay=0:0:eof_action=pass[vt]`); v = '[vt]'; }
  f.push(o.out720 ? `${v}format=yuv420p,setsar=1,split=2[v][s];[s]scale=-2:720[v7]` : `${v}format=yuv420p,setsar=1[v]`);
  const af = [o.head ? 'afade=t=in:d=0.2' : '', o.tail ? `afade=t=out:st=${Math.max(0, T - 0.2).toFixed(3)}:d=0.2` : ''].filter(Boolean).join(',') || 'anull';
  f.push(`${a}${af}[a0]`);
  if (wi >= 0) {
    const ms = Math.round(Math.max(0, T - half) * 1000);
    f.push(`[${wi}:a]adelay=${ms}|${ms},volume=0.7[wh]`, `[a0][wh]amix=inputs=2:duration=first:normalize=0[a]`);
  } else f[f.length - 1] = f[f.length - 1].replace('[a0]', '[a]');
  // Son complété jusqu'à la durée exacte de l'image : sinon tout le son de la suite du film serait en avance
  f[f.length - 1] = f[f.length - 1].replace(/\[a\]$/, `,apad=whole_dur=${T.toFixed(3)}[a]`);
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-t', T.toFixed(3), ...ENC_1080, output);
  if (o.out720) args.push('-map', '[v7]', '-t', T.toFixed(3), ...ENC_720, '-an', o.out720);
  return { args, duration: T };
}

export function posterArgs(input: string, output: string, at = 3): string[] {
  return ['-y', '-ss', String(at), '-i', input, '-frames:v', '1', '-q:v', '3', output];
}

/** Cadrage d'un Moment : « full » = recadré plein écran (pos : 0 gauche → 1 droite), « fit » = image entière sur fond flou */
export type MomentLayout = 'full' | 'fit';
/** Un passage d'un Moment, mis au format vertical 1080×1920 (encodage intermédiaire de haute qualité). */
/** Point de cadrage : à t secondes du début du passage, cadre à la position pos (0 gauche → 1 droite) */
export interface CropKey { t: number; pos: number }
/** Position du cadre au fil du temps (expression FFmpeg) : glissement doux (smoothstep) d'un point de cadrage au suivant */
export function cropPosExpr(keys: CropKey[]): string {
  const k = [...keys].filter((x) => Number.isFinite(x.t) && Number.isFinite(x.pos)).sort((a, b) => a.t - b.t).map((x) => ({ t: Math.max(0, x.t), pos: Math.min(1, Math.max(0, x.pos)) }));
  if (!k.length) return '0.500';
  let e = k[k.length - 1].pos.toFixed(3);
  for (let i = k.length - 2; i >= 0; i--) {
    const a = k[i], b = k[i + 1], d = Math.max(0.05, b.t - a.t);
    const s = `((t-${a.t.toFixed(2)})/${d.toFixed(2)})`;
    e = `if(lt(t\\,${b.t.toFixed(2)})\\,${a.pos.toFixed(3)}+(${(b.pos - a.pos).toFixed(3)})*${s}*${s}*(3-2*${s})\\,${e})`;
  }
  return `if(lt(t\\,${k[0].t.toFixed(2)})\\,${k[0].pos.toFixed(3)}\\,${e})`;
}
/** Zoom progressif sur l'action (facteur à l'instant t du passage) : monte en 0,5 s jusqu'à ×1,3 à `at`, tient 1 s, redescend en 0,6 s */
export function zoomExpr(at: number): string {
  const a = Math.max(0, at - 0.5), b = at, c = at + 1, d = at + 1.6, Z = 0.3;
  const ease = (x: string) => `(${x})*(${x})*(3-2*(${x}))`;
  return `if(lt(it,${a.toFixed(2)}),1,if(lt(it,${b.toFixed(2)}),1+${Z}*${ease(`(it-${a.toFixed(2)})/${(b - a || 0.01).toFixed(2)}`)},if(lt(it,${c.toFixed(2)}),${1 + Z},if(lt(it,${d.toFixed(2)}),1+${Z}*(1-${ease(`(it-${c.toFixed(2)})/${(d - c).toFixed(2)}`)}),1))))`;
}
/** Netteté légère après un recadrage vertical (l'image y est agrandie presque deux fois) */
export const VSHARP = ',cas=0.25:planes=1';
export interface ClipFx { zoomAt?: number | null; slow?: number; t0?: number; look?: Look; /** coin de l'image sans le logo incrusté (ops/render/unlogo.ts), reposé avant le recadrage ; découpe exacte seulement */ patch?: string }
/** Place du coin repris (vidéo de match 1920×1080) */
export const PATCH_POS = '1164:20';
/**
 * Un passage au format vertical. zoomAt : zoom sur l'action à cet instant du passage ; slow : vitesse (0,5 = ralenti, son ralenti aussi).
 * t0 : heure de la première image de la source → découpe exacte à l'image près (la recherche rapide dans un HLS peut
 * tomber à côté de plusieurs dixièmes de seconde : le cadrage suivrait alors l'action en retard).
 */
export function momentClipArgs(input: string, start: number, end: number, layout: MomentLayout, pos: number | CropKey[], output: string, fx: ClipFx = {}): string[] {
  const keys = typeof pos === 'number' ? [{ t: 0, pos }] : pos;
  const slow = fx.slow && fx.slow < 1 ? fx.slow : 1;
  // Ralenti : le cadrage suit le temps du passage (avant ralenti), puis les images sont étirées
  const sl = slow < 1 ? `,setpts=${(1 / slow).toFixed(3)}*PTS` : '';
  const zoom = fx.zoomAt != null && slow === 1 ? `,zoompan=z='${zoomExpr(fx.zoomAt)}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30` : '';
  const exact = fx.t0 != null && Number.isFinite(fx.t0), span = `start=${((fx.t0 ?? 0) + start).toFixed(3)}:duration=${(end - start).toFixed(3)}`;
  const pt = exact ? fx.patch : undefined;
  const vin = pt ? `[0:v]trim=${span},setpts=PTS-STARTPTS[m0];[m0][1:v]overlay=${PATCH_POS}:eof_action=pass,` : exact ? `[0:v]trim=${span},` : '[0:v]', lk = fx.look?.vf ? `${fx.look.vf},` : '';
  const v = layout === 'full'
    ? `${vin}${lk}scale=-2:1920:flags=lanczos,setpts=PTS-STARTPTS,crop=1080:1920:(iw-1080)*(${cropPosExpr(keys)}):0${VSHARP}${sl},setsar=1,fps=30${zoom},format=yuv420p[v]`
    : `${vin}${lk}setpts=PTS-STARTPTS,split=2[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:2,eq=brightness=-0.15[b];` +
      `[fg]scale=1080:-2:flags=lanczos[f];[b][f]overlay=0:(H-h)/2${sl},setsar=1,fps=30${zoom},format=yuv420p[v]`;
  const af = [fx.look?.af, slow < 1 ? `atempo=${slow}` : ''].filter(Boolean).join(','), a = af ? ['-filter:a', af] : [];
  const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', output];
  const len = ((end - start) / slow).toFixed(3);
  if (exact) return ['-y', '-copyts', '-i', input, ...(pt ? ['-i', pt] : []), '-t', len, '-filter_complex',
    `${v};[0:a]atrim=${span},asetpts=PTS-STARTPTS${af ? `,${af}` : ''}[a]`, '-map', '[v]', '-map', '[a]', ...enc];
  // Début + durée (et non « -to ») : même résultat quelle que soit la version de FFmpeg
  return ['-y', '-ss', String(start), '-i', input, '-t', len, '-filter_complex', v, '-map', '[v]', '-map', '0:a?', ...a, ...enc];
}
/** Passage + son replay au ralenti, bout à bout (même format : réencodage rapide sans perte visible) */
export function joinPairArgs(a: string, b: string, output: string): string[] {
  return ['-y', '-i', a, '-i', b, '-filter_complex', '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]', '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', output];
}

export interface MomentJoin { clips: { path: string; duration: number }[];
  /** Bandeau du score : une image pour tout le Moment, ou une par plage de temps (score au moment du passage) ; aucun si absent */
  banner?: string; banners?: { path: string; from: number; to: number }[];
  /** Le logo animé s'arrête à cet instant (carte de fin) */
  bugUntil?: number; output: string; bug?: string; wave?: string; waveCut?: number; whoosh?: string;
  /** Bande son du catalogue : elle REMPLACE le son du match (pas de mélange), à partir de `start` s dans le morceau */
  music?: { path: string; start: number };
  /** Textes animés (séquences PNG transparentes) posés à `at` s du Moment, coin haut gauche en (x, y) */
  overlays?: { frames: string; at: number; x: number; y: number }[] }
/**
 * Assemblage d'un Moment : passages bout à bout, vague par-dessus chaque coupure (elle couvre l'écran à l'instant de la
 * coupure), bandeau du score en haut, logo BeHoop animé juste sous le bandeau (hors des commandes des lecteurs, YouTube Shorts compris).
 */
export function momentJoinArgs(o: MomentJoin): { args: string[]; duration: number } {
  const n = o.clips.length, args = ['-y'];
  o.clips.forEach((c) => args.push('-i', c.path));
  let k = n;
  const bl = o.banners ?? (o.banner ? [{ path: o.banner, from: 0, to: 1e6 }] : []);
  const bi = bl.map((x) => (args.push('-i', x.path), k++));
  const gi = o.bug ? (args.push('-stream_loop', '-1', '-i', o.bug), k++) : -1;
  const cuts: number[] = []; let acc = 0;
  for (let i = 0; i < n - 1; i++) { acc += o.clips[i].duration; cuts.push(acc); }
  const T = acc + o.clips[n - 1].duration;
  const wi = o.wave ? cuts.map(() => (args.push('-framerate', '30', '-i', o.wave!), k++)) : [];
  const hi = o.whoosh && cuts.length ? (args.push('-i', o.whoosh), k++) : -1;
  const mi = o.music ? (args.push('-ss', Math.max(0, o.music.start).toFixed(2), '-i', o.music.path), k++) : -1;
  const oi = (o.overlays ?? []).map((x) => (args.push('-framerate', '30', '-i', x.frames), k++));
  const f: string[] = [];
  if (mi >= 0) {
    // Son du match retiré : seule la musique (fondu d'entrée très court, fondu de sortie sur la dernière seconde et demie)
    f.push(`${o.clips.map((_, i) => `[${i}:v]`).join('')}concat=n=${n}:v=1:a=0[v0]`);
    f.push(`[${mi}:a]atrim=0:${T.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.15,afade=t=out:st=${Math.max(0, T - 1.5).toFixed(3)}:d=1.5,apad[a0]`);
  } else f.push(`${o.clips.map((_, i) => `[${i}:v][${i}:a]`).join('')}concat=n=${n}:v=1:a=1[v0][a0]`);
  let v = '[v0]';
  // Textes sous la vague (la vague couvre tout aux coupures) et sous le bandeau
  oi.forEach((w, i) => { const x = o.overlays![i]; f.push(`[${w}:v]setpts=PTS-STARTPTS+${x.at.toFixed(3)}/TB[t${i}]`, `${v}[t${i}]overlay=${x.x}:${x.y}:eof_action=pass[vt${i}]`); v = `[vt${i}]`; });
  wi.forEach((w, i) => { f.push(`[${w}:v]setpts=PTS-STARTPTS+${(cuts[i] - (o.waveCut ?? 0.35)).toFixed(3)}/TB[w${i}]`, `${v}[w${i}]overlay=0:0:eof_action=pass[vw${i}]`); v = `[vw${i}]`; });
  bi.forEach((w, i) => { const x = bl[i]; const en = x.from <= 0 && x.to >= 1e5 ? '' : `:enable='between(t,${x.from.toFixed(3)},${x.to.toFixed(3)})'`;
    f.push(`${v}[${w}:v]overlay=0:0${en}[vb${i}]`); v = `[vb${i}]`; });
  if (gi >= 0) { f.push(`[${gi}:v]setpts=PTS-STARTPTS+0.6/TB[bug]`, `${v}[bug]overlay=W-w-24:300:shortest=1${o.bugUntil != null ? `:enable='lt(t,${o.bugUntil.toFixed(3)})'` : ''}[vl]`); v = '[vl]'; }
  f.push(`${v}format=yuv420p[v]`);
  if (hi >= 0) {
    f.push(`[${hi}:a]asplit=${cuts.length}${cuts.map((_, i) => `[h${i}]`).join('')}`);
    cuts.forEach((c, i) => { const ms = Math.max(0, Math.round((c - 0.3) * 1000)); f.push(`[h${i}]adelay=${ms}|${ms},volume=0.6[hd${i}]`); });
    f.push(`[a0]${cuts.map((_, i) => `[hd${i}]`).join('')}amix=inputs=${cuts.length + 1}:duration=first:normalize=0[a]`);
  } else f.push('[a0]anull[a]');
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-t', T.toFixed(3),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '8000k', '-bufsize', '16000k', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', o.output);
  return { args, duration: T };
}

/** Carte de fin (image fixe) → courte vidéo avec léger zoom et fondu d'entrée, son muet (la musique continue par-dessus) */
export const END_LEN = 2.5;
export function endCardArgs(png: string, output: string): string[] {
  return ['-y', '-loop', '1', '-framerate', '30', '-i', png, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(END_LEN),
    '-filter_complex', `[0:v]scale=1080:1920,setsar=1,zoompan=z='1+0.0007*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,fade=t=in:st=0:d=0.3,format=yuv420p[v]`,
    '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-shortest', output];
}

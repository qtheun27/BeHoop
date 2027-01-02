// Studio BeHoop : rendu d'un montage à partir de fichiers locaux (séparé de studio.ts — Firestore / R2 — pour être testé en local).
// Chaque bloc devient une courte vidéo au format final (1080×1920 vertical ou 1920×1080 horizontal, 30 i/s, son stéréo 48 kHz),
// puis tout est assemblé en une passe : transitions (coupe, vague BeHoop, fondus et effets FFmpeg), bruitages, musique.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Browser } from '@playwright/test';
import { existsSync } from 'node:fs';
import { posterHit, type PosterData, type TextFx } from '../../shared/poster';
import type { TextLay } from '../../shared/textLay';
import { ff, probe } from './run';
import { measureLook } from './look';
import { waveFrames, WAVE_CUT } from './wave';
import { bugTrack } from './bug';
import { cleanCorner, logoTrack } from './unlogo';
import type { Look } from '../../shared/look';
import { PATCH_POS, TONEMAP, VSHARP, cropPosExpr, zoomExpr, joinPairArgs, type CropKey } from '../../shared/ffmpeg';
import { textFrames, scorePng, TEXT_Y } from './textFx';
import { SCORE_BOX, TAG_Y_SCORE } from '../../shared/scoreBug';
import { FREEZE_LEN, SLOW_SRC, freezeAt, passLen, slowAt, slowExpr, toOut, type ClipFx, type StudioEnd } from '../../shared/studio';
import { mixGains } from '../../shared/musicFit';
import { CELL_GEQ, TR_CELLS } from '../../shared/transition';
import { TR_LEN, STUDIO_END, overlaps, type TrId, type TextStyle, type TextBg, type PhotoMove } from '../../shared/studio';

const ROOT = resolve(import.meta.dirname, '../..');
export const SFX_DIR = join(ROOT, 'web/public/sfx');
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
const font = (pkg: string, file: string) => readFileSync(join(ROOT, 'node_modules/@fontsource', pkg, 'files', file)).toString('base64');
/** Niveau du son des vidéos (réglé vers -18 LUFS) au-delà duquel la musique s'efface */
const DUCK_AT = 0.2;
export const dims = (format: 'v' | 'h') => (format === 'h' ? { W: 1920, H: 1080 } : { W: 1080, H: 1920 });

/** Image « entière sur fond flou » au format W×H (filtre FFmpeg, entrée [in], sortie [out]) */
const fitBlur = (W: number, H: number, input: string, out: string) =>
  `${input}split=2[bg_][fg_];[bg_]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=40:2,eq=brightness=-0.15[b_];` +
  `[fg_]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[f_];[b_][f_]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30,format=yuv420p${out}`;

/** Passage d'une vidéo de match (source 16:9) : vertical recadré (pos 0 gauche → 1 droite) ou image entière sur fond flou ; horizontal plein cadre */
/** Taille paire agrandie du recadrage zoomé (zf 1 → 2) */
const ev = (x: number) => 2 * Math.round(x / 2);
/** Passage d'une vidéo de match. t0 : horodatage de la 1re image de la liste HLS ; le passage est alors découpé à l'image
 *  près dans le flux vidéo (la recherche rapide « -ss » de FFmpeg sur une liste HLS peut tomber jusqu'à près d'une
 *  seconde à côté quand le son et l'image d'un segment ne commencent pas au même instant → cadrage en décalage). */
export function clipPartArgs(o: { input: string; start: number; len: number; W: number; H: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; output: string; t0?: number; look?: Look; /** coin sans le logo incrusté (unlogo.ts) */ patch?: string }): string[] {
  const { W, H } = o, z = Math.min(2, Math.max(1, o.zf ?? 1)), py = (o.py ?? 0.5).toFixed(3);
  const exact = o.t0 != null && Number.isFinite(o.t0), a = exact ? (o.t0! + o.start).toFixed(3) : '', d = o.len.toFixed(3);
  const lk = o.look?.vf ? `${o.look.vf},` : '', af = o.look?.af ? `,${o.look.af}` : '';
  const pt = exact ? o.patch : undefined;
  const pre = `${exact ? `[0:v]trim=start=${a}:duration=${d},` : '[0:v]'}setpts=PTS-STARTPTS${pt ? `[m0];[m0][2:v]overlay=${PATCH_POS}:eof_action=pass` : ''},${lk}`;
  const v = W > H ? `${pre}scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v]`
    : o.fit === 'full' ? `${pre}scale=-2:${ev(H * z)}:flags=lanczos,crop=${W}:${H}:(iw-${W})*(${o.keys?.length ? cropPosExpr(o.keys) : o.pos.toFixed(3)}):(ih-${H})*${py}${VSHARP},setsar=1,fps=30,format=yuv420p[v]`
    : fitBlur(W, H, pre, '[v]');
  if (exact) return ['-y', '-copyts', '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', ...(pt ? ['-i', pt] : []), '-t', d,
    '-filter_complex', o.sound ? `${v};[0:a]atrim=start=${a}:duration=${d},asetpts=PTS-STARTPTS${af}[a]` : v, '-map', '[v]', '-map', o.sound ? '[a]' : '1:a', ...ENC, o.output];
  return ['-y', '-ss', o.start.toFixed(3), '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', d,
    '-filter_complex', v, '-map', '[v]', '-map', o.sound ? '0:a?' : '1:a', ...(o.sound && o.look?.af ? ['-filter:a', o.look.af] : []), ...ENC, o.output];
}
/** Vidéo déjà montée (Moment) : gardée entière, sur fond flou si son format diffère ; son conservé */
export function videoPartArgs(o: { input: string; len: number; W: number; H: number; output: string; sound: boolean }): string[] {
  return ['-y', '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', o.len.toFixed(3),
    '-filter_complex', fitBlur(o.W, o.H, '[0:v]', '[v]'), '-map', '[v]', '-map', o.sound ? '0:a?' : '1:a', ...ENC, o.output];
}
/** Vidéo envoyée depuis l'appareil (tout format, souvent verticale ; HDR de l'iPhone converti en SDR) :
 *  image entière sur fond flou, ou plein cadre recadré (pos 0 gauche → 1 droite) ; silence si pas de son ou son coupé */
export function devPartArgs(o: { input: string; start: number; len: number; W: number; H: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; hasAudio: boolean; hdr: boolean; output: string; look?: Look }): string[] {
  const { W, H } = o, z = Math.min(2, Math.max(1, o.zf ?? 1)), py = (o.py ?? 0.5).toFixed(3);
  const pre = `[0:v]setpts=PTS-STARTPTS,${o.hdr ? `${TONEMAP},` : ''}${o.look?.vf ? `${o.look.vf},` : ''}`;
  const v = o.fit === 'full' ? `${pre}scale=${ev(W * z)}:${ev(H * z)}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos,crop=${W}:${H}:(iw-${W})*(${o.keys?.length ? cropPosExpr(o.keys) : o.pos.toFixed(3)}):(ih-${H})*${py},setsar=1,fps=30,format=yuv420p[v]`
    : fitBlur(W, H, pre, '[v]');
  return ['-y', '-ss', o.start.toFixed(3), '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', o.len.toFixed(3),
    '-filter_complex', v, '-map', '[v]', '-map', o.sound && o.hasAudio ? '0:a:0' : '1:a', ...(o.sound && o.hasAudio && o.look?.af ? ['-filter:a', o.look.af] : []), ...ENC, o.output];
}
/** Zoom progressif sur l'action (même courbe que les Moments) */
export function zoomPartArgs(input: string, output: string, W: number, H: number, at: number): string[] {
  return ['-y', '-i', input, '-filter_complex', `[0:v]zoompan=z='${zoomExpr(at)}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,setsar=1,format=yuv420p[v]`,
    '-map', '[v]', '-map', '0:a', ...ENC, output];
}
/** Ralenti progressif et arrêt sur image : images replacées dans le temps (fps comble en répétant la dernière), son ralenti
 *  par morceaux et coupé pendant l'arrêt ; éclair blanc et couleurs atténuées sur l'image arrêtée */
export function warpPartArgs(input: string, output: string, b: { len: number } & Pick<ClipFx, 'slow' | 'freeze'>): string[] {
  const tb = { s: 0, e: b.len, slow: b.slow, freeze: b.freeze }, ns = { ...tb, freeze: undefined }, f = freezeAt(tb), a = slowAt(tb), L = passLen(tb).toFixed(3), z = f != null ? toOut(tb, f) : 0;
  const px = f == null ? '' : `,eq=eval=frame:brightness='if(between(t,${z.toFixed(3)},${(z + 0.25).toFixed(3)}),0.7*(1-(t-${z.toFixed(3)})/0.25),0)':saturation='if(between(t,${z.toFixed(3)},${(z + FREEZE_LEN).toFixed(3)}),0.45,1)'`;
  const v = `[0:v]setpts='(${slowExpr(tb)}${f != null ? `+if(gt(T,${f.toFixed(3)}),${FREEZE_LEN},0)` : ''})/TB',fps=30,tpad=stop_mode=clone:stop_duration=1${px},format=yuv420p[v]`;
  const cuts = [...new Set([0, ...(a != null ? [a, a + 0.4, a + SLOW_SRC - 0.4, a + SLOW_SRC] : []), ...(f != null ? [f] : []), b.len])].sort((x, y) => x - y), au: string[] = [], n: string[] = [];
  const src = cuts.slice(1).map((q, i) => [cuts[i], q]).filter(([p, q]) => q - p > 0.02);
  src.forEach(([p, q], i) => { const d = toOut(ns, q) - toOut(ns, p), r = Math.max(0.5, (q - p) / d);
    au.push(`[s${i}]atrim=start=${p.toFixed(3)}:end=${q.toFixed(3)},asetpts=PTS-STARTPTS${r < 0.999 ? `,atempo=${r.toFixed(4)}` : ''},apad,atrim=duration=${d.toFixed(3)}${q === f ? `,afade=t=out:st=${Math.max(0, d - 0.12).toFixed(3)}:d=0.12` : p === f ? ',afade=t=in:d=0.12' : ''}[q${i}]`); n.push(`[q${i}]`);
    if (q === f) { au.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${FREEZE_LEN}[qf]`); n.push('[qf]'); } });
  return ['-y', '-i', input, '-filter_complex', [v, `[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit=${src.length}${src.map((_, i) => `[s${i}]`).join('')}`, ...au, `${n.join('')}concat=n=${n.length}:v=0:a=1,apad[a]`].join(';'),
    '-map', '[v]', '-map', '[a]', '-t', L, ...ENC, output];
}
/** Textes animés (séquences PNG transparentes de 1080 px de large) posés sur un passage, centrés */
export function overlayPartArgs(input: string, output: string, W: number, list: { frames: string; at: number; x?: number; y: number; /** image fixe, affichée tout du long */ still?: boolean }[]): string[] {
  const args = ['-y', '-i', input], f: string[] = []; let v = '[0:v]';
  list.forEach((x, i) => { args.push(...(x.still ? [] : ['-framerate', '30']), '-i', x.frames);
    if (x.still) { f.push(`${v}[${i + 1}:v]overlay=${x.x ?? 0}:${x.y}[o${i}]`); v = `[o${i}]`; return; }
    f.push(`[${i + 1}:v]setpts=PTS-STARTPTS+${x.at.toFixed(3)}/TB[t${i}]`, `${v}[t${i}]overlay=${x.x ?? Math.round((W - 1080) / 2)}:${x.y}:eof_action=pass[o${i}]`); v = `[o${i}]`; });
  f.push(`${v}format=yuv420p[v]`);
  return [...args, '-filter_complex', f.join(';'), '-map', '[v]', '-map', '0:a', ...ENC, output];
}
/** Ralenti ×0,5 (son ralenti aussi) */
export const slowPartArgs = (input: string, output: string): string[] => ['-y', '-i', input, '-filter_complex', '[0:v]setpts=2*PTS[v];[0:a]atempo=0.5[a]', '-map', '[v]', '-map', '[a]', ...ENC, output];
/** Position verticale d'un texte : vidéo verticale comme les Moments ; horizontale : haut, milieu, bas de l'image */
const textY = (y: string, H: number) => (H > 1080 ? TEXT_Y[y] ?? TEXT_Y.mid : Math.round((y === 'top' ? 0.24 : y === 'low' ? 0.76 : 0.5) * H - 280));
/** Photo : entière sur fond flou, léger zoom (Ken Burns) */
export function photoPartArgs(o: { input: string; len: number; W: number; H: number; output: string; move?: PhotoMove }): string[] {
  const n = Math.round(o.len * 30);
  // Zoom avant (défaut), zoom arrière, panoramique gauche → droite (image agrandie de 10 %), fixe
  const zp = { in: `z='1+0.06*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`, out: `z='1.06-0.06*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`,
    pan: `z='1.1':x='(iw-iw/zoom)*on/${n}':y='ih/2-(ih/zoom/2)'`, none: `z='1':x='0':y='0'` }[o.move ?? 'in'];
  return ['-y', '-loop', '1', '-framerate', '30', '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', o.len.toFixed(3),
    '-filter_complex', `${fitBlur(o.W, o.H, '[0:v]', '[c]')};[c]zoompan=${zp}:d=1:s=${o.W}x${o.H}:fps=30,format=yuv420p[v]`,
    '-map', '[v]', '-map', '1:a', ...ENC, o.output];
}
/** Séquence d'images (écran de texte, carte de fin) → vidéo muette */
export function framesPartArgs(pattern: string, len: number, output: string): string[] {
  return ['-y', '-framerate', '30', '-i', pattern, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', len.toFixed(3),
    '-map', '0:v', '-map', '1:a', ...ENC, output];
}

const BG: Partial<Record<TextBg, { bg: string; fg: string; accent: string }>> = {
  black: { bg: 'radial-gradient(80% 60% at 50% 45%,#1b2233,#05070b 70%)', fg: '#fff', accent: '#f26a1b' },
  orange: { bg: 'linear-gradient(150deg,#f5a623,#f26a1b 55%,#c94c0c)', fg: '#fff', accent: '#0a0c12' },
  blue: { bg: 'linear-gradient(150deg,#3d8fdb,#163a6b 70%)', fg: '#fff', accent: '#f5a623' },
  white: { bg: 'radial-gradient(80% 60% at 50% 45%,#ffffff,#e9edf3 75%)', fg: '#0a0c12', accent: '#f26a1b' },
  red: { bg: 'linear-gradient(150deg,#e8414f,#a50d26 65%,#5c0715)', fg: '#fff', accent: '#f2c14e' },
  green: { bg: 'linear-gradient(150deg,#2fb36b,#0f7a41 60%,#063d20)', fg: '#fff', accent: '#f2c14e' },
  grad: { bg: 'linear-gradient(160deg,#f2c14e 0%,#f26a1b 35%,#1c2233 75%,#0a0c12)', fg: '#fff', accent: '#3d8fdb' },
};
/** Mise en page des textes (shared/textFit.ts), la même que l'aperçu de l'appli */
let fitJs: Promise<string> | null = null;
const fitCode = () => (fitJs ??= import('esbuild').then(async (e) => (await e.build({ entryPoints: [join(ROOT, 'shared/textFit.ts')], bundle: true, format: 'iife', globalName: 'TF', target: 'chrome110', write: false })).outputFiles[0].text));
/** Page d'un écran de texte animé (W×H, durée len), contrôlée image par image par window.seek(ms) */
export async function textCardHtml(text: string, st: TextStyle, bg: TextBg, W: number, H: number, len: number, logo = false, lay: TextLay = {}): Promise<string> {
  const c = BG[bg] ?? BG.black!, small = Math.min(W, H);
  // Carte de fin : logo BeHoop discret en bas (emblème + lettrage), le texte remonte au-dessus
  const em = logo ? `data:image/png;base64,${readFileSync(join(ROOT, `icons/emblem-${bg === 'white' ? 'light' : 'dark'}.png`)).toString('base64')}` : '';
  const solo = logo && !text.trim(), lh = Math.round(small * (solo ? 0.13 : 0.075)), hoop = bg === 'orange' ? '#0a0c12' : '#f26a1b';
  const foot = logo ? `<div id="lg"><div class="r"><img src="${em}" alt=""><span class="wm">Be<i>Hoop</i></span></div><div class="u">behoop.be</div></div>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Anton;src:url(data:font/woff2;base64,${font('anton', 'anton-latin-400-normal.woff2')}) format('woff2')}
@font-face{font-family:Oswald;font-weight:300;src:url(data:font/woff2;base64,${font('oswald', 'oswald-latin-300-normal.woff2')}) format('woff2')}
@font-face{font-family:Oswald;font-weight:700;src:url(data:font/woff2;base64,${font('oswald', 'oswald-latin-700-normal.woff2')}) format('woff2')}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${c.bg}}
.box{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;}
#lg{position:absolute;left:0;right:0;${solo ? `top:50%;margin-top:-${Math.round(lh * 0.75)}px` : `bottom:${Math.round(H * (H > W ? 0.09 : 0.07))}px`};display:flex;flex-direction:column;align-items:center;gap:${Math.round(lh * 0.15)}px;color:${c.fg}}
#lg .r{display:flex;align-items:center;gap:${Math.round(lh * 0.22)}px}#lg img{height:${lh}px;width:${lh}px;object-fit:contain}
#lg .wm{font:300 ${Math.round(lh * 0.72)}px/1 Oswald,sans-serif;letter-spacing:-.01em}#lg .wm i{font-style:normal;font-weight:700;color:${hoop}}
#lg .u{font:700 ${Math.round(lh * 0.3)}px Oswald,sans-serif;letter-spacing:.16em;opacity:.75;text-transform:uppercase}
#w{color:${c.fg};line-height:1.05}
.impact #w{font-family:Anton,Impact,sans-serif;text-transform:uppercase;line-height:1.2;text-shadow:0 ${Math.round(small * 0.008)}px 0 ${c.accent}}
.clean #w{font-family:Oswald,sans-serif;font-weight:300;letter-spacing:.08em;text-transform:uppercase}
.clean #bar{position:absolute;left:50%;height:${Math.max(4, Math.round(small * 0.006))}px;width:${Math.round(small * 0.22)}px;margin-left:-${Math.round(small * 0.11)}px;background:${c.accent};top:62%}
.neon #w{font-family:Oswald,sans-serif;font-weight:700;text-transform:uppercase;color:#fff;text-shadow:0 0 ${Math.round(small * 0.01)}px #fff,0 0 ${Math.round(small * 0.03)}px ${c.accent},0 0 ${Math.round(small * 0.07)}px ${c.accent}}
.stamp #w{font-family:Anton,Impact,sans-serif;text-transform:uppercase;color:${c.accent === '#0a0c12' ? '#0a0c12' : c.accent};border:${Math.round(small * 0.012)}px solid currentColor;padding:.12em .35em;border-radius:.12em;transform:rotate(-6deg)}
.ch{display:inline-block;white-space:pre}
.type #w{font-family:Oswald,sans-serif;font-weight:700;letter-spacing:.02em}
.band #w{font-family:Anton,Impact,sans-serif;text-transform:uppercase;line-height:1.25;color:${c.accent === '#0a0c12' ? '#fff' : '#fff'}}
.band #w span.l{display:inline-block;margin:.04em 0;background:${c.accent === '#0a0c12' ? '#0a0c12' : c.accent};padding:.02em .3em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
</style></head><body class="${st}">${solo ? '<div id="w" hidden></div>' : `<div class="box"><div id="w"></div>${st === 'clean' ? '<div id="bar"></div>' : ''}</div>`}${foot}
<script>${await fitCode()}</script><script>
window.ready=(async()=>{
const D=${Math.round(len * 1000)}, o={duration:D,fill:'both'}, at=(s)=>Math.min(.99,s*1000/D), w=document.getElementById('w');
await Promise.all(['400 20px Anton','300 20px Oswald','700 20px Oswald'].map((f)=>document.fonts.load(f)));
${solo ? '' : `TF.fitCard(w,${JSON.stringify(text).replace(/</g, '\\u003c')},${JSON.stringify({ st, W, H, low: logo, ...lay })});`}
const st='${st}', out=at(Math.max(.4,D/1000-.35));
if(st==='impact'){
  w.animate([{offset:0,opacity:0,transform:'scale(2.2)'},{offset:at(.18),opacity:1,transform:'scale(.94)',easing:'ease-out'},{offset:at(.3),transform:'scale(1)'},
    {offset:out,opacity:1,transform:'scale(1.06)'},{offset:1,opacity:0,transform:'scale(1.12)'}],o);
} else if(st==='clean'){
  w.animate([{offset:0,opacity:0,letterSpacing:'.3em'},{offset:at(.6),opacity:1,letterSpacing:'.08em',easing:'ease-out'},{offset:out,opacity:1},{offset:1,opacity:0}],o);
  document.getElementById('bar')?.animate([{offset:0,transform:'scaleX(0)'},{offset:at(.5),transform:'scaleX(1)',easing:'ease-out'},{offset:out,transform:'scaleX(1)',opacity:1},{offset:1,opacity:0}],o);
} else if(st==='neon'){
  w.animate([{offset:0,opacity:0},{offset:at(.08),opacity:1},{offset:at(.14),opacity:.2},{offset:at(.2),opacity:1},{offset:at(.26),opacity:.5},{offset:at(.32),opacity:1},{offset:out,opacity:1},{offset:1,opacity:0}],o);
} else if(st==='type'){
  const cs=[...document.querySelectorAll('.c')], end=at(Math.min(D/1000*.6,cs.length*.06));
  cs.forEach((c,i)=>c.animate([{offset:0,opacity:0},{offset:Math.max(.001,end*i/cs.length),opacity:0},{offset:Math.min(.99,end*i/cs.length+.001),opacity:1},{offset:out,opacity:1},{offset:1,opacity:0}],o));
} else if(st==='band'){
  document.querySelectorAll('.l').forEach((l,i)=>{ const a=at(.12*i), b=at(.12*i+.35);
    l.animate([{offset:0,clipPath:'inset(0 100% 0 0)'},{offset:a,clipPath:'inset(0 100% 0 0)'},{offset:b,clipPath:'inset(0 0 0 0)',easing:'cubic-bezier(.6,0,.2,1)'},{offset:out,clipPath:'inset(0 0 0 0)'},{offset:1,clipPath:'inset(0 0 0 100%)'}],o); });
  w.animate([{offset:0,transform:'translateX(-4%)'},{offset:at(.5),transform:'none',easing:'ease-out'},{offset:1,transform:'translateX(2%)'}],o);
} else {
  w.animate([{offset:0,opacity:0,transform:'rotate(-6deg) scale(3)'},{offset:at(.14),opacity:1,transform:'rotate(-6deg) scale(.95)',easing:'ease-in'},{offset:at(.22),transform:'rotate(-6deg) scale(1)'},
    {offset:out,opacity:1,transform:'rotate(-6deg) scale(1)'},{offset:1,opacity:0,transform:'rotate(-6deg) scale(1)'}],o);
}
const lg=document.getElementById('lg'); if(lg) lg.animate([{offset:0,opacity:0,transform:'translateY(20%)'},{offset:at(${solo ? 0.05 : 0.35}),opacity:0,transform:'translateY(20%)'},{offset:at(.7),opacity:1,transform:'none',easing:'ease-out'},{offset:1,opacity:1}],o);
document.getAnimations().forEach((a)=>a.pause());
window.seek=(ms)=>document.getAnimations().forEach((a)=>a.currentTime=ms);
})();
</script></body></html>`;
}

/** Capture d'une page animée image par image (30 i/s) */
async function capture(browser: Browser, html: string, W: number, H: number, len: number, dir: string): Promise<string> {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  try {
    await p.setContent(html, { waitUntil: 'load' });
    await p.evaluate(() => (window as unknown as { ready?: Promise<void> }).ready); await p.evaluate(() => document.fonts.ready.then(() => 0));
    const n = Math.round(len * 30);
    for (let i = 0; i < n; i++) {
      await p.evaluate((t) => (window as unknown as { seek?: (ms: number) => void }).seek?.(t), (i + 0.5) * 1000 / 30);
      await p.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
  } finally { await ctx.close(); }
  return join(dir, '%04d.jpg');
}

// Affiches et textes à effet : même dessin que l'aperçu de l'appli (shared/posterDraw.ts), préparé une fois pour la page de capture
let drawJs: Promise<string> | null = null;
const drawCode = () => (drawJs ??= import('esbuild').then(async (e) => (await e.build({ entryPoints: [join(ROOT, 'shared/posterDraw.ts')], bundle: true, format: 'iife', globalName: 'PD', target: 'chrome110', write: false })).outputFiles[0].text));
const layOf = (b: TextLay): TextLay => ({ sz: b.sz, al: b.al, va: b.va });
type Drawn = { p: PosterData } | ({ t: string; st: TextStyle; bg: TextBg; fx: TextFx; logo?: boolean } & TextLay);
export async function drawnPart(browser: Browser, work: string, name: string, b: Drawn, W: number, H: number, len: number, id?: string): Promise<string> {
  const dir = join(work, `drw_${name}`), out = join(work, `part_${name}.mp4`), js = await drawCode();
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), pg = await ctx.newPage();
  try {
    // Matières, polices et logos lus sur place (dépôt), sans réseau
    await pg.route('**/*', (r) => { const u = decodeURIComponent(new URL(r.request().url()).pathname), f = u.startsWith('/poster/') ? join(ROOT, 'web/public', u) : /^\/(logos|icons)\//.test(u) ? join(ROOT, u) : '';
      if (u === '/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0;background:#000"><div id="r"></div>' });
      return f.startsWith(ROOT) && existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404 }); });
    await pg.goto('http://affiche.local/'); await pg.addScriptTag({ content: js });
    await pg.evaluate(async (x) => { const g = window as any, el = document.getElementById('r')!, o = { format: x.H > x.W ? 'v' : 'h', d: x.len, base: '/poster/', id: x.id };
      g.m = 'p' in x.b ? g.PD.mountPoster(el, x.b.p, o) : g.PD.mountText(el, x.b, { ...o, logo: x.b.logo ? '/icons/' : undefined }); await g.m.ready; }, { b, W, H, len, id });
    for (let i = 0, n = Math.round(len * 30); i < n; i++) { await pg.evaluate((t) => (window as any).m.at(t), (i + 0.5) / 30); await pg.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 }); }
  } finally { await ctx.close(); }
  await ff(framesPartArgs(join(dir, '%04d.jpg'), len, out)); rmSync(dir, { recursive: true, force: true });
  return out;
}

export async function textPart(browser: Browser, work: string, i: number, b: { t: string; st: TextStyle; bg: TextBg; fx?: TextFx; d: number } & TextLay, W: number, H: number) {
  if (b.fx) return drawnPart(browser, work, String(i), { t: b.t, st: b.st, bg: b.bg, fx: b.fx, ...layOf(b) }, W, H, b.d);
  const pat = await capture(browser, await textCardHtml(b.t, b.st, b.bg, W, H, b.d, false, layOf(b)), W, H, b.d, join(work, `txt_${i}`));
  const out = join(work, `part_${i}.mp4`); await ff(framesPartArgs(pat, b.d, out));
  rmSync(join(work, `txt_${i}`), { recursive: true, force: true });
  return out;
}
/** Carte de fin : ton texte (style et fond au choix, comme un écran de texte) et le logo BeHoop en petit */
export async function endPart(browser: Browser, work: string, end: StudioEnd, W: number, H: number) {
  if (end.fx) return drawnPart(browser, work, 'end', { t: end.t, st: end.st, bg: end.bg, fx: end.fx, ...layOf(end), logo: true }, W, H, STUDIO_END);
  const pat = await capture(browser, await textCardHtml(end.t, end.st, end.bg, W, H, STUDIO_END, true, layOf(end)), W, H, STUDIO_END, join(work, 'endc'));
  const out = join(work, 'part_end.mp4'); await ff(framesPartArgs(pat, STUDIO_END, out));
  return out;
}

/** Encodage de la vidéo finale */
const FINAL = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '8000k', '-bufsize', '16000k', '-pix_fmt', 'yuv420p', '-r', '30'];

export interface JoinIn {
  parts: { path: string; duration: number; tr?: TrId; sfx?: string | null; /** bruitage décalé (s) : premier impact d'une affiche */ sfxAt?: number; /** logo BeHoop posé pendant cet élément (passage, vidéo ou photo ; un Moment a déjà le sien) */ logo?: boolean }[];
  /** Piste du logo animé (bug.ts) */
  bug?: string;
  output: string; W: number; H: number;
  /** Séquence de la vague (si au moins une jonction « wave ») et son whoosh */
  wave?: string; whoosh?: string;
  music?: { path: string; start: number; /** équilibre avec le son des vidéos, et musique qui baisse quand elles montent */ mix?: number; duck?: boolean; /** sur mesure : début et fin déjà faits */ own?: boolean } | null;
  /** Garder le son des vidéos sous la musique (baissé) ; sans musique, il est toujours gardé */
  matchSound?: boolean;
  /** vidéo sans aucun son (piste vide : certaines applis refusent un fichier sans piste) */ mute?: boolean;
}
/**
 * Assemblage : chaque jonction est une coupe (concat), une vague (concat + vague posée sur la coupure + whoosh) ou une
 * transition FFmpeg (xfade : les deux blocs se chevauchent TR_LEN s). Les bruitages partent au début de leur bloc.
 */
export function studioJoinArgs(o: JoinIn): { args: string[]; duration: number; starts: number[] } {
  const n = o.parts.length, args = ['-y'];
  o.parts.forEach((p) => args.push('-i', p.path));
  let k = n;
  const f: string[] = [];
  const starts: number[] = [0], cuts: number[] = [];
  // Même base de temps partout : xfade refuse de mélanger celle d'un fichier et celle d'une concaténation
  for (let i = 0; i < n; i++) f.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[p${i}]`);
  let v = '[p0]', a = '[0:a]', L = o.parts[0].duration;
  for (let i = 1; i < n; i++) {
    const tr = o.parts[i - 1].tr;
    if (overlaps(tr)) {
      const off = Math.max(0.05, L - TR_LEN);
      const cells = TR_CELLS[tr!];
      if (cells) {
        // Carrés (Pixels, Dissolution) : petit masque agrandi, début du bloc suivant posé dessus, puis raccord de deux images au bout
        // (toujours par xfade : mêmes durées que les autres transitions)
        const c = Math.round(Math.min(o.W, o.H) / cells), nx = Math.ceil(o.W / c), ny = Math.ceil(o.H / c), e = 2 / 30, d = TR_LEN - e;
        f.push(`color=black:s=${nx}x${ny}:r=30:d=${TR_LEN},format=gray,geq=lum='${CELL_GEQ}',scale=${nx * c}:${ny * c}:flags=neighbor,crop=${o.W}:${o.H}:0:0[m${i}]`,
          `[p${i}]split[h${i}][r${i}]`, `[h${i}]trim=0:${TR_LEN},fps=30,setpts=PTS-STARTPTS[g${i}]`, `[g${i}][m${i}]alphamerge,settb=AVTB,setpts=PTS+${off.toFixed(4)}/TB[q${i}]`,
          `${v}[q${i}]overlay=eof_action=pass:format=yuv420,settb=AVTB[o${i}]`, `[r${i}]trim=start=${d.toFixed(4)},setpts=PTS-STARTPTS[t${i}]`,
          `[o${i}][t${i}]xfade=transition=fade:duration=${e.toFixed(4)}:offset=${(off + d).toFixed(4)}[x${i}]`);
      } else f.push(`${v}[p${i}]xfade=transition=${tr}:duration=${TR_LEN}:offset=${off.toFixed(3)}[x${i}]`);
      f.push(`${a}[${i}:a]acrossfade=d=${TR_LEN}[y${i}]`);
      starts.push(off); L = off + o.parts[i].duration;
    } else {
      f.push(`${v}${a}[p${i}][${i}:a]concat=n=2:v=1:a=1[x${i}][y${i}]`);
      if (tr === 'wave') cuts.push(L);
      starts.push(L); L += o.parts[i].duration;
    }
    v = `[x${i}]`; a = `[y${i}]`;
  }
  const T = L;
  // Logo BeHoop dans le coin (sous le bandeau d'un Moment en vertical, comme les vidéos de match en horizontal), d'un seul
  // tenant sur les éléments qui se suivent ; sous la vague
  const on: [number, number][] = [];
  o.parts.forEach((p, i) => { if (!p.logo) return;
    const a0 = i && overlaps(o.parts[i - 1].tr) ? starts[i] + TR_LEN / 2 : starts[i], z0 = starts[i] + p.duration - (i < n - 1 && overlaps(p.tr) ? TR_LEN / 2 : 0), l = on.at(-1);
    if (l && a0 - l[1] < 0.05) l[1] = z0; else on.push([a0, z0]); });
  if (o.bug && on.length) {
    args.push('-stream_loop', '-1', '-i', o.bug); const g = k++;
    f.push(`[${g}:v]setpts=PTS-STARTPTS+${(on[0][0] + 0.6).toFixed(3)}/TB[bug]`,
      `${v}[bug]overlay=${o.H > o.W ? 'W-w-24:300' : 'W-w-36:20'}:shortest=1:enable='${on.map(([x, y]) => `between(t,${x.toFixed(3)},${(y - 0.001).toFixed(3)})`).join('+')}'[vl]`); v = '[vl]';
  }
  // Vague BeHoop sur les coupures « wave »
  if (o.wave && cuts.length) {
    cuts.forEach((c, j) => { args.push('-framerate', '30', '-i', o.wave!); const w = k++;
      f.push(`[${w}:v]setpts=PTS-STARTPTS+${Math.max(0, c - WAVE_CUT).toFixed(3)}/TB[w${j}]`, `${v}[w${j}]overlay=0:0:eof_action=pass[vw${j}]`); v = `[vw${j}]`; });
  }
  f.push(`${v}format=yuv420p,setsar=1[v]`);
  // Son : vidéos (+ musique), whoosh des vagues, bruitages ; limiteur pour éviter la saturation
  const mixes: string[] = [];
  if (o.music) {
    const g = mixGains(o.music.mix);
    args.push('-ss', Math.max(0, o.music.start).toFixed(2), '-i', o.music.path); const m = k++;
    f.push(`[${m}:a]atrim=0:${T.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,${o.music.own ? '' : `afade=t=in:d=0.15,afade=t=out:st=${Math.max(0, T - 1.5).toFixed(3)}:d=1.5,`}volume=${g.music}[mu]`);
    if (o.matchSound && o.music.duck) { f.push(`${a}asplit[ma0][mk]`, `[ma0]volume=${g.video}[ma]`, `[mk]aresample=48000,aformat=channel_layouts=stereo[mk1]`, `[mu][mk1]sidechaincompress=threshold=${DUCK_AT}:ratio=6:attack=60:release=700:knee=4[mud]`); mixes.push('[mud]', '[ma]'); }
    else if (o.matchSound) { f.push(`${a}volume=${g.video}[ma]`); mixes.push('[mu]', '[ma]'); } else { mixes.push('[mu]'); f.push(`${a}anullsink`); } // son des vidéos coupé
  } else { f.push(`${a}anull[ma]`); mixes.push('[ma]'); }
  if (o.whoosh && cuts.length) {
    args.push('-i', o.whoosh); const wh = k++;
    f.push(`[${wh}:a]asplit=${cuts.length}${cuts.map((_, j) => `[h${j}]`).join('')}`);
    cuts.forEach((c, j) => { const ms = Math.max(0, Math.round((c - 0.3) * 1000)); f.push(`[h${j}]adelay=${ms}|${ms},volume=0.6[hd${j}]`); mixes.push(`[hd${j}]`); });
  }
  o.parts.forEach((p, i) => {
    if (!p.sfx) return;
    args.push('-i', p.sfx); const s = k++, ms = Math.round((starts[i] + (p.sfxAt ?? 0)) * 1000);
    f.push(`[${s}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms},volume=0.9[s${i}]`); mixes.push(`[s${i}]`);
  });
  const end = `${o.mute ? 'volume=0' : 'alimiter=limit=0.95'},apad[a]`;
  f.push(mixes.length > 1 ? `${mixes.join('')}amix=inputs=${mixes.length}:duration=first:normalize=0,${end}` : `${mixes[0]}${end}`);
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-t', T.toFixed(3),
    // Deuxième image indépendante de la première : celle-ci peut être remplacée par la miniature sans tout réencoder (coverFile)
    ...FINAL, '-force_key_frames', 'expr:eq(n,1)',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', o.output);
  return { args, duration: T, starts };
}

/** Bloc prêt à monter (fichiers locaux) */
export type LocalBlock =
  | ({ k: 'clip'; input: string; start: number; len: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; tr?: TrId; sfx?: string | null; t0?: number; /** vidéo de match déjà réglée (lumière, son) */ done?: boolean; /** logo BeHoop incrusté dans la vidéo de match */ logo?: boolean } & ClipFx)
  | { k: 'video'; input: string; len: number; tr?: TrId; sfx?: string | null }
  | ({ k: 'dev'; input: string; start: number; len: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; tr?: TrId; sfx?: string | null } & ClipFx)
  | { k: 'photo'; input: string; len: number; move?: PhotoMove; tr?: TrId; sfx?: string | null }
  | { k: 'text'; t: string; st: TextStyle; bg: TextBg; fx?: TextFx; len: number; tr?: TrId; sfx?: string | null }
  | { k: 'poster'; p: PosterData; len: number; tr?: TrId; sfx?: string | null };

/** Image d'une vidéo à l'instant at, à la taille d'une miniature */
export const grabThumb = (video: string, at: number, wide: boolean, to: string) => ff(['-y', '-ss', at.toFixed(2), '-i', video, '-frames:v', '1', '-vf', `scale=${wide ? 1280 : 720}:-2`, '-q:v', '3', to]);
/**
 * Fichier à télécharger : la même vidéo, dont la toute première image (1/30 s) est celle de l'instant at. Les messageries montrent
 * la première image d'un fichier reçu ; sans cela, elle est noire quand un texte n'est pas encore apparu. Le reste et le son sont copiés.
 */
export async function coverFile(video: string, at: number, to: string): Promise<'copy' | 'full'> {
  const c = `${to}.c.mp4`, l = `${to}.txt`;
  const px = (f: string, ...a: string[]) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...a, '-of', 'csv=p=0', f]).toString().trim();
  const sig = (f: string) => px(f, '-show_data_hash', 'md5', '-show_entries', 'stream=extradata_hash,time_base'), count = (f: string) => px(f, '-count_packets', '-show_entries', 'stream=nb_read_packets');
  try {
    await ff(['-y', '-ss', at.toFixed(2), '-i', video, '-an', '-frames:v', '1', ...FINAL, c]);
    const two = px(video, '-read_intervals', '%+#2', '-show_entries', 'packet=flags').split('\n');
    if (two[1]?.startsWith('K') && sig(c) === sig(video)) {
      writeFileSync(l, `ffconcat version 1.0\nfile '${resolve(c)}'\nduration 0.033333\nfile '${resolve(video)}'\ninpoint 0.033333\n`);
      // Ordre de décodage régulier, comme l'original (2 images d'avance pour les images B) ; refusé ou incomplet : réencodage
      const ok = await ff(['-y', '-f', 'concat', '-safe', '0', '-i', l, '-i', video, '-map', '0:v', '-map', '1:a?', '-c', 'copy', '-bsf:v', "setts=pts=PTS:dts='round((N-2)/30/TB)'", '-movflags', '+faststart', to]).then(() => true, () => false);
      if (ok && count(to) === count(video)) return 'copy';
    }
    await ff(['-y', '-i', video, '-i', c, '-filter_complex', "[0:v][1:v]overlay=enable='eq(n,0)',format=yuv420p[v]", '-map', '[v]', '-map', '0:a?', ...FINAL, '-c:a', 'copy', '-movflags', '+faststart', to]);
    return 'full';
  } finally { rmSync(c, { force: true }); rmSync(l, { force: true }); }
}
export async function renderStudio(o: { browser: Browser; work: string; /** montage (adresse du QR code des affiches) */ id?: string; format: 'v' | 'h'; blocks: LocalBlock[]; title: string; endCard: boolean; end?: StudioEnd | null; wave?: [string, string] | null;
  music?: JoinIn['music']; matchSound: boolean; /** aucun son */ mute?: boolean; /** instants des miniatures (s) */ thumbs?: { start: number; end: number } | null; step?: (p: number, label: string) => void }): Promise<{ out: string; thumbs: { start: string; end: string }; duration: number }> {
  const { W, H } = dims(o.format);
  const parts: JoinIn['parts'] = [];
  // Un seul logo, jamais coupé : celui incrusté dans les vidéos de match est retiré, puis il est posé sur le montage
  const bug = o.blocks.some((b) => b.k === 'clip' || b.k === 'dev' || b.k === 'photo') ? await bugTrack(o.browser, o.work) : undefined;
  const tk = bug && o.blocks.some((b) => b.k === 'clip' && b.logo) ? await logoTrack(bug) : undefined;
  for (const [i, b] of o.blocks.entries()) {
    o.step?.(10 + Math.round((i / o.blocks.length) * 65), `Élément ${i + 1}/${o.blocks.length}`);
    const out = join(o.work, `part_${i}.mp4`); let logo = b.k === 'photo';
    if (b.k === 'clip' || b.k === 'dev') {
      const p = b.k === 'dev' ? await probe(b.input) : null;
      const len = p ? Math.max(0.5, Math.min(b.len, p.duration - b.start || b.len)) : b.len;
      // Lumière et volume mesurés sur le passage (une vidéo de match récente est déjà réglée)
      const look = b.k === 'clip' && b.done ? undefined : await measureLook({ input: b.input, start: b.start, len, hdr: !!p?.hdr, sound: b.sound && (!p || p.hasAudio) });
      let film = false; // logo du match resté dans l'image (retrait impossible) : pas de second logo sur ce passage
      const cut = async (start: number, l: number, keys: CropKey[] | undefined, output: string) => {
        const patch = tk && b.k === 'clip' && b.logo && b.t0 != null
          ? await cleanCorner({ input: b.input, from: b.t0 + start, len: l, output: `${output}.logo.mp4` }, tk).catch((e) => { console.error('logo', e); film = true; return null; }) : null;
        if (b.k === 'clip' && b.logo && b.t0 == null) film = true;
        await ff(b.k === 'clip'
        ? clipPartArgs({ input: b.input, start, len: l, W, H, fit: b.fit, pos: b.pos, keys, zf: b.zf, py: b.py, sound: b.sound, output, t0: b.t0, look, patch: patch ?? undefined })
        : devPartArgs({ input: b.input, start, len: l, W, H, fit: b.fit, pos: b.pos, keys, zf: b.zf, py: b.py, sound: b.sound, hasAudio: !!p?.hasAudio, hdr: !!p?.hdr, output, look }));
      };
      // Effets des Moments : zoom sur l'action, textes animés, replay au ralenti (ajouté après le passage)
      const tb = { s: 0, e: len, slow: b.slow, freeze: b.freeze }, warp = slowAt(tb) != null || !!b.freeze;
      const fx = b.zoom != null || !!b.texts?.length || !!b.replay || warp || !!b.score;
      let cur = fx ? join(o.work, `part_${i}_m.mp4`) : out;
      await cut(b.start, len, b.keys, cur);
      if (b.zoom != null && b.zoom < len) { const z = join(o.work, `part_${i}_z.mp4`); await ff(zoomPartArgs(cur, z, W, H, b.zoom)); cur = z; }
      if (warp) { const w = join(o.work, `part_${i}_w.mp4`); await ff(warpPartArgs(cur, w, { len, slow: b.slow, freeze: b.freeze })); cur = w; }
      const bx = SCORE_BOX[o.format], score = b.score ? [{ frames: await scorePng(o.browser, join(o.work, `score_${i}.png`), b.score, o.format), at: 0, x: bx.x, y: bx.y, still: true }] : [];
      const list: Parameters<typeof overlayPartArgs>[3] = [...score];
      for (const [j, x] of (b.texts ?? []).entries()) list.push({ frames: await textFrames(o.browser, join(o.work, `fx_${i}_${j}`), x.w, x.k), at: toOut(tb, Math.min(Math.max(0, x.t), Math.max(0, len - 0.3))), y: textY(x.y, H) });
      if (b.freeze?.n) list.push({ frames: await textFrames(o.browser, join(o.work, `nm_${i}`), b.freeze.n, 'name'), at: toOut(tb, freezeAt(tb)!), y: textY('low', H) });
      if (list.length) { const tx = join(o.work, `part_${i}_t.mp4`); await ff(overlayPartArgs(cur, tx, W, list)); cur = tx; }
      if (b.replay) {
        const n = Math.min(b.replay, len), off = len - n;
        // Cadrage du replay : mêmes points, décalés au début du ralenti
        const ks = b.keys?.map((k) => ({ t: k.t - off, pos: k.pos })), before = ks?.filter((k) => k.t <= 0).at(-1);
        const rk = ks ? [...(before ? [{ t: 0, pos: before.pos }] : []), ...ks.filter((k) => k.t > 0)] : undefined;
        const tail = join(o.work, `part_${i}_rt.mp4`), slow = join(o.work, `part_${i}_rs.mp4`), tag = join(o.work, `part_${i}_rg.mp4`);
        await cut(b.start + off, n, rk?.length ? rk : undefined, tail);
        await ff(slowPartArgs(tail, slow));
        await ff(overlayPartArgs(slow, tag, W, [...score, { frames: await textFrames(o.browser, join(o.work, `tag_${i}`), 'REPLAY', 'tag', n * 2), at: 0, x: 40, y: H > 1080 ? 320 : score.length ? TAG_Y_SCORE : 60 }]));
        await ff(joinPairArgs(cur, tag, out));
      } else if (cur !== out) renameSync(cur, out);
      logo = !film;
    }
    else if (b.k === 'video') await ff(videoPartArgs({ input: b.input, len: b.len, W, H, output: out, sound: true }));
    else if (b.k === 'photo') await ff(photoPartArgs({ input: b.input, len: b.len, W, H, output: out, move: b.move }));
    else if (b.k === 'poster') await drawnPart(o.browser, o.work, String(i), { p: b.p }, W, H, b.len, o.id);
    else await textPart(o.browser, o.work, i, { t: b.t, st: b.st, bg: b.bg, fx: b.fx, d: b.len }, W, H);
    const d = (await probe(out)).duration;
    if (!(d > 0.5)) throw new Error(`élément ${i + 1} vide`);
    parts.push({ path: out, duration: d, tr: b.tr, sfx: b.sfx ?? null, logo, ...(b.k === 'poster' ? { sfxAt: posterHit(b.p.s, b.len) } : {}) });
  }
  if (o.endCard) { o.step?.(78, 'Carte de fin'); const e = await endPart(o.browser, o.work, o.end ?? { t: o.title, st: 'impact', bg: 'black' }, W, H); parts.push({ path: e, duration: (await probe(e)).duration }); }
  // La dernière jonction (vers la carte de fin) reprend la transition du dernier bloc ; aucune après le dernier élément
  parts[parts.length - 1].tr = undefined;
  const needWave = parts.some((p) => p.tr === 'wave');
  const wave = needWave ? await waveFrames(o.browser, o.work, o.wave ?? ['#f26a1b', '#3d8fdb'], W, H) : undefined;
  o.step?.(85, 'Assemblage');
  const out = join(o.work, 'studio.mp4');
  const j = studioJoinArgs({ parts, bug, output: out, W, H, wave, whoosh: join(SFX_DIR, 'whoosh.m4a'), music: o.music, matchSound: o.matchSound, mute: o.mute });
  await ff(j.args);
  // Miniatures : début et fin, texte en entier (shared/thumb.ts) ; l'auteur choisit sur la page de sa vidéo
  const thumbs = { start: join(o.work, 'debut.jpg'), end: join(o.work, 'fin.jpg') };
  await grabThumb(out, Math.min(o.thumbs?.start ?? 0.04, j.duration - 0.1), W > H, thumbs.start); await grabThumb(out, Math.min(o.thumbs?.end ?? j.duration, j.duration - 0.1), W > H, thumbs.end);
  return { out, thumbs, duration: j.duration };
}

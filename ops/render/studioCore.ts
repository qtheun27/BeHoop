// Studio BeHoop : rendu d'un montage à partir de fichiers locaux (séparé de studio.ts — Firestore / R2 — pour être testé en local).
// Chaque bloc devient une courte vidéo au format final (1080×1920 vertical ou 1920×1080 horizontal, 30 i/s, son stéréo 48 kHz),
// puis tout est assemblé en une passe : transitions (coupe, vague BeHoop, fondus et effets FFmpeg), bruitages, musique.
import { mkdirSync, readFileSync, rmSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Browser } from '@playwright/test';
import { ff, probe } from './run';
import { waveFrames, WAVE_CUT } from './wave';
import { TONEMAP, cropPosExpr, zoomExpr, joinPairArgs, type CropKey } from '../../shared/ffmpeg';
import { textFrames, TEXT_Y } from './textFx';
import type { ClipFx } from '../../shared/studio';
import { TR_LEN, STUDIO_END, overlaps, type TrId, type TextStyle, type TextBg, type PhotoMove } from '../../shared/studio';

const ROOT = resolve(import.meta.dirname, '../..');
export const SFX_DIR = join(ROOT, 'web/public/sfx');
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
const font = (pkg: string, file: string) => readFileSync(join(ROOT, 'node_modules/@fontsource', pkg, 'files', file)).toString('base64');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const dims = (format: 'v' | 'h') => (format === 'h' ? { W: 1920, H: 1080 } : { W: 1080, H: 1920 });

/** Image « entière sur fond flou » au format W×H (filtre FFmpeg, entrée [in], sortie [out]) */
const fitBlur = (W: number, H: number, input: string, out: string) =>
  `${input}split=2[bg_][fg_];[bg_]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=40:2,eq=brightness=-0.15[b_];` +
  `[fg_]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[f_];[b_][f_]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30,format=yuv420p${out}`;

/** Passage d'une vidéo de match (source 16:9) : vertical recadré (pos 0 gauche → 1 droite) ou image entière sur fond flou ; horizontal plein cadre */
/** Taille paire agrandie du recadrage zoomé (zf 1 → 2) */
const ev = (x: number) => 2 * Math.round(x / 2);
export function clipPartArgs(o: { input: string; start: number; len: number; W: number; H: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; output: string }): string[] {
  const { W, H } = o, z = Math.min(2, Math.max(1, o.zf ?? 1)), py = (o.py ?? 0.5).toFixed(3);
  const v = W > H ? `[0:v]setpts=PTS-STARTPTS,scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v]`
    : o.fit === 'full' ? `[0:v]setpts=PTS-STARTPTS,scale=-2:${ev(H * z)}:flags=lanczos,crop=${W}:${H}:(iw-${W})*(${o.keys?.length ? cropPosExpr(o.keys) : o.pos.toFixed(3)}):(ih-${H})*${py},setsar=1,fps=30,format=yuv420p[v]`
    : fitBlur(W, H, '[0:v]setpts=PTS-STARTPTS,', '[v]');
  return ['-y', '-ss', o.start.toFixed(3), '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', o.len.toFixed(3),
    '-filter_complex', v, '-map', '[v]', '-map', o.sound ? '0:a?' : '1:a', ...ENC, o.output];
}
/** Vidéo déjà montée (Moment) : gardée entière, sur fond flou si son format diffère ; son conservé */
export function videoPartArgs(o: { input: string; len: number; W: number; H: number; output: string; sound: boolean }): string[] {
  return ['-y', '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', o.len.toFixed(3),
    '-filter_complex', fitBlur(o.W, o.H, '[0:v]', '[v]'), '-map', '[v]', '-map', o.sound ? '0:a?' : '1:a', ...ENC, o.output];
}
/** Vidéo envoyée depuis l'appareil (tout format, souvent verticale ; HDR de l'iPhone converti en SDR) :
 *  image entière sur fond flou, ou plein cadre recadré (pos 0 gauche → 1 droite) ; silence si pas de son ou son coupé */
export function devPartArgs(o: { input: string; start: number; len: number; W: number; H: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; hasAudio: boolean; hdr: boolean; output: string }): string[] {
  const { W, H } = o, z = Math.min(2, Math.max(1, o.zf ?? 1)), py = (o.py ?? 0.5).toFixed(3);
  const pre = `[0:v]setpts=PTS-STARTPTS,${o.hdr ? `${TONEMAP},` : ''}`;
  const v = o.fit === 'full' ? `${pre}scale=${ev(W * z)}:${ev(H * z)}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos,crop=${W}:${H}:(iw-${W})*(${o.keys?.length ? cropPosExpr(o.keys) : o.pos.toFixed(3)}):(ih-${H})*${py},setsar=1,fps=30,format=yuv420p[v]`
    : fitBlur(W, H, pre, '[v]');
  return ['-y', '-ss', o.start.toFixed(3), '-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', o.len.toFixed(3),
    '-filter_complex', v, '-map', '[v]', '-map', o.sound && o.hasAudio ? '0:a:0' : '1:a', ...ENC, o.output];
}
/** Zoom progressif sur l'action (même courbe que les Moments) */
export function zoomPartArgs(input: string, output: string, W: number, H: number, at: number): string[] {
  return ['-y', '-i', input, '-filter_complex', `[0:v]zoompan=z='${zoomExpr(at)}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,setsar=1,format=yuv420p[v]`,
    '-map', '[v]', '-map', '0:a', ...ENC, output];
}
/** Textes animés (séquences PNG transparentes de 1080 px de large) posés sur un passage, centrés */
export function overlayPartArgs(input: string, output: string, W: number, list: { frames: string; at: number; x?: number; y: number }[]): string[] {
  const args = ['-y', '-i', input], f: string[] = []; let v = '[0:v]';
  list.forEach((x, i) => { args.push('-framerate', '30', '-i', x.frames);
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

const BG: Record<TextBg, { bg: string; fg: string; accent: string }> = {
  black: { bg: 'radial-gradient(80% 60% at 50% 45%,#1b2233,#05070b 70%)', fg: '#fff', accent: '#f26a1b' },
  orange: { bg: 'linear-gradient(150deg,#f5a623,#f26a1b 55%,#c94c0c)', fg: '#fff', accent: '#0a0c12' },
  blue: { bg: 'linear-gradient(150deg,#3d8fdb,#163a6b 70%)', fg: '#fff', accent: '#f5a623' },
  white: { bg: 'radial-gradient(80% 60% at 50% 45%,#ffffff,#e9edf3 75%)', fg: '#0a0c12', accent: '#f26a1b' },
  red: { bg: 'linear-gradient(150deg,#e8414f,#a50d26 65%,#5c0715)', fg: '#fff', accent: '#f2c14e' },
  green: { bg: 'linear-gradient(150deg,#2fb36b,#0f7a41 60%,#063d20)', fg: '#fff', accent: '#f2c14e' },
  grad: { bg: 'linear-gradient(160deg,#f2c14e 0%,#f26a1b 35%,#1c2233 75%,#0a0c12)', fg: '#fff', accent: '#3d8fdb' },
};
/** Page d'un écran de texte animé (W×H, durée len), contrôlée image par image par window.seek(ms) */
export function textCardHtml(text: string, st: TextStyle, bg: TextBg, W: number, H: number, len: number): string {
  // Ponctuation française : espace insécable avant ? ! : ; (jamais seule en début de ligne)
  const c = BG[bg] ?? BG.black, small = Math.min(W, H), lines = text.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0').split('\n').map((l) => (st === 'type' ? [...l].map((ch) => `<span class="c">${esc(ch)}</span>`).join('') : st === 'band' ? `<span class="l">${esc(l)}</span>` : esc(l))).join('<br>');
  const base = Math.round(small * (st === 'clean' ? 0.085 : st === 'type' || st === 'band' ? 0.11 : 0.13));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Anton;src:url(data:font/woff2;base64,${font('anton', 'anton-latin-400-normal.woff2')}) format('woff2')}
@font-face{font-family:Oswald;font-weight:300;src:url(data:font/woff2;base64,${font('oswald', 'oswald-latin-300-normal.woff2')}) format('woff2')}
@font-face{font-family:Oswald;font-weight:700;src:url(data:font/woff2;base64,${font('oswald', 'oswald-latin-700-normal.woff2')}) format('woff2')}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${c.bg}}
.box{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:0 ${Math.round(W * 0.08)}px;box-sizing:border-box}
#w{text-align:center;color:${c.fg};font-size:${base}px;line-height:1.05;overflow-wrap:anywhere;max-width:100%}
.impact #w{font-family:Anton,Impact,sans-serif;text-transform:uppercase;transform:skewX(-7deg);text-shadow:0 ${Math.round(small * 0.008)}px 0 ${c.accent}}
.clean #w{font-family:Oswald,sans-serif;font-weight:300;letter-spacing:.08em;text-transform:uppercase}
.clean #bar{position:absolute;left:50%;height:${Math.max(4, Math.round(small * 0.006))}px;width:${Math.round(small * 0.22)}px;margin-left:-${Math.round(small * 0.11)}px;background:${c.accent};top:62%}
.neon #w{font-family:Oswald,sans-serif;font-weight:700;text-transform:uppercase;color:#fff;text-shadow:0 0 ${Math.round(small * 0.01)}px #fff,0 0 ${Math.round(small * 0.03)}px ${c.accent},0 0 ${Math.round(small * 0.07)}px ${c.accent}}
.stamp #w{font-family:Anton,Impact,sans-serif;text-transform:uppercase;color:${c.accent === '#0a0c12' ? '#0a0c12' : c.accent};border:${Math.round(small * 0.012)}px solid currentColor;padding:.12em .35em;border-radius:.12em;transform:rotate(-6deg)}
.ch{display:inline-block;white-space:pre}
.type #w{font-family:Oswald,sans-serif;font-weight:700;letter-spacing:.02em;text-align:left}
.band #w{font-family:Anton,Impact,sans-serif;text-transform:uppercase;line-height:1.25;color:${c.accent === '#0a0c12' ? '#fff' : '#fff'}}
.band #w span.l{display:inline-block;margin:.04em 0;background:${c.accent === '#0a0c12' ? '#0a0c12' : c.accent};padding:.02em .3em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
</style></head><body class="${st}"><div class="box"><div id="w">${lines}</div>${st === 'clean' ? '<div id="bar"></div>' : ''}</div>
<script>
const D=${Math.round(len * 1000)}, o={duration:D,fill:'both'}, at=(s)=>Math.min(.99,s*1000/D), w=document.getElementById('w');
// Texte trop grand : réduit jusqu'à tenir
// Chaque ligne tapée reste sur une ligne tant que possible (réduction jusqu'à 55 %), sinon retour à la ligne automatique
let fs=${base}; w.style.whiteSpace='nowrap'; while(w.scrollWidth>${Math.round(W * 0.86)}&&fs>${base}*.55){fs-=4;w.style.fontSize=fs+'px';}
if(w.scrollWidth>${Math.round(W * 0.86)}){w.style.whiteSpace='normal';fs=${base};w.style.fontSize=fs+'px';}
while((w.scrollWidth>${Math.round(W * 0.86)}||w.scrollHeight>${Math.round(H * 0.7)})&&fs>20){fs-=4;w.style.fontSize=fs+'px';}
const st='${st}', out=at(Math.max(.4,D/1000-.35));
if(st==='impact'){
  w.animate([{offset:0,opacity:0,transform:'skewX(-7deg) scale(2.2)'},{offset:at(.18),opacity:1,transform:'skewX(-7deg) scale(.94)',easing:'ease-out'},{offset:at(.3),transform:'skewX(-7deg) scale(1)'},
    {offset:out,opacity:1,transform:'skewX(-7deg) scale(1.06)'},{offset:1,opacity:0,transform:'skewX(-7deg) scale(1.12)'}],o);
} else if(st==='clean'){
  w.animate([{offset:0,opacity:0,letterSpacing:'.3em'},{offset:at(.6),opacity:1,letterSpacing:'.08em',easing:'ease-out'},{offset:out,opacity:1},{offset:1,opacity:0}],o);
  document.getElementById('bar').animate([{offset:0,transform:'scaleX(0)'},{offset:at(.5),transform:'scaleX(1)',easing:'ease-out'},{offset:out,transform:'scaleX(1)',opacity:1},{offset:1,opacity:0}],o);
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
document.getAnimations().forEach((a)=>a.pause());
window.seek=(ms)=>document.getAnimations().forEach((a)=>a.currentTime=ms);
</script></body></html>`;
}

/** Capture d'une page animée image par image (30 i/s) */
async function capture(browser: Browser, html: string, W: number, H: number, len: number, dir: string): Promise<string> {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  try {
    await p.setContent(html, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    const n = Math.round(len * 30);
    for (let i = 0; i < n; i++) {
      await p.evaluate((t) => (window as unknown as { seek?: (ms: number) => void }).seek?.(t), (i + 0.5) * 1000 / 30);
      await p.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
  } finally { await ctx.close(); }
  return join(dir, '%04d.jpg');
}

/** Carte de fin BeHoop au format du montage : titre, logo, adresse */
export function endCardHtml(title: string, W: number, H: number): string {
  const em = readFileSync(join(ROOT, 'icons/emblem.svg'), 'utf8').replace('<svg ', `<svg style="height:${Math.round(Math.min(W, H) * 0.19)}px;width:auto;color:#fff" `);
  const s = Math.min(W, H) / 1080, px = (n: number) => `${Math.round(n * s)}px`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Anton;src:url(data:font/woff2;base64,${font('anton', 'anton-latin-400-normal.woff2')}) format('woff2')}
@font-face{font-family:Oswald;font-weight:300;src:url(data:font/woff2;base64,${font('oswald', 'oswald-latin-300-normal.woff2')}) format('woff2')}
@font-face{font-family:Oswald;font-weight:700;src:url(data:font/woff2;base64,${font('oswald', 'oswald-latin-700-normal.woff2')}) format('woff2')}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;color:#fff;background:radial-gradient(90% 50% at 85% 8%,rgba(242,106,27,.42),transparent 60%),radial-gradient(90% 50% at 0% 100%,rgba(61,143,219,.32),transparent 60%),linear-gradient(170deg,#0a0c12 0%,#121a2b 55%,#0a0c12 100%)}
.c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${px(40)};padding:0 ${px(80)};text-align:center}
.ti{font:${px(110)}/1.02 Anton;text-transform:uppercase;max-height:${px(360)};overflow:hidden}
.w{font:300 ${px(90)} Oswald;letter-spacing:-.01em}.w i{font-style:normal;font-weight:700;color:#f26a1b}
.u{font:700 ${px(36)} Oswald;letter-spacing:.14em;opacity:.8}
</style></head><body><div class="c" id="c">${title ? `<div class="ti">${esc(title)}</div>` : ''}${em}<div class="w">Be<i>Hoop</i></div><div class="u">BEHOOP.BE</div></div>
<script>document.getElementById('c').animate([{opacity:0,transform:'scale(.94)'},{opacity:1,transform:'scale(1)',offset:.2},{opacity:1,transform:'scale(1.03)'}],{duration:${STUDIO_END * 1000},fill:'both',easing:'ease-out'});
document.getAnimations().forEach((a)=>a.pause());window.seek=(ms)=>document.getAnimations().forEach((a)=>a.currentTime=ms);</script></body></html>`;
}

export async function textPart(browser: Browser, work: string, i: number, b: { t: string; st: TextStyle; bg: TextBg; d: number }, W: number, H: number) {
  const pat = await capture(browser, textCardHtml(b.t, b.st, b.bg, W, H, b.d), W, H, b.d, join(work, `txt_${i}`));
  const out = join(work, `part_${i}.mp4`); await ff(framesPartArgs(pat, b.d, out));
  rmSync(join(work, `txt_${i}`), { recursive: true, force: true });
  return out;
}
export async function endPart(browser: Browser, work: string, title: string, W: number, H: number) {
  const pat = await capture(browser, endCardHtml(title, W, H), W, H, STUDIO_END, join(work, 'endc'));
  const out = join(work, 'part_end.mp4'); await ff(framesPartArgs(pat, STUDIO_END, out));
  return out;
}

export interface JoinIn {
  parts: { path: string; duration: number; tr?: TrId; sfx?: string | null }[];
  output: string; W: number; H: number;
  /** Séquence de la vague (si au moins une jonction « wave ») et son whoosh */
  wave?: string; whoosh?: string;
  music?: { path: string; start: number } | null;
  /** Garder le son des vidéos sous la musique (baissé) ; sans musique, il est toujours gardé */
  matchSound?: boolean;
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
      f.push(`${v}[p${i}]xfade=transition=${tr}:duration=${TR_LEN}:offset=${off.toFixed(3)}[x${i}]`, `${a}[${i}:a]acrossfade=d=${TR_LEN}[y${i}]`);
      starts.push(off); L = off + o.parts[i].duration;
    } else {
      f.push(`${v}${a}[p${i}][${i}:a]concat=n=2:v=1:a=1[x${i}][y${i}]`);
      if (tr === 'wave') cuts.push(L);
      starts.push(L); L += o.parts[i].duration;
    }
    v = `[x${i}]`; a = `[y${i}]`;
  }
  const T = L;
  // Vague BeHoop sur les coupures « wave »
  if (o.wave && cuts.length) {
    cuts.forEach((c, j) => { args.push('-framerate', '30', '-i', o.wave!); const w = k++;
      f.push(`[${w}:v]setpts=PTS-STARTPTS+${Math.max(0, c - WAVE_CUT).toFixed(3)}/TB[w${j}]`, `${v}[w${j}]overlay=0:0:eof_action=pass[vw${j}]`); v = `[vw${j}]`; });
  }
  f.push(`${v}format=yuv420p,setsar=1[v]`);
  // Son : vidéos (+ musique), whoosh des vagues, bruitages ; limiteur pour éviter la saturation
  const mixes: string[] = [];
  if (o.music) {
    args.push('-ss', Math.max(0, o.music.start).toFixed(2), '-i', o.music.path); const m = k++;
    f.push(`[${m}:a]atrim=0:${T.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.15,afade=t=out:st=${Math.max(0, T - 1.5).toFixed(3)}:d=1.5,volume=0.8[mu]`);
    mixes.push('[mu]');
    if (o.matchSound) { f.push(`${a}volume=0.45[ma]`); mixes.push('[ma]'); } else f.push(`${a}anullsink`); // son des vidéos coupé
  } else { f.push(`${a}anull[ma]`); mixes.push('[ma]'); }
  if (o.whoosh && cuts.length) {
    args.push('-i', o.whoosh); const wh = k++;
    f.push(`[${wh}:a]asplit=${cuts.length}${cuts.map((_, j) => `[h${j}]`).join('')}`);
    cuts.forEach((c, j) => { const ms = Math.max(0, Math.round((c - 0.3) * 1000)); f.push(`[h${j}]adelay=${ms}|${ms},volume=0.6[hd${j}]`); mixes.push(`[hd${j}]`); });
  }
  o.parts.forEach((p, i) => {
    if (!p.sfx) return;
    args.push('-i', p.sfx); const s = k++, ms = Math.round(starts[i] * 1000);
    f.push(`[${s}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms},volume=0.9[s${i}]`); mixes.push(`[s${i}]`);
  });
  f.push(mixes.length > 1 ? `${mixes.join('')}amix=inputs=${mixes.length}:duration=first:normalize=0,alimiter=limit=0.95,apad[a]` : `${mixes[0]}alimiter=limit=0.95,apad[a]`);
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-t', T.toFixed(3),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '8000k', '-bufsize', '16000k', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', o.output);
  return { args, duration: T, starts };
}

/** Bloc prêt à monter (fichiers locaux) */
export type LocalBlock =
  | ({ k: 'clip'; input: string; start: number; len: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; tr?: TrId; sfx?: string | null } & ClipFx)
  | { k: 'video'; input: string; len: number; tr?: TrId; sfx?: string | null }
  | ({ k: 'dev'; input: string; start: number; len: number; fit: 'fit' | 'full'; pos: number; keys?: CropKey[]; zf?: number; py?: number; sound: boolean; tr?: TrId; sfx?: string | null } & ClipFx)
  | { k: 'photo'; input: string; len: number; move?: PhotoMove; tr?: TrId; sfx?: string | null }
  | { k: 'text'; t: string; st: TextStyle; bg: TextBg; len: number; tr?: TrId; sfx?: string | null };

export async function renderStudio(o: { browser: Browser; work: string; format: 'v' | 'h'; blocks: LocalBlock[]; title: string; endCard: boolean;
  music?: { path: string; start: number } | null; matchSound: boolean; step?: (p: number, label: string) => void }): Promise<{ out: string; poster: string; duration: number }> {
  const { W, H } = dims(o.format);
  const parts: JoinIn['parts'] = [];
  for (const [i, b] of o.blocks.entries()) {
    o.step?.(10 + Math.round((i / o.blocks.length) * 65), `Élément ${i + 1}/${o.blocks.length}`);
    const out = join(o.work, `part_${i}.mp4`);
    if (b.k === 'clip' || b.k === 'dev') {
      const p = b.k === 'dev' ? await probe(b.input) : null;
      const len = p ? Math.max(0.5, Math.min(b.len, p.duration - b.start || b.len)) : b.len;
      const cut = (start: number, l: number, keys: CropKey[] | undefined, output: string) => ff(b.k === 'clip'
        ? clipPartArgs({ input: b.input, start, len: l, W, H, fit: b.fit, pos: b.pos, keys, zf: b.zf, py: b.py, sound: b.sound, output })
        : devPartArgs({ input: b.input, start, len: l, W, H, fit: b.fit, pos: b.pos, keys, zf: b.zf, py: b.py, sound: b.sound, hasAudio: !!p?.hasAudio, hdr: !!p?.hdr, output }));
      // Effets des Moments : zoom sur l'action, textes animés, replay au ralenti (ajouté après le passage)
      const fx = b.zoom != null || !!b.texts?.length || !!b.replay;
      let cur = fx ? join(o.work, `part_${i}_m.mp4`) : out;
      await cut(b.start, len, b.keys, cur);
      if (b.zoom != null && b.zoom < len) { const z = join(o.work, `part_${i}_z.mp4`); await ff(zoomPartArgs(cur, z, W, H, b.zoom)); cur = z; }
      if (b.texts?.length) {
        const list = [];
        for (const [j, x] of b.texts.entries()) list.push({ frames: await textFrames(o.browser, join(o.work, `fx_${i}_${j}`), x.w, x.k), at: Math.min(Math.max(0, x.t), Math.max(0, len - 0.3)), y: textY(x.y, H) });
        const tx = join(o.work, `part_${i}_t.mp4`); await ff(overlayPartArgs(cur, tx, W, list)); cur = tx;
      }
      if (b.replay) {
        const n = Math.min(b.replay, len), off = len - n;
        // Cadrage du replay : mêmes points, décalés au début du ralenti
        const ks = b.keys?.map((k) => ({ t: k.t - off, pos: k.pos })), before = ks?.filter((k) => k.t <= 0).at(-1);
        const rk = ks ? [...(before ? [{ t: 0, pos: before.pos }] : []), ...ks.filter((k) => k.t > 0)] : undefined;
        const tail = join(o.work, `part_${i}_rt.mp4`), slow = join(o.work, `part_${i}_rs.mp4`), tag = join(o.work, `part_${i}_rg.mp4`);
        await cut(b.start + off, n, rk?.length ? rk : undefined, tail);
        await ff(slowPartArgs(tail, slow));
        await ff(overlayPartArgs(slow, tag, W, [{ frames: await textFrames(o.browser, join(o.work, `tag_${i}`), 'REPLAY', 'tag', n * 2), at: 0, x: 40, y: H > 1080 ? 320 : 60 }]));
        await ff(joinPairArgs(cur, tag, out));
      } else if (cur !== out) renameSync(cur, out);
    }
    else if (b.k === 'video') await ff(videoPartArgs({ input: b.input, len: b.len, W, H, output: out, sound: true }));
    else if (b.k === 'photo') await ff(photoPartArgs({ input: b.input, len: b.len, W, H, output: out, move: b.move }));
    else await textPart(o.browser, o.work, i, { t: b.t, st: b.st, bg: b.bg, d: b.len }, W, H);
    const d = (await probe(out)).duration;
    if (!(d > 0.5)) throw new Error(`élément ${i + 1} vide`);
    parts.push({ path: out, duration: d, tr: b.tr, sfx: b.sfx ?? null });
  }
  if (o.endCard) { o.step?.(78, 'Carte de fin'); const e = await endPart(o.browser, o.work, o.title, W, H); parts.push({ path: e, duration: (await probe(e)).duration }); }
  // La dernière jonction (vers la carte de fin) reprend la transition du dernier bloc ; aucune après le dernier élément
  parts[parts.length - 1].tr = undefined;
  const needWave = parts.some((p) => p.tr === 'wave');
  const wave = needWave ? await waveFrames(o.browser, o.work, ['#f26a1b', '#3d8fdb'], W, H) : undefined;
  o.step?.(85, 'Assemblage');
  const out = join(o.work, 'studio.mp4');
  const j = studioJoinArgs({ parts, output: out, W, H, wave, whoosh: join(SFX_DIR, 'whoosh.m4a'), music: o.music, matchSound: o.matchSound });
  await ff(j.args);
  // Affiche : une image du premier passage, Moment ou photo (pas d'un écran de texte)
  const first = o.blocks.findIndex((b) => b.k !== 'text');
  const at = first >= 0 ? j.starts[first] + Math.min(1.5, parts[first].duration / 2) : 0.5;
  const poster = join(o.work, 'poster.jpg');
  await ff(['-y', '-ss', at.toFixed(2), '-i', out, '-frames:v', '1', '-vf', `scale=${W > H ? 1280 : 720}:-2`, '-q:v', '3', poster]);
  return { out, poster, duration: j.duration };
}

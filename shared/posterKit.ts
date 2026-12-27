// Boîte à outils du dessin animé (affiches et écrans de texte du Studio) : polices, matières, texte ajusté à sa zone, effets.
// Tout est calculé à partir du temps t : même image dans l'aperçu et dans la vidéo finale. Navigateur seulement.
import { justify } from './textLay';
import { mixHex } from './poster';

export const FONTS = { an: 'Anton', pr: 'Protest', bc: 'BarlowC', pm: 'Marker', tn: 'TiltNeon', cs: 'CabinSketch', al: 'AlfaSlab', sh: 'Shrik', bg: 'BangersB', bo: 'Bowlby', pf: 'PlayfairB', o3: 'Oswald3', o7: 'Oswald7' } as const;
export type Font = keyof typeof FONTS;
/** Hauteur de ligne et largeur d'un trait vertical propres à chaque police */
const LH: Record<Font, number> = { an: 1.2, pr: 1.02, bc: 1.06, pm: 1.12, tn: 1.1, cs: 1.08, al: 1.16, sh: 1.16, bg: 1.04, bo: 1.16, pf: 1.1, o3: 1.2, o7: 1.2 };
const fam = (f: Font) => `'bh-${FONTS[f]}'`;
const loaded = new Map<string, Promise<unknown>>();
export const loadFonts = (base: string, list: Font[]) => Promise.all(list.map((f) => { const k = base + f; let p = loaded.get(k);
  if (!p) { const ff = new FontFace(`bh-${FONTS[f]}`, `url(${base}${f}.woff2)`); p = ff.load().then((x) => { (document.fonts as unknown as Set<FontFace>).add(x); }).catch(() => { loaded.delete(k); }); loaded.set(k, p); } return p; }));

export const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const P = (t: number, a: number, d: number) => cl((t - a) / d);
export const out = (x: number) => 1 - (1 - x) ** 4;
export const back = (x: number) => { const c = 1.9; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
export const rnd = (i: number, k = 1) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
/** Bord de papier déchiré (haut et bas ; côtés droits) */
export const torn = (w: number, h: number, s: number, a = 9, top = true, bot = true) => { const p: string[] = [], f = (x: number, k: number) => (a * (rnd(x, k) + rnd(x >> 5, k + 3))) / 1.3;
  for (let x = 0; x <= w; x += 13) p.push(`${x}px ${top ? f(x, s).toFixed(1) : 0}px`); p.push(`${w}px ${h / 2}px`);
  for (let x = Math.round(w); x >= 0; x -= 13) p.push(`${x}px ${(h - (bot ? f(x, s + 7) : 0)).toFixed(1)}px`); return `polygon(${p.join(',')})`; };

export { TEXT_FX } from './poster';
export type { TextFx } from './poster';
import type { TextFx } from './poster';
/** Effets lettre par lettre */
const CHARS = new Set<TextFx>(['rise', 'drop', 'type', 'wave', 'spin']);

export type Css = Partial<Record<string, string | number>>;
export interface Rect { x: number; y: number; w: number; h: number }
export interface TextSpec {
  f: Font; c: string; up?: boolean; /** espacement des lettres (em) */ ls?: number; /** taille maximale (px) et lignes maximales */ max?: number; lines?: number; /** taille retenue × k */ k?: number; /** j : toutes les lignes à la même largeur */ al?: 'l' | 'c' | 'r' | 'j'; va?: 't' | 'm' | 'b';
  rot?: number; skew?: number; /** matière qui use l'encre */ wear?: 'wear' | 'wear2' | 'chalk' | 'brush'; stroke?: [number, string]; shadow?: string; /** 2e encre décalée (x, y, couleur) */ off?: [number, number, string]; css?: Css;
  /** support derrière le texte */ bg?: 'torn' | 'tape' | 'pill' | 'box' | 'brush' | 'frame'; bgc?: string; pad?: number; fx?: TextFx; /** tremblement de papier (6 i/s) */ jit?: number; blend?: string;
}
export type Tick = (t: number) => void;

let ruler: CanvasRenderingContext2D | null = null;
export const width = (s: string, f: Font, ls: number) => { ruler ??= document.createElement('canvas').getContext('2d')!; ruler.font = `100px ${fam(f)}`; return ruler.measureText(s.replace(/\u00a0/g, ' ')).width / 100 + ls * [...s].length; };
/** Découpe en lignes qui donne le texte le plus grand possible dans la zone (les retours tapés sont gardés) */
export function fitText(txt: string, f: Font, ls: number, w: number, h: number, maxLines: number, max: number, minWord = false) {
  const lh = LH[f], hard = txt.split('\n').map((l) => l.trim()).filter(Boolean); let best = { fs: 0, lines: hard };
  const size = (l: string[]) => Math.min(max, h / (l.length * lh), w / Math.max(0.01, ...l.map((x) => width(x, f, ls))));
  if (hard.length > 1 || minWord) return { fs: size(hard), lines: hard };
  const wd = (hard[0] ?? '').replace(/ ([?!:;»])/g, '\u00a0$1').split(' '), n = wd.length;
  // À taille égale, les lignes les plus équilibrées (pas un mot seul sur la première)
  let wide = 0; const go = (i: number, l: string[]) => { if (i === n) { const fs = size(l), q = Math.max(...l.map((x) => width(x, f, ls))), same = l.length === best.lines.length && best.fs > 0; if (same ? fs > best.fs + 0.01 || (fs > best.fs - 0.01 && q < wide) : fs > best.fs * 1.04) { best = { fs, lines: l }; wide = q; } return; } if (l.length >= maxLines) return; for (let j = i + 1; j <= n; j++) { if (l.length + 1 === maxLines && j < n) continue; go(j, [...l, wd.slice(i, j).join(' ')]); } };
  for (let m = 1; m <= Math.min(maxLines, n); m++) { const keep = maxLines; maxLines = m; if (n <= (m > 3 ? 16 : 26)) go(0, []); maxLines = keep; }
  best.lines = best.lines.map((l) => l.replace(/\u00a0/g, ' '));
  return best.fs ? best : { fs: size(hard), lines: hard };
}

export class Scene {
  ticks: Tick[] = []; hits: { t: number; k: number }[] = []; private n = 0;
  constructor(public root: HTMLElement, public W: number, public H: number, public base: string) {}
  get v() { return this.H > this.W; }
  tx(n: string) { return `url(${this.base}${n}.webp)`; }
  el(css: Css, parent: Element = this.root, html = '', tag = 'div') { const e = document.createElement(tag) as HTMLElement; e.style.position = 'absolute'; this.css(e, css); if (html) e.innerHTML = html; parent.appendChild(e); return e; }
  css(e: HTMLElement, css: Css) { for (const [k, v] of Object.entries(css)) if (v != null) { const x = typeof v === 'number' && !/^(opacity|zIndex|lineHeight|fontWeight|scale)$/.test(k) ? `${v}px` : String(v); (e.style as unknown as Record<string, string>)[k] = x; } return e; }
  fill(css: Css, parent?: Element) { return this.el({ inset: '0', ...css }, parent); }
  /** Matière blanche transparente teintée */
  mask(n: string, c: string, o: number, parent?: Element, blend = 'normal', size = '100% 100%') { return this.fill({ background: c, opacity: o, mixBlendMode: blend, webkitMask: `${this.tx(n)} 0 0/${size}`, mask: `${this.tx(n)} 0 0/${size}` }, parent); }
  svg(html: string, parent?: Element, css: Css = {}) { return this.fill({ ...css }, parent).appendChild(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.W} ${this.H}" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible" fill="none" stroke-linecap="round" stroke-linejoin="round">${html}</svg>`, 'image/svg+xml').documentElement) as unknown as SVGSVGElement; }
  tick(f: Tick) { this.ticks.push(f); }
  /** Trait qui se dessine */
  draw(path: Element, a: number, d: number) { const p = path as SVGPathElement; p.setAttribute('pathLength', '1'); p.setAttribute('stroke-dasharray', '1 1.2'); this.tick((t) => { const k = out(P(t, a, d)); p.style.strokeDashoffset = String(1 - k); p.style.opacity = k ? '1' : '0'; }); }
  /** Secousse de l'image au moment des impacts */
  shake(e: HTMLElement, base = '') { this.tick((t) => { let x = 0, y = 0; for (const h of this.hits) { const d = t - h.t; if (d > 0 && d < 0.4) { const k = (1 - d / 0.4) ** 2 * 18 * h.k; x += Math.sin(d * 95) * k; y += Math.cos(d * 78) * k; } } e.style.transform = `${base} translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }); }
  grain(o = 0.4) { const g = this.el({ inset: '-60px', background: this.tx('grain'), mixBlendMode: 'overlay', opacity: o, pointerEvents: 'none' }); this.tick((t) => { const k = Math.floor(t * 10); g.style.transform = `translate(${(rnd(k, 1) * 55).toFixed(0)}px,${(rnd(k, 2) * 55).toFixed(0)}px)`; }); }
  vignette(c = '#000b', s = 240) { this.fill({ boxShadow: `inset 0 0 ${s}px ${c}`, pointerEvents: 'none' }); }

  /** Effet d'apparition d'un élément entier ; base = rotation gardée */
  enter(e: HTMLElement, fx: TextFx, a: number, base = '', o = 1) {
    const set = (tr: string, op: number, f = '') => { e.style.transform = `${base} ${tr}`; e.style.opacity = String(op * o); e.style.filter = f; }, W = this.W, H = this.H;
    if (fx === 'slam') this.hits.push({ t: a + 0.2, k: 1 }); if (fx === 'stamp') this.hits.push({ t: a + 0.13, k: 0.6 });
    this.tick((t) => {
      const q = t - a;
      switch (fx) {
        case 'slam': { const p = P(t, a, 0.22), k = p ** 2.2; set(`scale(${2.4 - 1.4 * k + Math.max(0, q - 0.22) * 0.006})`, cl(p * 3), p > 0 && p < 1 ? `blur(${((1 - k) * 14).toFixed(1)}px)` : ''); break; }
        case 'stamp': { const p = P(t, a, 0.13); set(`scale(${2.2 - 1.2 * p})`, p); break; }
        case 'left': { const k = out(P(t, a, 0.45)); set(`translateX(${((k - 1) * W * 1.1).toFixed(1)}px)`, k ? 1 : 0); break; }
        case 'right': { const k = out(P(t, a, 0.45)); set(`translateX(${((1 - k) * W * 1.1).toFixed(1)}px)`, k ? 1 : 0); break; }
        case 'up': { const k = out(P(t, a, 0.5)); set(`translateY(${((1 - k) * H * 0.08).toFixed(1)}px)`, P(t, a, 0.3)); break; }
        case 'pop': { const p = P(t, a, 0.38); set(`scale(${p ? Math.max(0, back(p)) : 0})`, p ? 1 : 0); break; }
        case 'focus': { const k = out(P(t, a, 0.8)); set(`scale(${1.12 - 0.12 * k})`, P(t, a, 0.5), k < 0.995 ? `blur(${((1 - k) * 28).toFixed(1)}px)` : ''); break; }
        case 'zoom': set(`scale(${0.86 + Math.max(0, q) * 0.035})`, P(t, a, 0.7)); break;
        case 'flick': { const f = [0, 1, 0.15, 1, 0.35, 1, 0.8, 1], i = Math.floor(q / 0.055), z = q < 0 ? 0 : i < f.length ? f[i] : rnd(Math.floor(t * 14), 5) > 0.965 ? 0.55 : 1; set('', z); break; }
        case 'shake': { const k = q < 0 ? 0 : Math.max(0.12, 1 - q * 1.2), i = Math.floor(t * 24); set(`translate(${((rnd(i, 1) - 0.5) * 60 * k).toFixed(1)}px,${((rnd(i, 2) - 0.5) * 44 * k).toFixed(1)}px) rotate(${((rnd(i, 3) - 0.5) * 5 * k).toFixed(2)}deg)`, q < 0 ? 0 : 1); break; }
        case 'glitch': { const i = Math.floor(t * 18), on = q >= 0 && (q < 0.45 || rnd(i, 7) > 0.9); set(on ? `translateX(${((rnd(i, 1) - 0.5) * 70).toFixed(0)}px) skewX(${((rnd(i, 2) - 0.5) * 16).toFixed(1)}deg)` : '', q < 0 ? 0 : on && rnd(i, 3) > 0.8 ? 0.3 : 1, on ? `drop-shadow(${((rnd(i, 4) - 0.5) * 34).toFixed(0)}px 0 0 #00e5ffcc) drop-shadow(${((rnd(i, 5) - 0.5) * 34).toFixed(0)}px 0 0 #ff0055cc)` : ''); break; }
        case 'split': { const k = out(P(t, a, 0.55)); set('', k ? 1 : 0); e.style.clipPath = k < 1 ? `inset(-20% ${((1 - k) * 50).toFixed(1)}% -20% ${((1 - k) * 50).toFixed(1)}%)` : ''; break; }
        case 'wipe': { const k = Math.floor(P(t, a, 0.5) * 12) / 12, x = k * 130, c = (d: number, y: number) => `${(x + d).toFixed(1)}% ${y}%`; set('', k ? 1 : 0);
          e.style.clipPath = k < 1 ? `polygon(-10% -30%,${c(0, -30)},${c(-9, 12)},${c(3, 34)},${c(-12, 58)},${c(1, 82)},${c(-6, 130)},-10% 130%)` : ''; break; }
        default: set('', P(t, a, 0.4));
      }
    });
  }

  /** Texte ajusté à sa zone, avec support, matière et effet. Rend la boîte et la taille retenue. */
  text(r: Rect, txt: string, s: TextSpec, a: number, parent: Element = this.root) {
    const str = s.up === false ? txt : txt.toLocaleUpperCase(), ls = s.ls ?? 0, pad = s.bg ? s.pad ?? 0.28 : 0, al = s.al ?? 'c', id = ++this.n, fx = s.fx ?? 'fade', lh = LH[s.f];
    // Place prise par une rotation : la zone est un peu réduite
    const k = 1 / (Math.abs(Math.cos(((s.rot ?? 0) * Math.PI) / 180)) + Math.abs(Math.sin(((s.rot ?? 0) * Math.PI) / 180)) * Math.min(1.2, r.h / r.w)), rw = r.w * Math.min(1, k * 1.02), vp = s.bg ? 1 + pad * 0.55 : 1;
    let { fs, lines } = fitText(str, s.f, ls, rw / (1 + (s.bg ? 0.06 : 0)), r.h / vp, s.lines ?? 2, s.max ?? 1e4);
    if (s.bg) fs = Math.min(fs, ...lines.map((l) => rw / (width(l, s.f, ls) + pad * 2)));
    let each: number[] | null = null;
    if (al === 'j') { const wd = lines.map((l) => width(l, s.f, ls) - ls); each = justify(wd, lh, rw, r.h / vp); const f = Math.max(...each), q = Math.min(1, rw / (Math.max(...wd.map((x, i) => x * each![i])) + pad * 2 * f), (s.max ?? 1e4) * 2 / f) * (s.k ?? 1); each = each.map((x) => x * q); fs = f * q; }
    else if (s.k) fs *= s.k;
    fs = Math.floor(fs); const tw = Math.ceil(Math.max(...lines.map((l, i) => width(l, s.f, ls) * (each?.[i] ?? fs)))), th = Math.ceil((each ? each.reduce((x, y) => x + y, 0) : lines.length * fs) * lh), bw = Math.ceil(s.bg ? tw + pad * 2 * fs : tw), bh = Math.ceil(s.bg ? th + pad * 0.5 * fs : th);
    const x = al === 'l' ? r.x : al === 'r' ? r.x + r.w - bw : r.x + (r.w - bw) / 2, y = s.va === 't' ? r.y : s.va === 'b' ? r.y + r.h - bh : r.y + (r.h - bh) / 2;
    // Penché : le bandeau entier s'il y en a un, sinon chaque ligne (penchées d'un seul bloc, les lignes se décalent)
    const rot = `rotate(${s.rot ?? 0}deg)${s.skew && s.bg ? ` skewX(${s.skew}deg)` : ''}`, box = this.el({ left: x, top: y, width: bw, height: bh, mixBlendMode: s.blend }, parent);
    if (s.bg) { const b = this.fill({ background: s.bgc }, box);
      if (s.bg === 'torn') { b.style.clipPath = torn(bw, bh, id * 5 + 2, Math.min(15, fs * 0.09)); this.fill({ background: `${this.tx('paper')} 0 0/1080px 1920px`, mixBlendMode: 'multiply', opacity: 0.6 }, b); }
      else if (s.bg === 'tape') { b.style.clipPath = torn(bw, bh, id * 3, 4); } else if (s.bg === 'pill') b.style.borderRadius = '999px'; else if (s.bg === 'box') b.style.borderRadius = '0';
      else if (s.bg === 'frame') this.css(b, { background: 'none', border: `${Math.max(5, fs * 0.07)}px solid ${s.bgc}`, borderRadius: fs * 0.14 });
      else if (s.bg === 'brush') this.css(b, { inset: `${-fs * 0.18}px ${-fs * 0.35}px`, webkitMask: `${this.tx('brush')} 0 0/100% 100%`, mask: `${this.tx('brush')} 0 0/100% 100%` }); }
    const m = 0.24 * fs, spans: HTMLElement[] = [], rowsEl: HTMLElement[] = [];
    const layer = (c: string, dx: number, dy: number, main: boolean) => {
      // Couche plus grande que le texte : la matière ne coupe ni les accents ni les contours
      const L = this.el({ left: dx - m, top: dy - m, width: bw + 2 * m, height: bh + 2 * m, padding: `${m + (bh - th) / 2}px ${m}px`, boxSizing: 'border-box', font: `400 ${fs}px/${lh} ${fam(s.f)}`, letterSpacing: ls ? `${ls}em` : undefined, color: c, textAlign: s.bg ? 'center' : al === 'l' ? 'left' : al === 'r' ? 'right' : 'center', whiteSpace: 'pre',
        ...(s.wear ? { webkitMask: `${this.tx(s.wear)} ${(id * 137) % 500}px ${(id * 71) % 300}px/1080px 700px`, mask: `${this.tx(s.wear)} ${(id * 137) % 500}px ${(id * 71) % 300}px/1080px 700px` } : {}), ...(main && s.stroke ? { webkitTextStroke: `${Math.min(s.stroke[0], fs * 0.19)}px ${s.stroke[1]}`, paintOrder: 'stroke fill' } : {}), ...(main && s.shadow ? { textShadow: s.shadow.replace(/([\d.-]+)u/g, (_, n) => `${(Number(n) * fs).toFixed(1)}px`) } : {}), ...(main ? s.css : {}) }, box);
      const ch = CHARS.has(fx);
      for (const [i, l] of lines.entries()) { const out = document.createElement('div'); let row = out; out.style.whiteSpace = 'pre'; if (each) this.css(out, { fontSize: each[i], letterSpacing: ls ? `${ls}em` : undefined }); if (ls) out.style.marginRight = `-${ls}em`;
        if (s.skew && !s.bg) { row = document.createElement('div'); row.style.transform = `skewX(${s.skew}deg)`; out.appendChild(row); }
        if (ch || fx === 'words') for (const w of fx === 'words' ? l.split(/(?<= )/) : [...l]) { const e = document.createElement('span'); e.style.display = 'inline-block'; e.style.whiteSpace = 'pre'; e.textContent = w; row.appendChild(e); spans.push(e); }
        else row.textContent = l; L.appendChild(out); rowsEl.push(out); }
      return L; };
    if (s.off) layer(s.off[2], Math.sign(s.off[0]) * Math.min(Math.abs(s.off[0]), fs * 0.09), Math.sign(s.off[1]) * Math.min(Math.abs(s.off[1]), fs * 0.09), false);
    layer(s.c, 0, 0, true);
    const n = Math.max(1, spans.length / (s.off ? 2 : 1)), step = Math.min(0.045, 0.75 / n);
    if (CHARS.has(fx)) { box.style.transform = rot; if (s.bg) this.enter(box, 'left', a, rot); else this.tick((t) => { box.style.opacity = t < a ? '0' : '1'; });
      const a0 = s.bg ? a + 0.2 : a;
      this.tick((t) => spans.forEach((e, j) => { const i = j % n, p = P(t, a0 + i * step, fx === 'type' ? 0.02 : 0.32), k = out(p);
        if (fx === 'type') e.style.opacity = p ? '1' : '0';
        else if (fx === 'rise') { e.style.opacity = p ? '1' : '0'; e.style.transform = `translateY(${((1 - k) * 0.95).toFixed(3)}em) skewX(${((1 - k) * -18).toFixed(1)}deg)`; e.style.clipPath = p < 1 ? `inset(-30% -30% ${((1 - k) * 95).toFixed(0)}% -30%)` : ''; }
        else if (fx === 'drop') { const b = p < 0.6 ? (p / 0.6) ** 2 : 1 - Math.sin(((p - 0.6) / 0.4) * Math.PI) * 0.12; e.style.opacity = p ? '1' : '0'; e.style.transform = `translateY(${((b - 1) * 1.6).toFixed(3)}em) rotate(${((1 - p) * (rnd(i, 4) - 0.5) * 50).toFixed(1)}deg)`; }
        else if (fx === 'spin') { e.style.opacity = String(cl(p * 2)); e.style.transform = `rotateY(${((1 - k) * 180).toFixed(0)}deg) scale(${(0.4 + 0.6 * k).toFixed(3)})`; }
        else { e.style.opacity = String(p); e.style.transform = `translateY(${(Math.sin((t - a0) * 4.2 - i * 0.55) * 0.09 - (1 - k) * 0.4).toFixed(3)}em)`; } })); }
    else if (fx === 'cross' && !s.bg) { box.style.transform = rot; this.tick((t) => rowsEl.forEach((e, i) => { const k = out(P(t, a + (i % lines.length) * 0.12, 0.55)), d = i % 2 ? 1 : -1; e.style.opacity = k ? '1' : '0'; e.style.transform = `translateX(${((1 - k) * d * this.W + Math.max(0, t - a - 0.4) * -d * 9).toFixed(1)}px)`; })); }
    else if (fx === 'words') { box.style.transform = rot; if (s.bg) this.enter(box, 'left', a, rot); this.tick((t) => spans.forEach((e, j) => { const i = j % n, p = P(t, a + (s.bg ? 0.2 : 0) + i * Math.min(0.24, 1.6 / n), 0.18); e.style.opacity = String(cl(p * 2)); e.style.transform = `scale(${(1.7 - 0.7 * p ** 2).toFixed(3)})`; })); }
    else this.enter(box, fx === 'roll' || fx === 'cross' ? 'left' : fx, a, rot);
    if (s.jit) { const j = s.jit; this.tick((t) => { const i = Math.floor(t * 6); box.style.translate = `${((rnd(i, id) - 0.5) * 3 * j).toFixed(1)}px ${((rnd(i, id + 40) - 0.5) * 3 * j).toFixed(1)}px`; }); }
    return { box, fs, x, y, w: bw, h: bh };
  }
  at(t: number) { for (const f of this.ticks) f(t); }
}
/** Dégradé métal (or, acier) appliqué au texte */
export const metal = (a: string, b: string, c: string): Css => ({ background: `linear-gradient(178deg,${a} 18%,${b} 46%,${c} 52%,${a} 82%)`, webkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', webkitTextFillColor: 'transparent' });
export const shade = (c: string, k: number) => mixHex(c, '#000000', k);
export const tint = (c: string, k: number) => mixHex(c, '#ffffff', k);

/** Logos : bords transparents retirés, une seule fois par logo */
const logos = new Map<string, Promise<{ src: string; r: number } | null>>();
export const loadLogo = (url: string) => { let p = logos.get(url);
  if (!p) { p = new Promise((ok) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onerror = () => { logos.delete(url); ok(null); }; i.onload = () => { try {
    const c = document.createElement('canvas'), w = (c.width = i.naturalWidth), h = (c.height = i.naturalHeight), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 <= x0) { ok({ src: url, r: w / h }); return; } const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d')!.drawImage(c, -x0, -y0); ok({ src: o.toDataURL('image/png'), r: o.width / o.height }); } catch { ok({ src: url, r: i.naturalWidth / i.naturalHeight }); } }; i.src = url; }); logos.set(url, p); } return p; };

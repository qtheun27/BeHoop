// Dessine un instant d'une transition du Studio (shared/transition.ts) sur deux calques HTML, quel que soit leur contenu.
import { cellAt, TR_CELLS, TR_STEPS, trLook, type Look } from '../../../shared/transition';
import type { TrId } from '../../../shared/studio';

const sheets = new Map<string, string>();
/** Planche des carrés : les 15 étapes côte à côte dans une seule image (rien à charger pendant la transition) */
function sheet(n: number, w: number, h: number) {
  const c = Math.min(w, h) / n, cols = Math.ceil(w / c - 0.01), rows = Math.ceil(h / c - 0.01), id = `${n}:${cols}:${rows}`, old = sheets.get(id); if (old) return old;
  const px = n > 30 ? 4 : 12, W = Math.round((w / c) * px), H = Math.round((h / c) * px), cv = document.createElement('canvas'); cv.width = W * TR_STEPS; cv.height = H;
  const x = cv.getContext('2d')!;
  for (let s = 0; s < TR_STEPS; s++) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) if (cellAt(i, j) < s / TR_STEPS) x.fillRect(s * W + i * px, j * px, Math.min(px, W - i * px), px);
  const url = `url(${cv.toDataURL()})`; sheets.set(id, url); return url;
}
/** Flou seulement horizontal : un filtre SVG par force, créé au besoin */
function hblur(px: number) {
  const n = Math.max(1, Math.round(px)), id = `trb${n}`;
  if (!document.getElementById(id)) {
    let s = document.getElementById('trbs'); if (!s) { s = document.createElementNS('http://www.w3.org/2000/svg', 'svg') as unknown as HTMLElement; s.id = 'trbs'; s.setAttribute('aria-hidden', 'true'); s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.style.position = 'absolute'; document.body.append(s); }
    s.insertAdjacentHTML('beforeend', `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${n} 0" edgeMode="duplicate"/></filter>`);
  }
  return `url(#${id})`;
}
const put = (el: HTMLElement, l: Look | undefined, tr: TrId) => {
  const s = el.style, w = el.clientWidth || 1, h = el.clientHeight || 1, cells = l?.cells != null;
  s.opacity = l?.opacity == null ? '' : String(l.opacity); s.transform = l?.transform ?? ''; s.clipPath = l?.clipPath ?? '';
  s.filter = l?.blur ? hblur(l.blur * w) : '';
  const m = cells ? sheet(TR_CELLS[tr]!, w, h) : l?.mask ?? '', size = cells ? `${TR_STEPS * 100}% 100%` : '', pos = cells ? `${(l!.cells! / (TR_STEPS - 1)) * 100}% 0` : '';
  s.maskImage = m; s.maskSize = size; s.maskPosition = pos; s.webkitMaskImage = m; s.webkitMaskSize = size; s.webkitMaskPosition = pos;
};
/** a : calque qui part, b : calque qui arrive, k : voile (fondu au noir, flash blanc) */
export function trPaint(tr: TrId, p: number, a: HTMLElement | null, b: HTMLElement | null, k: HTMLElement | null) {
  const l = trLook(tr, p);
  if (a) { put(a, l.a, tr); a.style.zIndex = l.over ? '3' : '1'; }
  if (b) { put(b, l.b, tr); b.style.zIndex = '2'; }
  if (k) { k.style.opacity = l.k ? String(l.k) : ''; k.style.background = tr === 'fadewhite' ? '#fff' : '#000'; }
}

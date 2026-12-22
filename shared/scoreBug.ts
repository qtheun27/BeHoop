// Bandeau du score d'un passage du Studio : même dessin dans l'aperçu et dans la vidéo finale (u : longueur en px de la vidéo → CSS).
import type { ClipScore } from './studio';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const quarterLabel = (q?: number) => (q === 5 ? 'PROL.' : q ? `Q${q}` : '');
/** Taille et place (px de la vidéo) : en haut au milieu en vertical (au-dessus du logo), en haut à gauche en horizontal */
export const SCORE_BOX = { v: { w: 1080, h: 116, x: 0, y: 150 }, h: { w: 1000, h: 116, x: 40, y: 36 } } as const;
/** Étiquette « REPLAY » en horizontal : sous le bandeau du score */
export const TAG_Y_SCORE = 176;
export function scoreHtml(s: ClipScore, format: 'v' | 'h', u: (n: number) => string): string {
  const name = (n: string, c: string | undefined, side: 'l' | 'r') => `<span style="display:flex;align-items:center;box-sizing:border-box;height:100%;max-width:${u(350)};padding:0 ${u(22)};border-${side === 'l' ? 'left' : 'right'}:${u(12)} solid ${c ?? (side === 'l' ? '#f26a1b' : '#3d8fdb')}"><b style="font:700 ${u(38)}/1.25 Oswald,sans-serif;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n)}</b></span>`;
  const pts = (a: number, b: number) => `<span style="display:grid;place-items:center;height:100%;min-width:${u(92)};padding:0 ${u(10)};box-sizing:border-box;background:#ffffff1f;font:400 ${u(56)}/1 Anton,Impact,sans-serif;color:${a > b ? '#f5a623' : '#fff'}">${a}</span>`;
  const q = quarterLabel(s.q);
  return `<div style="display:flex;justify-content:${format === 'v' ? 'center' : 'flex-start'};width:100%;height:100%"><div style="display:flex;align-items:center;height:${u(88)};background:#0a0c12e6;color:#fff;border-radius:${u(14)};overflow:hidden">${name(s.h, s.hc, 'l')}${pts(s.hs, s.as)}${q ? `<span style="padding:0 ${u(16)};font:700 ${u(28)}/1 Oswald,sans-serif;color:#ffffffc7">${q}</span>` : `<span style="width:${u(4)}"></span>`}${pts(s.as, s.hs)}${name(s.a, s.ac, 'r')}</div></div>`;
}

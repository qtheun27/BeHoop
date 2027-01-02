// Transitions du Studio, image par image : une seule description pour l'aperçu, les vignettes du choix et la vidéo finale.
// Les formules suivent celles de FFmpeg (xfade) ; « Pixels » et « Dissolution » ont leurs propres carrés, les mêmes au montage
// (ops/render/studioCore.ts) : ceux de FFmpeg se voyaient à peine.
import type { TrId } from './studio';

/** Carrés sur le petit côté de l'image */
export const TR_CELLS: Partial<Record<TrId, number>> = { pixelize: 12, dissolve: 60 };
export const TR_STEPS = 15;
/** Moment où un carré bascule (0 à 1), toujours le même ; et sa version FFmpeg (geq) */
export const cellAt = (x: number, y: number) => { const v = Math.abs(Math.sin(x * 12.9898 + y * 78.233)) * 437.585; return v - Math.floor(v); };
export const CELL_GEQ = `255*lt(mod(abs(sin(X*12.9898+Y*78.233))*437.585\\,1)\\,N/${TR_STEPS})`;

/** Styles CSS d'un instant. a : image qui part, b : image qui arrive (au-dessus, sauf over), k : voile noir ou blanc */
export interface TrLook { a?: Look; b?: Look; k?: number; over?: boolean }
export interface Look { opacity?: number; transform?: string; clipPath?: string; /** flou horizontal (part de la largeur) */ blur?: number; /** dégradé qui découvre l'image */ mask?: string; /** carrés basculés (étape 0 à 14) */ cells?: number }

const clamp = (x: number) => Math.min(1, Math.max(0, x)), smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const pc = (x: number) => `${(x * 100).toFixed(2)}%`, T = 'transparent', K = '#000';

/** La transition tr à l'avancement p (0 : rien n'a commencé, 1 : terminée) */
export function trLook(tr: TrId, p: number): TrLook {
  if (p <= 0) return { b: { opacity: 0 } };
  if (p >= 1) return {};
  switch (tr) {
    case 'cut': case 'wave': return { b: { opacity: p < 0.5 ? 0 : 1 } };
    case 'fadeblack': case 'fadewhite': return { b: { opacity: p < 0.2 ? 0 : 1 }, k: p < 0.2 ? 1 - (1 - p) * smooth(0.8, 1, 1 - p) : 1 - p * (1 - smooth(0.2, 1, 1 - p)) };
    case 'dissolve': case 'pixelize': return { b: { cells: Math.min(TR_STEPS - 1, Math.floor(p * TR_STEPS)) } };
    case 'slideleft': return { a: { transform: `translateX(${pc(-p)})` }, b: { transform: `translateX(${pc(1 - p)})` } };
    case 'slideright': return { a: { transform: `translateX(${pc(p)})` }, b: { transform: `translateX(${pc(p - 1)})` } };
    case 'slideup': return { a: { transform: `translateY(${pc(-p)})` }, b: { transform: `translateY(${pc(1 - p)})` } };
    case 'smoothleft': return { b: { mask: `linear-gradient(90deg, ${T} ${pc(1 - 2 * p)}, ${K} ${pc(2 - 2 * p)})` } };
    case 'wipeleft': return { b: { clipPath: `inset(0 0 0 ${pc(1 - p)})` } };
    case 'circleopen': return { b: { mask: `radial-gradient(circle farthest-corner, ${K} ${pc(3 * p - 1.5)}, ${T} ${pc(3 * p - 0.5)})` } };
    case 'zoomin': { const q = 1 - p; return { a: { transform: `scale(${Math.min(40, 1 / Math.max(0.01, smooth(0.5, 1, q))).toFixed(3)})` }, b: { opacity: 1 - smooth(0, 0.5, q) } }; }
    case 'radial': { const z = Math.PI - (0.5 - p) * 2.5 * Math.PI; return { b: { mask: `conic-gradient(${K} ${(z - 1).toFixed(3)}rad, ${T} ${z.toFixed(3)}rad)` } }; }
    case 'hblur': return { a: { blur: (1 - Math.abs(2 * p - 1)) * 0.144 }, b: { blur: (1 - Math.abs(2 * p - 1)) * 0.144, opacity: p } };
    case 'diagtl': { const r = 2 * p - 1; return { b: { mask: `linear-gradient(to bottom right, ${T} ${pc(r < 0 ? Math.sqrt(-r) : -Math.sqrt(r))}, ${K} ${pc(Math.sqrt(2 - 2 * p))})` } }; }
    case 'horzopen': { const c = Math.min(1, 2 * p), h = Math.max(0, p - 0.5), m = `rgba(0,0,0,${c.toFixed(3)})`; return { b: { mask: `linear-gradient(${T} ${pc(0.5 - p)}, ${m} ${pc(0.5 - h)}, ${m} ${pc(0.5 + h)}, ${T} ${pc(0.5 + p)})` } }; }
    case 'squeezeh': return { a: { transform: `scaleY(${(1 - p).toFixed(3)})` }, over: true };
    default: return { b: { opacity: p } };
  }
}

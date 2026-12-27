// Taille, alignement et position d'un écran de texte ou d'une carte de fin.
export type TextSize = 's' | 'm' | 'x';
export type TextAlign = 'l' | 'c' | 'r' | 'j';
export type TextPos = 't' | 'b';
/** Mise en page choisie ; absent = grande taille, alignement du style (centré ; à gauche pour la machine à écrire), au milieu */
export interface TextLay { sz?: TextSize; al?: TextAlign; va?: TextPos }
export const SIZE_K: Record<TextSize, number> = { s: 0.55, m: 0.77, x: 1.5 };
export const cleanLay = (x: any): TextLay => ({ ...(['s', 'm', 'x'].includes(x?.sz) ? { sz: x.sz as TextSize } : {}), ...(['l', 'c', 'r', 'j'].includes(x?.al) ? { al: x.al as TextAlign } : {}), ...(x?.va === 't' || x?.va === 'b' ? { va: x.va as TextPos } : {}) });
/** Justifié : taille de chaque ligne pour que toutes aient la même largeur (un mot très court : 3 fois la plus petite au plus). wd : largeurs pour une taille de 1 */
export function justify(wd: number[], lh: number, w: number, h: number): number[] {
  const lo = w / Math.max(0.01, ...wd), f = wd.map((x) => Math.min(w / Math.max(0.01, x), lo * 3)), k = Math.min(1, h / (f.reduce((a, b) => a + b, 0) * lh));
  return f.map((x) => x * k);
}

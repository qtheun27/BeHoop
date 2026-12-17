// Caméra virtuelle « Filmer autonome » : le téléphone filme tout le terrain, sans bouger, en haute définition ;
// ce module choisit à chaque instant le cadre 16:9 à découper dans l'image pour suivre le jeu, comme un opérateur.
//  • Détection : sur une petite image en niveaux de gris (192 × 108), différence avec l'image précédente et avec un fond
//    appris lentement ; seuls les pixels DANS le terrain (4 coins touchés au réglage) comptent : public, banc et terrain
//    voisin sont ignorés.
//  • Groupe : position médiane et étendue (quantiles 10–90 %) du mouvement ; anticipation selon sa vitesse.
//  • Zoom maîtrisé : le cadre ne descend jamais sous une largeur qui forcerait à agrandir l'image au-delà de ce que
//    permet la qualité choisie (pixels réels de la caméra) ; on dézoome vite et on zoome doucement.
//  • Mouvement : ressort amorti avec zone morte et vitesse plafonnée : pas de tremblement ni de coup de fouet.
// Module pur (aucune dépendance au navigateur) : testé dans autocam.test.ts avec le simulateur (autocamSim.ts).

export type Pt = [number, number];
/** Cadre dans l'image source, en fractions (0–1) de sa largeur et de sa hauteur */
export interface Rect { x: number; y: number; w: number; h: number }

export const SW = 192, SH = 108;

/** Point dans un polygone (règle pair-impair) */
export function inPoly(x: number, y: number, p: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Masque du terrain sur la petite image (1 = dans le terrain), avec une marge pour les joueurs debout sur la ligne :
 *  le haut du corps d'un joueur placé sur la ligne du fond dépasse au-dessus du polygone du sol. */
export function zoneMask(zone: Pt[] | null, w = SW, h = SH): Uint8Array {
  const m = new Uint8Array(w * h);
  if (!zone || zone.length < 3) return m.fill(1);
  const ys = zone.map((p) => p[1]), top = Math.min(...ys), bot = Math.max(...ys);
  const up = (bot - top) * 0.15; // hauteur d'un joueur au fond, environ (au-delà : public derrière la ligne)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = (x + 0.5) / w, fy = (y + 0.5) / h;
    if (inPoly(fx, fy, zone) || inPoly(fx, fy + up * Math.max(0, 1 - (fy - top) / (bot - top || 1)), zone)) m[y * w + x] = 1;
  }
  return m;
}

/** Qualité : jusqu'où on accepte d'agrandir les pixels de la caméra (1 = jamais, l'image reste nette) */
export const QUALITY = { max: 1, equilibre: 1.25, serre: 1.6 } as const;
export type Quality = keyof typeof QUALITY;

export interface CamOpts {
  /** Taille réelle de l'image de la caméra (pixels) */
  srcW: number; srcH: number;
  /** Largeur de la vidéo produite (1920 ou 1280) */
  outW: number;
  quality: Quality;
  /** Coins du terrain (fractions de l'image), ou null = toute l'image */
  zone: Pt[] | null;
}

export class AutoCam {
  readonly mask: Uint8Array;
  private prev: Float32Array | null = null;
  private bg: Float32Array | null = null;
  private still = 0; // secondes sans mouvement net
  private vMed = 0; // vitesse du groupe (fraction de largeur / s)
  private lastMed: number | null = null;
  /** Cadre actuel (centre et largeur, fractions de la largeur source) */
  cam = { x: 0.5, y: 0.5, w: 1, vx: 0, vy: 0 };
  target = { x: 0.5, y: 0.5, w: 1 };
  /** Dernière détection (pour l'affichage et les tests) */
  seen = { n: 0, q10: 0, q50: 0.5, q90: 1, y50: 0.5 };
  readonly minW: number; readonly maxW: number;
  private zx0: number; private zx1: number; private zy0: number; private zy1: number;
  private aspect: number; // hauteur du cadre (fraction de la hauteur source) pour une largeur de 1

  constructor(readonly o: CamOpts) {
    this.mask = zoneMask(o.zone);
    const xs = o.zone?.map((p) => p[0]) ?? [0, 1], ys = o.zone?.map((p) => p[1]) ?? [0, 1];
    this.zx0 = Math.max(0, Math.min(...xs)); this.zx1 = Math.min(1, Math.max(...xs));
    this.zy0 = Math.max(0, Math.min(...ys)); this.zy1 = Math.min(1, Math.max(...ys));
    this.aspect = (o.srcW * 9) / 16 / o.srcH;
    // Plus petit cadre permis par la qualité : outW pixels de sortie pour au moins outW / agrandissement pixels source
    this.minW = Math.min(1, o.outW / (o.srcW * QUALITY[o.quality]));
    // Plus grand cadre utile : le terrain entier (avec un peu d'air), sans dépasser l'image
    this.maxW = Math.min(1, Math.max(this.minW, (this.zx1 - this.zx0) * 1.08));
    const cx = (this.zx0 + this.zx1) / 2;
    this.cam = { x: cx, y: (this.zy0 + this.zy1) / 2, w: this.maxW, vx: 0, vy: 0 };
    this.target = { x: cx, y: this.cam.y, w: this.maxW };
  }

  /** Nouvelle petite image (luminance SW × SH, 0–255) ; dt : secondes depuis la précédente */
  detect(lum: ArrayLike<number>, dt: number) {
    const n = SW * SH;
    const g = Float32Array.from(lum as ArrayLike<number>);
    if (!this.prev || !this.bg) { this.prev = g; this.bg = Float32Array.from(g); return; }
    const prev = this.prev, bg = this.bg, m = this.mask;
    const colW = new Float32Array(SW), rowW = new Float32Array(SH);
    let cnt = 0, area = 0, all = 0;
    for (let i = 0; i < n; i++) {
      const d1 = Math.abs(g[i] - prev[i]), d2 = Math.abs(g[i] - bg[i]);
      const fg = d1 > 18 || d2 > 30;
      if (fg) all++;
      // Fond appris lentement, seulement là où rien ne bouge (un joueur arrêté reste visible quelques secondes)
      if (!fg) bg[i] += (g[i] - bg[i]) * 0.05; else bg[i] += (g[i] - bg[i]) * 0.003;
      if (!m[i]) continue;
      area++;
      if (fg) { const w = d1 > 18 ? 1 : 0.6; colW[i % SW] += w; rowW[(i / SW) | 0] += w; cnt += w; }
    }
    this.prev = g;
    // Changement de lumière ou caméra bougée : presque toute l'image « bouge » → on réapprend le fond, on ne suit pas
    if (all > n * 0.45) { this.bg = Float32Array.from(g); return; }
    this.seen.n = cnt;
    if (cnt < Math.max(6, area * 0.0015)) {
      // Rien ne bouge (lancer franc, temps mort) : on garde le cadre ; après 4 s, on élargit doucement
      this.still += dt;
      if (this.still > 4) this.target.w = Math.min(this.maxW, Math.max(this.target.w, this.maxW * 0.75));
      return;
    }
    this.still = 0;
    const q = (arr: Float32Array, f: number) => { let s = 0; const lim = cnt * f; for (let i = 0; i < arr.length; i++) { s += arr[i]; if (s >= lim) return (i + 0.5) / arr.length; } return 1; };
    const q10 = q(colW, 0.08), q50 = q(colW, 0.5), q90 = q(colW, 0.92), y10 = q(rowW, 0.1), y50 = q(rowW, 0.5), y90 = q(rowW, 0.95);
    this.seen = { n: cnt, q10, q50, q90, y50 };
    // Vitesse du groupe (lissée) : sert à anticiper une montée de balle
    if (this.lastMed != null && dt > 0) this.vMed += ((q50 - this.lastMed) / dt - this.vMed) * 0.3;
    this.lastMed = q50;
    const lead = Math.max(-0.12, Math.min(0.12, this.vMed * 0.7));
    // Largeur : l'étendue du groupe en largeur, et assez de hauteur pour les joueurs du fond comme ceux de devant
    const needX = (q90 - q10) * 1.3 + 0.08, needY = ((y90 - y10) * 1.15 + 0.08) / this.aspect;
    const w = Math.max(this.minW, Math.min(this.maxW, Math.max(needX, needY)));
    this.target = { x: q50 + lead, y: (y10 + y90) / 2, w };
  }

  /** Avance le cadre de dt secondes ; renvoie le cadre à découper (fractions de l'image source) */
  step(dt: number): Rect {
    const c = this.cam, tg = this.target;
    dt = Math.min(0.1, Math.max(0, dt));
    // Zoom : on dézoome vite (ne pas perdre l'action), on zoome lentement (image calme)
    const kz = tg.w > c.w ? 2.2 : 0.55;
    c.w += (tg.w - c.w) * (1 - Math.exp(-kz * dt));
    // Horizontal : ressort amorti, zone morte relative au cadre, vitesse plafonnée
    const spring = (pos: number, vel: number, goal: number, dead: number, vmax: number) => {
      let e = goal - pos;
      if (Math.abs(e) < dead) e = 0; else e -= Math.sign(e) * dead;
      const k = 7, damp = 2 * Math.sqrt(k) * 1.05;
      let v = vel + (k * e - damp * vel) * dt;
      v = Math.max(-vmax, Math.min(vmax, v));
      return [pos + v * dt, v] as const;
    };
    [c.x, c.vx] = spring(c.x, c.vx, tg.x, c.w * 0.07, 0.55);
    // Vertical : on suit peu (le terrain est surtout horizontal), en restant centré sur le terrain
    const ty = tg.y * 0.8 + ((this.zy0 + this.zy1) / 2) * 0.2;
    [c.y, c.vy] = spring(c.y, c.vy, ty, 0.04, 0.25);
    const w = c.w, h = Math.min(1, w * this.aspect);
    const x = Math.min(1 - w, Math.max(0, c.x - w / 2)), y = Math.min(1 - h, Math.max(0, c.y - h / 2));
    return { x, y, w, h };
  }

  /** Agrandissement actuel des pixels de la caméra (1 = net ; au-delà, l'image est agrandie) */
  upscale(): number { return this.o.outW / (this.cam.w * this.o.srcW); }
}

/** Luminance d'une image RGBA (getImageData) */
export function lumOf(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) out[j] = rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11;
  return out;
}

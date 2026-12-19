// Caméra virtuelle « Filmer autonome » : le téléphone filme tout le terrain, sans bouger, en haute définition ;
// ce module choisit à chaque instant le cadre 16:9 à découper dans l'image pour suivre le jeu, comme un opérateur.
//  • Détection : sur une petite image en niveaux de gris (192 × 108), différence avec l'image précédente et avec un fond
//    appris lentement ; seuls les pixels DANS le terrain (4 coins touchés au réglage) comptent : public, banc et terrain
//    voisin sont ignorés.
//  • Salle réelle : le léger tremblement du téléphone et l'exposition automatique sont compensés ; un pixel ne compte
//    que s'il sort de la plage de ses voisins (un contour qui glisse d'un pixel ne « bouge » pas).
//  • Groupe : le paquet de mouvement le plus important (perspective rééquilibrée : un adulte proche ne pèse pas plus
//    que les joueurs au fond) ; position médiane et étendue de ce paquet ; anticipation selon sa vitesse.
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
  /** Pixels vus en mouvement à la dernière détection (poids), pour les tests et le diagnostic */
  fg: Float32Array | null = null;
  private heat = new Float32Array(SW); // mouvement récent par colonne
  private lastY: [number, number] = [0.4, 0.7];
  private depthW: Float32Array; // poids par ligne selon la distance (perspective)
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
    // Un joueur au fond paraît environ deux fois plus petit qu'un joueur devant : poids 1 au fond, ¼ devant
    this.depthW = new Float32Array(SH);
    for (let y = 0; y < SH; y++) { const t = Math.max(0, Math.min(1, ((y + 0.5) / SH - this.zy0) / (this.zy1 - this.zy0 || 1))); this.depthW[y] = o.zone ? 1 / (1 + t) ** 2 : 1; }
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
    const m = this.mask;
    // 1. Téléphone qui bouge un peu (tenu à la main, support souple, stabilisation, mise au point qui « respire ») :
    //    on cherche le petit décalage d'ensemble de l'image et on le compense, sinon tous les contours (poutres,
    //    fenêtres, lignes) paraissent bouger et le cadre s'élargit sur toute la salle.
    //    Le fond est recalé de la même façon (il peut avoir dérivé de plusieurs pixels depuis qu'il a été appris).
    const [sx, sy] = globalShift(g, this.prev), [bx, by] = globalShift(g, this.bg);
    const prev = shifted(this.prev, sx, sy), bg = shifted(this.bg, bx, by);
    // 2. Exposition automatique : la caméra éclaircit ou assombrit toute l'image ; on retire ce décalage moyen.
    const o1 = meanOffset(g, prev), o2 = meanOffset(g, bg);
    const wpx = new Float32Array(n), colW = new Float32Array(SW);
    let cnt = 0, area = 0, all = 0;
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      const i = y * SW + x, v = g[i];
      // Écart à la plage des 9 voisins : un contour qui tremble d'un pixel ne compte pas, un joueur qui court, oui.
      // Seuil un peu plus haut dans les zones très claires (soleil sur le parquet), où le bruit est plus fort.
      // (Hors du terrain, simple comparaison : elle ne sert qu'à repérer un changement de lumière général.)
      const t = 16 + 0.08 * v, mi = m[i];
      const moving = (mi ? nearDiff(v - o1, prev, x, y) : Math.abs(v - o1 - prev[i])) > t;
      const fg = moving || (mi ? nearDiff(v - o2, bg, x, y) : Math.abs(v - o2 - bg[i])) > t + 12;
      if (fg) all++;
      // Fond appris lentement là où rien ne bouge ; un joueur arrêté reste visible quelques secondes, pas plus
      bg[i] += (v - bg[i]) * (!fg ? 0.05 : moving ? 0.003 : 0.02);
      if (!mi) continue;
      area++;
      // Perspective : un joueur près de la caméra couvre bien plus de pixels qu'un joueur au fond ; on rééquilibre,
      // sinon un adulte debout devant pèse autant que tout le groupe d'enfants au fond.
      if (fg) { const w = (moving ? 1 : 0.6) * this.depthW[y]; wpx[i] = w; colW[x] += w; cnt += w; }
    }
    this.prev = g; this.bg = bg; this.fg = wpx;
    // Changement de lumière ou caméra déplacée : presque toute l'image « bouge » → on réapprend le fond, on ne suit pas
    if (all > n * 0.45) { this.bg = Float32Array.from(g); return; }
    this.seen.n = cnt;
    if (cnt < Math.max(6, area * 0.0015) * this.depthW[SH >> 1]) {
      // Rien ne bouge (lancer franc, temps mort) : on garde le cadre ; après 4 s, on élargit doucement
      this.still += dt;
      if (this.still > 4) this.target.w = Math.min(this.maxW, Math.max(this.target.w, this.maxW * 0.75));
      return;
    }
    this.still = 0;
    // 3. Groupe principal : le mouvement des dernières images, regroupé en paquets ; on suit le paquet le plus
    //    important (les joueurs), et les autres seulement s'ils pèsent assez (contre-attaque, jeu étalé). Un adulte
    //    isolé, une tache de soleil, une personne qui passe ne tirent plus le cadre.
    //    Racine du poids par colonne : une personne grande et proche (beaucoup de pixels dans peu de colonnes) ne pèse
    //    pas plus qu'un groupe de joueurs étalé.
    for (let x = 0; x < SW; x++) this.heat[x] = this.heat[x] * 0.55 + Math.sqrt(colW[x]);
    const [L, R] = mainGroup(this.heat);
    const sel = new Float32Array(SW), rowW = new Float32Array(SH);
    let tot = 0;
    for (let x = L; x <= R; x++) { sel[x] = this.heat[x]; tot += sel[x]; }
    for (let y = 0; y < SH; y++) for (let x = L; x <= R; x++) rowW[y] += wpx[y * SW + x];
    let rt = 0; for (let y = 0; y < SH; y++) rt += rowW[y];
    const q = (arr: Float32Array, f: number, sum: number) => { let s = 0; const lim = sum * f; for (let i = 0; i < arr.length; i++) { s += arr[i]; if (s >= lim) return (i + 0.5) / arr.length; } return 1; };
    const q10 = q(sel, 0.08, tot), q50 = q(sel, 0.5, tot), q90 = q(sel, 0.92, tot);
    const y10 = rt > 0 ? q(rowW, 0.1, rt) : this.lastY[0], y90 = rt > 0 ? q(rowW, 0.95, rt) : this.lastY[1], y50 = rt > 0 ? q(rowW, 0.5, rt) : this.seen.y50;
    this.lastY = [y10, y90];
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

/** Décalage d'ensemble (en pixels de la petite image, ±2) qui aligne au mieux l'image précédente sur la nouvelle */
export function globalShift(g: Float32Array, p: Float32Array): [number, number] {
  let best = Infinity, bx = 0, by = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    let s = 0;
    for (let y = 4; y < SH - 4; y += 3) for (let x = 4; x < SW - 4; x += 3) s += Math.abs(g[y * SW + x] - p[(y - dy) * SW + x - dx]);
    // Légère préférence pour « pas de décalage » : une image immobile ne doit pas être déplacée par le bruit
    if (dx || dy) s *= 1.03;
    if (s < best) { best = s; bx = dx; by = dy; }
  }
  return [bx, by];
}

/** Image décalée de (dx, dy) pixels (bords recopiés) */
export function shifted(p: Float32Array, dx: number, dy: number): Float32Array {
  if (!dx && !dy) return p;
  const o = new Float32Array(SW * SH);
  for (let y = 0; y < SH; y++) { const yy = Math.max(0, Math.min(SH - 1, y - dy)); for (let x = 0; x < SW; x++) o[y * SW + x] = p[yy * SW + Math.max(0, Math.min(SW - 1, x - dx))]; }
  return o;
}

/** Écart moyen de luminosité entre deux images (exposition automatique), sans compter ce qui bouge vraiment */
function meanOffset(g: Float32Array, p: Float32Array): number {
  let s = 0, k = 0;
  for (let i = 0; i < g.length; i += 3) { const d = g[i] - p[i]; if (Math.abs(d) < 40) { s += d; k++; } }
  return k ? s / k : 0;
}

/** Écart de v à la plage [min, max] des 9 pixels voisins de (x, y) dans p : 0 si v s'explique par un léger glissement
 *  de l'image (même un contour décalé d'une fraction de pixel prend une valeur entre ses voisins) */
function nearDiff(v: number, p: Float32Array, x: number, y: number): number {
  let lo = Infinity, hi = -Infinity;
  const y0 = y > 0 ? y - 1 : 0, y1 = y < SH - 1 ? y + 1 : y, x0 = x > 0 ? x - 1 : 0, x1 = x < SW - 1 ? x + 1 : x;
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { const q = p[yy * SW + xx]; if (q < lo) lo = q; if (q > hi) hi = q; }
  return v > hi ? v - hi : v < lo ? lo - v : 0;
}

/** Colonnes [début, fin] du groupe principal : paquets de mouvement (petits trous comblés), le plus lourd, plus les
 *  paquets qui pèsent au moins 35 % de lui */
export function mainGroup(heat: Float32Array): [number, number] {
  const N = heat.length, r = 4, sm = new Float32Array(N);
  for (let x = 0; x < N; x++) { let s = 0; for (let k = -r; k <= r; k++) { const j = x + k; if (j >= 0 && j < N) s += heat[j]; } sm[x] = s; }
  let peak = 0; for (let x = 0; x < N; x++) if (sm[x] > peak) peak = sm[x];
  if (peak <= 0) return [0, N - 1];
  const thr = peak * 0.12, gap = 10, segs: { a: number; b: number; m: number }[] = [];
  let cur: { a: number; b: number; m: number } | null = null;
  for (let x = 0; x < N; x++) {
    if (sm[x] < thr) continue;
    if (cur && x - cur.b <= gap) { for (let j = cur.b + 1; j <= x; j++) cur.m += heat[j]; cur.b = x; }
    else { cur = { a: x, b: x, m: heat[x] }; segs.push(cur); }
  }
  const main = segs.reduce((a, b) => (b.m > a.m ? b : a));
  let L = main.a, R = main.b;
  for (const s of segs) if (s !== main && s.m >= main.m * 0.35) { L = Math.min(L, s.a); R = Math.max(R, s.b); }
  return [Math.max(0, L - r), Math.min(N - 1, R + r)];
}

/** Luminance d'une image RGBA (getImageData) */
export function lumOf(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) out[j] = rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11;
  return out;
}

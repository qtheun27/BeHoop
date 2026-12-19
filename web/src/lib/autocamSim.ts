// Simulateur de match pour mettre au point « Filmer autonome » sans aller dans une salle : terrain vu du milieu de la
// ligne de côté (perspective), 10 joueurs qui attaquent, repartent en contre-attaque, s'arrêtent pour les lancers francs,
// plus des perturbations : public qui bouge derrière le terrain, banc, passants, lumière qui varie, bruit du capteur.
// La position réelle des joueurs est connue : on mesure si le cadre choisi par AutoCam les contient (autocam.test.ts),
// et l'écran Filmer autonome peut afficher la simulation en direct (mode « Simulation »).
import type { Pt, Rect } from './autocam';

/** Coins du terrain dans l'image simulée (fond gauche, fond droit, devant droit, devant gauche) */
export const SIM_ZONE: Pt[] = [[0.18, 0.38], [0.82, 0.38], [0.98, 0.92], [0.02, 0.92]];

/** Générateur pseudo-aléatoire reproductible */
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Terrain (u : 0–28 m dans la longueur, v : 0 = fond, 15 = devant) → image (fractions) ; taille apparente */
export function project(u: number, v: number) {
  const t = v / 15, y = 0.38 + t * 0.54, half = 0.32 + t * 0.16;
  return { x: 0.5 + (u / 28 - 0.5) * 2 * half, y, s: 0.65 + t * 0.7 };
}

interface P { u: number; v: number; tu: number; tv: number; team: 0 | 1; speed: number }
type Phase = 'attaque' | 'transition' | 'lancers';
/** Élément à dessiner : rectangle (fractions de l'image), luminance (0–255) et couleur pour l'affichage */
export interface Shape { x: number; y: number; w: number; h: number; lum: number; color: string }

export class MatchSim {
  t = 0;
  private r: () => number;
  players: P[] = [];
  side = 1; // panier attaqué : 0 = gauche, 1 = droite
  phase: Phase = 'attaque';
  private phaseEnd = 0;
  private nextMove = 0;
  ball = { u: 14, v: 7.5 };
  private crowd: { x: number; y: number; ph: number; sp: number; lum: number }[] = [];
  private walker = { x: -0.1, sp: 0.03 };
  light = 0;
  /** Conditions difficiles (tests) : arbitre ou coach debout sur le terrain, loin du jeu */
  referee = false;

  constructor(seed = 1) {
    this.r = rng(seed);
    for (let i = 0; i < 10; i++) this.players.push({ u: 14 + (this.r() - 0.5) * 6, v: 2 + this.r() * 11, tu: 14, tv: 7.5, team: i < 5 ? 0 : 1, speed: 5 + this.r() * 2.5 });
    for (let i = 0; i < 60; i++) this.crowd.push({ x: this.r(), y: 0.08 + this.r() * 0.2, ph: this.r() * 6.28, sp: 0.5 + this.r() * 2, lum: 70 + this.r() * 120 });
    this.newPhase('attaque');
  }

  private newPhase(p: Phase) {
    this.phase = p;
    const r = this.r;
    if (p === 'attaque') this.phaseEnd = this.t + 8 + r() * 10;
    else if (p === 'transition') this.phaseEnd = this.t + 3 + r() * 1.5;
    else this.phaseEnd = this.t + 9 + r() * 4;
    this.retarget();
  }

  private hoopU() { return this.side ? 26.4 : 1.6; }

  private retarget() {
    const r = this.r, hu = this.hoopU(), dir = this.side ? -1 : 1;
    this.players.forEach((p, i) => {
      if (this.phase === 'lancers') { // alignés le long de la raquette, quasi immobiles
        const k = i % 5;
        p.tu = hu + dir * (2 + (k % 3) * 1.2); p.tv = i < 5 ? 5 + k * 0.3 : 10 - k * 0.3;
        if (i === 0) { p.tu = hu + dir * 5.8; p.tv = 7.5; }
      } else if (this.phase === 'attaque') { // demi-terrain : attaquants autour de l'arc, défenseurs entre eux et le panier
        const a = (k: number) => hu + dir * (1 + r() * 7.5) * (k ? 0.75 : 1);
        p.tu = a(p.team); p.tv = 1 + r() * 13;
      } else { // transition : tout le monde court vers l'autre panier ; un ou deux joueurs devant (contre-attaque)
        const far = this.side ? 26.4 : 1.6;
        const ahead = i === 1 || (i === 6 && r() < 0.5);
        p.tu = far + (this.side ? -1 : 1) * (ahead ? 1.5 : 4 + r() * 6); p.tv = 2 + r() * 11;
      }
    });
    this.nextMove = this.t + 1 + this.r() * 1.5;
  }

  step(dt: number) {
    this.t += dt;
    if (this.t >= this.phaseEnd) {
      // Fin d'attaque : faute (lancers francs au même panier) ou changement de possession (contre-attaque)
      if (this.phase === 'attaque') { if (this.r() < 0.2) this.newPhase('lancers'); else { this.side = 1 - this.side; this.newPhase('transition'); } }
      else if (this.phase === 'lancers') { this.side = 1 - this.side; this.newPhase('transition'); }
      else this.newPhase('attaque');
    }
    if (this.phase === 'attaque' && this.t > this.nextMove) this.retarget();
    for (const p of this.players) {
      const du = p.tu - p.u, dv = p.tv - p.v, d = Math.hypot(du, dv), sp = this.phase === 'lancers' ? 0.6 : p.speed;
      if (d > 0.05) { const k = Math.min(1, (sp * dt) / d); p.u += du * k; p.v += dv * k; }
    }
    const h = this.phase === 'lancers' ? this.players[0] : this.players[(Math.floor(this.t / 2.3) % 5) + (this.side ? 0 : 5)];
    this.ball.u += (h.u - this.ball.u) * Math.min(1, dt * 6); this.ball.v += (h.v - this.ball.v) * Math.min(1, dt * 6);
    this.walker.x += this.walker.sp * dt; if (this.walker.x > 1.1) this.walker.x = -0.1;
    this.light = Math.sin(this.t * 0.05) * 6;
  }

  /** Joueurs dans l'image : boîtes (fractions) */
  playerBoxes(): Rect[] {
    return this.players.map((p) => { const q = project(p.u, p.v); const h = 0.075 * q.s, w = h * 0.3; return { x: q.x - w / 2, y: q.y - h, w, h }; });
  }

  shapes(): Shape[] {
    const out: Shape[] = [];
    // Public derrière le terrain (hors zone) : des silhouettes qui se lèvent, s'assoient, applaudissent
    for (const c of this.crowd) { const b = Math.sin(this.t * c.sp + c.ph) * 0.012; out.push({ x: c.x, y: c.y + b, w: 0.012, h: 0.035, lum: c.lum, color: `hsl(${(c.lum * 3) % 360} 35% ${30 + c.lum / 6}%)` }); }
    // Banc devant le terrain (hors zone) et passant
    for (let i = 0; i < 6; i++) out.push({ x: 0.35 + i * 0.05 + Math.sin(this.t * 0.7 + i) * 0.004, y: 0.94, w: 0.03, h: 0.05, lum: 90, color: '#3b3f4a' });
    out.push({ x: this.walker.x, y: 0.93, w: 0.02, h: 0.07, lum: 60, color: '#25303d' });
    // Joueurs (deux équipes, maillots clair et foncé) et ballon
    if (this.referee) { const q = project(14 + Math.sin(this.t * 0.4) * 1.5, 13 + Math.sin(this.t * 0.9) * 0.5); const h = 0.085 * q.s; out.push({ x: q.x - h * 0.15, y: q.y - h, w: h * 0.3, h, lum: 30, color: '#111' }); }
    this.playerBoxes().forEach((b, i) => out.push({ ...b, lum: this.players[i].team ? 225 : 35, color: this.players[i].team ? '#f2f2f2' : '#c8102e' }));
    const bq = project(this.ball.u, this.ball.v); const bs = 0.012 * bq.s;
    out.push({ x: bq.x - bs / 2, y: bq.y - 0.045 * bq.s, w: bs, h: bs * 1.7, lum: 160, color: '#e87722' });
    return out;
  }

  /** Petite image en niveaux de gris (comme celle que voit le module de suivi) */
  lum(W: number, H: number, noise = 4): Float32Array {
    const g = new Float32Array(W * H), r = this.r, L = this.light;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = (y / H < 0.36 ? 55 : 125) + L;
    const box = (s: { x: number; y: number; w: number; h: number }, l: number) => {
      const x0 = Math.max(0, Math.floor(s.x * W)), x1 = Math.min(W - 1, Math.ceil((s.x + s.w) * W)), y0 = Math.max(0, Math.floor(s.y * H)), y1 = Math.min(H - 1, Math.ceil((s.y + s.h) * H));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = l + L;
    };
    for (const s of this.shapes()) box(s, s.lum);
    if (noise) for (let i = 0; i < g.length; i++) g[i] += (r() - 0.5) * 2 * noise;
    return g;
  }

  /** Petite image vue par un téléphone mal tenu dans une salle réelle : décor contrasté (poutres, fenêtres, lignes,
   *  taches de soleil), image qui tremble et « respire » (mise au point, stabilisation), exposition qui varie. */
  lumShaky(W: number, H: number): Float32Array {
    const k = 2, big = this.lum(W * k, H * k, 0), BW = W * k, BH = H * k;
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
      const fx = x / BW, fy = y / BH, i = y * BW + x;
      if (fy < 0.3 && (Math.floor(fx * 24 + fy * 10) % 3 === 0)) big[i] += 70; // poutres du plafond
      if (fy > 0.22 && fy < 0.3 && Math.floor(fx * 8) % 2 === 0) big[i] = 245; // fenêtres
      if (fy > 0.5 && fy < 0.95 && fx > 0.6 && fx < 0.85 && Math.floor((fx + fy * 0.3) * 12) % 2 === 0 && big[i] < 150) big[i] = Math.min(255, big[i] + 90); // soleil
      if (Math.abs(fy - 0.7) < 0.004 || Math.abs(fx - 0.5 - (fy - 0.65) * 0.3) < 0.003) big[i] = 230; // lignes
    }
    const t = this.t, sx = Math.sin(t * 7.3) * 1.2 + Math.sin(t * 1.7) * 2, sy = Math.sin(t * 5.1) * 1.5 + Math.sin(t * 0.9) * 3, sc = 1 + Math.sin(t * 2.3) * 0.008;
    const gain = 1 + Math.sin(t * 0.8) * 0.06, out = new Float32Array(W * H), r = this.r;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = Math.max(0, Math.min(BW - 2, (((x + 0.5) / W - 0.5) / sc + 0.5) * BW + sx)), v = Math.max(0, Math.min(BH - 2, (((y + 0.5) / H - 0.5) / sc + 0.5) * BH + sy));
      const x0 = Math.floor(u), y0 = Math.floor(v), a = u - x0, b = v - y0, j = y0 * BW + x0;
      const val = big[j] * (1 - a) * (1 - b) + big[j + 1] * a * (1 - b) + big[j + BW] * (1 - a) * b + big[j + BW + 1] * a * b;
      out[y * W + x] = Math.min(255, val * gain) + (r() - 0.5) * 8;
    }
    return out;
  }

  /** Dessin en couleur pour l'écran (taille quelconque) */
  draw(ctx: CanvasRenderingContext2D, W: number, H: number) {
    ctx.fillStyle = '#1b1d24'; ctx.fillRect(0, 0, W, H * 0.36);
    ctx.fillStyle = '#c99a5b'; ctx.fillRect(0, H * 0.36, W, H * 0.64);
    const z = SIM_ZONE.map(([x, y]) => [x * W, y * H]);
    ctx.fillStyle = '#d9ab6c'; ctx.beginPath(); z.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, W / 600); ctx.stroke();
    const m0 = project(14, 0), m1 = project(14, 15); ctx.beginPath(); ctx.moveTo(m0.x * W, m0.y * H); ctx.lineTo(m1.x * W, m1.y * H); ctx.stroke();
    for (const u of [1.6, 26.4]) { const q = project(u, 7.5); ctx.fillStyle = '#fff'; ctx.fillRect(q.x * W - W * 0.006, q.y * H - H * 0.17, W * 0.012, H * 0.02); ctx.fillStyle = '#e5322d'; ctx.fillRect(q.x * W - W * 0.008, q.y * H - H * 0.15, W * 0.016, H * 0.006); }
    for (const s of this.shapes()) { ctx.fillStyle = s.color; ctx.fillRect(s.x * W, s.y * H, s.w * W, s.h * H); }
    if (this.light) { ctx.fillStyle = this.light > 0 ? `rgba(255,255,255,${this.light / 120})` : `rgba(0,0,0,${-this.light / 120})`; ctx.fillRect(0, 0, W, H); }
  }
}

/** Part des joueurs (et du ballon) entièrement visibles dans le cadre */
export function coverage(sim: MatchSim, r: Rect): number {
  const boxes = sim.playerBoxes();
  const inside = (b: Rect) => b.x >= r.x - 0.002 && b.x + b.w <= r.x + r.w + 0.002 && b.y >= r.y - 0.002 && b.y + b.h <= r.y + r.h + 0.002;
  const bq = project(sim.ball.u, sim.ball.v);
  const ball = bq.x >= r.x && bq.x <= r.x + r.w ? 1 : 0;
  return (boxes.filter(inside).length + ball * 2) / (boxes.length + 2);
}

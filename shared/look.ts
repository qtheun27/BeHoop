// Rendu « naturel » des images filmées : lumière, couleurs et netteté réglées selon la lumière mesurée dans le passage,
// et volume régulier d'un passage à l'autre. Filtres légers : une seule table de valeurs (lutyuv) + netteté (cas).

/** Mesures d'un passage : luminance (0 noir → 1 blanc) aux centiles 2, 50 et 98 ; teinte des zones claires et presque
 *  neutres (murs, lignes, lampes), écart à 128 ; vivacité moyenne des couleurs (distance à 128) */
export interface LookStats { p2: number; p50: number; p98: number; u: number; v: number; chroma: number }
export interface Look { vf?: string; af?: string }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Réglages tirés des mesures (bornés : jamais d'effet appuyé, même sur une image difficile) */
export function lookParams(s: LookStats) {
  return {
    lo: clamp(s.p2 * 0.55, 0, 0.08), // voile gris retiré
    hi: clamp(s.p98 + 0.05, 0.82, 1), // image terne : blancs remontés
    lift: clamp(0.8 + (0.416 - s.p50) * 3, 0.1, 1.5), // ombres ouvertes, surtout si la salle est sombre
    contrast: 0.07,
    sat: clamp(1.2 - (s.chroma - 14) * 0.01, 1.06, 1.22), // moins si les couleurs sont déjà vives
    du: clamp(-s.u * 0.5, -4, 4), dv: clamp(-s.v * 0.5, -4, 4), // dominante jaune / verte corrigée à moitié
    sharp: s.p50 < 0.25 ? 0.2 : 0.4, // salle sombre : netteté réduite (le grain ressortirait)
  };
}
/** Courbe de lumière (0–1 → 0–1), la même que celle du filtre */
export function lookCurve(s: LookStats, x: number): number {
  const p = lookParams(s), y = clamp((x - p.lo) / (p.hi - p.lo), 0, 1);
  return clamp(y + p.lift * y * (1 - y) ** 3 - p.contrast * Math.sin(2 * Math.PI * y ** 0.8) * y, 0, 1);
}
export function lookFilter(s: LookStats): string {
  const p = lookParams(s), y = `clip(((val-16)/219-${p.lo.toFixed(4)})/${(p.hi - p.lo).toFixed(4)},0,1)`;
  const c = `${y}+${p.lift.toFixed(3)}*${y}*pow(1-${y},3)-${p.contrast}*sin(2*PI*pow(${y},0.8))*${y}`;
  const uv = (d: number) => `clip(128+(val-128)*${p.sat.toFixed(3)}+(${d.toFixed(2)}),16,240)`;
  return `format=yuv420p,lutyuv=y='clip(16+219*(${c}),16,235)':u='${uv(p.du)}':v='${uv(p.dv)}',cas=${p.sharp}:planes=1`;
}
/** Volume ramené vers -18 LUFS (correction bornée ; silence laissé tel quel), avec protection contre la saturation */
export function gainFilter(lufs: number | null): string | undefined {
  if (lufs == null || !Number.isFinite(lufs) || lufs < -50) return undefined;
  const g = clamp(-18 - lufs, -8, 9);
  return Math.abs(g) < 0.5 ? undefined : `volume=${g.toFixed(1)}dB,alimiter=limit=0.9:level=false`;
}
/** Mesures à partir d'images yuv444p (plans Y, U, V à la suite) de w × h points */
export function lookStats(raw: Uint8Array, w: number, h: number): LookStats | null {
  const n = w * h, frames = Math.floor(raw.length / (n * 3));
  if (!frames) return null;
  const hist = new Array(256).fill(0); let ch = 0, un = 0, vn = 0, k = 0;
  for (let f = 0; f < frames; f++) for (let i = 0; i < n; i++) {
    const o = f * n * 3, y = raw[o + i], u = raw[o + n + i] - 128, v = raw[o + 2 * n + i] - 128, m = Math.hypot(u, v);
    hist[y]++; ch += m;
    if (y > 140 && y < 225 && m < 14) { un += u; vn += v; k++; }
  }
  const total = frames * n;
  const pct = (q: number) => { let a = 0; for (let i = 0; i < 256; i++) { a += hist[i]; if (a >= total * q) return clamp((i - 16) / 219, 0, 1); } return 1; };
  // Trop peu de zones claires et neutres : dominante inconnue, couleurs laissées telles quelles
  const ok = k > total * 0.03;
  return { p2: pct(0.02), p50: pct(0.5), p98: pct(0.98), u: ok ? un / k : 0, v: ok ? vn / k : 0, chroma: ch / total };
}

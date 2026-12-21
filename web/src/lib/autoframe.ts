// Cadrage automatique d'un passage recadré en vertical (Moments, Studio) : analyse des images dans le navigateur.
// « Suivre l'action » : zone la plus animée ; « Suivre un joueur » : apparence du joueur touché retrouvée image par image.
// Retourne des points de cadrage { t (s depuis le début du passage), pos (0 gauche → 1 droite) }.
export type Key = { t: number; pos: number };
/** Position du cadre à l'instant t du passage (même calcul que le montage : glissement doux entre deux points) */
export function keyPos(k: Key[], t: number): number {
  if (t <= k[0].t) return k[0].pos;
  for (let i = 0; i < k.length - 1; i++) if (t < k[i + 1].t) { const s = (t - k[i].t) / Math.max(0.05, k[i + 1].t - k[i].t); return k[i].pos + (k[i + 1].pos - k[i].pos) * s * s * (3 - 2 * s); }
  return k[k.length - 1].pos;
}
/** Suivre l'action entre a et b (secondes de la vidéo) ; cropW : largeur du cadre en % de l'image */
export async function followAction(v: HTMLVideoElement, a: number, b: number, cropW: number, onProg: (n: number) => void): Promise<Key[]> {
  const W = 160, H = 90, cw = Math.round((W * cropW) / 100), step = 0.25;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  const seekTo = (tt: number) => new Promise<void>((res) => { let done = false; const on = () => { if (done) return; done = true; v.removeEventListener('seeked', on); res(); }; v.addEventListener('seeked', on); v.currentTime = tt; setTimeout(on, 2000); });
    let prev: Uint8ClampedArray | null = null; const raw: { t: number; c: number | null }[] = [];
    for (let tt = a; tt <= b + 0.01; tt += step) {
      await seekTo(Math.min(tt, b)); g.drawImage(v, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      if (prev) {
        const col = new Float32Array(W); let tot = 0;
        for (let y = Math.floor(H * 0.18); y < H; y++) for (let x = 0; x < W; x++) {
          if (y < H * 0.32 && x > W * 0.72) continue; // logo BeHoop incrusté (coin haut droit)
          const i = (y * W + x) * 4, dv = Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2]);
          if (dv > 60) { col[x]++; tot++; }
        }
        let best = -1, bx = 0, sum = 0;
        for (let x = 0; x < W; x++) { sum += col[x]; if (x >= cw) sum -= col[x - cw]; if (x >= cw - 1 && sum > best) { best = sum; bx = x - cw + 1; } }
        // caméra qui bouge (tout l'écran change) ou presque rien ne bouge : on garde la position précédente
        // cadre centré sur le centre du mouvement de la zone la plus animée (et non collé à son bord)
        let mx = 0, mw = 0; for (let x = bx; x < bx + cw; x++) { mx += x * col[x]; mw += col[x]; }
        const cx = mw ? mx / mw : bx + cw / 2;
        raw.push({ t: Math.min(tt, b) - a, c: tot > W * H * 0.45 || best < 12 ? null : Math.min(1, Math.max(0, (cx - cw / 2) / (W - cw))) });
      }
      prev = d; onProg(Math.round(((tt - a) / Math.max(0.1, b - a)) * 100));
    }
    let last = raw.find((r) => r.c != null)?.c ?? 0.5;
    const filled = raw.map((r) => (last = r.c ?? last));
    // Lissage : fenêtre réduite pour un passage court (sinon le cadre traîne derrière l'action, surtout au début et à la fin)
    const r = Math.max(1, Math.min(5, Math.round(filled.length / 10)));
    const sm = filled.map((_, i) => { const w = filled.slice(Math.max(0, i - r), i + r + 1); return w.reduce((x, y) => x + y, 0) / w.length; });
    // Simplification (Ramer–Douglas–Peucker) : seuls les points qui changent vraiment la trajectoire du cadre
    const pts = raw.map((r, i) => ({ t: Math.round(r.t * 10) / 10, pos: Math.round(sm[i] * 100) / 100 }));
    const keep = new Set([0, pts.length - 1]);
    const rdp = (i0: number, i1: number) => { let m = -1, mi = -1; for (let i = i0 + 1; i < i1; i++) { const f = (pts[i].t - pts[i0].t) / Math.max(0.01, pts[i1].t - pts[i0].t), d = Math.abs(pts[i].pos - (pts[i0].pos + f * (pts[i1].pos - pts[i0].pos))); if (d > m) { m = d; mi = i; } } if (m > 0.1) { keep.add(mi); rdp(i0, mi); rdp(mi, i1); } };
    if (pts.length > 2) rdp(0, pts.length - 1);
    const gap = Math.min(1.5, (b - a) / 4); // passage court : points plus rapprochés permis
    const k: Key[] = pts.filter((_, i) => keep.has(i)).filter((p, i, arr) => i === 0 || i === arr.length - 1 || p.t - arr[i - 1].t >= gap);
  return k;
}
/** Suivre le joueur touché en (px, py) (fractions de l'image) à l'instant affiché */
export async function trackPlayer(v: HTMLVideoElement, a: number, b: number, px: number, py: number, cropW: number, onProg: (n: number) => void): Promise<Key[]> {
  const W = 320, H = 180, bw = 18, bh = 40, R = 26, RY = 12, step = 0.2;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  const seekTo = (tt: number) => new Promise<void>((res) => { let done = false; const on = () => { if (done) return; done = true; v.removeEventListener('seeked', on); res(); }; v.addEventListener('seeked', on); v.currentTime = tt; setTimeout(on, 2000); });
  const grab = async (tt: number) => { await seekTo(tt); g.drawImage(v, 0, 0, W, H); return g.getImageData(0, 0, W, H).data; };
  // signature d'une zone : histogramme teinte/saturation (couleurs) + patch en niveaux de gris (silhouette)
  const sig = (d: Uint8ClampedArray, cx: number, cy: number) => {
    const hist = new Float32Array(52), gray = new Float32Array(bw * bh); let k = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const X = Math.min(W - 1, Math.max(0, Math.round(cx - bw / 2 + x))), Y = Math.min(H - 1, Math.max(0, Math.round(cy - bh / 2 + y))), i = (Y * W + X) * 4;
      const r = d[i], gg = d[i + 1], b2 = d[i + 2], mx = Math.max(r, gg, b2), mn = Math.min(r, gg, b2), sat = mx ? (mx - mn) / mx : 0;
      gray[k++] = 0.3 * r + 0.59 * gg + 0.11 * b2;
      if (sat < 0.2) hist[48 + Math.min(3, Math.floor(mx / 64))]++;
      else { const hh = mx === r ? ((gg - b2) / (mx - mn) + 6) % 6 : mx === gg ? (b2 - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4; hist[Math.min(11, Math.floor(hh * 2)) * 4 + Math.min(3, Math.floor(sat * 4))]++; }
    }
    let sum = 0; for (const h of hist) sum += h; for (let i = 0; i < hist.length; i++) hist[i] /= sum || 1;
    let m = 0; for (const q of gray) m += q; m /= gray.length; let sd = 0; for (let i = 0; i < gray.length; i++) { gray[i] -= m; sd += gray[i] * gray[i]; } sd = Math.sqrt(sd) || 1;
    for (let i = 0; i < gray.length; i++) gray[i] /= sd;
    return { hist, gray };
  };
  const sim = (a: ReturnType<typeof sig>, b2: ReturnType<typeof sig>) => { let bc = 0, nc = 0; for (let i = 0; i < a.hist.length; i++) bc += Math.sqrt(a.hist[i] * b2.hist[i]); for (let i = 0; i < a.gray.length; i++) nc += a.gray[i] * b2.gray[i]; return 0.65 * bc + 0.35 * Math.max(0, nc); };
    const t0 = Math.min(b, Math.max(a, v.currentTime ?? a));
    let ref = sig(await grab(t0), px * W, py * H);
    const out = new Map<number, number>([[Math.round((t0 - a) * 10) / 10, px * W]]);
    const times = [...Array(Math.ceil((b - t0) / step)).keys()].map((i) => t0 + (i + 1) * step).filter((x) => x <= b + 0.01)
      .concat([...Array(Math.ceil((t0 - a) / step)).keys()].map((i) => t0 - (i + 1) * step).filter((x) => x >= a - 0.01));
    const total = times.length; let done = 0;
    for (const dir of [1, -1]) {
      let cx = px * W, cy = py * H, vx = 0, lost = 0, tmpl = ref;
      for (const tt of times.filter((x) => (x - t0) * dir > 0)) {
        const d = await grab(Math.min(b, Math.max(a, tt)));
        let best = -1, bx = cx, by = cy;
        for (let dy = -RY; dy <= RY; dy += 3) for (let dx = -R; dx <= R; dx += 2) {
          const x = cx + vx + dx, y = cy + dy; if (x < bw / 2 || x > W - bw / 2) continue;
          const sc = sim(tmpl, sig(d, x, y)) - 0.004 * Math.hypot(dx, dy);
          if (sc > best) { best = sc; bx = x; by = y; }
        }
        if (best > 0.45) { vx = 0.6 * vx + 0.4 * (bx - cx); cx = bx; cy = by; lost = 0;
          const now = sig(d, cx, cy); for (let i = 0; i < tmpl.hist.length; i++) tmpl.hist[i] = 0.85 * tmpl.hist[i] + 0.15 * now.hist[i]; }
        else { lost++; cx = Math.min(W - bw / 2, Math.max(bw / 2, cx + vx)); vx *= 0.7; } // joueur caché : on garde sa trajectoire
        out.set(Math.round((tt - a) * 10) / 10, cx);
        onProg(Math.round((++done / total) * 100));
      }
      ref = sig(await grab(t0), px * W, py * H);
    }
    const cwp = (W * cropW) / 100;
    const pts = [...out.entries()].sort((p, q) => p[0] - q[0]).map(([tt, x]) => ({ t: tt, pos: Math.min(1, Math.max(0, (x - cwp / 2) / (W - cwp))) }));
    const sm = pts.map((_, i) => { const w = pts.slice(Math.max(0, i - 3), i + 4); return w.reduce((x, y) => x + y.pos, 0) / w.length; });
    const P = pts.map((p, i) => ({ t: p.t, pos: Math.round(sm[i] * 100) / 100 }));
    const keep = new Set([0, P.length - 1]);
    const rdp = (i0: number, i1: number) => { let m = -1, mi = -1; for (let i = i0 + 1; i < i1; i++) { const f = (P[i].t - P[i0].t) / Math.max(0.01, P[i1].t - P[i0].t), dd = Math.abs(P[i].pos - (P[i0].pos + f * (P[i1].pos - P[i0].pos))); if (dd > m) { m = dd; mi = i; } } if (m > 0.06) { keep.add(mi); rdp(i0, mi); rdp(mi, i1); } };
    if (P.length > 2) rdp(0, P.length - 1);
    const k = P.filter((_, i) => keep.has(i)).filter((p, i, arr) => i === 0 || i === arr.length - 1 || p.t - arr[i - 1].t >= 1);
  return k;
}

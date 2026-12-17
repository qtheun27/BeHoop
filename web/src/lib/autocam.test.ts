import { describe, it, expect } from 'vitest';
import { AutoCam, SW, SH, inPoly, zoneMask } from './autocam';
import { MatchSim, SIM_ZONE, coverage } from './autocamSim';

/** Joue un match simulé et renvoie la part moyenne des joueurs dans le cadre et la largeur moyenne du cadre */
function run(opts: { zone: typeof SIM_ZONE | null; srcW: number; quality: 'max' | 'equilibre' | 'serre' }, seconds = 180, seed = 1) {
  const sim = new MatchSim(seed);
  const cam = new AutoCam({ srcW: opts.srcW, srcH: (opts.srcW * 9) / 16, outW: 1920, quality: opts.quality, zone: opts.zone });
  const dt = 1 / 30; let cov = 0, w = 0, n = 0, bad = 0;
  for (let f = 0; f < seconds * 30; f++) {
    sim.step(dt);
    if (f % 3 === 0) cam.detect(sim.lum(SW, SH), 0.1);
    const r = cam.step(dt);
    if (f > 90) { const c = coverage(sim, r); cov += c; w += r.w; n++; if (c < 0.8) bad++; }
  }
  return { cov: cov / n, w: w / n, bad: bad / n, cam };
}

describe('Filmer autonome : suivi du jeu (simulateur)', () => {
  it('terrain délimité, caméra 4K : les joueurs restent dans le cadre', () => {
    const r = run({ zone: SIM_ZONE, srcW: 3840, quality: 'equilibre' });
    expect(r.cov).toBeGreaterThan(0.95);
    expect(r.bad).toBeLessThan(0.02);
  });
  it('sans délimitation, le public fait élargir le cadre ; avec, le cadre est plus serré', () => {
    const sans = run({ zone: null, srcW: 3840, quality: 'equilibre' }), avec = run({ zone: SIM_ZONE, srcW: 3840, quality: 'equilibre' });
    expect(avec.w).toBeLessThan(sans.w - 0.1);
  });
  it('zoom maîtrisé : jamais plus d’agrandissement que la qualité choisie', () => {
    for (const quality of ['max', 'equilibre', 'serre'] as const) {
      const { cam } = run({ zone: SIM_ZONE, srcW: 3840, quality }, 60);
      expect(cam.minW).toBeCloseTo(Math.min(1, 1920 / (3840 * { max: 1, equilibre: 1.25, serre: 1.6 }[quality])), 5);
      expect(cam.cam.w).toBeGreaterThanOrEqual(cam.minW - 1e-9);
    }
  });
  it('caméra 1080p : on ne zoome presque pas (pas de pixels en réserve)', () => {
    const r = run({ zone: SIM_ZONE, srcW: 1920, quality: 'equilibre' }, 60);
    expect(r.w).toBeGreaterThanOrEqual(0.8 - 1e-9);
  });
  it('changement brusque de lumière : pas de saut du cadre', () => {
    const cam = new AutoCam({ srcW: 3840, srcH: 2160, outW: 1920, quality: 'equilibre', zone: SIM_ZONE });
    const a = new Float32Array(SW * SH).fill(100), b = new Float32Array(SW * SH).fill(170);
    cam.detect(a, 0.1); cam.detect(a, 0.1); const before = { ...cam.target };
    cam.detect(b, 0.1);
    expect(cam.target).toEqual(before);
  });
  it('polygone et masque du terrain', () => {
    expect(inPoly(0.5, 0.6, SIM_ZONE)).toBe(true);
    expect(inPoly(0.5, 0.1, SIM_ZONE)).toBe(false);
    const m = zoneMask(SIM_ZONE);
    expect(m[Math.floor(0.1 * SH) * SW + SW / 2]).toBe(0); // public au fond
    expect(m[Math.floor(0.65 * SH) * SW + SW / 2]).toBe(1);
  });
});

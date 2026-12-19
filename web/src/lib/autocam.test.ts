import { describe, it, expect } from 'vitest';
import { AutoCam, SW, SH, inPoly, zoneMask, globalShift, shifted, mainGroup } from './autocam';
import { MatchSim, SIM_ZONE, coverage } from './autocamSim';

/** Joue un match simulé et renvoie la part moyenne des joueurs dans le cadre et la largeur moyenne du cadre */
function run(opts: { zone: typeof SIM_ZONE | null; srcW: number; quality: 'max' | 'equilibre' | 'serre'; hard?: boolean }, seconds = 180, seed = 1) {
  const sim = new MatchSim(seed); sim.referee = !!opts.hard;
  const cam = new AutoCam({ srcW: opts.srcW, srcH: (opts.srcW * 9) / 16, outW: 1920, quality: opts.quality, zone: opts.zone });
  const dt = 1 / 30; let cov = 0, w = 0, n = 0, bad = 0;
  for (let f = 0; f < seconds * 30; f++) {
    sim.step(dt);
    if (f % 3 === 0) cam.detect(opts.hard ? sim.lumShaky(SW, SH) : sim.lum(SW, SH), 0.1);
    const r = cam.step(dt);
    if (f > 90) { const c = coverage(sim, r); cov += c; w += r.w; n++; if (c < 0.8) bad++; }
  }
  return { cov: cov / n, w: w / n, bad: bad / n, cam };
}

describe('Filmer autonome : suivi du jeu (simulateur)', { timeout: 60_000 }, () => {
  it('terrain délimité, caméra 4K : les joueurs restent dans le cadre', () => {
    const r = run({ zone: SIM_ZONE, srcW: 3840, quality: 'equilibre' });
    expect(r.cov).toBeGreaterThan(0.95);
    expect(r.bad).toBeLessThan(0.02);
  });
  it('le public derrière le terrain ne tire pas le cadre ; la délimitation ne fait jamais pire', () => {
    const sans = run({ zone: null, srcW: 3840, quality: 'equilibre' }), avec = run({ zone: SIM_ZONE, srcW: 3840, quality: 'equilibre' });
    expect(sans.cov).toBeGreaterThan(0.95);
    expect(sans.w).toBeLessThan(0.65);
    expect(avec.w).toBeLessThanOrEqual(sans.w + 0.02);
  });
  it('salle réelle : téléphone qui tremble un peu, soleil, exposition qui varie, adulte debout sur le terrain', () => {
    for (const seed of [1, 2]) {
      const r = run({ zone: SIM_ZONE, srcW: 3840, quality: 'equilibre', hard: true }, 120, seed);
      expect(r.cov).toBeGreaterThan(0.95);
      expect(r.w).toBeLessThan(0.6); // avant la correction : 0,81 (presque toute la salle)
    }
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
  it('décalage d’ensemble de l’image retrouvé', () => {
    const a = new Float32Array(SW * SH); for (let i = 0; i < a.length; i++) a[i] = ((i % SW) * 7 + Math.floor(i / SW) * 13) % 97 * 2.5;
    expect(globalShift(shifted(a, 2, -1), a)).toEqual([2, -1]);
    expect(globalShift(a, a)).toEqual([0, 0]);
  });
  it('groupe principal : une personne isolée ne compte pas, deux groupes importants oui', () => {
    const h = new Float32Array(SW);
    for (let x = 20; x < 60; x++) h[x] = 3; // joueurs
    for (let x = 140; x < 146; x++) h[x] = 3; // adulte isolé
    const [L, R] = mainGroup(h);
    expect(L).toBeLessThanOrEqual(20); expect(R).toBeGreaterThanOrEqual(59); expect(R).toBeLessThan(140);
    for (let x = 120; x < 150; x++) h[x] = 3; // deuxième groupe (contre-attaque)
    expect(mainGroup(h)[1]).toBeGreaterThanOrEqual(149);
  });
});

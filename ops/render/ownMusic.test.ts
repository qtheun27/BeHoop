import { expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { mixOwn, OWN, ownParts, ownPlan } from '../../shared/ownMusic';
import { SFX, type Block } from '../../shared/studio';
import { ownBank } from './ownWav';

const clip = (len: number, o: object = {}) => ({ k: 'clip', v: 'v', s: 0, e: len, ...o }) as Block;
it('chaque bruitage et chaque style a son fichier', () => { for (const s of SFX) expect(existsSync(join('web/public/sfx', `${s.id}.m4a`)), s.id).toBe(true); });
it.each(OWN.map((o) => [o.id, o] as const))('%s : explosion sur l’action, coup final sur la carte de fin, jamais de trou', (_, o) => {
  const R = 48000, items = [clip(6), clip(5), clip(7, { hit: 3 }), clip(6)], p = ownPlan(o.id, items, () => 1, true), bank = ownBank(o.file), [y] = mixOwn(p, bank, R);
  expect(p.main).toBe(14); expect(y.length).toBe(Math.round(p.total * R));
  const rms = (a: number, b: number) => { let s = 0; const i = Math.round(a * R), j = Math.round(b * R); for (let k = i; k < j; k++) s += y[k] * y[k]; return Math.sqrt(s / (j - i)); };
  // Silence juste avant l'explosion, puis attaque nette à la milliseconde près
  expect(rms(14, 14.1)).toBeGreaterThan(2 * rms(13.97, 13.995));
  let on = 0; for (let k = Math.round(13.97 * R); k < 14.1 * R; k++) if (Math.abs(y[k]) > 0.35) { on = k / R; break; } expect(Math.abs(on - 14)).toBeLessThan(0.02);
  expect(rms(p.end!, p.end! + 0.1)).toBeGreaterThan(0.15); expect(p.end!).toBeGreaterThan(p.total - 3.6);
  for (let t = 0.2; t < p.end! + 0.5; t += 0.5) expect(rms(t, t + 0.5), `${t}`).toBeGreaterThan(0.004);
});
it('long montage : plusieurs explosions, morceaux bout à bout', () => {
  for (const o of OWN) for (const n of [1, 2, 4, 9, 25, 30]) for (const L of [1, 3, 5.7]) { if (n * L > 178) continue;
    const p = ownPlan(o.id, Array.from({ length: n }, () => clip(L)), () => 1, true), l = ownParts(p).filter((x) => x.t !== p.end);
    expect(l[0].t).toBe(0); for (let i = 1; i < l.length; i++) expect(l[i].t).toBeCloseTo(l[i - 1].t + l[i - 1].len, 2);
    expect(l.at(-1)!.t + l.at(-1)!.len).toBeCloseTo(p.end ?? p.total, 2); if (n * L > 120) expect(p.hits.length).toBeGreaterThan(1); }
});

import { describe, it, expect } from 'vitest';
import { cleanPlane, makePlane } from './unlogo';
describe('logo incrusté retiré', () => {
  it('retrouve l’image sous un bord transparent et prolonge le décor sous un trait opaque', () => {
    const w = 40, h = 30, a = new Float32Array(w * h), l = new Uint8Array(w * h).fill(235);
    for (let y = 8; y < 22; y++) { a[y * w + 19] = 0.3; a[y * w + 20] = 1; a[y * w + 21] = 0.3; }
    const img = Uint8Array.from({ length: w * h }, (_, i) => (Math.floor(i / w) % 10 < 5 ? 60 : 120)); // décor : bandes horizontales
    const s = Uint8Array.from(img, (v, i) => Math.round(a[i] * l[i] + (1 - a[i]) * v));
    cleanPlane(makePlane(w, h, a, l), s);
    let worst = 0; s.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - img[i])); });
    expect(worst).toBeLessThan(12);
  });
});

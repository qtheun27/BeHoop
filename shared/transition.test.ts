import { describe, expect, it } from 'vitest';
import { TRANSITIONS } from './studio';
import { TR_CELLS, trLook } from './transition';

describe('transitions du Studio', () => {
  it('chacune a son propre effet : aucune ne retombe sur le fondu', () => {
    const at = (id: (typeof TRANSITIONS)[number]['id']) => TR_CELLS[id] + JSON.stringify([0.2, 0.4, 0.6, 0.8].map((p) => trLook(id, p)));
    const l = TRANSITIONS.filter((x) => !['cut', 'wave', 'fadewhite'].includes(x.id)).map((x) => at(x.id)); // flash blanc : le fondu au noir, en blanc
    expect(new Set(l).size).toBe(l.length);
  });
  it('avant : l’image suivante est cachée ; après : plus aucun style', () => { for (const x of TRANSITIONS) { expect(trLook(x.id, 0)).toEqual({ b: { opacity: 0 } }); expect(trLook(x.id, 1)).toEqual({}); } });
});

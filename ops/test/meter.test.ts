import { describe, it, expect } from 'vitest';
import { meterState, type Phase } from '../render/meter';

const o: Phase = { phase: 'norm', label: 'Préparation des vidéos', lo: 5, hi: 55, secs: 1000, count: 4 };
describe('avancement commun à plusieurs machines', () => {
  it('avance pendant un morceau, sans attendre sa fin ; chaque machine n’écrit que sa case', () => {
    expect(meterState({ status: 'queued', progress: 0 }, o, 'r', 0, 0, 0)).toMatchObject({ status: 'running', progress: 5, step: 'Préparation des vidéos (0/4)' });
    const b = meterState({ status: 'running', progress: 5, meter: { r_norm: { 0: [300, 1], 1: [20, 0] } } }, o, 'r', 1, 100, 0);
    expect(b).toEqual({ status: 'running', progress: 25, step: 'Préparation des vidéos (1/4)', meter: { r_norm: { 1: [100, 0] } } });
  });
  it('ne recule pas et ne dépasse pas la fin de l’étape', () => {
    expect(meterState({ status: 'running', progress: 30 }, o, 'r', 0, 10, 0).progress).toBe(30);
    expect(meterState({ status: 'running', progress: 30 }, o, 'r', 0, 5000, 9)).toMatchObject({ progress: 55, step: 'Préparation des vidéos (4/4)' });
  });
  it('oublie les mesures d’un rendu précédent et de l’étape d’avant', () => {
    const meter = { r_norm: { 0: [1000, 4] as [number, number] } };
    expect(meterState({ status: 'queued', progress: 0, meter }, o, 'r2', 1, 0, 0).progress).toBe(5);
    expect(meterState({ status: 'running', progress: 55, meter }, { ...o, phase: 'parts', label: 'Assemblage', lo: 55, hi: 82 }, 'r', 2, 500, 1)).toMatchObject({ progress: 69, step: 'Assemblage (1/4)' });
  });
});

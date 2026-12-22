import { expect, it } from 'vitest';
import { rendering } from './bestof';

it('rendu en cours, sauf s’il est perdu depuis plus d’une heure', () => {
  const now = 1e12;
  expect(rendering({ status: 'queued', queuedAt: now - 60e3 }, now)).toBe(true); expect(rendering({ status: 'running', queuedAt: { toMillis: () => now - 3700e3 } }, now)).toBe(false);
  expect(rendering({ status: 'queued' }, now)).toBe(true); expect(rendering({ status: 'error', queuedAt: now }, now)).toBe(false);
});

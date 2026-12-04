import { describe, expect, it } from 'vitest';
import { aiModel, aiCallCost } from './aiModels';
import { aiCostUsd } from './usage';

describe('modèles IA', () => {
  it('modèle par usage : choix valide, sinon défaut', () => {
    expect(aiModel('stats', null)).toBe('claude-sonnet-5-5');
    expect(aiModel('score', { score: 'claude-opus-5-5' })).toBe('claude-opus-5-5');
    expect(aiModel('score', { score: 'gpt-x' })).toBe('claude-haiku-5-5');
  });
  it('coût d’un appel selon le prix du modèle', () => {
    expect(aiCallCost('claude-sonnet-5-5', { input_tokens: 1_000_000, output_tokens: 100_000 })).toBeCloseTo(3);
    expect(aiCallCost('claude-haiku-5-5', { input_tokens: 2000, cache_read_input_tokens: 0, output_tokens: 10 })).toBeCloseTo(0.000205);
  });
  it('coût du mois : appels chiffrés + anciens jetons au prix Haiku', () => {
    expect(aiCostUsd({ inputTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(0.1);
    expect(aiCostUsd({ inputTokens: 2_000_000, outputTokens: 0, costUsd: 2, pricedIn: 1_000_000, pricedOut: 0 })).toBeCloseTo(2.1);
  });
});

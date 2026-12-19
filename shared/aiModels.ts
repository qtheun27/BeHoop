// IA (API Claude d'Anthropic) : modèles proposés dans la console admin, prix et usages de l'appli.
// Prix en dollars par million de jetons (entrée / sortie), relevés dans la documentation Anthropic (décembre 2026).
export interface AiModel { id: string; name: string; note: string; input: number; output: number }
export const AI_MODELS: AiModel[] = [
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: 'rapide, le moins cher', input: 0.10, output: 0.50 },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', note: 'équilibré', input: 2, output: 10 },
  { id: 'claude-opus-5-5', name: 'Opus 5.5', note: 'plus précis, plus cher', input: 4, output: 20 },
  { id: 'claude-fable-5-2', name: 'Fable 5.2', note: 'le plus capable, le plus cher', input: 8, output: 40 },
];
/** Usages de l'IA dans l'appli et modèle par défaut */
export const AI_USES = {
  score: { label: 'Lecture du score (photo du tableau d’affichage)', def: 'claude-haiku-5-5' },
  stats: { label: 'Lecture des feuilles de match et de stats (photo, PDF, tableur…)', def: 'claude-sonnet-5-5' },
  assist: { label: 'Assist : assistant club, coach et Hoop Camp', def: 'claude-haiku-5-5' },
  moments: { label: 'Lecture des tableaux de temps (Créer plusieurs Moments)', def: 'claude-sonnet-5-5' },
} as const;
export type AiUse = keyof typeof AI_USES;

export const aiModel = (use: AiUse, chosen?: Record<string, unknown> | null) => {
  const m = chosen?.[use];
  return typeof m === 'string' && AI_MODELS.some((x) => x.id === m) ? m : AI_USES[use].def;
};
/** Coût d'un appel (dollars) d'après les jetons renvoyés par l'API */
export function aiCallCost(model: string, u: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } | null | undefined) {
  const p = AI_MODELS.find((x) => x.id === model) ?? AI_MODELS[0];
  const inTok = (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0);
  return (inTok * p.input + (u?.output_tokens ?? 0) * p.output) / 1e6;
}

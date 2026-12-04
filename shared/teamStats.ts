// Bilan d'une équipe par match, calculé par le serveur à partir des lignes des joueurs (statLines) : aucun nom, seulement
// les totaux de l'équipe. Gardé dans teamStats/{équipe}.games ; les membres le voient si le coach active « Stats équipe ».
export const LINE_KEYS = ['pts', 'm2', 'a2', 'm3', 'a3', 'm1', 'a1', 'ro', 'rd', 'r', 'pd', 'in', 'bp', 'ct', 'f'] as const;
export type TLine = Record<(typeof LINE_KEYS)[number], number>;
/** g : match ; d : date ; o : adversaire ; f : amical / tournoi ; s : tirs ratés connus (pourcentages fiables) */
export interface TeamGame { g: number; d: string; o: string; f?: true; s: boolean; l: TLine }

const zero = (): TLine => Object.fromEntries(LINE_KEYS.map((k) => [k, 0])) as TLine;
/** Tentatives cohérentes (réussis ≤ tentés) : sinon les tirs ratés n'ont pas été notés */
const shotsOk = (l: Partial<TLine>) => (l.a2 ?? 0) >= (l.m2 ?? 0) && (l.a3 ?? 0) >= (l.m3 ?? 0) && (l.a1 ?? 0) >= (l.m1 ?? 0);

export function teamStatsOf(lines: { gameId: number; date?: string; opp?: string; friendly?: boolean; line?: Partial<TLine> }[]): TeamGame[] {
  const by = new Map<number, TeamGame & { ok: boolean }>();
  for (const x of lines) {
    if (typeof x.gameId !== 'number' || !x.line) continue;
    const cur = by.get(x.gameId) ?? { g: x.gameId, d: String(x.date ?? ''), o: String(x.opp ?? '').slice(0, 80), ...(x.friendly ? { f: true as const } : {}), s: false, l: zero(), ok: true };
    for (const k of LINE_KEYS) cur.l[k] += Math.max(0, Number(x.line[k]) || 0);
    cur.ok &&= shotsOk(x.line);
    by.set(x.gameId, cur);
  }
  return [...by.values()].map(({ ok, ...g }) => ({ ...g, s: ok && g.l.a1 + g.l.a2 + g.l.a3 > 0 }))
    .sort((a, b) => b.d.localeCompare(a.d) || b.g - a.g);
}

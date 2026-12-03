// Feuille de stats (tablette) : un document par match et par équipe, lisible par le staff de l'équipe et la personne qui la tient.
// liveStats/{gameId}_{teamId} ; effectif réutilisé d'un match à l'autre : teamRosters/{teamId}.

/** Actions notées : tirs (réussi « + » / raté « - »), rebonds offensifs/défensifs, passes décisives, interceptions, balles perdues, contres, fautes */
export const KINDS = ['2+', '2-', '3+', '3-', '1+', '1-', 'ro', 'rd', 'pd', 'in', 'bp', 'ct', 'f'] as const;
export type Kind = (typeof KINDS)[number];
export const POINTS: Partial<Record<Kind, number>> = { '2+': 2, '3+': 3, '1+': 1 };

/** uids : comptes du joueur ou de ses parents (voient ses lignes) ; pid : fiche joueur de l'Espace Club */
export interface RosterPlayer { k: string; n: string; name: string; uids?: string[]; pid?: string }
/** p : clé du joueur (k), '' = équipe ; q : quart-temps (5 et plus = prolongation) ; t : horodatage */
export interface StatEvent { p: string; k: Kind; q: number; t: number }
export interface LiveStats {
  gameId: number; teamId: number; roster: RosterPlayer[]; ev: StatEvent[]; q: number;
  keeper: string; keeperName: string; status: 'live' | 'final'; updatedAt?: unknown; date?: string; opp?: string; serie?: number;
}
/** Ligne d'un joueur pour un match, lisible par lui / ses parents : statLines/{match}_{équipe}_{clé} */
export interface StatLine { gameId: number; teamId: number; k: string; n: string; name: string; uids: string[]; line: Line; date: string; opp: string; pid?: string; serie?: number }

export interface Line { pts: number; m2: number; a2: number; m3: number; a3: number; m1: number; a1: number; ro: number; rd: number; pd: number; in: number; bp: number; ct: number; f: number }
export const emptyLine = (): Line => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, m1: 0, a1: 0, ro: 0, rd: 0, pd: 0, in: 0, bp: 0, ct: 0, f: 0 });

export function addTo(l: Line, k: Kind) {
  switch (k) {
    case '2+': l.m2++; l.a2++; l.pts += 2; break;
    case '2-': l.a2++; break;
    case '3+': l.m3++; l.a3++; l.pts += 3; break;
    case '3-': l.a3++; break;
    case '1+': l.m1++; l.a1++; l.pts += 1; break;
    case '1-': l.a1++; break;
    default: l[k]++;
  }
}

/** Fiche par joueur (clé '' = actions d'équipe) et total, éventuellement limitées à un quart-temps */
export function boxScore(ev: StatEvent[], q?: number) {
  const by = new Map<string, Line>(), tot = emptyLine();
  for (const e of ev) {
    if (q && e.q !== q) continue;
    if (!by.has(e.p)) by.set(e.p, emptyLine());
    addTo(by.get(e.p)!, e.k); addTo(tot, e.k);
  }
  return { by, tot };
}

export const points = (ev: StatEvent[]) => ev.reduce((s, e) => s + (POINTS[e.k] ?? 0), 0);
export const fouls = (ev: StatEvent[], p: string) => ev.filter((e) => e.p === p && e.k === 'f').length;
/** Fautes d'équipe du quart-temps en cours (pénalité à partir de la 5e) */
export const teamFouls = (ev: StatEvent[], q: number) => ev.filter((e) => e.k === 'f' && e.q === q).length;
export const pct = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)} %` : '–');

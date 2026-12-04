// Import de la feuille de match officielle (lue sur photo) : interprétation des colonnes, choix de l'équipe, fusion avec l'effectif.
// Fonctions pures (testées dans statsImport.test.ts) ; l'écran laisse toujours la personne vérifier et corriger avant d'enregistrer.

export interface RawPlayer { n?: unknown; first?: unknown; starter?: unknown; pts?: unknown; c1?: unknown; c2?: unknown; c3?: unknown; fouls?: unknown }
export interface RawTeam { name?: unknown; score?: unknown; quarters?: unknown; players?: unknown }
/** Ligne à vérifier : lancers francs réussis, paniers à 2 et à 3 réussis, fautes */
export interface ImportRow { n: string; first: string; starter: boolean; pts: number | null; ft: number; m2: number; m3: number; f: number; ok: boolean }
export interface ImportTeam { name: string; score: number | null; quarters: number[]; rows: ImportRow[] }

const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
/** Prénom seulement : premier mot, initiale en majuscule (pas de nom de famille gardé) */
export const firstName = (v: unknown) => { const w = str(v, 40).split(/\s+/)[0] ?? ''; return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''; };

/** Colonnes +1 / +2 / +3 : nombres de paniers (feuille papier) ou points (feuille numérique AWBB : +2 = 4 → deux paniers).
 *  On garde l'interprétation qui retombe sur le total de points du joueur ; sinon la plus proche, signalée à vérifier. */
export function interpret(pts: number | null, c1: number, c2: number, c3: number) {
  const counts = { ft: c1, m2: c2, m3: c3 };
  const pointsOk = c2 % 2 === 0 && c3 % 3 === 0;
  const asPoints = pointsOk ? { ft: c1, m2: c2 / 2, m3: c3 / 3 } : null;
  const total = (x: { ft: number; m2: number; m3: number }) => x.ft + 2 * x.m2 + 3 * x.m3;
  if (pts === null) return { ...(asPoints && (c2 || c3) ? asPoints : counts), ok: false };
  if (asPoints && total(asPoints) === pts && (c2 || c3)) return { ...asPoints, ok: true };
  if (total(counts) === pts) return { ...counts, ok: true };
  if (asPoints && total(asPoints) === pts) return { ...asPoints, ok: true };
  const best = asPoints && Math.abs(total(asPoints) - pts) < Math.abs(total(counts) - pts) ? asPoints : counts;
  return { ...best, ok: false };
}

export function cleanTeams(raw: { teams?: unknown } | null): ImportTeam[] {
  const teams = Array.isArray(raw?.teams) ? (raw!.teams as RawTeam[]) : [];
  return teams.slice(0, 2).map((tm) => ({
    name: str(tm?.name, 80),
    score: int(tm?.score),
    quarters: (Array.isArray(tm?.quarters) ? tm.quarters : []).map(int).filter((x): x is number => x !== null).slice(0, 8),
    rows: (Array.isArray(tm?.players) ? (tm.players as RawPlayer[]) : []).slice(0, 30).map((p) => {
      const pts = int(p?.pts), r = interpret(pts, int(p?.c1) ?? 0, int(p?.c2) ?? 0, int(p?.c3) ?? 0);
      return { n: str(p?.n, 3), first: firstName(p?.first), starter: p?.starter === true, pts, ft: r.ft, m2: r.m2, m3: r.m3, f: Math.min(int(p?.fouls) ?? 0, 6), ok: r.ok };
    }).filter((r) => r.n || r.first),
  }));
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['bc', 'rbc', 'basket', 'basketball', 'royal', 'club', 'de', 'du', 'la', 'le', 'les', 'et', 'a', 'b', 'c', 'd']);
/** Ressemblance entre deux noms d'équipe (mots en commun, sans les mots trop courants) */
export function nameScore(a: string, b: string) {
  const wa = new Set(norm(a).split(' ').filter((w) => w.length > 1 && !STOP.has(w))), wb = norm(b).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
  return wb.filter((w) => wa.has(w)).length;
}
/** Index de notre équipe sur la feuille (nom le plus proche du nôtre, départagé par celui de l'adversaire) */
export function pickTeam(teams: ImportTeam[], us: string, them: string) {
  if (teams.length < 2) return 0;
  const sc = teams.map((tm) => nameScore(tm.name, us) - nameScore(tm.name, them));
  return sc[1] > sc[0] ? 1 : 0;
}

export const rowPoints = (r: Pick<ImportRow, 'ft' | 'm2' | 'm3'>) => r.ft + 2 * r.m2 + 3 * r.m3;

/** Effectif : joueurs existants retrouvés par numéro (puis prénom) — gardent leur clé, leurs comptes reliés et leur fiche club */
export function mergeRoster<P extends { k: string; n: string; name: string }>(roster: P[], rows: ImportRow[], newKey: (i: number) => string) {
  const out = [...roster], keys: string[] = [];
  rows.forEach((r, i) => {
    const hit = out.find((p) => r.n && p.n === r.n) ?? out.find((p) => r.first && !r.n && norm(p.name) === norm(r.first));
    if (hit) { if (!hit.name && r.first) Object.assign(hit, { name: r.first }); keys.push(hit.k); return; }
    const k = newKey(i); out.push({ k, n: r.n, name: r.first } as P); keys.push(k);
  });
  return { roster: out, keys };
}

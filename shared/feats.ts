// Exploits d'un joueur sur un match, à partir de sa ligne de stats : double-double, triple-double, etc.
// Catégories comptées pour les « doubles » (comme en NBA / FIBA) : points, rebonds, passes décisives, interceptions, contres.
export interface FeatLine { pts: number; ro: number; rd: number; r?: number; pd: number; in: number; ct: number; m1: number; a1: number; m2: number; a2: number; m3: number; a3: number; bp?: number }
/** k : identifiant ; label : texte (français, traduit à l'affichage) ; big : exploit majeur (mis en avant) */
export interface Feat { k: string; label: string; big?: true }

const reb = (l: FeatLine) => l.ro + l.rd + (l.r ?? 0);
const cats = (l: FeatLine) => [l.pts, reb(l), l.pd, l.in, l.ct];

/** known : tirs ratés notés (sinon pas d'« adresse parfaite », les tentatives sont inconnues) */
export function featsOf(l: FeatLine, known: boolean): Feat[] {
  const out: Feat[] = [];
  const ten = cats(l).filter((v) => v >= 10).length;
  if (ten >= 5) out.push({ k: 'qd5', label: 'Quintuple-double', big: true });
  else if (ten === 4) out.push({ k: 'qd4', label: 'Quadruple-double', big: true });
  else if (ten === 3) out.push({ k: 'td', label: 'Triple-double', big: true });
  else if (ten === 2) out.push({ k: 'dd', label: 'Double-double', big: true });
  // 5x5 : au moins 5 dans chacune des cinq catégories
  if (cats(l).every((v) => v >= 5)) out.push({ k: 'x5', label: '5x5', big: true });
  if (l.pts >= 40) out.push({ k: 'p40', label: '40 points' });
  else if (l.pts >= 30) out.push({ k: 'p30', label: '30 points' });
  else if (l.pts >= 20) out.push({ k: 'p20', label: '20 points' });
  if (l.m3 >= 3) out.push({ k: 't3', label: '{n} paniers à 3 pts' });
  if (l.in >= 5) out.push({ k: 'in5', label: '{n} interceptions' });
  if (l.ct >= 5) out.push({ k: 'ct5', label: '{n} contres' });
  // Adresse parfaite : au moins 5 tirs tentés (lancers francs compris), tous réussis
  const a = l.a1 + l.a2 + l.a3;
  if (known && a >= 5 && l.m1 === l.a1 && l.m2 === l.a2 && l.m3 === l.a3) out.push({ k: 'perfect', label: '100 % au tir' });
  return out;
}
/** Valeur à afficher dans le libellé ({n}) */
export const featN = (f: Feat, l: FeatLine) => (f.k === 't3' ? l.m3 : f.k === 'in5' ? l.in : f.k === 'ct5' ? l.ct : 0);

/** Exploits majeurs de la saison, comptés : { 'Double-double': 3, … } dans l'ordre du plus rare */
const ORDER = ['qd5', 'qd4', 'td', 'dd', 'x5'];
export function seasonFeats(games: { l: FeatLine; known: boolean }[]): { k: string; label: string; n: number }[] {
  const m = new Map<string, { k: string; label: string; n: number }>();
  for (const g of games) for (const f of featsOf(g.l, g.known)) if (f.big) { const c = m.get(f.k) ?? { k: f.k, label: f.label, n: 0 }; c.n++; m.set(f.k, c); }
  return [...m.values()].sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
}

/** Records personnels de la saison : match où le joueur a fait mieux que dans tous ses matchs précédents (au moins 2 avant,
 *  et un minimum pour que ce soit parlant : 6 points, 5 rebonds, 3 passes, 3 interceptions — mêmes seuils que les constats du match). */
const REC: { k: 'pts' | 'reb' | 'pd' | 'in'; min: number; label: string }[] = [
  { k: 'pts', min: 6, label: 'Record perso : {n} pts' }, { k: 'reb', min: 5, label: 'Record perso : {n} rebonds' },
  { k: 'pd', min: 3, label: 'Record perso : {n} passes' }, { k: 'in', min: 3, label: 'Record perso : {n} interceptions' }];
export interface Rec { k: string; label: string; n: number }
export function recordsOf<G extends { date?: string; line: FeatLine }>(games: G[]): Map<G, Rec[]> {
  const v = (l: FeatLine, k: (typeof REC)[number]['k']) => (k === 'reb' ? reb(l) : l[k]);
  const sorted = [...games].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')), out = new Map<G, Rec[]>();
  sorted.forEach((g, i) => {
    if (i < 2) return;
    const recs = REC.filter((r) => { const c = v(g.line, r.k); return c >= r.min && sorted.slice(0, i).every((p) => v(p.line, r.k) < c); })
      .map((r) => ({ k: `rec_${r.k}`, label: r.label, n: v(g.line, r.k) }));
    if (recs.length) out.set(g, recs);
  });
  return out;
}

// Noms des joueurs : prénom seul tant qu'il est unique dans l'équipe ; deux prénoms identiques → initiale du nom (« Hugo D. ») ;
// mêmes initiales → lettres suivantes (« Hugo Du. », « Hugo Da. »). Et retrouver la fiche d'un joueur à partir du nom écrit
// sur une feuille de stats. Fonctions pures (testées dans names.test.ts), utilisées par l'appli et par le worker.

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : '');

export interface Person { prenom: string; nom?: string }

/** Libellé court et unique de chaque personne de la liste (même ordre) */
export function shortNames(list: Person[]): string[] {
  const first = list.map((p) => (p.prenom ?? '').trim());
  const last = list.map((p) => (p.nom ?? '').trim());
  return list.map((_, i) => {
    const same = list.map((_, j) => j).filter((j) => j !== i && norm(first[j]) === norm(first[i]));
    if (!same.length || !last[i]) return first[i];
    // Assez de lettres du nom pour se distinguer de chaque homonyme
    const ln = norm(last[i]).replace(/ /g, '');
    for (let k = 1; k <= ln.length; k++) {
      if (same.every((j) => !norm(last[j]).replace(/ /g, '').startsWith(ln.slice(0, k)))) return `${first[i]} ${cap(last[i].replace(/\s+/g, '').slice(0, k))}${k < ln.length ? '.' : ''}`;
    }
    return `${first[i]} ${last[i]}`;
  });
}

/** Nom écrit (« Hugo », « Hugo D. », « Hugo Dupont ») → prénom et début du nom */
export function splitName(label: string) {
  const w = norm(label).split(' ').filter(Boolean);
  return { first: w[0] ?? '', last: w.slice(1).join('') };
}

/** Fiche correspondant à un nom de feuille : 'ambiguous' si plusieurs fiches possibles (le coach choisit), null si aucune */
export function matchPerson<P extends Person>(label: string, cards: P[]): P | 'ambiguous' | null {
  const { first, last } = splitName(label);
  if (!first) return null;
  // Prénom identique (prénom composé : premier mot)
  let c = cards.filter((p) => splitName(p.prenom).first === first);
  if (!c.length) return null;
  if (last) {
    // Début du nom dans un sens ou dans l'autre : « Hugo D. » ↔ fiche Dupont, « Hugo Dupont » ↔ fiche « Hugo D. » créée depuis une feuille
    const pre = (a: string) => !!a && (a.startsWith(last) || last.startsWith(a));
    const byLast = c.filter((p) => pre(norm(`${splitName(p.prenom).last}${p.nom ?? ''}`).replace(/ /g, '')) || pre(norm(p.nom ?? '').replace(/ /g, '')));
    // Nom donné sur la feuille mais aucune fiche avec ce nom : fiche sans nom au même prénom, si elle est seule
    if (byLast.length) c = byLast;
    else { const noLast = c.filter((p) => !norm(p.nom ?? '')); if (noLast.length === 1) return noLast[0]; return c.length === 1 && !norm(c[0].nom ?? '') ? c[0] : null; }
  }
  return c.length === 1 ? c[0] : 'ambiguous';
}

/** Nom gardé sur une feuille importée : prénom, et début du nom seulement s'il faut départager deux prénoms identiques */
export function sheetLabels(rows: { first: string; last?: string }[]): string[] {
  return shortNames(rows.map((r) => ({ prenom: r.first, nom: r.last ?? '' })));
}

// Exploits d'un joueur (double-double, triple-double, 20 points…) : pastilles sur les matchs, bilan de la saison sur la carte.
import { t } from '../lib/i18n';
import { featsOf, featN, seasonFeats, recordsOf, type FeatLine, type Rec } from '../../../shared/feats';
// records perso d'une liste de matchs, calculés une fois par liste
const cache = new WeakMap<object[], Map<object, Rec[]>>();
export function recsFor<G extends { date?: string; line: FeatLine }>(games: G[], g: G): Rec[] | undefined {
  let m = cache.get(games); if (!m) { m = recordsOf(games) as Map<object, Rec[]>; cache.set(games, m); }
  return m.get(g);
}

// libellés (clé de traduction = texte français)
const L: { k: string; label: string }[] = [{ k: 'qd5', label: 'Quintuple-double' }, { k: 'qd4', label: 'Quadruple-double' }, { k: 'td', label: 'Triple-double' }, { k: 'dd', label: 'Double-double' },
  { k: 'x5', label: '5x5' }, { k: 'p40', label: '40 points' }, { k: 'p30', label: '30 points' }, { k: 'p20', label: '20 points' }, { k: 't3', label: '{n} paniers à 3 pts' },
  { k: 'in5', label: '{n} interceptions' }, { k: 'ct5', label: '{n} contres' }, { k: 'perfect', label: '100 % au tir' },
  { k: 'rec_pts', label: 'Record perso : {n} pts' }, { k: 'rec_reb', label: 'Record perso : {n} rebonds' }, { k: 'rec_pd', label: 'Record perso : {n} passes' }, { k: 'rec_in', label: 'Record perso : {n} interceptions' }];
const label = (k: string, n = 0) => t(L.find((x) => x.k === k)?.label ?? k, { n });
const TIP = { label: 'Au moins 10 dans deux catégories (double-double), trois (triple-double)… parmi points, rebonds, passes décisives, interceptions, contres. 5x5 : au moins 5 dans chacune.' };

/** Pastilles d'un match ; big : seulement les exploits majeurs (double-double et plus, 5x5) */
export function FeatChips({ l, known, big, recs }: { l: FeatLine; known: boolean; big?: boolean; /** records perso de ce match (recordsOf) */ recs?: Rec[] }) {
  const f = featsOf(l, known).filter((x) => !big || x.big);
  if (!f.length && !recs?.length) return null;
  return <span className="feats">{recs?.map((r) => <span key={r.k} className="feat rec" title={t('Son meilleur total de la saison jusqu’ici')}>{label(r.k, r.n)}</span>)}{f.map((x) => <span key={x.k} className={`feat${x.big ? ' big' : ''}`} title={x.big ? t(TIP.label) : undefined}>{label(x.k, featN(x, l))}</span>)}</span>;
}
/** Bilan de la saison : « Double-double ×3 · Triple-double ×1 » */
export function SeasonFeats({ games }: { games: { line: FeatLine; eff?: number }[] }) {
  const f = seasonFeats(games.map((g) => ({ l: g.line, known: g.eff !== undefined })));
  if (!f.length) return null;
  return <span className="feats">{f.map((x) => <span key={x.k} className="feat big">{label(x.k)}{x.n > 1 ? ` ×${x.n}` : ''}</span>)}</span>;
}

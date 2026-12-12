// Exploits d'un joueur (double-double, triple-double, 20 points…) : pastilles sur les matchs, bilan de la saison sur la carte.
import { t } from '../lib/i18n';
import { featsOf, featN, seasonFeats, type FeatLine } from '../../../shared/feats';

// libellés (clé de traduction = texte français)
const L: { k: string; label: string }[] = [{ k: 'qd5', label: 'Quintuple-double' }, { k: 'qd4', label: 'Quadruple-double' }, { k: 'td', label: 'Triple-double' }, { k: 'dd', label: 'Double-double' },
  { k: 'x5', label: '5x5' }, { k: 'p40', label: '40 points' }, { k: 'p30', label: '30 points' }, { k: 'p20', label: '20 points' }, { k: 't3', label: '{n} paniers à 3 pts' },
  { k: 'in5', label: '{n} interceptions' }, { k: 'ct5', label: '{n} contres' }, { k: 'perfect', label: '100 % au tir' }];
const label = (k: string, n = 0) => t(L.find((x) => x.k === k)?.label ?? k, { n });
const TIP = { label: 'Au moins 10 dans deux catégories (double-double), trois (triple-double)… parmi points, rebonds, passes décisives, interceptions, contres. 5x5 : au moins 5 dans chacune.' };

/** Pastilles d'un match ; big : seulement les exploits majeurs (double-double et plus, 5x5) */
export function FeatChips({ l, known, big }: { l: FeatLine; known: boolean; big?: boolean }) {
  const f = featsOf(l, known).filter((x) => !big || x.big);
  if (!f.length) return null;
  return <span className="feats">{f.map((x) => <span key={x.k} className={`feat${x.big ? ' big' : ''}`} title={x.big ? t(TIP.label) : undefined}>{label(x.k, featN(x, l))}</span>)}</span>;
}
/** Bilan de la saison : « Double-double ×3 · Triple-double ×1 » */
export function SeasonFeats({ games }: { games: { line: FeatLine; eff?: number }[] }) {
  const f = seasonFeats(games.map((g) => ({ l: g.line, known: g.eff !== undefined })));
  if (!f.length) return null;
  return <span className="feats">{f.map((x) => <span key={x.k} className="feat big">{label(x.k)}{x.n > 1 ? ` ×${x.n}` : ''}</span>)}</span>;
}

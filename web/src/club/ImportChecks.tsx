// Lignes d'un fichier importé qui se contredisent (points notés ≠ paniers notés) : signalées au coach à l'import et gardées
// sur la feuille de stats, avec ce que BeHoop a ajusté (les points du fichier font foi, voir fitPoints).
import { t } from '../lib/i18n';
import type { ImportCheck } from '../lib/stats';
import type { ImportRow } from '../../../shared/statsImport';

export const checksOf = (rows: ImportRow[]): ImportCheck[] => rows.filter((r) => r.fix && r.pts !== null)
  .map((r) => ({ name: r.first || (r.n ? `#${r.n}` : '?'), pts: r.pts!, calc: r.fix!.calc, k: r.fix!.k, was: r.fix!.was, now: r.fix!.now }));

export function checkText(c: ImportCheck) {
  const head = t('{p} : {a} pts notés, mais les paniers notés font {b} pts.', { p: c.name, a: c.pts, b: c.calc });
  return `${head} ${c.k === 'm2' ? t('BeHoop garde {a} pts : paniers à 2 pts réussis {w} → {n}.', { a: c.pts, w: c.was, n: c.now })
    : c.k === 'ft' ? t('BeHoop garde {a} pts : lancers francs réussis {w} → {n}.', { a: c.pts, w: c.was, n: c.now })
    : t('Impossible à ajuster automatiquement : corrige cette ligne.')}`;
}

export function CheckList({ checks }: { checks?: ImportCheck[] }) {
  if (!checks?.length) return null;
  return <div className="import-checks">{checks.map((c, i) => <div key={i}>⚠ {checkText(c)}</div>)}</div>;
}

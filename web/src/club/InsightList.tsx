// Constats tirés des stats (club/insights.ts) : point fort (vert), à travailler (orange), à savoir (bleu). Staff seulement.
import { useState } from 'react';
import { t } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { EX_NAME, type Insight } from './insights';

const ICON = { fort: 'checkCircle', attention: 'alert', info: 'stats' } as const;

export function InsightList({ items, title = 'Constats', max = 5, match = false }: { items: Insight[]; title?: string; max?: number; /** constats d'un match */ match?: boolean }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, max);
  return (
    <section className="card sp insights">
      <div className="hstack"><b className="grow">{t(title)}</b><small className="muted">{t('staff seulement')}</small></div>
      <ul>{shown.map((x, i) => {
        const v = { ...x.v };
        for (const k of x.tv ?? []) v[k] = t(String(v[k]));
        return <li key={i} className={`ins-${x.level}`}><Ico n={ICON[x.level]} />
          <span>{t(x.note, v)}{x.ex && EX_NAME[x.ex] && <small className="ins-ex">{t('À travailler avec le Hoop Camp : « {e} »', { e: EX_NAME[x.ex] })}</small>}</span></li>;
      })}</ul>
      {items.length > max && <button className="btn small ghost" onClick={() => setAll(!all)}>{all ? t('Voir moins') : t('Voir les {n} constats', { n: items.length })}</button>}
      <small className="muted">{match ? t('Comparé aux autres matchs terminés de l’équipe (au moins 2).') : t('Calculés à partir des feuilles de stats terminées (au moins 3 matchs), avec les chiffres qui les justifient.')}</small>
    </section>
  );
}

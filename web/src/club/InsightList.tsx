// Constats tirés des stats (club/insights.ts), lus comme un coach : points forts (vert), à travailler (orange), à savoir (bleu),
// puis un plan court qui regroupe les conseils (entraînement collectif, Hoop Camp du joueur, consignes de match). Staff seulement.
import { useState } from 'react';
import { t } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { coachPlan, EX_NAME, type Advice, type Insight, type Level } from './insights';

const ICON = { fort: 'checkCircle', attention: 'alert', info: 'stats' } as const;
const INS_HEAD: Record<Level, string> = { fort: 'Points forts', attention: 'À travailler', info: 'À savoir' };

/** Valeurs traduites : libellés (tv), listes de libellés séparés par « | » */
export function insightVars(x: Insight) {
  const v = { ...x.v };
  for (const k of x.tv ?? []) v[k] = String(v[k]).split('|').map((s) => t(s)).join(', ');
  return v;
}
export const exList = (ids: string[]) => ids.filter((e) => EX_NAME[e]).map((e) => `« ${EX_NAME[e]} »`).join(', ');
export const advText = (a: Advice) => t(a.key, insightVars({ level: 'info', note: '', v: a.v, tv: a.tv, score: 0 }));

/** shared : thèmes travaillés par toute l'équipe (fiche d'un joueur) ; absent : constats de l'équipe ou d'un match */
export function InsightList({ items, title = 'Constats', max = 5, match = false, shared }: { items: Insight[]; title?: string; max?: number; /** constats d'un match */ match?: boolean; shared?: Set<string> }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const plan = coachPlan(items, shared);
  // Toujours tous les points à travailler ; points forts et « à savoir » limités tant qu'on n'a pas tout ouvert
  const cap = { fort: all ? 99 : Math.max(2, max - 2), attention: all ? 99 : 4, info: all ? 99 : 2 };
  const groups = (['fort', 'attention', 'info'] as Level[]).map((lv) => ({ lv, l: items.filter((x) => x.level === lv) })).filter((g) => g.l.length);
  const hidden = groups.reduce((s, g) => s + Math.max(0, g.l.length - cap[g.lv]), 0);
  return (
    <section className="card sp insights">
      <div className="hstack"><b className="grow">{t(title)}</b><small className="muted">{t('staff seulement')}</small></div>
      {groups.map((g) => (
        <div key={g.lv} className={`ins-group ins-g-${g.lv}`}>
          <h4>{t(INS_HEAD[g.lv])}</h4>
          <ul>{g.l.slice(0, cap[g.lv]).map((x, i) => {
            return <li key={i} className={`ins-${x.level}`}><Ico n={ICON[x.level]} /><span>{t(x.note, insightVars(x))}</span></li>;
          })}</ul>
        </div>
      ))}
      {(plan.train.length > 0 || plan.camp.length > 0 || plan.game.length > 0) && <div className="ins-plan">
        <h4>{t('Plan du coach')}</h4>
        {plan.train.length > 0 && <div><b>{shared ? t('À l’entraînement (point commun à l’équipe)') : t('À l’entraînement')}</b><ul>{plan.train.map((a, i) => <li key={i}>{advText(a)}</li>)}</ul></div>}
        {plan.camp.length > 0 && <div><b>{t('Hoop Camp perso (point propre au joueur)')}</b><ul><li>{exList(plan.camp)}</li></ul></div>}
        {plan.game.length > 0 && <div><b>{t('En match')}</b><ul>{plan.game.map((a, i) => <li key={i}>{advText(a)}</li>)}</ul></div>}
      </div>}
      {(hidden > 0 || all) && <button className="btn small ghost" onClick={() => setAll(!all)}>{all ? t('Voir moins') : t('Voir les {n} constats', { n: items.length })}</button>}
      <small className="muted">{match ? t('Comparé aux autres matchs terminés de l’équipe (au moins 2).') : t('Calculés à partir des feuilles de stats terminées (au moins 3 matchs), avec les chiffres qui les justifient.')}</small>
    </section>
  );
}

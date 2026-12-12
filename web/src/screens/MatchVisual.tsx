// Feuille de stats › Fiche : le match en un coup d'œil. Meilleurs joueurs du match, réussite au tir (anneaux),
// et l'équipe comparée à sa moyenne de la saison (staff : coach, responsable, admin).
import { t } from '../lib/i18n';
import { box, efficiency, reb, shotsKnown, type LiveStats } from '../lib/stats';
import { useAsync } from '../ui/kit';
import { teamSheets, teamTotals, teamSettingsOf, teamRosterDoc, pidOf } from '../club/teamStats';
import { matchInsights } from '../club/insights';
import { InsightList } from '../club/InsightList';
import { TH0, pctLevel } from '../club/thresholds';
import { Ring } from '../ui/Ring';
import { FeatChips } from '../club/Feats';
import { featsOf } from '../../../shared/feats';

const r1 = (v: number) => Math.round(v * 10) / 10;

export function MatchVisual({ st, who, staff }: { st: LiveStats; who: (p: string) => string; staff: boolean }) {
  const { by, tot } = box(st);
  const known = shotsKnown(st);
  const players = st.roster.map((p) => ({ k: p.k, l: by.get(p.k) })).filter((x): x is { k: string; l: NonNullable<typeof x.l> } => !!x.l);
  // Moyenne de la saison (autres matchs terminés de l'équipe), pour comparer
  const season = useAsync(async () => {
    if (!staff) return null;
    const [all, roster] = await Promise.all([teamSheets(String(st.teamId)).catch(() => []), teamRosterDoc(String(st.teamId)).catch(() => null)]);
    const others = all.filter((x) => x.status === 'final' && x.gameId !== st.gameId && !!x.friendly === !!st.friendly);
    // Constats du match (records, premières) : comparés à tous les autres matchs terminés de l'équipe
    const ins = roster ? matchInsights(st, all, (p) => pidOf(p, roster), who) : [];
    return { avg: others.length >= 2 ? teamTotals(others) : null, ins };
  }, [st.teamId, st.gameId, staff]);
  const th = useAsync(() => teamSettingsOf(String(st.teamId)).then((x) => x.th).catch(() => TH0), [st.teamId]).data ?? TH0;
  if (!players.length) return null;
  const lead = (f: (l: typeof tot) => number, label: string) => {
    // Égalité : tous les joueurs à la meilleure valeur, par ordre de la feuille
    const v = Math.max(...players.map((p) => f(p.l)));
    return v > 0 ? { label, names: players.filter((p) => f(p.l) === v).map((p) => who(p.k)), v } : null;
  };
  const leaders = [lead((l) => l.pts, 'Points'), lead((l) => reb(l), 'Rebonds'), lead((l) => l.pd, 'Passes'), lead((l) => l.in, 'Interceptions'),
    ...(known ? [lead((l) => efficiency(l), 'Efficacité')] : [])].filter(Boolean) as { label: string; names: string[]; v: number }[];
  const s = season.data?.avg;
  const cmp: [string, number, number | null, boolean][] = s ? [['Points', tot.pts, s.tot.pts / s.games, false], ['Rebonds', reb(tot), reb(s.tot) / s.games, false],
    ['Passes', tot.pd, s.tot.pd / s.games, false], ['Interceptions', tot.in, s.tot.in / s.games, false], ['Balles perdues', tot.bp, s.tot.bp / s.games, true], ['Fautes', tot.f, s.tot.f / s.games, true]] : [];
  return (
    <div className="mv">
      {players.some((p) => featsOf(p.l, known).length > 0) && <div className="mv-feats"><small className="muted">{t('Exploits du match')}</small>
        {players.filter((p) => featsOf(p.l, known).length > 0).map((p) => <div key={p.k}><b className="ellipsis">{who(p.k)}</b><FeatChips l={p.l} known={known} /></div>)}</div>}
      <div className="mv-leaders">{leaders.map((x) => <div key={x.label} className="mv-lead"><small>{t(x.label)}</small><b>{x.v}</b>{x.names.map((n, i) => <span key={i} className="ellipsis">{n}</span>)}{x.names.length > 1 && <small className="mv-tie">{t('ex æquo')}</small>}</div>)}</div>
      {known && <div className="mv-rings">
        {([['2 pts', tot.m2, tot.a2, 'p2'], ['3 pts', tot.m3, tot.a3, 'p3'], ['LF', tot.m1, tot.a1, 'p1']] as const).map(([l, m, a, k]) =>
          <Ring key={l} value={a ? `${Math.round((m / a) * 100)}%` : '–'} fill={a ? m / a : 0} level={a ? pctLevel(m / a, th[k]) : undefined} label={t(l)} sub={`${m}/${a}`} />)}
      </div>}
      {cmp.length > 0 && <div className="mv-cmp">
        <small className="muted">{t('Comparé à la moyenne de la saison ({n} matchs)', { n: s!.games })}</small>
        {cmp.map(([l, v, avg, low]) => {
          const d = avg === null ? 0 : v - avg, good = low ? d < 0 : d > 0;
          return <div key={l} className="mv-row"><span className="grow">{t(l)}</span><b>{v}</b><span className={`mv-delta ${Math.abs(d) < 0.5 ? '' : good ? 'up' : 'down'}`}>
            {Math.abs(d) < 0.5 ? '=' : `${d > 0 ? '▲' : '▼'} ${r1(Math.abs(d))}`}</span><small className="muted">{t('moy. {n}', { n: r1(avg ?? 0) })}</small></div>;
        })}
      </div>}
      {!!season.data?.ins.length && <InsightList items={season.data.ins} title="Constats du match" match />}
    </div>
  );
}

// Feuille de stats › Fiche : le match en un coup d'œil. Meilleurs joueurs du match, réussite au tir (anneaux),
// et l'équipe comparée à sa moyenne de la saison (staff : coach, responsable, admin).
import { t } from '../lib/i18n';
import { boxScore, efficiency, reb, shotsKnown, type LiveStats } from '../lib/stats';
import { useAsync } from '../ui/kit';
import { teamSheets, teamTotals } from '../club/teamStats';

const r1 = (v: number) => Math.round(v * 10) / 10;

export function MatchVisual({ st, who, staff }: { st: LiveStats; who: (p: string) => string; staff: boolean }) {
  const { by, tot } = boxScore(st.ev);
  const known = shotsKnown(st);
  const players = st.roster.map((p) => ({ k: p.k, l: by.get(p.k) })).filter((x): x is { k: string; l: NonNullable<typeof x.l> } => !!x.l);
  // Moyenne de la saison (autres matchs terminés de l'équipe), pour comparer
  const season = useAsync(async () => {
    if (!staff) return null;
    const others = (await teamSheets(String(st.teamId)).catch(() => [])).filter((x) => x.status === 'final' && x.gameId !== st.gameId && !!x.friendly === !!st.friendly);
    return others.length >= 2 ? teamTotals(others) : null;
  }, [st.teamId, st.gameId, staff]);
  if (!players.length) return null;
  const lead = (f: (l: typeof tot) => number, label: string) => {
    const best = [...players].sort((a, b) => f(b.l) - f(a.l))[0];
    return best && f(best.l) > 0 ? { label, name: who(best.k), v: f(best.l) } : null;
  };
  const leaders = [lead((l) => l.pts, 'Points'), lead((l) => reb(l), 'Rebonds'), lead((l) => l.pd, 'Passes'), lead((l) => l.in, 'Interceptions'),
    ...(known ? [lead((l) => efficiency(l), 'Efficacité')] : [])].filter(Boolean) as { label: string; name: string; v: number }[];
  const s = season.data;
  const cmp: [string, number, number | null, boolean][] = s ? [['Points', tot.pts, s.tot.pts / s.games, false], ['Rebonds', reb(tot), reb(s.tot) / s.games, false],
    ['Passes', tot.pd, s.tot.pd / s.games, false], ['Interceptions', tot.in, s.tot.in / s.games, false], ['Balles perdues', tot.bp, s.tot.bp / s.games, true], ['Fautes', tot.f, s.tot.f / s.games, true]] : [];
  return (
    <div className="mv">
      <div className="mv-leaders">{leaders.map((x) => <div key={x.label} className="mv-lead"><small>{t(x.label)}</small><b>{x.v}</b><span className="ellipsis">{x.name}</span></div>)}</div>
      {known && <div className="mv-rings">
        <Ring m={tot.m2} a={tot.a2} l={t('2 pts')} good={0.45} ok={0.33} /><Ring m={tot.m3} a={tot.a3} l={t('3 pts')} good={0.33} ok={0.22} /><Ring m={tot.m1} a={tot.a1} l={t('LF')} good={0.65} ok={0.5} />
      </div>}
      {cmp.length > 0 && <div className="mv-cmp">
        <small className="muted">{t('Comparé à la moyenne de la saison ({n} matchs)', { n: s!.games })}</small>
        {cmp.map(([l, v, avg, low]) => {
          const d = avg === null ? 0 : v - avg, good = low ? d < 0 : d > 0;
          return <div key={l} className="mv-row"><span className="grow">{t(l)}</span><b>{v}</b><span className={`mv-delta ${Math.abs(d) < 0.5 ? '' : good ? 'up' : 'down'}`}>
            {Math.abs(d) < 0.5 ? '=' : `${d > 0 ? '▲' : '▼'} ${r1(Math.abs(d))}`}</span><small className="muted">{t('moy. {n}', { n: r1(avg ?? 0) })}</small></div>;
        })}
      </div>}
    </div>
  );
}

/** Réussite au tir : vert = bon, bleu = correct, orange = à travailler (repères différents à 2 pts, 3 pts et aux lancers francs) */
function Ring({ m, a, l, good, ok }: { m: number; a: number; l: string; good: number; ok: number }) {
  const p = a ? m / a : 0, r = 26, c = 2 * Math.PI * r;
  return (
    <div className="ring">
      <svg width="68" height="68" viewBox="0 0 68 68" role="img" aria-label={`${l} : ${m}/${a}`}>
        <circle cx="34" cy="34" r={r} fill="none" stroke="var(--fill, rgba(0,0,0,.08))" strokeWidth="7" />
        {a > 0 && <circle cx="34" cy="34" r={r} fill="none" stroke={p >= good ? '#1f9d55' : p >= ok ? '#3355ff' : '#f08c1e'} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={`${(p * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 34 34)" />}
        <text x="34" y="38" textAnchor="middle" fontSize="14" fontWeight="700" fill="currentColor">{a ? `${Math.round(p * 100)}%` : '–'}</text>
      </svg>
      <b>{l}</b><small>{m}/{a}</small>
    </div>
  );
}

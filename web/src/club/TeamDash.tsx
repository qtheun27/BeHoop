// Tableau de bord de l'équipe (cumul de la saison) : bilan officiel, et moyennes par match tirées des feuilles de stats.
// Utilisé dans Espace Club › Équipe › Stats et dans « Stats de la saison » (staff de l'équipe).
import { t, tn } from '../lib/i18n';
import { pct, reb, type LiveStats } from '../lib/stats';
import { teamTotals } from './teamStats';

const avg = (v: number, n: number) => (n ? (v / n).toFixed(1).replace('.0', '') : '–');

export function TeamDash({ sheets, record }: { sheets: LiveStats[]; record?: { w: number; l: number } }) {
  const s = teamTotals(sheets.filter((x) => x.status === 'final')), n = s.games, tot = s.tot;
  if (!n && !record) return null;
  return (
    <section className="card sp team-dash">
      <div className="hstack"><b className="grow">{t('Tableau de bord de l’équipe')}</b>
        <small className="muted">{tn(n, '{n} match avec stats', '{n} matchs avec stats')}</small></div>
      <div className="kpis">
        {record && <div><b>{record.w}-{record.l}</b><span>{t('Bilan V-D')}</span></div>}
        <div><b>{avg(tot.pts, n)}</b><span>{t('Pts / match')}</span></div>
        <div><b>{avg(reb(tot), n)}</b><span>{t('Reb / match')}</span></div>
        <div><b>{avg(tot.pd, n)}</b><span>{t('PD / match')}</span></div>
        <div><b>{avg(tot.in, n)}</b><span>{t('Int / match')}</span></div>
        <div><b>{avg(tot.ct, n)}</b><span>{t('Contres / match')}</span></div>
        <div><b>{avg(tot.bp, n)}</b><span>{t('BP / match')}</span></div>
        <div><b>{avg(tot.f, n)}</b><span>{t('Fautes / match')}</span></div>
      </div>
      {n > 0 && <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t('Total : {p} pts · {r} reb · {a} PD · {i} int · {b} BP', { p: tot.pts, r: reb(tot), a: tot.pd, i: tot.in, b: tot.bp })}
        {s.known ? ` · ${t('Réussite : 2 pts {a} · 3 pts {b} · LF {c}', { a: pct(s.sh.m2, s.sh.a2), b: pct(s.sh.m3, s.sh.a3), c: pct(s.sh.m1, s.sh.a1) })}` : ''}</p>}
    </section>
  );
}

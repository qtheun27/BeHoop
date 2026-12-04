// Tableau de bord de l'équipe (cumul de la saison) : bilan officiel, et moyennes par match tirées des feuilles de stats, en anneaux.
// Utilisé dans Espace Club › Équipe › Stats et dans « Stats de la saison » (staff de l'équipe).
//  - Anneau d'un chiffre (points, rebonds…) : rempli selon la moyenne comparée au meilleur match de la saison ;
//    couleur = forme : moyenne des 3 derniers matchs comparée à celle de la saison (seuils du coach).
//  - Anneau de réussite au tir : rempli selon le pourcentage ; couleur selon les seuils du coach.
import { t, tn } from '../lib/i18n';
import { boxScore, emptyLine, forPct, noAttempts, reb, shotsKnown, type Line, type LiveStats } from '../lib/stats';
import { Ring } from '../ui/Ring';
import { TH0, pctLevel, relLevel, type Th } from './thresholds';

const r1 = (v: number) => String(Math.round(v * 10) / 10);

/** Un match de l'équipe : sa ligne cumulée, tirs ratés notés ou non */
export interface DashGame { d?: string; l: Line; known: boolean }
export const dashGames = (sheets: LiveStats[]): DashGame[] => sheets.filter((x) => x.status === 'final').map((x) => ({ d: x.date, l: boxScore(x.ev).tot, known: shotsKnown(x) }));

/** sheets (staff : les feuilles de l'équipe) ou games (membres : le bilan de l'équipe, sans noms) */
export function TeamDash({ sheets, games: g0, record, th = TH0, title = 'Tableau de bord de l’équipe' }: { sheets?: LiveStats[]; games?: DashGame[]; record?: { w: number; l: number }; th?: Th; title?: string }) {
  const games = [...(g0 ?? dashGames(sheets ?? []))].sort((a, b) => (a.d ?? '').localeCompare(b.d ?? ''));
  const n = games.length, tot = emptyLine(), sh = emptyLine();
  for (const x of games) { const l = x.known ? x.l : noAttempts(x.l); for (const k of Object.keys(tot) as (keyof Line)[]) { tot[k] += l[k] ?? 0; if (x.known) sh[k] += forPct(x.l)[k] ?? 0; } }
  const s = { sh };
  if (!n && !record) return null;
  const per = games.map((x) => x.l);
  const stat = (l: string, f: (x: Line) => number, low = false) => {
    const vals = per.map(f), avg = n ? f(tot) / n : 0, best = low ? Math.min(...vals) : Math.max(...vals, 0);
    const last = vals.slice(-3), lastAvg = last.reduce((a, b) => a + b, 0) / Math.max(1, last.length);
    // Rempli : moyenne / meilleur match (pertes et fautes : meilleur = le plus bas)
    const fill = low ? (avg ? best / avg : 1) : best ? avg / best : 0;
    return <Ring key={l} value={r1(avg)} fill={fill} level={n >= 4 && avg ? relLevel(lastAvg / avg, th, low) : undefined} label={t(l)}
      sub={t(low ? 'mieux : {b}' : 'record : {b}', { b: r1(best) })} />;
  };
  const known = games.filter((x) => x.known).length;
  const shot = (l: string, m: number, a: number, k: 'p2' | 'p3' | 'p1') => (a ? <Ring key={l} value={`${Math.round((m / a) * 100)}%`} fill={m / a} level={pctLevel(m / a, th[k])} label={t(l)} sub={`${m}/${a}`} /> : null);
  return (
    <section className="card sp team-dash">
      <div className="hstack"><b className="grow">{t(title)}</b>
        <small className="muted">{tn(n, '{n} match avec stats', '{n} matchs avec stats')}</small></div>
      <div className="dash-rings">
        {record && <Ring value={`${record.w}-${record.l}`} fill={record.w + record.l ? record.w / (record.w + record.l) : 0} label={t('Bilan V-D')} sub={t('victoires')} />}
        {n > 0 && <>
          {stat('Pts / match', (x) => x.pts)}{stat('Reb / match', (x) => reb(x))}{stat('PD / match', (x) => x.pd)}{stat('Int / match', (x) => x.in)}
          {stat('Contres / match', (x) => x.ct)}{stat('BP / match', (x) => x.bp, true)}{stat('Fautes / match', (x) => x.f, true)}
          {known > 0 && <>{shot('2 pts', s.sh.m2, s.sh.a2, 'p2')}{shot('3 pts', s.sh.m3, s.sh.a3, 'p3')}{shot('LF', s.sh.m1, s.sh.a1, 'p1')}</>}
        </>}
      </div>
      {n > 0 && <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t('Moyennes par match. L’anneau se remplit vers le record de la saison ; sa couleur montre la forme des 3 derniers matchs (vert : en progrès, orange : en baisse ; à partir de 4 matchs). Tirs : vert, bleu ou orange selon la réussite.')}
        {' '}{t('Total : {p} pts · {r} reb · {a} PD · {i} int · {b} BP', { p: tot.pts, r: reb(tot), a: tot.pd, i: tot.in, b: tot.bp })}</p>}
    </section>
  );
}

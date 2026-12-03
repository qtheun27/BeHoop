// Stats de la saison d'une équipe : cumul des feuilles de stats. Staff (responsable, coach, admin) : toute l'équipe ;
// joueur / parent : ses seules lignes (statLines reliées à son compte).
import { useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { Screen, Empty, useAsync } from '../ui/kit';
import { t } from '../lib/i18n';
import { useStatAccess } from './StatSheet';
import { type LiveStats, type Line, type StatLine, boxScore, emptyLine, pct, points } from '../lib/stats';

type Row = { k: string; label: string; gp: number; tot: Line };
const sum = (a: Line, b: Line) => { for (const k of Object.keys(a) as (keyof Line)[]) a[k] += b[k]; return a; };
const avg = (v: number, n: number) => (n ? (v / n).toFixed(1).replace('.0', '') : '–');
const day = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

export default function StatsSeason({ teamId }: { teamId: number }) {
  const s = useSession();
  const acc = useStatAccess([teamId]);
  const [per, setPer] = useState<'tot' | 'moy'>('moy');
  const d = useAsync(async () => {
    if (!acc.ready || !s.user) return null;
    if (acc.staff) {
      const q = await D.getDocs(D.query(D.collection(D.db, 'liveStats'), D.where('teamId', '==', teamId)));
      return { staff: true as const, sheets: q.docs.map((x) => x.data() as LiveStats).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')) };
    }
    const q = await D.getDocs(D.query(D.collection(D.db, 'statLines'), D.where('uids', 'array-contains', s.user.uid)));
    return { staff: false as const, lines: q.docs.map((x) => x.data() as StatLine).filter((l) => l.teamId === teamId).sort((a, b) => b.date.localeCompare(a.date)) };
  }, [acc.ready, acc.staff, teamId, s.user?.uid]);

  const title = t('Stats de la saison');
  if (!d.data && !d.error) return <Screen title={title} back="equipes"><div className="muted center">{t('Chargement…')}</div></Screen>;
  if (d.error || !d.data) return <Screen title={title} back="equipes"><Empty ill="lock" title={t('Réservé à l’équipe')} /></Screen>;

  // Cumul par joueur
  const rows = new Map<string, Row>();
  const games: { key: string; date?: string; opp?: string; pts: number; href?: string; final: boolean }[] = [];
  if (d.data.staff) {
    for (const sh of d.data.sheets) {
      const { by } = boxScore(sh.ev);
      for (const p of sh.roster) {
        const l = by.get(p.k); if (!l) continue;
        const r = rows.get(p.k) ?? { k: p.k, label: `#${p.n} ${p.name}`, gp: 0, tot: emptyLine() };
        r.label = `#${p.n} ${p.name}`; r.gp++; sum(r.tot, l); rows.set(p.k, r);
      }
      games.push({ key: `${sh.gameId}`, date: sh.date, opp: sh.opp, pts: points(sh.ev), href: sh.serie ? `#/stats/${sh.serie}/${sh.gameId}` : undefined, final: sh.status === 'final' });
    }
  } else {
    for (const l of d.data.lines) {
      const r = rows.get(l.k) ?? { k: l.k, label: `#${l.n} ${l.name}`, gp: 0, tot: emptyLine() };
      r.gp++; sum(r.tot, l.line); rows.set(l.k, r);
      games.push({ key: `${l.gameId}_${l.k}`, date: l.date, opp: l.opp, pts: l.line.pts, final: true });
    }
  }
  const list = [...rows.values()].sort((a, b) => b.tot.pts - a.tot.pts);
  const v = (r: Row, x: number) => (per === 'tot' ? x : avg(x, r.gp));
  const cols: [string, (r: Row) => string | number][] = [
    ['MJ', (r) => r.gp], ['Pts', (r) => v(r, r.tot.pts)], ['Reb', (r) => v(r, r.tot.ro + r.tot.rd)], ['PD', (r) => v(r, r.tot.pd)], ['Int', (r) => v(r, r.tot.in)],
    ['BP', (r) => v(r, r.tot.bp)], ['Ct', (r) => v(r, r.tot.ct)], ['F', (r) => v(r, r.tot.f)],
    ['2 pts', (r) => pct(r.tot.m2, r.tot.a2)], ['3 pts', (r) => pct(r.tot.m3, r.tot.a3)], ['LF', (r) => pct(r.tot.m1, r.tot.a1)],
  ];
  return (
    <Screen title={title} back="equipes">
      {!list.length ? <Empty ill="stats" title={t('Pas encore de stats cette saison')} text={d.data.staff ? t('Les feuilles de stats tenues pendant ou après les matchs s’additionnent ici.') : t('Tes stats (ou celles de ton enfant) apparaissent ici quand le responsable a relié son nom à ton compte et que la feuille du match est terminée.')} /> : (
        <>
          <div className="seg">{([['moy', 'Moyenne par match'], ['tot', 'Total']] as const).map(([k, l]) => <button key={k} className={per === k ? 'on' : ''} onClick={() => setPer(k)}>{t(l)}</button>)}</div>
          <div className="card sp stat-table-wrap"><table className="stat-table">
            <thead><tr><th>{t('Joueur')}</th>{cols.map(([c]) => <th key={c}>{t(c)}</th>)}</tr></thead>
            <tbody>{list.map((r) => <tr key={r.k}><td className="ellipsis">{r.label}</td>{cols.map(([c, f]) => <td key={c}>{f(r)}</td>)}</tr>)}</tbody>
          </table></div>
          <p className="muted" style={{ fontSize: 13 }}>{t('MJ : matchs joués (avec au moins une action notée). Les pourcentages portent sur toute la saison.')}</p>
          <div className="group-title">{t('Matchs')}</div>
          {games.map((g) => {
            const body = <><span style={{ flex: 1, minWidth: 0 }} className="ellipsis">{day(g.date)} · {g.opp ?? ''}</span><b>{g.pts} pts</b>{!g.final && <span className="pill">{t('en cours')}</span>}</>;
            return g.href ? <a key={g.key} className="card sp hstack" style={{ color: 'inherit' }} href={g.href}>{body}</a> : <div key={g.key} className="card sp hstack">{body}</div>;
          })}
        </>
      )}
    </Screen>
  );
}

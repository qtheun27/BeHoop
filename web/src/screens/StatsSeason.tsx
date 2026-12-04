// Stats de la saison d'une équipe : cumul des feuilles de stats. Staff (responsable, coach, admin) : toute l'équipe ;
// joueur / parent : ses seules lignes (statLines reliées à son compte).
import { useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { Screen, Empty, useAsync } from '../ui/kit';
import { t, tn } from '../lib/i18n';
import { useStatAccess } from './StatSheet';
import { type LiveStats, type Line, type StatLine, boxScore, emptyLine, pct, points, shotsKnown, noAttempts, forPct, reb, minutes, efficiency } from '../lib/stats';
import { TeamDash } from '../club/TeamDash';
import { loadClub, teamIndex, isPlayed } from '../lib/data';
import { statsSource } from '../lib/statsButton';
import { teamSettingsOf } from '../club/teamStats';
import type { TeamGame } from '../../../shared/teamStats';

type Row = { k: string; n: string; label: string; gp: number; tot: Line; sh: Line; min: number; minGp: number; eff: number; effGp: number };
/** Tirs ratés connus (sinon l'efficacité serait faussée) */
const shotsOk = (l: Line) => l.a2 >= l.m2 && l.a3 >= l.m3 && l.a1 >= l.m1;
const more = (r: Row, min: number | undefined, eff: number | undefined) => { if (min !== undefined) { r.min += min; r.minGp++; } if (eff !== undefined) { r.eff += eff; r.effGp++; } };
const sum = (a: Line, b: Line) => { for (const k of Object.keys(a) as (keyof Line)[]) a[k] += b[k] ?? 0; return a; };
const avg = (v: number, n: number) => (n ? (v / n).toFixed(1).replace('.0', '') : '–');
const day = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

export default function StatsSeason({ teamId, club = false }: { teamId: number; club?: boolean }) {
  const sheetHref = (se: number, id: number) => (club ? `#/espace/stats/${se}-${id}` : `#/stats/${se}/${id}`);
  const s = useSession();
  const acc = useStatAccess([teamId]);
  const [per, setPer] = useState<'tot' | 'moy'>('moy');
  const [sort, setSort] = useState<{ c: string | null; up: boolean }>({ c: null, up: true });
  const [scope, setScope] = useState<'champ' | 'amical' | 'all'>('champ');
  const d = useAsync(async () => {
    if (!acc.ready || !s.user) return null;
    if (acc.staff) {
      const q = await D.getDocs(D.query(D.collection(D.db, 'liveStats'), D.where('teamId', '==', teamId)));
      return { staff: true as const, sheets: q.docs.map((x) => x.data() as LiveStats).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')) };
    }
    // Joueur / parent : ce que le coach a choisi de montrer (ses stats ; bilan de l'équipe sans noms)
    const set = await teamSettingsOf(teamId).catch(() => ({ team: false, players: true }));
    const [q, ts] = await Promise.all([
      set.players ? D.getDocs(D.query(D.collection(D.db, 'statLines'), D.where('uids', 'array-contains', s.user.uid), D.where('teamId', '==', teamId))) : null,
      set.team ? D.getDoc(D.doc(D.db, 'teamStats', String(teamId))).catch(() => null) : null]);
    return { staff: false as const, players: set.players, team: ts?.exists() ? ((ts.data().games ?? []) as TeamGame[]) : null,
      lines: (q?.docs ?? []).map((x) => x.data() as StatLine).sort((a, b) => b.date.localeCompare(a.date)) };
  }, [acc.ready, acc.staff, teamId, s.user?.uid]);
  // Staff (responsable, coach) : matchs déjà joués de l'équipe sans feuille → la créer après coup (vidéo ou feuille officielle)
  const missing = useAsync(async () => {
    if (!acc.staff) return [];
    const club = (await teamIndex()).get(teamId)?.club; if (!club) return [];
    return (await loadClub(club.id)).games.filter((g) => (g.h === teamId || g.a === teamId) && isPlayed(g) && statsSource(g.id)).sort((a, b) => b.d.localeCompare(a.d));
  }, [acc.staff, teamId]);

  const title = t('Stats de la saison');
  // Ouverte depuis l'Espace Club : affichée dans l'Espace Club (titre simple, liens vers les feuilles de l'Espace Club)
  const wrap = (children: React.ReactNode) => (club ? <><h1 className="large-title">{title}</h1>{children}</> : <Screen title={title} back="equipes">{children}</Screen>);
  if (!d.data && !d.error) return wrap(<><div className="muted center">{t('Chargement…')}</div></>);
  if (d.error || !d.data) return wrap(<><Empty ill="lock" title={t('Réservé à l’équipe')} /></>);

  // Championnat par défaut ; matchs amicaux / tournois comptés à part
  const anyFriendly = d.data.staff ? d.data.sheets.some((x) => x.friendly) : d.data.lines.some((x) => x.friendly) || !!d.data.team?.some((x) => x.f);
  const teamGames = !d.data.staff && d.data.team ? d.data.team.filter((x) => ok({ friendly: x.f })) : null;
  const ok = (x: { friendly?: boolean }) => scope === 'all' || (scope === 'amical') === !!x.friendly;
  // Cumul par joueur
  const rows = new Map<string, Row>();
  const games: { key: string; date?: string; opp?: string; pts: number; href?: string; final: boolean }[] = [];
  if (d.data.staff) {
    for (const sh of d.data.sheets.filter(ok)) {
      const { by } = boxScore(sh.ev), known = shotsKnown(sh), mins = minutes(sh);
      for (const p of sh.roster) {
        const l = by.get(p.k); if (!l) continue;
        const r = rows.get(p.k) ?? { k: p.k, n: p.n, label: `#${p.n} ${p.name}`, gp: 0, tot: emptyLine(), sh: emptyLine(), min: 0, minGp: 0, eff: 0, effGp: 0 };
        r.label = `#${p.n} ${p.name}`; r.gp++; sum(r.tot, l); sum(r.sh, forPct(known ? l : noAttempts(l))); more(r, mins?.get(p.k), known ? efficiency(l) : undefined); rows.set(p.k, r);
      }
      games.push({ key: `${sh.gameId}`, date: sh.date, opp: sh.opp, pts: points(sh.ev), href: sh.serie != null ? sheetHref(sh.serie, sh.gameId) : undefined, final: sh.status === 'final' });
    }
  } else {
    for (const l of d.data.lines.filter(ok)) {
      const r = rows.get(l.k) ?? { k: l.k, n: l.n, label: `#${l.n} ${l.name}`, gp: 0, tot: emptyLine(), sh: emptyLine(), min: 0, minGp: 0, eff: 0, effGp: 0 };
      r.gp++; sum(r.tot, l.line); sum(r.sh, forPct(l.line)); more(r, l.min, shotsOk(l.line) ? efficiency(l.line) : undefined); rows.set(l.k, r);
      games.push({ key: `${l.gameId}_${l.k}`, date: l.date, opp: l.opp, pts: l.line.pts, final: true });
    }
  }
  const list0 = [...rows.values()];
  const v = (r: Row, x: number) => (per === 'tot' ? x : avg(x, r.gp));
  const hasMin = list0.some((r) => r.minGp), hasEff = list0.some((r) => r.effGp);
  const cols: [string, (r: Row) => string | number][] = [
    ['MJ', (r) => r.gp], ...(hasMin ? [['Min', (r: Row) => (r.minGp ? (per === 'tot' ? r.min : avg(r.min, r.minGp)) : '–')] as [string, (r: Row) => string | number]] : []), ['Pts', (r) => v(r, r.tot.pts)], ['Reb', (r) => v(r, reb(r.tot))], ['PD', (r) => v(r, r.tot.pd)], ['Int', (r) => v(r, r.tot.in)],
    ['BP', (r) => v(r, r.tot.bp)], ['Ct', (r) => v(r, r.tot.ct)], ['F', (r) => v(r, r.tot.f)],
    ['2 pts', (r) => pct(r.sh.m2, r.sh.a2)], ['3 pts', (r) => pct(r.sh.m3, r.sh.a3)], ['LF', (r) => pct(r.sh.m1, r.sh.a1)],
    ...(hasEff ? [['Eff', (r: Row) => (r.effGp ? (per === 'tot' ? r.eff : avg(r.eff, r.effGp)) : '–')] as [string, (r: Row) => string | number]] : []),
  ];
  // Tri : par numéro de maillot par défaut (comme un fichier Excel) ; touche une colonne pour trier
  const num = (x: string | number) => { const v = typeof x === 'number' ? x : parseFloat(String(x).replace(',', '.')); return Number.isFinite(v) ? v : null; };
  const colFn = cols.find(([c]) => c === sort.c)?.[1];
  const list = [...list0].sort((a, b) => {
    if (!colFn) { const x = num(a.n), y = num(b.n); return (sort.up ? 1 : -1) * ((x ?? 999) - (y ?? 999) || a.label.localeCompare(b.label)); }
    const x = num(colFn(a)), y = num(colFn(b));
    if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
    return sort.up ? x - y : y - x;
  });
  const played = d.data.staff ? missing.data ?? [] : [], wins = played.filter((g) => (g.h === teamId ? g.hs! > g.as! : g.as! > g.hs!)).length;
  return (
    wrap(<>
      {anyFriendly && <div className="seg mini" role="tablist" aria-label={t('Matchs comptés')}>{([['champ', 'Championnat'], ['amical', 'Amicaux et tournois'], ['all', 'Tout']] as const).map(([k, l]) =>
        <button key={k} role="tab" aria-selected={scope === k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{t(l)}</button>)}</div>}
      {teamGames && teamGames.length > 0 && <TeamBlock games={teamGames} />}
      {!d.data.staff && !d.data.players ? <Empty ill="lock" title={t('Stats individuelles non affichées')} text={t('Le coach a choisi de ne pas montrer les stats de chaque joueur dans BeHoop.')} />
      : !list.length ? <Empty ill="stats" title={t('Pas encore de stats cette saison')} text={d.data.staff ? t('Les feuilles de stats tenues pendant ou après les matchs s’additionnent ici.') : t('Tes stats (ou celles de ton enfant) apparaissent ici quand le responsable a relié son nom à ton compte et que la feuille du match est terminée.')} /> : (
        <>
          {d.data.staff && <TeamDash sheets={d.data.sheets.filter(ok)} record={played.length ? { w: wins, l: played.length - wins } : undefined} />}
          <div className="seg">{([['moy', 'Moyenne par match'], ['tot', 'Total']] as const).map(([k, l]) => <button key={k} className={per === k ? 'on' : ''} onClick={() => setPer(k)}>{t(l)}</button>)}</div>
          <div className="card sp stat-table-wrap"><table className="stat-table sortable">
            <thead><tr><th aria-sort={!sort.c ? (sort.up ? 'ascending' : 'descending') : 'none'}><button onClick={() => setSort({ c: null, up: sort.c ? true : !sort.up })}>{t('Joueur')}{!sort.c ? (sort.up ? ' ▲' : ' ▼') : ''}</button></th>
              {cols.map(([c]) => <th key={c} aria-sort={sort.c === c ? (sort.up ? 'ascending' : 'descending') : 'none'}><button onClick={() => setSort({ c, up: sort.c === c ? !sort.up : c === 'BP' || c === 'F' })}>{t(c)}{sort.c === c ? (sort.up ? ' ▲' : ' ▼') : ''}</button></th>)}</tr></thead>
            <tbody>{list.map((r) => <tr key={r.k}><td className="ellipsis">{r.label}</td>{cols.map(([c, f]) => <td key={c}>{f(r)}</td>)}</tr>)}</tbody>
          </table></div>
          <p className="muted" style={{ fontSize: 13 }}>{t('MJ : matchs joués (avec au moins une action notée). Les pourcentages portent sur toute la saison, seulement sur les matchs où les tirs ratés ont été notés.')}{hasMin || hasEff ? ` ${t('Min : minutes jouées, sur les matchs où le temps de jeu a été suivi. Eff : efficacité (points + rebonds + passes + interceptions + contres − tirs ratés − balles perdues), sur les matchs où les tirs ratés ont été notés.')}` : ''}</p>
          <div className="group-title">{t('Matchs')}</div>
          {games.map((g) => {
            const body = <><span style={{ flex: 1, minWidth: 0 }} className="ellipsis">{day(g.date)} · {g.opp ?? ''}</span><b>{g.pts} pts</b>{!g.final && <span className="pill">{t('en cours')}</span>}</>;
            return g.href ? <a key={g.key} className="card sp hstack" style={{ color: 'inherit' }} href={g.href}>{body}</a> : <div key={g.key} className="card sp hstack">{body}</div>;
          })}
        </>
      )}
      {d.data.staff && (() => {
        const done = new Set(d.data.sheets.map((x) => x.gameId));
        const todo = (missing.data ?? []).filter((g) => !done.has(g.id));
        return todo.length > 0 && <>
          <div className="group-title">{t('Matchs joués sans feuille')}</div>
          <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>{t('Crée la feuille après coup : en regardant la vidéo, ou en important la photo de la feuille officielle.')}</p>
          <div className="card-grid">{todo.slice(0, 20).map((g) => <a key={g.id} className="card sp hstack" style={{ color: 'inherit' }} href={sheetHref(g.s, g.id)}>
            <span style={{ flex: 1, minWidth: 0 }} className="ellipsis">{day(g.d)} · {g.h === teamId ? g.an : g.hn}</span><b>{g.h === teamId ? `${g.hs}–${g.as}` : `${g.as}–${g.hs}`}</b><span className="chev">›</span></a>)}</div>
        </>;
      })()}
    </>)
  );
}

/** Bilan de l'équipe (sans noms), visible des membres quand le coach active « Stats équipe » */
function TeamBlock({ games }: { games: TeamGame[] }) {
  const tot = emptyLine(), sh = emptyLine();
  let known = 0;
  for (const g of games) { sum(tot, g.l as Line); if (g.s) { sum(sh, forPct(g.l as Line)); known++; } }
  const n = games.length, a = (x: number) => avg(x, n);
  const tiles: [string, string][] = [[t('Pts'), a(tot.pts)], [t('Reb'), a(reb(tot))], [t('PD'), a(tot.pd)], [t('Int'), a(tot.in)], [t('BP'), a(tot.bp)],
    ...(known ? [[t('2 pts'), pct(sh.m2, sh.a2)], [t('3 pts'), pct(sh.m3, sh.a3)], [t('LF'), pct(sh.m1, sh.a1)]] as [string, string][] : [])];
  return (<>
    <div className="group-title">{t('L’équipe')}</div>
    <div className="card sp">
      <div className="muted" style={{ fontSize: 13 }}>{tn(n, 'Moyenne par match · {n} match', 'Moyenne par match · {n} matchs')}</div>
      <div className="team-tiles">{tiles.map(([l, v]) => <div key={l}><b>{v}</b><small>{l}</small></div>)}</div>
    </div>
    <div className="card-grid">{games.slice(0, 12).map((g) => <div key={g.g} className="card sp hstack"><span style={{ flex: 1, minWidth: 0 }} className="ellipsis">{day(g.d)} · {g.o}</span><b>{g.l.pts} pts</b></div>)}</div>
  </>);
}

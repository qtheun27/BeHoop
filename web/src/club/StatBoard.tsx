// Espace Club › Équipe › Stats : les joueurs de l'équipe en cartes (chiffres clés, forme, jauges forces / à travailler)
// ou en tableau triable (par numéro par défaut, comme un fichier Excel ; clic sur une colonne pour trier).
import { useMemo, useState, type ReactNode } from 'react';
import { t } from '../lib/i18n';
import { reb, type Line, type LiveStats } from '../lib/stats';
import type * as A from './api';
import { playerName } from './ctx';
import { pidOf, type PlayerSeason, type TeamRosterDoc } from './teamStats';

/** Une ligne par joueur : moyennes par match (ou totaux) prêtes à afficher */
export interface BoardRow { pid: string; name: string; first: string; n: string; gp: number; tot: Line; sh: Line; min: number | null; eff: number | null; form: number[]; badge?: string; /** fiche d'une autre équipe (surclassé) : pas de lien vers la fiche */ guest?: boolean }
type Key = 'n' | 'name' | 'gp' | 'min' | 'pts' | 'reb' | 'pd' | 'in' | 'bp' | 'ct' | 'f' | 'p2' | 'p3' | 'p1' | 'eff';

const r1 = (v: number) => Math.round(v * 10) / 10;
const ratio = (m: number, a: number) => (a ? m / a : null);

export function boardRows(players: A.Player[], season: Map<string, PlayerSeason>, sheets: LiveStats[], roster: TeamRosterDoc, catOf?: (teamId: string) => string | undefined): BoardRow[] {
  // Numéro de maillot : celui des feuilles (le plus récent)
  const num = new Map<string, string>();
  for (const sh of [...sheets].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) for (const p of sh.roster) { const pid = pidOf(p, roster); if (pid && p.n) num.set(pid, p.n); }
  // Joueur surclassé (fiche d'une autre équipe du club) : nom tel que sur les feuilles, pastille de sa catégorie
  const sheetName = new Map<string, string>();
  for (const sh of sheets) for (const p of sh.roster) { const pid = pidOf(p, roster); if (pid && p.name) sheetName.set(pid, p.name); }
  const guests = [...season.keys()].filter((pid) => !players.some((p) => p.id === pid) && roster.guests?.[pid] !== undefined)
    .map((pid) => ({ id: pid, prenom: sheetName.get(pid) ?? '?', nom: '', guest: true }));
  const all: { id: string; prenom: string; guest: boolean; card?: A.Player }[] = [...players.map((p) => ({ id: p.id, prenom: p.prenom, guest: false, card: p })), ...guests];
  return all.flatMap((p) => {
    const s = season.get(p.id);
    if (!s) return [];
    const games = [...s.games].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    const name = p.card ? playerName(p.card) : p.prenom, cat = p.guest ? catOf?.(roster.guests![p.id]) : undefined;
    return [{ pid: p.id, name, first: p.prenom || name, n: num.get(p.id) ?? '', gp: s.gp, tot: s.tot, sh: s.sh,
      min: s.minGp ? s.min / s.minGp : null, eff: s.effGp ? s.eff / s.effGp : null, form: games.slice(-6).map((g) => g.line.pts), badge: p.guest ? `${cat ?? t('autre équipe')} ↑` : undefined, guest: p.guest }];
  });
}

/** Valeur d'une colonne : par match (moy) ou total. Pourcentages : sur la saison. */
function val(r: BoardRow, k: Key, per: 'moy' | 'tot'): number | null {
  const d = (x: number) => (per === 'moy' ? x / Math.max(1, r.gp) : x);
  switch (k) {
    case 'n': return r.n === '' ? null : Number(r.n);
    case 'gp': return r.gp;
    case 'min': return r.min === null ? null : per === 'moy' ? r.min : r.min * r.gp;
    case 'pts': return d(r.tot.pts);
    case 'reb': return d(reb(r.tot));
    case 'pd': return d(r.tot.pd);
    case 'in': return d(r.tot.in);
    case 'bp': return d(r.tot.bp);
    case 'ct': return d(r.tot.ct);
    case 'f': return d(r.tot.f);
    case 'p2': return ratio(r.sh.m2, r.sh.a2);
    case 'p3': return ratio(r.sh.m3, r.sh.a3);
    case 'p1': return ratio(r.sh.m1, r.sh.a1);
    case 'eff': return r.eff === null ? null : per === 'moy' ? r.eff : r.eff * r.gp;
    default: return null;
  }
}
const show = (v: number | null, k: Key) => (v === null ? '–' : k === 'p1' || k === 'p2' || k === 'p3' ? `${Math.round(v * 100)} %` : String(r1(v)));

const COLS: [Key, string, string?][] = [['n', '#'], ['name', 'Joueur'], ['gp', 'MJ', 'Matchs joués'], ['min', 'Min', 'Minutes'], ['pts', 'Pts', 'Points'], ['reb', 'Reb', 'Rebonds'], ['pd', 'PD', 'Passes décisives'],
  ['in', 'Int', 'Interceptions'], ['bp', 'BP', 'Balles perdues'], ['ct', 'Ct', 'Contres'], ['f', 'F', 'Fautes'], ['p2', '2 pts', 'Réussite à 2 points'], ['p3', '3 pts', 'Réussite à 3 points'], ['p1', 'LF', 'Réussite aux lancers francs'], ['eff', 'Eff', 'Efficacité']];

export function StatBoard({ rows, per, left }: { rows: BoardRow[]; per: 'moy' | 'tot'; left?: ReactNode }) {
  const [view, setView] = useState<'cartes' | 'tableau'>(() => { try { return (localStorage.getItem('behoop.statboard') as 'cartes' | 'tableau') || 'cartes'; } catch { return 'cartes'; } });
  const pick = (v: 'cartes' | 'tableau') => { setView(v); try { localStorage.setItem('behoop.statboard', v); } catch { /* */ } };
  const [sort, setSort] = useState<{ k: Key; up: boolean }>({ k: 'n', up: true });
  const cols = COLS.filter(([k]) => (k !== 'min' || rows.some((r) => r.min !== null)) && (k !== 'eff' || rows.some((r) => r.eff !== null))
    && (!['p2', 'p3', 'p1'].includes(k) || rows.some((r) => val(r, k, per) !== null)));
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    if (sort.k === 'name') return (sort.up ? 1 : -1) * a.name.localeCompare(b.name);
    const x = val(a, sort.k, per), y = val(b, sort.k, per);
    if (x === null && y === null) return a.name.localeCompare(b.name);
    if (x === null) return 1; if (y === null) return -1; // sans valeur : toujours en bas
    return (sort.up ? x - y : y - x) || a.name.localeCompare(b.name);
  }), [rows, sort, per]);
  const head = (k: Key) => setSort(sort.k === k ? { k, up: !sort.up } : { k, up: k === 'n' || k === 'name' || k === 'bp' || k === 'f' });
  return (<>
    <div className="sb-tools">{left}
      <div className="seg mini" role="tablist" aria-label={t('Affichage')}>
        <button role="tab" aria-selected={view === 'cartes'} className={view === 'cartes' ? 'on' : ''} onClick={() => pick('cartes')}>{t('Cartes')}</button>
        <button role="tab" aria-selected={view === 'tableau'} className={view === 'tableau' ? 'on' : ''} onClick={() => pick('tableau')}>{t('Tableau')}</button></div></div>
    {view === 'tableau' ? <>
      <div className="card sp stat-table-wrap"><table className="stat-table sortable">
        <thead><tr>{cols.map(([k, l, title]) => <th key={k} title={title ? t(title) : undefined} aria-sort={sort.k === k ? (sort.up ? 'ascending' : 'descending') : 'none'}>
          <button onClick={() => head(k)}>{t(l)}{sort.k === k ? (sort.up ? ' ▲' : ' ▼') : ''}</button></th>)}</tr></thead>
        <tbody>{sorted.map((r) => <tr key={r.pid}>{cols.map(([k]) => k === 'name'
          ? <td key={k}>{r.guest ? r.name : <a href={`#/espace/joueur/${r.pid}`}>{r.name}</a>}{r.badge && <span className="cat-badge">{r.badge}</span>}</td>
          : <td key={k}>{k === 'n' ? r.n : k === 'pts' ? <b>{show(val(r, k, per), k)}</b> : show(val(r, k, per), k)}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="muted" style={{ fontSize: 13 }}>{t('Touche le titre d’une colonne pour trier.')}</p>
    </> : <Cards rows={sorted} />}
  </>);
}

/** Jauges : chaque chiffre du joueur (par match) comparé à la moyenne des joueurs de l'équipe */
const GAUGES: { k: Key; l: string; low?: boolean }[] = [{ k: 'pts', l: 'Points' }, { k: 'reb', l: 'Rebonds' }, { k: 'pd', l: 'Passes' }, { k: 'in', l: 'Interceptions' },
  { k: 'p2', l: 'Tirs à 2 pts' }, { k: 'p1', l: 'Lancers francs' }, { k: 'bp', l: 'Balles perdues', low: true }, { k: 'f', l: 'Fautes', low: true }];
export interface GaugeLine { k: string; l: string; v: number | null; text: string; width: number; level: 'fort' | 'ok' | 'travail' | 'na' }
export function gauges(r: BoardRow, all: BoardRow[]): GaugeLine[] {
  return GAUGES.map(({ k, l, low }) => {
    const v = val(r, k, 'moy'), vals = all.map((x) => val(x, k, 'moy')).filter((x): x is number => x !== null);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, max = Math.max(...vals, 0);
    if (v === null || !vals.length) return { k, l, v, text: '–', width: 0, level: 'na' as const };
    // Au-dessus de la moyenne de l'équipe (en dessous pour les pertes et les fautes) : point fort ; nettement en dessous : à travailler
    const rel = avg ? v / avg : 1, good = low ? rel <= 0.8 : rel >= 1.2, weak = low ? rel >= 1.25 : rel <= 0.75;
    return { k, l, v, text: show(v, k), width: max ? Math.max(4, Math.round((v / max) * 100)) : 0, level: good ? 'fort' : weak ? 'travail' : 'ok' };
  });
}

function Cards({ rows }: { rows: BoardRow[] }) {
  return (<>
    <div className="pcards">{rows.map((r) => <PlayerCardNba key={r.pid} r={r} all={rows} link={!r.guest} />)}</div>
    <p className="muted" style={{ fontSize: 13 }}>{t('Jauges : chaque chiffre par match comparé aux autres joueurs de l’équipe. Vert : point fort ; orange : à travailler. Moins de 3 matchs : à prendre avec prudence.')}</p>
  </>);
}
export function PlayerCardNba({ r, all, link = true }: { r: BoardRow; all: BoardRow[]; link?: boolean }) {
  const g = gauges(r, all), few = r.gp < 3;
  const body = (<>
    <div className="pc-head"><span className="pc-num">{r.n || '–'}</span><span className="grow"><b className="ellipsis">{r.first}</b>
      <small>{r.gp} {t('MJ')}{r.badge ? ` · ${r.badge}` : ''}{few ? ` · ${t('peu de matchs')}` : ''}</small></span><Spark v={r.form} /></div>
    <div className="pc-kpis">
      <div><b>{r1(r.tot.pts / r.gp)}</b><span>{t('Pts')}</span></div><div><b>{r1(reb(r.tot) / r.gp)}</b><span>{t('Reb')}</span></div>
      <div><b>{r1(r.tot.pd / r.gp)}</b><span>{t('PD')}</span></div><div><b>{r.eff === null ? '–' : r1(r.eff)}</b><span>{t('Eff')}</span></div></div>
    <div className={`pc-gauges${few ? ' few' : ''}`}>{g.filter((x) => x.level !== 'na').map((x) => (
      <div key={x.k} className={`gauge ${x.level}`}><span className="gl">{t(x.l)}</span><span className="gb"><i style={{ width: `${x.width}%` }} /></span><span className="gv">{x.text}</span></div>))}</div>
  </>);
  return link ? <a className="pcard" href={`#/espace/joueur/${r.pid}`}>{body}</a> : <div className="pcard">{body}</div>;
}
/** Forme : points des derniers matchs */
export function Spark({ v }: { v: number[] }) {
  if (v.length < 2) return null;
  const max = Math.max(...v, 1), w = 64, h = 24, step = w / (v.length - 1);
  const pts = v.map((x, i) => `${(i * step).toFixed(1)},${(h - 2 - (x / max) * (h - 4)).toFixed(1)}`).join(' ');
  return <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('Points des derniers matchs : {l}', { l: v.join(', ') })}>
    <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    <circle cx={(v.length - 1) * step} cy={h - 2 - (v[v.length - 1] / max) * (h - 4)} r="2.5" fill="currentColor" /></svg>;
}

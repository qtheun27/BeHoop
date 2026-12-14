// Espace Club › Équipe › Stats : les joueurs de l'équipe en cartes (chiffres clés, forme, jauges forces / à travailler)
// ou en tableau triable (par numéro par défaut, comme un fichier Excel ; clic sur une colonne pour trier).
import { useId, useMemo, useState, type ReactNode } from 'react';
import { t, locale } from '../lib/i18n';
import { reb, trueShooting, type Line, type LiveStats } from '../lib/stats';
import type * as A from './api';
import { playerName } from './ctx';
import { pidOf, type PlayerSeason, type TeamRosterDoc } from './teamStats';
import './statboard.css';
import { SeasonFeats } from './Feats';
import { TH0, relLevel, pctLevel, type Th, type Level } from './thresholds';
import { tier, WEIGHTS, RATING_MIN_GP, type PlayerRating } from './ratings';

/** Une ligne par joueur : moyennes par match (ou totaux) prêtes à afficher */
export interface BoardRow { pid: string; name: string; first: string; n: string; gp: number; tot: Line; sh: Line; /** moyennes par match joué (minutes : matchs où le temps est suivi ; efficacité : matchs où les tirs ratés sont notés) et totaux */ min: number | null; eff: number | null; minTot: number; effTot: number; form: number[]; badge?: string; /** fiche d’une autre équipe (surclassé) : le lien ouvre sa fiche dans son équipe principale */ guest?: boolean; /** note sur 100 (Espace Club) */ ovr?: number; /** lignes des matchs (exploits de la saison) */ fg?: { line: Line; eff?: number }[]; /** réussite réelle (matchs où les tirs ratés sont notés) */ ts: number | null; /** part de l'efficacité de l'équipe sur la saison (withShare) */ effShare?: number | null }
type Key = 'ovr' | 'n' | 'name' | 'gp' | 'min' | 'pts' | 'reb' | 'pd' | 'in' | 'bp' | 'ct' | 'f' | 'p2' | 'p3' | 'p1' | 'ts' | 'eff';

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
    const name = p.card ? playerName(p.card) : p.prenom, cat = p.guest ? catOf?.(roster.guests![p.id]) : undefined;
    // Numéro : celui de la fiche joueur s'il est rempli, sinon celui de la dernière feuille
    return [{ ...rowOf(p.id, name, p.prenom || name, p.card?.numero || num.get(p.id) || '', s), badge: p.guest ? `${cat ?? t('autre équipe')} ↑` : undefined, guest: p.guest }];
  });
}
/** Une ligne du tableau à partir du cumul de la saison d'un joueur */
export function rowOf(pid: string, name: string, first: string, n: string, s: PlayerSeason): BoardRow {
  const games = [...s.games].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  // Réussite réelle : seulement les matchs où les tirs ratés sont notés (efficacité calculée)
  const kn = games.filter((g) => g.eff !== undefined), sum = (f: (l: Line) => number) => kn.reduce((a, g) => a + f(g.line), 0);
  return { pid, name, first, n, gp: s.gp, tot: s.tot, sh: s.sh, min: s.minGp ? s.min / s.minGp : null, eff: s.effGp ? s.eff / s.effGp : null,
    minTot: s.min, effTot: s.eff, form: games.slice(-6).map((g) => g.line.pts), fg: games.map((g) => ({ line: g.line, eff: g.eff })),
    ts: trueShooting(sum((l) => l.pts), sum((l) => l.a2 + l.a3), sum((l) => l.a1)) };
}
/** Part de chaque joueur dans l'efficacité totale de l'équipe (saison) ; null si l'équipe n'a pas d'efficacité positive ou un seul joueur */
export function withShare(rows: BoardRow[]): BoardRow[] {
  const tot = rows.reduce((a, r) => a + (r.eff === null ? 0 : r.effTot), 0);
  return rows.map((r) => ({ ...r, effShare: rows.length > 1 && tot > 0 && r.eff !== null ? r.effTot / tot : null }));
}

/** Valeur d'une colonne : par match (moy) ou total. Pourcentages : sur la saison. */
function val(r: BoardRow, k: Key, per: 'moy' | 'tot'): number | null {
  const d = (x: number) => (per === 'moy' ? x / Math.max(1, r.gp) : x);
  switch (k) {
    case 'ovr': return r.ovr ?? null;
    case 'n': return r.n === '' ? null : Number(r.n);
    case 'gp': return r.gp;
    case 'min': return r.min === null ? null : per === 'moy' ? r.min : r.minTot;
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
    case 'ts': return r.ts;
    // Total : part de l'efficacité de l'équipe (un seul joueur visible : total de la saison)
    case 'eff': return r.eff === null ? null : per === 'moy' ? r.eff : r.effShare !== undefined && r.effShare !== null ? r.effShare : r.effTot;
    default: return null;
  }
}
const PCT = new Set<Key>(['p1', 'p2', 'p3', 'ts']);
/** Chiffres à la façon de la langue (virgule en français et en néerlandais) */
const nf = (v: number) => v.toLocaleString(locale(), { maximumFractionDigits: 1 });
const show = (v: number | null, k: Key, r?: BoardRow, per?: 'moy' | 'tot') => (v === null ? '–' : PCT.has(k) || (k === 'eff' && per === 'tot' && r?.effShare != null) ? `${Math.round(v * 100)} %` : nf(r1(v)));

/** Tri des cartes : ordre proposé et libellés */
const SORTS: Key[] = ['ovr', 'n', 'name', 'pts', 'reb', 'pd', 'in', 'ct', 'eff', 'ts', 'min', 'gp', 'p2', 'p3', 'p1', 'bp', 'f'];
const SORT_LABEL: Record<Key, string> = { ovr: 'Note globale', n: 'Numéro', name: 'Nom', pts: 'Points', reb: 'Rebonds', pd: 'Passes décisives', in: 'Interceptions', ct: 'Contres', eff: 'Efficacité', min: 'Minutes', gp: 'Matchs joués',
  p2: 'Réussite à 2 points', p3: 'Réussite à 3 points', p1: 'Réussite aux lancers francs', ts: 'Réussite réelle au tir', bp: 'Balles perdues (moins d’abord)', f: 'Fautes (moins d’abord)' };
const UP = new Set<Key>(['n', 'name', 'bp', 'f']);
const COLS: [Key, string, string?][] = [['n', '#'], ['name', 'Joueur'], ['ovr', 'Note', 'Note globale sur 100'], ['gp', 'MJ', 'Matchs joués'], ['min', 'Min', 'Minutes'], ['pts', 'Pts', 'Points'], ['reb', 'Reb', 'Rebonds'], ['pd', 'PD', 'Passes décisives'],
  ['in', 'Int', 'Interceptions'], ['bp', 'BP', 'Balles perdues'], ['ct', 'Ct', 'Contres'], ['f', 'F', 'Fautes'], ['p2', '2 pts', 'Réussite à 2 points'], ['p3', '3 pts', 'Réussite à 3 points'], ['p1', 'LF', 'Réussite aux lancers francs'], ['ts', 'TS %', 'Réussite réelle au tir : points ÷ (2 × (tirs tentés + 0,44 × lancers francs tentés))'], ['eff', 'Eff', 'Efficacité (Total : part de l’efficacité de l’équipe)']];

/** link : adresse de la fiche d'un joueur (Espace Club par défaut ; aucune pour un joueur d'une autre équipe) */
export function StatBoard({ rows: rows0, ratings, per, left, th = TH0, photos, mode, link = (r) => `#/espace/joueur/${r.pid}` }: { /** une seule vue, sans bouton Cartes / Tableau (Espace Club : cartes dans Joueurs, tableau dans Collectif) */ mode?: 'cartes' | 'tableau'; rows: BoardRow[]; /** notes sur 100 (Espace Club, coachs et admins) */ ratings?: Map<string, PlayerRating>; per: 'moy' | 'tot'; left?: ReactNode; th?: Th; photos?: Record<string, string>; link?: (r: BoardRow) => string | undefined }) {
  const [view0, setView] = useState<'cartes' | 'tableau'>(() => { try { return (localStorage.getItem('behoop.statboard') as 'cartes' | 'tableau') || 'cartes'; } catch { return 'cartes'; } });
  const view = mode ?? view0;
  const rows = useMemo(() => withShare(ratings ? rows0.map((r) => ({ ...r, ovr: ratings.get(r.pid)?.ovr })) : rows0), [rows0, ratings]);
  const pick = (v: 'cartes' | 'tableau') => { setView(v); try { localStorage.setItem('behoop.statboard', v); } catch { /* */ } };
  const [sort, setSort0] = useState<{ k: Key; up: boolean }>(() => { try { const x = JSON.parse(localStorage.getItem(`behoop.sb-sort-${mode ?? 'x'}`) ?? 'null'); if (x?.k) return x; } catch { /* */ } return { k: 'n', up: true }; });
  const setSort = (x: { k: Key; up: boolean }) => { setSort0(x); try { localStorage.setItem(`behoop.sb-sort-${mode ?? 'x'}`, JSON.stringify(x)); } catch { /* */ } };
  const cols = COLS.filter(([k]) => (k !== 'ovr' || rows.some((r) => r.ovr !== undefined)) && (k !== 'min' || rows.some((r) => r.min !== null)) && (k !== 'eff' || rows.some((r) => r.eff !== null))
    && (!['p2', 'p3', 'p1', 'ts'].includes(k) || rows.some((r) => val(r, k, per) !== null)));
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    if (sort.k === 'name') return (sort.up ? 1 : -1) * a.name.localeCompare(b.name);
    const x = val(a, sort.k, per), y = val(b, sort.k, per);
    if (x === null && y === null) return a.name.localeCompare(b.name);
    if (x === null) return 1; if (y === null) return -1; // sans valeur : toujours en bas
    return (sort.up ? x - y : y - x) || a.name.localeCompare(b.name);
  }), [rows, sort, per]);
  // Meilleur de l'équipe dans chaque colonne (le plus bas pour les pertes et les fautes), mis en avant dans le tableau
  const lead = useMemo(() => {
    const o: Partial<Record<Key, number>> = {};
    if (rows.length < 2) return o;
    for (const [k] of COLS) { const v = rows.map((r) => val(r, k, per)).filter((x): x is number => x !== null); if (k !== 'ovr' && v.length > 1) o[k] = k === 'bp' || k === 'f' ? Math.min(...v) : Math.max(...v); }
    return o;
  }, [rows, per]);
  const head = (k: Key) => setSort(sort.k === k ? { k, up: !sort.up } : { k, up: UP.has(k) });
  const rated = rows.find((r) => r.ovr !== undefined && ratings?.get(r.pid));
  const legend = rated && ratings ? <RatingNote r={ratings.get(rated.pid)!} /> : null;
  return (<>
    <div className="sb-tools">{left}
      {view === 'cartes' && <label className="sb-sort"><span>{t('Trier par')}</span>
        <select value={sort.k} onChange={(e) => { const k = e.target.value as Key; setSort({ k, up: UP.has(k) }); }}>
          {SORTS.filter((k) => cols.some(([c]) => c === k)).map((k) => <option key={k} value={k}>{t(SORT_LABEL[k])}</option>)}</select></label>}
      {!mode && <div className="seg mini" role="tablist" aria-label={t('Affichage')}>
        <button role="tab" aria-selected={view === 'cartes'} className={view === 'cartes' ? 'on' : ''} onClick={() => pick('cartes')}>{t('Cartes')}</button>
        <button role="tab" aria-selected={view === 'tableau'} className={view === 'tableau' ? 'on' : ''} onClick={() => pick('tableau')}>{t('Tableau')}</button></div>}</div>
    {view === 'tableau' ? <>
      <div className={`card sp stat-table-wrap${mode ? ' k2-wrap' : ''}`}><table className={`stat-table sortable${mode ? ' k2' : ''}`}>
        <thead><tr>{cols.map(([k, l, title]) => <th key={k} title={title ? t(title) : undefined} aria-sort={sort.k === k ? (sort.up ? 'ascending' : 'descending') : 'none'}>
          <button onClick={() => head(k)}>{t(l)}{sort.k === k ? (sort.up ? ' ▲' : ' ▼') : ''}</button></th>)}</tr></thead>
        <tbody>{sorted.map((r) => <tr key={r.pid}>{cols.map(([k]) => k === 'name'
          ? <td key={k}>{!link(r) ? r.name : <a href={link(r)}>{r.name}</a>}{r.badge && <span className="cat-badge">{r.badge}</span>}</td>
          : k === 'ovr' ? <td key={k}>{r.ovr !== undefined ? <Ovr v={r.ovr} small /> : '–'}</td>
          : <td key={k} className={k !== 'n' && k !== 'gp' && lead[k] !== undefined && val(r, k, per) === lead[k] ? 'lead' : undefined}>{k === 'n' ? (mode ? <span className="k2-num">{r.n || '–'}</span> : r.n) : k === 'pts' ? <b>{show(val(r, k, per), k)}</b> : show(val(r, k, per), k, r, per)}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="muted" style={{ fontSize: 13 }}>{t('Touche le titre d’une colonne pour trier.')}</p>
      {legend}
    </> : <><Cards rows={sorted} per={per} th={th} link={link} photos={photos} ratings={ratings} />{legend}</>}
  </>);
}

/** Jauges : chaque chiffre du joueur (par match) comparé à la moyenne des joueurs de l'équipe */
const GAUGES: { k: Key; l: string; low?: boolean }[] = [{ k: 'pts', l: 'Points' }, { k: 'reb', l: 'Rebonds' }, { k: 'pd', l: 'Passes' }, { k: 'in', l: 'Interceptions' },
  { k: 'p2', l: 'Tirs à 2 pts' }, { k: 'p3', l: 'Tirs à 3 pts' }, { k: 'p1', l: 'Lancers francs' }, { k: 'ts', l: 'Réussite réelle' }, { k: 'bp', l: 'Balles perdues', low: true }, { k: 'f', l: 'Fautes', low: true }];
export interface GaugeLine { k: string; l: string; v: number | null; text: string; width: number; level: Level | 'na'; /** réussis / tentés */ sub?: string }
export function gauges(r: BoardRow, all: BoardRow[], th: Th = TH0): GaugeLine[] {
  return GAUGES.map(({ k, l, low }) => {
    const v = val(r, k, 'moy'), vals = all.map((x) => val(x, k, 'moy')).filter((x): x is number => x !== null);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, max = Math.max(...vals, 0);
    const pctK = k === 'p2' || k === 'p3' || k === 'p1';
    // Réussite réelle : en %, couleur comparée à la moyenne de l'équipe (pas de seuil du coach)
    if (k === 'ts') return v === null || all.length < 2 || !vals.length ? { k, l, v, text: v === null ? '–' : show(v, k), width: v === null ? 0 : Math.max(4, Math.round(v * 100)), level: v === null ? 'na' as const : relLevel(1, th) }
      : { k, l, v, text: show(v, k), width: Math.max(4, Math.min(100, Math.round(v * 100))), level: relLevel(avg ? v / avg : 1, th) };
    // Seul (sans le reste de l'équipe pour comparer) : seulement la réussite au tir
    if (v === null || !vals.length || (!pctK && all.length < 2)) return { k, l, v, text: '–', width: 0, level: 'na' as const };
    // Réussite au tir : seuils en % du coach. Le reste : comparé à la moyenne de l'équipe (en dessous pour les pertes et les fautes = mieux)
    // Réussite au tir : nombre de tirs affiché (2/3) ; moins de 10 tentatives : pas de jugement (vert / orange), trop peu pour dire
    const att = k === 'p2' ? [r.sh.m2, r.sh.a2] : k === 'p3' ? [r.sh.m3, r.sh.a3] : k === 'p1' ? [r.sh.m1, r.sh.a1] : null;
    const level = att ? (att[1] < 10 ? 'ok' : pctLevel(v, th[k as 'p2' | 'p3' | 'p1'])) : relLevel(avg ? v / avg : 1, th, low);
    const width = att ? Math.max(4, Math.round(v * 100)) : max ? Math.max(4, Math.round((v / max) * 100)) : 0;
    return { k, l, v, text: show(v, k), width, level, ...(att ? { sub: `${att[0]}/${att[1]}` } : {}) };
  });
}

function Cards({ rows, per, th, link, photos, ratings }: { rows: BoardRow[]; per: 'moy' | 'tot'; th: Th; link: (r: BoardRow) => string | undefined; photos?: Record<string, string>; ratings?: Map<string, PlayerRating> }) {
  return (<>
    <div className="pcards">{rows.map((r) => <PlayerCardNba key={r.pid} r={r} all={rows} per={per} th={th} href={link(r)} photo={photos?.[r.pid]} rating={ratings?.get(r.pid)} />)}</div>
    <p className="muted" style={{ fontSize: 13 }}>{t('Jauges : chaque chiffre par match joué, comparé aux autres joueurs de l’équipe ; tirs : réussite de la saison. Vert : point fort ; bleu : correct ; orange : à travailler. Moins de 3 matchs : à prendre avec prudence.')}</p>
  </>);
}
export function PlayerCardNba({ r, all, per = 'moy', th = TH0, href, photo, rating }: { r: BoardRow; all: BoardRow[]; per?: 'moy' | 'tot'; th?: Th; href?: string; photo?: string; rating?: PlayerRating }) {
  const g = gauges(r, all, th), few = r.gp < 3;
  const rs = r.effShare === undefined ? withShare(all).find((x) => x.pid === r.pid) ?? r : r;
  const kv = (k: Key) => { const x = val(rs, k, per); return x === null ? '–' : show(x, k, rs, per); };
  const body = (<>
    <div className="pc-head">{photo ? <img className="pc-photo" src={photo} alt="" /> : <span className="pc-num">{r.n || '–'}</span>}<span className="grow"><b className="ellipsis">{photo && r.n ? `#${r.n} ` : ''}{r.first}</b>
      <small>{r.gp} {t('MJ')}{r.badge ? ` · ${r.badge}` : ''}{few ? ` · ${t('peu de matchs')}` : ''}</small></span>{rating ? <Ovr v={rating.ovr} /> : <Spark v={r.form} />}</div>
    {r.fg && <SeasonFeats games={r.fg} />}
    <div className="pc-kpis">
      <div><b>{kv('pts')}</b><span>{t('Pts')}</span></div><div><b>{kv('reb')}</b><span>{t('Reb')}</span></div>
      <div><b>{kv('pd')}</b><span>{t('PD')}</span></div><div title={per === 'tot' && rs.effShare != null ? t('Part de l’efficacité de l’équipe sur la saison') : undefined}><b>{kv('eff')}</b><span>{per === 'tot' && rs.effShare != null ? t('Eff % équipe') : t('Eff')}</span></div></div>
    {per === 'tot' && <small className="pc-per">{t('Totaux de la saison')}</small>}
    <div className={`pc-gauges${few ? ' few' : ''}`}>{g.filter((x) => x.level !== 'na').map((x) => (
      <div key={x.k} className={`gauge ${x.level}`}><span className="gl">{t(x.l)}{x.sub && <small className="gsub"> {x.sub}</small>}</span><span className="gb"><i style={{ width: `${x.width}%` }} /></span><span className="gv">{x.text}</span></div>))}</div>
  </>);
  return href ? <a className="pcard" href={href}>{body}</a> : <div className="pcard">{body}</div>;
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

/** Note sur 100 : anneau (comme le tableau de bord), rempli jusqu'à la note, en dégradé selon le niveau */
const OVR_GRAD: Record<string, [string, string]> = { bronze: ['#ffb347', '#ff5f6d'], silver: ['#4facfe', '#2f54ff'], gold: ['#43e97b', '#12a150'], elite: ['#8e5cff', '#ff4fd8'] };
export function Ovr({ v, small, label = 'Note' }: { v: number; small?: boolean; label?: string }) {
  const id = useId(), size = small ? 38 : 58, w = small ? 4 : 6, r = size / 2 - w / 2 - 1, c = 2 * Math.PI * r, m = size / 2, [c1, c2] = OVR_GRAD[tier(v)];
  return (
    <span className={`ovr${small ? ' sm' : ''}`} title={`${t('Note globale sur 100')} : ${v}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c2} /></linearGradient></defs>
        <circle cx={m} cy={m} r={r} fill="none" stroke="var(--fill, rgba(127,127,127,.15))" strokeWidth={w} />
        <circle cx={m} cy={m} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={w} strokeLinecap="round"
          strokeDasharray={`${((Math.max(2, v) / 100) * c).toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${m} ${m})`} />
      </svg>
      <span className="ovr-in"><b style={{ backgroundImage: `linear-gradient(135deg, ${c1}, ${c2})` }}>{v}</b>{!small && <small>{t(label)}</small>}</span>
    </span>
  );
}
/** Explication de la note des joueurs (affichée sous les cartes et le tableau) */
function RatingNote({ r }: { r: PlayerRating }) {
  const w = WEIGHTS;
  return <p className="muted ovr-legend">{r.ref === 'cat'
    ? t('Note sur 100 : rang réel du joueur parmi {n} joueurs de la même catégorie (tous les clubs BeHoop, de façon anonyme). 78 = mieux que 78 % d’entre eux.', { n: r.n })
    : t('Note sur 100 : pas encore assez de joueurs notés dans la catégorie, comparaison avec les {n} joueurs notés de l’équipe. 78 = mieux que 78 % d’entre eux.', { n: r.n })}
    {' '}{t('Par match, à partir de {g} matchs avec feuille de stats. Poids : points {a} %, adresse au tir {b} %, rebonds {c} %, passes {d} %, interceptions {e} %, balles perdues {f} %, contres {g2} %.',
      { g: RATING_MIN_GP, a: w.pts, b: w.adr, c: w.reb, d: w.pd, e: w.in, f: w.bp, g2: w.ct })}</p>;
}

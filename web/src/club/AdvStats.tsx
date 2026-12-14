// Stats avancées (FIBA / NBA) d'un joueur ou de l'équipe : un visuel par famille (tir : anneaux et origine des points ;
// création : balance passes / pertes ; rebonds ; défense ; impact : chiffres clés et parts de l'équipe).
// Toucher une stat ouvre son explication en mots simples et son calcul avec les vrais nombres de la saison.
// Une stat impossible à calculer reste affichée, grisée, avec la raison (feuille officielle sans tirs ratés, rebonds non séparés…).
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';
import { Ring } from '../ui/Ring';
import { Ico } from '../ui/icons';
import { locale } from '../lib/i18n';
import { compareAdv, playerAdvanced, teamAdvanced, type Adv, type AdvGroup, type AdvGame, type Cmp, type TeamCtx, type TeamGame, type Why } from '../../../shared/advanced';
import type { GameLine } from './teamStats';

/** Matchs d'une saison → entrée des stats avancées (tirs ratés connus = efficacité calculée) */
export const advGames = (games: GameLine[]): AdvGame[] => games.map((g) => ({ line: g.line, known: g.eff !== undefined, id: g.gameId, ...(g.court ? { court: g.court } : {}), ...(g.min !== undefined ? { min: g.min } : {}) }));

// label : nom ; title : ce que ça veut dire ; note : le calcul ({a}, {b}… = nombres de la saison)
const AVG = '{a} au total ÷ {b} matchs';
const LBL: { k: string; label: string; title: string; note: string }[] = [
  { k: 'fg', label: 'Réussite aux tirs', title: 'Tous les tirs (à 2 et à 3 points, sans les lancers francs) : la part qui rentre.', note: '{a} paniers réussis ÷ {b} tirs tentés' },
  { k: 'efg', label: 'Réussite pondérée', title: 'Comme la réussite aux tirs, mais un panier à 3 points compte une fois et demie, puisqu’il rapporte plus. Sert à comparer un tireur de loin et un joueur qui marque près du panier.', note: '({a} paniers + 0,5 × {c} paniers à 3 pts) ÷ {b} tirs tentés' },
  { k: 'ts', label: 'Réussite réelle', title: 'Tous les points marqués, lancers francs compris, rapportés aux tirs pris. 50 % = un point par tir en moyenne. La mesure la plus complète de l’adresse.', note: '{a} points ÷ (2 × ({b} tirs + 0,44 × {c} lancers francs))' },
  { k: 'ft', label: 'Lancers francs', title: 'Lancers francs réussis sur lancers tentés.', note: '{a} réussis ÷ {b} tentés' },
  { k: '3par', label: 'Tirs pris à 3 pts', title: 'Sur 100 tirs pris, combien sont tentés à 3 points. Ce n’est pas la réussite à 3 points : c’est la façon de jouer (de loin ou près du panier).', note: '{a} tirs à 3 pts ÷ {b} tirs tentés' },
  { k: 'ftr', label: 'Lancers obtenus par tir', title: 'Combien de lancers francs on obtient pour un tir pris : montre si on attaque le panier et provoque des fautes.', note: '{a} lancers francs tentés ÷ {b} tirs tentés' },
  { k: 'ast', label: 'Passes décisives', title: 'Passes décisives par match.', note: AVG },
  { k: 'astto', label: 'Passes / balles perdues', title: 'Passes décisives pour une balle perdue : au-dessus de 1, on crée plus qu’on ne perd.', note: '{a} passes décisives ÷ {b} balles perdues' },
  { k: 'tov', label: 'Attaques perdues', title: 'Sur 100 attaques qu’il termine (tir, lancers ou perte), combien finissent par une balle perdue. Plus bas = mieux.', note: '{a} pertes ÷ ({b} tirs + 0,44 × {c} lancers + {a} pertes)' },
  { k: 'tovg', label: 'Balles perdues', title: 'Balles perdues par match.', note: AVG },
  { k: 'fd', label: 'Fautes provoquées', title: 'Fautes subies par match (bouton « Faute provoquée » de la feuille).', note: AVG },
  { k: 'reb', label: 'Rebonds', title: 'Rebonds par match.', note: AVG }, { k: 'orb', label: 'Offensifs', title: 'Rebonds offensifs par match.', note: AVG }, { k: 'drb', label: 'Défensifs', title: 'Rebonds défensifs par match.', note: AVG },
  { k: 'rebpct', label: 'Rebonds pris', title: 'Sur tous les rebonds du match (des deux équipes) quand il était sur le terrain, la part qu’il a prise.', note: '{a} rebonds ÷ {b} rebonds disputés' },
  { k: 'orbpct', label: 'Rebonds offensifs pris', title: 'Sur nos tirs ratés, la part des rebonds récupérés par nous.', note: '{a} rebonds offensifs ÷ {b} rebonds possibles' },
  { k: 'drbpct', label: 'Rebonds défensifs pris', title: 'Sur les tirs ratés de l’adversaire, la part des rebonds récupérés par nous.', note: '{a} rebonds défensifs ÷ {b} rebonds possibles' },
  { k: 'stl', label: 'Interceptions', title: 'Interceptions par match.', note: AVG }, { k: 'blk', label: 'Contres', title: 'Contres par match.', note: AVG },
  { k: 'stocks', label: 'Int. + contres', title: 'Interceptions + contres par match : les ballons gagnés en défense.', note: AVG }, { k: 'pf', label: 'Fautes', title: 'Fautes commises par match.', note: AVG },
  { k: 'opts', label: 'Points encaissés', title: 'Points de l’adversaire par match, d’après les scores officiels.', note: '{a} points encaissés ÷ {b} matchs' },
  { k: 'diff', label: 'Écart moyen', title: 'Points marqués (feuille de stats) moins points encaissés (score officiel), par match.', note: '({a} marqués − {b} encaissés) ÷ {c} matchs' },
  { k: 'pir', label: 'Efficacité par match', title: 'Un nombre de points (pas un pourcentage) : tout ce qui aide (points, rebonds, passes, interceptions, contres) moins ce qui coûte (tirs ratés, balles perdues), en moyenne par match.', note: '{a} au total ÷ {b} matchs' },
  { k: 'gmsc', label: 'Indice de match', title: 'Comme l’efficacité, mais chaque action a son poids (un point vaut 1, une passe 0,7, un tir raté −0,7…). Repère : 10 = bon match, 20 = très grand match.', note: '{a} au total ÷ {b} matchs' },
  { k: 'pm', label: '+/- par match', title: 'Écart de points (nos points − ceux de l’adversaire) pendant qu’il était sur le terrain, en moyenne par match.', note: '{a} points d’écart au total ÷ {b} matchs' },
  { k: 'effshare', label: 'Part de l’efficacité de l’équipe', title: 'Sur toute la saison, sa part de l’efficacité totale de l’équipe (c’est « Eff % équipe » de la carte, en Total).', note: '{a} points d’efficacité ÷ {b} pour toute l’équipe' },
  { k: 'ptshare', label: 'Part des points de l’équipe', title: 'Sur toute la saison, la part des points de l’équipe qu’il a marqués (un match manqué compte).', note: '{a} points ÷ {b} points de l’équipe' },
  { k: 'usage', label: 'Attaques terminées', title: 'Sur les matchs qu’il a joués, la part des attaques de l’équipe qu’il termine lui-même (tir, lancers francs ou balle perdue) : son poids dans le jeu.', note: '{a} attaques terminées ÷ {b} pour toute l’équipe' },
  { k: 'pts40', label: 'Points', title: 'Ses points s’il jouait 40 minutes (au moins 20 minutes jouées).', note: '{a} au total ÷ {b} minutes × 40' }, { k: 'reb40', label: 'Rebonds', title: 'Ses rebonds s’il jouait 40 minutes.', note: '{a} au total ÷ {b} minutes × 40' },
  { k: 'ast40', label: 'Passes', title: 'Ses passes décisives s’il jouait 40 minutes.', note: '{a} au total ÷ {b} minutes × 40' }, { k: 'stl40', label: 'Interceptions', title: 'Ses interceptions s’il jouait 40 minutes.', note: '{a} au total ÷ {b} minutes × 40' },
  { k: 'poss', label: 'Attaques par match', title: 'Le nombre de fois où l’équipe a le ballon en attaque dans un match. Une attaque se termine par un tir (sauf si on reprend le rebond offensif : la même attaque continue), des lancers francs ou une balle perdue.', note: '({a} tirs − {b} rebonds offensifs + {c} balles perdues + 0,44 × {d} lancers francs) ÷ {e} matchs' },
  { k: 'ppp', label: 'Points par attaque', title: 'Points marqués en moyenne à chaque attaque : 1,00 = un point par attaque.', note: '{a} points ÷ {b} possessions' },
  { k: 'astfg', label: 'Paniers assistés', title: 'La part des paniers marqués juste après une passe décisive.', note: '{a} passes décisives ÷ {b} paniers réussis' },
  { k: 'ortg', label: 'Points pour 100 attaques', title: 'Points marqués pour 100 attaques : mesure l’attaque sans dépendre du rythme du match.', note: '{a} points ÷ {b} possessions × 100' },
  { k: 'drtg', label: 'Points encaissés pour 100 attaques', title: 'Points encaissés pour 100 attaques de l’adversaire (plus bas = meilleure défense).', note: '{a} points encaissés ÷ {b} possessions adverses × 100' },
  { k: 'net', label: 'Écart pour 100 attaques', title: 'Points marqués moins points encaissés, pour 100 attaques : positif, l’équipe domine.', note: '{a} − {b}' },
  { k: 'oefg', label: 'Réussite adverse', title: 'Réussite pondérée de l’adversaire (un panier à 3 points compte une fois et demie). Plus bas = meilleure défense.', note: '({a} paniers + 0,5 × {c} à 3 pts) ÷ {b} tirs adverses' },
  { k: 'otov', label: 'Attaques perdues par l’adversaire', title: 'Sur 100 attaques de l’adversaire, combien finissent par une balle perdue.', note: '{a} pertes ÷ ({b} tirs + 0,44 × {c} lancers + {a} pertes)' },
];
const HEAD: { k: string; label: string }[] = [{ k: 'tir', label: 'Tir' }, { k: 'creation', label: 'Création' }, { k: 'rebond', label: 'Rebonds' },
  { k: 'defense', label: 'Défense' }, { k: 'impact', label: 'Impact' }, { k: 'per40', label: 'Sur 40 minutes' }, { k: 'attaque', label: 'Attaque' }, { k: 'duel', label: 'Face à l’adversaire' }];
const WHY: { k: string; label: string }[] = [{ k: 'miss', label: 'tirs ratés non notés (feuille officielle importée)' }, { k: 'min', label: 'temps de jeu non suivi' },
  { k: 'split', label: 'rebonds offensifs et défensifs non séparés' }, { k: 'team', label: 'demande les stats de toute l’équipe' }, { k: 'none', label: 'aucune balle perdue' },
  { k: 'opp', label: 'actions de l’adversaire ou changements non suivis' }, { k: 'nofd', label: 'aucune notée' }, { k: 'res', label: 'pas encore de score officiel' }];
/** Ce qui manque pour avoir la stat */
const NEED: { k: string; note: string }[] = [
  { k: 'miss', note: 'Il faut les tirs ratés : feuille tenue dans BeHoop, ou fichier avec les tirs tentés.' },
  { k: 'min', note: 'Il faut les minutes : entrées / sorties notées sur la feuille, ou colonne minutes dans le fichier.' },
  { k: 'split', note: 'Il faut séparer les rebonds offensifs et défensifs (boutons « Rebond off. » et « Rebond déf. » de la feuille, ou deux colonnes dans le fichier). Sans ça, le chiffre serait faux : on ne l’affiche pas.' },
  { k: 'opp', note: 'Il faut noter les actions de l’adversaire (carte « Adversaire » de la feuille) et les entrées / sorties des joueurs.' },
];
const lb = (k: string) => LBL.find((x) => x.k === k)!;
const why = (w?: Why) => t(WHY.find((x) => x.k === w)?.label ?? '');
const num = (v: number, d = 1) => v.toLocaleString(locale(), { maximumFractionDigits: d });
const fmt = (a: Adv) => (a.v === null ? '–' : a.fmt === 'pct' ? `${Math.round(a.v * 100)} %` : a.fmt === 'ratio' ? a.v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : a.fmt === 'signed' ? `${a.v > 0 ? '+' : a.v < 0 ? '−' : ''}${num(Math.abs(a.v))}` : num(a.v));
const it = (g: AdvGroup, k: string) => g.items.find((x) => x.k === k);

type Pick = (k: string) => void;
/** Comparaison affichée : coéquipiers (couleurs vert / orange) ou progression (3 derniers matchs contre les précédents : flèches) */
export interface Compare { by: 'mates' | 'trend'; map: Map<string, Cmp> }
const byDate = (g: GameLine[]) => [...g].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
/** Stats avancées d'un joueur, comparées à ses coéquipiers (mates : saisons des autres joueurs, staff) ou à ses matchs précédents */
export function playerView(games: GameLine[], o: { team?: TeamCtx; mates?: GameLine[][]; rel?: [number, number] } = {}): { groups: AdvGroup[]; cmp?: Compare } {
  const groups = playerAdvanced(advGames(games), o.team);
  const others = (o.mates ?? []).filter((m) => m.length >= 2).map((m) => playerAdvanced(advGames(m)));
  if (games.length >= 2 && others.length >= 3) return { groups, cmp: { by: 'mates', map: compareAdv(groups, others, { minRefs: 3, rel: o.rel }) } };
  const s = byDate(games);
  if (s.length >= 5) return { groups, cmp: { by: 'trend', map: compareAdv(playerAdvanced(advGames(s.slice(-3))), [playerAdvanced(advGames(s.slice(0, -3)))], { rel: [115, 85] }) } };
  return { groups };
}
/** Stats avancées de l'équipe, et sa progression (3 derniers matchs contre les précédents) */
export function teamView(games: (TeamGame & { d?: string })[]): { groups: AdvGroup[]; cmp?: Compare } {
  const groups = teamAdvanced(games), s = [...games].sort((a, b) => (a.d ?? '').localeCompare(b.d ?? ''));
  if (s.length < 5) return { groups };
  return { groups, cmp: { by: 'trend', map: compareAdv(teamAdvanced(s.slice(-3)), [teamAdvanced(s.slice(0, -3))], { rel: [115, 85] }) } };
}
const fmtV = (v: number, f: Adv['fmt']) => fmt({ k: '', v, fmt: f });
/** Progression : la flèche suit le chiffre (il monte / il baisse), la couleur dit si c'est mieux (vert) ou moins bien (orange) */
function Arrow({ x }: { x?: Cmp }) {
  if (!x || x.level === 'ok') return null;
  const up = x.v >= x.ref;
  return <span className={`adv-arrow ${x.level}`} aria-label={t(x.level === 'fort' ? 'mieux' : 'moins bien')}><Ico n={up ? 'trendUp' : 'trendDown'} /></span>;
}

function Tile({ a, big, on, c }: { a?: Adv; big?: boolean; on: Pick; c?: Compare }) {
  if (!a) return null;
  const l = lb(a.k), x = c?.map.get(a.k), lv = x && x.level !== 'ok' ? x.level : null;
  return <button type="button" className={`adv-tile${big ? ' big' : ''}${lv && c?.by === 'mates' ? ` ${lv}` : ''}`} onClick={() => on(a.k)}>
    <b>{fmt(a)}{c?.by === 'trend' && <Arrow x={x} />}</b><span>{t(l.label)}</span></button>;
}
function Share({ a, on, c }: { a: Adv; on: Pick; c?: Compare }) {
  const x = c?.map.get(a.k), lv = x && x.level !== 'ok' ? x.level : null;
  return <button type="button" className={`adv-share${lv && c?.by === 'mates' ? ` ${lv}` : ''}`} onClick={() => on(a.k)}><span>{t(lb(a.k).label)}</span>
    <span className="adv-track"><i style={{ width: `${Math.min(100, Math.round((a.v ?? 0) * 100))}%` }} /></span><b>{fmt(a)}{c?.by === 'trend' && <Arrow x={x} />}</b></button>;
}
/** Stats impossibles à calculer : une seule ligne discrète (touche un nom pour savoir pourquoi) */
function NaLine({ items, on }: { items: Adv[]; on: Pick }) {
  if (!items.length) return null;
  return <div className="adv-na"><span>{t('Pas disponible :')}</span> {items.map((a, i) => <button type="button" key={a.k} onClick={() => on(a.k)}>{t(lb(a.k).label)}{i < items.length - 1 ? ',' : ''}</button>)}</div>;
}
function Bar({ parts }: { parts: { v: number; c: string; label: string }[] }) {
  return <div className="adv-bar">{parts.filter((p) => p.v > 0).map((p) => <i key={p.label} style={{ flex: p.v, background: p.c }} />)}</div>;
}
function Legend({ parts }: { parts: { v: number; c: string; label: string }[] }) {
  return <div className="adv-leg">{parts.map((p) => <span key={p.label}><i style={{ background: p.c }} />{p.label} {Math.round(p.v * 100)} %</span>)}</div>;
}
/** Explication d'une stat touchée : ce que ça veut dire, le calcul avec les nombres de la saison, et la comparaison */
function Explain({ a, c, onClose }: { a: Adv; c?: Compare; onClose: () => void }) {
  const l = lb(a.k), need = NEED.find((x) => x.k === a.why), x = c?.map.get(a.k);
  const n = Object.fromEntries(Object.entries(a.n ?? {}).map(([k, v]) => [k, num(v)]));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }, [a.k]);
  return <div ref={ref} className="adv-explain" role="region" aria-label={t(l.label)}>
    <div className="hstack"><b style={{ flex: 1 }}>{t(l.label)} : {fmt(a)}</b><button type="button" className="btn small ghost" onClick={onClose} aria-label={t('Fermer')}>✕</button></div>
    <p>{t(l.title)}</p>
    {a.v !== null && a.n ? <p className="adv-calc">{t('Calcul')} : {t(l.note, n)} = <b>{fmt(a)}</b></p>
      : <p className="adv-calc">{why(a.why)}{need ? <><br />{t(need.note)}</> : null}</p>}
    {x && <p className={`adv-cmp ${x.level}`}>{c!.by === 'mates'
      ? t('Coéquipiers (médiane) : {r}. {v}', { r: fmtV(x.ref, x.fmt), v: t(x.level === 'fort' ? 'Point fort.' : x.level === 'travail' ? 'À améliorer.' : 'Dans la moyenne.') })
      : t('3 derniers matchs : {a} · matchs précédents : {r}. {v}', { a: fmtV(x.v, x.fmt), r: fmtV(x.ref, x.fmt), v: t(x.level === 'fort' ? 'Mieux.' : x.level === 'travail' ? 'Moins bien.' : 'Stable.') })}</p>}
  </div>;
}
/** En bref : les 3 plus nets points forts et points à améliorer (ou en progrès / en baisse) */
function Summary({ c, on, team }: { c: Compare; on: (k: string) => void; team: boolean }) {
  const all = [...c.map].filter(([k]) => LBL.some((x) => x.k === k));
  const up = all.filter(([, x]) => x.level === 'fort').sort((a, b) => b[1].d - a[1].d).slice(0, 3);
  const down = all.filter(([, x]) => x.level === 'travail').sort((a, b) => a[1].d - b[1].d).slice(0, 3);
  const mates = c.by === 'mates';
  const row = ([k, x]: [string, Cmp]) => <button type="button" key={k} className="adv-sum-i" onClick={() => on(k)}>
    <span>{t(lb(k).label)}</span><b>{fmtV(mates ? x.v : x.v, x.fmt)}</b><small>{mates ? t('équipe {r}', { r: fmtV(x.ref, x.fmt) }) : t('avant {r}', { r: fmtV(x.ref, x.fmt) })}</small></button>;
  return <div className="card sp adv-sum">
    <div className="adv-h">{t('En bref')}</div>
    <p className="muted" style={{ margin: '0 0 8px', fontSize: 13 }}>{mates ? t('Comparé à ses coéquipiers (sur la saison).') : team ? t('Les 3 derniers matchs comparés aux précédents.') : t('Ses 3 derniers matchs comparés aux précédents.')}</p>
    <div className="adv-sum-cols">
      <div className="adv-sum-col fort"><div className="adv-sum-t"><Ico n={mates ? 'checkCircle' : 'trendUp'} />{mates ? t('Points forts') : t('En progrès')}</div>{up.length ? up.map(row) : <small className="muted">{t('Rien qui ressort nettement.')}</small>}</div>
      <div className="adv-sum-col travail"><div className="adv-sum-t"><Ico n={mates ? 'target' : 'alert'} />{mates ? t('À améliorer') : t('À surveiller')}</div>{down.length ? down.map(row) : <small className="muted">{t('Rien qui ressort nettement.')}</small>}</div>
    </div>
  </div>;
}

export function AdvStats({ groups, title = 'Stats avancées', cmp, team = false }: { groups: AdvGroup[]; title?: string; cmp?: Compare; team?: boolean }) {
  const [open, setOpen] = useState<string | null>(null); // « groupe:stat »
  // Résumé : ouvre la stat dans son groupe
  const openKey = (k: string) => { const g = groups.find((x) => x.items.some((a) => a.k === k)); if (g) setOpen(`${g.k}:${k}`); };
  return (
    <div className="adv">
      <h3 className="group-title mt">{t(title)}</h3>
      {cmp && <Summary c={cmp} on={openKey} team={team} />}
      {cmp?.by === 'mates' && <div className="adv-key"><i className="fort" />{t('point fort')}<i className="travail" />{t('à améliorer')}<span className="muted">{t('(comparé aux coéquipiers)')}</span></div>}
      {cmp?.by === 'trend' && <div className="adv-key"><Ico n="trendUp" /><Ico n="trendDown" /><span>{t('évolution sur les 3 derniers matchs :')}</span><i className="fort" />{t('mieux')}<i className="travail" />{t('moins bien')}</div>}
      {groups.map((g0) => {
        // Parent : pas de parts de l'équipe (il ne voit que les stats de son enfant)
        const g = { ...g0, items: g0.items.filter((x) => x.why !== 'team') };
        const on: Pick = (k) => setOpen(open === `${g.k}:${k}` ? null : `${g.k}:${k}`);
        const cur = open?.startsWith(`${g.k}:`) ? it(g, open.slice(g.k.length + 1)) : undefined;
        const ok = (a?: Adv) => !!a && a.v !== null;
        const na = g.items.filter((a) => a.v === null);
        const head = <div className="adv-h">{t(HEAD.find((h) => h.k === g.k)!.label)}</div>;
        const ex = cur ? <Explain a={cur} c={cmp} onClose={() => setOpen(null)} /> : null;
        const tiles = (ks: string[], big?: (k: string) => boolean) => { const l = ks.map((k) => it(g, k)).filter(ok) as Adv[]; return l.length ? <div className="adv-tiles">{l.map((a) => <Tile key={a.k} a={a} big={big?.(a.k)} on={on} c={cmp} />)}</div> : null; };
        if (g.k === 'duel' && g.items.every((x) => x.v === null && x.why === 'opp')) return <div key={g.k} className="card sp adv-g">{head}
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{t('Notes offensive et défensive, rebonds disputés, réussite et pertes de l’adversaire : il faut noter ses actions (carte « Adversaire » de la feuille), avec les entrées / sorties des joueurs pour le +/-.')}</p></div>;
        if (g.k === 'tir') {
          const o = g.origin, parts = o ? [{ v: o.two, c: '#3355ff', label: t('2 pts') }, { v: o.three, c: '#f26a1b', label: t('3 pts') }, { v: o.ft, c: '#1f9d55', label: t('LF') }] : [];
          const rings = ['fg', 'efg', 'ts', 'ft'].map((k) => it(g, k)!).filter(ok);
          return <div key={g.k} className="card sp adv-g">{head}
            {rings.length > 0 && <div className="adv-rings">{rings.map((a) => { const x = cmp?.map.get(a.k), lv = cmp?.by === 'mates' && x && x.level !== 'ok' ? x.level : undefined;
              return <button type="button" key={a.k} onClick={() => on(a.k)}><Ring value={fmt(a)} fill={a.v ?? 0} level={lv} label={t(lb(a.k).label)} size={62} />
                {cmp?.by === 'trend' && <Arrow x={x} />}</button>; })}</div>}
            {ex}
            {o && <><div className="adv-sub">{t('Origine des points')}</div><Bar parts={parts} /><Legend parts={parts} /></>}
            {tiles(['3par', 'ftr'])}<NaLine items={na} on={on} /></div>;
        }
        if (g.k === 'creation') {
          const r = it(g, 'astto')!;
          return <div key={g.k} className="card sp adv-g">{head}
            {tiles(g.items.map((a) => a.k), (k) => k === 'ast' || k === 'astto')}
            {ex}
            {r.v !== null && <><div className="adv-sub">{t('Passes décisives contre balles perdues')}</div>
              <Bar parts={[{ v: r.v / (r.v + 1), c: '#1f9d55', label: t('Passes décisives') }, { v: 1 / (r.v + 1), c: '#f08c1e', label: t('Balles perdues') }]} /></>}
            <NaLine items={na} on={on} /></div>;
        }
        if (g.k === 'rebond') {
          const o = it(g, 'orb')!, d = it(g, 'drb')!, s = (o.v ?? 0) + (d.v ?? 0);
          return <div key={g.k} className="card sp adv-g">{head}
            {tiles(['reb', 'orb', 'drb'], (k) => k === 'reb')}
            {ex}
            {s > 0 && <><Bar parts={[{ v: o.v! / s, c: '#f26a1b', label: t('Offensifs') }, { v: d.v! / s, c: '#3355ff', label: t('Défensifs') }]} />
              <Legend parts={[{ v: o.v! / s, c: '#f26a1b', label: t('Offensifs') }, { v: d.v! / s, c: '#3355ff', label: t('Défensifs') }]} /></>}
            {['rebpct', 'orbpct', 'drbpct'].map((k) => it(g, k)).filter(ok).map((a) => <Share key={a!.k} a={a!} on={on} c={cmp} />)}
            <NaLine items={na} on={on} /></div>;
        }
        if (g.k === 'impact') {
          const shares = g.items.filter((a) => (a.k === 'effshare' || a.k === 'ptshare' || a.k === 'usage') && ok(a));
          return <div key={g.k} className="card sp adv-g">{head}
            {tiles(['pir', 'gmsc', 'pm'], () => true)}
            {shares.map((a) => <Share key={a.k} a={a} on={on} c={cmp} />)}{ex}<NaLine items={na} on={on} /></div>;
        }
        if (g.k === 'duel') {
          return <div key={g.k} className="card sp adv-g">{head}
            {tiles(['ortg', 'drtg', 'net'], () => true)}
            {['orbpct', 'drbpct'].map((k) => it(g, k)).filter(ok).map((a) => <Share key={a!.k} a={a!} on={on} c={cmp} />)}
            {tiles(['oefg', 'otov'])}{ex}<NaLine items={na} on={on} /></div>;
        }
        return <div key={g.k} className="card sp adv-g">{head}
          {tiles(g.items.map((a) => a.k), (k) => g.k === 'defense' && (k === 'opts' || k === 'diff'))}{ex}<NaLine items={na} on={on} /></div>;
      })}
      <p className="muted" style={{ fontSize: 12.5 }}>{t('Touche une stat : son explication et son calcul avec les chiffres de la saison s’affichent. Sur la saison choisie (championnat, amicaux ou tout).')}</p>
    </div>
  );
}

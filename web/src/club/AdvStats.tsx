// Stats avancées (FIBA / NBA) d'un joueur ou de l'équipe : un visuel par famille (tir : anneaux et origine des points ;
// création : balance passes / pertes ; rebonds ; défense ; impact : chiffres clés et parts de l'équipe).
// Toucher une stat ouvre son explication en mots simples et son calcul avec les vrais nombres de la saison.
// Une stat impossible à calculer reste affichée, grisée, avec la raison (feuille officielle sans tirs ratés, rebonds non séparés…).
import { useState } from 'react';
import { t } from '../lib/i18n';
import { Ring } from '../ui/Ring';
import type { Adv, AdvGroup, AdvGame, Why } from '../../../shared/advanced';
import type { GameLine } from './teamStats';

/** Matchs d'une saison → entrée des stats avancées (tirs ratés connus = efficacité calculée) */
export const advGames = (games: GameLine[]): AdvGame[] => games.map((g) => ({ line: g.line, known: g.eff !== undefined, id: g.gameId, ...(g.court ? { court: g.court } : {}), ...(g.min !== undefined ? { min: g.min } : {}) }));

// label : nom ; title : ce que ça veut dire ; note : le calcul ({a}, {b}… = nombres de la saison)
const AVG = '{a} au total ÷ {b} matchs';
const LBL: { k: string; label: string; title: string; note: string }[] = [
  { k: 'fg', label: 'Tirs du terrain', title: 'Sur 10 tirs (à 2 ou 3 points, sans les lancers francs), combien rentrent.', note: '{a} paniers réussis ÷ {b} tirs tentés' },
  { k: 'efg', label: 'eFG %', title: 'Comme la réussite aux tirs, mais un panier à 3 points compte une fois et demie, puisqu’il rapporte plus.', note: '({a} paniers + 0,5 × {c} paniers à 3 pts) ÷ {b} tirs tentés' },
  { k: 'ts', label: 'TS %', title: 'Réussite réelle : tous les points marqués, lancers francs compris, rapportés aux tirs pris. 50 % = un point par tir, en moyenne.', note: '{a} points ÷ (2 × ({b} tirs + 0,44 × {c} lancers francs))' },
  { k: 'ft', label: 'Lancers francs', title: 'Lancers francs réussis sur lancers tentés.', note: '{a} réussis ÷ {b} tentés' },
  { k: '3par', label: 'Part des tirs à 3 pts', title: 'Sur tous les tirs pris, la part tentée à 3 points.', note: '{a} tirs à 3 pts ÷ {b} tirs tentés' },
  { k: 'ftr', label: 'Lancers obtenus par tir', title: 'Combien de lancers francs on obtient pour un tir pris : montre si on attaque le panier et provoque des fautes.', note: '{a} lancers francs tentés ÷ {b} tirs tentés' },
  { k: 'ast', label: 'Passes décisives', title: 'Passes décisives par match.', note: AVG },
  { k: 'astto', label: 'Passes / balles perdues', title: 'Passes décisives pour une balle perdue : au-dessus de 1, on crée plus qu’on ne perd.', note: '{a} passes décisives ÷ {b} balles perdues' },
  { k: 'tov', label: 'Balles perdues %', title: 'Sur 100 attaques terminées (tir, lancers ou perte), combien finissent par une balle perdue.', note: '{a} pertes ÷ ({b} tirs + 0,44 × {c} lancers + {a} pertes)' },
  { k: 'tovg', label: 'Balles perdues', title: 'Balles perdues par match.', note: AVG },
  { k: 'fd', label: 'Fautes provoquées', title: 'Fautes subies par match (bouton « Faute provoquée » de la feuille).', note: AVG },
  { k: 'reb', label: 'Rebonds', title: 'Rebonds par match.', note: AVG }, { k: 'orb', label: 'Offensifs', title: 'Rebonds offensifs par match.', note: AVG }, { k: 'drb', label: 'Défensifs', title: 'Rebonds défensifs par match.', note: AVG },
  { k: 'rebpct', label: 'Rebonds pris', title: 'Sur tous les rebonds du match (des deux équipes) quand il était sur le terrain, la part qu’il a prise.', note: '{a} rebonds ÷ {b} rebonds disputés' },
  { k: 'orbpct', label: 'Rebonds offensifs pris', title: 'Sur nos tirs ratés, la part des rebonds récupérés par nous.', note: '{a} rebonds offensifs ÷ {b} rebonds possibles' },
  { k: 'drbpct', label: 'Rebonds défensifs pris', title: 'Sur les tirs ratés de l’adversaire, la part des rebonds récupérés par nous.', note: '{a} rebonds défensifs ÷ {b} rebonds possibles' },
  { k: 'stl', label: 'Interceptions', title: 'Interceptions par match.', note: AVG }, { k: 'blk', label: 'Contres', title: 'Contres par match.', note: AVG },
  { k: 'stocks', label: 'Int. + contres', title: 'Interceptions + contres par match : les ballons gagnés en défense.', note: AVG }, { k: 'pf', label: 'Fautes', title: 'Fautes commises par match.', note: AVG },
  { k: 'opts', label: 'Points encaissés', title: 'Points de l’adversaire par match, d’après les scores officiels.', note: '{a} points encaissés ÷ {b} matchs' },
  { k: 'diff', label: 'Écart moyen', title: 'Points marqués moins points encaissés, par match (scores officiels).', note: '({a} marqués − {b} encaissés) ÷ {c} matchs' },
  { k: 'pir', label: 'Efficacité (PIR)', title: 'Indice FIBA par match : tout ce qui aide (points, rebonds, passes, interceptions, contres) moins ce qui coûte (tirs ratés, balles perdues).', note: '{a} au total ÷ {b} matchs' },
  { k: 'gmsc', label: 'Game Score', title: 'Indice NBA par match : chaque action a un poids (un point vaut 1, une passe 0,7, un tir raté −0,7…). 10 = bon match, 20 = très grand match.', note: '{a} au total ÷ {b} matchs' },
  { k: 'pm', label: '+/- par match', title: 'Écart de points (nos points − ceux de l’adversaire) pendant qu’il était sur le terrain, en moyenne par match.', note: '{a} points d’écart au total ÷ {b} matchs' },
  { k: 'ptshare', label: 'Part des points de l’équipe', title: 'La part des points de l’équipe qu’il a marqués, sur les matchs qu’il a joués.', note: '{a} points ÷ {b} points de l’équipe' },
  { k: 'usage', label: 'Possessions utilisées', title: 'La part des attaques de l’équipe qu’il termine lui-même (tir, lancers francs ou balle perdue).', note: '{a} attaques terminées ÷ {b} pour toute l’équipe' },
  { k: 'pts40', label: 'Points', title: 'Ses points s’il jouait 40 minutes (au moins 20 minutes jouées).', note: '{a} au total ÷ {b} minutes × 40' }, { k: 'reb40', label: 'Rebonds', title: 'Ses rebonds s’il jouait 40 minutes.', note: '{a} au total ÷ {b} minutes × 40' },
  { k: 'ast40', label: 'Passes', title: 'Ses passes décisives s’il jouait 40 minutes.', note: '{a} au total ÷ {b} minutes × 40' }, { k: 'stl40', label: 'Interceptions', title: 'Ses interceptions s’il jouait 40 minutes.', note: '{a} au total ÷ {b} minutes × 40' },
  { k: 'poss', label: 'Possessions par match', title: 'Le nombre de fois où l’équipe a le ballon en attaque dans un match. Une attaque se termine par un tir (sauf si on reprend le rebond offensif : la même attaque continue), des lancers francs ou une balle perdue.', note: '({a} tirs − {b} rebonds offensifs + {c} balles perdues + 0,44 × {d} lancers francs) ÷ {e} matchs' },
  { k: 'ppp', label: 'Points par possession', title: 'Points marqués en moyenne à chaque attaque : 1,00 = un point par attaque.', note: '{a} points ÷ {b} possessions' },
  { k: 'astfg', label: 'Paniers assistés', title: 'La part des paniers marqués juste après une passe décisive.', note: '{a} passes décisives ÷ {b} paniers réussis' },
  { k: 'ortg', label: 'Note offensive', title: 'Points marqués pour 100 attaques.', note: '{a} points ÷ {b} possessions × 100' },
  { k: 'drtg', label: 'Note défensive', title: 'Points encaissés pour 100 attaques de l’adversaire (plus bas = meilleure défense).', note: '{a} points encaissés ÷ {b} possessions adverses × 100' },
  { k: 'net', label: 'Écart pour 100 possessions', title: 'Note offensive moins note défensive : positif, l’équipe domine.', note: '{a} − {b}' },
  { k: 'oefg', label: 'eFG % adverse', title: 'Réussite effective de l’adversaire (plus bas = meilleure défense).', note: '({a} paniers + 0,5 × {c} à 3 pts) ÷ {b} tirs adverses' },
  { k: 'otov', label: 'Pertes adverses %', title: 'Sur 100 attaques de l’adversaire, combien finissent par une balle perdue.', note: '{a} pertes ÷ ({b} tirs + 0,44 × {c} lancers + {a} pertes)' },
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
const num = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const fmt = (a: Adv) => (a.v === null ? '–' : a.fmt === 'pct' ? `${Math.round(a.v * 100)} %` : a.fmt === 'ratio' ? a.v.toFixed(2).replace('.', ',') : a.fmt === 'signed' ? `${a.v > 0 ? '+' : a.v < 0 ? '−' : ''}${num(Math.abs(a.v))}` : num(a.v));
const it = (g: AdvGroup, k: string) => g.items.find((x) => x.k === k);

type Pick = (k: string) => void;
function Tile({ a, big, on }: { a?: Adv; big?: boolean; on: Pick }) {
  if (!a) return null;
  const l = lb(a.k);
  return <button type="button" className={`adv-tile${a.v === null ? ' na' : ''}${big ? ' big' : ''}`} onClick={() => on(a.k)}>
    <b>{fmt(a)}</b><span>{t(l.label)}</span>{a.v === null && a.why && <small>{why(a.why)}</small>}</button>;
}
function Share({ a, on }: { a: Adv; on: Pick }) {
  return <button type="button" className={`adv-share${a.v === null ? ' na' : ''}`} onClick={() => on(a.k)}><span>{t(lb(a.k).label)}</span>
    <span className="adv-track"><i style={{ width: `${Math.min(100, Math.round((a.v ?? 0) * 100))}%` }} /></span><b>{fmt(a)}</b>{a.v === null && <small>{why(a.why)}</small>}</button>;
}
function Bar({ parts }: { parts: { v: number; c: string; label: string }[] }) {
  return <div className="adv-bar">{parts.filter((p) => p.v > 0).map((p) => <i key={p.label} style={{ flex: p.v, background: p.c }} />)}</div>;
}
function Legend({ parts }: { parts: { v: number; c: string; label: string }[] }) {
  return <div className="adv-leg">{parts.map((p) => <span key={p.label}><i style={{ background: p.c }} />{p.label} {Math.round(p.v * 100)} %</span>)}</div>;
}
/** Explication d'une stat touchée : ce que ça veut dire, et le calcul avec les nombres de la saison */
function Explain({ a, onClose }: { a: Adv; onClose: () => void }) {
  const l = lb(a.k), need = NEED.find((x) => x.k === a.why);
  const n = Object.fromEntries(Object.entries(a.n ?? {}).map(([k, v]) => [k, num(v)]));
  return <div className="adv-explain" role="region" aria-label={t(l.label)}>
    <div className="hstack"><b style={{ flex: 1 }}>{t(l.label)} : {fmt(a)}</b><button type="button" className="btn small ghost" onClick={onClose} aria-label={t('Fermer')}>✕</button></div>
    <p>{t(l.title)}</p>
    {a.v !== null && a.n ? <p className="adv-calc">{t('Calcul')} : {t(l.note, n)} = <b>{fmt(a)}</b></p>
      : <p className="adv-calc">{why(a.why)}{need ? <><br />{t(need.note)}</> : null}</p>}
  </div>;
}

export function AdvStats({ groups, title = 'Stats avancées' }: { groups: AdvGroup[]; title?: string }) {
  const [open, setOpen] = useState<string | null>(null); // « groupe:stat »
  return (
    <div className="adv">
      <h3 className="group-title mt">{t(title)}</h3>
      {groups.map((g0) => {
        // Parent : pas de parts de l'équipe (il ne voit que les stats de son enfant)
        const g = { ...g0, items: g0.items.filter((x) => x.why !== 'team') };
        const on: Pick = (k) => setOpen(open === `${g.k}:${k}` ? null : `${g.k}:${k}`);
        const cur = open?.startsWith(`${g.k}:`) ? it(g, open.slice(g.k.length + 1)) : undefined;
        const head = <div className="adv-h">{t(HEAD.find((h) => h.k === g.k)!.label)}</div>;
        const ex = cur ? <Explain a={cur} onClose={() => setOpen(null)} /> : null;
        if (g.k === 'tir') {
          const o = g.origin, parts = o ? [{ v: o.two, c: '#3355ff', label: t('2 pts') }, { v: o.three, c: '#f26a1b', label: t('3 pts') }, { v: o.ft, c: '#1f9d55', label: t('LF') }] : [];
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-rings">{['fg', 'efg', 'ts', 'ft'].map((k) => { const a = it(g, k)!; return <button type="button" key={k} onClick={() => on(k)}><Ring value={fmt(a)} fill={a.v ?? 0} label={t(lb(k).label)} size={62} /></button>; })}</div>
            {it(g, 'ts')!.v === null && <small className="adv-why">{why('miss')}</small>}
            {ex}
            {o && <><div className="adv-sub">{t('Origine des points')}</div><Bar parts={parts} /><Legend parts={parts} /></>}
            <div className="adv-tiles"><Tile a={it(g, '3par')} on={on} /><Tile a={it(g, 'ftr')} on={on} /></div></div>;
        }
        if (g.k === 'creation') {
          const r = it(g, 'astto')!;
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles">{g.items.map((a) => <Tile key={a.k} a={a} big={a.k === 'ast' || a.k === 'astto'} on={on} />)}</div>
            {ex}
            {r.v !== null && <><div className="adv-sub">{t('Passes décisives contre balles perdues')}</div>
              <Bar parts={[{ v: r.v / (r.v + 1), c: '#1f9d55', label: t('Passes décisives') }, { v: 1 / (r.v + 1), c: '#f08c1e', label: t('Balles perdues') }]} /></>}</div>;
        }
        if (g.k === 'rebond') {
          const o = it(g, 'orb')!, d = it(g, 'drb')!, s = (o.v ?? 0) + (d.v ?? 0);
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles"><Tile a={it(g, 'reb')} big on={on} /><Tile a={o} on={on} /><Tile a={d} on={on} /></div>
            {ex}
            {s > 0 && <><Bar parts={[{ v: o.v! / s, c: '#f26a1b', label: t('Offensifs') }, { v: d.v! / s, c: '#3355ff', label: t('Défensifs') }]} />
              <Legend parts={[{ v: o.v! / s, c: '#f26a1b', label: t('Offensifs') }, { v: d.v! / s, c: '#3355ff', label: t('Défensifs') }]} /></>}
            {['rebpct', 'orbpct', 'drbpct'].map((k) => it(g, k)).filter((a): a is Adv => !!a).map((a) => <Share key={a.k} a={a} on={on} />)}</div>;
        }
        if (g.k === 'impact') {
          const shares = g.items.filter((a) => a.k === 'ptshare' || a.k === 'usage');
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles">{g.items.filter((a) => !shares.includes(a)).map((a) => <Tile key={a.k} a={a} big on={on} />)}</div>
            {shares.map((a) => <Share key={a.k} a={a} on={on} />)}{ex}</div>;
        }
        if (g.k === 'duel') {
          // Rien de suivi : une seule explication au lieu de cases vides
          if (g.items.every((x) => x.v === null && x.why === 'opp')) return <div key={g.k} className="card sp adv-g">{head}
            <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{t('Notes offensive et défensive, rebonds disputés, réussite et pertes de l’adversaire : il faut noter ses actions (carte « Adversaire » de la feuille), avec les entrées / sorties des joueurs pour le +/-.')}</p></div>;
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles">{['ortg', 'drtg', 'net'].map((k) => <Tile key={k} a={it(g, k)} big on={on} />)}</div>
            {['orbpct', 'drbpct'].map((k) => <Share key={k} a={it(g, k)!} on={on} />)}
            <div className="adv-tiles"><Tile a={it(g, 'oefg')} on={on} /><Tile a={it(g, 'otov')} on={on} /></div>{ex}</div>;
        }
        return <div key={g.k} className="card sp adv-g">{head}
          <div className="adv-tiles">{g.items.map((a) => <Tile key={a.k} a={a} big={g.k === 'defense' && (a.k === 'opts' || a.k === 'diff')} on={on} />)}</div>{ex}</div>;
      })}
      <p className="muted" style={{ fontSize: 12.5 }}>{t('Touche une stat : son explication et son calcul avec les chiffres de la saison s’affichent. Sur la saison choisie (championnat, amicaux ou tout).')}</p>
    </div>
  );
}

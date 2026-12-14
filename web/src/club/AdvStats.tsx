// Stats avancées (FIBA / NBA) d'un joueur ou de l'équipe : un visuel par famille (tir : anneaux et origine des points ;
// création : balance passes / pertes ; rebonds : offensifs / défensifs ; défense : tuiles ; impact : chiffres clés et parts de l'équipe).
// Une stat impossible à calculer reste affichée, grisée, avec la raison (feuille officielle sans tirs ratés, temps de jeu non suivi…).
import { t } from '../lib/i18n';
import { Ring } from '../ui/Ring';
import type { Adv, AdvGroup, AdvGame, Why } from '../../../shared/advanced';
import type { GameLine } from './teamStats';

/** Matchs d'une saison → entrée des stats avancées (tirs ratés connus = efficacité calculée) */
export const advGames = (games: GameLine[]): AdvGame[] => games.map((g) => ({ line: g.line, known: g.eff !== undefined, id: g.gameId, ...(g.court ? { court: g.court } : {}), ...(g.min !== undefined ? { min: g.min } : {}) }));

const LBL: { k: string; label: string; title: string }[] = [
  { k: 'fg', label: 'Tirs du terrain', title: 'Tirs réussis ÷ tirs tentés (2 et 3 points, sans les lancers francs).' },
  { k: 'efg', label: 'eFG %', title: 'Réussite effective : un panier à 3 points compte 1,5 panier. (réussis + 0,5 × 3 pts réussis) ÷ tirs tentés.' },
  { k: 'ts', label: 'TS %', title: 'Réussite réelle : points ÷ (2 × (tirs tentés + 0,44 × lancers francs tentés)).' },
  { k: 'ft', label: 'Lancers francs', title: 'Lancers francs réussis ÷ tentés.' },
  { k: '3par', label: 'Part des tirs à 3 pts', title: 'Tirs à 3 points tentés ÷ tous les tirs tentés.' },
  { k: 'ftr', label: 'Lancers obtenus par tir', title: 'Lancers francs tentés ÷ tirs tentés : la capacité à provoquer des fautes.' },
  { k: 'ast', label: 'Passes décisives', title: 'Par match.' },
  { k: 'astto', label: 'Passes / balles perdues', title: 'Passes décisives ÷ balles perdues : au-dessus de 1, il crée plus qu’il ne perd.' },
  { k: 'tov', label: 'Balles perdues %', title: 'Part des possessions jouées qui finissent en balle perdue : pertes ÷ (tirs + 0,44 × lancers + pertes).' },
  { k: 'reb', label: 'Rebonds', title: 'Par match.' }, { k: 'orb', label: 'Offensifs', title: 'Rebonds offensifs par match.' }, { k: 'drb', label: 'Défensifs', title: 'Rebonds défensifs par match.' },
  { k: 'stl', label: 'Interceptions', title: 'Par match.' }, { k: 'blk', label: 'Contres', title: 'Par match.' },
  { k: 'stocks', label: 'Int. + contres', title: 'Interceptions + contres par match (« stocks »).' }, { k: 'pf', label: 'Fautes', title: 'Par match.' },
  { k: 'pir', label: 'Efficacité (PIR)', title: 'Indice FIBA par match : points + rebonds + passes + interceptions + contres − tirs ratés − balles perdues.' },
  { k: 'gmsc', label: 'Game Score', title: 'Indice NBA (Hollinger) par match : pondère chaque action (un point vaut 1, une passe 0,7, un tir raté −0,7…). 10 = bon match, 20 = très grand match.' },
  { k: 'ptshare', label: 'Part des points de l’équipe', title: 'Ses points ÷ points de toute l’équipe sur les mêmes matchs.' },
  { k: 'usage', label: 'Possessions utilisées', title: 'Part des possessions de l’équipe qu’il termine (tir, lancers francs ou balle perdue).' },
  { k: 'pts40', label: 'Points', title: 'Ramené à 40 minutes de jeu (au moins 20 minutes jouées).' }, { k: 'reb40', label: 'Rebonds', title: 'Ramené à 40 minutes.' },
  { k: 'ast40', label: 'Passes', title: 'Ramené à 40 minutes.' }, { k: 'stl40', label: 'Interceptions', title: 'Ramené à 40 minutes.' },
  { k: 'poss', label: 'Possessions par match', title: 'Estimation : tirs − rebonds offensifs + balles perdues + 0,44 × lancers francs.' },
  { k: 'ppp', label: 'Points par possession', title: 'Points ÷ possessions : 1,00 = un point à chaque attaque.' },
  { k: 'fd', label: 'Fautes provoquées', title: 'Fautes subies par match (bouton « Faute provoquée » de la feuille).' },
  { k: 'rebpct', label: 'Rebonds pris', title: 'Part des rebonds du match pris par le joueur pendant qu’il était sur le terrain (les deux équipes comptées).' },
  { k: 'orbpct', label: 'Rebonds offensifs pris', title: 'Rebonds offensifs ÷ (nos rebonds offensifs + rebonds défensifs de l’adversaire), sur le terrain.' },
  { k: 'drbpct', label: 'Rebonds défensifs pris', title: 'Rebonds défensifs ÷ (nos rebonds défensifs + rebonds offensifs de l’adversaire), sur le terrain.' },
  { k: 'pm', label: '+/- par match', title: 'Écart de points (nos points − points de l’adversaire) pendant qu’il était sur le terrain, en moyenne par match.' },
  { k: 'ortg', label: 'Note offensive', title: 'Points marqués pour 100 possessions.' },
  { k: 'drtg', label: 'Note défensive', title: 'Points encaissés pour 100 possessions de l’adversaire (plus bas = meilleur).' },
  { k: 'net', label: 'Écart pour 100 possessions', title: 'Note offensive − note défensive : positif, l’équipe domine.' },
  { k: 'oefg', label: 'eFG % adverse', title: 'Réussite effective de l’adversaire (plus bas = meilleure défense).' },
  { k: 'otov', label: 'Pertes adverses %', title: 'Part des possessions de l’adversaire qui finissent en balle perdue.' },
  { k: 'astfg', label: 'Paniers assistés', title: 'Passes décisives ÷ paniers réussis : la part des paniers venus d’une passe.' },
];
const HEAD: { k: string; label: string }[] = [{ k: 'tir', label: 'Tir' }, { k: 'creation', label: 'Création' }, { k: 'rebond', label: 'Rebonds' },
  { k: 'defense', label: 'Défense' }, { k: 'impact', label: 'Impact' }, { k: 'per40', label: 'Sur 40 minutes' }, { k: 'attaque', label: 'Attaque' }, { k: 'duel', label: 'Face à l’adversaire' }];
const WHY: { k: string; label: string }[] = [{ k: 'miss', label: 'tirs ratés non notés (feuille officielle importée)' }, { k: 'min', label: 'temps de jeu non suivi' },
  { k: 'split', label: 'rebonds offensifs et défensifs non séparés' }, { k: 'team', label: 'demande les stats de toute l’équipe' }, { k: 'none', label: 'aucune balle perdue' },
  { k: 'opp', label: 'actions de l’adversaire ou changements non suivis' }, { k: 'nofd', label: 'aucune notée' }];
const lb = (k: string) => LBL.find((x) => x.k === k)!;
const why = (w?: Why) => t(WHY.find((x) => x.k === w)?.label ?? '');
const fmt = (a: Adv) => (a.v === null ? '–' : a.fmt === 'pct' ? `${Math.round(a.v * 100)} %` : a.fmt === 'ratio' ? a.v.toFixed(2).replace('.', ',') : a.fmt === 'signed' ? `${a.v > 0 ? '+' : a.v < 0 ? '−' : ''}${String(Math.round(Math.abs(a.v) * 10) / 10).replace('.', ',')}` : String(Math.round(a.v * 10) / 10).replace('.', ','));
const it = (g: AdvGroup, k: string) => g.items.find((x) => x.k === k);

function Tile({ a, big }: { a?: Adv; big?: boolean }) {
  if (!a) return null;
  const l = lb(a.k);
  return <div className={`adv-tile${a.v === null ? ' na' : ''}${big ? ' big' : ''}`} title={t(l.title)}>
    <b>{fmt(a)}</b><span>{t(l.label)}</span>{a.v === null && a.why && <small>{why(a.why)}</small>}</div>;
}
function Bar({ parts }: { parts: { v: number; c: string; label: string }[] }) {
  return <div className="adv-bar">{parts.filter((p) => p.v > 0).map((p) => <i key={p.label} style={{ flex: p.v, background: p.c }} title={`${p.label} : ${Math.round(p.v * 100)} %`} />)}</div>;
}
function Legend({ parts }: { parts: { v: number; c: string; label: string }[] }) {
  return <div className="adv-leg">{parts.map((p) => <span key={p.label}><i style={{ background: p.c }} />{p.label} {Math.round(p.v * 100)} %</span>)}</div>;
}

function Share({ a }: { a: Adv }) {
  return <div className={`adv-share${a.v === null ? ' na' : ''}`} title={t(lb(a.k).title)}><span>{t(lb(a.k).label)}</span>
    <span className="adv-track"><i style={{ width: `${Math.min(100, Math.round((a.v ?? 0) * 100))}%` }} /></span><b>{fmt(a)}</b>{a.v === null && <small>{why(a.why)}</small>}</div>;
}

export function AdvStats({ groups, title = 'Stats avancées' }: { groups: AdvGroup[]; title?: string }) {
  return (
    <div className="adv">
      <h3 className="group-title mt">{t(title)}</h3>
      {groups.map((g0) => {
        // Parent : pas de parts de l'équipe (il ne voit que les stats de son enfant)
        const g = { ...g0, items: g0.items.filter((x) => x.why !== 'team') };
        const head = <div className="adv-h">{t(HEAD.find((h) => h.k === g.k)!.label)}</div>;
        if (g.k === 'tir') {
          const o = g.origin, parts = o ? [{ v: o.two, c: '#3355ff', label: t('2 pts') }, { v: o.three, c: '#f26a1b', label: t('3 pts') }, { v: o.ft, c: '#1f9d55', label: t('LF') }] : [];
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-rings">{['fg', 'efg', 'ts', 'ft'].map((k) => { const a = it(g, k)!; return <div key={k} title={t(lb(k).title)}><Ring value={fmt(a)} fill={a.v ?? 0} label={t(lb(k).label)} size={62} /></div>; })}</div>
            {it(g, 'ts')!.v === null && <small className="adv-why">{why('miss')}</small>}
            {o && <><div className="adv-sub">{t('Origine des points')}</div><Bar parts={parts} /><Legend parts={parts} /></>}
            <div className="adv-tiles"><Tile a={it(g, '3par')} /><Tile a={it(g, 'ftr')} /></div></div>;
        }
        if (g.k === 'creation') {
          const ast = it(g, 'ast')!, r = it(g, 'astto')!;
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles"><Tile a={ast} big /><Tile a={r} big /><Tile a={it(g, 'tov')} /><Tile a={it(g, 'fd')} /></div>
            {r.v !== null && <><div className="adv-sub">{t('Passes décisives contre balles perdues')}</div>
              <Bar parts={[{ v: r.v / (r.v + 1), c: '#1f9d55', label: t('Passes décisives') }, { v: 1 / (r.v + 1), c: '#f08c1e', label: t('Balles perdues') }]} /></>}</div>;
        }
        if (g.k === 'rebond') {
          const o = it(g, 'orb')!, d = it(g, 'drb')!, s = (o.v ?? 0) + (d.v ?? 0);
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles"><Tile a={it(g, 'reb')} big /><Tile a={o} /><Tile a={d} /></div>
            {s > 0 && <><Bar parts={[{ v: o.v! / s, c: '#f26a1b', label: t('Offensifs') }, { v: d.v! / s, c: '#3355ff', label: t('Défensifs') }]} />
              <Legend parts={[{ v: o.v! / s, c: '#f26a1b', label: t('Offensifs') }, { v: d.v! / s, c: '#3355ff', label: t('Défensifs') }]} /></>}
            {['rebpct', 'orbpct', 'drbpct'].map((k) => it(g, k)).filter((a): a is Adv => !!a).map((a) => <Share key={a.k} a={a} />)}</div>;
        }
        if (g.k === 'impact') {
          const shares = g.items.filter((a) => a.fmt === 'pct' && (a.k === 'ptshare' || a.k === 'usage'));
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles">{g.items.filter((a) => !shares.includes(a)).map((a) => <Tile key={a.k} a={a} big />)}</div>
            {shares.map((a) => <Share key={a.k} a={a} />)}</div>;
        }
        if (g.k === 'duel') {
          return <div key={g.k} className="card sp adv-g">{head}
            <div className="adv-tiles">{['ortg', 'drtg', 'net'].map((k) => <Tile key={k} a={it(g, k)} big />)}</div>
            {['orbpct', 'drbpct'].map((k) => <Share key={k} a={it(g, k)!} />)}
            <div className="adv-tiles"><Tile a={it(g, 'oefg')} /><Tile a={it(g, 'otov')} /></div></div>;
        }
        return <div key={g.k} className="card sp adv-g">{head}
          <div className="adv-tiles">{g.items.map((a) => <Tile key={a.k} a={a} />)}</div></div>;
      })}
      <p className="muted" style={{ fontSize: 12.5 }}>{t('Touche une stat pour voir comment elle est calculée. Sur la saison choisie (championnat, amicaux ou tout).')}</p>
    </div>
  );
}

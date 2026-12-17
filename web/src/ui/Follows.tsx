// « Mes suivis » : clubs, équipes et compétitions suivis, en un seul endroit (Tribune, Profil, colonne ordinateur).
// La liste complète s'ouvre dans une fenêtre avec recherche et filtres ; « Ne plus suivre » est rangé derrière « ⋯ ».
import { useState } from 'react';
import { useSession } from '../lib/session';
import { loadClub, isPlayed, teamIndex, teamLabel, loadComps, type Club, type Competition } from '../lib/data';
import { clubColors } from '../lib/theme';
import { Sheet, useAsync } from './kit';
import { CompLogo } from './CompLogo';
import { Ico } from './icons';
import { t } from '../lib/i18n';

export interface FollowItem {
  key: string; kind: 'club' | 'team' | 'comp'; refId: number; compId?: string;
  name: string; sub: string; href: string; logo: string | null; club: Club | null; comp: Competition | null;
  /** Heure du match du jour (équipe suivie), sinon undefined */
  match?: string;
  /** Club ou équipe dont je suis membre (Vestiaire) */
  mine: boolean;
}

/** Tous les suivis, dans l'ordre utile : match aujourd'hui, mes équipes, clubs, équipes, compétitions */
export function useFollowItems() {
  const s = useSession();
  return useAsync(async () => {
    const idx = await teamIndex();
    const myTeams = new Set(s.memberships.filter((m) => m.status === 'accepted').map((m) => m.teamId));
    const myClubs = new Set([...myTeams].map((x) => idx.get(x)?.club.id).filter((x): x is number => !!x));
    const items: FollowItem[] = [];
    const clubs = new Map<number, Club>();
    for (const f of s.follows) {
      if (f.type === 'club') {
        let club: Club | undefined; for (const [, e] of idx) if (e.club.id === f.refId) { club = e.club; break; }
        if (!club || clubs.has(club.id)) continue;
        clubs.set(club.id, club);
        const n = club.teams.length - (f.mutedTeams?.length ?? 0);
        items.push({ key: `c${club.id}`, kind: 'club', refId: club.id, name: club.short, sub: `${t('Club')} · ${t('{n} équipes', { n })}`, href: `#/club/${club.id}`, logo: club.logo, club, comp: null, mine: myClubs.has(club.id) });
      }
    }
    for (const f of s.follows) {
      if (f.type !== 'team') continue;
      const e = idx.get(f.refId); if (!e || clubs.has(e.club.id)) continue;
      items.push({ key: `t${f.refId}`, kind: 'team', refId: f.refId, name: `${e.club.short} · ${teamLabel(e.team)}`, sub: t('Équipe'), href: `#/equipe/${f.refId}`, logo: e.club.logo, club: e.club, comp: null, mine: myTeams.has(f.refId) });
    }
    const comps = (await loadComps().catch(() => [])).filter((c) => s.followedComps.includes(c.id));
    for (const c of comps) items.push({ key: `k${c.id}`, kind: 'comp', refId: 0, compId: c.id, name: c.name, sub: t('Compétition'), href: `#/competition/${c.id}`, logo: null, club: null, comp: c, mine: false });
    // Match aujourd'hui d'une équipe suivie
    const today = new Date().toISOString().slice(0, 10);
    const games = (await Promise.all([...new Set(items.filter((i) => i.club).map((i) => i.club!.id))].map((id) => loadClub(id).catch(() => null))))
      .flatMap((x) => x?.games ?? []).filter((g) => g.d === today && !isPlayed(g));
    for (const i of items) {
      if (!i.club) continue;
      const teams = i.kind === 'team' ? [i.refId] : i.club.teams.map((x) => x.id);
      i.match = games.find((g) => (teams.includes(g.h) || teams.includes(g.a)) && s.followedTeams.some((x) => x === g.h || x === g.a))?.t;
    }
    const rank = (i: FollowItem) => (i.match ? 0 : i.mine ? 1 : i.kind === 'club' ? 2 : i.kind === 'team' ? 3 : 4);
    return items.map((i, n) => ({ i, n })).sort((a, b) => rank(a.i) - rank(b.i) || a.n - b.n).map((x) => x.i);
  }, [s.follows.map((f) => f.id + (f.mutedTeams?.length ?? '')).join(), s.memberships.length, s.followedTeams.join()]);
}

export function FollowLogo({ i, size = 40 }: { i: FollowItem; size?: number }) {
  if (i.comp) return <CompLogo c={i.comp} size={size} />;
  return <span className="fl-logo" style={{ width: size, height: size }}>{i.logo ? <img src={i.logo} alt="" loading="lazy" /> : <b>{i.name.slice(0, 2)}</b>}</span>;
}

export const followCountLabel = (items: FollowItem[]) => {
  const c = items.filter((i) => i.kind !== 'comp').length, k = items.length - c;
  return [c && t('{n} clubs et équipes', { n: c }), k && t('{n} compétitions', { n: k })].filter(Boolean).join(' · ');
};

type Filter = 'all' | 'club' | 'comp';

/** Fenêtre « Mes suivis » : recherche, filtres, ouvrir, ne plus suivre */
export function FollowsSheet({ onClose }: { onClose: () => void }) {
  const s = useSession();
  const { data } = useFollowItems();
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>('all');
  const [menu, setMenu] = useState('');
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = (data ?? []).filter((i) => (f === 'all' || (f === 'comp' ? i.kind === 'comp' : i.kind !== 'comp')) && (!q || norm(i.name).includes(norm(q))));
  const unfollow = async (i: FollowItem) => {
    setMenu('');
    if (i.kind === 'comp') await s.toggleComp(i.compId!); else await s.toggleFollow(i.kind, i.refId);
  };
  const nClubs = (data ?? []).filter((i) => i.kind !== 'comp').length, nComps = (data ?? []).length - nClubs;
  return (
    <Sheet title={t('Mes suivis')} onClose={onClose}>
      {(data?.length ?? 0) > 6 && <input className="field" type="search" placeholder={t('Rechercher dans mes suivis')} value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} />}
      {nClubs > 0 && nComps > 0 && <div className="hstack" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {([['all', t('Tout ({n})', { n: nClubs + nComps })], ['club', t('Clubs et équipes ({n})', { n: nClubs })], ['comp', t('Compétitions ({n})', { n: nComps })]] as const).map(([k, l]) =>
          <button key={k} className={`chip${f === k ? ' on' : ''}`} onClick={() => setF(k)}>{l}</button>)}
      </div>}
      <div className="group">
        {data && !data.length && <div className="row muted">{t('Tu ne suis encore rien.')}</div>}
        {data && data.length > 0 && !list.length && <div className="row muted">{t('Aucun résultat')}</div>}
        {list.map((i) => (
          <div key={i.key} className="row fl-row">
            <a className="grow hstack" style={{ gap: 12, color: 'inherit', minWidth: 0 }} href={i.href} onClick={onClose}>
              <FollowLogo i={i} />
              <span className="ellipsis" style={{ minWidth: 0 }}><span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>{i.name}</span>
                <span className="sub">{i.match ? t('Match aujourd’hui à {h}', { h: i.match }) : i.sub}</span></span>
            </a>
            {menu === i.key
              ? <button className="btn small secondary" onClick={() => unfollow(i)}>{t('Ne plus suivre')}</button>
              : <button className="btn small ghost" aria-label={t('Options pour {name}', { name: i.name })} onClick={() => setMenu(i.key)}><Ico n="more" /></button>}
          </div>))}
      </div>
      <a className="btn secondary" style={{ display: 'flex', marginTop: 12 }} href="#/explorer" onClick={onClose}><Ico n="plus" />{t('Suivre d’autres clubs ou compétitions')}</a>
    </Sheet>
  );
}

/** Ronds de la Tribune : 8 au plus (match du jour, mes équipes d'abord) + « Tout » qui ouvre la fenêtre */
export function FollowStories({ max = 8 }: { max?: number }) {
  const { data } = useFollowItems();
  const [open, setOpen] = useState(false);
  if (!data?.length) return null;
  const shown = data.slice(0, max);
  return (
    <>
      <div className="stories" aria-label={t('Mes suivis')}>
        {shown.map((i) => { const k = i.club ? clubColors(i.club) : { grad: 'linear-gradient(135deg, var(--accent), #0a0c12)' }; return (
          <a key={i.key} className="story" href={i.href}>
            <div className="ring" style={{ '--ring': k.grad } as React.CSSProperties}><div>{i.logo ? <img src={i.logo} alt="" loading="lazy" /> : i.comp ? <CompLogo c={i.comp} size={58} /> : <b>{i.name.slice(0, 2)}</b>}</div>
              {i.match && <span className="tag match">MATCH {i.match.replace(':', 'H')}</span>}</div>
            <span className="name">{i.kind === 'team' ? i.name.split(' · ').pop() : i.name}</span>
          </a>); })}
        <button className="story create" onClick={() => setOpen(true)} aria-label={t('Voir tous mes suivis')}>
          <div className="ring"><div>{data.length > max ? <b style={{ fontSize: 18 }}>+{data.length - max}</b> : <Ico n="more" />}</div></div>
          <span className="name">{data.length > max ? t('Tout') : t('Gérer')}</span>
        </button>
      </div>
      {open && <FollowsSheet onClose={() => setOpen(false)} />}
    </>
  );
}

// Stats de la saison d'une équipe, dans BeHoop (même présentation que l'Espace Club : cartes, jauges, anneaux, tableau triable).
//  - « Hugo » (mon enfant, ou moi) : ses seules lignes (statLines reliées à mon compte), à part, sans chercher son nom dans l'équipe ;
//  - « L'équipe » : staff (responsable, coach, admin) = tous les joueurs ; membres = le bilan de l'équipe sans noms, si le coach l'a activé.
import { useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { Screen, Empty, useAsync } from '../ui/kit';
import { t } from '../lib/i18n';
import { useStatAccess } from './StatSheet';
import { type LiveStats, type StatLine, type Line, reb } from '../lib/stats';
import { TeamDash, type DashGame } from '../club/TeamDash';
import { loadClub, teamIndex, isPlayed } from '../lib/data';
import { statsSource } from '../lib/statsButton';
import { teamSettingsOf, seasonByPlayer, seasonFromLines } from '../club/teamStats';
import { StatBoard, PlayerCardNba, rowOf, type BoardRow } from '../club/StatBoard';
import { TH0 } from '../club/thresholds';
import { photoOf } from '../club/identity';
import { FeatChips, recsFor } from '../club/Feats';
import { AdvStats, advGames, playerView } from '../club/AdvStats';
import { teamCtx } from '../../../shared/advanced';
import type { TeamGame } from '../../../shared/teamStats';

const day = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
const lineMini = (l: Line) => `${l.pts} pts · ${reb(l)} reb · ${l.pd} PD`;
type Scope = 'champ' | 'amical' | 'all';

export default function StatsSeason({ teamId, club = false }: { teamId: number; club?: boolean }) {
  const sheetHref = (se: number, id: number) => (club ? `#/espace/stats/${se}-${id}` : `#/stats/${se}/${id}`);
  const s = useSession();
  const acc = useStatAccess([teamId]);
  const [per, setPer] = useState<'tot' | 'moy'>('moy');
  const [scope, setScope] = useState<Scope>('champ');
  const [tab, setTab] = useState<string | null>(null);
  const d = useAsync(async () => {
    if (!acc.ready || !s.user) return null;
    const set = await teamSettingsOf(teamId).catch(() => ({ team: false, players: true, th: TH0 }));
    // Mes lignes (moi ou mes enfants) : toujours à part, staff compris
    const mine = (acc.staff || set.players) ? await D.getDocs(D.query(D.collection(D.db, 'statLines'), D.where('uids', 'array-contains', s.user.uid), D.where('teamId', '==', teamId)))
      .then((q) => q.docs.map((x) => x.data() as StatLine)).catch(() => [] as StatLine[]) : [];
    if (acc.staff) {
      const q = await D.getDocs(D.query(D.collection(D.db, 'liveStats'), D.where('teamId', '==', teamId)));
      return { staff: true as const, set, mine, sheets: q.docs.map((x) => x.data() as LiveStats).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')), team: null };
    }
    // Joueur / parent : ce que le coach a choisi de montrer (ses stats ; bilan de l'équipe sans noms)
    const ts = set.team ? await D.getDoc(D.doc(D.db, 'teamStats', String(teamId))).catch(() => null) : null;
    return { staff: false as const, set, mine, sheets: [] as LiveStats[], team: ts?.exists() ? ((ts.data().games ?? []) as TeamGame[]) : null };
  }, [acc.ready, acc.staff, teamId, s.user?.uid]);
  // Photo de mon enfant (ou la mienne) si elle a été ajoutée sur sa fiche
  const photos = useAsync(async () => {
    const pids = [...new Set((d.data?.mine ?? []).map((l) => [l.k, l.pid ?? ''] as const).filter(([, p]) => p))];
    return Object.fromEntries(await Promise.all(pids.map(async ([k, p]) => [k, await photoOf(p)] as const)));
  }, [d.data]);
  // Staff (responsable, coach) : matchs déjà joués de l'équipe sans feuille → la créer après coup (vidéo ou feuille officielle)
  const missing = useAsync(async () => {
    if (!acc.staff) return [];
    const club = (await teamIndex()).get(teamId)?.club; if (!club) return [];
    return (await loadClub(club.id)).games.filter((g) => (g.h === teamId || g.a === teamId) && isPlayed(g) && statsSource(g.id)).sort((a, b) => b.d.localeCompare(a.d));
  }, [acc.staff, teamId]);

  const title = t('Stats de la saison');
  const wrap = (children: React.ReactNode) => (club ? <><h1 className="large-title">{title}</h1>{children}</> : <Screen title={title} back="equipes">{children}</Screen>);
  if (!d.data && !d.error) return wrap(<><div className="muted center">{t('Chargement…')}</div></>);
  if (d.error || !d.data) return wrap(<><Empty ill="lock" title={t('Réservé à l’équipe')} /></>);
  const x = d.data, th = x.set.th;

  // Championnat par défaut ; matchs amicaux / tournois comptés à part
  const ok = (g: { friendly?: boolean }) => scope === 'all' || (scope === 'amical') === !!g.friendly;
  const anyFriendly = x.sheets.some((g) => g.friendly) || x.mine.some((g) => g.friendly) || !!x.team?.some((g) => g.f);
  const sheets = x.sheets.filter(ok);
  // Équipe (staff) : une ligne par nom de la feuille
  const teamSeason = x.staff ? seasonByPlayer(sheets, { roster: [], links: {} }, (p) => p.k) : null;
  const names = new Map<string, { n: string; name: string }>();
  for (const sh of [...sheets].reverse()) for (const p of sh.roster) names.set(p.k, { n: p.n, name: p.name });
  const teamRows: BoardRow[] = teamSeason ? [...teamSeason.entries()].map(([k, se]) => rowOf(k, names.get(k)?.name ?? '?', names.get(k)?.name ?? '?', names.get(k)?.n ?? '', se)) : [];
  // Mes lignes : une carte par enfant (ou pour moi)
  const mineSeason = seasonFromLines(x.mine.filter(ok));
  const mineRows = [...mineSeason.values()].map((se) => ({ row: rowOf(se.pid, se.name, se.name, se.n, se), games: [...se.games].reverse() }));
  const teamGames: DashGame[] | null = !x.staff && x.team ? x.team.filter((g) => ok({ friendly: g.f })).map((g) => ({ d: g.d, l: g.l as Line, known: g.s })) : null;
  const played = x.staff ? missing.data ?? [] : [], wins = played.filter((g) => (g.h === teamId ? g.hs! > g.as! : g.as! > g.hs!)).length;
  const hasTeam = x.staff || (teamGames !== null && teamGames.length > 0) || x.set.team;
  // Onglets : chaque enfant (ou moi), puis l'équipe
  const tabs: [string, string][] = [...mineRows.map((m) => [`m:${m.row.pid}`, m.row.first] as [string, string]), ...(hasTeam ? [['team', t('L’équipe')] as [string, string]] : [])];
  const cur = tab && tabs.some(([k]) => k === tab) ? tab : tabs[0]?.[0] ?? 'team';
  const perSeg = <div className="seg mini" role="tablist">{([['moy', 'Par match'], ['tot', 'Total']] as const).map(([k, l]) =>
    <button key={k} role="tab" aria-selected={per === k} className={per === k ? 'on' : ''} onClick={() => setPer(k)}>{t(l)}</button>)}</div>;
  const me = cur.startsWith('m:') ? mineRows.find((m) => `m:${m.row.pid}` === cur) : undefined;
  return (
    wrap(<div className="stats-season">
      {tabs.length > 1 && <div className="seg work-seg" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>}
      {anyFriendly && <div className="seg mini" role="tablist" aria-label={t('Matchs comptés')} style={{ marginBottom: 12 }}>{([['champ', 'Championnat'], ['amical', 'Amicaux et tournois'], ['all', 'Tout']] as const).map(([k, l]) =>
        <button key={k} role="tab" aria-selected={scope === k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{t(l)}</button>)}</div>}
      {me ? <>
        {/* Mon enfant (ou moi) : sa carte, comparée à l'équipe quand on la voit (staff), puis ses matchs */}
        <div className="sb-tools">{perSeg}</div>
        <div className="pcards one"><PlayerCardNba r={me.row} all={x.staff ? teamRows : [me.row]} per={per} th={th} photo={photos.data?.[me.row.pid] ?? undefined} /></div>
        {(() => { const g = mineSeason.get(me.row.pid)?.games ?? [], mine = advGames(g); const v = playerView(g, x.staff && teamSeason ? { team: teamCtx([...teamSeason.values()].map((se) => advGames(se.games)), mine) } : {}); return <AdvStats groups={v.groups} cmp={v.cmp} />; })()}
        {!x.staff && <p className="muted" style={{ fontSize: 13 }}>{t('Jauges des tirs : réussite de la saison. Vert : bonne ; bleu : correcte ; orange : à travailler (repères du coach).')}</p>}
        <div className="group-title">{t('Match par match')}</div>
        <div className="group">{me.games.map((g) => {
          const body = <><span className="grow"><span className="nm ellipsis">{g.opp ? t('contre {o}', { o: g.opp }) : t('Match')}</span><span className="sub">{day(g.date)}</span><FeatChips l={g.line} known={g.eff !== undefined} recs={recsFor(me.games, g)} /></span>
            <span className="line-mini">{lineMini(g.line)}{g.min !== undefined ? ` · ${g.min}′` : ''}{g.eff !== undefined ? ` · ${t('eff. {n}', { n: g.eff })}` : ''}</span></>;
          return x.staff && g.serie != null ? <a key={g.gameId} className="row" href={sheetHref(g.serie, g.gameId)}>{body}</a> : <div key={g.gameId} className="row">{body}</div>;
        })}</div>
      </> : !x.staff ? <>
        {/* Membre : bilan de l'équipe sans noms */}
        {teamGames && teamGames.length > 0 ? <TeamDash games={teamGames} th={th} title="L’équipe" />
          : <Empty ill="stats" title={t('Pas encore de stats cette saison')} text={x.set.players ? t('Tes stats (ou celles de ton enfant) apparaissent ici quand le responsable a relié son nom à ton compte et que la feuille du match est terminée.') : t('Le coach a choisi de ne pas montrer les stats de chaque joueur dans BeHoop.')} />}
        {teamGames && teamGames.length > 0 && <div className="group">{[...teamGames].sort((a, b) => (b.d ?? '').localeCompare(a.d ?? '')).slice(0, 12).map((g, i) =>
          <div key={i} className="row"><span className="grow"><span className="nm">{x.team!.find((tg) => tg.d === g.d)?.o ?? ''}</span><span className="sub">{day(g.d)}</span></span><span className="line-mini">{lineMini(g.l)}</span></div>)}</div>}
      </> : <>
        {/* Staff : tout le monde, comme dans l'Espace Club */}
        {!teamRows.length ? <Empty ill="stats" title={t('Pas encore de stats cette saison')} text={t('Les feuilles de stats tenues pendant ou après les matchs s’additionnent ici.')} /> : <>
          <TeamDash sheets={sheets} record={played.length ? { w: wins, l: played.length - wins } : undefined} th={th} />
          <StatBoard rows={teamRows} per={per} th={th} left={perSeg} link={() => undefined} />
          <p className="muted" style={{ fontSize: 13 }}>{t('MJ : matchs joués (avec au moins une action notée ou du temps de jeu). Par match : divisé par les matchs joués. Les pourcentages portent sur toute la saison, seulement sur les matchs où les tirs ratés ont été notés. Eff : efficacité (points + rebonds + passes + interceptions + contres − tirs ratés − balles perdues), moyenne sur les matchs joués où les tirs ratés ont été notés.')}</p>
          <div className="group-title">{t('Matchs')}</div>
          <div className="group">{sheets.map((g) => {
            const body = <><span className="grow"><span className="nm ellipsis">{g.opp ?? ''}</span><span className="sub">{day(g.date)}</span></span>{g.status !== 'final' && <span className="pill">{t('en cours')}</span>}<span className="chev">›</span></>;
            return g.serie != null ? <a key={g.gameId} className="row" href={sheetHref(g.serie, g.gameId)}>{body}</a> : <div key={g.gameId} className="row">{body}</div>;
          })}</div>
        </>}
        {(() => {
          const done = new Set(x.sheets.map((g) => g.gameId));
          const todo = (missing.data ?? []).filter((g) => !done.has(g.id));
          return todo.length > 0 && <>
            <div className="group-title">{t('Matchs joués sans feuille')}</div>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>{t('Crée la feuille après coup : en regardant la vidéo, ou en important la photo de la feuille officielle.')}</p>
            <div className="group">{todo.slice(0, 20).map((g) => <a key={g.id} className="row" href={sheetHref(g.s, g.id)}>
              <span className="grow"><span className="nm ellipsis">{g.h === teamId ? g.an : g.hn}</span><span className="sub">{day(g.d)}</span></span><b>{g.h === teamId ? `${g.hs}–${g.as}` : `${g.as}–${g.hs}`}</b><span className="chev">›</span></a>)}</div>
          </>;
        })()}
      </>}
    </div>)
  );
}

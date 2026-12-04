import { isMini } from '../../../shared/mini';
import { MiniLocked } from './Explore';
import { Reels, reelOfVideo, type Reel } from './Reels';
import { useCallback, useEffect, useRef, useState } from 'react';
import { newsForTeams } from '../lib/newsMatch';
import { readerClick } from '../ui/NewsReader';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { api, mediaUrl, ensureMediaCookie } from '../lib/api';
import { Screen, Empty, Skeleton, ErrorBox, Avatar, Disc, Sheet, Icons, useAsync } from '../ui/kit';
import { EditSheet } from '../ui/EditSheet';
import { ago, haptic, dotted, frDate } from '../lib/util';
import { shareScoreImage } from '../lib/shareImage';
import { loadClub, isPlayed, teamIndex, teamLabel, loadNews, loadComps, readable, type Club, type News, type Competition } from '../lib/data';
import { Embed, parseEmbed } from '../ui/Embed';
import { CompLogo } from '../ui/CompLogo';
import { clubColors } from '../lib/theme';
import { NewsCard, NewsCarousel, topStories } from './News';
import { GameScoreCard } from './ClubHub';
import { loadCompData, CompFollowButton } from './CompPage';
import { t } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { CommentButton, useYouth } from '../ui/Social';
import { useGameVideos, type GameVideo } from '../lib/matchVideos';

/** Rangée façon « stories » : Créer + clubs/équipes suivis, cerclés à leurs couleurs, badge MATCH le jour J. */
function Stories() {
  const s = useSession();
  const { data } = useAsync(async () => {
    const idx = await teamIndex();
    const clubs = new Map<number, Club>();
    s.followedClubs.forEach((id) => { for (const [, e] of idx) if (e.club.id === id) { clubs.set(id, e.club); break; } });
    const items: { key: string; href: string; name: string; logo: string | null; club: Club; teams: number[] }[] = [];
    clubs.forEach((c) => items.push({ key: `c${c.id}`, href: `#/club/${c.id}`, name: c.short, logo: c.logo, club: c, teams: c.teams.map((t) => t.id) }));
    s.follows.filter((f) => f.type === 'team').forEach((f) => { const e = idx.get(f.refId); if (e && !clubs.has(e.club.id)) items.push({ key: `t${f.refId}`, href: `#/equipe/${f.refId}`, name: teamLabel(e.team), logo: e.club.logo, club: e.club, teams: [f.refId] }); });
    const comps = (await loadComps().catch(() => [])).filter((c) => s.followedComps.includes(c.id));
    const today = new Date().toISOString().slice(0, 10);
    const games = (await Promise.all([...new Set(items.map((i) => i.club.id))].map((id) => loadClub(id).catch(() => null)))).flatMap((x) => x?.games ?? []).filter((g) => g.d === today && !isPlayed(g));
    return [...comps.map((c) => ({ key: `k${c.id}`, href: `#/competition/${c.id}`, name: c.name, comp: c, logo: null, club: null as Club | null, teams: [] as number[], match: undefined as string | undefined })),
      ...items.map((i) => ({ ...i, comp: null as Competition | null, match: games.find((g) => (i.teams.includes(g.h) || i.teams.includes(g.a)) && s.followedTeams.some((t) => t === g.h || t === g.a))?.t }))];
  }, [s.follows.length, s.followedTeams.join()]);
  return (
    <div className="stories" aria-label={t('Mes clubs')}>
      {data?.map((i) => { const k = i.club ? clubColors(i.club) : { grad: 'linear-gradient(135deg, var(--accent), #0a0c12)' }; return (
        <a key={i.key} className="story" href={i.href}>
          <div className="ring" style={{ '--ring': k.grad } as React.CSSProperties}><div>{i.logo ? <img src={i.logo} alt="" loading="lazy" /> : i.comp ? <CompLogo c={i.comp} size={58} /> : <b>{i.name.slice(0, 2)}</b>}</div>
            {i.match && <span className="tag match">MATCH {i.match.replace(':', 'H')}</span>}</div>
          <span className="name">{i.name}</span>
        </a>); })}
    </div>
  );
}
/** Ce qui va dans Highlights (plein écran façon TikTok) : photos, vidéos et vidéos partagées des publications */
const isMedia = (p: D.Post) => p.type === 'photo' || p.type === 'video' || p.type === 'moment' || !!p.payload?.embed;

export interface ScorePayload { gameId: number; date: string; time?: string; competition: string;
  home: { id: number; name: string; logo?: string | null; color?: string; score: number }; away: { id: number; name: string; logo?: string | null; color?: string; score: number }; official?: boolean }

export function ScoreCard({ p, live }: { p: ScorePayload; live?: boolean }) {
  const lead = p.home.score === p.away.score ? 0 : p.home.score > p.away.score ? 1 : 2;
  return (
    <div className="scorecard" style={{ '--h': p.home.color ?? '#3d8fdb', '--a': p.away.color ?? '#8a1e36' } as React.CSSProperties}>
      <div className="kick">{live ? <><Ico n="live" />{t('En direct')}</> : t('Score final')} · {p.competition} · {dotted(p.date)}</div>
      <div className="teams">
        <div className="t"><Disc src={p.home.logo} name={p.home.name} size={64} ring={p.home.color} />{p.home.name}</div>
        <div className="sc"><span className={lead === 1 ? 'lead' : ''}>{p.home.score}</span><span className="d">–</span><span className={lead === 2 ? 'lead' : ''}>{p.away.score}</span></div>
        <div className="t"><Disc src={p.away.logo} name={p.away.name} size={64} ring={p.away.color} />{p.away.name}</div>
      </div>
    </div>
  );
}

const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Vidéo du match : bandeau sous la carte de résultat (même style, une seule carte par match). L'affiche de la vidéo est l'écran
 *  « Score final » du film : on ne la répète pas sous le score. */
export function ScoreVideo({ v }: { v: GameVideo }) {
  return (
    <a className="score-video" href={`#/video/${v.id}`} aria-label={t('Voir la vidéo du match')}>
      <span className="sv-play" aria-hidden>▶</span>
      <span className="sv-cap">{t('Vidéo du match')}{v.duration ? <small> · {fmtDur(v.duration)}</small> : null}</span>
      {v.team && <span className="sv-lock"><Ico n="lock" /> {t('Équipe')}</span>}
      <span className="chev" aria-hidden>›</span>
    </a>
  );
}

/** Vidéos à fusionner dans les cartes de résultat d'une liste de publications / matchs */
export function useScoreVideos(gameIds: number[]) {
  const s = useSession();
  return useGameVideos(gameIds, { uid: s.user?.uid, isAdmin: s.isAdmin, teams: s.privateTeams });
}

export function PostCard({ post, video }: { post: D.Post; video?: GameVideo }) {
  const s = useSession();
  const [p, setP] = useState(post);
  const [mine, setMine] = useState<D.Emoji | null>(null);
  const [menu, setMenu] = useState(false);
  useEffect(() => { if (s.user) D.myReaction(post.id, s.user.uid).then(setMine).catch(() => {}); }, [post.id, s.user]);
  useEffect(() => { if (p.visibility === 'team' || p.type === 'photo') ensureMediaCookie(); }, [p.visibility, p.type]);
  const onReact = async (e: D.Emoji) => {
    if (!s.requireAuth()) return;
    haptic();
    const prev = mine, next = mine === e ? null : e;
    const r = { ...p.reactions };
    if (prev) r[prev] = Math.max(0, (r[prev] ?? 1) - 1);
    if (next) r[next] = (r[next] ?? 0) + 1;
    setMine(next); setP({ ...p, reactions: r }); // UI optimiste
    try { await D.react(p.id, s.user!.uid, next, prev); } catch { setMine(prev); setP(p); s.toast(t('Réaction non enregistrée')); }
  };
  if (p.hidden && !(s.isAdmin || p.authorUid === s.user?.uid)) return null;
  const isYouthMedia = p.visibility === 'team';
  const pl = p.payload;
  return (
    <article className="card" style={p.hidden ? { opacity: .5 } : undefined}>
      <header className="card-head">
        {p.authorUid ? <Avatar name={p.authorName ?? '?'} /> : <div className="avatar" style={{ background: '#0a0c12', color: '#f26a1b' }}><Ico n="ball" size={22} /></div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="who ellipsis">{p.authorUid ? p.authorName : 'BeHoop'} {pl.teamLabel && <span className="muted" style={{ fontWeight: 400 }}>· {pl.teamLabel}</span>}</div>
          <div className="when">{ago(p.createdAt)} {isYouthMedia && <span className="lock"><Ico n="lock" /> {t('Équipe')}</span>} {p.hidden && <span className="lock">{t('Masqué')}</span>}</div>
        </div>
        <button className="icon-btn" aria-label={t('Plus d\'options')} onClick={() => setMenu(true)}>{Icons.more}</button>
      </header>
      {(p.type === 'score' || p.type === 'live') && <ScoreCard p={pl as ScorePayload} live={p.type === 'live'} />}
      {(p.type === 'score' || p.type === 'live') && video && <ScoreVideo v={video} />}
      {p.type === 'live' && pl.updatedByName && <div className="card-body muted" style={{ paddingTop: 8, fontSize: 14 }}>{t('Mis à jour par {name}', { name: pl.updatedByName })}</div>}
      {(p.type === 'message' || p.type === 'photo' || p.type === 'moment') && pl.text && <div className="card-body">{pl.text}</div>}
      {pl.embed && (() => { const e = parseEmbed(pl.embed); return e ? <Embed e={e} auto /> : null; })()}
      {p.type === 'photo' && <div className="carousel">{(pl.photos as { key: string }[]).map((ph, i) => <img key={i} src={mediaUrl(ph.key)} alt="" loading="lazy" draggable={false} onContextMenu={isYouthMedia ? (e) => e.preventDefault() : undefined} />)}</div>}
      {(p.type === 'video' || p.type === 'moment') && (
        <a href={p.type === 'video' ? `#/video/${pl.matchVideoId}` : `#/video/${pl.matchVideoId}/m-${pl.momentId}`} style={{ display: 'block', position: 'relative', color: '#fff' }}>
          <div style={{ aspectRatio: p.type === 'moment' ? '9/16' : '16/9', maxHeight: p.type === 'moment' ? 520 : undefined, margin: '0 auto', background: `#0a0c12 center/cover url(${pl.posterKey ? mediaUrl(pl.posterKey) : ''})` }} />
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><span style={{ width: 64, height: 64, borderRadius: 32, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(10px)', display: 'grid', placeItems: 'center', fontSize: 26 }}>▶</span></div>
          <div style={{ position: 'absolute', left: 12, bottom: 10, fontFamily: 'Oswald', fontWeight: 700, textShadow: '0 2px 8px #000' }}>{p.type === 'moment' && <><Ico n="bolt" /> {t('Moment')} · </>}{pl.title} {pl.duration ? `· ${fmtDur(pl.duration)}` : ''}</div>
          {pl.score && <div style={{ position: 'absolute', right: 12, bottom: 8, fontFamily: 'Anton', fontSize: 24 }}>{pl.score}</div>}
        </a>)}
      <div className="card-actions">
        {D.EMOJIS.map((e) => <button key={e} className={`react${mine === e ? ' on' : ''}`} onClick={() => onReact(e)} aria-pressed={mine === e} aria-label={t('Réagir {e}', { e })}>{e}{p.reactions[e] ? <span>{p.reactions[e]}</span> : null}</button>)}
        <PostComments p={p} />
        <span style={{ flex: 1 }} />
        {p.type === 'score' && <button className="icon-btn" aria-label={t('Partager')} onClick={() => shareScoreImage(pl as ScorePayload).catch(() => s.toast(t('Partage indisponible')))}>{Icons.share}</button>}
      </div>
      {menu && <PostMenu post={p} onClose={() => setMenu(false)} onChange={setP} />}
    </article>
  );
}

/** Commentaires d'une publication ; carte de score : la discussion du match (la même partout) */
function PostComments({ p }: { p: D.Post }) {
  const gameId = (p.type === 'score' || p.type === 'live') ? (p.payload as ScorePayload).gameId : undefined;
  const youth = useYouth(gameId ? p.teamIds : []);
  const title = gameId ? `${(p.payload as ScorePayload).home.name} – ${(p.payload as ScorePayload).away.name}` : p.authorName ?? 'BeHoop';
  // Contenus d'une équipe Jeunes (privés à l'équipe) : réactions seulement, jamais de commentaires
  return <CommentButton k={gameId ? `game-${gameId}` : `post-${p.id}`} title={title} youth={youth || p.visibility === 'team'} />;
}

function PostMenu({ post, onClose, onChange }: { post: D.Post; onClose: () => void; onChange: (p: D.Post) => void }) {
  const s = useSession();
  const [reporting, setReporting] = useState(false);
  const isAuthor = post.authorUid && post.authorUid === s.user?.uid;
  const isResp = post.teamIds.some((t) => s.responsibleTeams.includes(t));
  const youthMedia = post.visibility === 'team';
  const act = async (f: () => Promise<unknown>, m: string) => { try { await f(); s.toast(m); onClose(); } catch { s.toast(t('Action impossible. Réessaie.')); } };
  // Gérer ses contenus : modifier le texte / le titre, supprimer (vidéo de match et Moment : fichiers compris)
  const [edit, setEdit] = useState(false);
  const pl = post.payload ?? {};
  const kind = post.type === 'video' ? 'video' : post.type === 'moment' ? 'moment' : post.type === 'message' || post.type === 'photo' ? 'text' : null;
  if (edit && kind) {
    const save = async (v: Record<string, string>) => {
      try {
        if (kind === 'video') await api('/video/rename', { matchVideoId: pl.matchVideoId, title: v.title });
        else if (kind === 'moment') await api('/moment/update', { momentId: pl.momentId, title: v.title, text: v.text });
        else await api('/post/edit', { postId: post.id, text: v.text });
        onChange({ ...post, payload: { ...pl, ...v } }); s.toast(t('Modifié'));
      } catch { s.toast(t('Action impossible. Réessaie.')); }
    };
    const fields = kind === 'video' ? [{ key: 'title', label: t('Titre'), value: pl.title ?? '', max: 100, required: true }]
      : kind === 'moment' ? [{ key: 'title', label: t('Titre'), value: pl.title ?? '', max: 80 }, { key: 'text', label: t('Description'), value: pl.text ?? '', max: 500, multiline: true }]
      : [{ key: 'text', label: t('Texte'), value: pl.text ?? '', max: 2000, multiline: true }];
    return <EditSheet title={t('Modifier')} fields={fields} onSave={save} onClose={onClose} />;
  }
  const remove = () => {
    if (kind === 'video') { if (confirm(t('Supprimer la vidéo du match ? Ses Moments et ses fichiers seront supprimés définitivement.'))) act(() => api(`/montage/${pl.matchVideoId}`, undefined, 'DELETE'), t('Vidéo supprimée')); }
    else if (kind === 'moment') { if (confirm(t('Supprimer ce Moment ?'))) act(() => api('/moment/delete', { momentId: pl.momentId }), t('Moment supprimé')); }
    else if (confirm(t('Supprimer cette publication ?'))) act(() => api('/post/delete', { postId: post.id }), t('Publication supprimée'));
  };
  return (
    <Sheet title={reporting ? t('Signaler') : t('Options')} onClose={onClose}>
      {reporting ? <div className="group">{D.REPORT_REASONS.map((r) => <button key={r} className="row" onClick={() => act(() => D.report(post.id, s.user!.uid, r), t('Merci, on va regarder.'))}>{t(r)}</button>)}</div> : (
        <div className="group">
          {youthMedia && !post.hidden && !s.isChild && <button className="row" style={{ color: 'var(--red)' }} onClick={() => s.requireAuth() && confirm(t('Ce contenu sera masqué immédiatement pour tout le monde. Continuer ?')) &&
            act(async () => { await D.hidePost(post.id, 'parent', s.user!.uid); onChange({ ...post, hidden: true }); api('/notify/parent-removal', { postId: post.id }).catch(() => {}); }, t('Contenu retiré.'))}>{t('Je suis parent — retirer ce contenu')}</button>}
          {(isAuthor || isResp || s.isAdmin) && !post.hidden && <button className="row" onClick={() => act(async () => { await D.hidePost(post.id, isAuthor ? 'auteur' : isResp ? 'responsable' : 'admin', s.user!.uid); onChange({ ...post, hidden: true }); }, t('Contenu masqué'))}>{t('Masquer')}</button>}
          {s.isAdmin && post.hidden && <button className="row" onClick={() => act(async () => { await D.unhidePost(post.id); onChange({ ...post, hidden: false }); }, t('Contenu réactivé'))}>{t('Réactiver')}</button>}
          {isAuthor && kind && <button className="row" onClick={() => setEdit(true)}>{kind === 'video' ? t('Renommer') : t('Modifier')}</button>}
          {isAuthor && <button className="row" style={{ color: 'var(--red)' }} onClick={remove}>{t('Supprimer')}</button>}
          <button className="row" onClick={() => s.requireAuth() && setReporting(true)}>{t('Signaler…')}</button>
          <button className="row" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/app/#/post/${post.id}`); s.toast(t('Lien copié')); onClose(); }}>{t('Copier le lien')}</button>
        </div>)}
    </Sheet>
  );
}

export function Feed() {
  const s = useSession();
  const [posts, setPosts] = useState<D.Post[] | null>(null);
  const [err, setErr] = useState('');
  const [more, setMore] = useState(false);
  const cur = useRef<D.FeedCursor | undefined>(undefined);
  const sentinel = useRef<HTMLDivElement>(null);
  const cursorDone = !!cur.current?.done;
  const [pull, setPull] = useState(0);
  // Deux façons de vivre la Tribune : « Parquet », le fil (publications, résultats et actus de ce que je suis, mélangés
  // par date, façon Facebook) et « Highlights », les vidéos en plein écran façon TikTok (le Parquet reste derrière)
  const [reels, setReels] = useState(false);
  useEffect(() => { if (reels) ensureMediaCookie(); }, [reels]);
  const news = useAsync(loadNews, []);
  const key = s.targets.join() + '|' + s.privateTeams.join();
  // Ce que je suis : clubs (directement ou via une équipe) et compétitions — sert à filtrer les actus et à ajouter
  // les résultats des compétitions suivies (calendrier officiel, 10 derniers jours)
  const mine = useAsync(async () => {
    const idx = await teamIndex();
    const comps = (await loadComps().catch(() => [])).filter((c) => s.followedComps.includes(c.id));
    // Clubs suivis en entier → toutes leurs actus ; clubs dont je ne suis que des équipes → catégories de ces équipes
    const clubs = new Set<number>(s.followedClubs);
    const partial = new Map<number, string[]>();
    s.followedTeams.forEach((tid) => { const e = idx.get(tid); if (e && !clubs.has(e.club.id)) partial.set(e.club.id, [...(partial.get(e.club.id) ?? []), e.team.cat]); });
    const since = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
    const data = await Promise.all(comps.map((c) => loadCompData(c).catch(() => null)));
    const games = [...new Map(data.flatMap((x) => x?.games ?? []).filter((g) => isPlayed(g) && g.d >= since).map((g) => [g.id, g])).values()];
    return { idx, clubs, partial, compClubs: new Set(comps.flatMap((c) => c.clubs)), comps: new Set(comps.map((c) => c.id)), games };
  }, [s.followedClubs.join(), s.followedTeams.join(), s.followedComps.join()]);
  const followsNothing = !s.follows.length && !s.memberships.length;
  // Matchs dont la carte de résultat est dans le fil : leur vidéo s'y affiche
  const vids = useScoreVideos([...(posts ?? []).filter((p) => p.type === 'score' || p.type === 'live').map((p) => Number(p.payload.gameId)), ...(mine.data?.games ?? []).map((g) => g.id)].filter(Boolean));
  /** Une actu me concerne : elle cite un club ou une compétition que je suis ; pour un club dont je ne suis que certaines
   *  équipes, seulement si elle est générale ou vise l'une d'elles (voir lib/newsMatch.ts) */
  const relevant = (n: News) => {
    const m = mine.data; if (!m) return false;
    if (n.comps?.some((c) => m.comps.has(c))) return true;
    return !!n.clubs?.some((c) => m.clubs.has(c) || m.compClubs.has(c) || (m.partial.has(c) && newsForTeams(`${n.title} ${n.excerpt}`, m.partial.get(c)!)));
  };

  const load = useCallback(async (reset: boolean) => {
    if (!s.user || (!s.targets.length && !s.privateTeams.length)) { setPosts([]); return; }
    setErr(t(''));
    try {
      if (reset) cur.current = undefined;
      else if (cur.current?.done) return;
      setMore(true);
      const r = await D.feedPage(s.targets, s.privateTeams, cur.current);
      cur.current = r.cursor;
      setPosts((p) => (reset ? r.posts : [...(p ?? []), ...r.posts.filter((x) => !p?.some((y) => y.id === x.id))]));
    } catch { setErr(t('Impossible de charger ton fil.')); } finally { setMore(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, s.user]);
  useEffect(() => { load(true); }, [load]);
  useEffect(() => {
    const el = sentinel.current; if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && !more && posts?.length && load(false), { rootMargin: '600px' });
    io.observe(el); return () => io.disconnect();
  }, [load, more, posts?.length]);
  // Tirer pour rafraîchir
  useEffect(() => {
    let y0 = 0, d = 0;
    const st = (e: TouchEvent) => { y0 = window.scrollY <= 0 ? e.touches[0].clientY : -1; };
    const mv = (e: TouchEvent) => { if (y0 < 0) return; d = Math.max(0, Math.min(100, e.touches[0].clientY - y0)); setPull(d); };
    const en = () => { if (d > 70) { haptic(); load(true); } d = 0; setPull(0); };
    window.addEventListener('touchstart', st, { passive: true }); window.addEventListener('touchmove', mv, { passive: true }); window.addEventListener('touchend', en);
    return () => { window.removeEventListener('touchstart', st); window.removeEventListener('touchmove', mv); window.removeEventListener('touchend', en); };
  }, [load]);

  if (!s.user) return (
    <Screen title={t('Tribune')} home hideTitle aside={<FeedAside />}><NewsCarousel /><Empty ill="ball" title={t('Ton fil basket')} text={t('Crée ton compte pour suivre tes clubs : résultats, photos, vidéos de match et scores en direct.')}
      action={<><button className="btn" onClick={() => s.requireAuth()}>{t('Créer mon compte')}</button><a className="btn ghost" href="/">{t('Accueil')}</a></>} /></Screen>
  );
  return (
    <Screen title={t('Tribune')} home hideTitle aside={<FeedAside />}>
      <Stories />
      <NewsCarousel />
      {followsNothing && <Suggestions />}
      <div className="seg tribune-seg" role="tablist">
        <button role="tab" className="on" aria-selected onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}><Ico n="ball" />{t('Parquet')}</button>
        <button role="tab" aria-selected={false} onClick={() => { haptic(); setReels(true); }}><Ico n="video" />{t('Highlights')}</button>
      </div>
      <div style={{ height: pull * .6, transition: pull ? 'none' : 'height .3s', display: 'grid', placeItems: 'center', overflow: 'hidden' }} aria-hidden>{pull > 70 ? '↻ Relâche' : pull > 10 ? '↓' : ''}</div>
      {err && <ErrorBox msg={err} retry={() => load(true)} />}
      {posts === null ? <Skeleton h={260} /> : (() => {
          // Ton fil = ce que tu suis : publications, résultats des compétitions suivies et actus qui les citent, mélangés par date.
          // Les actus ne remontent pas plus loin que les publications chargées.
          const myNews = (news.data?.items ?? []).filter((n) => readable(n) && relevant(n));
          const allLink = <a className="btn ghost small" style={{ display: 'flex', margin: '0 auto 14px' }} href="#/actus">{t('Toute l’actu du basket ›')}</a>;
          const oldest = posts.length ? posts[posts.length - 1].createdAt : 0;
          // Les Moments vont dans « Highlights » (et sur la page du match), pas dans le Parquet
          // Vidéo de match : montrée dans la carte de résultat du match ; le post vidéo séparé n'apparaît plus
          const merged = new Set([...vids.values()].map((v) => v.id));
          const mix: { t: number; el: JSX.Element }[] = posts.filter((p) => p.type !== 'moment' && !(p.type === 'video' && merged.has(p.payload.matchVideoId)))
            .map((p) => ({ t: p.createdAt, el: <PostCard key={p.id} post={p} video={p.type === 'score' || p.type === 'live' ? vids.get(p.payload.gameId) : undefined} /> }));
          const known = new Set(posts.filter((p) => p.type === 'score' || p.type === 'live').map((p) => p.payload.gameId));
          for (const g of mine.data?.games ?? []) if (!known.has(g.id)) mix.push({ t: Date.parse(`${g.d}T${g.t || '20:00'}`) + 2 * 3600e3, el: <GameScoreCard key={`g${g.id}`} g={g} idx={mine.data!.idx} label={g.sn} video={vids.get(g.id)} /> });
          myNews.filter((n) => Date.parse(n.date) >= oldest || cursorDone || !posts.length).forEach((n) => mix.push({ t: Date.parse(n.date), el: <NewsCard key={`n${n.id}`} n={n} wide list={myNews} /> }));
          mix.sort((a, b) => b.t - a.t);
          if (mix.length) return <>{mix.slice(0, 80).map((x) => x.el)}{allLink}</>;
          return <Empty ill="news" title={t('Ton fil est vide')} text={t('Suis des clubs, des équipes ou des compétitions pour voir leurs résultats, publications et actus.')}
            action={<a className="btn" href="#/explorer">{t('Trouver des clubs')}</a>} />;
        })()}
      <div ref={sentinel} />
      {more && posts && <Skeleton h={200} n={1} />}
      {reels && <Reels onClose={() => setReels(false)} items={[
        ...(news.data?.videos ?? []).map(reelOfVideo),
        ...(posts ?? []).filter((p) => !p.hidden && isMedia(p)).flatMap((p): Reel[] => {
          const e = p.payload?.embed ? parseEmbed(p.payload.embed) : null;
          if (e?.kind === 'youtube') return [{ kind: 'yt', key: `p${p.id}`, id: e.id, short: e.vertical, title: p.payload.text ?? '', by: p.authorName ?? 'BeHoop', date: p.createdAt }];
          // Moment : l'extrait vertical (MP4) du match, lu par notre lecteur ; poster = image du match
          if (p.type === 'moment' && p.payload?.momentId) {
            const vis = p.visibility === 'team' ? `team-${p.teamIdPrivate}` : 'public';
            return [{ kind: 'clip', key: `p${p.id}`, src: mediaUrl(`moments/${vis}/${p.payload.matchVideoId}/${p.payload.momentId}.mp4`), poster: p.payload.posterKey ? mediaUrl(p.payload.posterKey) : undefined,
              title: p.payload.title ?? '', by: p.authorName || 'BeHoop', date: p.createdAt, href: `#/video/${p.payload.matchVideoId}/m-${p.payload.momentId}` }];
          }
          const ph = p.type === 'photo' ? (p.payload.photos as { key: string }[] | undefined)?.[0] : undefined;
          return ph ? [{ kind: 'photo', key: `p${p.id}`, src: mediaUrl(ph.key), title: p.payload.text ?? '', by: p.authorName ?? 'BeHoop', date: p.createdAt, href: `#/post/${p.id}` }] : [];
        }),
      ].sort((a, b) => b.date - a.date)} />}
      <BackToTop />
    </Screen>
  );
}

/** Flèche « remonter » : apparaît après un écran et demi de défilement, disparaît en haut */
function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => { const f = () => setShow(scrollY > innerHeight * 1.5); f(); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  return <button className={`to-top${show ? ' on' : ''}`} onClick={() => { haptic(); scrollTo({ top: 0, behavior: 'smooth' }); }} aria-label={t('Remonter en haut')} tabIndex={show ? 0 : -1}><Ico n="chevLeft" size={22} style={{ transform: 'rotate(90deg)' }} /></button>;
}

/** Pour bien démarrer : les compétitions les plus suivies, à suivre d'un geste. */
/** Ordinateur : colonne de droite du fil — à la une, mes prochains matchs, compétitions */
function FeedAside() {
  const s = useSession();
  const news = useAsync(loadNews, []);
  const top = topStories(news.data?.items ?? [], 5);
  const next = useAsync(async () => {
    if (!s.followedTeams.length) return [];
    const idx = await teamIndex();
    const clubs = [...new Set(s.followedTeams.map((x) => idx.get(x)?.club.id).filter((x): x is number => !!x))];
    const today = new Date().toISOString().slice(0, 10);
    const all = (await Promise.all(clubs.map((c) => loadClub(c).catch(() => null)))).flatMap((x) => x?.games ?? []);
    return [...new Map(all.filter((g) => g.d >= today && !isPlayed(g) && (s.followedTeams.includes(g.h) || s.followedTeams.includes(g.a))).map((g) => [g.id, g])).values()]
      .sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t)).slice(0, 5);
  }, [s.followedTeams.join()]);
  const comps = useAsync(loadComps, []);
  const mine = (comps.data ?? []).filter((c) => s.followedComps.includes(c.id));
  const sugg = (comps.data ?? []).filter((c) => c.rank < 20 && !s.followedComps.includes(c.id)).slice(0, 4);
  return (
    <>
      {top.length > 0 && <section className="aside-card">
        <div className="group-title"><Ico n="news" />{t('À la une')}</div>
        {top.map((n) => <a key={n.id} className="aside-news" href={n.url} target="_blank" rel="noopener" onClick={readerClick(top, n)}>
          <span className="ph"><Ico n="ball" />{n.image && <img src={n.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => e.currentTarget.remove()} />}</span>
          <span><b>{n.title}</b><small>{n.source}</small></span></a>)}
        <a className="aside-more" href="#/actus">{t('Toutes les actus ›')}</a>
      </section>}
      {!!next.data?.length && <section className="aside-card">
        <div className="group-title"><Ico n="calendar" />{t('Tes prochains matchs')}</div>
        {next.data.map((g) => <a key={g.id} className="aside-row" href={`#/match/${g.s}/${g.id}`}>
          <span className="when">{frDate(g.d, { weekday: 'short', day: 'numeric' })}<br />{g.t}</span>
          <span className="ellipsis"><b className="ellipsis" style={{ display: 'block' }}>{g.hn}</b><span className="ellipsis" style={{ display: 'block' }}>{g.an}</span></span></a>)}
        <a className="aside-more" href="#/matchs">{t('Tous mes matchs ›')}</a>
      </section>}
      {(mine.length > 0 || sugg.length > 0) && <section className="aside-card">
        <div className="group-title"><Ico n="trophy" />{mine.length ? t('Mes compétitions') : t('Compétitions à suivre')}</div>
        {(mine.length ? mine.slice(0, 6) : sugg).map((c) => <div key={c.id} className="aside-row">
          <CompLogo c={c} size={32} /><a className="grow ellipsis" href={`#/competition/${c.id}`} style={{ color: 'inherit' }}>{c.name}</a>{!mine.length && <CompFollowButton id={c.id} />}</div>)}
      </section>}
    </>
  );
}

function Suggestions() {
  const comps = useAsync(loadComps, []);
  const list = (comps.data ?? []).filter((c) => c.rank < 20).slice(0, 8);
  if (!list.length) return null;
  return (
    <section className="card" style={{ padding: 14 }}>
      <div style={{ fontWeight: 700 }}>{t('Pour bien démarrer')}</div>
      <div className="muted" style={{ fontSize: 14, margin: '2px 0 10px' }}>{t('Suis des compétitions pour voir leurs résultats et leurs actus dans ton fil.')}</div>
      <div className="group" style={{ margin: 0 }}>{list.map((c) => (
        <div key={c.id} className="row"><CompLogo c={c} size={36} />
          <a className="grow ellipsis" href={`#/competition/${c.id}`} style={{ color: 'inherit' }}>{c.name}<div className="sub">{c.sub}</div></a><CompFollowButton id={c.id} /></div>))}</div>
      <a className="btn secondary small mt" href="#/explorer">{t('Trouver mon club')}</a>
    </section>
  );
}

export function PostPage({ id }: { id: string }) {
  const { data, error, loading } = useAsync(() => D.getPost(id), [id]);
  const s = useSession();
  // Carte score de mini-basket ouverte sans compte : réservée aux membres connectés (shared/mini.ts)
  const locked = !s.user && (data?.type === 'score' || data?.type === 'live') && isMini((data.payload as ScorePayload).competition);
  return <Screen title={t('Publication')} back="fil">{loading ? <Skeleton /> : error ? <ErrorBox msg={error} /> : locked ? <MiniLocked /> : data ? <PostCard post={data} /> : <Empty ill="help" title={t('Publication introuvable')} />}</Screen>;
}

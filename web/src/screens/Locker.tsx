// Onglet « Vestiaire » : la bibliothèque. Les vidéos de match et la galerie de mon équipe (ou de mes clubs suivis),
// et « Mes créations » : mes montages (Alley-oop), mes publications (Passe) et les montages pas encore envoyés.
import { useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { mediaUrl, ensureMediaCookie } from '../lib/api';
import { teamIndex, teamLabel } from '../lib/data';
import { Screen, Empty, Skeleton, ErrorBox, useAsync, MoreList } from '../ui/kit';
import { PostCard } from './Feed';
import { store } from '../lib/util';
import { t, tn } from '../lib/i18n';
import { Ico } from '../ui/icons';
type Post = D.Post;

export function Locker() {
  const s = useSession();
  const [tab, setTab] = useState<'team' | 'mine'>(() => store.get<'team' | 'mine'>('behoop.vestiaire', 'team'));
  const go = (v: 'team' | 'mine') => { setTab(v); store.set('behoop.vestiaire', v); };
  if (!s.user) return <Screen title={t('Vestiaire')}><Empty ill="locker" title={t('Ta bibliothèque')} text={t('Vidéos de match, photos de l’équipe et tes créations, au même endroit.')} action={<button className="btn" onClick={() => s.requireAuth()}>{t('Se connecter')}</button>} /></Screen>;
  const member = s.privateTeams.length > 0;
  return (
    <Screen narrow title={t('Vestiaire')}>
      <div className="seg" role="tablist">
        <button role="tab" aria-selected={tab === 'team'} className={tab === 'team' ? 'on' : ''} onClick={() => go('team')}>{member ? t('Équipe') : t('Mes clubs')}</button>
        <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => go('mine')}>{t('Mes créations')}</button>
      </div>
      {tab === 'team' ? <TeamLib /> : <MyLib />}
    </Screen>
  );
}

/** Vidéos de match (et moments) puis galerie photo, à partir d'une liste de publications */
function Media({ posts, empty }: { posts: Post[]; empty: React.ReactNode }) {
  const videos = posts.filter((p) => (p.type === 'video' || p.type === 'moment') && !p.hidden && p.payload.matchVideoId);
  const photos = posts.filter((p) => p.type === 'photo' && !p.hidden).flatMap((p) => ((p.payload.photos ?? []) as { key: string }[]).map((ph) => ({ key: ph.key, post: p.id })));
  if (!videos.length && !photos.length) return <>{empty}</>;
  return (
    <>
      {videos.length > 0 && <>
        <div className="group-title"><Ico n="video" />{t('Vidéos de match')}</div>
        <div className="lib-videos">{videos.slice(0, 12).map((p) => (
          <a key={p.id} className="lib-video" href={p.type === 'video' ? `#/video/${p.payload.matchVideoId}` : `#/video/${p.payload.matchVideoId}/m-${p.payload.momentId}`}>
            <span className="thumb" style={{ backgroundImage: p.payload.posterKey ? `url(${mediaUrl(p.payload.posterKey)})` : undefined }}>
              <span className="lib-play" aria-hidden><Ico n="play" /></span>{p.type === 'moment' && <span className="lib-tag"><Ico n="bolt" />{t('Moment')}</span>}</span>
            <b className="ellipsis">{p.payload.title}</b>{p.payload.score && <small>{p.payload.score}</small>}
          </a>))}</div>
      </>}
      {photos.length > 0 && <>
        <div className="group-title"><Ico n="image" />{t('Galerie')}</div>
        <MoreList items={photos} step={24} className="grid3 lib-grid" render={(ph, i) => (
          <a key={i} className="thumb" href={`#/post/${ph.post}`} style={{ backgroundImage: `url(${mediaUrl(ph.key)})` }} aria-label={t('Voir la photo')} />)} />
      </>}
    </>
  );
}

/** Équipe : mes équipes (privé compris) ; sinon les clubs et équipes que je suis */
function TeamLib() {
  const s = useSession();
  const idx = useAsync(teamIndex, []);
  const teams = s.privateTeams;
  const hasClubs = s.targets.length > 0;
  // Même choix que dans Saison : l'équipe par défaut, « Mes clubs » (0) seulement si choisi
  const [sel, setSel] = useState<number | undefined>(() => store.get<number | undefined>('behoop.equipe', undefined));
  const current = sel === 0 && hasClubs ? 0 : sel !== undefined && teams.includes(sel) ? sel : teams[0] ?? 0;
  const name = (tid: number) => { const e = idx.data?.get(tid); return e ? `${e.club.short} · ${teamLabel(e.team)}` : `${t('Équipe')} ${tid}`; };
  return (
    <>
      {teams.length + (hasClubs ? 1 : 0) > 1 && <div className="chips">
        {teams.map((tid) => <button key={tid} className={`chip${current === tid ? ' on' : ''}`} onClick={() => { setSel(tid); store.set('behoop.equipe', tid); }}>{name(tid)}</button>)}
        {hasClubs && <button className={`chip${current === 0 ? ' on' : ''}`} onClick={() => { setSel(0); store.set('behoop.equipe', 0); }}><Ico n="star" />{t('Mes clubs')}</button>}
      </div>}
      {current ? <TeamMedia key={current} teamId={current} /> : hasClubs ? <ClubsMedia />
        : <Empty ill="locker" title={t('Ton vestiaire est vide')} text={t('Suis tes clubs ou rejoins ton équipe : leurs vidéos de match et leurs photos arrivent ici.')} action={<a className="btn" href="#/explorer">{t('Explorer')}</a>} />}
    </>
  );
}

function TeamMedia({ teamId }: { teamId: number }) {
  const data = useAsync(async () => { await ensureMediaCookie(); return D.postsForTeam(teamId, true); }, [teamId]);
  if (!data.data) return data.error ? <Empty ill="alert" title={data.error} /> : <Skeleton h={120} n={3} />;
  const posts = data.data;
  return (
    <>
      <Media posts={posts} empty={<Empty ill="video" title={t('Pas encore de vidéo ni de photo')} text={t('Fais une Passe (photo) ou un Alley-oop (montage du match) : l’équipe les retrouvera ici.')} />} />
      <div className="hstack lib-head">
        <div className="group-title" style={{ margin: 0 }}>{t('Fil de l\'équipe')}</div>
        <a className="btn small secondary" href="#/publier?photo=1"><Ico n="pass" />{t('Passe')}</a>
      </div>
      {posts.length === 0 ? <p className="muted" style={{ margin: '0 4px 20px' }}>{t('Les résultats, photos et vidéos de l\'équipe apparaîtront ici.')}</p>
        : <MoreList items={posts} step={10} className="" render={(p) => <PostCard key={p.id} post={p} />} />}
    </>
  );
}

/** Mes clubs suivis : les dernières vidéos et photos publiques (et privées de mes équipes) */
function ClubsMedia() {
  const s = useSession();
  const data = useAsync(async () => { await ensureMediaCookie(); return (await D.feedPage(s.targets, s.privateTeams)).posts; }, [s.targets.join()]);
  if (!data.data) return data.error ? <Empty ill="alert" title={data.error} /> : <Skeleton h={120} n={3} />;
  return <Media posts={data.data} empty={<Empty ill="video" title={t('Pas encore de vidéo ni de photo')} text={t('Les vidéos de match et les photos de tes clubs arriveront ici.')} action={<a className="btn secondary" href="#/fil">{t('Voir la Tribune')}</a>} />} />;
}

/** Montages commencés sur ce téléphone et pas encore envoyés (même règle que l'écran Montage) */
type DraftLite = { id: string; gameId: number; step: number; settings: { title: string }; media: { kind: string }[] };
function openDrafts(): DraftLite[] {
  const out: DraftLite[] = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (/^behoop\.montage\.[a-z0-9]+$/.test(k)) { const d = store.get<DraftLite | null>(k, null); if (d && d.step < 4 && d.media?.length) out.push(d); } } } catch { /* stockage indisponible */ }
  const seen = new Set<number>();
  return out.sort((a, b) => b.media.length - a.media.length).filter((d) => !seen.has(d.gameId) && seen.add(d.gameId));
}

/** Mes créations : montages, publications, brouillons */
function MyLib() {
  const s = useSession();
  const drafts = useMemo(openDrafts, []);
  const videos = useAsync(() => D.myVideos(s.user!.uid).catch(() => []), [s.user?.uid]);
  const posts = useAsync(async () => { await ensureMediaCookie(); return D.myPosts(s.user!.uid, s.privateTeams); }, [s.user?.uid, s.privateTeams.join()]);
  const photos = (posts.data ?? []).filter((p) => p.type === 'photo' && !p.hidden).flatMap((p) => ((p.payload.photos ?? []) as { key: string }[]).map((ph) => ({ key: ph.key, post: p.id })));
  const texts = (posts.data ?? []).filter((p) => p.type !== 'photo');
  const loading = !videos.data || (!posts.data && !posts.error);
  const nothing = !loading && !drafts.length && !videos.data!.length && !(posts.data ?? []).length;
  return (
    <>
      <div className="lib-actions">
        <a className="lib-action" href="#/publier?photo=1"><span className="play-ic" aria-hidden><Ico n="pass" /></span><b>{t('Passe')}</b><small>{t('Photo / message')}</small></a>
        <a className="lib-action oop" href="#/montage/new"><span className="play-ic" aria-hidden><Ico n="alleyoop" /></span><b>{t('Alley-oop')}</b><small>{t('Montage de match')}</small></a>
      </div>
      {drafts.length > 0 && <>
        <div className="group-title"><Ico n="edit" />{t('À terminer')}</div>
        <div className="group">{drafts.map((d) => (
          <a key={d.id} className="row" href={`#/montage/${d.id}`}><span className="grow"><span className="nm ellipsis">{d.settings.title}</span>
            <span className="sub">{t('{v} vidéo(s) · {p} photo(s)', { v: d.media.filter((m) => m.kind === 'video').length, p: d.media.filter((m) => m.kind === 'photo').length })}</span></span><span className="chev">›</span></a>))}</div>
      </>}
      {posts.error && <ErrorBox msg={posts.error} retry={posts.reload} />}
      {loading ? <Skeleton h={64} n={3} /> : nothing ? <Empty ill="sparkles" title={t('Rien créé pour l’instant')} text={t('Ta première Passe ou ton premier Alley-oop apparaîtra ici.')} /> : <>
        {videos.data!.length > 0 && <>
          <div className="group-title"><Ico n="alleyoop" />{t('Mes montages')}</div>
          <div className="group">{videos.data!.map((v) => (
            <a key={v.id} className="row" href={v.status === 'ready' ? `#/video/${v.id}` : `#/montage/${v.id}`}>
              <span className={`lib-st ${v.status === 'ready' ? 'ok' : v.status === 'error' ? 'ko' : ''}`} aria-hidden><Ico n={v.status === 'ready' ? 'play' : v.status === 'error' ? 'alert' : 'hourglass'} /></span>
              <span className="grow"><span className="nm ellipsis">{v.title}</span><span className="sub">{v.status === 'ready' ? t('Prête') : v.status === 'error' ? t('Échec du montage') : t('Montage en cours…')}</span></span><span className="chev">›</span>
            </a>))}</div>
        </>}
        {photos.length > 0 && <>
          <div className="group-title"><Ico n="image" />{tn(photos.length, 'Ma photo', 'Mes photos ({n})')}</div>
          <MoreList items={photos} step={24} className="grid3 lib-grid" render={(ph, i) => (
            <a key={i} className="thumb" href={`#/post/${ph.post}`} style={{ backgroundImage: `url(${mediaUrl(ph.key)})` }} aria-label={t('Voir la photo')} />)} />
        </>}
        {texts.length > 0 && <>
          <div className="group-title"><Ico n="comment" />{t('Mes messages')}</div>
          <MoreList items={texts} step={10} className="" render={(p) => <PostCard key={p.id} post={p} />} />
        </>}
      </>}
    </>
  );
}

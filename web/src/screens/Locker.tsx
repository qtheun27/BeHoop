// Onglet « Vestiaire » : la bibliothèque.
// « Équipe » : le fil d'actualité de l'équipe, comme la Tribune mais seulement l'équipe (et son club) : bandeau de l'équipe,
// ses vidéos de match en raccourci, puis toutes ses publications par date (privées comprises).
// Sans équipe : « Mes clubs », la même chose pour les clubs et équipes suivis.
// « Mes créations » rangées par sorte : Vidéos (montages Alley-oop, finis ou à terminer), Photos, Messages (Passe sans photo).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { mediaUrl, ensureMediaCookie } from '../lib/api';
import { teamIndex, teamLabel } from '../lib/data';
import { Screen, Empty, Skeleton, ErrorBox, useAsync, MoreList, Disc } from '../ui/kit';
import { PostCard, useScoreVideos } from './Feed';
import { clubColors } from '../lib/theme';
import { store, frDate } from '../lib/util';
import { t, tn } from '../lib/i18n';
import { Ico } from '../ui/icons';

type Post = D.Post;
const isVideoType = (k: string) => k === 'video' || k === 'moment';
const isVideo = (p: Post) => isVideoType(p.type) && !p.hidden && !!p.payload.matchVideoId;
const videoHref = (p: Post) => (p.type === 'video' ? `#/video/${p.payload.matchVideoId}` : `#/video/${p.payload.matchVideoId}/m-${p.payload.momentId}`);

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
      {tab === 'team' ? (member ? <TeamLib /> : <ClubsLib />) : <MyLib />}
    </Screen>
  );
}

/* ---------- Équipe ---------- */

/** Mes équipes : toutes ensemble (« Tout ») ou une seule */
function TeamLib() {
  const s = useSession();
  const idx = useAsync(teamIndex, []);
  const teams = s.privateTeams;
  const [sel, setSel] = useState<number>(() => { const v = store.get<number>('behoop.vestiaire.equipe', 0); return teams.includes(v) ? v : 0; });
  const pick = (v: number) => { setSel(v); store.set('behoop.vestiaire.equipe', v); };
  const scope = sel && teams.includes(sel) ? [sel] : teams;
  // Le fil de mes équipes et de leurs clubs : publications de l'équipe (privées comprises) et du club
  const targets = useMemo(() => {
    const out = new Set<string>();
    scope.forEach((tid) => { out.add(`t:${tid}`); const c = idx.data?.get(tid)?.club.id; if (c && !sel) out.add(`c:${c}`); });
    return [...out];
  }, [scope.join(), idx.data, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (tid: number) => { const e = idx.data?.get(tid); return e ? `${e.club.short} · ${teamLabel(e.team)}` : `${t('Équipe')} ${tid}`; };
  if (!idx.data) return <Skeleton h={120} n={3} />;
  return (
    <>
      {teams.length > 1 && <div className="chips">
        <button className={`chip${!sel ? ' on' : ''}`} onClick={() => pick(0)}>{t('Tout')}</button>
        {teams.map((tid) => <button key={tid} className={`chip${sel === tid ? ' on' : ''}`} onClick={() => pick(tid)}>{name(tid)}</button>)}
      </div>}
      {scope.length === 1 && <TeamBanner tid={scope[0]} />}
      <Library key={targets.join()} targets={targets} priv={scope} title={scope.length === 1 ? t('Fil de l\'équipe') : t('Fil de mes clubs')} />
    </>
  );
}

/** Sans équipe : les clubs et équipes que je suis */
function ClubsLib() {
  const s = useSession();
  if (!s.targets.length) return <Empty ill="locker" title={t('Ton vestiaire est vide')} text={t('Suis tes clubs ou rejoins ton équipe : leurs vidéos de match et leurs photos arrivent ici.')} action={<a className="btn" href="#/explorer">{t('Explorer')}</a>} />;
  return <Library key={s.targets.join()} targets={s.targets} priv={[]} title={t('Fil de mes clubs')} />;
}

/** Bandeau de l'équipe choisie (couleurs du club), avec le lien vers sa page */
function TeamBanner({ tid }: { tid: number }) {
  const idx = useAsync(teamIndex, []);
  const e = idx.data?.get(tid);
  if (!e) return null;
  return (
    <a className="lib-banner" href={`#/equipe/${tid}`} style={{ background: clubColors(e.club).grad }}>
      <Disc src={e.club.logo} name={e.club.name} size={50} ring="#fff" />
      <span className="grow"><b>{teamLabel(e.team)}</b><small>{e.club.name}</small></span>
      <span className="lib-banner-go">{t('Page de l’équipe')} ›</span>
    </a>
  );
}

/** Le fil, comme la Tribune : raccourcis vers les vidéos de match, une Passe à publier, puis les publications par date */
function Library({ targets, priv, title }: { targets: string[]; priv: number[]; title: string }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const cur = useRef<D.FeedCursor | undefined>(undefined);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = async () => {
    if (busy || cur.current?.done) return;
    setBusy(true);
    try {
      await ensureMediaCookie();
      const r = await D.feedPage(targets, priv, cur.current);
      cur.current = r.cursor;
      setPosts((p) => { const seen = new Set((p ?? []).map((x) => x.id)); return [...(p ?? []), ...r.posts.filter((x) => !seen.has(x.id))]; });
    } catch { setErr(t('Chargement impossible. Vérifie ta connexion et réessaie.')); } finally { setBusy(false); }
  };
  useEffect(() => { more(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Comme la Tribune : la suite se charge en descendant
  useEffect(() => {
    const el = sentinel.current; if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && posts?.length) more(); }, { rootMargin: '600px' });
    io.observe(el); return () => io.disconnect();
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const vids = useScoreVideos((posts ?? []).filter((p) => p.type === 'score' || p.type === 'live').map((p) => Number(p.payload.gameId)).filter(Boolean));
  if (err && !posts) return <ErrorBox msg={err} retry={() => { setErr(''); more(); }} />;
  if (!posts) return <Skeleton h={120} n={3} />;
  const videos = posts.filter(isVideo);
  // Fil : tout sauf les Moments (dans les raccourcis vidéo) ; une vidéo de match déjà montrée dans la carte de son résultat n'est pas répétée
  const merged = new Set([...vids.values()].map((v) => v.id));
  const feed = posts.filter((p) => !p.hidden && p.type !== 'moment' && !(p.type === 'video' && merged.has(p.payload.matchVideoId)));
  return (
    <>
      {videos.length > 0 && <>
        <div className="group-title"><Ico n="video" />{tn(videos.length, '{n} vidéo de match', '{n} vidéos de match')}</div>
        <div className="lib-strip">{videos.map((p) => (
          <a key={p.id} className="lib-video" href={videoHref(p)}>
            <span className="thumb" style={{ backgroundImage: p.payload.posterKey ? `url(${mediaUrl(p.payload.posterKey)})` : undefined }}>
              <span className="lib-play" aria-hidden><Ico n="play" /></span>{p.type === 'moment' && <span className="lib-tag"><Ico n="bolt" />{t('Moment')}</span>}</span>
            <b className="ellipsis">{p.payload.title}</b>{p.payload.score && <small>{p.payload.score}</small>}
          </a>))}</div>
      </>}
      <div className="group-title">{title}</div>
      <a className="lib-compose" href="#/publier?photo=1">
        <span className="play-ic" aria-hidden><Ico n="pass" /></span>
        <span className="grow">{t('Une Passe pour l’équipe : photo ou message')}</span>
        <Ico n="image" />
      </a>
      {feed.length === 0 ? <p className="muted lib-none">{t('Les résultats, photos et messages apparaîtront ici.')}</p>
        : feed.map((p) => <PostCard key={p.id} post={p} video={p.type === 'score' || p.type === 'live' ? vids.get(p.payload.gameId) : undefined} />)}
      <div ref={sentinel} />
      {busy && <Skeleton h={200} n={1} />}
      {err && <ErrorBox msg={err} retry={() => { setErr(''); more(); }} />}
    </>
  );
}

/* ---------- Mes créations ---------- */

/** Montages commencés sur ce téléphone et pas encore envoyés (même règle que l'écran Montage) */
type DraftLite = { id: string; gameId: number; step: number; settings: D.MyVideo['settings'] & { title: string }; media: { kind: string }[] };
function openDrafts(): DraftLite[] {
  const out: DraftLite[] = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (/^behoop\.montage\.[a-z0-9]+$/.test(k)) { const d = store.get<DraftLite | null>(k, null); if (d && d.step < 4 && d.media?.length) out.push(d); } } } catch { /* stockage indisponible */ }
  const seen = new Set<number>();
  return out.sort((a, b) => b.media.length - a.media.length).filter((d) => !seen.has(d.gameId) && seen.add(d.gameId));
}

function MyLib() {
  const s = useSession();
  const drafts = useMemo(openDrafts, []);
  const videos = useAsync(async () => { await ensureMediaCookie().catch(() => {}); return D.myVideos(s.user!.uid).catch(() => [] as D.MyVideo[]); }, [s.user?.uid]);
  const posts = useAsync(async () => { await ensureMediaCookie().catch(() => {}); return D.myPosts(s.user!.uid, s.privateTeams); }, [s.user?.uid, s.privateTeams.join()]);
  const photos = (posts.data ?? []).filter((p) => p.type === 'photo' && !p.hidden).flatMap((p) => ((p.payload.photos ?? []) as { key: string }[]).map((ph) => ({ key: ph.key, post: p.id })));
  // Messages : mes Passes sans photo (les vidéos sont dans « Vidéos », les photos dans « Photos »)
  const texts = (posts.data ?? []).filter((p) => p.type !== 'photo' && !isVideoType(p.type));
  const nVid = drafts.length + (videos.data ?? []).length;
  const loading = !videos.data || (!posts.data && !posts.error);
  const [kind, setKind] = useState<'vid' | 'photo' | 'text' | null>(() => store.get<'vid' | 'photo' | 'text' | null>('behoop.vestiaire.cree', null));
  const pick = (k: 'vid' | 'photo' | 'text') => { setKind(k); store.set('behoop.vestiaire.cree', k); };
  // Par défaut : la première sorte qui a du contenu
  const shown = kind ?? (nVid ? 'vid' : photos.length ? 'photo' : texts.length ? 'text' : 'vid');
  const kinds: ['vid' | 'photo' | 'text', string, number, 'video' | 'image' | 'comment'][] = [['vid', t('Vidéos'), nVid, 'video'], ['photo', t('Photos'), photos.length, 'image'], ['text', t('Messages'), texts.length, 'comment']];
  return (
    <>
      <div className="lib-actions">
        <a className="lib-action" href="#/publier?photo=1"><span className="play-ic" aria-hidden><Ico n="pass" /></span><b>{t('Passe')}</b><small>{t('Photo / message')}</small></a>
        <a className="lib-action oop" href="#/montage/new"><span className="play-ic" aria-hidden><Ico n="alleyoop" /></span><b>{t('Alley-oop')}</b><small>{t('Montage de match')}</small></a>
      </div>
      {posts.error && <ErrorBox msg={posts.error} retry={posts.reload} />}
      <div className="chips lib-kinds" role="tablist">
        {kinds.map(([k, label, n, ic]) => (
          <button key={k} role="tab" aria-selected={shown === k} className={`chip${shown === k ? ' on' : ''}`} onClick={() => pick(k)}>
            <Ico n={ic} />{label}{!loading && <span className="lib-count">{n}</span>}
          </button>))}
      </div>
      {loading ? <Skeleton h={64} n={3} /> : shown === 'vid' ? (nVid ? (
        <div className="mv-grid">
          {drafts.map((d) => <Reel key={d.id} href={`#/montage/${d.id}`} st={d.settings} draft={d} title={d.settings.title} />)}
          {(videos.data ?? []).map((v) => <Reel key={v.id} href={v.status === 'ready' ? `#/video/${v.id}` : `#/montage/${v.id}`} st={v.settings} v={v} title={v.title} />)}
        </div>)
        : <Empty ill="sparkles" title={t('Pas encore de montage')} text={t('Ton premier Alley-oop (montage de match) apparaîtra ici.')} action={<a className="btn" href="#/montage/new">{t('Alley-oop')}</a>} />)
      : shown === 'photo' ? (photos.length
        ? <MoreList items={photos} step={24} className="grid3 lib-grid" render={(ph, i) => (
            <a key={i} className="thumb" href={`#/post/${ph.post}`} style={{ backgroundImage: `url(${mediaUrl(ph.key)})` }} aria-label={t('Voir la photo')} />)} />
        : <Empty ill="sparkles" title={t('Pas encore de photo')} text={t('Les photos de tes Passes apparaîtront ici.')} action={<a className="btn" href="#/publier?photo=1">{t('Passe')}</a>} />)
      : (texts.length
        ? <MoreList items={texts} step={10} className="" render={(p) => <PostCard key={p.id} post={p} />} />
        : <Empty ill="sparkles" title={t('Pas encore de message')} text={t('Tes Passes sans photo apparaîtront ici.')} action={<a className="btn" href="#/publier">{t('Passe')}</a>} />)}
    </>
  );
}

/** Affiche d'un montage : image de la vidéo (ou couleurs des deux équipes), logos et score, état, date */
function Reel({ href, st, v, draft, title }: { href: string; st?: D.MyVideo['settings']; v?: D.MyVideo; draft?: DraftLite; title: string }) {
  const home = st?.home, away = st?.away;
  // Score final : enregistré { home, away } (Firestore n'accepte pas les tableaux de tableaux), [h, a] dans un brouillon
  const last = st?.scores?.length ? st.scores[st.scores.length - 1] : null;
  const fin = !last ? null : Array.isArray(last) ? last : [last.home, last.away];
  const hasScore = !!fin && Number.isFinite(fin[0]) && Number.isFinite(fin[1]) && (fin[0] > 0 || fin[1] > 0);
  const poster = v?.hls?.posterKey;
  const state = draft ? 'draft' : v?.status === 'ready' ? 'ready' : v?.status === 'error' ? 'error' : 'busy';
  const label = { draft: t('À terminer'), ready: t('Prête'), error: t('Échec du montage'), busy: t('Montage en cours…') }[state];
  const bg = poster ? { backgroundImage: `url(${mediaUrl(poster)})` } : { background: `linear-gradient(120deg, ${home?.color || '#f26a1b'} 0 48%, #0a0c12 48% 52%, ${away?.color || '#3d8fdb'} 52%)` };
  const when = st?.date ? frDate(st.date, { day: 'numeric', month: 'short' }) : v?.createdAt ? new Date(v.createdAt.toMillis()).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  return (
    <a className={`mv-card ${state}`} href={href}>
      <span className="mv-pic" style={bg}>
        <span className={`mv-st ${state}`}><Ico n={state === 'ready' ? 'play' : state === 'error' ? 'alert' : state === 'draft' ? 'edit' : 'hourglass'} />{label}</span>
        {!poster && (home || away) && <span className="mv-score">
          <Disc src={home?.logo} name={home?.name ?? '?'} size={26} />
          <b>{hasScore ? `${fin![0]} – ${fin![1]}` : 'vs'}</b>
          <Disc src={away?.logo} name={away?.name ?? '?'} size={26} />
        </span>}
        {state === 'ready' && <span className="mv-play" aria-hidden><Ico n="play" /></span>}
        {draft && <span className="mv-bar" aria-hidden><i style={{ width: `${Math.max(12, (draft.step + 1) * 25)}%` }} /></span>}
      </span>
      <b className="ellipsis">{home && away ? `${home.name} – ${away.name}` : title}</b>
      <small>{[when, draft ? tn(draft.media.length, '{n} média', '{n} médias') : null, v?.version && v.version > 1 ? `v${v.version}` : null,
        v ? (v.visibility === 'public' ? t('Public') : t('Équipe')) : null].filter(Boolean).join(' · ')}</small>
    </a>
  );
}

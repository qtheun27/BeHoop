// Best-of et montages. #/bestof/nouveau : le Studio, choix de ses Moments ouvert ; #/bestof/{id} : avancement du montage puis lecture.
import { lazy, Suspense, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { api, ensureMediaCookie, mediaUrl } from '../lib/api';
import { Screen, Empty, Loader, Skeleton, useAsync } from '../ui/kit';
import { EditSheet } from '../ui/EditSheet';
import { Ico } from '../ui/icons';
import { t, tn } from '../lib/i18n';
import { haptic } from '../lib/util';
import { WORKER_URL } from '../lib/config';
import { downloadKey, THUMBS } from '../../../shared/thumb';
import { teamIndex, teamLabel } from '../lib/data';
import { rendering, type BestofVis } from '../../../shared/bestof';
import { SaveToPhotos, BehoopYt } from './Watch';
import { DatesVideo } from '../ui/PosterDates';
import { videoDates, type PosterDates } from '../../../shared/calendar';
import { ytStatus } from '../ui/YtBehoop';

export interface Bestof { id: string; authorUid: string; authorName?: string; title: string; text?: string; status: 'draft' | 'queued' | 'running' | 'ready' | 'error'; kind?: 'studio'; studio?: { items: unknown[]; format?: 'v' | 'h'; endCard?: boolean }; /** dates annoncées par les affiches de la vidéo */ dates?: PosterDates[]; dirty?: boolean; progress?: number; step?: string;
  r2Key?: string; posterKey?: string; /** miniatures d'un montage du Studio, et celle choisie */ thumbs?: { start: string; end: string; plain?: string[] }; thumb?: 'start' | 'end'; /** vidéos à télécharger : première image = la miniature */ files?: { start: string; end: string }; duration?: number; momentIds: string[]; items?: { momentId: string; matchVideoId: string; title: string }[];
  visibility: BestofVis['visibility']; teamIdPrivate: number | null; inFeed?: boolean; music?: { title: string; artist: string; license: string; url: string } | null; createdAt?: { toMillis(): number } }

const Studio = lazy(() => import('./Studio'));
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
/** Nom de l'équipe d'un best-of « équipe » (pour dire qui le verra) */
const useTeamName = (id: number | null) => useAsync(async () => {
  if (!id) return '';
  const e = (await teamIndex()).get(id);
  return e ? `${e.club.short || e.club.name} · ${teamLabel(e.team)}` : '';
}, [id]);

export default function BestofPage({ id }: { id: string }) {
  return id === 'nouveau' ? <Suspense fallback={<main className="screen"><Loader /></main>}><Studio moments /></Suspense> : <Viewer id={id} />;
}

function Viewer({ id }: { id: string }) {
  const s = useSession();
  const [b, setB] = useState<Bestof | null | undefined>(undefined);
  const [cookie, setCookie] = useState(false);
  useEffect(() => { ensureMediaCookie().catch(() => {}).finally(() => setCookie(true)); }, []);
  useEffect(() => (/^[a-f0-9]{16}$/.test(id) ? D.watchDoc<Omit<Bestof, 'id'>>(`bestofs/${id}`, (x) => setB(x ? ({ id, ...x } as Bestof) : null)) : (setB(null), undefined)), [id]);
  const team = useTeamName(b?.visibility === 'team' ? b.teamIdPrivate : null);
  const [ed, setEd] = useState(false), [dup, setDup] = useState(false), [th, setTh] = useState<'start' | 'end' | null>(null);
  const [feed, setFeed] = useState<boolean | null>(null);
  const ytOn = useAsync(() => ytStatus().then((x) => !!x.behoop).catch(() => false), []);
  if (b === undefined) return <Screen title={t('Best-of')} back="#/vestiaire"><Skeleton h={400} n={1} /></Screen>;
  if (b === null) return <Screen title={t('Best-of')} back="#/vestiaire"><Empty ill="bolt" title={t('Best-of introuvable')} text={t('Il a peut-être été supprimé, ou tu n’y as pas accès.')} /></Screen>;
  const dl = downloadKey({ ...b, thumb: th ?? b.thumb });
  // Rendu en échec, ou perdu depuis plus d'une heure : on le dit, et on peut relancer
  const failed = b.status === 'error' || ((b.status === 'queued' || b.status === 'running') && !rendering(b as { status: string; queuedAt?: unknown }));
  const mine = b.authorUid === s.user?.uid || s.isAdmin;
  const del = async () => {
    if (!confirm(b.kind === 'studio' ? t('Supprimer ce montage ?') : t('Supprimer ce best-of ?'))) return;
    try { await api('/bestof/delete', { bestofId: id }); dispatchEvent(new Event('behoop:lib-changed')); s.toast(b.kind === 'studio' ? t('Montage supprimé') : t('Best-of supprimé')); location.hash = '/vestiaire'; }
    catch { s.toast(t('Action impossible. Réessaie.')); }
  };
  // Copie modifiable : cette vidéo reste en ligne telle quelle
  const copy = async () => { setDup(true);
    try { const r = await api<{ id: string }>('/studio/save', { from: id, studio: { ...b.studio, title: `${b.title || t('Montage')} (${t('copie')})`.slice(0, 80) } });
      dispatchEvent(new Event('behoop:lib-changed')); s.toast(t('Copie créée : tu peux la modifier.')); location.hash = `/studio/${r.id}`; } catch (e) { setDup(false); s.toast((e as Error).message || t('Action impossible. Réessaie.')); } };
  const onFeed = feed ?? b.inFeed !== false;
  const studio = b.kind === 'studio', label = studio ? t('Montage') : t('Best-of');
  return (
    <Screen title={b.title || label} back="#/vestiaire" narrow>
      {b.status === 'draft' && !b.r2Key ? <a className="banner" href={`#/studio/${id}`} style={{ color: 'inherit', textDecoration: 'none' }}><Ico n="edit" /><div style={{ flex: 1 }}><b>{t('Brouillon')}</b>
        <div className="muted" style={{ fontSize: 13 }}>{t('Pas encore de vidéo : continue le montage dans le Studio.')}</div></div><Ico n="chevRight" /></a>
      : (b.status !== 'ready' && !(failed && b.r2Key)) || !b.r2Key ? (
        failed ? <div className="banner"><Ico n="alert" /><div style={{ flex: 1 }}>{studio ? t('Le montage a échoué. Vérifie tes éléments dans le Studio et relance.') : t('Le montage du best-of a échoué.')}</div></div>
          : <div className="banner"><Ico n="sparkles" /><div style={{ flex: 1 }}><b>{studio ? t('Montage en préparation : {n} %', { n: b.progress ?? 0 }) : t('Best-of en préparation : {n} %', { n: b.progress ?? 0 })}</b>
            <div className="muted" style={{ fontSize: 13 }}>{b.status === 'queued' ? t('En attente du serveur…') : t(b.step ?? 'Préparation')} · {t('tu peux fermer l’appli')}</div>
            <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${b.progress ?? 0}%` }} /></div></div></div>
      ) : (
        <div className="center">
          {mine && studio && (failed || !!(b as { error?: string }).error) && <div className="banner" style={{ textAlign: 'left' }}><Ico n="alert" /><div style={{ flex: 1 }}>{t('La mise à jour a échoué : c’est encore l’ancienne vidéo. Ouvre le Studio et relance.')}</div></div>}
          {cookie && <DatesVideo id={id} dates={videoDates(b)} src={mediaUrl(b.r2Key)} poster={b.posterKey ? mediaUrl(b.posterKey) : undefined} controls playsInline
            style={{ maxHeight: '70dvh', borderRadius: 16, background: '#000', maxWidth: '100%' }} controlsList={mine ? undefined : 'nodownload'} />}
          {b.music?.url && <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>♪ {t('Musique')} : <a href={b.music.url} target="_blank" rel="noreferrer">{b.music.title} — {b.music.artist}</a> ({b.music.license})</p>}
        </div>
      )}
      <div className="bo-meta">
        <span className="bo-kicker"><Ico n={studio ? 'film' : 'sparkles'} />{label} · {studio ? tn(b.studio?.items?.length ?? 0, '{n} élément', '{n} éléments') : tn(b.momentIds?.length ?? 0, '{n} Moment', '{n} Moments')}{b.duration ? ` · ${fmt(b.duration)}` : ''}</span>
        {b.text && <p>{b.text}</p>}
        <p className="muted" style={{ fontSize: 14 }}><Ico n={b.visibility === 'public' ? 'globe' : 'lock'} style={{ marginRight: 4 }} />
          {b.visibility === 'public' ? t('Visible par tous les comptes BeHoop.') : b.visibility === 'team' ? t('Visible seulement par les membres du club de l’équipe {e}.', { e: team.data || '' }) : (studio ? (b.status === 'draft' && !b.r2Key ? t('Brouillon : visible par toi seul.') : t('Visible par toi seul : ce montage mélange des sources de plusieurs équipes privées.')) : t('Visible par toi seul : ces Moments viennent de plusieurs équipes privées.'))}</p>
      </div>
      {mine && b.status === 'ready' && b.r2Key && b.thumbs && cookie && <div className="bo-th"><div className="group-title">{t('Miniature')}</div>
        <div role="radiogroup" aria-label={t('Miniature')}>{THUMBS.map((k) => { const on = (th ?? b.thumb ?? 'start') === k; return (
          <button key={k} role="radio" aria-checked={on} className={`${on ? 'on' : ''}${b.studio?.format === 'h' ? ' h' : ''}`} onClick={async () => { if (on) return; const was = th; haptic(); setTh(k);
            try { await api('/bestof/update', { bestofId: id, thumb: k }); s.toast(t('Miniature changée')); } catch { setTh(was); s.toast(t('Action impossible. Réessaie.')); } }}>
            <img src={mediaUrl(b.thumbs![k])} alt="" loading="lazy" /><span>{k === 'start' ? t('Début') : t('Fin')}</span></button>); })}</div>
        <p className="muted">{t('L’image qu’on voit quand tu envoies ou partages la vidéo.')}</p>
        {b.visibility === 'team' && !(b.thumbs.plain ?? []).includes(th ?? b.thumb ?? 'start') && <p className="muted">{b.thumbs.plain?.length ? t('Équipe Jeunes : hors de l’appli, le lien partagé montre l’autre image, sans photo.') : t('Équipe Jeunes : hors de l’appli, le lien partagé montre l’image BeHoop, sans photo.')}</p>}</div>}
      {mine && b.status === 'ready' && b.r2Key && <div className="mt" style={{ maxWidth: 360, margin: '12px auto 0' }}><SaveToPhotos key={dl} simple url={mediaUrl(dl!)} name={`${(b.title || label).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim().slice(0, 50) || 'montage'}.mp4`} /></div>}
      {/* YouTube BeHoop : l'auteur propose (un responsable valide pour une équipe Jeunes) ; jamais un montage « visible par toi seul » */}
      {b.status === 'ready' && b.r2Key && ytOn.data && b.visibility !== 'private' && <div style={{ maxWidth: 420, margin: '0 auto' }}>
        <BehoopYt id={id} mv={{ title: b.title || label, authorUid: b.authorUid }} youth={b.visibility === 'team'} bestof={{ text: b.text, vertical: b.studio?.format !== 'h', team: b.visibility === 'team' }} /></div>}
      {mine && studio && (b.r2Key || failed) && <a className="btn volt block mt" href={`#/studio/${id}`}><Ico n="film" />{b.dirty ? t('Reprendre le montage (modifications pas encore dans la vidéo)') : t('Modifier le montage')}</a>}
      {mine && <div className="hstack mt" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        {b.status === 'ready' && b.visibility !== 'private' && <button className="btn secondary" onClick={async () => {
          const url = `${WORKER_URL}/s/b/${id}`; // page de partage : titre et miniature dans la messagerie, puis l'appli
          try { if (navigator.share) { await navigator.share({ title: b.title || label, url }); return; } } catch { return; }
          await navigator.clipboard?.writeText(url).then(() => s.toast(t('Lien copié.'))).catch(() => {}); }}><Ico n="external" />{t('Partager le lien')}</button>}
        <button className="btn ghost small" onClick={() => setEd(true)}>{t('Renommer')}</button>
        {studio && b.studio && b.authorUid === s.user?.uid && <button className="btn ghost small" disabled={dup} onClick={() => void copy()}>{t('Dupliquer')}</button>}
        {b.status === 'ready' && b.visibility !== 'private' && <button className="btn ghost small" onClick={async () => {
          try { await api('/bestof/update', { bestofId: id, inFeed: !onFeed }); setFeed(!onFeed); s.toast(!onFeed ? t('Publié dans Highlights') : t('Retiré de Highlights (toujours accessible par sa page et son lien)')); }
          catch { s.toast(t('Action impossible. Réessaie.')); } }}>{onFeed ? t('Retirer de Highlights') : t('Publier dans Highlights')}</button>}
        <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={del}>{t('Supprimer')}</button>
      </div>}
      {!studio && !!b.items?.length && <>
        <div className="group-title mt">{t('Les Moments')}</div>
        <div className="group">{b.items.map((x, i) => (
          <a key={x.momentId} className="row" href={`#/video/${x.matchVideoId}/m-${x.momentId}`} style={{ color: 'inherit' }}>
            <span className="bo-idx">{i + 1}</span><div className="grow ellipsis">{x.title}</div><span className="chev">›</span></a>))}</div>
      </>}
      {ed && <EditSheet title={studio ? t('Renommer le montage') : t('Modifier le best-of')} onClose={() => setEd(false)}
        fields={[{ key: 'title', label: t('Titre'), value: b.title ?? '', max: 80 }, { key: 'text', label: t('Description'), value: b.text ?? '', max: 500, multiline: true }]}
        onSave={async (x) => { try { await api('/bestof/update', { bestofId: id, ...x }); s.toast(t('Modifié')); } catch { s.toast(t('Action impossible. Réessaie.')); } }} />}
    </Screen>
  );
}

/** Mes best-of (Mes créations › Vidéos) */
export const myBestofs = async (uid: string) => {
  const q = await D.getDocs(D.query(D.collection(D.db, 'bestofs'), D.where('authorUid', '==', uid)));
  return q.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Bestof, 'id'>) }) as Bestof).sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
};

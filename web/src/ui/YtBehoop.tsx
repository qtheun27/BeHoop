// Chaîne YouTube BeHoop : vidéos à valider (responsables) et playlists de l'équipe par saison
import * as D from '../lib/db';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useAsync } from './kit';
import { Ico } from './icons';

type Pending = { matchVideoId: string; momentId: string | null; title: string; byName: string; youth: boolean; teamId: number };

/** Vidéos proposées pour la chaîne YouTube BeHoop, en attente de validation (équipes dont on est responsable ; toutes pour le super admin) */
export function YtPending({ teamId }: { teamId?: number }) {
  const l = useAsync(() => api<{ items: Pending[] }>('/youtube/pending', {}).then((r) => r.items.filter((x) => !teamId || x.teamId === teamId)).catch(() => [] as Pending[]), [teamId]);
  if (!l.data?.length) return null;
  return (<>
    <div className="group-title mt">{t('À valider pour YouTube')}</div>
    <div className="group" style={{ marginBottom: 22 }}>{l.data.map((x) => (
      <a key={x.momentId ?? x.matchVideoId} className="row" href={x.momentId ? `#/video/${x.matchVideoId}/m-${x.momentId}` : `#/video/${x.matchVideoId}`}>
        <Ico n="video" /><div className="grow ellipsis"><b>{x.title}</b><div className="sub ellipsis">{[x.byName, x.youth ? t('Jeunes') : ''].filter(Boolean).join(' · ')}</div></div><span className="chev">›</span></a>))}</div>
  </>);
}

/** Playlists de l'équipe sur la chaîne YouTube BeHoop (une par saison) : ouvrir ou partager le lien */
export function TeamPlaylists({ teamId, youth }: { teamId: number; youth: boolean }) {
  const s = useSession();
  const l = useAsync(async () => (await D.getDocs(D.query(D.collection(D.db, 'ytPlaylists'), D.where('teamId', '==', teamId))).catch(() => null))
    ?.docs.map((d) => d.data() as { season: string; title: string; url: string }).sort((a, b) => b.season.localeCompare(a.season)) ?? [], [teamId, s.user?.uid]);
  if (!l.data?.length) return null;
  const share = async (title: string, url: string) => {
    if (youth && !confirm(t('Toute personne qui reçoit ce lien peut regarder la vidéo. Partager ?'))) return;
    try { if (navigator.share) { await navigator.share({ title, url }); return; } } catch { return; }
    await navigator.clipboard?.writeText(url).then(() => s.toast(t('Lien copié.'))).catch(() => {});
  };
  return (<>
    <div className="group-title">{t('Sur YouTube')}</div>
    <div className="group" style={{ marginBottom: 22 }}>{l.data.map((p) => (
      <div key={p.season} className="row"><a className="grow" href={p.url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'inherit', minWidth: 0 }}>
        <Ico n="video" /><div className="grow ellipsis"><b>{t('Saison {s}', { s: p.season })}</b><div className="sub ellipsis">{t('Playlist YouTube')}</div></div></a>
        <button className="btn small ghost" onClick={() => share(p.title, p.url)} aria-label={t('Partager le lien')}><Ico n="external" /></button></div>))}</div>
  </>);
}

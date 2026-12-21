// Chaîne YouTube BeHoop : vidéos à valider (responsables) et playlists de l'équipe par saison
import { useState } from 'react';
import * as D from '../lib/db';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useAsync } from './kit';
import { Ico } from './icons';

/** État de la chaîne YouTube BeHoop (gardé pour la session : une seule requête) */
type YtStatus = { available: boolean; connected: boolean; channelTitle: string | null; behoop: { channelId: string; channelTitle: string } | null };
let ytStatusP: Promise<YtStatus> | null = null;
export const ytStatus = () => (ytStatusP ??= api<YtStatus>('/youtube/status', {}).catch((e) => { ytStatusP = null; throw e; }));

type Pending = { bestofId?: string; matchVideoId: string | null; momentId: string | null; title: string; byName: string; youth: boolean; teamId: number };

/** Vidéos proposées pour la chaîne YouTube BeHoop, en attente de validation (équipes dont on est responsable ; toutes pour le super admin) */
export function YtPending({ teamId }: { teamId?: number }) {
  const l = useAsync(() => api<{ items: Pending[] }>('/youtube/pending', {}).then((r) => r.items.filter((x) => !teamId || x.teamId === teamId)).catch(() => [] as Pending[]), [teamId]);
  if (!l.data?.length) return null;
  return (<>
    <div className="group-title mt">{t('À valider pour YouTube')}</div>
    <div className="group" style={{ marginBottom: 22 }}>{l.data.map((x) => (
      <a key={x.bestofId ?? x.momentId ?? x.matchVideoId} className="row" href={x.bestofId ? `#/bestof/${x.bestofId}` : x.momentId ? `#/video/${x.matchVideoId}/m-${x.momentId}` : `#/video/${x.matchVideoId}`}>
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

type Consent = { season: string; on: boolean; byName: string; at: number | null; refusals: number; can: boolean };
/** Équipe Jeunes : un responsable confirme une fois par saison l'accord des parents → les vidéos de l'équipe partent d'office sur YouTube (non répertoriées) */
export function YtTeamConsent({ teamId }: { teamId: number }) {
  const s = useSession();
  const ch = useAsync(() => ytStatus().then((x) => !!x.behoop).catch(() => false), []);
  const c = useAsync(() => api<Consent>('/youtube/consent', { teamId }).catch(() => null), [teamId]);
  const [busy, setBusy] = useState(false);
  if (ch.data !== true || !c.data?.can) return null;
  const x = c.data;
  const set = async (on: boolean) => {
    if (on && !confirm(t('Je confirme avoir l’accord des parents de tous les joueurs de l’équipe pour la saison {s} : vidéos et photos de l’équipe sur la chaîne YouTube BeHoop (non répertoriées : visibles seulement avec le lien) et sur l’écran du club.', { s: x.season }))) return;
    setBusy(true);
    try { await api('/youtube/consent', { teamId, on }); c.reload(); s.toast(on ? t('Accord des parents enregistré pour la saison.') : t('Accord retiré : chaque vidéo devra être validée.')); }
    catch { s.toast(t('Action impossible. Réessaie.')); } finally { setBusy(false); }
  };
  return (
    <div className="group" style={{ marginBottom: 22 }}>
      <label className="row">
        <Ico n="video" />
        <div className="grow">{t('Accord des parents ({s})', { s: x.season })}
          <div className="sub">{t('Vidéos et photos de l’équipe : chaîne YouTube BeHoop (non répertoriées) et écran du club')}</div>
          <div className="sub"><b>{x.on ? t('Confirmé par {n}.', { n: x.byName || t('un responsable') })
            : t('Pas confirmé : chaque vidéo proposée pour YouTube attend la validation d’un responsable, et rien de l’équipe ne passe sur l’écran du club.')}</b></div>
          {x.refusals > 0 && <div className="sub" style={{ color: 'var(--red)' }}>{t('{n} refus d’accord d’image dans l’équipe : chaque vidéo doit être validée une par une.', { n: x.refusals })}</div>}</div>
        <input type="checkbox" className="switch" checked={x.on} disabled={busy} onChange={(e) => set(e.target.checked)} />
      </label>
    </div>
  );
}

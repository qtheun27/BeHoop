// Studio : fenêtres d'ajout au montage (match, Moments, photos, fichiers de l'appareil).
import { useState } from 'react';
import { Sheet, Skeleton } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { mediaUrl } from '../lib/api';
import { useSession } from '../lib/session';
import { thumbKey } from '../../../shared/library';
import { VID_MAX_BYTES } from '../../../shared/studio';
import { dur, posterStyle, vName, type SrcMoment, type SrcVideo } from './studioLib';

/** Choix d'un match : le passage est posé sur la frise, on règle ensuite son début et sa fin dans l'onglet « Couper » */
export function MatchPicker({ videos, loading, onClose, onPick }: { videos: SrcVideo[]; loading: boolean; onClose: () => void; onPick: (v: SrcVideo) => void }) {
  return (
    <Sheet title={t('Choisis le match')} onClose={onClose}>
      {loading ? <Skeleton h={60} n={4} /> : !videos.length ? <p className="muted">{t('Aucune vidéo de match disponible : publie un Alley-oop, ou demande à l’auteur d’une vidéo de ton équipe d’ouvrir la création de Moments.')}</p>
        : <MatchRows videos={videos} onPick={onPick} />}
    </Sheet>
  );
}
export const MatchRows = ({ videos, onPick }: { videos: SrcVideo[]; onPick: (v: SrcVideo) => void }) => (
  <div className="group">{videos.map((x) => (
    <button key={x.id} className="row" onClick={() => onPick(x)}>
      <span className="st-thumb" style={posterStyle(x.poster)} aria-hidden />
      <div className="grow" style={{ minWidth: 0 }}><span className="ellipsis" style={{ display: 'block' }}>{vName(x)}</span><div className="sub">{x.date ? new Date(`${x.date}T12:00:00`).toLocaleDateString() : ''} · {dur(x.duration)}</div></div>
      <span className="chev">›</span></button>))}</div>);

export function MomentPicker({ list, loading, onClose, onPick }: { list: SrcMoment[]; loading: boolean; onClose: () => void; onPick: (ids: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  return (
    <Sheet title={t('Tes Moments')} onClose={onClose}>
      {loading ? <Skeleton h={120} n={2} /> : !list.length ? <p className="muted">{t('Pas encore de Moment : crée-en depuis une vidéo de match.')}</p> : <>
        <div className="bo-grid">{list.map((m) => { const n = sel.indexOf(m.id); return (
          <button key={m.id} type="button" className={`bo-pick${n >= 0 ? ' on' : ''}`} aria-pressed={n >= 0} onClick={() => setSel((l) => (l.includes(m.id) ? l.filter((y) => y !== m.id) : [...l, m.id]))}>
            <span className="bo-pic" style={m.poster ? { backgroundImage: `url(${mediaUrl(m.poster)})` } : undefined}><span className="bo-num" aria-hidden>{n >= 0 ? n + 1 : ''}</span><span className="bo-dur">{dur(m.net)}</span></span>
            <span className="ellipsis bo-ti">{m.title}</span></button>); })}</div>
        <button className="btn block mt" disabled={!sel.length} onClick={() => onPick(sel)}>{sel.length > 1 ? t('Ajouter ces {n} Moments', { n: sel.length }) : t('Ajouter')}</button>
      </>}
    </Sheet>
  );
}

export function PhotoPicker({ list, onClose, onPick }: { list: { key: string }[]; onClose: () => void; onPick: (keys: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  return (
    <Sheet title={t('Ta galerie BeHoop')} onClose={onClose}>
      {!list.length ? <p className="muted">{t('Les photos de tes Passes apparaîtront ici.')}</p> : <>
        <div className="grid3 st-photos">{list.map((p) => { const on = sel.includes(p.key); return (
          <button key={p.key} type="button" className={`thumb${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setSel((l) => (on ? l.filter((y) => y !== p.key) : [...l, p.key]))}>
            <Pic k={p.key} />{on && <span className="st-check" aria-hidden><Ico n="check" /></span>}</button>); })}</div>
        <button className="btn block mt" disabled={!sel.length} onClick={() => onPick(sel)}>{sel.length > 1 ? t('Ajouter ces {n} photos', { n: sel.length }) : t('Ajouter')}</button>
      </>}
    </Sheet>
  );
}
/** Vignette d'une photo (l'originale si la vignette manque) */
export const Pic = ({ k }: { k: string }) => <img src={mediaUrl(thumbKey(k))} alt="" loading="lazy" onError={(e) => { const i = e.currentTarget; if (!i.dataset.f) { i.dataset.f = '1'; i.src = mediaUrl(k); } }} />;

const isVid = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(f.name);
/** Photos et vidéos de l'ordinateur ou du téléphone : posées tout de suite sur la frise, l'envoi continue pendant qu'on monte.
 *  Dossier privé, effacé 48 h après la vidéo. */
export function DeviceSheet({ onClose, onFiles }: { onClose: () => void; onFiles: (f: { file: File; video: boolean }[]) => void }) {
  const s = useSession();
  const pick = (fl: FileList | null) => {
    const files = [...(fl ?? [])].slice(0, 10).map((file) => ({ file, video: isVid(file) })).filter((x) => x.video || x.file.type.startsWith('image/'));
    if (!files.length) return;
    if (files.some((x) => x.video && x.file.size > VID_MAX_BYTES)) { s.toast(t('Vidéo trop lourde (1 Go au maximum)')); return; }
    onFiles(files);
  };
  return (
    <Sheet title={t('Photo ou vidéo de ton appareil')} onClose={onClose}>
      <label className="btn block"><Ico n="device" />{t('Choisir des photos ou des vidéos')}
        <input type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} /></label>
      <p className="muted" style={{ fontSize: 13 }}>{t('Une célébration, une affiche, une photo d’équipe… Tu peux les monter tout de suite, l’envoi continue pendant ce temps.')}</p>
      <p className="muted" style={{ fontSize: 13 }}><Ico n="lock" size={13} /> {t('Ils restent privés : ils ne servent qu’à ce montage et sont effacés 48 h après la création de la vidéo. Vidéo : 1 Go au maximum.')}</p>
    </Sheet>
  );
}
/** Durée d'une vidéo choisie sur l'appareil (0 si le navigateur ne sait pas la lire) */
export const fileDuration = (url: string) => new Promise<number>((ok) => {
  const el = document.createElement('video'); el.preload = 'metadata'; el.muted = true;
  const end = (d: number) => { clearTimeout(tm); el.removeAttribute('src'); el.load(); ok(Number.isFinite(d) ? d : 0); };
  const tm = setTimeout(() => end(0), 8000);
  el.onloadedmetadata = () => end(el.duration); el.onerror = () => end(0);
  el.src = url;
});

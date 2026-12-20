// Lecteur vidéo de match (HLS) façon Apple + Moments (V2) + vote « Action du match ».
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditSheet } from '../ui/EditSheet';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { api, ensureMediaCookie, mediaUrl } from '../lib/api';
import { WORKER_URL } from '../lib/config';
import { Screen, Empty, Skeleton, ErrorBox, Sheet, useAsync } from '../ui/kit';
import { store, haptic, setReturnTo } from '../lib/util';
import { quarterAt, scoreAtQuarterStart, type Chapter } from '../../../shared/chapters';
import { proposeMoment, type Highlight } from '../../../shared/highlights';
import { t, tn } from '../lib/i18n';
import { YtTerms } from '../ui/YtTerms';
import { ytStatus } from '../ui/YtBehoop';
import { VideoCutter, clock } from '../ui/VideoCutter';
import { validSegs } from '../../../shared/quarters';
import type { MediaItem, VideoSeg } from '../../../shared/types';
import { Ico } from '../ui/icons';
import { qs } from '../lib/router';
import { teamIndex, teamLabel } from '../lib/data';
import { JoinSheet, NoImageNotice } from './Explore';
import { keepAwake } from '../lib/upload';
import { settingsFromStore, type StoredSettings, type MatchSettings } from '../../../shared/types';
import { validateScores } from '../../../shared/scores';
import { parseMomentImport, matchesFromTable, IMPORT_MAX, type ImportMatch } from '../../../shared/momentImport';
import { toPayload, FileError } from '../lib/fileText';

/** Modifier le découpage d'une vidéo déjà montée (vidéo coupée entre deux quarts, match filmé d'un seul tenant) :
 *  la vidéo est refaite avec les vidéos d'origine, tant qu'elles sont gardées (48 h après le montage) */
function RecutSheet({ id, mv, onClose }: { id: string; mv: MatchVideo; onClose: () => void }) {
  const s = useSession();
  const [media, setMedia] = useState<MediaItem[]>(() => mv.media ?? []);
  const [changed, setChanged] = useState(false);
  const [cut, setCut] = useState<{ m: MediaItem; src: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const videos = media.filter((m) => m.kind === 'video' && !m.excluded).sort((a, b) => (a.quarter ?? 1) - (b.quarter ?? 1) || (a.order ?? 0) - (b.order ?? 0));
  const open = async (m: MediaItem) => { const src = await api<{ url: string }>('/montage/source', { matchVideoId: id, key: m.r2Key }).then((r) => r.url).catch(() => null); setCut({ m, src }); };
  const until = mv.purgeAfter?.toMillis();
  const go = async () => {
    setBusy(true);
    try { await api('/render', { matchVideoId: id, media, settings: settingsFromStore(mv.settings!) }); s.toast(t('Découpage modifié : la vidéo est refaite.')); location.hash = `/montage/${id}`; }
    catch { s.toast(t('Impossible de relancer. Réessaie.')); setBusy(false); }
  };
  if (cut) return <VideoCutter name={cut.m.name} src={cut.src} duration={cut.m.duration ?? 0} segs={validSegs(cut.m)} quarter={cut.m.quarter ?? 1}
    onSave={(segs: VideoSeg[] | null) => { setMedia(media.map((x) => (x.id === cut.m.id ? { ...x, segs } : x))); setChanged(true); }} onClose={() => setCut(null)} />;
  return (
    <Sheet title={t('Modifier le découpage')} onClose={onClose}>
      <p className="hint" style={{ marginTop: 0 }}>{t('Touche une vidéo pour la couper (par exemple à la fin du Q3 quand elle contient aussi le début du Q4) et ranger chaque morceau dans son quart-temps.')}</p>
      {until && <p className="hint">{t('Possible jusqu’au {d} : les vidéos d’origine sont effacées 48 h après le montage.', { d: new Date(until).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })}</p>}
      <div className="group">{videos.map((m) => { const sg = validSegs(m); return (
        <button key={m.id} className="row" onClick={() => open(m)}><Ico n={sg ? 'scissors' : 'video'} />
          <div className="grow ellipsis"><b>{m.name}</b><div className="sub">{sg ? sg.filter((x) => !x.off).map((x) => `Q${x.quarter} ${clock(x.start)}–${clock(x.end)}`).join(' · ') : `Q${m.quarter ?? 1}${m.duration ? ` · ${clock(m.duration)}` : ''}`}</div></div>
          <span className="chev">›</span></button>); })}</div>
      <p className="hint">{t('La vidéo est refaite avec les mêmes vidéos et photos (cela peut prendre un moment). Tu reçois une notification quand elle est prête.')}</p>
      <button className="btn" disabled={!changed || busy} onClick={go}><Ico n="scissors" />{t('Refaire la vidéo')}</button>
    </Sheet>
  );
}

/** Corriger le score d'une vidéo déjà montée : les planches sont refaites avec les mêmes médias (nouvelle version) */
function ScoreSheet({ id, mv, onClose }: { id: string; mv: MatchVideo; onClose: () => void }) {
  const s = useSession();
  const st: MatchSettings = settingsFromStore(mv.settings!);
  const [sc, setSc] = useState(st.scores.map((x) => [...x] as [number, number]));
  const [err, setErr] = useState('');
  // Proposition automatique : photos du marquoir lues et résultat officiel (seulement les scores encore vides)
  const [auto, setAuto] = useState('');
  useEffect(() => {
    setAuto(t('Lecture des photos du marquoir…'));
    api<{ scores: [number, number][]; read: number[]; official: boolean }>('/montage/autoscore', { matchVideoId: id }).then((r) => {
      setSc((cur) => cur.map((x, i) => (!x[0] && !x[1] ? r.scores[i] : x)));
      setAuto(r.read.length || r.official ? [r.read.length ? t('Lu sur les photos du marquoir : {q}.', { q: r.read.map((q) => (q === 4 ? t('final') : `Q${q}`)).join(', ') }) : '', r.official ? t('Score final officiel ajouté.') : ''].filter(Boolean).join(' ') + ' ' + t('Vérifie avant de valider.')
        : t('Aucun score lu automatiquement : saisis-les à partir des photos du marquoir.'));
    }).catch(() => setAuto(''));
  }, [id]);
  const set = (i: number, side: number, v: number) => setSc(sc.map((x, j) => (j === i ? (side ? [x[0], Math.max(0, v)] : [Math.max(0, v), x[1]]) as [number, number] : x)));
  const go = async () => {
    const e = validateScores(sc as MatchSettings['scores']); if (e) { setErr(e); return; }
    try { await api('/render', { matchVideoId: id, settings: { ...st, scores: sc } }); s.toast(t('Score corrigé : la vidéo est refaite.')); location.hash = `/montage/${id}`; }
    catch { setErr(t('Impossible de relancer. Réessaie.')); }
  };
  return (
    <Sheet title={t('Corriger le score')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ margin: 0 }}>{t('Scores cumulés à la fin de chaque quart ({h} – {a}).', { h: st.home.name, a: st.away.name })}</p>
        {['Fin Q1', 'Fin Q2', 'Fin Q3', 'Final'].map((l, i) => (
          <div key={l} className="hstack" style={{ justifyContent: 'space-between' }}>
            <b style={{ width: 60 }}>{t(l)}</b>
            {[0, 1].map((side) => <input key={side} className="field" style={{ width: 90, textAlign: 'center' }} inputMode="numeric" value={sc[i][side]} onChange={(e) => set(i, side, +e.target.value.replace(/\D/g, '') || 0)} aria-label={`${t(l)} ${side ? st.away.name : st.home.name}`} />)}
          </div>))}
        {auto && <div className="banner"><Ico n="sparkles" /><div style={{ fontSize: 14 }}>{auto}</div></div>}
        {err && <div className="err">{err}</div>}
        <p className="hint">{t('La vidéo est refaite avec les mêmes vidéos et photos (cela peut prendre un moment). Tu reçois une notification quand elle est prête.')}</p>
        <button className="btn" onClick={go}>{t('Corriger et refaire la vidéo')}</button>
      </div>
    </Sheet>
  );
}

/** Téléchargement : dans l'appli installée sur l'écran d'accueil, un lien externe s'ouvre dans le navigateur intégré,
 *  qui ne sait pas télécharger (page blanche). Sur iPhone (iOS 17+), « x-safari-https:// » l'ouvre dans le vrai Safari. */
const inSafari = (u: string) => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
  return ios && standalone ? `x-safari-${u}` : u;
};

/** Lien à partager : l'équipe est dans le lien, pour qu'un non-membre puisse demander l'accès directement depuis la vidéo */
// Lien de partage : page du serveur avec le titre et l'affiche (aperçu WhatsApp / Facebook), qui renvoie vers l'appli
const shareUrl = (id: string, team?: number) => `${WORKER_URL}/s/v/${id}${team ? `?e=${team}` : ''}`;
const momentShareUrl = (mid: string) => `${WORKER_URL}/s/m/${mid}`;
async function shareLink(title: string, url: string, toast: (m: string) => void) {
  try { if (navigator.share) { await navigator.share({ title, text: t('🏀 {t} — à voir sur BeHoop', { t: title }), url }); return; } } catch { return; /* partage annulé */ }
  await navigator.clipboard?.writeText(url).then(() => toast(t('Lien copié.'))).catch(() => {});
}

/** Vidéo d'une Équipe Jeunes ouverte par un non-membre : demander l'accès sans quitter la vidéo */
function AskAccess({ teamId }: { teamId: number }) {
  const s = useSession();
  const [open, setOpen] = useState(false);
  const info = useAsync(async () => {
    const [idx, mine] = await Promise.all([teamIndex(), D.myMemberships(s.user!.uid)]);
    const e = idx.get(teamId);
    return { name: e ? `${e.club.name} · ${teamLabel(e.team)}` : t('l’équipe'), pending: mine.some((m) => m.teamId === teamId && m.status === 'pending') };
  }, [teamId, open]);
  return (
    <Screen title={t('Vidéo')} back="fil">
      <Empty ill="lock" title={t('Vidéo réservée au club')} text={info.data?.pending
        ? t('Ta demande pour {e} est envoyée. Dès que le coach l’accepte, tu reçois une notification et tu peux revenir sur ce lien.', { e: info.data.name })
        : t('Pour protéger les jeunes, cette vidéo est visible par les membres du club de {e}. Demande l’accès à l’équipe : le coach accepte en un geste.', { e: info.data?.name ?? t('l’équipe') })}
        action={!info.data?.pending && <button className="btn" onClick={() => setOpen(true)}>{t('Demander l’accès à l’équipe')}</button>} />
      {open && <JoinSheet teamId={teamId} name={info.data?.name ?? ''} video={location.hash.replace(/^#\/video\//, '').split('?')[0]} onClose={() => { setOpen(false); info.reload(); }} />}
    </Screen>
  );
}

/** Au-delà, iOS ferme l'appli faute de mémoire avant la fin (la vidéo doit tenir en entier dans l'appli pour le partage) */
const PHOTOS_MAX = 350_000_000;
/** Affiches : affichées si elles existent ; sinon (vidéo montée avant leur arrivée), on les crée à la demande */
function AffichesBlock({ id, mv: mv0 }: { id: string; mv: MatchVideo }) {
  const s = useSession();
  const [live, setLive] = useState<MatchVideo | null>(null);
  useEffect(() => D.watchDoc<MatchVideo>(`matchVideos/${id}`, (x) => x && setLive(x)), [id]);
  const mv = live ?? mv0;
  const [asked, setAsked] = useState(false);
  const busy = asked || mv.affichesStatus === 'queued' || mv.affichesStatus === 'running';
  const make = async () => { setAsked(true); try { await api('/affiches', { matchVideoId: id }); } catch { setAsked(false); s.toast(t('Impossible de créer les affiches. Réessaie.')); } };
  if (mv.hls?.affiches?.length) return <Affiches id={id} keys={mv.hls.affiches} title={mv.title} />;
  return (
    <>
      <div className="group-title mt">{t('Affiches du match')}</div>
      {mv.affichesStatus === 'error' && <div className="err">{t('La création des affiches a échoué. Réessaie.')}</div>}
      <button className="btn secondary" disabled={busy} onClick={make}>
        <Ico n="image" />{busy ? t('Création des affiches… (quelques minutes)') : t('Créer les affiches du match')}</button>
    </>
  );
}

/** Affiches du match (avant-match, fins de quart, score final) : images 1920 × 1080 à enregistrer ou partager */
const AFF_LABEL: Record<string, string> = { pre: 'Avant-match', q1: 'Fin du 1er quart', q2: 'Mi-temps', q3: 'Fin du 3e quart', fin: 'Score final' };
function Affiches({ id, keys, title }: { id: string; keys: string[]; title: string }) {
  const s = useSession();
  // Liens de téléchargement signés (serveur, 3 h) : un vrai téléchargement, sans dépendre des cookies du navigateur
  const links = useAsync(() => api<{ links: Record<string, string> }>('/download', { matchVideoId: id, affiches: true }).then((r) => r.links), [id, keys.join()]);
  const name = (k: string) => `${title.replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'match'} - ${t(AFF_LABEL[k.split('/').pop()!.replace('.jpg', '')] ?? 'affiche')}.jpg`;
  // Partager (téléphone) : menu de partage, avec « Enregistrer l'image » pour Photos
  const share = async (k: string) => {
    try {
      const r = await fetch(links.data![k]);
      if (!r.ok) throw new Error(String(r.status));
      const f = new File([await r.blob()], name(k), { type: 'image/jpeg' });
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }); else location.href = inSafari(links.data![k]);
    } catch (e) { if ((e as Error)?.name !== 'AbortError') s.toast(t('Impossible de partager l’affiche.')); }
  };
  const phone = typeof navigator.share === 'function' && /iPhone|iPad|Android/i.test(navigator.userAgent);
  return (
    <>
      <div className="group-title mt">{t('Affiches du match')}</div>
      {links.error && <ErrorBox msg={t('Impossible d’enregistrer l’affiche.')} retry={links.reload} />}
      <div className="grid-aff">{keys.map((k) => { const kind = k.split('/').pop()!.replace('.jpg', ''); return (
        <div key={k} className="aff">
          <img src={mediaUrl(k)} alt={t(AFF_LABEL[kind] ?? kind)} loading="lazy" /><span>{t(AFF_LABEL[kind] ?? kind)}</span>
          <div className="aff-btns">
            {phone ? <button className="btn small secondary" disabled={!links.data} onClick={() => share(k)}>{t('Enregistrer / partager')}</button>
              : <a className={`btn small secondary${links.data ? '' : ' disabled'}`} href={links.data?.[k] ?? undefined} download={name(k)}>{t('Enregistrer')}</a>}
          </div>
        </div>); })}</div>
    </>
  );
}

/** Enregistrer dans Photos : une appli web ne peut pas écrire directement dans Photos ; on télécharge la vidéo dans
 *  l'appli, puis le partage de l'iPhone propose « Enregistrer la vidéo » (Photos) ou YouTube. Fichier gardé en mémoire :
 *  le 720p est plus sûr pour une longue vidéo. */
function SaveToPhotos({ url, name }: { url: string; name: string }) {
  const s = useSession();
  const [st, setSt] = useState<{ pc?: number; file?: File; err?: string }>({});
  const go = async () => {
    setSt({ pc: 0 }); await keepAwake(true);
    try {
      // Fichier protégé (Moment, /m/…) : envoyé avec l'identification (cookie) ; lien signé (match) : sans
      const r = await fetch(url, url.includes('/m/') ? { credentials: 'include' } : undefined);
      if (!r.ok || !r.body) throw new Error(String(r.status));
      const total = Number(r.headers.get('Content-Length')) || 0;
      const reader = r.body.getReader(); const parts: Uint8Array[] = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (total) setSt({ pc: Math.floor((got / total) * 100) }); }
      setSt({ file: new File(parts as BlobPart[], name, { type: 'video/mp4' }) });
    } catch { setSt({ err: t('Téléchargement interrompu (vidéo trop lourde pour la mémoire du téléphone ?). Essaie le 720p, ou « Télécharger dans Fichiers ».') }); }
    finally { keepAwake(false); }
  };
  const share = async () => {
    const f = st.file!;
    if (!navigator.canShare?.({ files: [f] })) { s.toast(t('Ton téléphone ne permet pas ce partage : utilise « Télécharger dans Fichiers ».')); return; }
    try { await navigator.share({ files: [f] }); } catch { /* partage annulé */ }
  };
  if (st.file) return <button className="btn" onClick={share}><Ico n="image" />{t('Enregistrer dans Photos / YouTube…')}</button>;
  if (st.pc !== undefined) return <div><div className="progress"><i style={{ width: `${st.pc}%` }} /></div><p className="muted center" style={{ fontSize: 13 }}>{t('Téléchargement {n} % — garde l’appli ouverte', { n: st.pc })}</p></div>;
  return <>{st.err && <div className="err">{st.err}</div>}<button className="btn" onClick={go}><Ico n="image" />{t('Enregistrer dans Photos')}</button></>;
}

/** Publier sur YouTube : enregistrer la vidéo, puis l'envoyer depuis l'app YouTube (titre et description prêts à coller) */
function YoutubeSheet({ id, mv: mv0, team, onClose }: { id: string; mv: MatchVideo; team?: number; onClose: () => void }) {
  const s = useSession();
  // Suivi en direct : le fichier MP4 peut être préparé à la demande (quelques minutes, sur nos serveurs)
  const [live, setLive] = useState<MatchVideo | null>(null);
  useEffect(() => D.watchDoc<MatchVideo>(`matchVideos/${id}`, (x) => x && setLive(x)), [id]);
  const mv = live ?? mv0;
  // 1080p pour les grands écrans et YouTube (par défaut), 720p plus léger
  const [q, setQ] = useState<'1080p' | '720p'>('1080p');
  const mp4 = q === '1080p' ? mv.hls?.mp4Key1080 : mv.hls?.mp4Key;
  const status = q === '1080p' ? mv.mp4Status1080 : mv.mp4Status;
  const [asked, setAsked] = useState<string>('');
  const prepare = async () => { setAsked(q); try { await api('/mp4', { matchVideoId: id, quality: q }); } catch { setAsked(''); s.toast(t('Impossible de préparer le fichier. Réessaie.')); } };
  // Préparation bloquée (plus de 70 min, tâche arrêtée en route) : on peut la redemander
  const since = Number((q === '1080p' ? mv.mp4Status1080Since : mv.mp4StatusSince) ?? 0);
  const busy = asked === q || ((status === 'queued' || status === 'running') && Date.now() - since < 70 * 60e3);
  const youth = mv.visibility === 'team';
  const [ok, setOk] = useState(!youth);
  // Lien de téléchargement préparé à l'avance (le toucher doit ouvrir le lien directement, sinon iOS le bloque)
  const [dl, setDl] = useState<string | null>(null);
  const [size, setSize] = useState(0);
  useEffect(() => { setDl(null); if (mp4 && ok) api<{ url: string; size?: number }>('/download', { matchVideoId: id, quality: q }).then((r) => { setDl(r.url); setSize(r.size ?? 0); }).catch(() => s.toast(t('Lien de téléchargement indisponible. Réessaie.'))); }, [mp4, ok, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const desc = `${mv.title}\n${t('Vidéo du match réalisée avec BeHoop')} : ${shareUrl(id, team)}`;
  const copy = (x: string) => navigator.clipboard?.writeText(x).then(() => s.toast(t('Copié.'))).catch(() => {});
  return (
    <Sheet title={t('Publier sur YouTube')} onClose={onClose}>
      <div className="form">
        {youth && <label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />{t('J’ai l’accord des parents des joueurs filmés pour publier cette vidéo sur YouTube.')}</label>}
        <YtPublish id={id} mv={mv} youth={youth} parentsOk={ok} desc={desc} />
        <div className="group-title mt">{t('Ou à la main')}</div>
        <div className="seg">{(['1080p', '720p'] as const).map((x) => <button key={x} className={q === x ? 'on' : ''} onClick={() => setQ(x)}>{x === '1080p' ? t('1080p · grand écran') : t('720p · plus léger')}</button>)}</div>
        <p className="hint" style={{ margin: 0 }}>{t('1. « Enregistrer dans Photos » télécharge la vidéo puis ouvre le menu de partage du téléphone : choisis « Enregistrer la vidéo » ou YouTube. Pour une longue vidéo, le 720p est plus sûr. Sinon : « Télécharger dans Fichiers » : le navigateur demande « Télécharger » et affiche la progression. Reste en Wi-Fi.')}</p>
        {!mp4 ? <button className="btn" disabled={busy || !ok} onClick={prepare}><Ico n="video" />{busy ? t('Préparation du fichier… (quelques minutes, tu peux fermer)') : t('Préparer le fichier vidéo')}</button>
          : ok && dl ? <>{size && size <= PHOTOS_MAX ? <SaveToPhotos key={dl} url={dl} name={`${mv.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 50) || 'match'} ${q}.mp4`} />
              : <p className="hint" style={{ margin: 0 }}>{t('Vidéo trop lourde ({g} Go) pour aller directement dans Photos : télécharge-la dans Fichiers, puis dans Fichiers touche-la › partager › « Enregistrer la vidéo ».', { g: (size / 1e9).toFixed(1) })}</p>}
            <a className="btn secondary" href={inSafari(dl)} target="_blank" rel="noopener noreferrer"><Ico n="folder" />{t('Télécharger dans Fichiers')}</a></>
          : <button className="btn" disabled><Ico n="video" />{t('Enregistrer la vidéo')}</button>}
        <p className="hint" style={{ margin: 0 }}>{t('2. Sur YouTube, colle le titre et la description ci-dessous. Pour un club de jeunes, mets la vidéo plutôt en « Non répertoriée ».')}</p>
        <button className="btn secondary" onClick={() => copy(mv.title)}>{t('Copier le titre')}</button>
        <button className="btn secondary" onClick={() => copy(desc)}>{t('Copier la description')}</button>
        <a className="btn ghost" href="https://www.youtube.com/upload" target="_blank" rel="noopener noreferrer">{t('Ouvrir YouTube')}</a>
      </div>
    </Sheet>
  );
}

/** Publication directe sur la chaîne YouTube de l'utilisateur : envoyée par le serveur (rien ne passe par le téléphone) */
function YtPublish({ id, mv, youth, parentsOk, desc, moment }: { id: string; mv: MatchVideo; youth: boolean; parentsOk: boolean; desc: string; moment?: Moment }) {
  const s = useSession();
  const st = useAsync(() => api<{ available: boolean; connected: boolean; channelTitle: string | null }>('/youtube/status', {}), []);
  const lists = useAsync(async () => (st.data?.connected ? (await api<{ playlists: { id: string; title: string }[] }>('/youtube/playlists', {})).playlists : []), [st.data?.connected]);
  const set = mv.settings ? settingsFromStore(mv.settings) : null;
  const season = (() => { const d = new Date(set?.date ?? Date.now()); const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-${String(y + 1).slice(2)}`; })();
  const [title, setTitle] = useState(moment ? moment.title || `${mv.title} — Moment` : mv.title), [text, setText] = useState(moment?.text ? `${moment.text}\n\n${desc}` : desc);
  const target = moment ? { matchVideoId: id, momentId: moment.id } : { matchVideoId: id };
  const [privacy, setPrivacy] = useState<'public' | 'unlisted' | 'private'>(youth ? 'unlisted' : 'public');
  const [pl, setPl] = useState('none'), [plName, setPlName] = useState(set ? `${set.home.name} — ${season}` : `BeHoop — ${season}`);
  const [busy, setBusy] = useState(false);
  // Vidéo supprimée depuis YouTube : l'appli l'oublie (plus de lien mort, bouton « Publier sur YouTube » de retour)
  const [gone, setGone] = useState(false);
  const y0 = moment ? moment.youtube : mv.youtube;
  const y = gone ? undefined : y0;
  useEffect(() => { if (y0?.status === 'done' && y0.url) api<{ gone: boolean }>('/youtube/check', target).then((r) => setGone(r.gone)).catch(() => {}); }, [id, moment?.id, y0?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const running = !!y && ['queued', 'preparing', 'uploading'].includes(y.status) && Date.now() - Number(y.at ?? 0) < 3 * 3600e3;
  useEffect(() => { const r = qs().get('yt'); if (r && r !== 'ok') s.toast(t('Connexion à YouTube non terminée ({r}).', { r })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st.data?.available) return null;
  if (!st.data.connected) return (
    <><p className="hint" style={{ margin: 0 }}>{t('Publie directement sur ta chaîne YouTube : BeHoop envoie la vidéo depuis ses serveurs, en 1080p, sans rien télécharger sur ton téléphone.')} <YtTerms /></p>
      <button className="btn" onClick={async () => { try { location.href = (await api<{ url: string }>('/youtube/start', { back: moment ? `#/video/${id}/m-${moment.id}?pub=1` : `#/video/${id}?pub=1` })).url; } catch { s.toast(t('Connexion à YouTube indisponible pour le moment.')); } }}><Ico n="video" />{t('Connecter ma chaîne YouTube')}</button></>
  );
  if (running) return (
    <div className="banner"><Ico n="video" /><div style={{ flex: 1 }}><b>{y!.status === 'preparing' ? t('Préparation du fichier 1080p…') : y!.status === 'queued' ? t('Envoi vers YouTube en attente…') : t('Envoi vers YouTube : {n} %', { n: y!.progress ?? 0 })}</b>
      <div className="muted" style={{ fontSize: 13 }}>{t('Tu peux fermer l’appli : tu recevras une notification quand la vidéo sera en ligne.')}</div>
      <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${y!.progress ?? 0}%` }} /></div></div></div>
  );
  return (<>
    {y?.status === 'done' && y.url && <div className="banner"><Ico n="checkCircle" /><div style={{ flex: 1 }}><b>{t('Publiée sur YouTube')}</b> · <a href={moment && /^[\w-]{11}$/.test(String((y as { videoId?: string }).videoId ?? '')) ? `https://youtube.com/shorts/${(y as { videoId?: string }).videoId}` : y.url} target="_blank" rel="noopener noreferrer">{moment ? t('Voir le Short') : t('Voir la vidéo')}</a></div></div>}
    {y?.status === 'error' && <div className="banner"><Ico n="alert" /><div style={{ flex: 1, fontSize: 14 }}>{y.error ?? t('Envoi impossible.')}</div></div>}
    <p className="muted" style={{ margin: 0, fontSize: 14 }}>{t('Chaîne : {c}', { c: st.data.channelTitle ?? '' })}</p>
    <label className="label">{t('Titre')}</label><input className="field" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
    <label className="label">{t('Description')}</label><textarea className="field" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
    <label className="label">{t('Visibilité')}</label>
    <div className="seg">{(['public', 'unlisted', 'private'] as const).filter((p) => !(youth && p === 'public')).map((p) => <button key={p} className={privacy === p ? 'on' : ''} onClick={() => setPrivacy(p)}>{p === 'public' ? t('Publique') : p === 'unlisted' ? t('Non répertoriée') : t('Privée')}</button>)}</div>
    <label className="label">{t('Playlist')}</label>
    <select className="field" value={pl} onChange={(e) => setPl(e.target.value)}>
      <option value="none">{t('Aucune')}</option>
      <option value="new">{t('Nouvelle playlist…')}</option>
      {(lists.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
    </select>
    {pl === 'new' && <input className="field" value={plName} maxLength={150} onChange={(e) => setPlName(e.target.value)} aria-label={t('Nom de la playlist')} />}
    <button className="btn" disabled={busy || (youth && !parentsOk) || !title.trim()} onClick={async () => { setBusy(true);
      try { await api('/youtube/publish', { ...target, title, description: text, privacy, parentsOk, playlistId: pl !== 'none' && pl !== 'new' ? pl : undefined, newPlaylist: pl === 'new' ? plName : undefined }); s.toast(t('Envoi vers YouTube lancé.')); }
      catch { s.toast(t('Impossible de lancer l’envoi. Réessaie.')); } finally { setBusy(false); } }}><Ico n="video" />{y?.status === 'done' ? t('Publier à nouveau') : t('Publier sur YouTube')}</button>
  </>);
}


interface BehoopYoutube { channel: 'behoop'; status: 'pending' | 'queued' | 'preparing' | 'uploading' | 'done' | 'error' | 'refused' | 'removed'; by?: string; byName?: string; teamId?: number; youth?: boolean;
  title?: string; progress?: number; at?: number; url?: string; videoId?: string; playlistUrl?: string; playlistTitle?: string; error?: string }

/** Chaîne YouTube BeHoop : l'auteur propose, un responsable de l'équipe valide, BeHoop publie et range dans la playlist de l'équipe et de la saison */
function BehoopYt({ id, mv, youth, moment }: { id: string; mv: MatchVideo; youth: boolean; moment?: Moment }) {
  const s = useSession();
  const [y, setY] = useState<BehoopYoutube | null>(null);
  const [auto, setAuto] = useState(false); // case « Publier aussi sur la chaîne YouTube BeHoop » cochée : envoi d'office dès que c'est prêt
  useEffect(() => D.watchDoc<{ youtube?: BehoopYoutube | null; ytAuto?: boolean }>(moment ? `moments/${moment.id}` : `matchVideos/${id}`, (x) => { setY(x?.youtube?.channel === 'behoop' ? x.youtube : null); setAuto(x?.ytAuto === true); }), [id, moment?.id]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(moment ? moment.title || `${mv.title} — Moment` : mv.title);
  const [text, setText] = useState(moment?.text ?? '');
  const [parents, setParents] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = moment ? { matchVideoId: id, momentId: moment.id } : { matchVideoId: id };
  const mine = !!s.user && (mv.authorUid === s.user.uid || moment?.authorUid === s.user.uid);
  const reviewer = !!y && (s.isAdmin || (!!y.teamId && s.responsibleTeams.includes(y.teamId)));
  const running = !!y && ['queued', 'preparing', 'uploading'].includes(y.status) && Date.now() - Number(y.at ?? 0) < 3 * 3600e3;
  const call = async (path: string, body: Record<string, unknown>, done: (r: { published?: boolean; pending?: boolean }) => void) => {
    setBusy(true);
    try { done(await api<{ published?: boolean; pending?: boolean }>(path, { ...target, ...body })); } catch { s.toast(t('Action impossible. Réessaie.')); } finally { setBusy(false); }
  };
  // Lien YouTube d'une vidéo Jeunes : non répertoriée, toute personne qui a le lien peut la regarder
  const share = (name: string, url: string) => { if (youth && !confirm(t('Toute personne qui reçoit ce lien peut regarder la vidéo. Partager ?'))) return; shareLink(name, url, s.toast); };
  const parentsBox = youth && <label className="check"><input type="checkbox" checked={parents} onChange={(e) => setParents(e.target.checked)} />{t('J’ai l’accord des parents des joueurs filmés pour publier cette vidéo sur YouTube.')}</label>;
  const label = moment ? t('YouTube BeHoop (Short)') : t('YouTube BeHoop');
  if (y?.status === 'done' && y.url) return (
    <div className="group mt" style={{ textAlign: 'left' }}>
      <div className="row"><Ico n="video" /><div className="grow"><b>{t('Sur la chaîne YouTube BeHoop')}</b>{y.playlistTitle && <div className="sub ellipsis">{y.playlistTitle}</div>}</div></div>
      <a className="row" href={y.url} target="_blank" rel="noopener noreferrer"><div className="grow">{moment ? t('Voir le Short') : t('Ouvrir sur YouTube')}</div><Ico n="external" /></a>
      <button className="row" onClick={() => share(y.title || mv.title, y.url!)}><div className="grow">{t('Partager le lien YouTube')}</div><Ico n="external" /></button>
      {y.playlistUrl && <button className="row" onClick={() => share(y.playlistTitle || t('Playlist'), y.playlistUrl!)}><div className="grow">{t('Partager la playlist de la saison')}</div><Ico n="external" /></button>}
    </div>
  );
  if (running) return (
    <div className="banner mt" style={{ textAlign: 'left' }}><Ico n="video" /><div style={{ flex: 1 }}><b>{y!.status === 'uploading' ? t('Envoi vers YouTube : {n} %', { n: y!.progress ?? 0 }) : t('Envoi vers YouTube en attente…')}</b>
      <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${y!.progress ?? 0}%` }} /></div></div></div>
  );
  if (y?.status === 'pending') return (
    <div className="group mt" style={{ textAlign: 'left' }}>
      <div className="row"><Ico n="hourglass" /><div className="grow"><b>{t('En attente de validation pour YouTube')}</b><div className="sub">{t('Proposé par {n}. Un responsable de l’équipe doit valider.', { n: y.byName || t('un membre') })}</div></div></div>
      {reviewer && <div className="form" style={{ padding: 12 }}>
        {youth && <p className="hint" style={{ margin: 0 }}>{t('Équipe Jeunes : la vidéo sera non répertoriée (visible seulement avec le lien).')}</p>}
        {parentsBox}
        <button className="btn" disabled={busy || (youth && !parents)} onClick={() => call('/youtube/review', { ok: true, parentsOk: parents }, () => s.toast(t('Publication lancée.')))}><Ico n="checkCircle" />{t('Publier sur YouTube BeHoop')}</button>
        <button className="btn ghost" disabled={busy} onClick={() => { if (confirm(t('Refuser la publication sur YouTube ?'))) call('/youtube/review', { ok: false }, () => s.toast(t('Refusé.'))); }}>{t('Refuser')}</button>
      </div>}
    </div>
  );
  if (!mine && !s.isAdmin) return null;
  if (auto && !y) return (
    <div className="group mt" style={{ textAlign: 'left' }}>
      <div className="row"><Ico n="video" /><div className="grow"><b>{t('Publication prévue sur la chaîne YouTube BeHoop')}</b>
        <div className="sub">{youth ? t('Dans le quart d’heure, non répertoriée. Si l’accord des parents n’est pas confirmé pour l’équipe, un responsable valide d’abord.') : t('Dans le quart d’heure, en publique, dans la playlist de l’équipe et de la saison.')}</div></div></div>
      <button className="row" disabled={busy} onClick={() => call('/youtube/auto', { on: false }, () => { setAuto(false); s.toast(t('Ne sera pas publiée sur YouTube.')); })}><div className="grow" style={{ color: 'var(--red)' }}>{t('Ne pas publier sur YouTube')}</div><Ico n="close" /></button>
    </div>
  );
  return (<>
    {y?.status === 'refused' && <div className="banner mt" style={{ textAlign: 'left' }}><Ico n="ban" /><div style={{ flex: 1, fontSize: 14 }}>{t('Publication sur YouTube refusée par un responsable de l’équipe.')}</div></div>}
    {y?.status === 'error' && <div className="banner mt" style={{ textAlign: 'left' }}><Ico n="alert" /><div style={{ flex: 1, fontSize: 14 }}>{y.error ?? t('Envoi impossible.')}</div></div>}
    {y?.status === 'removed' && <div className="banner mt" style={{ textAlign: 'left' }}><Ico n="eyeOff" /><div style={{ flex: 1, fontSize: 14 }}>{t('Retirée de la chaîne YouTube BeHoop.')}</div></div>}
    <button className="btn secondary mt" onClick={() => setOpen(true)}><Ico n="video" />{t('Proposer sur {c}', { c: label })}</button>
    {open && <Sheet title={label} onClose={() => setOpen(false)}>
      <div className="form">
        <p className="hint" style={{ margin: 0 }}>{t('La vidéo est publiée sur la chaîne YouTube BeHoop, dans la playlist de l’équipe et de la saison.')}</p>
        {youth && <p className="hint" style={{ margin: 0 }}><Ico n="lock" style={{ marginRight: 4 }} />{t('Équipe Jeunes : la vidéo sera non répertoriée (visible seulement avec le lien). Elle part après confirmation de l’accord des parents par un responsable de l’équipe.')}</p>}
        <label className="label">{t('Titre')}</label><input className="field" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        <label className="label">{t('Description')}</label><textarea className="field" rows={3} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
        {parentsBox}
        <button className="btn" disabled={busy || !title.trim() || (youth && !parents)} onClick={() => call('/youtube/propose', { title, description: `${text ? `${text}\n\n` : ''}${mv.title}`, parentsOk: parents }, (r) => {
          s.toast(r.published ? t('Publication lancée.') : t('Proposé : un responsable de l’équipe va valider.')); setOpen(false); })}><Ico n="video" />{t('Proposer')}</button>
      </div>
    </Sheet>}
  </>);
}

interface MatchVideo { inFeed?: boolean; teamId?: number | null; /** Les autres membres peuvent créer leurs Moments (oui si absent) */ momentsOpen?: boolean; teamIdPrivate?: number | null; youtube?: { status: 'queued' | 'preparing' | 'uploading' | 'done' | 'error'; progress?: number; url?: string; error?: string; at?: number }; settings?: StoredSettings; title: string; status: string; visibility: 'public' | 'team'; teamIds: number[]; authorUid: string; version: number; mp4Status?: 'queued' | 'running' | 'ready' | 'error'; mp4Status1080?: 'queued' | 'running' | 'ready' | 'error'; mp4StatusSince?: number; mp4Status1080Since?: number; affichesStatus?: 'queued' | 'running' | 'ready' | 'error';
  hls?: { masterKey: string; chapters: Chapter[]; duration: number; posterKey: string; mp4Key?: string; mp4Key1080?: string; affiches?: string[] }; voteUntil?: { toMillis: () => number };
  highlights?: Highlight[]; highlightsAt?: number;
  /** Médias du montage ; vidéos d'origine gardées 48 h après le montage (purgeAfter), puis effacées (rushesPurged) */
  media?: MediaItem[]; rushesPurged?: boolean; purgeAfter?: { toMillis: () => number } }
interface Moment { id: string; start: number; end: number; status: string; inFeed?: boolean; r2Key?: string; authorUid?: string; youtube?: MatchVideo['youtube']; title?: string; text?: string; posterKey?: string; duration?: number; clips?: { start: number; end: number }[]; music?: { title: string; artist: string; license: string; url: string } }

/** Le volume est-il réglable par la page ? (non sur iPhone/iPad : il suit les boutons du téléphone) */
const CAN_VOLUME = (() => { try { const v = document.createElement('video'); v.volume = 0.5; return v.volume === 0.5 && !/iPhone|iPad|iPod/.test(navigator.userAgent); } catch { return false; } })();

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function Watch({ id, t: part }: { id: string; t?: string }) {
  const s = useSession();
  const v = useAsync(async () => { await ensureMediaCookie(); const x = await D.getDoc(D.doc(D.db, 'matchVideos', id)); return x.exists() ? (x.data() as MatchVideo) : null; }, [id, s.user?.uid]);
  const team = Number(qs().get('e')) || undefined;
  if (!s.user) { setReturnTo(location.hash); return <Screen title={t('Vidéo')} back="fil"><Empty ill="video" title={t('Une vidéo de match t’attend')} text={t('Crée ton compte BeHoop gratuit en 30 secondes pour la regarder : tu reviens ici juste après.')} action={<button className="btn" onClick={() => s.requireAuth()}>{t('Créer mon compte / me connecter')}</button>} /></Screen>; }
  if (v.error && team) return <AskAccess teamId={team} />;
  if (v.error) return <Screen title={t('Vidéo')} back="fil"><ErrorBox msg={v.error === t('Accès refusé.') ? t('Cette vidéo est réservée aux membres du club.') : v.error} retry={v.reload} /></Screen>;
  if (v.loading) return <Screen title={t('Vidéo')} back="fil"><Skeleton h={220} n={2} /></Screen>;
  const mv = v.data;
  if (mv?.status === 'deleted') return <Screen title={t('Vidéo')} back="fil"><Empty ill="video" title={t('Cette vidéo a été supprimée')} text={t('Son auteur l’a supprimée, avec ses fichiers.')} /></Screen>;
  if (!mv || !mv.hls) return <Screen title={t('Vidéo')} back="fil"><Empty ill="video" title={mv ? t('Vidéo en préparation') : t('Vidéo introuvable')} text={mv ? t('Elle apparaîtra ici dès que le montage sera terminé.') : undefined} /></Screen>;
  const momentId = part?.startsWith('m-') ? part.slice(2) : null;
  return (
    <Screen title={mv.title} back="fil">
      {momentId ? <MomentPlayer id={momentId} vid={id} mv={mv} youth={mv.visibility === 'team'} /> : <Player id={id} mv={mv} team={team ?? mv.teamIds.find(Boolean)} />}
      <MomentsPending id={id} />
      <Moments id={id} mv={mv} />
    </Screen>
  );
}

/** Vidéo publique, auteur : vrai lien de téléchargement (un lien de lecture ouvrirait le lecteur de l'iPhone, sans enregistrement).
 *  Le fichier MP4 est effacé 7 jours après sa création (stockage) : il est alors refait à la demande, sans refaire le montage. */
function PubDownload({ id, mv: mv0 }: { id: string; mv: MatchVideo }) {
  const s = useSession();
  const [live, setLive] = useState<MatchVideo | null>(null);
  useEffect(() => D.watchDoc<MatchVideo>(`matchVideos/${id}`, (x) => x && setLive(x)), [id]);
  const mv = live ?? mv0;
  const key = mv.hls?.mp4Key1080 ?? mv.hls?.mp4Key; // 1080p s'il existe (préparé pour YouTube), sinon 720p
  const dl = useAsync(async () => (key ? (await api<{ url: string }>('/download', { matchVideoId: id })).url : null), [id, key]);
  const [asked, setAsked] = useState(false);
  const busy = asked || ((mv.mp4Status === 'queued' || mv.mp4Status === 'running') && Date.now() - Number(mv.mp4StatusSince ?? 0) < 70 * 60e3);
  if (key) return dl.data ? <a className="btn ghost" href={inSafari(dl.data)} target="_blank" rel="noopener noreferrer">{t('Télécharger la vidéo')}</a> : null;
  const prepare = async () => {
    setAsked(true);
    try { await api('/mp4', { matchVideoId: id, quality: '720p' }); s.toast(t('Fichier en préparation (quelques minutes) : tu recevras une notification.')); }
    catch { setAsked(false); s.toast(t('Impossible de préparer le fichier. Réessaie.')); }
  };
  return <button className="btn ghost" disabled={busy} onClick={prepare}>{busy ? t('Préparation du fichier…') : t('Télécharger la vidéo')}</button>;
}

function Player({ id, mv, team }: { id: string; mv: MatchVideo; team?: number }) {
  const s = useSession();
  const ref = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<any>(null);
  const lastTap = useRef(0);
  const [time, setTime] = useState(0), [playing, setPlaying] = useState(false), [idle, setIdle] = useState(false);
  const [levels, setLevels] = useState<{ h: number }[]>([]), [level, setLevel] = useState(-1), [rate, setRate] = useState(1);
  // Son : coupé / volume (gardés d'une vidéo à l'autre). Sur iPhone le volume suit les boutons du téléphone : seul « couper » est proposé.
  const [muted, setMuted] = useState(() => store.get('player-muted', false)), [vol, setVol] = useState(() => store.get('player-vol', 1));
  useEffect(() => { const el = ref.current; if (!el) return; el.muted = muted; if (CAN_VOLUME) el.volume = vol; store.set('player-muted', muted); store.set('player-vol', vol); }, [muted, vol]);
  const [clip, setClip] = useState(false);
  // « Modifier la vidéo » d'un Moment : l'éditeur s'ouvre avec ses passages, son cadrage et sa musique
  const [init, setInit] = useState<MomentInit | null>(null);
  useEffect(() => { const mid = qs().get('edit'); if (!mid || !/^[a-f0-9]{16}$/.test(mid)) return;
    D.getDoc(D.doc(D.db, 'moments', mid)).then((x) => { if (!x.exists()) return; const m = { id: mid, ...x.data() } as Moment & MomentInit;
      setInit({ id: mid, scoreMode: m.scoreMode, endCard: m.endCard, clips: m.clips?.length ? m.clips : [{ start: m.start, end: m.end }], layout: m.layout, pos: m.pos, music: m.music, title: m.title, text: m.text, inFeed: m.inFeed });
      setSel([...(m.clips?.length ? [m.clips[m.clips.length - 1].start, m.clips[m.clips.length - 1].end] : [m.start, m.end])] as [number, number]); setClip(true); }).catch(() => {}); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dur = mv.hls!.duration, chapters = mv.hls!.chapters ?? [];
  const posKey = `behoop.pos.${id}`;
  useEffect(() => {
    const el = ref.current!; const src = mediaUrl(mv.hls!.masterKey);
    const resume = store.get<number>(posKey, 0);
    let destroyed = false;
    if (el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; el.currentTime = resume; } // Safari / iOS : HLS natif
    else import('hls.js').then(({ default: Hls }) => {
      if (destroyed || !Hls.isSupported()) return;
      const h = new Hls({ xhrSetup: (x) => { x.withCredentials = true; }, startPosition: resume, capLevelToPlayerSize: true });
      h.loadSource(src); h.attachMedia(el); hlsRef.current = h;
      h.on(Hls.Events.MANIFEST_PARSED, (_e, d) => setLevels(d.levels.map((l) => ({ h: l.height }))));
    });
    return () => { destroyed = true; hlsRef.current?.destroy(); };
  }, [mv.hls, posKey]);
  useEffect(() => { if (!playing || idle) return; const k = setTimeout(() => setIdle(true), 2500); return () => clearTimeout(k); }, [playing, idle]);
  const seek = (x: number) => { ref.current!.currentTime = Math.max(0, Math.min(dur, x)); setIdle(false); };
  // Position montrée pendant un glissement sur la barre (la vidéo suit, en image clé pendant le geste, précise au lâcher)
  const [drag, setDrag] = useState<number | null>(null);
  const lastSeek = useRef(0);
  const scrubTo = (x: number, final = false) => {
    const v = ref.current!, tt = Math.max(0, Math.min(dur, x));
    setDrag(final ? null : tt); setIdle(false);
    const now = Date.now();
    if (final) { v.currentTime = tt; setTime(tt); return; }
    if (now - lastSeek.current < 90) return; // au plus ~11 recherches par seconde : fluide sans saturer le lecteur
    lastSeek.current = now;
    const fs = (v as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek;
    if (fs) fs.call(v, tt); else v.currentTime = tt;
  };
  const barTime = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * dur; };
  // Mode Moment : le passage en cours d'édition [a, b] ; « preview » = lecture de tous les passages à la suite, en boucle
  const [sel, setSel] = useState<[number, number] | null>(null);
  const preview = useRef<PreviewSeq | null>(null);
  const toggle = () => { const el = ref.current!; if (el.paused) el.play(); else el.pause(); };
  const onTap = (e: React.MouseEvent) => {
    const now = Date.now(); const r = box.current!.getBoundingClientRect();
    if (now - lastTap.current < 300) { haptic(); seek(ref.current!.currentTime + (e.clientX - r.left < r.width / 2 ? -10 : 10)); } else setIdle((i) => !i);
    lastTap.current = now;
  };
  const youth = mv.visibility === 'team';
  // Retour de Google après « Connecter ma chaîne » : on rouvre la publication
  const [yt, setYt] = useState(() => !!qs().get('pub'));
  const [fix, setFix] = useState(false);
  const [recut, setRecut] = useState(false);
  const [ren, setRen] = useState(false);
  const author = !!s.user && mv.authorUid === s.user.uid;
  const [momentsOpen, setMomentsOpen] = useState(mv.momentsOpen !== false);
  // Visibilité club : le club regarde, seuls les membres de l'équipe (et l'auteur) créent des Moments
  const teamOk = mv.visibility !== 'team' || !mv.teamIdPrivate || s.privateTeams.includes(mv.teamIdPrivate);
  const [bulk, setBulk] = useState(false);
  // YouTube et téléchargement : réservés à l'auteur du montage
  const canPublish = { data: !!s.user && mv.authorUid === s.user.uid };
  // Chaîne YouTube BeHoop connectée : publication par elle (validation d'un responsable), plus par les chaînes perso
  const ytOn = useAsync(() => ytStatus().catch(() => null), []);
  return (
    <>
      <div ref={box} className={`player${idle ? ' idle' : ''}`} onClick={onTap}>
        {/* use-credentials : sur iPhone (lecture HLS par Safari), la vidéo est demandée avec l'autorisation du serveur vidéo →
            l'appli peut lire ses images (« Suivre l'action »). Le serveur répond déjà avec les en-têtes CORS + cookies. */}
        <video ref={ref} playsInline crossOrigin="use-credentials" poster={mediaUrl(mv.hls!.posterKey)} controlsList={author ? undefined : 'nodownload'} onContextMenu={(e) => !author && e.preventDefault()}
          onTimeUpdate={(e) => { const c = e.currentTarget.currentTime; setTime(c); if (Math.round(c) % 5 === 0) store.set(posKey, c > dur - 10 ? 0 : c);
            const p = preview.current; if (p && c >= p.list[p.i][1]) { p.i = (p.i + 1) % p.list.length; e.currentTarget.currentTime = p.list[p.i][0]; e.currentTarget.playbackRate = p.list[p.i][2]; } }}
          onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); setIdle(false); }} />
        <div className="ctrl" onClick={(e) => e.stopPropagation()}>
          <div className={`bar${drag != null ? ' active' : ''}`} role="slider" aria-label={t('Position')} aria-valuemin={0} aria-valuemax={dur} aria-valuenow={Math.round(time)} tabIndex={0}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); haptic(); scrubTo(barTime(e)); }}
            onPointerMove={(e) => { if (drag != null) scrubTo(barTime(e)); }}
            onPointerUp={(e) => { if (drag != null) scrubTo(barTime(e), true); }} onPointerCancel={() => drag != null && scrubTo(drag, true)}
            onKeyDown={(e) => { if (e.key === 'ArrowLeft') seek(time - 5); if (e.key === 'ArrowRight') seek(time + 5); }}>
            <div className="track" /><div className="fillp" style={{ width: `${((drag ?? time) / dur) * 100}%` }} />
            {chapters.slice(1).map((c) => <div key={c.title} className="mark" style={{ left: `${(c.start / dur) * 100}%` }} title={c.title} />)}
            {(mv.highlights ?? []).map((h) => <div key={h.t} className="mark hl" style={{ left: `${(h.t / dur) * 100}%` }} title={t('Moment fort')} />)}
            {sel && <div className="selp" style={{ left: `${(sel[0] / dur) * 100}%`, width: `${((sel[1] - sel[0]) / dur) * 100}%` }} />}
            <div className="knob" style={{ left: `${((drag ?? time) / dur) * 100}%` }} />
            {drag != null && <div className="bubble" style={{ left: `clamp(24px, ${(drag / dur) * 100}%, calc(100% - 24px))` }}>{fmt(drag)}</div>}
          </div>
          <div className="btns">
            <button onClick={toggle} aria-label={playing ? 'Pause' : 'Lecture'} ><Ico n={playing ? 'pause' : 'play'} size={22} /></button>
            <button onClick={() => seek(time - 10)} aria-label={t('Reculer de 10 s')}>↺10</button><button onClick={() => seek(time + 10)} aria-label={t('Avancer de 10 s')}>10↻</button>
            <button onClick={() => setMuted((m) => !m)} aria-label={muted ? t('Activer le son') : t('Couper le son')} aria-pressed={muted}><Ico n={muted || vol === 0 ? 'mute' : 'volume'} size={22} /></button>
            {CAN_VOLUME && <input className="vol" type="range" min={0} max={1} step={0.05} value={muted ? 0 : vol} aria-label={t('Volume')}
              onChange={(e) => { const v = Number(e.target.value); setVol(v); setMuted(v === 0); }} />}
            <span style={{ flex: 1, opacity: .85 }}>{fmt(time)} / {fmt(dur)}</span>
            <button onClick={() => { const n = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; ref.current!.playbackRate = n; setRate(n); }} aria-label={t('Vitesse')}>{rate}×</button>
            {levels.length > 1 && <button onClick={() => { const n = level === -1 ? 0 : level === levels.length - 1 ? -1 : level + 1; hlsRef.current.currentLevel = n; setLevel(n); }} aria-label={t('Qualité')}>{level === -1 ? 'Auto' : `${levels[level].h}p`}</button>}
            <button aria-label={t('Plein écran')} onClick={() => { const el = ref.current as any; if (el.webkitEnterFullscreen) el.webkitEnterFullscreen(); else box.current!.requestFullscreen?.(); }}><Ico n="expand" size={22} /></button>
          </div>
        </div>
      </div>
      {clip && (!init || dur > 0) && <ClipEditor key={init?.id ?? init?.draftId ?? 'new'} id={id} mv={mv} init={init} video={ref} dur={dur} time={time} sel={sel} setSel={setSel} preview={preview} onClose={() => { preview.current = null; setSel(null); setClip(false);
        if (init) { setInit(null); if (init.id) location.hash = `/video/${id}`; } }} />}
      {!clip && <>
      <div className="group-title mt">{t('Chapitres')}</div>
      <div className="group">{chapters.map((c) => (
        <button key={c.title} className="row" onClick={() => { seek(c.start); ref.current!.play(); }}>
          <div className="grow" style={{ fontWeight: time >= c.start && time < c.end ? 700 : 400 }}>{t(c.title)}</div><span className="muted">{fmt(c.start)}</span></button>))}</div>
      <div className="hstack">
        {!s.isChild && (author || s.isAdmin || (momentsOpen && teamOk)) && <button className="btn secondary" onClick={() => { const go = () => { ref.current?.pause(); setClip(true);
          // La vidéo juste sous l'en-tête : vidéo et réglages du Moment tiennent ensemble à l'écran
          const top = box.current!.getBoundingClientRect().top + scrollY - (document.querySelector('.navbar')?.getBoundingClientRect().height ?? 0) - 8;
          scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }; if (s.requireAuth(go)) go(); }}><><Ico n="bolt" />{t('Créer un Moment')}</></button>}
        <button className="btn secondary" onClick={() => shareLink(mv.title, shareUrl(id, youth ? team : undefined), s.toast)}><Ico n="external" />{t('Partager le lien')}</button>
        {!youth && author && <PubDownload id={id} mv={mv} />}
      </div>
      {!s.isChild && (author || s.isAdmin || (momentsOpen && teamOk)) && <button className="btn ghost mt" onClick={() => { const go = () => { ref.current?.pause(); setBulk(true); }; if (s.requireAuth(go)) go(); }}><Ico n="stopwatch" />{t('Créer plusieurs Moments')}</button>}
      {bulk && <BulkMoments id={id} dur={dur} onClose={() => setBulk(false)} />}
      {!s.isChild && (author || s.isAdmin || (momentsOpen && teamOk)) && <MomentDrafts id={id} onOpen={(d) => { ref.current?.pause(); setInit({ draftId: d.id, title: d.title, clips: d.clips });
        const c = d.clips[d.clips.length - 1]; setSel([c.start, c.end]); setClip(true);
        const top = box.current!.getBoundingClientRect().top + scrollY - (document.querySelector('.navbar')?.getBoundingClientRect().height ?? 0) - 8;
        scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }} />}
      {!s.isChild && !author && !s.isAdmin && !momentsOpen && teamOk && <p className="muted" style={{ marginTop: 10, fontSize: 14 }}><Ico n="lock" style={{ marginRight: 4 }} />{t('L’auteur de cette vidéo a désactivé la création de Moments.')}</p>}
      {author && <MomentsOpen id={id} open={momentsOpen} youth={youth} onChange={setMomentsOpen} />}
      {mv.settings && (mv.authorUid === s.user?.uid || s.isAdmin) && <button className="btn ghost mt" onClick={() => setFix(true)}><Ico n="scoreboard" />{t('Corriger le score')}</button>}
      {mv.settings && (mv.authorUid === s.user?.uid || s.isAdmin) && !mv.rushesPurged && mv.media?.some((m) => m.kind === 'video' && m.r2Key?.startsWith('rushes/')) && (!mv.purgeAfter || mv.purgeAfter.toMillis() > Date.now())
        && <button className="btn ghost" onClick={() => setRecut(true)}><Ico n="scissors" />{t('Modifier le découpage')}</button>}
      {(mv.authorUid === s.user?.uid || s.isAdmin) && <div className="hstack mt" style={{ gap: 8 }}>
        <button className="btn ghost small" onClick={() => setRen(true)}>{t('Renommer')}</button>
        <FeedToggle on={mv.inFeed !== false} body={{ matchVideoId: id }} />
        <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={async () => { if (!confirm(t('Supprimer la vidéo du match ? Ses Moments et ses fichiers seront supprimés définitivement.'))) return;
          try { await api(`/montage/${id}`, undefined, 'DELETE'); s.toast(t('Vidéo supprimée')); location.hash = '/fil'; } catch { s.toast(t('Action impossible. Réessaie.')); } }}>{t('Supprimer la vidéo')}</button></div>}
      {ren && <EditSheet title={t('Renommer')} fields={[{ key: 'title', label: t('Titre'), value: mv.title, max: 100, required: true }]} onClose={() => setRen(false)}
        onSave={async (x) => { try { await api('/video/rename', { matchVideoId: id, title: x.title }); s.toast(t('Modifié')); location.reload(); } catch { s.toast(t('Action impossible. Réessaie.')); } }} />}
      {fix && <ScoreSheet id={id} mv={mv} onClose={() => setFix(false)} />}
      {recut && <RecutSheet id={id} mv={mv} onClose={() => setRecut(false)} />}
      {author && <AffichesBlock id={id} mv={mv} />}
      {ytOn.data?.behoop && <BehoopYt id={id} mv={mv} youth={youth} />}
      {canPublish.data && !ytOn.loading && !ytOn.data?.behoop && <button className="btn ghost mt" onClick={() => setYt(true)}><Ico n="video" />{t('Publier sur YouTube')}</button>}
      {yt && !ytOn.data?.behoop && <YoutubeSheet id={id} mv={mv} team={team} onClose={() => setYt(false)} />}
      </>}
    </>
  );
}

const fmtP = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const WIN = 40; // largeur de la frise zoomée (s) : un passage de 10 s en occupe un quart → facile à saisir et à régler au doigt

/** Création d'un Moment, sous la vidéo (qui reste visible) : frise zoomée de 90 s autour du passage, poignées début / fin
 *  et passage entier à faire glisser (la vidéo montre l'image exacte pendant le geste), réglages fins ±1 s, aperçu en
 *  boucle. Passage de 5 à 30 s, monté ensuite au format vertical avec le score. */
const CLIP_MIN = 5, CLIP_MAX = 30, MOMENT_TOTAL = 60, MOMENT_PARTS = 6;
type Key = { t: number; pos: number };
/** Position du cadre à l'instant t du passage (même calcul que le montage : glissement doux entre deux points) */
function keyPos(k: Key[], t: number): number {
  if (t <= k[0].t) return k[0].pos;
  for (let i = 0; i < k.length - 1; i++) if (t < k[i + 1].t) { const s = (t - k[i].t) / Math.max(0.05, k[i + 1].t - k[i].t); return k[i].pos + (k[i + 1].pos - k[i].pos) * s * s * (3 - 2 * s); }
  return k[k.length - 1].pos;
}
/** Largeur du cadre vertical (9:16 recadré dans une image 16:9) : 1080 / (1920 × 16/9) */
const CROP_W = (1080 / ((1920 * 16) / 9)) * 100;
type FxText = { t: number; w: string; k: 'hit' | 'free'; y: 'top' | 'mid' | 'low' };
type Clip = { a: number; b: number; keys: Key[]; texts?: FxText[]; replay?: number; zoom?: number | null; score?: [number, number] };
/** Durée d'un passage dans le Moment (un replay au ralenti dure 2× son extrait) */
const clipDur = (p: Clip) => p.b - p.a + (p.replay ? 2 * p.replay : 0);
/** Aperçu du montage : extraits [début, fin, vitesse, n° du passage] dans l'ordre, et celui en cours de lecture */
interface PreviewSeq { list: [number, number, number, number][]; i: number }
/** Zoom sur l'action (même courbe qu'au montage) : facteur à l'instant t du passage */
const zoomAt = (at: number, t: number) => { const s = (x: number) => x * x * (3 - 2 * x), a = Math.max(0, at - 0.5);
  if (t < a) return 1; if (t < at) return 1 + 0.3 * s((t - a) / Math.max(0.01, at - a)); if (t < at + 1) return 1.3; if (t < at + 1.6) return 1 + 0.3 * (1 - s((t - at - 1) / 0.6)); return 1; };
const TEXT_LEN = { hit: 1.6, free: 2.6 } as const;
const WORDS = ['SWISH !', 'AND ONE', '3 POINTS', 'DUNK !', 'CONTRE !', 'BUZZER BEATER', 'CROSSOVER', 'ALLEY-OOP', 'CLUTCH', 'ON FIRE', 'STEAL !', 'GAME WINNER', 'QUELLE PASSE !', 'BOOM !', 'MVP'];
interface MomentInit { id?: string; /** Moment à préparer (temps importés) : supprimé une fois le Moment créé */ draftId?: string; scoreMode?: 'final' | 'live' | 'none'; endCard?: boolean; clips: { start: number; end: number; keys?: Key[]; texts?: FxText[]; replay?: number; zoom?: number | null; score?: [number, number] }[]; layout?: 'full' | 'fit'; pos?: number; music?: Track & { start: number }; title?: string; text?: string; inFeed?: boolean }
function ClipEditor({ id, mv, init, video, dur, time, sel, setSel, preview, onClose }: { id: string; mv: MatchVideo; init?: MomentInit | null; video: React.RefObject<HTMLVideoElement>; dur: number; time: number;
  sel: [number, number] | null; setSel: (x: [number, number]) => void; preview: React.MutableRefObject<PreviewSeq | null>; onClose: () => void }) {
  const s = useSession();
  const around = (c: number): [number, number] => { const a = Math.max(0, Math.min(dur - 20, c - 10)); return [a, Math.min(dur, a + 20)]; };
  const [a, b] = sel ?? around(time);
  useEffect(() => { if (!sel) setSel(around(time)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Fenêtre de la frise : fixe pendant un geste, recentrée quand le passage en sort
  const [win, setWin] = useState(() => Math.max(0, Math.min(dur - WIN, (a + b) / 2 - WIN / 2)));
  // Recentrage seulement hors geste (la frise ne bouge jamais sous le doigt) : à la fin du geste ou quand on change de passage
  const recenter = (na = a, nb = b) => { if (na < win || nb > win + WIN) setWin(Math.max(0, Math.min(dur - WIN, (na + nb) / 2 - WIN / 2))); };
  const rec = useRef(recenter); rec.current = recenter;
  useEffect(() => { if (!g.current) recenter(); }, [a, b]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false), [playing, setPlaying] = useState(false);
  // Plusieurs passages enchaînés (vague au montage), 60 s au total ; cadrage plein écran (position) ou image entière
  // Tous les passages du Moment, dans l'ordre du montage ; « cur » = celui en cours d'édition (ses valeurs vivantes : sel + keys)
  const [parts, setParts] = useState<Clip[]>(() => (init?.clips.length ? init.clips.map((c) => ({ a: c.start, b: c.end, keys: c.keys ?? [], texts: c.texts ?? [], replay: c.replay ?? 0, zoom: c.zoom ?? null, score: c.score })) : [{ a: 0, b: 0, keys: [] }]));
  const [cur, setCur] = useState(() => (init?.clips.length ? init.clips.length - 1 : 0));
  const [keys, setKeys] = useState<Key[]>(() => init?.clips.at(-1)?.keys ?? []); // points de cadrage du passage en cours (t depuis son début)
  const [layout, setLayout] = useState<'full' | 'fit'>(init?.layout === 'fit' ? 'fit' : 'full'), [pos, setPos] = useState(init?.pos ?? 0.5);
  const [mTitle, setMTitle] = useState(init?.title ?? ''), [mText, setMText] = useState(init?.text ?? '');
  const [mFeed, setMFeed] = useState(init?.inFeed !== false);
  // Nouveau Moment : publié aussi sur la chaîne YouTube BeHoop d'office (on décoche si on ne veut pas)
  const ytCh = useAsync(() => ytStatus().then((x) => !!x.behoop).catch(() => false), []);
  const [mYt, setMYt] = useState(true);
  // Bandeau du score (final, au moment de chaque passage, ou aucun) et carte de fin
  const [scoreMode, setScoreMode] = useState<'final' | 'live' | 'none'>(init?.scoreMode ?? 'final');
  const [endCard, setEndCard] = useState(init?.endCard !== false);
  const stg = mv.settings ? settingsFromStore(mv.settings) : null;
  const chs = mv.hls?.chapters ?? [];
  const qOf = (p: Clip) => quarterAt(chs, p.a);
  const scoreOf = (p: Clip): [number, number] => p.score ?? (stg ? scoreAtQuarterStart(stg.scores, qOf(p)) : [0, 0]);
  // Bande son du catalogue : elle remplace le son du match ; un seul lecteur audio (écoute du catalogue + aperçu)
  const [music, setMusic] = useState<{ tr: Track; start: number } | null>(() => (init?.music?.id ? { tr: init.music, start: init.music.start ?? 0 } : null));
  const aud = useRef<HTMLAudioElement | null>(null), muted = useRef(false);
  const audio = () => (aud.current ??= new Audio());
  const g = useRef<{ kind: 'a' | 'b' | 'm'; x0: number; a0: number; b0: number; w: number; lastX?: number } | null>(null);
  const last = useRef(0);
  const show = (tt: number, final = false) => {
    const v = video.current; if (!v) return;
    const now = Date.now(); if (!final && now - last.current < 80) return; last.current = now;
    const fs = (v as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek;
    if (fs && !final) fs.call(v, tt); else v.currentTime = tt;
  };
  const stop = () => { preview.current = null; setPlaying(false); video.current?.pause(); aud.current?.pause(); if (video.current) video.current.playbackRate = 1;
    if (muted.current && video.current) { video.current.muted = false; muted.current = false; } };
  useEffect(() => () => { aud.current?.pause(); }, []);
  const put = (na: number, nb: number, kind: 'a' | 'b' | 'm', final = false) => {
    const r = (x: number) => Math.round(x * 10) / 10;
    na = r(Math.max(0, na)); nb = r(Math.min(dur, nb));
    setSel([na, nb]); show(kind === 'b' ? nb : na, final);
  };
  const down = (kind: 'a' | 'b' | 'm') => (e: React.PointerEvent) => {
    e.stopPropagation(); stop(); haptic();
    const track = (e.currentTarget as HTMLElement).closest('.clip-track') as HTMLElement;
    track.setPointerCapture(e.pointerId);
    g.current = { kind, x0: e.clientX, a0: a, b0: b, w: track.getBoundingClientRect().width };
  };
  const move = (e: React.PointerEvent, final = false) => {
    const d = g.current; if (!d) return;
    // Tactile : zone morte de 6 px (un toucher ne déplace rien) et, au relâchement, la dernière position voulue
    // (le doigt glisse en se levant : on ignore ce dernier mouvement)
    if (!final) { if (d.lastX == null && Math.abs(e.clientX - d.x0) < 6) return; d.lastX = e.clientX; }
    else if (d.lastX == null) { g.current = null; return; }
    const dt = (((final ? d.lastX! : e.clientX) - d.x0) / d.w) * WIN;
    if (d.kind === 'm') { const len = d.b0 - d.a0; const na = Math.max(0, Math.min(dur - len, d.a0 + dt)); put(na, na + len, 'm', final); }
    else if (d.kind === 'a') put(Math.min(Math.max(d.a0 + dt, d.b0 - CLIP_MAX), d.b0 - CLIP_MIN), d.b0, 'a', final);
    else put(d.a0, Math.max(Math.min(d.b0 + dt, d.a0 + CLIP_MAX), d.a0 + CLIP_MIN), 'b', final);
    if (final) { g.current = null; setTimeout(() => rec.current(), 0); }
  };
  const pct = (x: number) => `${((x - win) / WIN) * 100}%`;
  const len = Math.round((b - a) * 10) / 10;
  const all: Clip[] = parts.map((p, i) => (i === cur ? { ...p, a, b, keys } : p));
  const total = Math.round(all.reduce((x, p) => x + clipDur(p), 0) * 10) / 10;
  // Effets du passage en cours (textes, replay, zoom) : rangés dans la liste des passages
  const fx = all[cur] ?? { a, b, keys };
  const setFx = (f: Partial<Clip>) => setParts((ps) => ps.map((p, i) => (i === cur ? { ...p, ...f } : p)));
  // Cadre affiché : suit les points de cadrage pendant la lecture (même glissement doux qu'au montage)
  const pe = playing && preview.current ? preview.current.list[preview.current.i] : null;
  const pi = pe ? pe[3] : null;
  const pc = pi != null ? all[pi] ?? all[cur] : all[cur];
  const shown = pc.keys.length && time >= pc.a && time <= pc.b ? keyPos(pc.keys, time - pc.a) : pos;
  const okLen = (p: Clip) => p.b - p.a >= CLIP_MIN - 0.05 && p.b - p.a <= CLIP_MAX + 0.05;
  const ok = all.every(okLen) && total <= MOMENT_TOTAL;
  const canAdd = ok && all.length < MOMENT_PARTS && total + CLIP_MIN <= MOMENT_TOTAL;
  // « Suivre l'action » : analyse du passage (≈ 4 images/s, en petit) → zone la plus animée de la largeur du cadre → points de cadrage
  const [scan, setScan] = useState<number | null>(null);
  const follow = async () => {
    const v = video.current; if (!v || scan != null) return;
    stop(); haptic(); setScan(0);
    const W = 160, H = 90, cw = Math.round((W * CROP_W) / 100), step = 0.25;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    const seekTo = (tt: number) => new Promise<void>((res) => { let done = false; const on = () => { if (done) return; done = true; v.removeEventListener('seeked', on); res(); }; v.addEventListener('seeked', on); v.currentTime = tt; setTimeout(on, 2000); });
    try {
      let prev: Uint8ClampedArray | null = null; const raw: { t: number; c: number | null }[] = [];
      for (let tt = a; tt <= b + 0.01; tt += step) {
        await seekTo(Math.min(tt, b)); g.drawImage(v, 0, 0, W, H);
        const d = g.getImageData(0, 0, W, H).data;
        if (prev) {
          const col = new Float32Array(W); let tot = 0;
          for (let y = Math.floor(H * 0.18); y < H; y++) for (let x = 0; x < W; x++) {
            if (y < H * 0.32 && x > W * 0.72) continue; // logo BeHoop incrusté (coin haut droit)
            const i = (y * W + x) * 4, dv = Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2]);
            if (dv > 60) { col[x]++; tot++; }
          }
          let best = -1, bx = 0, sum = 0;
          for (let x = 0; x < W; x++) { sum += col[x]; if (x >= cw) sum -= col[x - cw]; if (x >= cw - 1 && sum > best) { best = sum; bx = x - cw + 1; } }
          // caméra qui bouge (tout l'écran change) ou presque rien ne bouge : on garde la position précédente
          raw.push({ t: Math.min(tt, b) - a, c: tot > W * H * 0.45 || best < 12 ? null : bx / (W - cw) });
        }
        prev = d; setScan(Math.round(((tt - a) / Math.max(0.1, b - a)) * 100));
      }
      let last = raw.find((r) => r.c != null)?.c ?? 0.5;
      const filled = raw.map((r) => (last = r.c ?? last));
      const sm = filled.map((_, i) => { const w = filled.slice(Math.max(0, i - 5), i + 6); return w.reduce((x, y) => x + y, 0) / w.length; });
      // Simplification (Ramer–Douglas–Peucker) : seuls les points qui changent vraiment la trajectoire du cadre
      const pts = raw.map((r, i) => ({ t: Math.round(r.t * 10) / 10, pos: Math.round(sm[i] * 100) / 100 }));
      const keep = new Set([0, pts.length - 1]);
      const rdp = (i0: number, i1: number) => { let m = -1, mi = -1; for (let i = i0 + 1; i < i1; i++) { const f = (pts[i].t - pts[i0].t) / Math.max(0.01, pts[i1].t - pts[i0].t), d = Math.abs(pts[i].pos - (pts[i0].pos + f * (pts[i1].pos - pts[i0].pos))); if (d > m) { m = d; mi = i; } } if (m > 0.1) { keep.add(mi); rdp(i0, mi); rdp(mi, i1); } };
      if (pts.length > 2) rdp(0, pts.length - 1);
      const k: Key[] = pts.filter((_, i) => keep.has(i)).filter((p, i, arr) => i === 0 || i === arr.length - 1 || p.t - arr[i - 1].t >= 1.5);
      if (k.length) { setKeys(k); setPos(k[0].pos); s.toast(t('Cadrage calculé : vérifie avec l’aperçu, corrige si besoin.')); }
    } catch { s.toast(t('Analyse impossible sur cet appareil : place les points à la main.')); }
    finally { setScan(null); v.currentTime = a; }
  };
  // « Suivre un joueur » : on touche un joueur ; son apparence (couleurs du maillot + silhouette) est retrouvée image par image,
  // près de sa dernière position (mouvement continu), en avant puis en arrière depuis l'instant choisi → points de cadrage
  const [pick, setPick] = useState(false);
  useEffect(() => { document.documentElement.classList.toggle('crop-pick', pick); }, [pick]);
  const track = async (px: number, py: number) => {
    const v = video.current; if (!v || scan != null) return;
    setPick(false); stop(); haptic(); setScan(0);
    const W = 320, H = 180, bw = 18, bh = 40, R = 26, RY = 12, step = 0.2;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    const seekTo = (tt: number) => new Promise<void>((res) => { let done = false; const on = () => { if (done) return; done = true; v.removeEventListener('seeked', on); res(); }; v.addEventListener('seeked', on); v.currentTime = tt; setTimeout(on, 2000); });
    const grab = async (tt: number) => { await seekTo(tt); g.drawImage(v, 0, 0, W, H); return g.getImageData(0, 0, W, H).data; };
    // signature d'une zone : histogramme teinte/saturation (couleurs) + patch en niveaux de gris (silhouette)
    const sig = (d: Uint8ClampedArray, cx: number, cy: number) => {
      const hist = new Float32Array(52), gray = new Float32Array(bw * bh); let k = 0;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const X = Math.min(W - 1, Math.max(0, Math.round(cx - bw / 2 + x))), Y = Math.min(H - 1, Math.max(0, Math.round(cy - bh / 2 + y))), i = (Y * W + X) * 4;
        const r = d[i], gg = d[i + 1], b2 = d[i + 2], mx = Math.max(r, gg, b2), mn = Math.min(r, gg, b2), sat = mx ? (mx - mn) / mx : 0;
        gray[k++] = 0.3 * r + 0.59 * gg + 0.11 * b2;
        if (sat < 0.2) hist[48 + Math.min(3, Math.floor(mx / 64))]++;
        else { const hh = mx === r ? ((gg - b2) / (mx - mn) + 6) % 6 : mx === gg ? (b2 - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4; hist[Math.min(11, Math.floor(hh * 2)) * 4 + Math.min(3, Math.floor(sat * 4))]++; }
      }
      let sum = 0; for (const h of hist) sum += h; for (let i = 0; i < hist.length; i++) hist[i] /= sum || 1;
      let m = 0; for (const q of gray) m += q; m /= gray.length; let sd = 0; for (let i = 0; i < gray.length; i++) { gray[i] -= m; sd += gray[i] * gray[i]; } sd = Math.sqrt(sd) || 1;
      for (let i = 0; i < gray.length; i++) gray[i] /= sd;
      return { hist, gray };
    };
    const sim = (a: ReturnType<typeof sig>, b2: ReturnType<typeof sig>) => { let bc = 0, nc = 0; for (let i = 0; i < a.hist.length; i++) bc += Math.sqrt(a.hist[i] * b2.hist[i]); for (let i = 0; i < a.gray.length; i++) nc += a.gray[i] * b2.gray[i]; return 0.65 * bc + 0.35 * Math.max(0, nc); };
    try {
      const t0 = Math.min(b, Math.max(a, video.current?.currentTime ?? a));
      let ref = sig(await grab(t0), px * W, py * H);
      const out = new Map<number, number>([[Math.round((t0 - a) * 10) / 10, px * W]]);
      const times = [...Array(Math.ceil((b - t0) / step)).keys()].map((i) => t0 + (i + 1) * step).filter((x) => x <= b + 0.01)
        .concat([...Array(Math.ceil((t0 - a) / step)).keys()].map((i) => t0 - (i + 1) * step).filter((x) => x >= a - 0.01));
      const total = times.length; let done = 0;
      for (const dir of [1, -1]) {
        let cx = px * W, cy = py * H, vx = 0, lost = 0, tmpl = ref;
        for (const tt of times.filter((x) => (x - t0) * dir > 0)) {
          const d = await grab(Math.min(b, Math.max(a, tt)));
          let best = -1, bx = cx, by = cy;
          for (let dy = -RY; dy <= RY; dy += 3) for (let dx = -R; dx <= R; dx += 2) {
            const x = cx + vx + dx, y = cy + dy; if (x < bw / 2 || x > W - bw / 2) continue;
            const sc = sim(tmpl, sig(d, x, y)) - 0.004 * Math.hypot(dx, dy);
            if (sc > best) { best = sc; bx = x; by = y; }
          }
          if (best > 0.45) { vx = 0.6 * vx + 0.4 * (bx - cx); cx = bx; cy = by; lost = 0;
            const now = sig(d, cx, cy); for (let i = 0; i < tmpl.hist.length; i++) tmpl.hist[i] = 0.85 * tmpl.hist[i] + 0.15 * now.hist[i]; }
          else { lost++; cx = Math.min(W - bw / 2, Math.max(bw / 2, cx + vx)); vx *= 0.7; } // joueur caché : on garde sa trajectoire
          out.set(Math.round((tt - a) * 10) / 10, cx);
          setScan(Math.round((++done / total) * 100));
        }
        ref = sig(await grab(t0), px * W, py * H);
      }
      const cwp = (W * CROP_W) / 100;
      const pts = [...out.entries()].sort((p, q) => p[0] - q[0]).map(([tt, x]) => ({ t: tt, pos: Math.min(1, Math.max(0, (x - cwp / 2) / (W - cwp))) }));
      const sm = pts.map((_, i) => { const w = pts.slice(Math.max(0, i - 3), i + 4); return w.reduce((x, y) => x + y.pos, 0) / w.length; });
      const P = pts.map((p, i) => ({ t: p.t, pos: Math.round(sm[i] * 100) / 100 }));
      const keep = new Set([0, P.length - 1]);
      const rdp = (i0: number, i1: number) => { let m = -1, mi = -1; for (let i = i0 + 1; i < i1; i++) { const f = (P[i].t - P[i0].t) / Math.max(0.01, P[i1].t - P[i0].t), dd = Math.abs(P[i].pos - (P[i0].pos + f * (P[i1].pos - P[i0].pos))); if (dd > m) { m = dd; mi = i; } } if (m > 0.06) { keep.add(mi); rdp(i0, mi); rdp(mi, i1); } };
      if (P.length > 2) rdp(0, P.length - 1);
      const k = P.filter((_, i) => keep.has(i)).filter((p, i, arr) => i === 0 || i === arr.length - 1 || p.t - arr[i - 1].t >= 1);
      if (k.length) { setKeys(k); setPos(k[0].pos); s.toast(t('Joueur suivi : vérifie avec l’aperçu, corrige si besoin.')); }
    } catch { s.toast(t('Analyse impossible sur cet appareil : place les points à la main.')); }
    finally { setScan(null); if (video.current) video.current.currentTime = a; }
  };
  // Passages : choisir celui à modifier, en ajouter un (juste après), le déplacer dans l'ordre, le supprimer
  const load = (list: Clip[], j: number) => { setParts(list); setCur(j); setKeys(list[j].keys); setSelKey(null); put(list[j].a, list[j].b, 'm', true); };
  const pickClip = (j: number) => { if (j === cur) return; stop(); haptic(); load(all, j); };
  const add = () => { stop(); haptic(); const room = Math.min(10, MOMENT_TOTAL - total);
    const na = Math.max(0, Math.min(dur - room, b + 2)); const list = [...all.slice(0, cur + 1), { a: na, b: Math.min(dur, na + room), keys: [] }, ...all.slice(cur + 1)]; load(list, cur + 1); };
  const moveClip = (d: -1 | 1) => { const j = cur + d; if (j < 0 || j >= all.length) return; stop(); haptic(); const list = [...all]; [list[cur], list[j]] = [list[j], list[cur]]; setParts(list); setCur(j); };
  // Glisser un bloc de la frise vers la gauche ou la droite : l'ordre change en direct (un simple toucher le sélectionne)
  const dragB = useRef<{ i: number; x0: number; moved: boolean } | null>(null), noClick = useRef(false);
  const [dragI, setDragI] = useState<number | null>(null);
  const blkDown = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => { if (all.length < 2) return; dragB.current = { i, x0: e.clientX, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const blkMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragB.current; if (!d) return;
    if (!d.moved) { if (Math.abs(e.clientX - d.x0) < 8) return; d.moved = true; stop(); haptic(); setDragI(d.i); }
    const blks = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('.clip-blk:not(.add)') ?? [])];
    let j = blks.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right; });
    if (j < 0) j = e.clientX < (blks[0]?.getBoundingClientRect().left ?? 0) ? 0 : blks.length - 1;
    if (j === d.i) return;
    const list = [...all], curClip = all[cur]; const [c] = list.splice(d.i, 1); list.splice(j, 0, c);
    setParts(list); setCur(list.indexOf(curClip)); d.i = j; setDragI(j); haptic();
  };
  const blkUp = () => { if (dragB.current?.moved) noClick.current = true; dragB.current = null; setDragI(null); };
  const removeClip = () => { if (all.length < 2) return; stop(); haptic(); const list = all.filter((_, k) => k !== cur); load(list, Math.min(cur, list.length - 1)); };
  const ticks = Array.from({ length: 10 }, (_, i) => Math.ceil(win / 5) * 5 + i * 5).filter((x) => x <= win + WIN);
  const [stepS, setStepS] = useState(1);
  const nudge = (which: 'a' | 'b', d0: number) => { const d = d0 * stepS; stop(); haptic();
    if (which === 'a') put(Math.min(Math.max(a + d, b - CLIP_MAX), b - CLIP_MIN), b, 'a', true); else put(a, Math.max(Math.min(b + d, a + CLIP_MAX), a + CLIP_MIN), 'b', true); };
  // Édition au doigt (mobile) : vidéo fixe en haut, onglets courts, barre d'actions fixe en bas, cadre à glisser sur la vidéo
  const [tab, setTab] = useState<'pass' | 'crop' | 'fx' | 'sound' | 'info'>('pass');
  const [txtY, setTxtY] = useState<FxText['y']>('mid'), [freeTxt, setFreeTxt] = useState('');
  const addText = (w: string, k: FxText['k']) => { const tt = nowT(); haptic(); setFx({ texts: [...(fx.texts ?? []).filter((x) => Math.abs(x.t - tt) > 0.2), { t: tt, w, k, y: txtY }].sort((x, y) => x.t - y.t).slice(0, 8) }); };
  // Aperçu avec musique : le morceau suit la vidéo (décalé des passages déjà ajoutés), recalé s'il dérive
  // Aperçu : chaque passage, puis son replay au ralenti s'il en a un
  const seq = (): PreviewSeq['list'] => all.flatMap((p, i) => [[p.a, p.b, 1, i], ...(p.replay ? [[Math.max(p.a, p.b - p.replay), p.b, 0.5, i]] : [])] as PreviewSeq['list']);
  const before = (j: number, list = preview.current?.list ?? seq()) => list.slice(0, j).reduce((x, e) => x + (e[1] - e[0]) / e[2], 0);
  useEffect(() => { const el = aud.current, p = preview.current; if (!playing || !music || !el || !p) return;
    const e = p.list[p.i], want = music.start + before(p.i) + Math.max(0, time - e[0]) / e[2]; if (Math.abs(el.currentTime - want) > 0.35) el.currentTime = want; }, [time]); // eslint-disable-line react-hooks/exhaustive-deps
  // Zoom sur l'action visible pendant la lecture (même effet qu'au montage)
  useEffect(() => { const v = video.current; if (!v) return; const c = pe ? all[pe[3]] : fx;
    const z = c.zoom != null && (!pe || pe[2] === 1) && time >= c.a && time <= c.b ? zoomAt(c.zoom, time - c.a) : 1;
    const ox = layout === 'full' ? (shown * (100 - CROP_W) + CROP_W / 2) : 50;
    v.style.transformOrigin = `${ox}% 50%`; v.style.transform = z > 1.001 ? `scale(${z.toFixed(3)})` : ''; }, [time, playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { const v = video.current; if (v) v.style.transform = ''; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [selKey, setSelKey] = useState<number | null>(null);
  useEffect(() => { document.documentElement.classList.add('moment-edit'); return () => document.documentElement.classList.remove('moment-edit', 'crop-edit', 'crop-pick'); }, []);
  const cropping = tab === 'crop' && layout === 'full';
  useEffect(() => { document.documentElement.classList.toggle('crop-edit', cropping); }, [cropping]);
  const nowT = () => Math.round(Math.min(b - a, Math.max(0, (video.current?.currentTime ?? time) - a)) * 10) / 10;
  const upsert = (p: number) => { const tt = nowT(); setKeys((k) => { const near = k.find((x) => Math.abs(x.t - tt) < 0.4); return [...k.filter((x) => x !== near), { t: near?.t ?? tt, pos: p }].sort((x, y) => x.t - y.t); }); setSelKey(null); };
  const drag = useRef<{ w: number; l: number; fw: number; x0: number; moved?: boolean } | null>(null);
  const frameAt = (x: number, d: { w: number; l: number; fw: number }) => { const p = Math.round(Math.min(1, Math.max(0, (x - d.l - d.fw / 2) / (d.w - d.fw))) * 100) / 100; setPos(p); upsert(p); };
  const frameDown = (e: React.PointerEvent) => { e.stopPropagation(); e.preventDefault();
    if (pick) { const r0 = (e.currentTarget as HTMLElement).getBoundingClientRect(); track((e.clientX - r0.left) / r0.width, (e.clientY - r0.top) / r0.height); return; }
    stop(); haptic(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const d = { w: r.width, l: r.left, fw: (r.width * CROP_W) / 100, x0: e.clientX }; drag.current = d; frameAt(e.clientX, d); };
  const frameMove = (e: React.PointerEvent) => { const d = drag.current; if (!d) return; e.stopPropagation(); if (!d.moved && Math.abs(e.clientX - d.x0) < 4) return; d.moved = true; frameAt(e.clientX, d); };
  const frameUp = (e: React.PointerEvent) => { e.stopPropagation(); drag.current = null; };
  const seekIn = (tt: number) => { stop(); const v = video.current; if (v) v.currentTime = a + tt; };
  const scrub = useRef(false);
  const lineAt = (e: React.PointerEvent, final = false) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const tt = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (b - a); show(a + tt, final); };
  const lineTap = (e: React.PointerEvent) => { stop(); scrub.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); lineAt(e, true); setSelKey(null); };
  const create = async () => { stop(); setBusy(true);
    try { const r = await api<{ id: string }>('/moments', { matchVideoId: id, clips: all.map((p) => ({ start: p.a, end: p.b, keys: layout === 'full' ? (p.keys.length ? p.keys : [{ t: 0, pos }]) : undefined,
        texts: p.texts?.length ? p.texts : undefined, replay: p.replay || undefined, zoom: p.zoom ?? undefined,
        ...(scoreMode === 'live' ? { score: scoreOf(p), q: qOf(p) } : {}) })), scoreMode, endCard, layout, pos, title: mTitle, text: mText, inFeed: mFeed, youtube: !init?.id && ytCh.data === true && mYt,
      music: music ? { id: music.tr.id, start: music.start } : undefined, momentId: init?.id });
      s.toast(init?.id ? t('Moment modifié : nouvelle version en préparation…') : t('Moment en préparation…')); if (init?.draftId && s.user) D.deleteDoc(D.doc(D.db, 'momentDrafts', s.user.uid, 'items', init.draftId)).catch(() => {}); if (r?.id) { store.set(`mpend-${id}`, [...store.get<string[]>(`mpend-${id}`, []), r.id]); dispatchEvent(new Event('bh-moment')); } onClose(); }
    catch { s.toast(t('Impossible de créer le Moment')); } finally { setBusy(false); } };
  return (
    <div className="clip-ed">
      {mv.visibility === 'team' && mv.teamIdPrivate ? <NoImageNotice teamId={mv.teamIdPrivate} /> : null}
      {video.current?.parentElement && layout === 'full' && createPortal(<div className="crop-mask" aria-hidden><i style={{ width: `${shown * (100 - CROP_W)}%` }} />
        <b style={{ width: `${CROP_W}%` }} /><i style={{ flex: 1 }} /></div>, video.current.parentElement)}
      {video.current?.parentElement && (() => {
        // Aperçu des effets sur la vidéo : texte en cours (même durée qu'au montage) et étiquette REPLAY pendant le ralenti
        const c = pe ? all[pe[3]] : fx, rel = time - c.a;
        const tx = (!pe || pe[2] === 1) ? (c.texts ?? []).find((x) => rel >= x.t && rel < x.t + TEXT_LEN[x.k]) : undefined;
        const frame = layout === 'full' ? { left: `${shown * (100 - CROP_W)}%`, width: `${CROP_W}%` } : { left: '0%', width: '100%' };
        return createPortal(<div className="fx-live" style={frame} aria-hidden>
          {tx && <div key={`${tx.t}${tx.w}`} className={`fx-t ${tx.k} ${tx.y}`}><span>{tx.w}</span></div>}
          {pe && pe[2] < 1 && <div className="fx-tag"><i />REPLAY</div>}
        </div>, video.current!.parentElement!);
      })()}
      {video.current?.parentElement && cropping && createPortal(<div className="crop-touch" onPointerDown={frameDown} onPointerMove={frameMove} onPointerUp={frameUp} onPointerCancel={frameUp} onClick={(e) => e.stopPropagation()} />, video.current.parentElement)}
      <div className="clip-head"><b><Ico n="bolt" /> {init?.id ? t('Modifier le Moment') : t('Nouveau Moment')} · <span style={{ color: total <= MOMENT_TOTAL ? 'var(--accent)' : 'var(--red)' }}>{total.toFixed(1)}/{MOMENT_TOTAL} s</span></b>
        <button className="btn ghost small" onClick={() => { stop(); onClose(); }}>{t('Annuler')}</button></div>
      {/* Frise du montage : un bloc par passage (largeur = durée, sur 60 s) ; on touche un bloc pour le modifier */}
      <div className="clip-strip" role="tablist" aria-label={t('Passages du Moment')}>
        {all.map((p, i) => (
          <button key={i} role="tab" aria-selected={i === cur} className={`clip-blk${i === cur ? ' on' : ''}${dragI === i ? ' drag' : ''}${pi === i ? ' play' : ''}${okLen(p) ? '' : ' bad'}`}
            style={{ flexGrow: Math.max(0.1, p.b - p.a) }} onPointerDown={blkDown(i)} onPointerMove={blkMove} onPointerUp={blkUp} onPointerCancel={blkUp}
            onClick={() => { if (noClick.current) { noClick.current = false; return; } pickClip(i); }}>
            <b>{i + 1}</b><span>{(p.b - p.a).toFixed(1)} s</span></button>))}
        {canAdd && <button className="clip-blk add" onClick={add} aria-label={t('Ajouter un passage')}><Ico n="plus" /></button>}
        <i className="clip-rest" style={{ flexGrow: Math.max(0, MOMENT_TOTAL - total - (canAdd ? 5 : 0)) }} />
      </div>
      {all.length > 1 && <p className="clip-hint">{t('Touche pour modifier · glisse pour changer l’ordre')}</p>}
      <div className="clip-cur">
        <span>{t('Passage')} {cur + 1}/{all.length} · <b style={{ color: okLen(all[cur]) ? undefined : 'var(--red)' }}>{len.toFixed(1)} s</b></span>
        {all.length > 1 && <span className="hstack" style={{ gap: 2 }}>
          <button className="btn ghost small" disabled={cur === 0} onClick={() => moveClip(-1)} aria-label={t('Placer plus tôt dans le Moment')}>◀</button>
          <button className="btn ghost small" disabled={cur === all.length - 1} onClick={() => moveClip(1)} aria-label={t('Placer plus tard dans le Moment')}>▶</button>
          <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={removeClip}>{t('Supprimer')}</button></span>}
      </div>
      <div className="seg clip-tabs"><button className={tab === 'pass' ? 'on' : ''} onClick={() => setTab('pass')}>{t('Passage')}</button><button className={tab === 'crop' ? 'on' : ''} onClick={() => setTab('crop')}>{t('Cadrage')}</button><button className={tab === 'fx' ? 'on' : ''} onClick={() => setTab('fx')}>{t('Effets')}</button><button className={tab === 'sound' ? 'on' : ''} onClick={() => setTab('sound')}>{t('Son')}</button><button className={tab === 'info' ? 'on' : ''} onClick={() => setTab('info')}>{t('Infos')}</button></div>
      {tab === 'pass' && <>
        {!init && (mv.highlights?.length ?? 0) > 0 && <button className="btn secondary small hl-prop" onClick={() => {
          const prop = proposeMoment(mv.highlights!, 4, MOMENT_TOTAL); if (!prop.length) return; stop(); haptic();
          load(prop.map((p) => ({ a: p.a, b: p.b, keys: [] })), 0); s.toast(t('Moment proposé : {n} passages. Retouche-les si besoin.', { n: prop.length })); }}>
          ✨ {t('Proposer un Moment')} <span className="muted">· {t('{n} moments forts', { n: mv.highlights!.length })}</span></button>}
        <div className="clip-track" onPointerMove={(e) => move(e)} onPointerUp={(e) => move(e, true)} onPointerCancel={(e) => move(e, true)}>
          {ticks.map((x) => <div key={x} className={`clip-tick${x % 10 ? ' minor' : ''}`} style={{ left: pct(x) }}>{x % 10 === 0 && <span>{fmt(x)}</span>}</div>)}
          <div className="clip-sel" style={{ left: pct(a), width: `${((b - a) / WIN) * 100}%` }} onPointerDown={down('m')}>
            <div className="clip-h l" onPointerDown={down('a')} aria-label={t('Début')} />
            <div className="clip-h r" onPointerDown={down('b')} aria-label={t('Fin')} />
          </div>
          {time >= win && time <= win + WIN && <div className="clip-now" style={{ left: pct(time) }} />}
        </div>
        <div className="clip-fine">
          <div><span className="muted">{t('Début')}</span><div className="hstack"><button className="btn ghost small" onClick={() => nudge('a', -1)} aria-label={t('Début − 1 s')}>−{stepS === 1 ? '1' : '0,1'}</button><b>{fmtP(a)}</b><button className="btn ghost small" onClick={() => nudge('a', 1)} aria-label={t('Début + 1 s')}>+{stepS === 1 ? '1' : '0,1'}</button></div></div>
          <div><span className="muted">{t('Fin')}</span><div className="hstack"><button className="btn ghost small" onClick={() => nudge('b', -1)} aria-label={t('Fin − 1 s')}>−{stepS === 1 ? '1' : '0,1'}</button><b>{fmtP(b)}</b><button className="btn ghost small" onClick={() => nudge('b', 1)} aria-label={t('Fin + 1 s')}>+{stepS === 1 ? '1' : '0,1'}</button></div></div>
        </div>
        <div className="hstack" style={{ justifyContent: 'center', gap: 6, marginTop: 6, fontSize: 13 }}><span className="muted">{t('Pas des boutons')}</span>
          <div className="seg" style={{ width: 150 }}><button className={stepS === 1 ? 'on' : ''} onClick={() => setStepS(1)}>1 s</button><button className={stepS !== 1 ? 'on' : ''} onClick={() => setStepS(0.1)}>0,1 s</button></div></div>
        <div className="hstack" style={{ gap: 8, marginTop: 8 }}>
          <button className="btn ghost small" style={{ flex: 1 }} onClick={() => { stop(); const c = video.current?.currentTime ?? time; const l = Math.max(CLIP_MIN, len || 10); const na = Math.max(0, Math.min(dur - l, c)); put(na, Math.min(dur, na + l), 'm', true); }}>{t('Partir d\'ici')}</button>
        </div>
      </>}
      {tab === 'crop' && <>
        <div className="seg"><button className={layout === 'full' ? 'on' : ''} onClick={() => setLayout('full')}>{t('Portrait')}</button><button className={layout !== 'full' ? 'on' : ''} onClick={() => setLayout('fit')}>{t('Paysage')}</button></div>
        {layout === 'full' && <>
          <p className="hint" style={{ margin: '8px 0 0' }}>{t('Glisse le doigt sur la frise pour choisir l’instant, puis touche la vidéo là où est l’action : un point est posé. Le cadre glisse de point en point.')}</p>
          <div className="key-line" onPointerDown={lineTap} onPointerMove={(e) => scrub.current && lineAt(e)} onPointerUp={() => { scrub.current = false; }} onPointerCancel={() => { scrub.current = false; }}>
            <div className="ph" style={{ left: `${Math.min(100, Math.max(0, ((time - a) / Math.max(0.1, b - a)) * 100))}%` }} />
            {keys.map((k) => <button key={k.t} className={`kd${selKey === k.t ? ' on' : ''}`} style={{ left: `${(k.t / Math.max(0.1, b - a)) * 100}%` }} aria-label={t('Point de cadrage')}
              onPointerDown={(e) => { e.stopPropagation(); haptic(); seekIn(k.t); setSelKey(k.t); setPos(k.pos); }} />)}
          </div>
          <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn ghost small" onClick={() => { haptic(); upsert(shown); }}><Ico n="plus" />{t('Point ici')}</button>
            <button className={`btn small${pick ? ' secondary' : ''}`} disabled={scan != null} onClick={() => { stop(); setPick((p) => !p); }}><Ico n="user" />{pick ? t('Touche le joueur sur la vidéo…') : t('Suivre un joueur')}</button>
            <button className="btn small" disabled={scan != null} onClick={follow}><Ico n="bolt" />{scan != null ? t('Analyse… {n} %', { n: scan }) : t('Suivre l’action')}</button>
            {selKey != null && <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={() => { setKeys((k) => k.filter((x) => x.t !== selKey)); setSelKey(null); }}>{t('Supprimer ce point')}</button>}
            {keys.length > 0 && selKey == null && <button className="btn ghost small" onClick={() => setKeys([])}>{t('Effacer les points')}</button>}
          </div>
        </>}
      </>}
      {tab === 'fx' && <>
        <div className="fx-sec"><b>{t('Textes')}</b><span className="muted">{t('Place la vidéo à l’instant voulu puis touche un mot')}</span></div>
        <div className="key-line" onPointerDown={lineTap} onPointerMove={(e) => scrub.current && lineAt(e)} onPointerUp={() => { scrub.current = false; }} onPointerCancel={() => { scrub.current = false; }}>
          <div className="ph" style={{ left: `${Math.min(100, Math.max(0, ((time - a) / Math.max(0.1, b - a)) * 100))}%` }} />
          {(fx.texts ?? []).map((x) => <button key={x.t} className="kd txt" style={{ left: `${(x.t / Math.max(0.1, b - a)) * 100}%` }} aria-label={x.w}
            onPointerDown={(e) => { e.stopPropagation(); haptic(); seekIn(x.t); }}>T</button>)}
        </div>
        <div className="seg fx-pos">{([['top', 'Haut'], ['mid', 'Milieu'], ['low', 'Bas']] as const).map(([k, l]) => <button key={k} className={txtY === k ? 'on' : ''} onClick={() => setTxtY(k)}>{t(l)}</button>)}</div>
        <div className="fx-words">{WORDS.map((w) => <button key={w} className="fx-word" disabled={(fx.texts?.length ?? 0) >= 8} onClick={() => addText(w, 'hit')}>{w}</button>)}</div>
        <div className="hstack" style={{ gap: 8, marginTop: 8 }}>
          <input className="field" style={{ flex: 1, margin: 0 }} value={freeTxt} maxLength={60} onChange={(e) => setFreeTxt(e.target.value)} placeholder={t('Texte libre — ex. : quelle passe de Hugo !')} aria-label={t('Texte libre')} />
          <button className="btn small" disabled={!freeTxt.trim() || (fx.texts?.length ?? 0) >= 8} onClick={() => { addText(freeTxt.trim(), 'free'); setFreeTxt(''); }}>{t('Ajouter')}</button>
        </div>
        {(fx.texts?.length ?? 0) > 0 && <div className="clip-parts">{fx.texts!.map((x) => (
          <div key={x.t} className="clip-part"><button className="grow fx-item" onClick={() => seekIn(x.t)}>{fmtP(x.t)} · <b>{x.w}</b> · {t(x.y === 'top' ? 'Haut' : x.y === 'low' ? 'Bas' : 'Milieu')}</button>
            <button className="btn ghost small" aria-label={t('Retirer')} onClick={() => setFx({ texts: fx.texts!.filter((y) => y !== x) })}>✕</button></div>))}</div>}
        <div className="fx-sec mt"><b>{t('Replay au ralenti')}</b><span className="muted">{t('Les dernières secondes du passage rejouées au ralenti')}</span></div>
        <div className="seg">{[0, 2, 3].map((n) => <button key={n} className={(fx.replay ?? 0) === n ? 'on' : ''} disabled={n > 0 && total - clipDur(fx) + clipDur({ ...fx, replay: n }) > MOMENT_TOTAL}
          onClick={() => { haptic(); setFx({ replay: n }); }}>{n ? t('{n} s', { n }) : t('Non')}</button>)}</div>
        <div className="fx-sec mt"><b>{t('Zoom sur l’action')}</b><span className="muted">{fx.zoom != null ? t('Zoom à {t}', { t: fmtP(fx.zoom) }) : t('Place la vidéo sur le tir puis touche « Zoomer ici »')}</span></div>
        <div className="hstack" style={{ gap: 8 }}>
          <button className="btn small" onClick={() => { haptic(); setFx({ zoom: nowT() }); }}><Ico n="plus" />{t('Zoomer ici')}</button>
          {fx.zoom != null && <><button className="btn ghost small" onClick={() => seekIn(Math.max(0, fx.zoom! - 1))}>{t('Voir')}</button>
            <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={() => setFx({ zoom: null })}>{t('Retirer le zoom')}</button></>}
        </div>
      </>}
      {tab === 'sound' && <MusicTab music={music} setMusic={setMusic} audio={audio} total={total} stopPreview={stop} />}
      {tab === 'info' && <>
        <input className="field" value={mTitle} maxLength={80} onChange={(e) => setMTitle(e.target.value)} placeholder={t('Titre (facultatif) — ex. : le panier de la victoire')} aria-label={t('Titre')} />
        <textarea className="field mt" rows={3} value={mText} maxLength={500} onChange={(e) => setMText(e.target.value)} placeholder={t('Description (facultatif)')} aria-label={t('Description')} />
        <label className="check mt"><input type="checkbox" checked={mFeed} onChange={(e) => setMFeed(e.target.checked)} />{t('Publier dans le fil BeHoop')}</label>
        {!init?.id && ytCh.data === true && <label className="check mt"><input type="checkbox" checked={mYt} onChange={(e) => setMYt(e.target.checked)} />{t('Publier aussi sur la chaîne YouTube BeHoop')}</label>}
        <div className="fx-sec mt"><b>{t('Score affiché')}</b><span className="muted">{t('Bandeau en haut de la vidéo')}</span></div>
        <div className="seg">{([['final', 'Score final'], ['live', 'Au moment'], ['none', 'Aucun']] as const).map(([k, l]) => <button key={k} className={scoreMode === k ? 'on' : ''} onClick={() => setScoreMode(k)}>{t(l)}</button>)}</div>
        {scoreMode === 'live' && <>
          <p className="muted" style={{ margin: '6px 0', fontSize: 12 }}>{t('Score proposé : celui du début du quart. Corrige-le si besoin.')}</p>
          {stg && <div className="score-head"><span>{stg.home.name}</span><span>{stg.away.name}</span></div>}
          <div className="clip-parts">{all.map((p, i) => { const [sh, sa] = scoreOf(p), q = qOf(p);
            const put2 = (k: 0 | 1, v: string) => { const n = Math.max(0, Math.min(300, Math.round(Number(v) || 0))); const sc: [number, number] = k === 0 ? [n, sa] : [sh, n];
              if (i === cur) setFx({ score: sc }); else setParts((ps) => ps.map((x, j) => (j === i ? { ...x, score: sc } : x))); };
            return <div key={i} className="clip-part score-row"><span>{t('Passage')} {i + 1}{q >= 1 && q <= 4 ? ` · Q${q}` : ''}</span>
              <span className="hstack" style={{ gap: 6 }}><input className="field sc" inputMode="numeric" value={sh} aria-label={stg?.home.name ?? t('Équipe à domicile')} onChange={(e) => put2(0, e.target.value)} />
                <b>–</b><input className="field sc" inputMode="numeric" value={sa} aria-label={stg?.away.name ?? t('Équipe visiteuse')} onChange={(e) => put2(1, e.target.value)} /></span></div>; })}</div>
        </>}
        <label className="check mt"><input type="checkbox" checked={endCard} onChange={(e) => setEndCard(e.target.checked)} />{t('Carte de fin (score final, logos, behoop.be)')}</label>
      </>}
      <div className="clip-bar">
        <button className="btn secondary" onClick={() => { haptic(); if (playing) { stop(); return; } const v = video.current!; const list = seq(), start = Math.max(0, list.findIndex((e) => e[3] === cur)); // aperçu du montage complet, depuis le passage en cours
          preview.current = { list, i: start }; v.currentTime = list[start][0]; v.playbackRate = 1; setPlaying(true);
          if (music) { const el = audio(); v.muted = true; muted.current = true; if (el.src !== music.tr.audio) el.src = music.tr.audio; el.currentTime = music.start + before(start, list); el.play().catch(() => {}); }
          v.play().catch(() => setPlaying(false)); }}>
          <Ico n={playing ? 'pause' : 'play'} />{playing ? t('Pause') : t('Aperçu')}</button>
        <button className="btn" disabled={!ok || busy} onClick={create}>{init?.id ? t('Enregistrer') : t('Créer')}{all.length > 1 ? ` (${all.length})` : ''}</button>
      </div>
    </div>
  );
}

export interface Track { id: string; title: string; artist: string; duration: number; audio: string; image: string | null; license: string; url: string }
const MOODS: [string, string][] = [['energie', 'Énergique'], ['hiphop', 'Hip-hop'], ['electro', 'Électro'], ['rock', 'Rock'], ['epique', 'Épique'], ['chill', 'Chill']];
/** Onglet « Son » : catalogue de musique libre (mis à jour tout seul chaque semaine), écoute, point de départ dans le morceau */
export function MusicTab({ music, setMusic, audio, total, stopPreview }: { music: { tr: Track; start: number } | null; setMusic: (m: { tr: Track; start: number } | null) => void;
  audio: () => HTMLAudioElement; total: number; stopPreview: () => void }) {
  const s = useSession();
  const [mood, setMood] = useState('energie');
  const list = useAsync(() => api<{ available: boolean; tracks: Track[]; error?: boolean }>('/music', { mood }), [mood]);
  const [on, setOn] = useState<string | null>(null);
  const listen = (tr: Track, from = 0) => { stopPreview(); const el = audio();
    if (on === tr.id && from === 0) { el.pause(); setOn(null); return; }
    if (el.src !== tr.audio) el.src = tr.audio; el.currentTime = from; el.onended = () => setOn(null); el.play().then(() => setOn(tr.id)).catch(() => setOn(null)); };
  useEffect(() => () => { audio().pause(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const max = music ? Math.max(0, Math.floor(music.tr.duration - total)) : 0;
  return <>
    {music ? <div className="mus-sel">
      <div className="grow"><b>♪ {music.tr.title}</b><div className="sub">{music.tr.artist} · {t('remplace le son du match')}</div></div>
      <button className="btn ghost small" aria-label={t('Retirer la musique')} onClick={() => { audio().pause(); setOn(null); setMusic(null); }}>✕</button>
    </div> : <p className="hint" style={{ margin: '4px 0 8px' }}>{t('Son du match. Choisis une musique libre de droits pour la remplacer (l’artiste est cité automatiquement).')}</p>}
    {music && max > 0 && <div className="mus-start">
      <span className="muted">{t('Départ dans le morceau')} <b>{fmt(music.start)}</b></span>
      <input type="range" min={0} max={max} step={1} value={Math.min(max, music.start)} aria-label={t('Départ dans le morceau')}
        onChange={(e) => setMusic({ ...music, start: Number(e.target.value) })} onPointerUp={() => listen(music.tr, music.start)} />
    </div>}
    <div className="mus-moods">{MOODS.map(([k, label]) => <button key={k} className={`chip${mood === k ? ' on' : ''}`} onClick={() => setMood(k)}>{t(label)}</button>)}</div>
    {list.loading ? <Skeleton h={56} n={4} /> : !list.data?.available ? <p className="hint">{s.isAdmin ? t('Catalogue à activer : Modération › YouTube › Musique (Client ID Jamendo).') : t('Catalogue de musique bientôt disponible.')}</p>
      : !list.data.tracks.length ? <p className="hint">{t('Aucun morceau pour le moment, réessaie plus tard.')}</p>
      : <div className="mus-list">{list.data.tracks.map((tr) => (
        <div key={tr.id} className={`mus-row${music?.tr.id === tr.id ? ' on' : ''}`}>
          <button className="mus-play" aria-label={on === tr.id ? t('Pause') : t('Écouter')} onClick={() => { haptic(); listen(tr); }}
            style={tr.image ? { backgroundImage: `url(${tr.image})` } : undefined}><Ico n={on === tr.id ? 'pause' : 'play'} /></button>
          <div className="grow ellipsis"><b>{tr.title}</b><div className="sub ellipsis">{tr.artist} · {fmt(tr.duration)}</div></div>
          <button className={`btn small${music?.tr.id === tr.id ? '' : ' ghost'}`} disabled={tr.duration < total} onClick={() => { haptic(); setMusic({ tr, start: 0 }); }}>
            {music?.tr.id === tr.id ? '✓' : t('Choisir')}</button>
        </div>))}</div>}
    <p className="hint" style={{ fontSize: 12 }}>{t('Musique libre de droits (Creative Commons) via Jamendo.')}</p>
  </>;
}

function MomentPlayer({ id, vid, mv, youth }: { id: string; vid: string; mv: MatchVideo; youth: boolean }) {
  const s = useSession();
  const m = useAsync(async () => { const x = await D.getDoc(D.doc(D.db, 'moments', id)); return x.exists() ? ({ id, ...x.data() } as Moment) : null; }, [id]);
  // Suivi en direct de la publication YouTube (Short)
  const [live, setLive] = useState<Moment | null>(null);
  useEffect(() => D.watchDoc<Omit<Moment, 'id'>>(`moments/${id}`, (x) => x && setLive({ id, ...x } as Moment)), [id]);
  const [yt, setYt] = useState(qs().get('pub') === '1');
  const [ed, setEd] = useState(false);
  const ytOn = useAsync(() => ytStatus().catch(() => null), []);
  if (!m.data) return <Skeleton h={400} n={1} />;
  const mo = live ?? m.data;
  const canPublish = mo.authorUid === s.user?.uid || mv.authorUid === s.user?.uid || s.isAdmin;
  if (m.data.status !== 'ready' || !m.data.r2Key) return <Empty ill="bolt" title={t('Moment en préparation')} />;
  const url = mediaUrl(m.data.r2Key);
  return (
    <div className="center">
      <video src={url} controls playsInline style={{ maxHeight: '70dvh', borderRadius: 16, background: '#000', maxWidth: '100%' }} controlsList={m.data.authorUid === s.user?.uid ? undefined : 'nodownload'} />
      {mo.music && <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>♪ {t('Musique')} : <a href={mo.music.url} target="_blank" rel="noreferrer">{mo.music.title} — {mo.music.artist}</a> ({mo.music.license})</p>}
      <div className="hstack mt" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button className="btn secondary" onClick={() => shareLink(mo.title || mv.title, momentShareUrl(id), s.toast)}><Ico n="external" />{t('Partager le lien')}</button>
      </div>
      {canPublish && mo.r2Key && <div className="mt" style={{ maxWidth: 360, margin: '12px auto 0' }}><SaveToPhotos url={url} name={`${(mo.title || mv.title).replace(/[^\w\- ]+/g, '').trim().slice(0, 50) || 'moment'}.mp4`} /></div>}
      {youth && <p className="muted" style={{ fontSize: 14 }}><Ico n="lock" style={{ marginRight: 4 }} />{t('Moment d\'une équipe Jeunes : seuls les membres du club peuvent l\'ouvrir.')}</p>}
      {ytOn.data?.behoop ? <div style={{ maxWidth: 420, margin: '0 auto' }}><BehoopYt id={vid} mv={mv} youth={youth} moment={mo} /></div>
        : canPublish && !ytOn.loading && <button className="btn secondary mt" onClick={() => setYt(true)}><Ico n="video" />{mo.youtube?.status === 'done' ? t('Publié sur YouTube (Short)') : t('Publier sur YouTube (Short)')}</button>}
      {canPublish && <div className="hstack mt" style={{ gap: 8, justifyContent: 'center' }}>
        <button className="btn ghost small" onClick={() => { location.hash = `/video/${vid}?edit=${id}`; }}>{t('Modifier la vidéo')}</button>
        <button className="btn ghost small" onClick={() => setEd(true)}>{t('Renommer')}</button>
        <FeedToggle on={mo.inFeed !== false} body={{ momentId: id }} />
        <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={async () => { if (!confirm(t('Supprimer ce Moment ?'))) return;
          try { await api('/moment/delete', { momentId: id }); s.toast(t('Moment supprimé')); location.hash = `/video/${vid}`; } catch { s.toast(t('Action impossible. Réessaie.')); } }}>{t('Supprimer')}</button></div>}
      {ed && <EditSheet title={t('Modifier le Moment')} onClose={() => setEd(false)}
        fields={[{ key: 'title', label: t('Titre'), value: mo.title ?? '', max: 80 }, { key: 'text', label: t('Description'), value: mo.text ?? '', max: 500, multiline: true }]}
        onSave={async (x) => { try { await api('/moment/update', { momentId: id, ...x }); s.toast(t('Modifié')); } catch { s.toast(t('Action impossible. Réessaie.')); } }} />}
      {yt && canPublish && <MomentYtSheet vid={vid} mv={mv} moment={mo} youth={youth} onClose={() => setYt(false)} />}
    </div>
  );
}

/** Moments en préparation (créés depuis cet appareil) : avancement en direct, comme pour les vidéos de match */
function MomentsPending({ id }: { id: string }) {
  const [ids, setIds] = useState<string[]>(() => store.get<string[]>(`mpend-${id}`, []));
  useEffect(() => { const f = () => setIds(store.get<string[]>(`mpend-${id}`, [])); addEventListener('bh-moment', f); return () => removeEventListener('bh-moment', f); }, [id]);
  const done = (mid: string) => { const n = store.get<string[]>(`mpend-${id}`, []).filter((x) => x !== mid); store.set(`mpend-${id}`, n); setIds(n); };
  return <>{ids.map((mid) => <MomentProgress key={mid} vid={id} mid={mid} onGone={() => done(mid)} />)}</>;
}
function MomentProgress({ vid, mid, onGone }: { vid: string; mid: string; onGone: () => void }) {
  const [m, setM] = useState<{ status: string; progress?: number; step?: string } | null>(null);
  useEffect(() => D.watchDoc<{ status: string; progress?: number; step?: string }>(`moments/${mid}`, (x) => { if (!x) onGone(); else setM(x); }), [mid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return null;
  if (m.status === 'ready') return <div className="banner mt"><Ico n="checkCircle" /><div style={{ flex: 1 }}><b>{t('Moment prêt')}</b> · <a href={`#/video/${vid}/m-${mid}`} onClick={onGone}>{t('Voir')}</a></div><button className="btn ghost small" onClick={onGone} aria-label={t('Fermer')}>✕</button></div>;
  if (m.status === 'error') return <div className="banner mt"><Ico n="alert" /><div style={{ flex: 1 }}>{t('Le montage du Moment a échoué.')}</div><button className="btn ghost small" onClick={onGone} aria-label={t('Fermer')}>✕</button></div>;
  const pc = m.progress ?? (m.status === 'queued' ? 0 : 5);
  return <div className="banner mt"><Ico n="bolt" /><div style={{ flex: 1 }}><b>{t('Moment en préparation : {n} %', { n: pc })}</b>
    <div className="muted" style={{ fontSize: 13 }}>{m.status === 'queued' ? t('En attente du serveur…') : t(m.step ?? 'Préparation')} · {t('tu peux fermer l’appli')}</div>
    <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${pc}%` }} /></div></div></div>;
}

/** « Créer plusieurs Moments » : une ligne de temps collée (tableur) ou tapée = un Moment, en image entière (recadrable ensuite avec Modifier) */
function BulkMoments({ id, dur, onClose }: { id: string; dur: number; onClose: () => void }) {
  const s = useSession();
  const [txt, setTxt] = useState(''), [off, setOff] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<number | null>(null);
  // Photo d'un tableau de temps : lue par l'IA ; si elle contient plusieurs matchs, on choisit celui de cette vidéo
  const [reading, setReading] = useState(false), [matches, setMatches] = useState<ImportMatch[] | null>(null);
  const useMatch = (m: { rows: { name: string; clips: string[] }[] }) => { haptic(); setTxt(m.rows.map((r) => [r.name, ...r.clips].join('\t')).join('\n')); setOff(new Set()); setMatches(null); };
  // Import : un tableur est lu sur l'appareil (sans IA) ; une photo ou un PDF est lu par l'IA puis effacé
  const readFile = async (f: File | undefined) => {
    if (!f) return; setReading(true); setMatches(null);
    try {
      const pl = await toPayload(f);
      let found: ImportMatch[];
      if (pl.kind === 'text') found = matchesFromTable(pl.data);
      else found = (await api<{ matches: ImportMatch[] }>('/moments/ocr', { matchVideoId: id, kind: pl.kind, type: pl.type, data: pl.data })).matches;
      if (!found.length) s.toast(t('Aucun temps trouvé dans ce fichier.'));
      else if (found.length === 1) useMatch(found[0]); else setMatches(found);
    } catch (e) {
      s.toast(e instanceof FileError && e.message === 'size' ? t('Fichier trop lourd : 10 Mo au maximum.') : e instanceof FileError ? t('Format non pris en charge : choisis une photo, un PDF ou un fichier Excel.') : /Limite du jour/.test(String(e)) ? t('Limite du jour atteinte : réessaie demain.') : t('Lecture impossible : réessaie avec une photo plus nette, bien de face, ou un autre fichier.'));
    } finally { setReading(false); }
  };
  const { rows, ignored } = parseMomentImport(txt, dur);
  const valid = rows.filter((r) => !r.errors.length && !off.has(r.line));
  const pick = valid.slice(0, IMPORT_MAX), over = valid.length > IMPORT_MAX;
  const title = (r: (typeof rows)[number], i: number) => r.title || t('Moment {n}', { n: i + 1 });
  // Par défaut : les Moments vont dans « Moments à préparer » (dans le compte, sur tous les appareils), à retoucher puis créer un par un
  const prepare = async () => {
    if (!s.user) return; setDone(0);
    try {
      for (const [i, r] of pick.entries()) {
        await D.setDoc(D.doc(D.collection(D.db, 'momentDrafts', s.user.uid, 'items')), { matchVideoId: id, title: title(r, i), clips: r.clips, order: Date.now() + i, createdAt: Date.now() });
        setDone(i + 1);
      }
      s.toast(tn(pick.length, '{n} Moment à préparer', '{n} Moments à préparer')); onClose();
    } catch { s.toast(t('Action impossible. Réessaie.')); setDone(null); }
  };
  // Option rapide : tout créer tout de suite, en image entière avec le son du match
  const ytCh = useAsync(() => ytStatus().then((x) => !!x.behoop).catch(() => false), []);
  const [yt, setYt] = useState(true);
  const createAll = async () => {
    setDone(0); let ok = 0; const ids: string[] = [];
    for (const [i, r] of pick.entries()) {
      try { const x = await api<{ id: string }>('/moments', { matchVideoId: id, clips: r.clips, layout: 'fit', pos: 0.5, scoreMode: 'final', endCard: true, inFeed: true, youtube: ytCh.data === true && yt, title: title(r, i), text: '' });
        if (x?.id) ids.push(x.id); ok++; } catch { /* on continue avec les suivants */ }
      setDone(i + 1);
    }
    if (ids.length) { store.set(`mpend-${id}`, [...store.get<string[]>(`mpend-${id}`, []), ...ids]); dispatchEvent(new Event('bh-moment')); }
    s.toast(ok === pick.length ? tn(ok, '{n} Moment en préparation…', '{n} Moments en préparation…') : t('Moments en préparation : {n} sur {m}. Les autres n’ont pas pu être créés.', { n: ok, m: pick.length }));
    onClose();
  };
  const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
  return (
    <Sheet title={t('Créer plusieurs Moments')} onClose={() => done == null && onClose()}>
      <p className="muted" style={{ marginTop: 0 }}>{t('Une ligne par Moment : un titre, puis les passages (début-fin). Les temps sont ceux de cette vidéo.')}</p>
      <label className={`btn secondary${reading || done != null ? ' disabled' : ''}`} style={{ marginBottom: 10 }}>
        <Ico n="folder" />{reading ? t('Lecture…') : t('Importer')}
        <input type="file" accept="image/*,.pdf,application/pdf,.xlsx,.xlsm,.ods,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet" hidden
          disabled={reading || done != null} onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {matches && <div className="group mt" style={{ marginBottom: 10 }}>
        <div className="row"><div className="grow"><b>{t('Quel match correspond à cette vidéo ?')}</b><div className="sub">{tn(matches.length, '{n} match trouvé', '{n} matchs trouvés')}</div></div></div>
        {matches.map((m, i) => <button key={i} className="row" onClick={() => useMatch(m)}><span className="grow"><b>{m.name || t('Match {n}', { n: i + 1 })}</b>
          <span className="sub" style={{ display: 'block' }}>{tn(m.rows.length, '{n} ligne', '{n} lignes')} · {tn(m.rows.reduce((x, r) => x + r.clips.length, 0), '{n} passage', '{n} passages')}</span></span><span className="chev">›</span></button>)}
      </div>}
      <textarea className="field" rows={6} value={txt} onChange={(e) => { setTxt(e.target.value); setOff(new Set()); }} disabled={done != null}
        placeholder={"Marco   44'12-44'25   38'41-38'58\nÉquipe   29'30-29'38"} aria-label={t('Temps des passages')} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 14 }} />
      <p className="muted" style={{ fontSize: 13 }}>{t('Importe une photo, un PDF ou un fichier Excel, ou colle tes temps ici. Un fichier Excel est lu sur ton appareil ; une photo ou un PDF est lu par l’IA puis effacé. Vérifie toujours les temps.')}</p>
      {rows.length > 0 && <>
        <div className="group-title mt">{tn(pick.length, '{n} Moment', '{n} Moments')}{ignored ? ` · ${tn(ignored, '{n} ligne ignorée', '{n} lignes ignorées')}` : ''}</div>
        <div className="group">{rows.map((r) => {
          const bad = r.errors.length > 0, on = !bad && !off.has(r.line);
          return <label key={r.line} className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow"><b>{r.title || t('Sans titre')}</b>
              <div className="sub">{r.clips.map((c) => `${mmss(c.start)}–${mmss(c.end)}`).join(' · ')}{!bad && ` · ${r.clips.reduce((x, c) => x + c.end - c.start, 0)} s`}</div>
              {r.errors.map((e, k) => <div key={k} className="sub" style={{ color: 'var(--red)' }}><Ico n="alert" size={14} style={{ marginRight: 4 }} />{t(e.k, e.p)}</div>)}</div>
            <input type="checkbox" checked={on} disabled={bad || done != null} aria-label={r.title || t('Sans titre')}
              onChange={(e) => setOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(r.line); else n.add(r.line); return n; })} />
          </label>; })}</div>
        {over && <p className="muted" style={{ color: 'var(--orange)' }}>{t('{n} Moments au maximum par import : les suivants sont laissés de côté.', { n: IMPORT_MAX })}</p>}
      </>}
      <button className="btn mt" disabled={!pick.length || done != null} onClick={prepare}>
        {done != null ? t('{i}/{n}…', { i: done, n: pick.length }) : !pick.length ? t('Préparer') : tn(pick.length, 'Préparer {n} Moment', 'Préparer {n} Moments')}</button>
      <p className="muted" style={{ fontSize: 13, textAlign: 'center' }}>{t('Chaque Moment s’ouvre avec ses passages déjà placés : tu recadres, ajoutes texte ou musique, puis tu crées.')}</p>
      {pick.length > 0 && done == null && ytCh.data === true && <label className="check" style={{ justifyContent: 'center' }}><input type="checkbox" checked={yt} onChange={(e) => setYt(e.target.checked)} />{t('Publier aussi sur la chaîne YouTube BeHoop')}</label>}
      {pick.length > 0 && done == null && <button className="btn ghost small" style={{ display: 'block', margin: '0 auto' }} onClick={createAll}>{t('Tout créer directement (image entière, son du match)')}</button>}
    </Sheet>
  );
}

/** Moments à préparer pour cette vidéo (temps importés, gardés dans le compte) : un toucher ouvre l'éditeur avec les passages placés */
interface Draft { id: string; matchVideoId: string; title: string; clips: { start: number; end: number }[]; order: number }
function MomentDrafts({ id, onOpen }: { id: string; onOpen: (d: Draft) => void }) {
  const s = useSession(); const [list, setList] = useState<Draft[]>([]);
  useEffect(() => { if (!s.user) return;
    return D.onSnapshot(D.query(D.collection(D.db, 'momentDrafts', s.user.uid, 'items'), D.where('matchVideoId', '==', id)),
      (q) => setList(q.docs.map((x) => ({ id: x.id, ...x.data() }) as Draft).sort((a, b) => a.order - b.order)), () => setList([])); }, [id, s.user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length || !s.user) return null;
  const drop = (d: Draft) => { haptic(); D.deleteDoc(D.doc(D.db, 'momentDrafts', s.user!.uid, 'items', d.id)).catch(() => s.toast(t('Action impossible. Réessaie.'))); };
  return <>
    <div className="group-title mt">{t('Moments à préparer')} · {list.length}</div>
    <div className="group drafts">{list.map((d) => (
      <div key={d.id} className="row">
        <button className="grow" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => onOpen(d)}>
          <b>{d.title}</b><div className="sub">{tn(d.clips.length, '{n} passage', '{n} passages')} · {Math.round(d.clips.reduce((x, c) => x + c.end - c.start, 0))} s</div></button>
        <button className="btn secondary small" onClick={() => onOpen(d)}>{t('Préparer')}</button>
        <button className="icon-btn" aria-label={t('Retirer')} onClick={() => drop(d)}><Ico n="close" size={18} /></button>
      </div>))}</div>
  </>;
}

/** Interrupteur de l'auteur : les autres membres peuvent-ils créer leurs propres Moments à partir de ce montage ? */
function MomentsOpen({ id, open, youth, onChange }: { id: string; open: boolean; youth: boolean; onChange: (v: boolean) => void }) {
  const s = useSession(); const [busy, setBusy] = useState(false);
  const set = async (v: boolean) => { setBusy(true); onChange(v);
    try { await api('/video/moments-open', { matchVideoId: id, open: v }); s.toast(v ? t('Les autres peuvent créer leurs Moments') : t('Toi seul peux créer des Moments')); }
    catch { onChange(!v); s.toast(t('Action impossible. Réessaie.')); } finally { setBusy(false); } };
  return (
    <div className="group mt"><label className="row">
      <div className="grow"><b>{youth ? t('Les membres de l’équipe peuvent créer leurs Moments') : t('Les autres peuvent créer leurs Moments')}</b>
        <div className="sub">{t('Chacun crée ses propres extraits à partir de ton montage. Les Moments déjà créés restent en ligne.')}</div></div>
      <input type="checkbox" className="switch" checked={open} disabled={busy} onChange={(e) => set(e.target.checked)} />
    </label></div>
  );
}

/** Dans le fil BeHoop ou pas (modifiable à tout moment par l'auteur) */
function FeedToggle({ on: on0, body }: { on: boolean; body: Record<string, string> }) {
  const s = useSession(); const [on, setOn] = useState(on0), [busy, setBusy] = useState(false);
  return <button className="btn ghost small" disabled={busy} onClick={async () => { setBusy(true);
    try { await api('/feed-visibility', { ...body, show: !on }); setOn(!on); s.toast(!on ? t('Publié dans le fil BeHoop') : t('Retiré du fil (toujours accessible par sa page et ses liens)')); } catch { s.toast(t('Action impossible. Réessaie.')); } finally { setBusy(false); } }}>
    {on ? t('Retirer du fil') : t('Publier dans le fil')}</button>;
}

/** Publication d'un Moment sur YouTube : vertical et court, il devient un Short */
function MomentYtSheet({ vid, mv, moment, youth, onClose }: { vid: string; mv: MatchVideo; moment: Moment; youth: boolean; onClose: () => void }) {
  const [ok, setOk] = useState(!youth);
  const desc = `${mv.title}\n${t('Moment réalisé avec BeHoop')} : ${location.origin}/app/#/video/${vid}/m-${moment.id}\n#Shorts`;
  return (
    <Sheet title={t('Publier sur YouTube (Short)')} onClose={onClose}>
      <div className="form">
        <p className="hint" style={{ margin: 0 }}>{t('Le Moment est vertical et court : YouTube le publie en Short.')}</p>
        {youth && <label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />{t('J’ai l’accord des parents des joueurs filmés pour publier cette vidéo sur YouTube.')}</label>}
        <YtPublish id={vid} mv={mv} youth={youth} parentsOk={ok} desc={desc} moment={moment} />
      </div>
    </Sheet>
  );
}

/** Liste des Moments du match + vote « Action du match » (un vote par compte, 48 h). */
function Moments({ id, mv }: { id: string; mv: MatchVideo }) {
  const s = useSession();
  const list = useAsync(async () => {
    const q = await D.getDocs(D.query(D.collection(D.db, 'moments'), D.where('matchVideoId', '==', id), D.where('status', '==', 'ready')));
    const votes = await D.getDocs(D.collection(D.db, 'momentVotes', id, 'votes')).catch(() => null);
    const count: Record<string, number> = {}; let mine = '';
    votes?.forEach((v) => { const m = v.data().momentId; count[m] = (count[m] ?? 0) + 1; if (v.id === s.user?.uid) mine = m; });
    return { moments: q.docs.map((d) => ({ id: d.id, ...d.data() }) as Moment), count, mine };
  }, [id]);
  if (!list.data?.moments.length) return null;
  const open = (mv.voteUntil?.toMillis() ?? 0) > Date.now();
  const top = Object.entries(list.data.count).sort((a, b) => b[1] - a[1])[0];
  const vote = async (mid: string) => {
    if (!s.requireAuth()) return;
    await D.setDoc(D.doc(D.db, 'momentVotes', id, 'votes', s.user!.uid), { momentId: mid, uid: s.user!.uid, at: D.serverTimestamp() }); haptic(); list.reload();
  };
  return (
    <>
      <div className="group-title mt">{t('Moments')} {open ? `· ${t('vote pour l’Action du match')}` : top ? <>· <Ico n="trophy" /> {t('Action du match')}</> : ''}</div>
      <div className="group">{list.data.moments.map((m, i) => (
        <div key={m.id} className="row">
          {m.posterKey && <img className="mo-thumb" src={mediaUrl(m.posterKey)} alt="" loading="lazy" />}
          <a className="grow" href={`#/video/${id}/m-${m.id}`} style={{ color: 'inherit' }}>{top?.[0] === m.id && !open && <Ico n="trophy" style={{ marginRight: 4, color: 'var(--accent)' }} />}{m.title || t('Moment {n}', { n: i + 1 })}
            <div className="sub">{(m.clips?.length ?? 1) > 1 ? `${t('{n} passages', { n: m.clips!.length })} · ` : ''}{Math.round(m.duration ?? m.end - m.start)} s · {t('{n} vote(s)', { n: list.data!.count[m.id] ?? 0 })}</div></a>
          {open && <button className={`btn small${list.data!.mine === m.id ? '' : ' secondary'}`} onClick={() => vote(m.id)}>{list.data!.mine === m.id ? <><Ico n="check" />{t('Mon vote')}</> : t('Voter')}</button>}
        </div>))}</div>
      <p className="group-foot">{t('On vote pour une action, jamais pour un joueur.')}</p>
    </>
  );
}


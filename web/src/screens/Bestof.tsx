// Best-of : 2 à 10 de ses Moments enchaînés en une seule vidéo verticale (vague BeHoop entre chacun, carte de fin « Best-of »).
// #/bestof/nouveau : choix et ordre des Moments, titre, musique ; #/bestof/{id} : avancement du montage puis lecture.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { api, ensureMediaCookie, mediaUrl } from '../lib/api';
import { Screen, Empty, Skeleton, ErrorBox, useAsync } from '../ui/kit';
import { EditSheet } from '../ui/EditSheet';
import { Ico } from '../ui/icons';
import { t, tn } from '../lib/i18n';
import { haptic } from '../lib/util';
import { teamIndex, teamLabel } from '../lib/data';
import { BESTOF_MIN, BESTOF_MAX, BESTOF_SECONDS, bestofVisibility, type BestofVis } from '../../../shared/bestof';
import { MusicTab, SaveToPhotos, BehoopYt, type Track } from './Watch';
import { ytStatus } from '../ui/YtBehoop';

interface Source { id: string; matchVideoId: string; title: string; posterKey: string | null; net: number; visibility: 'public' | 'team'; teamIdPrivate: number | null; at: number }
export interface Bestof { id: string; authorUid: string; authorName?: string; title: string; text?: string; status: 'draft' | 'queued' | 'running' | 'ready' | 'error'; kind?: 'studio'; studio?: { items: unknown[]; format?: 'v' | 'h' }; dirty?: boolean; progress?: number; step?: string;
  r2Key?: string; posterKey?: string; duration?: number; momentIds: string[]; items?: { momentId: string; matchVideoId: string; title: string }[];
  visibility: BestofVis['visibility']; teamIdPrivate: number | null; inFeed?: boolean; music?: { title: string; artist: string; license: string; url: string } | null; createdAt?: { toMillis(): number } }

const END = 2.5;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
/** Nom de l'équipe d'un best-of « équipe » (pour dire qui le verra) */
const useTeamName = (id: number | null) => useAsync(async () => {
  if (!id) return '';
  const e = (await teamIndex()).get(id);
  return e ? `${e.club.short || e.club.name} · ${teamLabel(e.team)}` : '';
}, [id]);

export default function BestofPage({ id }: { id: string }) {
  return id === 'nouveau' ? <Maker /> : <Viewer id={id} />;
}

function Maker() {
  const s = useSession();
  const src = useAsync(async () => { await ensureMediaCookie().catch(() => {}); return api<Source[]>('/bestof/sources', {}); }, []);
  const [sel, setSel] = useState<string[]>([]);
  const [title, setTitle] = useState(''), [text, setText] = useState('');
  const [inFeed, setInFeed] = useState(true);
  const [music, setMusic] = useState<{ tr: Track; start: number } | null>(null);
  const [musicOpen, setMusicOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audio = () => (audioRef.current ??= new Audio());
  useEffect(() => () => { audioRef.current?.pause(); }, []);
  const byId = useMemo(() => new Map((src.data ?? []).map((x) => [x.id, x])), [src.data]);
  const chosen = sel.map((x) => byId.get(x)).filter((x): x is Source => !!x);
  const total = chosen.reduce((a, x) => a + x.net, 0) + (chosen.length ? END : 0);
  const vis = bestofVisibility(chosen);
  const team = useTeamName(vis.visibility === 'team' ? vis.teamIdPrivate : null);
  const tooLong = total > BESTOF_SECONDS + 0.5;
  const ok = chosen.length >= BESTOF_MIN && chosen.length <= BESTOF_MAX && !tooLong && !busy;
  const toggle = (x: Source) => { haptic(); setSel((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : l.length >= BESTOF_MAX ? l : [...l, x.id])); };
  const move = (i: number, d: -1 | 1) => setSel((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const create = async () => {
    if (!ok) return;
    setBusy(true); audioRef.current?.pause();
    try {
      const r = await api<{ id: string }>('/bestof', { momentIds: sel, title: title.trim(), text: text.trim(), inFeed, music: music ? { id: music.tr.id, start: music.start } : null });
      dispatchEvent(new Event('behoop:lib-changed'));
      location.hash = `/bestof/${r.id}`;
    } catch (e) { s.toast((e as Error)?.message && !/^\d/.test((e as Error).message) ? (e as Error).message : t('Action impossible. Réessaie.')); setBusy(false); }
  };
  const visText = vis.visibility === 'public' ? t('Visible par tous les comptes BeHoop, comme tes Moments publics.')
    : vis.visibility === 'team' ? t('Visible seulement par les membres du club de l’équipe {e}.', { e: team.data || t('de ces Moments') })
      : t('Visible par toi seul : ces Moments viennent de plusieurs équipes privées.');
  return (
    <Screen title={t('Nouveau best-of')} back="#/vestiaire" narrow>
      <section className="bo-hero">
        <span className="bo-hero-ic" aria-hidden><Ico n="sparkles" /></span>
        <div><b>{t('Enchaîne tes meilleurs Moments')}</b>
          <p>{t('Choisis de {a} à {b} Moments. Ils se suivent dans l’ordre choisi, avec la vague BeHoop entre chacun.', { a: BESTOF_MIN, b: BESTOF_MAX })}</p></div>
      </section>
      {src.error && <ErrorBox msg={src.error} retry={src.reload} />}
      {src.loading && !src.data ? <Skeleton h={180} n={2} /> : !(src.data ?? []).length ? (
        <Empty ill="bolt" title={t('Pas encore de Moment')} text={t('Crée des Moments à partir de tes vidéos Alley-oop, puis reviens ici pour les enchaîner.')} action={<a className="btn" href="#/vestiaire">{t('Mes créations')}</a>} />
      ) : <>
        <div className="group-title">{t('Tes Moments')} <span className="muted">· {tn(sel.length, '{n} choisi', '{n} choisis')}</span></div>
        <div className="bo-grid">
          {(src.data ?? []).map((x) => { const n = sel.indexOf(x.id);
            return (
              <button key={x.id} type="button" className={`bo-pick${n >= 0 ? ' on' : ''}`} onClick={() => toggle(x)} aria-pressed={n >= 0}
                disabled={n < 0 && sel.length >= BESTOF_MAX}>
                <span className="bo-pic" style={x.posterKey ? { backgroundImage: `url(${mediaUrl(x.posterKey)})` } : undefined}>
                  <span className="bo-num" aria-hidden>{n >= 0 ? n + 1 : ''}</span>
                  {x.visibility === 'team' && <span className="bo-lock" aria-label={t('Équipe')}><Ico n="lock" /></span>}
                  <span className="bo-dur">{fmt(x.net)}</span>
                </span>
                <span className="ellipsis bo-ti">{x.title}</span>
              </button>);
          })}
        </div>
        {chosen.length > 0 && <>
          <div className="group-title mt">{t('Ordre')}</div>
          <div className="group">
            {chosen.map((x, i) => (
              <div key={x.id} className="row bo-row">
                <span className="bo-idx">{i + 1}</span>
                <div className="grow ellipsis">{x.title}<div className="sub">{fmt(x.net)}</div></div>
                <button className="icon-btn" aria-label={t('Monter')} disabled={i === 0} onClick={() => move(i, -1)}><Ico n="chevLeft" style={{ transform: 'rotate(90deg)' }} /></button>
                <button className="icon-btn" aria-label={t('Descendre')} disabled={i === chosen.length - 1} onClick={() => move(i, 1)}><Ico n="chevRight" style={{ transform: 'rotate(90deg)' }} /></button>
                <button className="icon-btn" aria-label={t('Retirer')} onClick={() => toggle(x)}><Ico n="close" /></button>
              </div>))}
          </div>
        </>}
        <div className={`bo-sum${tooLong ? ' bad' : ''}`}>
          <div><Ico n="clock" /> <b>{fmt(total)}</b> <span className="muted">/ {fmt(BESTOF_SECONDS)} {t('max')}</span></div>
          {chosen.length > 0 && <div className={`bo-vis ${vis.visibility}`}><Ico n={vis.visibility === 'public' ? 'globe' : 'lock'} />{visText}</div>}
          {tooLong && <div className="bo-warn">{t('Trop long : retire un Moment ou choisis des Moments plus courts.')}</div>}
        </div>
        <div className="form mt">
          <label>{t('Titre')}<input className="field" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('Ex. Notre saison 2026')} /></label>
          <label>{t('Description (facultatif)')}<textarea className="field" maxLength={500} rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
        </div>
        <div className="group mt">
          <button className="row" onClick={() => setMusicOpen((x) => !x)}>
            <Ico n="volume" /><div className="grow">{t('Musique')}<div className="sub">{music ? `${music.tr.title} · ${music.tr.artist}` : t('Le son de chaque Moment est gardé')}</div></div>
            <span className="chev">{musicOpen ? '–' : '+'}</span></button>
        </div>
        {musicOpen && <div className="mt"><MusicTab music={music} setMusic={setMusic} audio={audio} total={total} stopPreview={() => {}} /></div>}
        {vis.visibility !== 'private' && <div className="group mt"><label className="row">
          <div className="grow">{t('Publier dans Highlights')}<div className="sub">{t('Sinon, il reste dans Mes créations et par son lien.')}</div></div>
          <input type="checkbox" className="switch" checked={inFeed} onChange={(e) => setInFeed(e.target.checked)} /></label></div>}
        <button className="btn volt block mt" disabled={!ok} onClick={create}><Ico n="sparkles" />{busy ? t('Envoi…') : chosen.length < BESTOF_MIN ? t('Choisis au moins {n} Moments', { n: BESTOF_MIN }) : t('Créer le best-of')}</button>
        <p className="hint" style={{ textAlign: 'center' }}>{t('Le montage se fait sur nos serveurs : tu peux fermer l’appli, on te prévient quand il est prêt.')}</p>
      </>}
    </Screen>
  );
}

function Viewer({ id }: { id: string }) {
  const s = useSession();
  const [b, setB] = useState<Bestof | null | undefined>(undefined);
  const [cookie, setCookie] = useState(false);
  useEffect(() => { ensureMediaCookie().catch(() => {}).finally(() => setCookie(true)); }, []);
  useEffect(() => (/^[a-f0-9]{16}$/.test(id) ? D.watchDoc<Omit<Bestof, 'id'>>(`bestofs/${id}`, (x) => setB(x ? ({ id, ...x } as Bestof) : null)) : (setB(null), undefined)), [id]);
  const team = useTeamName(b?.visibility === 'team' ? b.teamIdPrivate : null);
  const [ed, setEd] = useState(false);
  const [feed, setFeed] = useState<boolean | null>(null);
  const ytOn = useAsync(() => ytStatus().then((x) => !!x.behoop).catch(() => false), []);
  if (b === undefined) return <Screen title={t('Best-of')} back="#/vestiaire"><Skeleton h={400} n={1} /></Screen>;
  if (b === null) return <Screen title={t('Best-of')} back="#/vestiaire"><Empty ill="bolt" title={t('Best-of introuvable')} text={t('Il a peut-être été supprimé, ou tu n’y as pas accès.')} /></Screen>;
  const mine = b.authorUid === s.user?.uid || s.isAdmin;
  const del = async () => {
    if (!confirm(b.kind === 'studio' ? t('Supprimer ce montage ?') : t('Supprimer ce best-of ?'))) return;
    try { await api('/bestof/delete', { bestofId: id }); dispatchEvent(new Event('behoop:lib-changed')); s.toast(b.kind === 'studio' ? t('Montage supprimé') : t('Best-of supprimé')); location.hash = '/vestiaire'; }
    catch { s.toast(t('Action impossible. Réessaie.')); }
  };
  const onFeed = feed ?? b.inFeed !== false;
  const studio = b.kind === 'studio', label = studio ? t('Montage') : t('Best-of');
  return (
    <Screen title={b.title || label} back="#/vestiaire" narrow>
      {b.status === 'draft' && !b.r2Key ? <a className="banner" href={`#/studio/${id}`} style={{ color: 'inherit', textDecoration: 'none' }}><Ico n="edit" /><div style={{ flex: 1 }}><b>{t('Brouillon')}</b>
        <div className="muted" style={{ fontSize: 13 }}>{t('Pas encore de vidéo : continue le montage dans le Studio.')}</div></div><Ico n="chevRight" /></a>
      : (b.status !== 'ready' && !(b.status === 'error' && b.r2Key)) || !b.r2Key ? (
        b.status === 'error' ? <div className="banner"><Ico n="alert" /><div style={{ flex: 1 }}>{studio ? t('Le montage a échoué. Vérifie tes éléments dans le Studio et relance.') : t('Le montage du best-of a échoué.')}</div></div>
          : <div className="banner"><Ico n="sparkles" /><div style={{ flex: 1 }}><b>{studio ? t('Montage en préparation : {n} %', { n: b.progress ?? 0 }) : t('Best-of en préparation : {n} %', { n: b.progress ?? 0 })}</b>
            <div className="muted" style={{ fontSize: 13 }}>{b.status === 'queued' ? t('En attente du serveur…') : t(b.step ?? 'Préparation')} · {t('tu peux fermer l’appli')}</div>
            <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${b.progress ?? 0}%` }} /></div></div></div>
      ) : (
        <div className="center">
          {cookie && <video src={mediaUrl(b.r2Key)} poster={b.posterKey ? mediaUrl(b.posterKey) : undefined} controls playsInline
            style={{ maxHeight: '70dvh', borderRadius: 16, background: '#000', maxWidth: '100%' }} controlsList={mine ? undefined : 'nodownload'} />}
          {b.music && <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>♪ {t('Musique')} : <a href={b.music.url} target="_blank" rel="noreferrer">{b.music.title} — {b.music.artist}</a> ({b.music.license})</p>}
        </div>
      )}
      <div className="bo-meta">
        <span className="bo-kicker"><Ico n={studio ? 'film' : 'sparkles'} />{label} · {studio ? tn(b.studio?.items?.length ?? 0, '{n} élément', '{n} éléments') : tn(b.momentIds?.length ?? 0, '{n} Moment', '{n} Moments')}{b.duration ? ` · ${fmt(b.duration)}` : ''}</span>
        {b.text && <p>{b.text}</p>}
        <p className="muted" style={{ fontSize: 14 }}><Ico n={b.visibility === 'public' ? 'globe' : 'lock'} style={{ marginRight: 4 }} />
          {b.visibility === 'public' ? t('Visible par tous les comptes BeHoop.') : b.visibility === 'team' ? t('Visible seulement par les membres du club de l’équipe {e}.', { e: team.data || '' }) : (studio ? (b.status === 'draft' && !b.r2Key ? t('Brouillon : visible par toi seul.') : t('Visible par toi seul : ce montage mélange des sources de plusieurs équipes privées.')) : t('Visible par toi seul : ces Moments viennent de plusieurs équipes privées.'))}</p>
      </div>
      {mine && b.status === 'ready' && b.r2Key && <div className="mt" style={{ maxWidth: 360, margin: '12px auto 0' }}><SaveToPhotos simple url={mediaUrl(b.r2Key)} name={`${(b.title || label).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim().slice(0, 50) || 'montage'}.mp4`} /></div>}
      {/* YouTube BeHoop : l'auteur propose (un responsable valide pour une équipe Jeunes) ; jamais un montage « visible par toi seul » */}
      {b.status === 'ready' && b.r2Key && ytOn.data && b.visibility !== 'private' && <div style={{ maxWidth: 420, margin: '0 auto' }}>
        <BehoopYt id={id} mv={{ title: b.title || label, authorUid: b.authorUid }} youth={b.visibility === 'team'} bestof={{ text: b.text, vertical: b.studio?.format !== 'h', team: b.visibility === 'team' }} /></div>}
      {mine && studio && b.r2Key && <a className="btn volt block mt" href={`#/studio/${id}`}><Ico n="film" />{b.dirty ? t('Reprendre le montage (modifications pas encore dans la vidéo)') : t('Modifier le montage')}</a>}
      {mine && <div className="hstack mt" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        {b.status === 'ready' && b.visibility !== 'private' && <button className="btn secondary" onClick={async () => {
          const url = `${location.origin}/app/#/bestof/${id}`;
          try { if (navigator.share) { await navigator.share({ title: b.title || label, url }); return; } } catch { return; }
          await navigator.clipboard?.writeText(url).then(() => s.toast(t('Lien copié.'))).catch(() => {}); }}><Ico n="external" />{t('Partager le lien')}</button>}
        <button className="btn ghost small" onClick={() => setEd(true)}>{t('Renommer')}</button>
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

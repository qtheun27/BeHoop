// Studio BeHoop : montage libre en story-board. On ajoute des blocs (passage d'un match, Moment, photo, écran de texte),
// on choisit la transition entre chacun et un bruitage au début de chacun, une musique, puis le montage se fait sur nos serveurs.
// #/studio : nouveau montage ; #/studio/{id} : montage enregistré (brouillon ou vidéo à mettre à jour).
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { loadIndex, type Club } from '../lib/data';
import * as D from '../lib/db';
import { api, ensureMediaCookie, mediaUrl } from '../lib/api';
import { Screen, Sheet, Skeleton, ErrorBox, useAsync } from '../ui/kit';
import { EndLogo } from '../ui/EndLogo';
import { Ico } from '../ui/icons';
import { t, tn } from '../lib/i18n';
import { haptic } from '../lib/util';
import { compressImage } from '../lib/media';
import { uploadSmall, uploadFile, keepAwake } from '../lib/upload';
import { followAction, trackPlayer, keyPos, type Key } from '../lib/autoframe';
import { thumbKey } from '../../../shared/library';
import { MusicTab, type Track } from './Watch';
import { SFX, TRANSITIONS, TEXT_STYLES, TEXT_BGS, PHOTO_MOVES, STUDIO_SECONDS, STUDIO_MAX_ITEMS, CLIP_MIN, CLIP_MAX, CARD_MIN, CARD_MAX, VID_MAX_BYTES, FX_WORDS, timeline, parseTime, fmtTime,
  type Block, type BClip, type BVid, type ClipText, type BText, type Studio as StudioData, type TrId, type SfxId, type TextStyle, type TextBg, type PhotoMove, type StudioEnd } from '../../../shared/studio';
const ImportSheet = lazy(() => import('./StudioImport'));
const Preview = lazy(() => import('./StudioPreview'));

export interface SrcVideo { id: string; title: string; date: string; poster: string | null; master: string; /** lumière et couleurs déjà réglées */ look?: boolean; duration: number; home: string; away: string; team?: number | null; teams?: number[]; chapters: { title: string; start: number; end: number }[] }
export interface SrcMoment { id: string; matchVideoId: string; title: string; poster: string | null; key: string; net: number }
interface Sources { videos: SrcVideo[]; moments: SrcMoment[]; photos: { key: string; at: number }[] }
type Item = Block & { u: string };
interface Draft extends Omit<StudioData, 'items'> { items: Item[] }
interface Meta { status: string; r2Key?: string; dirty?: boolean; inFeed?: boolean; progress?: number; purgedKeys?: string[] }

const uid = () => Math.random().toString(36).slice(2, 10);
const dur = (x: number) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
const secs = (x: number) => `${Number.isInteger(Math.round(x * 10) / 10) ? Math.round(x) : (Math.round(x * 10) / 10).toString().replace('.', ',')} s`;
const sfxUrl = (id: string) => `${import.meta.env.BASE_URL}sfx/${id}.m4a`;
const sfxLabel = (id?: string | null) => (id ? t(SFX.find((x) => x.id === id)?.label ?? '') : '');
const trLabel = (id?: TrId) => t(TRANSITIONS.find((x) => x.id === (id ?? 'cut'))?.label ?? 'Coupe nette');
export const vName = (v?: SrcVideo) => (v ? (v.home && v.away ? `${v.home} – ${v.away}` : v.title || t('Match')) : t('Vidéo supprimée'));
const strip = (d: Draft): StudioData => ({ ...d, items: d.items.map(({ u: _u, ...b }) => b as Block) });
const EMPTY: Draft = { title: '', text: '', format: 'v', items: [], music: null, matchSound: true, endCard: true };

/** Lecture d'un bruitage (un seul à la fois) */
let sfxAudio: HTMLAudioElement | null = null;
const playSfx = (id: string) => { try { sfxAudio?.pause(); sfxAudio = new Audio(sfxUrl(id)); sfxAudio.play().catch(() => {}); } catch { /* pas de son */ } };

export default function StudioPage({ id }: { id?: string }) {
  const s = useSession();
  const src = useAsync(async () => { await ensureMediaCookie().catch(() => {}); return api<Sources>('/studio/sources', {}); }, []);
  const [sid, setSid] = useState<string | null>(id && /^[a-f0-9]{16}$/.test(id) ? id : null);
  const [st, setSt] = useState<Draft>(EMPTY);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loaded, setLoaded] = useState(!sid);
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [busy, setBusy] = useState(false);
  const [inFeed, setInFeed] = useState(true);
  // Feuilles ouvertes
  const [add, setAdd] = useState(false);
  const [pick, setPick] = useState<'clip' | 'moment' | 'photo' | 'device' | 'text' | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [trAt, setTrAt] = useState<number | null>(null), [endOpen, setEndOpen] = useState(false);
  const [rep, setRep] = useState<number | null>(null); // bloc « À compléter » en cours de remplacement
  const [imp, setImp] = useState(false), [prev, setPrev] = useState(false), [dupBusy, setDupBusy] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [track, setTrack] = useState<{ tr: Track; start: number } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audio = () => (audioRef.current ??= new Audio());
  useEffect(() => () => { audioRef.current?.pause(); sfxAudio?.pause(); }, []);

  // Montage enregistré : story-board chargé une fois ; avancement suivi en direct
  useEffect(() => {
    if (!sid || loaded) return;
    D.getDoc(D.doc(D.db, 'bestofs', sid)).then((x) => {
      const d = x.data() as { kind?: string; studio?: StudioData; inFeed?: boolean } | undefined;
      if (!x.exists() || d?.kind !== 'studio' || !d.studio) { setMissing(true); return; }
      setSt({ ...EMPTY, ...d.studio, items: (d.studio.items ?? []).map((b) => ({ ...b, u: uid() }) as Item) });
      setInFeed(d.inFeed !== false);
    }).catch(() => setMissing(true)).finally(() => setLoaded(true));
  }, [sid, loaded]);
  useEffect(() => (sid ? D.watchDoc<Meta>(`bestofs/${sid}`, (x) => setMeta(x ?? null)) : undefined), [sid]);
  const locked = meta?.status === 'queued' || meta?.status === 'running';

  // Enregistrement automatique (brouillon) peu après chaque modification
  const first = useRef(true), pending = useRef<Promise<string | null> | null>(null), timer = useRef<number>();
  const sidRef = useRef(sid); sidRef.current = sid ?? sidRef.current;
  const save = async (d: Draft): Promise<string | null> => {
    setSaving('saving');
    // Premier enregistrement encore en cours : on attend son numéro (sinon deux brouillons seraient créés)
    if (!sidRef.current && pending.current) await pending.current.catch(() => null);
    try {
      const r = await api<{ id: string }>('/studio/save', { id: sidRef.current, studio: { ...strip(d), wave: waveOf(d) } });
      sidRef.current = r.id;
      // Pas de changement d'adresse ici : l'appli recrée l'écran quand l'adresse change (le brouillon reste dans le Vestiaire)
      if (!sid) { setSid(r.id); dispatchEvent(new Event('behoop:lib-changed')); }
      setSaving('saved'); return r.id;
    } catch (e) { setSaving('error'); s.toast(msg(e)); return null; }
  };
  useEffect(() => {
    if (!loaded) return;
    if (first.current) { first.current = false; return; }
    if (locked || (!sid && !st.items.length)) return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { pending.current = save(st); }, 900);
    return () => clearTimeout(timer.current);
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps

  const moments = useMemo(() => new Map((src.data?.moments ?? []).map((m) => [m.id, m])), [src.data]);
  const videos = useMemo(() => new Map((src.data?.videos ?? []).map((v) => [v.id, v])), [src.data]);
  const tl = timeline(st.items, (m) => moments.get(m)?.net ?? 4, st.endCard !== false);
  const tooLong = tl.total > STUDIO_SECONDS + 0.5;
  // Vague aux couleurs du club du montage, d'office tant qu'aucune couleur n'a été choisie (« BeHoop » = choix gardé)
  const idx = useAsync(() => loadIndex(), []);
  const myTeams = [...s.privateTeams, ...s.followedTeams];
  const clubOf = (items: Block[]) => montageClub(items, src.data, idx.data?.clubs, s.followedClubs, myTeams);
  const autoClub = clubOf(st.items);
  /** Couleurs de la vague en vigueur : celles choisies, sinon celles du club du montage (BeHoop si aucun club trouvé) */
  const waveOf = (d: Draft) => (d.wave !== undefined ? d.wave : (() => { const c = clubOf(d.items); return c ? clubWave(c) : undefined; })());
  const upd = (f: (d: Draft) => Draft) => { if (!locked) setSt(f); };
  const setItem = (i: number, b: Item) => upd((d) => ({ ...d, items: d.items.map((x, j) => (j === i ? b : x)) }));
  const addItems = (bs: Block[]) => {
    haptic();
    const at = rep; setRep(null);
    upd((d) => {
      const nw = bs.map((b) => ({ tr: 'fade' as TrId, ...b, u: uid() }) as Item);
      // Remplacement d'un « À compléter » : les nouveaux blocs prennent sa place (et gardent sa transition)
      if (at != null && d.items[at]) { const tr = d.items[at].tr; if (tr) nw[nw.length - 1].tr = tr; return { ...d, items: [...d.items.slice(0, at), ...nw, ...d.items.slice(at + 1)].slice(0, STUDIO_MAX_ITEMS) }; }
      return { ...d, items: [...d.items, ...nw].slice(0, STUDIO_MAX_ITEMS) };
    });
  };
  const duplicate = async () => {
    if (dupBusy) return; setDupBusy(true);
    try {
      await pending.current;
      const r = await api<{ id: string }>('/studio/save', { studio: { ...strip(st), wave: waveOf(st), title: `${st.title || t('Montage')} (${t('copie')})`.slice(0, 80) } });
      dispatchEvent(new Event('behoop:lib-changed')); s.toast(t('Copie créée : tu peux la modifier.'));
      location.hash = `/studio/${r.id}`;
    } catch (e) { s.toast(msg(e)); } finally { setDupBusy(false); }
  };
  const move = (i: number, k: -1 | 1) => upd((d) => { const n = [...d.items], j = i + k; if (j < 0 || j >= n.length) return d; [n[i], n[j]] = [n[j], n[i]]; return { ...d, items: n }; });
  const remove = (i: number) => upd((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }));
  const dup = (i: number) => upd((d) => ({ ...d, items: [...d.items.slice(0, i + 1), { ...d.items[i], u: uid() }, ...d.items.slice(i + 1)].slice(0, STUDIO_MAX_ITEMS) }));

  const render = async () => {
    if (busy) return;
    setBusy(true); clearTimeout(timer.current); audioRef.current?.pause();
    try {
      await pending.current;
      const rid = await save(st); if (!rid) { setBusy(false); return; }
      await api('/studio/render', { id: rid, inFeed });
      dispatchEvent(new Event('behoop:lib-changed'));
      location.hash = `/bestof/${rid}`;
    } catch (e) { s.toast(msg(e)); setBusy(false); }
  };

  if (missing) return <Screen title={t('Studio')} back="#/vestiaire" narrow><ErrorBox msg={t('Montage introuvable.')} /></Screen>;
  if (!loaded) return <Screen title={t('Studio')} back="#/vestiaire" narrow><Skeleton h={300} n={1} /></Screen>;
  const purged = new Set(meta?.purgedKeys ?? []);
  const isGone = (b: Block) => (b.k === 'photo' || b.k === 'vid') && purged.has(b.key);
  const notes = st.items.filter((x) => x.k === 'note').length, gone = st.items.filter(isGone).length;
  const hasMedia = st.items.some((x) => x.k !== 'text' && x.k !== 'note');
  const dev = (x: Block) => (x.k === 'photo' || x.k === 'vid') && x.key.startsWith('clips/');
  const onlyDevice = st.items.some(dev) && !st.items.some((x) => x.k === 'clip' || x.k === 'moment' || (x.k === 'photo' && !dev(x)));
  const canRender = hasMedia && !notes && !gone && !tooLong && !busy && !locked;
  return (
    <Screen title={st.title || t('Nouveau montage')} back="#/vestiaire" narrow
      right={<span className={`st-saved ${saving}`}>{saving === 'saving' ? t('Enregistrement…') : saving === 'saved' ? t('Enregistré') : saving === 'error' ? t('Non enregistré') : ''}</span>}>
      {locked && <a className="banner" href={`#/bestof/${sid}`}><Ico n="hourglass" /><div style={{ flex: 1 }}><b>{t('Montage en cours : {n} %', { n: meta?.progress ?? 0 })}</b>
        <div className="muted" style={{ fontSize: 13 }}>{t('Tu pourras le modifier quand il sera prêt.')}</div></div><Ico n="chevRight" /></a>}
      {meta?.r2Key && !locked && <a className="st-current" href={`#/bestof/${sid}`}><Ico n="play" />{meta.dirty ? t('Modifications pas encore dans la vidéo : mets-la à jour en bas de page.') : t('Voir la vidéo montée')}<Ico n="chevRight" /></a>}
      {src.error && <ErrorBox msg={src.error} retry={src.reload} />}
      <div className="st-form">
        <label>{t('Titre')}<input className="field" maxLength={80} value={st.title} disabled={locked} placeholder={t('Ex. Ils ont mérité leur place')}
          onChange={(e) => upd((d) => ({ ...d, title: e.target.value }))} /></label>
      </div>
      <div className="seg mt" role="tablist" aria-label={t('Format')}>
        {([['v', t('Vertical'), t('Réseaux, Shorts')], ['h', t('Horizontal'), t('YouTube, TV')]] as const).map(([k, a, b]) => (
          <button key={k} role="tab" aria-selected={st.format === k} className={st.format === k ? 'on' : ''} disabled={locked} onClick={() => upd((d) => ({ ...d, format: k }))}>
            <span className={`st-fmt ${k}`} aria-hidden />{a}<small className="st-fmt-sub">{b}</small></button>))}
      </div>

      <div className="group-title mt">{t('Story-board')} <span className="muted">· {dur(tl.total)} / {dur(STUDIO_SECONDS)} max</span></div>
      {!st.items.length ? (
        <div className="st-empty"><Ico n="film" /><b>{t('Ton montage commence ici')}</b>
          <p>{t('Ajoute des passages de tes matchs, des Moments, des photos et des écrans de texte. Tu choisis ensuite les transitions et les bruitages.')}</p></div>
      ) : (
        <div className={`st-board${locked ? ' locked' : ''}`}>
          {st.items.map((b, i) => (
            <Fragment key={b.u}>
              <BlockRow b={b} i={i} n={st.items.length} start={tl.starts[i]} videos={videos} moments={moments} gone={isGone(b)}
                open={() => setEdit(i)} up={() => move(i, -1)} down={() => move(i, 1)} />
              {(i < st.items.length - 1 || st.endCard !== false) && (
                <button className="st-tr" onClick={() => setTrAt(i)} disabled={locked}><span className="st-tr-line" aria-hidden /><span className="st-tr-chip"><Ico n="transition" />{trLabel(b.tr)}</span><span className="st-tr-line" aria-hidden /></button>)}
            </Fragment>))}
          {st.endCard !== false && <button className="st-block st-endc" disabled={locked} onClick={() => setEndOpen(true)}><span className="st-thumb st-thumb-end" aria-hidden><Ico n="sparkles" /></span>
            <div className="grow"><b>{t('Carte de fin BeHoop')}</b><div className="sub ellipsis">{(st.end?.t ?? st.title) || t('Logo seul')} · {secs(2.5)}</div></div><span className="chev">›</span></button>}
        </div>
      )}
      <div className="st-actions mt">
        {st.items.length < STUDIO_MAX_ITEMS && <button className="btn secondary" disabled={locked} onClick={() => { setRep(null); setAdd(true); }}><Ico n="plus" />{t('Ajouter')}</button>}
        <button className="btn secondary" disabled={!st.items.length} onClick={() => { audioRef.current?.pause(); setPrev(true); }}><Ico n="play" />{t('Aperçu')}</button>
      </div>
      <div className="st-links">
        <button className="btn ghost small" disabled={locked} onClick={() => setImp(true)}><Ico n="folder" />{t('Importer un plan (Excel)')}</button>
        {sid && <button className="btn ghost small" disabled={dupBusy} onClick={duplicate}><Ico n="copy" />{t('Dupliquer ce montage')}</button>}
      </div>

      <div className="group mt">
        <button className="row" onClick={() => setMusicOpen(true)} disabled={locked}>
          <Ico n="music" /><div className="grow">{t('Musique')}<div className="sub">{st.music ? [st.music.title, st.music.artist].filter(Boolean).join(' · ') || t('Morceau choisi') : t('Aucune : le son des vidéos est gardé')}</div></div><span className="chev">›</span></button>
        {st.music && <label className="row"><div className="grow">{t('Garder le son des vidéos')}<div className="sub">{t('Baissé sous la musique')}</div></div>
          <input type="checkbox" className="switch" checked={st.matchSound !== false} disabled={locked} onChange={(e) => upd((d) => ({ ...d, matchSound: e.target.checked }))} /></label>}
        <label className="row"><div className="grow">{t('Carte de fin BeHoop')}<div className="sub">{t('Ton texte et le logo, 2,5 s')}</div></div>
          <input type="checkbox" className="switch" checked={st.endCard !== false} disabled={locked} onChange={(e) => upd((d) => ({ ...d, endCard: e.target.checked }))} /></label>
        <label className="row"><div className="grow">{t('Publier dans Highlights')}<div className="sub">{t('Sinon, il reste dans Mes créations et par son lien.')}</div></div>
          <input type="checkbox" className="switch" checked={inFeed} disabled={locked} onChange={(e) => setInFeed(e.target.checked)} /></label>
      </div>
      <div className={`bo-sum${tooLong ? ' bad' : ''}`}>
        <div><Ico n="clock" /> <b>{dur(tl.total)}</b> <span className="muted">/ {dur(STUDIO_SECONDS)} {t('max')}</span></div>
        <div className="bo-vis team"><Ico n="lock" />{onlyDevice ? t('Qui le verra : toi seul (le montage ne contient que des fichiers de ton appareil). Ajoute un passage de match ou un Moment pour le partager avec son équipe.')
          : t('Qui le verra : comme la source la plus privée du montage (une équipe Jeunes : seulement les membres du club).')}</div>
        {tooLong && <div className="bo-warn">{t('Trop long : retire un élément ou raccourcis des passages.')}</div>}
      </div>
      <button className="btn volt block mt" disabled={!canRender} onClick={render}><Ico n="film" />
        {busy ? t('Envoi…') : gone ? tn(gone, 'Remplace d’abord {n} fichier effacé', 'Remplace d’abord {n} fichiers effacés') : notes ? tn(notes, 'Complète d’abord {n} élément « À compléter »', 'Complète d’abord {n} éléments « À compléter »') : !hasMedia ? t('Ajoute au moins un passage, un Moment ou une photo') : meta?.r2Key ? t('Mettre à jour la vidéo') : t('Créer la vidéo')}</button>
      <p className="muted" style={{ textAlign: "center", fontSize: 13 }}>{t('Le montage se fait sur nos serveurs : tu peux fermer l’appli, on te prévient quand il est prêt.')}</p>

      {add && <Sheet title={rep != null ? t('Remplacer par…') : t('Ajouter')} onClose={() => { setAdd(false); setRep(null); }}>
        <div className="group">
          {([['clip', 'video', t('Passage d’un match'), t('Choisis le début et la fin dans une vidéo de match')], ['moment', 'bolt', t('Moment'), t('Un de tes Moments, tel quel')],
            ['device', 'device', t('Photo ou vidéo de ton appareil'), t('Depuis ton ordinateur ou ton téléphone')], ['photo', 'image', t('Photo de ta galerie BeHoop'), t('Les photos de tes Passes')],
            ['text', 'text', t('Écran de texte'), t('Un titre animé, sur fond de couleur')]] as const).map(([k, ic, a, b]) => (
            <button key={k} className="row" onClick={() => { setAdd(false); setPick(k); }}><Ico n={ic} /><div className="grow">{a}<div className="sub">{b}</div></div><span className="chev">›</span></button>))}
        </div>
      </Sheet>}
      {pick === 'clip' && <ClipSheet videos={src.data?.videos ?? []} loading={src.loading} format={st.format} onClose={() => { setPick(null); setRep(null); }} onSave={(b) => { addItems([b]); setPick(null); }} />}
      {pick === 'moment' && <MomentPicker list={src.data?.moments ?? []} loading={src.loading} onClose={() => { setPick(null); setRep(null); }} onPick={(ids) => { addItems(ids.map((x) => ({ k: 'moment', id: x }))); setPick(null); }} />}
      {pick === 'photo' && <PhotoPicker list={src.data?.photos ?? []} onClose={() => { setPick(null); setRep(null); }} onPick={(keys) => { addItems(keys.map((key) => ({ k: 'photo', key, d: 3, m: 'in' }))); setPick(null); }} />}
      {pick === 'device' && <DeviceSheet format={st.format} onClose={() => { setPick(null); setRep(null); }} onAdd={(bs) => { addItems(bs); setPick(null); }} />}
      {pick === 'text' && <TextSheet onClose={() => { setPick(null); setRep(null); }} onSave={(b) => { addItems([b]); setPick(null); }} />}
      {edit != null && st.items[edit] && <EditSheet b={st.items[edit]} gone={isGone(st.items[edit])} format={st.format} videos={src.data?.videos ?? []} moments={moments}
        onClose={() => setEdit(null)} onSave={(b) => { setItem(edit, { ...b, u: st.items[edit].u } as Item); setEdit(null); }}
        onDelete={() => { remove(edit); setEdit(null); }} onDup={() => { dup(edit); setEdit(null); }}
        onReplace={() => { setRep(edit); setEdit(null); setAdd(true); }} />}
      {imp && <Suspense fallback={null}><ImportSheet videos={src.data?.videos ?? []} hasItems={st.items.length > 0} onClose={() => setImp(false)}
        onImport={(bs, mode, title) => { haptic(); upd((d) => ({ ...d, title: d.title || title || '', items: [...(mode === 'replace' ? [] : d.items), ...bs.map((b) => ({ tr: 'fade' as TrId, ...b, u: uid() }) as Item)].slice(0, STUDIO_MAX_ITEMS) })); setImp(false); }} /></Suspense>}
      {prev && <Suspense fallback={null}><Preview st={{ ...strip(st), wave: waveOf(st) }} videos={videos} moments={moments} onClose={() => setPrev(false)} /></Suspense>}
      {endOpen && <EndSheet init={st.end ?? { t: st.title, st: 'impact', bg: 'black' }} onClose={() => setEndOpen(false)}
        onSave={(end) => { upd((d) => ({ ...d, end })); setEndOpen(false); }} />}
      {trAt != null && st.items[trAt] && <TransitionSheet cur={st.items[trAt].tr ?? 'cut'} onClose={() => setTrAt(null)} wave={waveOf(st) ?? null} club={autoClub} myTeams={myTeams} setWave={(wave) => upd((d) => ({ ...d, wave }))}
        onPick={(tr, all) => { upd((d) => ({ ...d, items: d.items.map((x, j) => (all || j === trAt ? { ...x, tr } : x)) })); setTrAt(null); }} />}
      {musicOpen && <Sheet title={t('Musique')} onClose={() => { audioRef.current?.pause(); setMusicOpen(false); }}>
        {st.music && !track && <div className="group"><div className="row"><Ico n="music" /><div className="grow">{[st.music.title, st.music.artist].filter(Boolean).join(' · ') || t('Morceau choisi')}</div>
          <button className="btn ghost small" onClick={() => upd((d) => ({ ...d, music: null }))}>{t('Retirer')}</button></div></div>}
        <MusicTab music={track} total={tl.total} audio={audio} stopPreview={() => {}}
          setMusic={(m) => { setTrack(m); upd((d) => ({ ...d, music: m ? { id: m.tr.id, start: m.start, title: m.tr.title, artist: m.tr.artist, audio: m.tr.audio } : null })); }} />
      </Sheet>}
    </Screen>
  );
}
const msg = (e: unknown) => ((e as Error)?.message && !/^\d/.test((e as Error).message) ? (e as Error).message : t('Action impossible. Réessaie.'));

/** Réglages d'un passage rappelés dans le story-board */
const fxLabel = (b: BClip | BVid) => [b.keys?.length ? t('cadre qui suit l’action') : '', b.texts?.length ? t('textes') : '', b.replay ? t('replay') : '', b.zoom != null ? t('zoom') : '', b.zf ? t('recadré') : '']
  .filter(Boolean).map((x) => ` · ${x}`).join('');
/** Une ligne du story-board */
function BlockRow({ b, i, n, start, videos, moments, gone, open, up, down }: { b: Item; i: number; n: number; start: number; videos: Map<string, SrcVideo>; moments: Map<string, SrcMoment>; gone: boolean; open: () => void; up: () => void; down: () => void }) {
  const v = b.k === 'clip' ? videos.get(b.v) : undefined, m = b.k === 'moment' ? moments.get(b.id) : undefined;
  const pic = b.k === 'clip' ? v?.poster : b.k === 'moment' ? m?.poster : b.k === 'photo' ? thumbKey(b.key) : null;
  const [title, sub] = gone ? [b.k === 'vid' ? t('Vidéo de ton appareil') : t('Photo'), t('Fichier effacé : touche pour le remplacer')]
    : b.k === 'vid' ? [t('Vidéo de ton appareil'), `${fmtTime(b.s)} → ${fmtTime(b.e)} · ${secs(b.e - b.s)}${fxLabel(b)}`]
    : b.k === 'clip' ? [vName(v), `${fmtTime(b.s)} → ${fmtTime(b.e)} · ${secs(b.e - b.s)}${fxLabel(b)}`]
    : b.k === 'moment' ? [m?.title ?? t('Moment introuvable'), `${t('Moment')} · ${secs(m?.net ?? 0)}`]
    : b.k === 'photo' ? [t('Photo'), secs(b.d)] : b.k === 'note' ? [b.t, t('À compléter : touche pour remplacer')] : [b.t.replace(/\n/g, ' '), `${t('Texte')} · ${secs(b.d)}`];
  const bad = gone || (b.k === 'clip' && !v) || (b.k === 'moment' && !m);
  return (
    <div className={`st-block${bad ? ' bad' : ''}${b.k === 'note' ? ' note' : ''}`}>
      <button className="st-open" onClick={open}>
        {b.k === 'note' ? <span className="st-thumb st-tnote" aria-hidden><Ico n="alert" /></span>
          : b.k === 'text' ? <span className={`st-thumb st-tt ${b.bg}`} aria-hidden><Ico n="text" /></span>
          : b.k === 'vid' && !gone ? <span className="st-thumb" aria-hidden><video src={`${mediaUrl(b.key)}#t=${b.s + 0.1}`} muted playsInline preload="metadata" crossOrigin="use-credentials" /></span>
          : <span className="st-thumb" style={pic && !gone ? { backgroundImage: `url(${mediaUrl(pic)})` } : undefined} aria-hidden>{(!pic || gone) && <Ico n={gone ? 'alert' : b.k === 'photo' ? 'image' : 'video'} />}</span>}
        <span className="grow" style={{ minWidth: 0 }}>
          <b className="ellipsis" style={{ display: 'block' }}>{title}</b>
          <span className="sub">{b.k === 'note' || gone ? sub : `${dur(start)} · ${sub}`}{b.sfx ? <> · <Ico n="volume" size={13} /> {sfxLabel(b.sfx)}</> : null}</span>
        </span>
      </button>
      <button className="icon-btn" aria-label={t('Monter')} disabled={i === 0} onClick={up}><Ico n="up" /></button>
      <button className="icon-btn" aria-label={t('Descendre')} disabled={i === n - 1} onClick={down}><Ico n="down" /></button>
    </div>
  );
}

/** Choix d'un bruitage (écoute en le touchant) */
function SfxPick({ v, set }: { v?: SfxId | null; set: (x: SfxId | null) => void }) {
  return <>
    <div className="group-title mt">{t('Bruitage au début')}</div>
    <div className="chips st-sfx">
      <button className={`chip${!v ? ' on' : ''}`} onClick={() => set(null)}>{t('Aucun')}</button>
      {SFX.map((x) => <button key={x.id} className={`chip${v === x.id ? ' on' : ''}`} onClick={() => { set(x.id); playSfx(x.id); }}><Ico n="volume" />{t(x.label)}</button>)}
    </div>
  </>;
}
function Dur({ v, set }: { v: number; set: (x: number) => void }) {
  return <>
    <div className="group-title mt">{t('Durée')}</div>
    <div className="seg">{[...new Set([2, 3, 4, 5, 6, 8, v])].sort((a, b) => a - b).filter((x) => x >= CARD_MIN && x <= CARD_MAX).map((x) => <button key={x} className={v === x ? 'on' : ''} onClick={() => set(x)}>{x} s</button>)}</div>
  </>;
}

/** Modifier un bloc du story-board */
function EditSheet({ b, gone, format, videos, moments, onClose, onSave, onDelete, onDup, onReplace }: { b: Item; gone: boolean; format: 'v' | 'h'; videos: SrcVideo[]; moments: Map<string, SrcMoment>;
  onClose: () => void; onSave: (b: Block) => void; onDelete: () => void; onDup: () => void; onReplace: () => void }) {
  const foot = <div className="hstack mt" style={{ gap: 8, justifyContent: 'center' }}>
    <button className="btn ghost small" onClick={onDup}><Ico n="copy" />{t('Dupliquer')}</button>
    <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={onDelete}><Ico n="trash" />{t('Supprimer')}</button></div>;
  if (b.k === 'note' || gone) return (
    <Sheet title={b.k === 'note' ? t('À compléter') : t('Fichier effacé')} onClose={onClose}>
      {b.k === 'note' ? <div className="st-notebox"><Ico n="alert" /><p>{b.t}</p></div> : null}
      <p className="muted" style={{ fontSize: 14 }}>{b.k === 'note' ? t('Ce repère vient de ton plan. Remplace-le par un passage, un Moment, une photo ou une vidéo de ton appareil, ou un écran de texte.')
        : t('Les fichiers envoyés depuis ton appareil sont effacés 48 h après la création de la vidéo. Envoie-le à nouveau ou choisis autre chose.')}</p>
      <button className="btn block mt" onClick={onReplace}><Ico n="plus" />{t('Remplacer par…')}</button>
      <div className="hstack mt" style={{ gap: 8, justifyContent: 'center' }}><button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={onDelete}><Ico n="trash" />{t('Supprimer')}</button></div>
    </Sheet>);
  if (b.k === 'clip') return <ClipSheet init={b} videos={videos} loading={false} format={format} onClose={onClose} onSave={onSave} foot={foot} />;
  if (b.k === 'vid') return <Trimmer v={devSrc(b.n ?? 0)} url={mediaUrl(b.key)} init={b} format={format} onClose={onClose} onSave={(x) => onSave({ ...b, ...x })} foot={foot} />;
  if (b.k === 'text') return <TextSheet init={b} onClose={onClose} onSave={onSave} foot={foot} />;
  return <SimpleSheet b={b} moments={moments} onClose={onClose} onSave={onSave} foot={foot} />;
}
function SimpleSheet({ b, moments, onClose, onSave, foot }: { b: Item; moments: Map<string, SrcMoment>; onClose: () => void; onSave: (b: Block) => void; foot: React.ReactNode }) {
  const [x, setX] = useState<Block>(b);
  const m = b.k === 'moment' ? moments.get(b.id) : undefined;
  return (
    <Sheet title={b.k === 'photo' ? t('Photo') : t('Moment')} onClose={onClose}>
      <div className="st-preview">{b.k === 'photo' ? <img src={mediaUrl(b.key)} alt="" className={`st-move-${x.k === 'photo' ? x.m ?? 'in' : 'in'}`} />
        : m ? <video src={mediaUrl(m.key)} poster={m.poster ? mediaUrl(m.poster) : undefined} controls playsInline crossOrigin="use-credentials" /> : <p className="muted">{t('Moment introuvable')}</p>}</div>
      {x.k === 'photo' && <>
        <div className="group-title mt">{t('Mouvement')}</div>
        <div className="seg">{PHOTO_MOVES.map((y) => <button key={y.id} className={(x.m ?? 'in') === y.id ? 'on' : ''} onClick={() => setX({ ...x, m: y.id as PhotoMove })}>{t(y.label)}</button>)}</div>
        <Dur v={x.d} set={(d) => setX({ ...x, d })} />
      </>}
      <SfxPick v={x.sfx} set={(sfx) => setX({ ...x, sfx })} />
      <button className="btn block mt" onClick={() => onSave(x)}>{t('Valider')}</button>
      {foot}
    </Sheet>
  );
}

/** Passage d'un match : choix de la vidéo, puis du début et de la fin (boutons ou temps tapés : 39'19) */
function ClipSheet({ init, videos, loading, format, onClose, onSave, foot }: { init?: BClip; videos: SrcVideo[]; loading: boolean; format: 'v' | 'h'; onClose: () => void; onSave: (b: BClip) => void; foot?: React.ReactNode }) {
  const [vid, setVid] = useState<string | null>(init?.v ?? null);
  const v = videos.find((x) => x.id === vid);
  if (!vid || !v) return (
    <Sheet title={t('Choisis le match')} onClose={onClose}>
      {loading ? <Skeleton h={60} n={4} /> : !videos.length ? <p className="muted">{t('Aucune vidéo de match disponible : publie un Alley-oop, ou demande à l’auteur d’une vidéo de ton équipe d’ouvrir la création de Moments.')}</p>
        : <div className="group">{videos.map((x) => (
          <button key={x.id} className="row" onClick={() => setVid(x.id)}>
            <span className="st-thumb" style={x.poster ? { backgroundImage: `url(${mediaUrl(x.poster)})` } : undefined} aria-hidden />
            <div className="grow" style={{ minWidth: 0 }}><span className="ellipsis" style={{ display: 'block' }}>{vName(x)}</span><div className="sub">{x.date ? new Date(`${x.date}T12:00:00`).toLocaleDateString() : ''} · {dur(x.duration)}</div></div>
            <span className="chev">›</span></button>))}</div>}
    </Sheet>
  );
  return <Trimmer v={v} init={init} format={format} onBack={init ? undefined : () => setVid(null)} onClose={onClose} onSave={(x) => onSave({ k: 'clip', v: v.id, ...x })} foot={foot} />;
}
/** Vidéo de l'appareil présentée comme une source (pas de chapitres) */
const devSrc = (duration: number): SrcVideo => ({ id: '', title: t('Vidéo de ton appareil'), date: '', poster: null, master: '', duration, home: '', away: '', chapters: [] });
type Cut = Pick<BClip, 's' | 'e' | 'fit' | 'pos' | 'keys' | 'snd' | 'sfx' | 'tr' | 'texts' | 'replay' | 'zoom' | 'zf' | 'py'>;
const TEXT_LEN = { hit: 1.6, free: 2.6 } as const;
/** Choix du début et de la fin : vidéo de match (HLS) ou vidéo de l'appareil (url : fichier local ou envoyé) ; wait : envoi en cours */
function Trimmer({ v, url, wait, init, format, onBack, onClose, onSave, foot }: { v: SrcVideo; url?: string; wait?: string | null; init?: Partial<Cut>; format: 'v' | 'h'; onBack?: () => void; onClose: () => void; onSave: (b: Cut) => void; foot?: React.ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null), s0 = useSession();
  const q1 = v.chapters.find((c) => /^Q|^1/.test(c.title))?.start ?? 0, first = url ? Math.min(v.duration || 15, 15) : Math.min(v.duration || q1 + 5, q1 + 5);
  const [s, setS] = useState(init?.s ?? q1), [e, setE] = useState(init?.e ?? first);
  const [ts, setTs] = useState(fmtTime(init?.s ?? q1)), [te, setTe] = useState(fmtTime(init?.e ?? first));
  const [ar, setAr] = useState(16 / 9); // format de la source (vidéo de l'appareil : souvent verticale)
  const [cur, setCur] = useState(init?.s ?? q1), [playing, setPlaying] = useState(false), stopAt = useRef<number | null>(null);
  // Vertical : plein écran recadré par défaut pour un passage de match (comme un Moment)
  const [fit, setFit] = useState<'fit' | 'full'>(init?.fit ?? (format === 'v' && !url ? 'full' : 'fit')), [pos, setPos] = useState(init?.pos ?? 0.5), [snd, setSnd] = useState(init?.snd !== false);
  const [sfx, setSfx] = useState<SfxId | null>(init?.sfx ?? null);
  // Recadrage zoomé (plein écran) : agrandissement zf et hauteur du cadre py (0 haut → 1 bas)
  const [zf, setZf] = useState(init?.zf ?? 1), [py, setPy] = useState(init?.py ?? 0.5);
  // Points de cadrage (comme les Moments) : le cadre glisse de point en point pendant le passage
  const [keys, setKeys] = useState<Key[]>(init?.keys ?? []), [selKey, setSelKey] = useState<number | null>(null);
  const [scan, setScan] = useState<number | null>(null), [pick, setPick] = useState(false);
  // Effets (comme les Moments) : textes animés, replay au ralenti, zoom sur l'action
  const [texts, setTexts] = useState<ClipText[]>(init?.texts ?? []), [replay, setReplay] = useState(init?.replay ?? 0), [zoom, setZoom] = useState<number | null>(init?.zoom ?? null);
  const [txtY, setTxtY] = useState<ClipText['y']>('mid'), [freeTxt, setFreeTxt] = useState('');
  useEffect(() => {
    const el = ref.current!; let h: { destroy(): void } | null = null, gone = false; const src = url ?? mediaUrl(v.master);
    const go = () => { el.currentTime = init?.s ?? q1; };
    if (url || el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; el.addEventListener('loadedmetadata', go, { once: true }); }
    else import('hls.js').then(({ default: Hls }) => { if (gone || !Hls.isSupported()) return;
      const x = new Hls({ xhrSetup: (r) => { r.withCredentials = true; }, startPosition: init?.s ?? q1, capLevelToPlayerSize: true }); x.loadSource(src); x.attachMedia(el); h = x; });
    return () => { gone = true; h?.destroy(); };
  }, [v.master, url]); // eslint-disable-line react-hooks/exhaustive-deps
  const seek = (x: number) => { const el = ref.current!; el.currentTime = Math.max(0, Math.min(v.duration || 1e6, x)); setCur(el.currentTime); };
  const setStart = (x: number) => { const a = Math.max(0, x); setS(a); setTs(fmtTime(a)); if (e <= a + CLIP_MIN || e - a > CLIP_MAX) { const b = Math.min(a + 5, v.duration || a + 5); setE(b); setTe(fmtTime(b)); } };
  const setEnd = (x: number) => { setE(x); setTe(fmtTime(x)); };
  const len = e - s, ok = len >= CLIP_MIN - 0.01 && len <= CLIP_MAX + 0.01 && (!v.duration || e <= v.duration + 0.5);
  const replayCut = () => { const el = ref.current!; el.currentTime = s; stopAt.current = e; el.play().catch(() => {}); };
  // Cadre « plein écran » : zone gardée (fractions de l'image source), réduite par le zoom de recadrage
  const O = format === 'v' ? 9 / 16 : 16 / 9, C = 16 / 9, full = fit === 'full' && (format === 'v' || !!url), z = full ? zf : 1;
  const cwF = Math.min(1, O / ar) / z, chF = Math.min(1, ar / O) / z, cropW = cwF * 100;
  const slide = full && cwF < 0.99, slideY = full && chF < 0.99;
  // Image affichée dans le lecteur 16:9 (en % du lecteur) : sert à placer le cadre et les textes
  const vw = ar >= C ? 100 : (ar / C) * 100, vh = ar >= C ? (C / ar) * 100 : 100, vx = (100 - vw) / 2, vy = (100 - vh) / 2;
  // Cadre affiché : suit les points pendant la lecture
  const rel = Math.round(Math.min(e - s, Math.max(0, cur - s)) * 10) / 10;
  const shown = keys.length && cur >= s - 0.05 && cur <= e + 0.05 ? keyPos(keys, cur - s) : pos;
  const upsert = (p: number) => { setKeys((k) => { const near = k.find((x) => Math.abs(x.t - rel) < 0.4); return [...k.filter((x) => x !== near), { t: near?.t ?? rel, pos: p }].sort((x, y) => x.t - y.t); }); setSelKey(null); };
  const pause = () => { ref.current?.pause(); stopAt.current = null; };
  const addText = (w: string, k: ClipText['k']) => { haptic(); setTexts((l) => [...l.filter((x) => Math.abs(x.t - rel) > 0.05), { t: rel, w, k, y: txtY }].sort((x, y) => x.t - y.t).slice(0, 8)); };
  const liveTxt = cur >= s - 0.05 && cur <= e + 0.05 ? texts.find((x) => rel >= x.t && rel < x.t + TEXT_LEN[x.k]) : undefined;
  const auto = async (f: (el: HTMLVideoElement) => Promise<Key[]>, done: string) => {
    const el = ref.current; if (!el || scan != null) return;
    pause(); haptic(); setScan(0);
    try { const k = await f(el); if (k.length) { setKeys(k); setPos(k[0].pos); s0.toast(done); } }
    catch { s0.toast(t('Analyse impossible sur cet appareil : place les points à la main.')); }
    finally { setScan(null); el.currentTime = s; }
  };
  const drag = useRef<{ r: DOMRect; x0: number; y0: number; moved?: boolean } | null>(null);
  // Point touché → fractions de l'image (0 → 1), même si elle est plus étroite que le lecteur (vidéo verticale)
  const inImg = (r: DOMRect, x: number, y: number) => ({ fx: Math.min(1, Math.max(0, (((x - r.left) / r.width) * 100 - vx) / vw)), fy: Math.min(1, Math.max(0, (((y - r.top) / r.height) * 100 - vy) / vh)) });
  const r2 = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 100) / 100;
  const frameAt = (x: number, y: number, r: DOMRect) => { const { fx, fy } = inImg(r, x, y);
    if (slide) { const p = r2((fx - cwF / 2) / (1 - cwF)); setPos(p); upsert(p); }
    if (slideY) setPy(r2((fy - chF / 2) / (1 - chF))); };
  const touchDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect();
    if (cur < s - 0.05 || cur > e + 0.05) seek(s);
    if (pick) { setPick(false); const { fx, fy } = inImg(r, ev.clientX, ev.clientY);
      auto((el) => trackPlayer(el, s, e, fx, fy, cropW, setScan), t('Joueur suivi : vérifie avec l’aperçu, corrige si besoin.')); return; }
    pause(); haptic(); ev.currentTarget.setPointerCapture(ev.pointerId); drag.current = { r, x0: ev.clientX, y0: ev.clientY }; frameAt(ev.clientX, ev.clientY, r);
  };
  const touchMove = (ev: React.PointerEvent) => { const d = drag.current; if (!d) return; if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 4) return; d.moved = true; frameAt(ev.clientX, ev.clientY, d.r); };
  // Cadre gardé et zone des textes, en % du lecteur (textes : sur le cadre final, à sa taille)
  const box = slide || slideY ? { left: vx + shown * (1 - cwF) * vw, width: cwF * vw, top: vy + py * (1 - chF) * vh, height: chF * vh }
    : format === 'v' ? { left: (100 - (O / C) * 100) / 2, width: (O / C) * 100, top: 0, height: 100 } : { left: 0, width: 100, top: 0, height: 100 };
  const pct = (b: typeof box) => ({ left: `${b.left}%`, width: `${b.width}%`, top: `${b.top}%`, height: `${b.height}%` });
  const lineAt = (ev: React.PointerEvent<HTMLDivElement>) => { const r = ev.currentTarget.getBoundingClientRect(); seek(s + Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * (e - s)); };
  const scrub = useRef(false);
  return (
    <Sheet title={url ? t('Vidéo de ton appareil') : t('Passage d’un match')} onClose={onClose}>
      {!url && <div className="hstack" style={{ gap: 8, marginBottom: 8, alignItems: 'center' }}>
        <b className="ellipsis" style={{ flex: 1, minWidth: 0 }}>{vName(v)}</b>
        {onBack && <button className="btn ghost small" onClick={onBack}><Ico n="chevLeft" />{t('Autre match')}</button>}</div>}
      <div className="st-vid">
        <video ref={ref} playsInline crossOrigin={url?.startsWith('blob:') ? undefined : 'use-credentials'} poster={v.poster ? mediaUrl(v.poster) : undefined} onClick={() => (ref.current!.paused ? ref.current!.play() : ref.current!.pause())}
          onLoadedMetadata={(x) => { const el = x.currentTarget; if (el.videoWidth && el.videoHeight) setAr(el.videoWidth / el.videoHeight); }}
          onTimeUpdate={(x) => { const tt = x.currentTarget.currentTime; setCur(tt); if (stopAt.current != null && tt >= stopAt.current) { x.currentTarget.pause(); stopAt.current = null; } }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        {(slide || slideY) && <span className="st-crop" style={pct(box)} aria-hidden />}
        {liveTxt && <div className="fx-live" style={pct(box)} aria-hidden>
          <div key={`${liveTxt.t}${liveTxt.w}`} className={`fx-t ${liveTxt.k} ${liveTxt.y}`}><span>{liveTxt.w}</span></div></div>}
        {(slide || slideY) && <div className={`st-croptouch${pick ? ' pick' : ''}${slide && slideY ? ' xy' : slide ? '' : ' y'}`} onPointerDown={touchDown} onPointerMove={touchMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />}
      </div>
      {v.chapters.length > 1 && <div className="chips st-chaps">{v.chapters.map((c, i) => <button key={i} className="chip" onClick={() => seek(c.start)}>{c.title}</button>)}</div>}
      <div className="st-ctrl">
        <button className="btn ghost small" onClick={() => seek(cur - 5)}>−5 s</button>
        <button className="btn ghost small" onClick={() => seek(cur - 1)}>−1 s</button>
        <button className="btn small" onClick={() => (playing ? ref.current!.pause() : ref.current!.play().catch(() => {}))} aria-label={playing ? t('Pause') : t('Lecture')}><Ico n={playing ? 'pause' : 'play'} /></button>
        <button className="btn ghost small" onClick={() => seek(cur + 1)}>+1 s</button>
        <button className="btn ghost small" onClick={() => seek(cur + 5)}>+5 s</button>
        <b className="st-now">{fmtTime(Math.round(cur * 10) / 10)}</b>
      </div>
      <div className="st-io">
        <label>{t('Début')}<input className="field" value={ts} inputMode="text" onChange={(x) => setTs(x.target.value)} onBlur={() => { const x = parseTime(ts); if (x != null) { setStart(x); seek(x); } else setTs(fmtTime(s)); }} />
          <button className="btn secondary small" onClick={() => setStart(Math.round(cur * 10) / 10)}>{t('Début ici')}</button></label>
        <label>{t('Fin')}<input className="field" value={te} inputMode="text" onChange={(x) => setTe(x.target.value)} onBlur={() => { const x = parseTime(te); if (x != null) setEnd(x); else setTe(fmtTime(e)); }} />
          <button className="btn secondary small" onClick={() => setEnd(Math.round(cur * 10) / 10)}>{t('Fin ici')}</button></label>
      </div>
      <p className={`muted st-len${ok ? '' : ' bad'}`}>{ok ? t('Passage de {n}', { n: secs(len) }) : t('Un passage dure de {a} à {b} secondes.', { a: CLIP_MIN, b: CLIP_MAX })}
        {ok && <button className="btn ghost small" onClick={replayCut}><Ico n="play" />{t('Revoir le passage')}</button>}</p>
      {(format === 'v' || url) && <>
        <div className="group-title mt">{format === 'v' ? t('Cadrage (vidéo verticale)') : t('Cadrage (vidéo horizontale)')}</div>
        <div className="seg"><button className={fit === 'fit' ? 'on' : ''} onClick={() => setFit('fit')}>{t('Image entière')}</button><button className={fit === 'full' ? 'on' : ''} onClick={() => setFit('full')}>{t('Plein écran')}</button></div>
        <div className="fx-sec mt"><b>{t('Zoom du cadre')}</b><span className="muted">{t('Agrandit l’image pour la recadrer ; touche la vidéo pour placer le cadre')}</span></div>
        <div className="seg">{[1, 1.25, 1.5, 2].map((n) => <button key={n} className={z === n ? 'on' : ''} onClick={() => { haptic(); setZf(n); if (n > 1) setFit('full'); }}>{n === 1 ? t('Non') : `×${String(n).replace('.', ',')}`}</button>)}</div>
        {slideY && !slide && <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>{t('Touche la vidéo pour placer le cadre.')}</p>}
        {slide && <>
          <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>{pick ? t('Touche le joueur sur la vidéo…')
            : t('Glisse le doigt sur la frise pour choisir l’instant, puis touche la vidéo là où est l’action : un point est posé. Le cadre glisse de point en point.')}</p>
          <div className="key-line" onPointerDown={(ev) => { pause(); scrub.current = true; ev.currentTarget.setPointerCapture(ev.pointerId); lineAt(ev); setSelKey(null); }}
            onPointerMove={(ev) => scrub.current && lineAt(ev)} onPointerUp={() => { scrub.current = false; }} onPointerCancel={() => { scrub.current = false; }}>
            <div className="ph" style={{ left: `${Math.min(100, Math.max(0, ((cur - s) / Math.max(0.1, e - s)) * 100))}%` }} />
            {keys.map((k) => <button key={k.t} className={`kd${selKey === k.t ? ' on' : ''}`} style={{ left: `${(k.t / Math.max(0.1, e - s)) * 100}%` }} aria-label={t('Point de cadrage')}
              onPointerDown={(ev) => { ev.stopPropagation(); haptic(); seek(s + k.t); setSelKey(k.t); setPos(k.pos); }} />)}
          </div>
          <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn ghost small" onClick={() => { haptic(); upsert(shown); }}><Ico n="plus" />{t('Point ici')}</button>
            <button className={`btn small${pick ? ' secondary' : ''}`} disabled={scan != null} onClick={() => { pause(); setPick((x) => !x); }}><Ico n="user" />{pick ? t('Touche le joueur sur la vidéo…') : t('Suivre un joueur')}</button>
            <button className="btn small" disabled={scan != null} onClick={() => auto((el) => followAction(el, s, e, cropW, setScan), t('Cadrage calculé : vérifie avec l’aperçu, corrige si besoin.'))}>
              <Ico n="bolt" />{scan != null ? t('Analyse… {n} %', { n: scan }) : t('Suivre l’action')}</button>
            {selKey != null && <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={() => { setKeys((k) => k.filter((x) => x.t !== selKey)); setSelKey(null); }}>{t('Supprimer ce point')}</button>}
            {keys.length > 0 && selKey == null && <button className="btn ghost small" onClick={() => setKeys([])}>{t('Effacer les points')}</button>}
          </div>
        </>}
      </>}
      <div className="group-title mt">{t('Effets')}</div>
      <div className="fx-sec"><b>{t('Textes')}</b><span className="muted">{t('Place la vidéo à l’instant voulu puis touche un mot')}</span></div>
      <div className="key-line" onPointerDown={(ev) => { pause(); scrub.current = true; ev.currentTarget.setPointerCapture(ev.pointerId); lineAt(ev); }}
        onPointerMove={(ev) => scrub.current && lineAt(ev)} onPointerUp={() => { scrub.current = false; }} onPointerCancel={() => { scrub.current = false; }}>
        <div className="ph" style={{ left: `${Math.min(100, Math.max(0, ((cur - s) / Math.max(0.1, e - s)) * 100))}%` }} />
        {texts.filter((x) => x.t <= e - s).map((x) => <button key={`${x.t}${x.w}`} className="kd txt" style={{ left: `${(x.t / Math.max(0.1, e - s)) * 100}%` }} aria-label={x.w}
          onPointerDown={(ev) => { ev.stopPropagation(); haptic(); seek(s + x.t); }}>T</button>)}
      </div>
      <div className="seg fx-pos">{(['top', 'mid', 'low'] as const).map((k) => <button key={k} className={txtY === k ? 'on' : ''} onClick={() => setTxtY(k)}>{t(k === 'top' ? 'Haut' : k === 'low' ? 'Bas' : 'Milieu')}</button>)}</div>
      <div className="fx-words">{FX_WORDS.map((w) => <button key={w} className="fx-word" disabled={texts.length >= 8} onClick={() => addText(w, 'hit')}>{w}</button>)}</div>
      <div className="hstack" style={{ gap: 8, marginTop: 8 }}>
        <input className="field" style={{ flex: 1, margin: 0 }} value={freeTxt} maxLength={60} onChange={(x) => setFreeTxt(x.target.value)} placeholder={t('Texte libre — ex. : quelle passe de Hugo !')} aria-label={t('Texte libre')} />
        <button className="btn small" disabled={!freeTxt.trim() || texts.length >= 8} onClick={() => { addText(freeTxt.trim(), 'free'); setFreeTxt(''); }}>{t('Ajouter')}</button>
      </div>
      {texts.length > 0 && <div className="clip-parts">{texts.map((x) => (
        <div key={`${x.t}${x.w}`} className="clip-part"><button className="grow fx-item" onClick={() => seek(s + x.t)}>{fmtTime(x.t)} · <b>{x.w}</b> · {t(x.y === 'top' ? 'Haut' : x.y === 'low' ? 'Bas' : 'Milieu')}</button>
          <button className="btn ghost small" aria-label={t('Retirer')} onClick={() => setTexts((l) => l.filter((y) => y !== x))}><Ico n="close" /></button></div>))}</div>}
      <div className="fx-sec mt"><b>{t('Replay au ralenti')}</b><span className="muted">{t('Les dernières secondes du passage rejouées au ralenti')}</span></div>
      <div className="seg">{[0, 2, 3].map((n) => <button key={n} className={replay === n ? 'on' : ''} disabled={n > len} onClick={() => { haptic(); setReplay(n); }}>{n ? t('{n} s', { n }) : t('Non')}</button>)}</div>
      <div className="fx-sec mt"><b>{t('Zoom sur l’action')}</b><span className="muted">{zoom != null ? t('Zoom à {t}', { t: fmtTime(zoom) }) : t('Place la vidéo sur le tir puis touche « Zoomer ici »')}</span></div>
      <div className="hstack" style={{ gap: 8 }}>
        <button className="btn small" onClick={() => { haptic(); setZoom(rel); }}><Ico n="plus" />{t('Zoomer ici')}</button>
        {zoom != null && <><button className="btn ghost small" onClick={() => seek(s + Math.max(0, zoom - 1))}>{t('Voir')}</button>
          <button className="btn ghost small" style={{ color: 'var(--red)' }} onClick={() => setZoom(null)}>{t('Retirer le zoom')}</button></>}
      </div>
      <label className="row st-switch"><div className="grow">{url ? t('Son de la vidéo') : t('Son du match')}</div><input type="checkbox" className="switch" checked={snd} onChange={(x) => setSnd(x.target.checked)} /></label>
      <SfxPick v={sfx} set={setSfx} />
      <button className="btn block mt" disabled={!ok || !!wait} onClick={() => { const ks = slide ? keys.filter((k) => k.t <= e - s + 0.05) : []; onSave({ s: Math.round(s * 10) / 10, e: Math.round(e * 10) / 10, fit, pos: ks[0]?.pos ?? pos, keys: ks.length ? ks : undefined, zf: full && zf > 1 ? zf : undefined, py: slideY ? py : undefined, snd, sfx, tr: init?.tr ?? 'fade',
          texts: texts.filter((x) => x.t <= e - s).length ? texts.filter((x) => x.t <= e - s) : undefined, replay: replay && replay <= e - s ? replay : undefined, zoom: zoom != null && zoom <= e - s ? zoom : undefined }); }}>
        {wait ?? (init?.e != null ? t('Valider') : url ? t('Ajouter cette vidéo') : t('Ajouter ce passage'))}</button>
      {foot}
    </Sheet>
  );
}

const STYLE_LABEL: Record<TextStyle, string> = Object.fromEntries(TEXT_STYLES.map((x) => [x.id, x.label])) as Record<TextStyle, string>;
function TextSheet({ init, onClose, onSave, foot }: { init?: BText; onClose: () => void; onSave: (b: BText) => void; foot?: React.ReactNode }) {
  const [x, setX] = useState<BText>(init ?? { k: 'text', t: '', st: 'impact', bg: 'black', d: 3, tr: 'fade' });
  return (
    <Sheet title={t('Écran de texte')} onClose={onClose}>
      <div className={`st-tprev ${x.st} ${x.bg}`}><span>{x.t || t('Ton texte')}</span></div>
      <textarea className="field mt" rows={3} maxLength={120} value={x.t} placeholder={t('Ex. UNE SAISON. UN GROUPE. UN RÊVE.')} onChange={(e) => setX({ ...x, t: e.target.value })} />
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>{t('Passe à la ligne où tu veux couper le texte.')}</p>
      <div className="group-title mt">{t('Style')}</div>
      <div className="chips st-styles">{TEXT_STYLES.map((y) => <button key={y.id} className={`chip${x.st === y.id ? ' on' : ''}`} onClick={() => setX({ ...x, st: y.id })}>{t(STYLE_LABEL[y.id])}</button>)}</div>
      <div className="group-title mt">{t('Fond')}</div>
      <div className="st-bgs">{TEXT_BGS.map((y) => <button key={y.id} className={`st-bg ${y.id}${x.bg === y.id ? ' on' : ''}`} onClick={() => setX({ ...x, bg: y.id as TextBg })} aria-label={t(y.label)} aria-pressed={x.bg === y.id} />)}</div>
      <Dur v={x.d} set={(d) => setX({ ...x, d })} />
      <SfxPick v={x.sfx} set={(sfx) => setX({ ...x, sfx })} />
      <button className="btn block mt" disabled={!x.t.trim()} onClick={() => onSave({ ...x, t: x.t.trim() })}>{init ? t('Valider') : t('Ajouter cet écran')}</button>
      {foot}
    </Sheet>
  );
}

/** Carte de fin : texte libre (sinon rien), style et fond comme un écran de texte, logo BeHoop en petit en bas */
function EndSheet({ init, onClose, onSave }: { init: StudioEnd; onClose: () => void; onSave: (e: StudioEnd) => void }) {
  const [x, setX] = useState<StudioEnd>(init);
  return (
    <Sheet title={t('Carte de fin')} onClose={onClose}>
      <div className={`st-tprev st-endprev ${x.st} ${x.bg}`}>{x.t.trim() && <span>{x.t}</span>}<EndLogo bg={x.bg} solo={!x.t.trim()} /></div>
      <textarea className="field mt" rows={3} maxLength={120} value={x.t} placeholder={t('Ex. MERCI POUR CETTE SAISON !')} onChange={(e) => setX({ ...x, t: e.target.value })} />
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>{t('Passe à la ligne où tu veux couper le texte. Vide : le logo seul.')}</p>
      <div className="group-title mt">{t('Style')}</div>
      <div className="chips st-styles">{TEXT_STYLES.map((y) => <button key={y.id} className={`chip${x.st === y.id ? ' on' : ''}`} onClick={() => setX({ ...x, st: y.id })}>{t(STYLE_LABEL[y.id])}</button>)}</div>
      <div className="group-title mt">{t('Fond')}</div>
      <div className="st-bgs">{TEXT_BGS.map((y) => <button key={y.id} className={`st-bg ${y.id}${x.bg === y.id ? ' on' : ''}`} onClick={() => setX({ ...x, bg: y.id as TextBg })} aria-label={t(y.label)} aria-pressed={x.bg === y.id} />)}</div>
      <button className="btn block mt" onClick={() => onSave({ ...x, t: x.t.trim() })}>{t('Valider')}</button>
    </Sheet>
  );
}

function MomentPicker({ list, loading, onClose, onPick }: { list: SrcMoment[]; loading: boolean; onClose: () => void; onPick: (ids: string[]) => void }) {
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

function PhotoPicker({ list, onClose, onPick }: { list: { key: string }[]; onClose: () => void; onPick: (keys: string[]) => void }) {
  const s = useSession();
  const [sel, setSel] = useState<string[]>([]), [up, setUp] = useState<string | null>(null);
  const fromDevice = async (files: FileList | null) => {
    if (!files?.length) return;
    const keys: string[] = [];
    try {
      for (const [i, f] of [...files].slice(0, 10).entries()) {
        setUp(t('Envoi de la photo {i}/{n}…', { i: i + 1, n: Math.min(files.length, 10) }));
        keys.push(await uploadSmall('studio', await compressImage(f, 2048), {}));
      }
      onPick(keys);
    } catch { s.toast(t('Envoi impossible. Réessaie.')); if (keys.length) onPick(keys); }
    finally { setUp(null); }
  };
  return (
    <Sheet title={t('Photo')} onClose={onClose}>
      <label className={`btn secondary block${up ? ' disabled' : ''}`}><Ico n="folder" />{up ?? t('Depuis l’appareil')}
        <input type="file" accept="image/*" multiple hidden disabled={!!up} onChange={(e) => { fromDevice(e.target.files); e.target.value = ''; }} /></label>
      <p className="muted" style={{ fontSize: 13 }}>{t('Une affiche, un logo, une photo d’équipe… Elle reste privée : elle ne sert qu’à ce montage.')}</p>
      <div className="group-title mt">{t('Ta galerie BeHoop')}</div>
      {!list.length ? <p className="muted">{t('Les photos de tes Passes apparaîtront ici.')}</p> : <>
        <div className="grid3 st-photos">{list.map((p) => { const on = sel.includes(p.key); return (
          <button key={p.key} type="button" className={`thumb${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setSel((l) => (on ? l.filter((y) => y !== p.key) : [...l, p.key]))}>
            <img src={mediaUrl(thumbKey(p.key))} alt="" loading="lazy" onError={(e) => { const i = e.currentTarget; if (!i.dataset.f) { i.dataset.f = '1'; i.src = mediaUrl(p.key); } }} />
            {on && <span className="st-check" aria-hidden><Ico n="check" /></span>}</button>); })}</div>
        <button className="btn block mt" disabled={!sel.length} onClick={() => onPick(sel)}>{sel.length > 1 ? t('Ajouter ces {n} photos', { n: sel.length }) : t('Ajouter')}</button>
      </>}
    </Sheet>
  );
}

/** Durée d'une vidéo choisie sur l'appareil (0 si le navigateur ne sait pas la lire) */
const fileDuration = (url: string) => new Promise<number>((ok) => {
  const el = document.createElement('video'); el.preload = 'metadata'; el.muted = true;
  const end = (d: number) => { clearTimeout(tm); el.removeAttribute('src'); el.load(); ok(Number.isFinite(d) ? d : 0); };
  const tm = setTimeout(() => end(0), 8000);
  el.onloadedmetadata = () => end(el.duration); el.onerror = () => end(0);
  el.src = url;
});
const pct = (a: number, b: number) => `${Math.min(99, Math.floor((a / Math.max(1, b)) * 100))} %`;

/** Photos et vidéos de l'ordinateur ou du téléphone. Une seule vidéo : on choisit tout de suite le passage pendant l'envoi.
 *  Plusieurs fichiers : envoyés à la suite (vidéos : leurs 15 premières secondes, à ajuster ensuite). Dossier privé, effacé 48 h après la vidéo. */
function DeviceSheet({ format, onClose, onAdd }: { format: 'v' | 'h'; onClose: () => void; onAdd: (bs: Block[]) => void }) {
  const s = useSession();
  const [up, setUp] = useState<string | null>(null);
  const [one, setOne] = useState<{ url: string; n: number; key: string | null; sent: number; size: number; err?: boolean } | null>(null);
  const alive = useRef(true), ctl = useRef(new AbortController());
  useEffect(() => () => { alive.current = false; ctl.current.abort(); keepAwake(false); }, []);
  useEffect(() => () => { if (one?.url) URL.revokeObjectURL(one.url); }, [one?.url]);
  const isVid = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(f.name);
  // Envoi toujours neuf (un fichier déjà envoyé a pu être effacé depuis : on ne reprend pas son ancienne clé)
  const sendVid = (f: File, onBytes: (n: number) => void) => uploadFile('studio', f, { studio: true }, onBytes, ctl.current.signal, `studio:${f.name}:${f.size}:${Date.now()}`);
  const pickFiles = async (fl: FileList | null) => {
    const files = [...(fl ?? [])].slice(0, 10);
    if (!files.length) return;
    if (files.some((f) => isVid(f) && f.size > VID_MAX_BYTES)) { s.toast(t('Vidéo trop lourde (1 Go au maximum)')); return; }
    keepAwake(true);
    // Une seule vidéo : découpage pendant l'envoi
    if (files.length === 1 && isVid(files[0])) {
      const f = files[0], url = URL.createObjectURL(f), n = await fileDuration(url);
      if (n && n < CLIP_MIN) { URL.revokeObjectURL(url); keepAwake(false); s.toast(t('Vidéo trop courte')); return; }
      setOne({ url, n, key: null, sent: 0, size: f.size });
      sendVid(f, (b) => alive.current && setOne((o) => (o ? { ...o, sent: b } : o)))
        .then((key) => alive.current && setOne((o) => (o ? { ...o, key } : o)))
        .catch(() => { if (alive.current) { setOne((o) => (o ? { ...o, err: true } : o)); s.toast(t('Envoi impossible. Réessaie.')); } })
        .finally(() => keepAwake(false));
      return;
    }
    const out: Block[] = [];
    try {
      for (const [i, f] of files.entries()) {
        const head = t('Envoi {i}/{n}', { i: i + 1, n: files.length });
        setUp(`${head}…`);
        if (isVid(f)) {
          const url = URL.createObjectURL(f), n = await fileDuration(url); URL.revokeObjectURL(url);
          if (n && n < CLIP_MIN) continue;
          const key = await sendVid(f, (b) => alive.current && setUp(`${head} · ${pct(b, f.size)}`));
          const e = Math.min(n || 15, 15);
          out.push({ k: 'vid', key, s: 0, e: Math.max(CLIP_MIN, Math.round(e * 10) / 10), ...(n ? { n: Math.round(n * 10) / 10 } : {}), fit: 'fit', pos: 0.5, snd: true } as BVid);
        } else if (f.type.startsWith('image/')) out.push({ k: 'photo', key: await uploadSmall('studio', await compressImage(f, 2048), {}), d: 3, m: 'in' });
      }
      if (alive.current) onAdd(out);
    } catch { if (alive.current) { s.toast(t('Envoi impossible. Réessaie.')); if (out.length) onAdd(out); } }
    finally { keepAwake(false); if (alive.current) setUp(null); }
  };
  if (one) return <Trimmer v={devSrc(one.n)} url={one.url} format={format} onClose={onClose}
    wait={one.err ? t('Envoi impossible. Réessaie.') : one.key ? null : t('Envoi de la vidéo… {p}', { p: pct(one.sent, one.size) })}
    onSave={(x) => one.key && onAdd([{ k: 'vid', key: one.key, ...(one.n ? { n: Math.round(one.n * 10) / 10 } : {}), ...x } as BVid])} />;
  return (
    <Sheet title={t('Photo ou vidéo de ton appareil')} onClose={onClose}>
      <label className={`btn block${up ? ' disabled' : ''}`}><Ico n="device" />{up ?? t('Choisir des photos ou des vidéos')}
        <input type="file" accept="image/*,video/*" multiple hidden disabled={!!up} onChange={(e) => { pickFiles(e.target.files); e.target.value = ''; }} /></label>
      <p className="muted" style={{ fontSize: 13 }}>{t('Une célébration, une affiche, une photo d’équipe… Une seule vidéo : tu choisis tout de suite le passage à garder. Plusieurs fichiers : ils sont ajoutés à la suite, tu ajustes ensuite.')}</p>
      <p className="muted" style={{ fontSize: 13 }}><Ico n="lock" size={13} /> {t('Ils restent privés : ils ne servent qu’à ce montage et sont effacés 48 h après la création de la vidéo. Vidéo : 1 Go au maximum.')}</p>
    </Sheet>
  );
}

/** Bibliothèque de transitions : chaque vignette montre l'effet (deux images A → B qui se répètent) */
/** Couleurs de la vague (gauche, droite) : celles d'un club suivi en un geste, ou au choix ; l'orange BeHoop reste au centre */
const WAVE_DEF: [string, string] = ['#f26a1b', '#3d8fdb'];
/** Couleurs de la vague d'un club : ses deux couleurs (la 2e remplacée par la 1re si elles sont trop proches) */
const near = (a: string, b: string) => { const x = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), y = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16)); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 60; };
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Le logo BeHoop (blanc) passe sur la couleur 1 : la plus foncée des deux si la 1re du club est trop claire */
const clubWave = (c: { c1: string; c2: string }): [string, string] => {
  const a = c.c1.toLowerCase(), b = /^#[0-9a-f]{6}$/i.test(c.c2) && !near(c.c1, c.c2) ? c.c2.toLowerCase() : a;
  return lum(a) > 0.6 && lum(b) < lum(a) ? [b, a] : [a, b];
};
/** Club du montage, deviné d'après ses passages de match et ses Moments : l'équipe de chaque vidéo, sinon parmi les deux
 *  clubs du match celui qu'on suit ou dont on est membre ; le plus présent l'emporte */
function montageClub(items: Block[], src: Sources | undefined, clubs: Club[] | undefined, mine: number[], myTeams: number[]): Club | null {
  if (!src || !clubs) return null;
  const byTeam = new Map<number, Club>();
  for (const c of clubs) for (const x of c.teams ?? []) byTeam.set(x.id, c);
  const own = new Set([...mine, ...myTeams.map((x) => byTeam.get(x)?.id ?? 0)]);
  const n = new Map<Club, number>();
  for (const b of items) {
    const vid = b.k === 'clip' ? b.v : b.k === 'moment' ? src.moments.find((m) => m.id === b.id)?.matchVideoId : undefined;
    const v = vid ? src.videos.find((x) => x.id === vid) : undefined;
    if (!v) continue;
    const c = v.team ? byTeam.get(v.team) : (() => { const l = [...new Set((v.teams ?? []).map((x) => byTeam.get(x)).filter((x): x is Club => !!x && own.has(x.id)))]; return l.length === 1 ? l[0] : undefined; })();
    if (c && /^#[0-9a-f]{6}$/i.test(c.c1)) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function WaveColors({ v, set, club, myTeams }: { v: [string, string] | null; set: (w: [string, string] | null) => void; club: Club | null; myTeams: number[] }) {
  const s = useSession();
  const idx = useAsync(() => loadIndex(), []);
  // Le club du montage d'abord, puis ceux de ses équipes et les clubs suivis
  const all = idx.data?.clubs ?? [];
  const clubs = [...new Set([club, ...all.filter((c) => (c.teams ?? []).some((x) => myTeams.includes(x.id))), ...all.filter((c) => s.followedClubs.includes(c.id))])]
    .filter((c): c is Club => !!c && /^#[0-9a-f]{6}$/i.test(c.c1)).filter((c, i, l) => l.findIndex((y) => y.id === c.id) === i);
  const [c1, c2] = v ?? WAVE_DEF;
  const of = clubWave;
  const same = (w: [string, string]) => w[0] === c1 && w[1] === c2;
  return <>
    <div className="group-title mt">{t('Couleurs de la vague')}</div>
    <div className="st-wavebar" style={{ '--w1': c1, '--w2': c2 } as React.CSSProperties} aria-hidden><span>{t('Couleur 1')}</span><span>{t('Couleur 2')}</span></div>
    <div className="chips mt">
      <button className={`chip${!v ? ' on' : ''}`} onClick={() => set(null)}><span className="st-wdots" style={{ '--w1': WAVE_DEF[0], '--w2': WAVE_DEF[1] } as React.CSSProperties} />BeHoop</button>
      {clubs.map((c) => { const w = of(c); return <button key={c.id} className={`chip${v && same(w) ? ' on' : ''}`} onClick={() => set(w)}>
        <span className="st-wdots" style={{ '--w1': w[0], '--w2': w[1] } as React.CSSProperties} />{c.short || c.name}</button>; })}
    </div>
    <div className="st-wpick">
      <label>{t('Couleur 1')}<input type="color" value={c1} onChange={(e) => set([e.target.value, c2])} /></label>
      <label>{t('Couleur 2')}<input type="color" value={c2} onChange={(e) => set([c1, e.target.value])} /></label>
    </div>
    <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>{t('Les mêmes couleurs pour toutes les vagues du montage. Le logo BeHoop passe sur la couleur 1.')}</p>
  </>;
}

function TransitionSheet({ cur, onClose, onPick, wave, setWave, club, myTeams }: { cur: TrId; onClose: () => void; onPick: (tr: TrId, all: boolean) => void; wave: [string, string] | null; setWave: (w: [string, string] | null) => void; club: Club | null; myTeams: number[] }) {
  const [sel, setSel] = useState<TrId>(cur);
  return (
    <Sheet title={t('Transition')} onClose={onClose}>
      <div className="st-trs" style={{ '--w1': wave?.[0] ?? '#f07a1a', '--w2': wave?.[1] ?? '#1f4fd1' } as React.CSSProperties}>{TRANSITIONS.map((x) => (
        <button key={x.id} className={`st-trt${sel === x.id ? ' on' : ''}`} aria-pressed={sel === x.id} onClick={() => setSel(x.id)}>
          <span className={`st-anim tr-${x.id}`} aria-hidden><i className="a">A</i><i className="b">B</i>{x.id === 'wave' && <i className="w" />}{/^fade(black|white)$/.test(x.id) && <i className="k" />}</span>
          <span className="st-trn">{t(x.label)}</span></button>))}</div>
      {sel === 'wave' && <WaveColors v={wave} set={setWave} club={club} myTeams={myTeams} />}
      <button className="btn block mt" onClick={() => onPick(sel, false)}>{t('Choisir')}</button>
      <button className="btn ghost block" onClick={() => onPick(sel, true)}>{t('Utiliser partout')}</button>
    </Sheet>
  );
}

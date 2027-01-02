// Studio BeHoop : le seul outil de montage libre (montages et best-of). L'image du montage reste toujours visible, la frise dessous,
// les réglages de l'élément choisi en bas (téléphone, petite tablette) ou à droite (grande tablette, ordinateur).
// #/studio : nouveau montage ; #/studio/{id} : montage enregistré ; #/bestof/nouveau : nouveau montage, choix de ses Moments ouvert.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE, type ReactNode } from 'react';
import { useSession } from '../lib/session';
import { loadIndex, teamIndex, teamLabel } from '../lib/data';
import * as D from '../lib/db';
import { api, ensureMediaCookie, mediaUrl } from '../lib/api';
import { Screen, Sheet, Skeleton, ErrorBox, useAsync } from '../ui/kit';
import { Ico, type IconName } from '../ui/icons';
import { t, tn } from '../lib/i18n';
import { haptic } from '../lib/util';
import { compressImage } from '../lib/media';
import { uploadSmall, uploadFile, keepAwake } from '../lib/upload';
import { thumbKey } from '../../../shared/library';
import { bestofVisibility, rendering, type BestofVis } from '../../../shared/bestof';
import { BEAT_OK, peaksAt, snapCuts } from '../../../shared/musicFit';
import { ownPlan, ownStyle, snapOwn, strongest, withHit, type OwnId, type OwnPlan } from '../../../shared/ownMusic';
import { ownPeaks } from '../lib/ownMusic';
import { AUTO_STYLES, autoEdit, fromHighlights, type AutoStyle } from '../../../shared/autoEdit';
import { PHOTO_MOVES, STUDIO_SECONDS, STUDIO_MAX_ITEMS, STUDIO_END, CLIP_MIN, CLIP_MAX, CARD_MIN, CARD_MAX, timeline, blockLen, retime, fmtTime,
  heard, type Block, type BClip, type BVid, type PhotoMove, type Studio as StudioData, type TrId } from '../../../shared/studio';
import { clubWave, dur, isLocal, montageClub, msg, posterStyle, secs, SfxPick, Dur, stopSfx, TextFields, TransitionPick, trLabel, uid, vName, type Draft, type Item, type Sources, type SrcMoment, type SrcVideo } from './studioLib';
import { DeviceSheet, fileDuration, MatchPicker, MatchRows, MomentPicker, PhotoPicker, Pic } from './StudioSheets';
import { Passage, type PassTab, type SrcCtl } from './StudioPassage';
import { Bars, MusicPanel, ownPick, placeTrack, tracksOf, waveOfTrack } from './StudioMusic';
import { lang } from '../lib/i18n';
import { OldPosters, PosterPanel, newPoster, posterTile } from './StudioPoster';
import Stage, { type StageCtl } from './StudioPreview';
const ImportSheet = lazy(() => import('./StudioImport'));

interface Meta { status: string; r2Key?: string; dirty?: boolean; progress?: number; purgedKeys?: string[] }
type Tool = 'auto' | 'add' | 'mus' | 'set';
const strip = (d: Draft): StudioData => ({ ...d, items: d.items.map(({ u: _u, ...b }) => b as Block) });
const EMPTY: Draft = { title: '', text: '', format: 'v', items: [], music: null, matchSound: true, endCard: true };
const useMedia = (q: string) => { const [m, setM] = useState(() => matchMedia(q).matches); useEffect(() => { const x = matchMedia(q), h = () => setM(x.matches); x.addEventListener('change', h); return () => x.removeEventListener('change', h); }, [q]); return m; };

export default function StudioPage({ id, moments: fromMoments }: { id?: string; /** best-of : choix de ses Moments ouvert d'entrée */ moments?: boolean }) {
  const s = useSession();
  const src = useAsync(async () => { await ensureMediaCookie().catch(() => {}); return api<Sources>('/studio/sources', {}); }, []);
  const [sid, setSid] = useState<string | null>(id && /^[a-f0-9]{16}$/.test(id) ? id : null);
  const [st, setSt] = useState<Draft>(EMPTY), stRef = useRef(st); stRef.current = st;
  const [meta, setMeta] = useState<Meta | null>(null), [loaded, setLoaded] = useState(!sid), [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle'), [busy, setBusy] = useState(false), [inFeed, setInFeed] = useState(true);
  // Ce qui est ouvert : un élément (u, « end » pour la carte de fin), sa transition, ou un outil
  const [sel, setSel] = useState<string | null>(null), [trOf, setTrOf] = useState<string | null>(null), [tool, setTool] = useState<Tool | null>(null), [tab, setTab] = useState<PassTab>('cut');
  const [pick, setPick] = useState<'clip' | 'moment' | 'photo' | 'device' | 'old' | null>(fromMoments ? 'moment' : null), [rep, setRep] = useState<string | null>(null);
  const [imp, setImp] = useState(false), [dupBusy, setDupBusy] = useState(false), [finish, setFinish] = useState(false), [beat, setBeat] = useState<'idle' | 'busy'>('idle'), [auto, setAuto] = useState<AutoStyle | null>(null);
  const [now, setNow] = useState(0), [playing, setPlaying] = useState(false);
  const stage = useRef<StageCtl | null>(null), srcCtl = useRef<SrcCtl | null>(null);
  const wide = useMedia('(min-width: 1000px)'), big = useMedia('(min-width: 1240px)');

  // Plein écran : barre d'onglets et menu de côté cachés, page figée
  useEffect(() => { document.documentElement.classList.add('sx-on'); return () => { document.documentElement.classList.remove('sx-on'); stopSfx(); }; }, []);
  // Appli installée sur un téléphone : la page peut s'arrêter au-dessus du bord de l'écran. Rien ne peut s'afficher plus bas → on mesure, sans jamais dépasser
  useEffect(() => { const h = document.documentElement, set = () => { const x = document.querySelector<HTMLElement>('.sx'), y = innerHeight > innerWidth ? Math.max(screen.width, screen.height) : 0;
      h.classList.toggle('sx-short', !!x && !!(navigator as { standalone?: boolean }).standalone && Math.min(screen.width, screen.height) < 500 && y - x.offsetHeight > 20); };
    set(); const o = new ResizeObserver(set); o.observe(h); addEventListener('resize', set); const k = setTimeout(set, 600); return () => { clearTimeout(k); o.disconnect(); removeEventListener('resize', set); h.classList.remove('sx-short'); }; }, []);
  useEffect(() => { document.title = `${st.title || t('Studio')} · BeHoop`; }, [st.title]);

  // Montage enregistré : chargé une fois ; avancement suivi en direct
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
  const locked = !!meta && rendering(meta);

  const moments = useMemo(() => new Map((src.data?.moments ?? []).map((m) => [m.id, m])), [src.data]);
  const videos = useMemo(() => new Map((src.data?.videos ?? []).map((v) => [v.id, v])), [src.data]);
  const ml = (m: string) => moments.get(m)?.net ?? 4;
  const tl = timeline(st.items, ml, st.endCard !== false), tooLong = tl.total > STUDIO_SECONDS + 0.5;
  // Musique sur mesure : refaite toute seule à chaque modification du montage
  const planOf = (m: OwnId) => ownPlan(m, st.items, ml, st.endCard !== false), ownId = ownStyle(st.music?.id)?.id, own = ownId && st.items.length ? planOf(ownId) : null;
  // Vague aux couleurs du club du montage, d'office tant qu'aucune couleur n'a été choisie (« BeHoop » = choix gardé)
  const idx = useAsync(() => loadIndex(), []), myTeams = [...s.privateTeams, ...s.followedTeams];
  const clubOf = (items: Block[]) => montageClub(items, src.data, idx.data?.clubs, s.followedClubs, myTeams), autoClub = clubOf(st.items);
  const waveOf = (d: Draft) => (d.wave !== undefined ? d.wave : (() => { const c = clubOf(d.items); return c ? clubWave(c) : undefined; })());

  // ---- Enregistrement automatique (brouillon) peu après chaque modification
  const first = useRef(true), pending = useRef<Promise<string | null> | null>(null), timer = useRef<number>(), sidRef = useRef(sid); sidRef.current = sid ?? sidRef.current;
  /** Ce qui est enregistré : sans les fichiers encore en cours d'envoi (ajoutés dès leur arrivée) */
  const toSave = (d: Draft) => ({ ...strip({ ...d, items: d.items.filter((b) => !isLocal(b)) }), wave: waveOf(d) });
  const save = async (d: Draft): Promise<string | null> => {
    setSaving('saving');
    // Premier enregistrement encore en cours : on attend son numéro (sinon deux brouillons seraient créés)
    if (pending.current) await pending.current.catch(() => null);
    try {
      const r = await api<{ id: string }>('/studio/save', { id: sidRef.current, studio: toSave(d) });
      // Pas de changement d'adresse ici : l'appli recrée l'écran quand l'adresse change (le brouillon reste dans le Vestiaire)
      if (!sidRef.current) { setSid(r.id); dispatchEvent(new Event('behoop:lib-changed')); }
      sidRef.current = r.id; setSaving('saved'); return r.id;
    } catch (e) { setSaving('error'); s.toast(msg(e)); return null; }
  };
  const saveRef = useRef(save); saveRef.current = save;
  const flush = () => { if (!timer.current) return pending.current; clearTimeout(timer.current); timer.current = undefined; return (pending.current = saveRef.current(stRef.current)); };
  useEffect(() => {
    if (!loaded) return;
    if (first.current) { first.current = false; return; }
    if (locked || (!sidRef.current && !st.items.some((b) => !isLocal(b)))) return;
    clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 900);
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
  // Écran quitté juste après une modification : elle est enregistrée quand même
  useEffect(() => () => { void flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Modifier, annuler, rétablir (tag : gestes continus regroupés en une seule étape)
  const hist = useRef<{ past: Draft[]; fut: Draft[]; tag: string; at: number }>({ past: [], fut: [], tag: '', at: 0 });
  const upd = (f: (d: Draft) => Draft, tag = '') => {
    if (locked) return; const cur = stRef.current, nx = f(cur), h = hist.current, n = Date.now(); if (nx === cur) return;
    if (!(tag && tag === h.tag && (n - h.at < 1200 || /\d{10}$/.test(tag)))) h.past = [...h.past.slice(-79), cur];
    h.tag = tag; h.at = n; h.fut = []; stRef.current = nx; setSt(nx);
  };
  const back = (from: 'past' | 'fut') => { const h = hist.current, to = from === 'past' ? 'fut' : 'past', x = h[from].at(-1); if (!x || locked) return;
    haptic(); h[from] = h[from].slice(0, -1); h[to] = [...h[to], stRef.current]; h.tag = ''; stRef.current = x; setSt(x); };
  const setItem = (u: string, f: (b: Item) => Item, tag?: string) => upd((d) => ({ ...d, items: d.items.map((x) => (x.u === u ? f(x) : x)) }), tag ? `${u}:${tag}` : '');
  const open = (o: { sel?: string | null; tr?: string | null; tool?: Tool | null }) => { setSel(o.sel ?? null); setTrOf(o.tr ?? null); setTool(o.tool ?? null); };
  const addItems = (bs: Block[], tr: TrId = 'fade') => {
    if (!bs.length) return; haptic(); const at = rep; setRep(null);
    const nw = bs.map((b) => ({ tr, ...b, u: uid() }) as Item);
    if (stRef.current.items.length + nw.length - (at ? 1 : 0) > STUDIO_MAX_ITEMS) s.toast(t('{n} éléments au maximum', { n: STUDIO_MAX_ITEMS }));
    upd((d) => { const i = at ? d.items.findIndex((x) => x.u === at) : -1;
      // Remplacement : les nouveaux éléments prennent la place de l'ancien (et gardent sa transition)
      if (i >= 0) { const o = d.items[i].tr; if (o) nw[nw.length - 1].tr = o; return { ...d, items: [...d.items.slice(0, i), ...nw, ...d.items.slice(i + 1)].slice(0, STUDIO_MAX_ITEMS) }; }
      return { ...d, items: [...d.items, ...nw].slice(0, STUDIO_MAX_ITEMS) }; });
    const i = stRef.current.items.findIndex((x) => x.u === nw[0].u); if (i < 0) return;
    if (nw.length === 1) { setTab('cut'); open({ sel: nw[0].u }); goTo.current = timeline(stRef.current.items, ml).starts[i] + 0.01; } else open({});
  };
  // Élément ajouté : l'aperçu va dessus dès qu'il le connaît
  const goTo = useRef<number | null>(null);
  const selNow = useRef(sel); selNow.current = sel;
  useEffect(() => { const x = goTo.current; if (x == null) return; goTo.current = null; setNow(x); stage.current?.seek(x);
    const b = stRef.current.items.find((y) => y.u === sel); if (b && holdOf(b) > 0.1) setTimeout(() => { if (selNow.current === b.u) demo(b.u); }, 300); }, [st]);
  const addMatch = (v: SrcVideo) => { const q1 = v.chapters.find((c) => /^Q|^1/.test(c.title))?.start ?? 0; addItems([{ k: 'clip', v: v.id, s: q1, e: Math.min(v.duration || q1 + 5, q1 + 5), fit: stRef.current.format === 'v' ? 'full' : 'fit', pos: 0.5, snd: true }]); };
  const move = (u: string, k: -1 | 1) => upd((d) => { const n = [...d.items], i = n.findIndex((x) => x.u === u), j = i + k; if (i < 0 || j < 0 || j >= n.length) return d; [n[i], n[j]] = [n[j], n[i]]; return { ...d, items: n }; });
  /** Vignette glissée à une autre place de la frise */
  const place = (u: string, to: number) => upd((d) => { const i = d.items.findIndex((x) => x.u === u); if (i < 0 || i === to) return d; const n = [...d.items], [x] = n.splice(i, 1); n.splice(to, 0, x); return { ...d, items: n }; });
  const remove = (u: string) => { haptic(); upd((d) => ({ ...d, items: d.items.filter((x) => x.u !== u) })); open({}); };
  const dupItem = (u: string) => { if (st.items.length >= STUDIO_MAX_ITEMS) return; const n = uid(); upd((d) => { const i = d.items.findIndex((x) => x.u === u); return { ...d, items: [...d.items.slice(0, i + 1), { ...d.items[i], u: n }, ...d.items.slice(i + 1)] }; }); open({ sel: n }); };

  // ---- Fichiers de l'appareil : posés tout de suite, envoyés l'un après l'autre pendant qu'on monte
  const [ups, setUps] = useState<Record<string, { p: number; err?: boolean }>>({}), files = useRef(new Map<string, { file: File; video: boolean }>()), queue = useRef<Promise<void>>(Promise.resolve()), left = useRef(0), alive = useRef(true), abort = useRef(new AbortController());
  useEffect(() => { alive.current = true; return () => { alive.current = false; abort.current.abort(); keepAwake(false); files.current.forEach((_, u) => URL.revokeObjectURL(u)); }; }, []);
  const send = (url: string) => {
    const f = files.current.get(url); if (!f) return;
    left.current++; keepAwake(true); setUps((x) => ({ ...x, [url]: { p: 0 } }));
    queue.current = queue.current.then(async () => {
      try {
        // Envoi toujours neuf (un fichier déjà envoyé a pu être effacé depuis : on ne reprend pas son ancienne clé)
        const key = f.video ? await uploadFile('studio', f.file, { studio: true }, (n) => alive.current && setUps((x) => ({ ...x, [url]: { p: Math.min(99, Math.floor((n / Math.max(1, f.file.size)) * 100)) } })), abort.current.signal, `studio:${f.file.name}:${f.file.size}:${Date.now()}`)
          : await uploadSmall('studio', await compressImage(f.file, 2048), {});
        if (!alive.current) return;
        // Partout où le fichier est utilisé, y compris dans l'historique
        const fix = (d: Draft): Draft => (d.items.some((b) => (b.k === 'photo' || b.k === 'vid') && b.key === url) ? { ...d, items: d.items.map((b) => ((b.k === 'photo' || b.k === 'vid') && b.key === url ? { ...b, key } : b)) } : d);
        const h = hist.current; h.past = h.past.map(fix); h.fut = h.fut.map(fix); stRef.current = fix(stRef.current); setSt(stRef.current);
        setUps(({ [url]: _x, ...o }) => o);
      } catch { if (alive.current) { setUps((x) => ({ ...x, [url]: { p: 0, err: true } })); s.toast(t('Envoi impossible. Réessaie.')); } }
      finally { if (!--left.current) keepAwake(false); }
    });
  };
  const addFiles = async (fl: { file: File; video: boolean }[]) => {
    setPick(null); const bs: Block[] = [], urls: string[] = [];
    for (const f of fl) {
      const url = URL.createObjectURL(f.file);
      if (!f.video) { files.current.set(url, f); urls.push(url); bs.push({ k: 'photo', key: url, d: 3, m: 'in' }); continue; }
      const n = await fileDuration(url); if (n && n < CLIP_MIN) { URL.revokeObjectURL(url); s.toast(t('Vidéo trop courte')); continue; }
      files.current.set(url, f); urls.push(url);
      bs.push({ k: 'vid', key: url, s: 0, e: Math.max(CLIP_MIN, Math.round(Math.min(n || 5, 15) * 10) / 10), ...(n ? { n: Math.floor(n * 10) / 10 } : {}), fit: 'fit', pos: 0.5, snd: true });
    }
    addItems(bs); urls.forEach(send);
  };
  const upErr = Object.values(ups).some((x) => x.err), upN = Object.keys(ups).filter((u) => st.items.some((b) => isLocal(b) && (b as BVid).key === u)).length;

  // ---- Caler les coupes sur le rythme : jamais appliqué si le rythme n'est pas net
  const maxOf = (b: Block) => (b.k === 'clip' ? videos.get(b.v)?.duration || 1e6 : b.k === 'vid' ? b.n || 1e6 : 1e6);
  const snap = async (d: Draft): Promise<{ items: Item[]; n: number } | null> => {
    const m = d.music, o = ownStyle(m?.id); if (o) return snapOwn(o.id, d.items, ml, d.endCard !== false, maxOf); if (!m?.audio) return null;
    const { trackBeat } = await import('../lib/beat'), s0 = Math.max(0, m.start), b0 = await trackBeat(m.audio, s0, timeline(d.items, ml).total), b = b0 && { ...b0, offset: b0.offset + s0 - m.start };
    if (!b || b.conf < BEAT_OK) return null;
    const r = snapCuts(d.items, b, ml, maxOf); return { items: r.items as Item[], n: r.n };
  };
  const onBeat = async () => {
    setBeat('busy');
    try { const r = await snap(stRef.current); if (!r) s.toast(t('Rythme pas assez net dans cet extrait : coupes laissées telles quelles.')); else { upd((d) => ({ ...d, items: r.items })); s.toast(tn(r.n, '{n} coupe calée sur le rythme', '{n} coupes calées sur le rythme')); } }
    catch { s.toast(t('Morceau impossible à analyser ici : coupes laissées telles quelles.')); } finally { setBeat('idle'); }
  };
  // ---- Monte pour moi : une seule étape à annuler
  const runAuto = async (style: AutoStyle, v?: SrcVideo) => {
    const S = AUTO_STYLES.find((x) => x.id === style)!; setAuto(style); stage.current?.pause();
    try {
      let d = stRef.current;
      if (v) d = { ...d, title: d.title || vName(v), items: fromHighlights({ ...v }, v.highlights ?? [], style, d.format).map((b) => ({ ...b, u: uid() }) as Item) };
      const r = autoEdit(strip(d).items, style, { title: d.title, videos: [...videos.values()] });
      d = { ...d, items: r.items.map((b) => ({ ...b, u: uid() }) as Item), end: d.end ?? r.end };
      const { total, starts } = timeline(d.items, ml);
      if (!d.music && S.own.length) {
        const h = d.items.some((b) => b.hit != null) ? null : strongest(d.items, [...videos.values()], ml);
        d = { ...d, music: ownPick(S.own[Math.floor(Math.random() * S.own.length)]), items: h ? withHit(d.items, h.i, h.hit) : d.items };
      } else if (!d.music) { const l = await tracksOf(S.mood).catch(() => null), fit = (l?.tracks ?? []).filter((x) => x.duration >= total && x.voice !== true).slice(0, 12), tr = fit[Math.floor(Math.random() * fit.length)]; if (tr) d = { ...d, music: await placeTrack(tr, total, starts) }; }
      if (d.music) d = { ...d, music: { ...d.music, mix: S.mix } };
      if (S.snap && d.music) { const k = await snap(d).catch(() => null); if (k) d = { ...d, items: k.items }; }
      upd(() => d); open({}); setNow(0); s.toast(t('Montage proposé : tout reste modifiable, « Annuler » revient en arrière.')); setTimeout(() => stage.current?.seek(0), 300);
    } catch (e) { s.toast(msg(e)); } finally { setAuto(null); }
  };

  const duplicate = async () => {
    if (dupBusy) return; setDupBusy(true);
    try {
      await flush();
      const r = await api<{ id: string }>('/studio/save', { from: sid, studio: { ...toSave(st), title: `${st.title || t('Montage')} (${t('copie')})`.slice(0, 80) } });
      dispatchEvent(new Event('behoop:lib-changed')); s.toast(t('Copie créée : tu peux la modifier.')); location.hash = `/studio/${r.id}`;
    } catch (e) { s.toast(msg(e)); } finally { setDupBusy(false); }
  };
  const render = async () => {
    if (busy) return; setBusy(true); stage.current?.pause();
    try {
      clearTimeout(timer.current); timer.current = undefined;
      const rid = await save(stRef.current); if (!rid) { setBusy(false); return; }
      await api('/studio/render', { id: rid, inFeed });
      dispatchEvent(new Event('behoop:lib-changed')); location.hash = `/bestof/${rid}`;
    } catch (e) { s.toast(msg(e)); setBusy(false); }
  };

  const purged = new Set(meta?.purgedKeys ?? []), isGone = (b: Block) => (b.k === 'photo' || b.k === 'vid') && purged.has(b.key);
  const notes = st.items.filter((x) => x.k === 'note').length, gone = st.items.filter(isGone).length, hasMedia = st.items.some((x) => x.k !== 'text' && x.k !== 'note');
  const vis = whoSees(st.items, videos, moments);
  const teamName = useAsync(async () => { if (vis?.visibility !== 'team' || !vis.teamIdPrivate) return ''; const e = (await teamIndex()).get(vis.teamIdPrivate); return e ? `${e.club.short || e.club.name} · ${teamLabel(e.team)}` : ''; }, [vis?.visibility, vis?.teamIdPrivate]);
  const why = upErr ? t('Un fichier n’a pas pu être envoyé : touche-le sur la frise') : upN ? tn(upN, 'Envoi de {n} fichier en cours…', 'Envoi de {n} fichiers en cours…') : gone ? tn(gone, 'Remplace d’abord {n} fichier effacé', 'Remplace d’abord {n} fichiers effacés')
    : notes ? tn(notes, 'Complète d’abord {n} élément « À compléter »', 'Complète d’abord {n} éléments « À compléter »') : !hasMedia ? t('Ajoute au moins un passage, un Moment, une photo ou une affiche') : tooLong ? t('Trop long : retire un élément ou raccourcis des passages.') : '';

  // ---- Clavier (ordinateur) : espace, flèches, Ctrl+Z / Ctrl+Maj+Z, Suppr, Échap
  const toggle = () => { demoTo.current = null; (srcCtl.current ?? stage.current)?.toggle(); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (document.querySelector('.sheet') || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range') return;
    const z = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), i = st.items.findIndex((x) => x.u === sel);
    if (z && k === 'z') { e.preventDefault(); back(e.shiftKey ? 'fut' : 'past'); } else if (z && k === 'y') { e.preventDefault(); back('fut'); } else if (z || e.altKey) return;
    else if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (/^arrow(left|right)$/.test(k) && (e.target as HTMLElement).tagName !== 'INPUT') { const n = st.items[Math.max(0, Math.min(st.items.length - 1, i + (k === 'arrowright' ? 1 : -1)))]; if (n) { e.preventDefault(); choose(n.u); } }
    else if ((k === 'delete' || k === 'backspace') && i >= 0) { e.preventDefault(); remove(st.items[i].u); } else if (k === 'escape') open({});
  };
  // Espace : géré au clavier seulement ici (un bouton gardant le focus ne doit pas se déclencher en plus)
  useEffect(() => { const h = (e: KeyboardEvent) => keys.current(e), u = (e: KeyboardEvent) => { if (e.code === 'Space' && (e.target as HTMLElement).tagName === 'BUTTON' && !document.querySelector('.sheet')) e.preventDefault(); }; addEventListener('keydown', h); addEventListener('keyup', u); return () => { removeEventListener('keydown', h); removeEventListener('keyup', u); }; }, []);

  /** Montre l'animation de l'élément depuis son début, puis s'arrête quand tout est en place (à cet instant, on voit ce qu'on modifie) */
  const demoTo = useRef<number | null>(null), holdOf = (b: Block) => ((b.k === 'poster' || (b.k === 'text' && b.fx)) ? b.d * 0.75 : 0.01);
  const demo = (u: string) => setTimeout(() => { const l = stRef.current, i = l.items.findIndex((x) => x.u === u), a = u === 'end' ? timeline(l.items, ml).total - STUDIO_END : timeline(l.items, ml).starts[i], b = l.items[i]; if (a == null || (!b && u !== 'end')) return; demoTo.current = a + (b ? holdOf(b) : STUDIO_END - 0.4); stage.current?.seek(a, true); }, 60);
  const onStage = (x: number) => { setNow(x); const z = demoTo.current; if (z != null && x >= z) { demoTo.current = null; stage.current?.pause(); } };
  const startOf = (u: string) => (u === 'end' ? Math.max(0, tl.total - STUDIO_END) : tl.starts[st.items.findIndex((x) => x.u === u)] ?? 0);
  /** Choisir un élément de la frise (at : instant touché) */
  const choose = (u: string, at?: number) => { const b0 = st.items.find((x) => x.u === u), a = b0 && holdOf(b0) > 0.1 ? startOf(u) + holdOf(b0) : at ?? startOf(u) + 0.01; demoTo.current = null; stage.current?.pause(); srcCtl.current?.pause(); setNow(a); stage.current?.seek(a); if (u !== sel || trOf || tool) { haptic(); open({ sel: u }); } };
  const scrubTo = (x: number) => { demoTo.current = null; setNow(x); stage.current?.seek(x); if (sel) open({}); };

  if (missing) return <Screen title={t('Studio')} back="#/vestiaire" narrow><ErrorBox msg={t('Montage introuvable.')} /></Screen>;
  if (!loaded || (src.loading && !src.data)) return <div className="sx"><Top title={t('Studio')} /><div className="sx-wait"><Skeleton h={300} n={1} /></div></div>;

  const item = st.items.find((x) => x.u === sel), trItem = st.items.find((x) => x.u === trOf), iSel = item ? st.items.indexOf(item) : -1;
  const panelTool: Tool | null = locked ? null : tool ?? (wide && !item && sel !== 'end' && !trItem ? (st.items.length ? 'mus' : 'add') : null);
  const passage = item && (item.k === 'clip' ? videos.has(item.v) : item.k === 'vid') && !isGone(item) && !locked ? (item as Item & (BClip | BVid)) : null, up = item && isLocal(item) ? ups[(item as BVid).key] : undefined;
  const close = <button className="icon-btn" onClick={() => open({})} aria-label={t('Fermer')}><Ico n="close" /></button>;
  const head = (title: string, u?: string) => <div className="sx-head"><b className="ellipsis">{title}</b>{u && <button className="icon-btn sx-del" onClick={() => remove(u)} aria-label={t('Supprimer')}><Ico n="trash" /></button>}{(!wide || sel || trOf || tool) && close}</div>;
  const acts = (b: Item) => <>
    {up && <div className={`sx-up${up.err ? ' bad' : ''}`}>{up.err ? <><span>{t('Envoi impossible. Réessaie.')}</span><button className="btn small" onClick={() => send((b as BVid).key)}>{t('Réessayer')}</button></> : <span>{t('Envoi en cours : {n} %. Tu peux continuer à monter.', { n: up.p })}</span>}</div>}
    <div className="sx-acts">
      <button onClick={() => move(b.u, -1)} disabled={iSel === 0}><Ico n="chevLeft" />{t('Plus tôt')}</button>
      <button onClick={() => move(b.u, 1)} disabled={iSel === st.items.length - 1}><Ico n="chevRight" />{t('Plus tard')}</button>
      <button onClick={() => open({ tr: b.u })}><Ico n="transition" />{t('Transition')}</button>
      <button onClick={() => dupItem(b.u)}><Ico n="copy" />{t('Dupliquer')}</button>
      <button onClick={() => { setRep(b.u); open({ tool: 'add' }); }}><Ico n="image" />{t('Remplacer')}</button></div></>;

  let panel: ReactNode = null;
  if (locked) panel = <div className="sx-pan"><a className="banner" href={`#/bestof/${sid}`}><Ico n="hourglass" /><div style={{ flex: 1 }}><b>{t('Montage en cours : {n} %', { n: meta?.progress ?? 0 })}</b>
    <div className="muted" style={{ fontSize: 13 }}>{t('Tu pourras le modifier quand il sera prêt.')}</div></div><Ico n="chevRight" /></a></div>;
  else if (trItem) panel = <div className="sx-pan">{head(t('Transition'))}<TransitionPick cur={trItem.tr ?? 'cut'} wave={waveOf(st) ?? null} club={autoClub} myTeams={myTeams} setWave={(wave) => upd((d) => ({ ...d, wave }), 'wave')}
    onPick={(tr, all) => { haptic(); const at = startOf(trItem.u) + blockLen(trItem, ml); upd((d) => ({ ...d, items: d.items.map((x) => (all || x.u === trItem.u ? { ...x, tr } : x)) })); if (all) s.toast(t('Même transition partout')); else setTimeout(() => stage.current?.seek(Math.max(0, at - 1.3), true), 350); }} /></div>;
  else if (sel === 'end') panel = <div className="sx-pan"><div className="sx-head"><b className="ellipsis">{t('Carte de fin')}</b><button className="icon-btn sx-del" aria-label={t('Supprimer')} onClick={() => { upd((d) => ({ ...d, endCard: false })); open({}); }}><Ico n="trash" /></button>{close}</div>
    <TextFields empty x={st.end ?? { t: st.title, st: 'impact', bg: 'black' }} set={(p, tag) => { upd((d) => ({ ...d, end: { ...(d.end ?? { t: d.title, st: 'impact', bg: 'black' }), ...p } }), tag && `end-${tag}`); if (!tag) demo('end'); }}
      hint={t('Passe à la ligne où tu veux couper le texte. Vide : le logo seul.')} placeholder={t('Ex. MERCI POUR CETTE SAISON !')} /></div>;
  else if (item && !passage) panel = <div className="sx-pan">{head(nameOf(item, videos, moments), item.u)}
    {item.k === 'note' || isGone(item) || (item.k === 'clip' && !videos.has(item.v)) || (item.k === 'moment' && !moments.has(item.id)) ? <>
      {item.k === 'note' && <div className="st-notebox"><Ico n="alert" /><p>{item.t}</p></div>}
      <p className="sx-hint">{item.k === 'note' ? t('Ce repère vient de ton plan. Remplace-le par un passage, un Moment, une photo ou une vidéo de ton appareil, une affiche animée ou un écran de texte.') : isGone(item) ? t('Les fichiers envoyés depuis ton appareil sont effacés 48 h après la création de la vidéo. Envoie-le à nouveau ou choisis autre chose.') : t('Cette source n’existe plus. Remplace-la ou retire-la.')}</p>
      <button className="btn block" onClick={() => { setRep(item.u); open({ tool: 'add' }); }}><Ico n="plus" />{t('Remplacer par…')}</button></>
    : item.k === 'photo' ? <><div className="sx-cols"><div><div className="group-title">{t('Mouvement')}</div>
        <div className="seg">{PHOTO_MOVES.map((y) => <button key={y.id} className={(item.m ?? 'in') === y.id ? 'on' : ''} onClick={() => setItem(item.u, (x) => ({ ...x, m: y.id as PhotoMove }) as Item)}>{t(y.label)}</button>)}</div></div>
        <div><Dur v={item.d} set={(d) => setItem(item.u, (x) => ({ ...x, d }) as Item)} /></div></div><SfxPick v={item.sfx} set={(sfx) => setItem(item.u, (x) => ({ ...x, sfx }) as Item)} />{acts(item)}</>
    : item.k === 'poster' ? <><PosterPanel key={item.u} x={item.p} src={src.data} clubs={idx.data?.clubs ?? []} myTeams={myTeams} set={(f, tag) => { setItem(item.u, (x) => (x.k === 'poster' ? { ...x, p: f(x.p) } : x) as Item, tag); if (tag === 'look') demo(item.u); }} />
        <Dur v={item.d} set={(d) => setItem(item.u, (x) => ({ ...x, d }) as Item)} /><SfxPick v={item.sfx} set={(sfx) => setItem(item.u, (x) => ({ ...x, sfx }) as Item)} />{acts(item)}</>
    : item.k === 'text' ? <><TextFields key={item.u} x={item} set={(p, tag) => { setItem(item.u, (x) => ({ ...x, ...p }) as Item, tag); if (!tag) demo(item.u); }} hint={t('Passe à la ligne où tu veux couper le texte.')} placeholder={t('Ex. UNE SAISON. UN GROUPE. UN RÊVE.')} />
        <Dur v={item.d} set={(d) => setItem(item.u, (x) => ({ ...x, d }) as Item)} /><SfxPick v={item.sfx} set={(sfx) => setItem(item.u, (x) => ({ ...x, sfx }) as Item)} />{acts(item)}</>
    : <><p className="sx-hint">{t('Ce Moment est repris tel que tu l’as monté.')} {item.k === 'moment' && <a href={`#/video/${moments.get(item.id)!.matchVideoId}/m-${item.id}`}>{t('Ouvrir le Moment')}</a>}</p><SfxPick v={item.sfx} set={(sfx) => setItem(item.u, (x) => ({ ...x, sfx }) as Item)} />{acts(item)}</>}
  </div>;
  else if (!passage && panelTool) panel = <div className="sx-pan">{head(panelTool === 'auto' ? t('Monte pour moi') : panelTool === 'add' ? (rep ? t('Remplacer par…') : t('Ajouter')) : panelTool === 'mus' ? t('Musique') : t('Réglages'))}
    {panelTool === 'add' && <div className="sx-add">
      {([['clip', 'video', t('Passage d’un match')], ['moment', 'bolt', t('Moment')], ['device', 'device', t('Photo ou vidéo de ton appareil')], ['photo', 'image', t('Photo de ta galerie BeHoop')], ['poster', 'sparkles', t('Affiche animée')], ['old', 'copy', t('Une de mes affiches')], ['text', 'text', t('Écran de texte')]] as const).map(([k, ic, l]) =>
        <button key={k} disabled={!rep && st.items.length >= STUDIO_MAX_ITEMS} onClick={() => (k === 'text' ? addItems([{ k: 'text', t: t('Ton texte'), st: 'impact', bg: 'black', fx: 'slam', d: 3 }]) : k === 'poster' ? addItems([{ k: 'poster', p: newPoster(st.items, src.data, idx.data?.clubs ?? [], autoClub, myTeams, s.followedClubs, lang()), d: 5, sfx: 'impact' }]) : setPick(k))}><Ico n={ic} />{l}</button>)}
      <button onClick={() => setImp(true)}><Ico n="folder" />{t('Importer un plan (Excel)')}</button></div>}
    {panelTool === 'auto' && <AutoPanel has={hasMedia} videos={src.data?.videos ?? []} busy={auto} run={runAuto} />}
    {panelTool === 'mus' && <MusicPanel music={st.music ?? null} playing={playing} total={tl.total} now={now} own={own} planOf={planOf} onHit={(i, hit) => upd((d) => ({ ...d, items: withHit(d.items, i, hit) }))} cuts={st.items.map((b, i) => ({ at: tl.starts[i], len: blockLen(b, ml), hit: b.hit, name: nameOf(b, videos, moments) }))} matchSound={st.matchSound !== false} beat={beat} onBeat={() => void onBeat()} pauseStage={() => stage.current?.pause()}
      set={(f, tag) => upd((d) => { const m = f(d.music ?? null), { mute, ...y } = d; return mute && (m ? m.id !== d.music?.id : mute === 'music') ? { ...y, music: m } : { ...d, music: m }; }, tag)} mute={st.mute} setMute={(m) => upd((d) => { const { mute: _m, ...y } = d; return m ? { ...y, mute: m } : y; })} setMatchSound={(x) => upd((d) => ({ ...d, matchSound: x }))} />}
    {panelTool === 'set' && <div className="sx-cols"><div className="st-form">
        <label>{t('Titre')}<TitleField v={st.title} set={(x) => upd((d) => ({ ...d, title: x }), 'title')} /></label>
        <div className="seg mt" role="tablist" aria-label={t('Format')}>{([['v', t('Vertical'), t('Réseaux, Shorts')], ['h', t('Horizontal'), t('YouTube, TV')]] as const).map(([k, a, b]) => (
          <button key={k} role="tab" aria-selected={st.format === k} className={st.format === k ? 'on' : ''} onClick={() => upd((d) => ({ ...d, format: k }))}><span className={`st-fmt ${k}`} aria-hidden />{a}<small className="st-fmt-sub">{b}</small></button>))}</div></div>
      <div><div className="group"><label className="row"><div className="grow">{t('Carte de fin BeHoop')}<div className="sub">{t('Ton texte et le logo, 2,5 s')}</div></div>
          <input type="checkbox" className="switch" checked={st.endCard !== false} onChange={(e) => upd((d) => ({ ...d, endCard: e.target.checked }))} /></label>
        <button className="row" onClick={() => setImp(true)}><Ico n="folder" /><div className="grow">{t('Importer un plan (Excel)')}</div><span className="chev">›</span></button>
        {sid && <button className="row" disabled={dupBusy} onClick={() => void duplicate()}><Ico n="copy" /><div className="grow">{t('Dupliquer ce montage')}</div><span className="chev">›</span></button>}
        {meta?.r2Key && <a className="row" href={`#/bestof/${sid}`}><Ico n="play" /><div className="grow">{t('Voir la vidéo montée')}</div><span className="chev">›</span></a>}</div></div></div>}
  </div>;
  const tools: [Tool, IconName, string][] = [['auto', 'sparkles', wide ? t('Monte pour moi') : t('Auto')], ['add', 'plus', t('Ajouter')], ['mus', 'music', t('Musique')], ['set', 'edit', t('Réglages')]];
  const stopPick = () => { setPick(null); setRep(null); };
  return (
    <div className={`sx${panel || passage ? ' has' : ''}`}>
      <Top title={st.title || t('Nouveau montage')} onTitle={() => !locked && open({ tool: 'set' })} saved={saving}>
        <button className="icon-btn" disabled={!hist.current.past.length || locked} onClick={() => back('past')} aria-label={t('Annuler')} title={t('Annuler')}><Ico n="undo" /></button>
        <button className="icon-btn" disabled={!hist.current.fut.length || locked} onClick={() => back('fut')} aria-label={t('Rétablir')} title={t('Rétablir')}><Ico n="redo" /></button>
        <button className="btn small sx-cta" disabled={locked || !st.items.length} onClick={() => { stage.current?.pause(); srcCtl.current?.pause(); setFinish(true); }}>{meta?.r2Key ? t('Mettre à jour') : t('Créer')}</button>
      </Top>
      {big && <Library src={src.data} disabled={locked || st.items.length >= STUDIO_MAX_ITEMS} onMatch={addMatch} onMoment={(m) => addItems([{ k: 'moment', id: m }])} onPhoto={(key) => addItems([{ k: 'photo', key, d: 3, m: 'in' }])} />}
      <div className={`sx-pre${passage && (tab === 'cut' || tab === 'frame') ? ' off' : ''}`}>
        {st.items.length ? <Stage st={{ ...heard(strip(st)), wave: waveOf(st) }} id={sid} own={st.mute ? null : own} videos={videos} moments={moments} ctl={stage} onTime={onStage} onPlaying={(p) => { if (!srcCtl.current) setPlaying(p); }} />
          : <div className="sx-empty"><Ico n="film" /><b>{t('Ton montage commence ici')}</b><p>{t('Laisse BeHoop proposer un montage, ou choisis toi-même tes passages.')}</p>
            {src.error ? <ErrorBox msg={src.error} retry={src.reload} /> : <><button className="btn" onClick={() => open({ tool: 'auto' })}><Ico n="sparkles" />{t('Monte pour moi')}</button><button className="btn secondary" onClick={() => open({ tool: 'add' })}><Ico n="plus" />{t('Ajouter')}</button></>}</div>}
      </div>
      {passage && <Passage key={passage.u} b={passage} v={passage.k === 'clip' ? videos.get(passage.v) : undefined} format={st.format} start={tl.starts[iSel]} now={now} tab={tab} setTab={setTab}
        set={(f, tag) => setItem(passage.u, (x) => ({ ...f(x as unknown as BClip), u: x.u }) as Item, tag)} head={head(nameOf(passage, videos, moments), passage.u)} foot={acts(passage)} stage={stage} ctl={srcCtl} onTime={setNow} onPlaying={setPlaying} />}
      {panel}
      <Strip st={st} own={own} tl={tl} ml={ml} now={now} playing={playing} sel={sel} trOf={trOf} videos={videos} moments={moments} ups={ups} isGone={isGone} locked={locked} maxOf={maxOf} toggle={toggle} place={place} choose={choose} scrubTo={scrubTo} pause={() => { stage.current?.pause(); srcCtl.current?.pause(); }}
        openTr={(u) => { haptic(); open({ tr: u }); }} openMusic={() => { haptic(); open({ tool: 'mus' }); }} resize={(u, f, tag) => setItem(u, f, tag)} />
      <nav className="sx-bar" aria-label={t('Outils')}>{tools.map(([k, ic, l]) => <button key={k} className={`${k === 'auto' ? 'au' : ''}${panelTool === k ? ' on' : ''}`} disabled={locked} onClick={() => { haptic(); setRep(null); open({ tool: k }); }}><Ico n={ic} /><span>{l}</span></button>)}</nav>

      {pick === 'clip' && <MatchPicker videos={src.data?.videos ?? []} loading={src.loading} onClose={stopPick} onPick={(v) => { setPick(null); addMatch(v); }} />}
      {pick === 'moment' && <MomentPicker list={src.data?.moments ?? []} loading={src.loading} onClose={stopPick} onPick={(ids) => { setPick(null); addItems(ids.map((x) => ({ k: 'moment', id: x })), fromMoments ? 'wave' : 'fade'); }} />}
      {pick === 'photo' && <PhotoPicker list={src.data?.photos ?? []} onClose={stopPick} onPick={(l) => { setPick(null); addItems(l.map((key) => ({ k: 'photo', key, d: 3, m: 'in' }))); }} />}
      {pick === 'old' && s.user && <OldPosters uid={s.user.uid} here={sid} onClose={stopPick} onPick={(x) => { setPick(null); addItems([{ k: 'poster', p: x.p, d: x.d, ...(x.sfx ? { sfx: x.sfx } : {}) }]); }} />}
      {pick === 'device' && <DeviceSheet onClose={stopPick} onFiles={(f) => void addFiles(f)} />}
      {imp && <Suspense fallback={null}><ImportSheet videos={src.data?.videos ?? []} hasItems={st.items.length > 0} onClose={() => setImp(false)}
        onImport={(bs, mode, title) => { haptic(); upd((d) => ({ ...d, title: d.title || title || '', items: [...(mode === 'replace' ? [] : d.items), ...bs.map((b) => ({ tr: 'fade' as TrId, ...b, u: uid() }) as Item)].slice(0, STUDIO_MAX_ITEMS) })); setImp(false); open({}); }} /></Suspense>}
      {finish && <Sheet title={meta?.r2Key ? t('Mettre à jour la vidéo') : t('Créer la vidéo')} onClose={() => setFinish(false)}>
        <div className="st-form"><label>{t('Titre')}<TitleField v={st.title} set={(x) => upd((d) => ({ ...d, title: x }), 'title')} /></label>
          <label>{t('Description (facultatif)')}<textarea className="field sx-area" maxLength={500} rows={2} defaultValue={st.text} onChange={(e) => upd((d) => ({ ...d, text: e.target.value }), 'text')} /></label></div>
        {vis?.visibility !== 'private' && <div className="group mt"><label className="row"><div className="grow">{t('Publier dans Highlights')}<div className="sub">{t('Sinon, il reste dans Mes créations et par son lien.')}</div></div>
          <input type="checkbox" className="switch" checked={inFeed} onChange={(e) => setInFeed(e.target.checked)} /></label></div>}
        <div className={`bo-sum${tooLong ? ' bad' : ''}`}><div><Ico n="clock" /> <b>{dur(tl.total)}</b> <span className="muted">/ {dur(STUDIO_SECONDS)} {t('max')} · {tn(st.items.length, '{n} élément', '{n} éléments')}</span></div>
          {vis && <div className={`bo-vis ${vis.visibility}`}><Ico n={vis.visibility === 'public' ? 'globe' : 'lock'} />{vis.why === 'poster' ? t('Qui le verra : toi seul. Tu peux enregistrer la vidéo sur ton appareil et la partager toi-même.') : vis.visibility === 'public' ? t('Visible par tous les comptes BeHoop.') : vis.visibility === 'team' ? t('Visible seulement par les membres du club de l’équipe {e}.', { e: teamName.data || t('de ces vidéos') })
            : vis.why === 'device' ? t('Qui le verra : toi seul (le montage ne contient que des fichiers de ton appareil). Ajoute un passage de match ou un Moment pour le partager avec son équipe.') : t('Visible par toi seul : ce montage mélange des sources de plusieurs équipes privées.')}</div>}
          {why && <div className="bo-warn">{why}</div>}</div>
        {meta?.r2Key && <a className="st-current mt" href={`#/bestof/${sid}`}><Ico n="play" />{meta.dirty ? t('Voir la vidéo actuelle (sans tes dernières modifications)') : t('Voir la vidéo montée')}<Ico n="chevRight" /></a>}
        <button className="btn volt block mt" disabled={!!why || busy} onClick={() => void render()}><Ico n="film" />{busy ? t('Envoi…') : meta?.r2Key ? t('Mettre à jour la vidéo') : t('Créer la vidéo')}</button>
        <p className="muted" style={{ textAlign: 'center', fontSize: 13 }}>{t('Le montage se fait sur nos serveurs : tu peux fermer l’appli, on te prévient quand il est prêt.')}</p>
      </Sheet>}
    </div>
  );
}

/** Qui verra la vidéo : même règle que le serveur (la source la plus privée) ; null si le montage n'a encore aucune source */
function whoSees(items: Block[], videos: Map<string, SrcVideo>, moments: Map<string, SrcMoment>): (BestofVis & { why?: 'device' | 'poster' }) | null {
  const l: { visibility?: string; teamIdPrivate?: number | null }[] = []; let dev = 0;
  for (const b of items) {
    if (b.k === 'clip') { const v = videos.get(b.v); if (v) l.push(v); } else if (b.k === 'moment') { const m = moments.get(b.id); if (m) l.push(m); }
    else if (b.k === 'vid') dev++; else if (b.k === 'photo') { const x = /^photos\/(?:team-(\d+)|public)\//.exec(b.key); if (x) l.push(x[1] ? { visibility: 'team', teamIdPrivate: Number(x[1]) } : { visibility: 'public' }); else dev++; }
  }
  if (!l.length && !dev && items.some((b) => b.k === 'poster')) return { visibility: 'private', teamIdPrivate: null, why: 'poster' };
  return l.length ? bestofVisibility(l) : dev ? { visibility: 'private', teamIdPrivate: null, why: 'device' } : null;
}
const nameOf = (b: Block, videos: Map<string, SrcVideo>, moments: Map<string, SrcMoment>) => b.k === 'clip' ? vName(videos.get(b.v)) : b.k === 'vid' ? t('Vidéo de ton appareil') : b.k === 'moment' ? moments.get(b.id)?.title ?? t('Moment introuvable')
  : b.k === 'photo' ? t('Photo') : b.k === 'note' ? t('À compléter') : b.k === 'poster' ? t('Affiche animée') : t('Écran de texte');

function Top({ title, saved, onTitle, children }: { title: string; saved?: string; onTitle?: () => void; children?: ReactNode }) {
  return <header className="sx-top"><button className="icon-btn" onClick={() => (history.length > 1 ? history.back() : (location.hash = '/vestiaire'))} aria-label={t('Retour')}><Ico n="chevLeft" /></button>
    <button className="sx-title" onClick={onTitle}><b className="ellipsis">{title}</b><small className={saved === 'error' ? 'bad' : ''}>{saved === 'saving' ? t('Enregistrement…') : saved === 'saved' ? t('Enregistré') : saved === 'error' ? t('Non enregistré') : t('Studio')}</small></button>
    <span className="sx-sp" />{children}</header>;
}
/** Titre tapé librement (les espaces de fin ne sont pas mangés pendant la frappe) */
function TitleField({ v, set }: { v: string; set: (x: string) => void }) { return <input className="field" maxLength={80} value={v} placeholder={t('Ex. Ils ont mérité leur place')} onChange={(e) => set(e.target.value)} />; }

function AutoPanel({ has, videos, busy, run }: { has: boolean; videos: SrcVideo[]; busy: AutoStyle | null; run: (s: AutoStyle, v?: SrcVideo) => Promise<void> }) {
  const [style, setStyle] = useState<AutoStyle>('best'), l = videos.filter((v) => (v.highlights?.length ?? 0) > 1);
  return <>
    <div className="sx-styles">{AUTO_STYLES.map((x) => <button key={x.id} className={!has && style === x.id ? 'on' : ''} aria-pressed={!has && style === x.id} disabled={!!busy} onClick={() => (has ? void run(x.id) : setStyle(x.id))}><b>{t(x.label)}</b><small>{busy === x.id ? t('Montage…') : t(x.sub)}</small></button>)}</div>
    {has ? <p className="sx-hint">{t('Choisis un style : transitions, ralentis, musique et titre sont posés sur tes éléments. Tes passages ne sont pas remplacés.')}</p>
      : !l.length ? <p className="sx-hint">{t('Ajoute d’abord des passages, des Moments ou des photos, puis choisis un style.')}</p>
      : <><p className="sx-hint">{t('Choisis un style, puis un match : BeHoop part des moments forts repérés au bruit de la salle et au mouvement. Vérifie ensuite chaque passage.')}</p>{busy ? <Skeleton h={60} n={2} /> : <MatchRows videos={l} onPick={(v) => void run(style, v)} />}</>}
  </>;
}

/** Ordinateur : ses médias toujours visibles à gauche, ajoutés d'un clic */
function Library({ src, disabled, onMatch, onMoment, onPhoto }: { src?: Sources; disabled: boolean; onMatch: (v: SrcVideo) => void; onMoment: (id: string) => void; onPhoto: (k: string) => void }) {
  const [k, setK] = useState<'v' | 'm' | 'p'>('v');
  return <aside className={`sx-lib${disabled ? ' off' : ''}`}>
    <div className="seg">{([['v', 'Matchs'], ['m', 'Moments'], ['p', 'Photos']] as const).map(([x, l]) => <button key={x} className={k === x ? 'on' : ''} onClick={() => setK(x)}>{t(l)}</button>)}</div>
    {k === 'v' ? (src?.videos.length ? <MatchRows videos={src.videos} onPick={onMatch} /> : <p className="sx-hint">{t('Aucune vidéo de match disponible.')}</p>)
      : k === 'm' ? (src?.moments.length ? <div className="sx-lg">{src.moments.map((m) => <button key={m.id} onClick={() => onMoment(m.id)} style={posterStyle(m.poster)} title={m.title} aria-label={t('Ajouter {x}', { x: m.title })}><Ico n="plus" /><small>{dur(m.net)}</small></button>)}</div> : <p className="sx-hint">{t('Pas encore de Moment : crée-en depuis une vidéo de match.')}</p>)
      : src?.photos.length ? <div className="sx-lg">{src.photos.map((p) => <button key={p.key} onClick={() => onPhoto(p.key)} aria-label={t('Ajouter {x}', { x: t('Photo') })}><Pic k={p.key} /><Ico n="plus" /></button>)}</div> : <p className="sx-hint">{t('Les photos de tes Passes apparaîtront ici.')}</p>}
  </aside>;
}

/** La frise : éléments à l'échelle, transitions entre eux, musique dessous, tête de lecture. Poignée de l'élément choisi : sa durée. */
function Strip({ st, own, tl, ml, now, playing, sel, trOf, videos, moments, ups, isGone, locked, maxOf, toggle, place, choose, scrubTo, pause, openTr, openMusic, resize }: { st: Draft; own: OwnPlan | null; tl: { starts: number[]; total: number }; ml: (m: string) => number; now: number; playing: boolean; sel: string | null; trOf: string | null;
  videos: Map<string, SrcVideo>; moments: Map<string, SrcMoment>; ups: Record<string, { p: number; err?: boolean }>; isGone: (b: Block) => boolean; locked: boolean; maxOf: (b: Block) => number; toggle: () => void; place: (u: string, to: number) => void; choose: (u: string, at?: number) => void; scrubTo: (t: number) => void; pause: () => void;
  openTr: (u: string) => void; openMusic: () => void; resize: (u: string, f: (b: Item) => Item, tag: string) => void }) {
  const box = useRef<HTMLDivElement>(null), [W, setW] = useState(360);
  useLayoutEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el); return () => o.disconnect(); }, []);
  const end = st.endCard !== false && st.items.length > 0, pad = W >= 700 ? 22 : 14, min = W >= 700 ? 54 : 46, gap = 4;
  const pps = Math.max(W < 700 ? 15 : 12, (W - pad * 2 - gap * st.items.length) / Math.max(12, tl.total));
  // Largeurs à l'échelle, jamais sous la taille d'un doigt ; temps ↔ position calculés élément par élément
  const tiles = st.items.map((b, i) => { const a = tl.starts[i], z = tl.starts[i + 1] ?? (end ? tl.total - STUDIO_END : tl.total); return { b, a, z: Math.max(a, z), w: Math.max(min, (z - a) * pps) }; });
  let acc = 0; const xs = tiles.map((x) => { const p = acc; acc += x.w + gap; return p; }), endX = acc, endW = end ? Math.max(min, STUDIO_END * pps) : 0, full = Math.max(0, acc + (end ? endW : -gap)), endA = tl.total - STUDIO_END;
  const xOf = (t0: number) => { if (end && t0 >= endA) return endX + Math.min(1, (t0 - endA) / STUDIO_END) * endW; let i = tiles.length - 1; while (i > 0 && t0 < tiles[i].a) i--; const x = tiles[i]; return x ? xs[i] + Math.min(1, (t0 - x.a) / Math.max(0.1, x.z - x.a)) * x.w : 0; };
  const tOf = (x: number) => { if (end && x >= endX) return Math.min(tl.total - 0.05, endA + ((x - endX) / endW) * STUDIO_END); let i = xs.length - 1; while (i > 0 && x < xs[i]) i--; const q = tiles[i]; return q ? q.a + Math.max(0, Math.min(0.995, (x - xs[i]) / q.w)) * (q.z - q.a) : 0; };
  const px = xOf(now);
  useEffect(() => { const el = box.current; if (!el || drag.current) return; const x = px + pad; if (x < el.scrollLeft + 30 || x > el.scrollLeft + el.clientWidth - 60) el.scrollTo({ left: Math.max(0, x - (playing ? 60 : el.clientWidth / 3)), behavior: playing ? 'auto' : 'smooth' }); }, [px, playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ x: number; b: Item; w: number; tag: string } | null>(null), [grab, setGrab] = useState<number | null>(null);
  const move = (e: PE) => { const d = drag.current; if (!d) return; const b0 = d.b, dt = (e.clientX - d.x) / (b0.k === 'clip' || b0.k === 'vid' || b0.k === 'photo' || b0.k === 'text' || b0.k === 'poster' ? pps0.current : 1);
    if (b0.k === 'clip' || b0.k === 'vid') { const z = Math.min(maxOf(b0), b0.s + CLIP_MAX, Math.max(b0.s + CLIP_MIN, Math.round((b0.e + dt) * 100) / 100)); setGrab(z - b0.s); resize(b0.u, (x) => ({ ...retime(b0, b0.s, z), tr: x.tr, u: x.u }) as Item, d.tag); }
    else if (b0.k === 'photo' || b0.k === 'text' || b0.k === 'poster') { const l = Math.min(CARD_MAX, Math.max(CARD_MIN, Math.round((b0.d + dt) * 10) / 10)); setGrab(l); resize(b0.u, (x) => ({ ...x, d: l }) as Item, d.tag); } };
  // Déplacer une vignette : souris, dès qu'elle glisse ; doigt, après un appui long (sinon la frise défile). Les voisines s'écartent.
  const [lift, setLift] = useState<{ u: string; dx: number; to: number } | null>(null), held = useRef(false), skip = useRef(false), off = useRef<(() => void) | null>(null);
  const geo = useRef({ xs, ws: tiles.map((x) => x.w) }); if (!lift) geo.current = { xs, ws: tiles.map((x) => x.w) };
  useEffect(() => { const el = box.current, f = (e: TouchEvent) => { if (held.current) e.preventDefault(); }; el?.addEventListener('touchmove', f, { passive: false }); return () => { el?.removeEventListener('touchmove', f); off.current?.(); }; }, []);
  const take = (e: PE, u: string, i: number) => {
    if (locked || e.button || tiles.length < 2 || (e.target as Element).closest('.sx-h, .sx-t')) return;
    off.current?.(); const el = box.current!, id = e.pointerId, touch = e.pointerType !== 'mouse', x0 = e.clientX, y0 = e.clientY, s0 = el.scrollLeft; let x = x0, to = i, raf = 0, wait = 0;
    const place1 = () => { const { xs: X, ws } = geo.current, dx = x - x0 + el.scrollLeft - s0, l = X[i] + dx, r = l + ws[i]; let n = i;
      X.forEach((p, j) => { const c = p + ws[j] / 2; if (j > i && c < r) n++; else if (j < i && c > l) n--; }); if (n !== to) { to = n; haptic(); } setLift({ u, dx, to }); };
    const edge = () => { const r = el.getBoundingClientRect(), v = x < r.left + 44 ? x - r.left - 44 : x > r.right - 44 ? x - r.right + 44 : 0; if (v) { const b = el.scrollLeft; el.scrollLeft += Math.max(-44, Math.min(44, v)) / 4; if (el.scrollLeft !== b) place1(); } raf = requestAnimationFrame(edge); };
    const start = () => { held.current = true; pause(); haptic(); place1(); raf = requestAnimationFrame(edge); };
    const stop = () => { clearTimeout(wait); cancelAnimationFrame(raf); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); removeEventListener('keydown', esc, true); off.current = null;
      if (held.current) { held.current = false; skip.current = true; setTimeout(() => { skip.current = false; }, touch ? 60 : 0); setLift(null); } };
    const mv = (m: PointerEvent) => { if (m.pointerId !== id) return; x = m.clientX; if (held.current) { place1(); return; } const far = Math.hypot(x - x0, m.clientY - y0); if (touch ? far > 9 : far > 6) { if (touch) stop(); else start(); } };
    const up = (m: PointerEvent) => { if (m.pointerId !== id) return; const ok = held.current && to !== i; stop(); if (ok) place(u, to); };
    const esc = (k: KeyboardEvent) => { if (k.key === 'Escape' && held.current) { k.preventDefault(); k.stopPropagation(); stop(); } };
    off.current = stop; if (touch) wait = window.setTimeout(start, 320);
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', stop); addEventListener('keydown', esc, true);
  };
  /** Place affichée pendant le déplacement : la vignette suit le doigt, les autres prennent leur future position */
  const seat = (i: number) => { if (!lift) return xs[i]; const a = tiles.findIndex((x) => x.b.u === lift.u); if (a < 0) return xs[i]; if (i === a) return xs[a] + lift.dx; const w = tiles[a].w + gap; return xs[i] + (i > a && i <= lift.to ? -w : i < a && i >= lift.to ? w : 0); };
  const pps0 = useRef(pps), drop = () => { drag.current = null; setGrab(null); };
  const wave = useAsync(() => (st.music && !own ? waveOfTrack(st.music.id).catch(() => null) : Promise.resolve(null)), [st.music?.id]), mD = st.music?.dur || wave.data?.dur || 0;
  const ownK = own ? JSON.stringify(own) : '', [ownP, setOwnP] = useState<number[] | null>(null);
  useEffect(() => { if (!own) { setOwnP(null); return; } let ok = true; const x = setTimeout(() => { ownPeaks(own).then((p) => ok && setOwnP(p)).catch(() => {}); }, 150); return () => { ok = false; clearTimeout(x); }; }, [ownK]); // eslint-disable-line react-hooks/exhaustive-deps
  const scrub = useRef(false), at = (e: PE<HTMLElement>) => tOf(e.clientX - e.currentTarget.getBoundingClientRect().left);
  return (
    <section className={`sx-tl${locked ? ' off' : ''}${lift ? ' sx-moving' : ''}`} aria-label={t('Frise du montage')}>
      <div className="sx-time"><button className="sx-pp" onClick={toggle} disabled={!st.items.length} aria-label={playing ? t('Pause') : t('Lecture')}><Ico n={playing ? 'pause' : 'play'} /></button><span className={tl.total > STUDIO_SECONDS + 0.5 ? 'bad' : ''}><b>{dur(Math.min(now, tl.total))}</b> / {dur(tl.total)}</span>
        <span className="sx-keys"><span><kbd>{t('Espace')}</kbd> {t('lire')}</span><span><kbd>← →</kbd> {t('choisir')}</span><span><kbd>Ctrl Z</kbd> {t('annuler')}</span>{st.items.length > 1 && <span><kbd>{t('Glisser')}</kbd> {t('déplacer')}</span>}</span>{st.items.length > 1 && !locked && <small className="sx-tip">{t('Appui long : déplacer')}</small>}</div>
      <div className="sx-sc" ref={box}><div className="sx-tr" style={{ width: full, marginInline: pad }}>
        <div className="sx-rule" onPointerDown={(e) => { pause(); scrub.current = true; e.currentTarget.setPointerCapture(e.pointerId); scrubTo(at(e)); }} onPointerMove={(e) => scrub.current && scrubTo(at(e))} onPointerUp={() => { scrub.current = false; }} onPointerCancel={() => { scrub.current = false; }} aria-hidden />
        <div className="sx-cl">
          {tiles.map(({ b, w }, i) => { const on = sel === b.u, g = isGone(b), bad = g || (b.k === 'clip' && !videos.has(b.v)) || (b.k === 'moment' && !moments.has(b.id)), up = isLocal(b) ? ups[(b as BVid).key] : undefined;
            const pic = b.k === 'clip' ? videos.get(b.v)?.poster : b.k === 'moment' ? moments.get(b.id)?.poster : b.k === 'photo' && !g ? (isLocal(b) ? b.key : thumbKey(b.key)) : null, l = blockLen(b, ml);
            return <div key={b.u} className={`sx-cw${on ? ' on' : ''}${lift?.u === b.u ? ' sx-lift' : ''}`} style={{ left: seat(i), width: w }} onPointerDown={(e) => take(e, b.u, i)} onClickCapture={(e) => { if (skip.current && !(e.target as Element).closest('.sx-t')) { e.preventDefault(); e.stopPropagation(); } }} onContextMenu={(e) => e.preventDefault()}>
              <button className={`sx-c ${b.k}${bad || up?.err ? ' bad' : ''}${b.k === 'text' ? ` st-tt ${b.bg}` : ''}`} style={pic ? { backgroundImage: `url(${mediaUrl(pic)})` } : b.k === 'poster' ? posterTile(b.p) : undefined} aria-pressed={on} disabled={locked}
                aria-label={`${i + 1}. ${nameOf(b, videos, moments)}, ${secs(l)}`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); choose(b.u, e.detail ? tOf(xs[i] + e.clientX - r.left) : undefined); }}>
                {b.k === 'vid' && !g && <video src={`${mediaUrl(b.key)}#t=${b.s + 0.1}`} muted playsInline preload="metadata" crossOrigin={isLocal(b) ? undefined : 'use-credentials'} />}
                {(b.k === 'note' || bad) && <Ico n="alert" />}{(b.k === 'text' || (b.k === 'poster' && !b.p.h?.l)) && <em>{b.k === 'text' ? b.t : b.p.title || b.p.cat}</em>}{b.sfx && <i className="sx-snd"><Ico n="volume" size={12} /></i>}
                <span>{up && !up.err ? `${up.p} %` : b.k === 'clip' ? fmtTime(Math.round(b.s)) : secs(l)}</span></button>
              {on && !locked && (b.k === 'clip' || b.k === 'vid' || b.k === 'photo' || b.k === 'text' || b.k === 'poster') && !bad && <i className="sx-h" role="slider" aria-label={t('Durée')} aria-valuenow={Math.round(l * 10) / 10}
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); pause(); e.currentTarget.setPointerCapture(e.pointerId); pps0.current = pps; drag.current = { x: e.clientX, b, w, tag: `len${Date.now()}` }; haptic(); }} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} />}
              {on && grab != null && <b className="sx-grab">{secs(grab)}</b>}
              {!on && !locked && (i < tiles.length - 1 || end) && <button className={`sx-t${trOf === b.u ? ' on' : ''}${(b.tr ?? 'cut') === 'cut' ? ' cut' : ''}`} onClick={() => openTr(b.u)} aria-label={`${t('Transition')} : ${trLabel(b.tr)}`}><Ico n="transition" size={13} /></button>}
            </div>; })}
          {end && <div className={`sx-cw${sel === 'end' ? ' on' : ''}`} style={{ left: endX, width: endW }}><button className="sx-c end" aria-label={t('Carte de fin')} disabled={locked} onClick={() => choose('end', tl.total - 0.4)}><Ico n="sparkles" /><span>{t('Fin')}</span></button></div>}
        </div>
        {st.items.length > 0 && <button className={`sx-mu${st.music ? '' : ' no'}${st.mute ? ' cut' : ''}`} onClick={openMusic} disabled={locked}>{own ? <><Bars peaks={ownP} /><i className="sx-drop" style={{ left: `${(own.main / own.total) * 100}%` }} aria-hidden /></> : st.music && mD > 0 && <Bars peaks={wave.data && peaksAt(wave.data.peaks, mD, st.music.start, tl.total, st.music.loop)} />}<span className="ellipsis"><Ico n={st.mute ? 'mute' : 'music'} size={14} />{st.mute === 'all' ? t('Sans aucun son') : st.mute ? t('Musique coupée') : own ? t(ownStyle(own.id)!.label) : st.music ? st.music.title || t('Morceau choisi') : t('Ajouter une musique')}</span></button>}
        {st.items.length > 0 && <i className="sx-ph" style={{ transform: `translateX(${px}px)` }} aria-hidden />}
      </div></div>
    </section>
  );
}

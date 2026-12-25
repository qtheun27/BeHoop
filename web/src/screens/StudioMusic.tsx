// Studio : la bande-son. Choisir un morceau, le moment à garder (proposé d'office), l'équilibre avec les vidéos, caler les coupes sur le rythme.
import { useEffect, useRef, useState } from 'react';
import { Skeleton, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { api } from '../lib/api';
import { haptic } from '../lib/util';
import { useSession } from '../lib/session';
import { OWN, ownStyle, type OwnId, type OwnPlan } from '../../../shared/ownMusic';
import { StageAudio } from '../lib/stageAudio';
import { findDrop, findDrops, fitStart, hitAt, introLoop, startFor, MIX_DEF } from '../../../shared/musicFit';
import type { Mute, StudioMusic } from '../../../shared/studio';
import { dur, msg } from './studioLib';
import { MOODS, type Track as BaseTrack } from './Watch';

export type Track = BaseTrack & { speed?: string; voice?: boolean };
export const tracksOf = (mood: string) => api<{ available: boolean; tracks: Track[]; error?: boolean }>('/music', { mood });
interface Wave { peaks: number[]; dur: number }
const waves = new Map<string, Promise<Wave>>();
export const waveOfTrack = (id: string) => { let p = waves.get(id); if (!p) { p = api<Wave>('/music/wave', { id }); p.catch(() => waves.delete(id)); waves.set(id, p); } return p; };
/** Départ d'office : l'explosion du morceau tombe sur un enchaînement ; sans montée nette, le passage le plus fort */
export const bestStart = (peaks: number[], d: number, total: number, cuts: number[]) => { const x = findDrop(peaks, d), h = x ? hitAt(x, d, total, cuts) : null; return x && h != null ? Math.round((x - h) * 10) / 10 : fitStart(peaks, d, total); };
/** Morceau choisi → placé d'office à son meilleur moment pour la durée du montage (cuts : débuts des éléments) */
export async function placeTrack(tr: Track, total: number, cuts: number[] = []): Promise<StudioMusic> {
  const w = await waveOfTrack(tr.id).catch(() => null), d = tr.duration;
  return { id: tr.id, title: tr.title, artist: tr.artist, audio: tr.audio, dur: d, start: w ? bestStart(w.peaks, d, total, cuts) : 0 };
}

/** Musique sur mesure choisie, avec l'équilibre déjà réglé */
export const ownPick = (id: OwnId, o?: StudioMusic | null): StudioMusic => ({ id, title: ownStyle(id)!.label, artist: 'BeHoop', start: 0, ...(o?.mix != null ? { mix: o.mix } : {}), ...(o?.duck ? { duck: true } : {}) });

export function MusicPanel({ music, mute, setMute, playing, own, planOf, onHit, total, cuts, now, matchSound, set, setMatchSound, onBeat, beat, pauseStage }: { music: StudioMusic | null; /** son coupé, réglages gardés */ mute?: Mute; setMute: (m?: Mute) => void; /** aperçu en lecture : l'écoute s'arrête */ playing: boolean; /** musique sur mesure en place */ own: OwnPlan | null; planOf: (id: OwnId) => OwnPlan; /** l'explosion tombe à hit s de l'élément i */ onHit: (i: number, hit: number) => void;
  total: number; /** début, durée et nom de chaque élément */ cuts: { at: number; len: number; hit?: number; name: string }[]; /** curseur de lecture */ now: number; matchSound: boolean; set: (f: (m: StudioMusic | null) => StudioMusic | null, tag?: string) => void;
  setMatchSound: (x: boolean) => void; /** cale les coupes sur le rythme */ onBeat: () => void; beat: 'idle' | 'busy'; pauseStage: () => void }) {
  const s = useSession();
  const [mood, setMood] = useState('monte'), [voice, setVoice] = useState<'' | 'v' | 'i'>(''), [speed, setSpeed] = useState<'' | 'high' | 'low'>('');
  const list = useAsync(() => tracksOf(mood), [mood]), wave = useAsync(() => (music && !own ? waveOfTrack(music.id).catch(() => null) : Promise.resolve(null)), [music?.id]);
  const au = useRef<HTMLAudioElement | null>(null), [on, setOn] = useState<string | null>(null), [picking, setPicking] = useState<string | null>(null), [browse, setBrowse] = useState(!music);
  const audio = () => (au.current ??= new Audio());
  // Musique sur mesure : jouée à part (Web Audio), depuis un peu avant l'explosion
  const oa = useRef<StageAudio | null>(null), ot = useRef<number>(), hush = () => { au.current?.pause(); oa.current?.stopMusic(); clearTimeout(ot.current); };
  useEffect(() => () => { hush(); oa.current?.close(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const playOwn = (p: OwnPlan, again = false) => { if (on === p.id && !again) { hush(); setOn(null); return; } pauseStage(); hush(); const a = (oa.current ??= new StageAudio()), from = Math.max(0, p.main - 4); a.unlock(); setOn(p.id);
    void a.setOwn(p, 1).then(() => { a.play(from); ot.current = window.setTimeout(() => { hush(); setOn(null); }, (p.total - from) * 1000); }); };
  useEffect(() => { if (playing) { hush(); setOn(null); } }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  // Explosion déplacée pendant l'écoute : rejouée au nouvel endroit
  const relisten = useRef(false), ownK = own ? JSON.stringify(own) : ''; useEffect(() => { if (relisten.current && own) { relisten.current = false; playOwn(own, true); } }, [ownK]); // eslint-disable-line react-hooks/exhaustive-deps
  const moveHit = (i: number, hit: number) => { haptic(); relisten.current = true; onHit(i, hit); }, ci = cuts.findIndex((c) => now >= c.at && now < c.at + c.len - 0.2), hi = cuts.findIndex((c) => c.hit != null);
  const pickOwn = (id: OwnId) => { haptic(); set((o) => ownPick(id, o)); setBrowse(false); playOwn(planOf(id), true); };
  const listen = (id: string, src?: string, from = 0, again = false) => { const el = audio(); if (!src) return; if (on === id && !again) { el.pause(); setOn(null); return; }
    pauseStage(); hush(); if (el.src !== src) el.src = src; el.currentTime = from; el.onended = () => setOn(null); el.play().then(() => setOn(id)).catch(() => setOn(null)); };
  const D = music?.dur || wave.data?.dur || 0, room = Math.max(0, D - total), start = Math.min(room, music?.start ?? 0);
  const drag = useRef<{ x: number; s: number; w: number; tag: string } | null>(null), box = useRef<HTMLDivElement>(null);
  const setStart = (x: number, tag?: string) => set((m) => { if (!m) return m; const { loop: _l, ...y } = m; return { ...y, dur: D || undefined, start: Math.round(Math.min(room, Math.max(0, x)) * 10) / 10 }; }, tag);
  const pickTr = async (tr: Track) => { haptic(); setPicking(tr.id); try { const m = await placeTrack(tr, total, cuts.map((c) => c.at)); set((o) => ({ ...m, ...(o?.mix != null ? { mix: o.mix } : {}), ...(o?.duck ? { duck: true } : {}) })); setBrowse(false); listen(tr.id, tr.audio, m.start, true); } catch (e) { s.toast(msg(e)); } finally { setPicking(null); } };
  const tracks = (list.data?.tracks ?? []).filter((x) => (!voice || (voice === 'v' ? x.voice === true : x.voice === false)) && (!speed || (speed === 'high' ? /high/.test(x.speed ?? '') : /low/.test(x.speed ?? ''))));
  // Explosion du morceau : sur quelle action du montage elle tombe
  // (une autre explosion du morceau si la première vient trop tôt ; à défaut son intro est répétée en rythme)
  const pk = wave.data?.peaks, drops = pk && D ? findDrops(pk, D) : [], drop = drops.find((x) => x > start && x < start + total) ?? drops[0] ?? null, hit = drop != null ? drop - start : -1, can = (at: number) => !!startFor(drops, at, D, total);
  const [fit, setFit] = useState(false), aim = useRef(0), calm = useRef(true);
  // Même instant, deux façons d'y arriver : calme tout du long, ou le morceau tel quel (déjà fort avant)
  const isCalm = drop === drops[0], other = hit > 0 && hit < total ? startFor(drops, hit, D, total, !isCalm) : null, twoWays = !!other && other.drop !== drop;
  const setHit = async (at: number) => { const x = startFor(drops, at, D, total, calm.current), m = music; if (!x || !m?.audio) return; haptic(); const k = ++aim.current;
    if (x.start >= 0) { set((o) => { if (!o) return o; const { loop: _l, ...y } = o; return { ...y, dur: D, start: x.start }; }); listen(m.id, m.audio, Math.max(0, x.drop - 4), true); return; }
    listen(m.id, m.audio, Math.max(0, x.drop - 4), true); setFit(true);
    try { const { trackBeat } = await import('../lib/beat'), b = await trackBeat(m.audio, 0, x.drop + 12).catch(() => null); if (aim.current === k) set((o) => (o?.id === m.id ? { ...o, dur: D, start: x.start, loop: introLoop(pk!, D, x.drop, b) } : o)); } finally { if (aim.current === k) setFit(false); } };
  const spots = cuts.map((c, i) => ({ ...c, i })).filter((c) => c.at > 0.5 && can(c.at));
  const mix = Math.round((music?.mix ?? MIX_DEF) * 100);
  return <>
    <div className="seg" role="radiogroup" aria-label={t('Son de la vidéo')}>{([[undefined, t('Avec le son')], ...(music ? [['music', t('Sans musique')]] : []), ['all', t('Sans aucun son')]] as [Mute | undefined, string][]).map(([k, l]) =>
      <button key={l} role="radio" aria-checked={mute === k} className={mute === k ? 'on' : ''} onClick={() => { if (mute === k) return; haptic(); hush(); setOn(null); setMute(k); }}>{l}</button>)}</div>
    {mute && <p className="sx-hint">{t('Tes réglages sont gardés : remets « Avec le son » quand tu veux, rien n’est à refaire.')}</p>}
    {music && <div className="sx-cols">
      <div>
        <div className="mus-sel"><button className="mus-play" aria-label={on === music.id ? t('Pause') : t('Écouter')} disabled={!music.audio && !own} onClick={() => (own ? playOwn(own) : listen(music.id, music.audio, Math.max(0, start)))}><Ico n={on === music.id ? 'pause' : 'play'} /></button>
          <div className="grow" style={{ minWidth: 0 }}><b className="ellipsis" style={{ display: 'block' }}>{own ? t(ownStyle(own.id)!.label) : music.title || t('Morceau choisi')}</b><div className="sub ellipsis">{own ? t('Sur mesure pour ton montage') : music.artist}</div></div>
          <button className="btn ghost small" onClick={() => { hush(); setOn(null); set(() => null); setBrowse(true); }}>{t('Retirer')}</button></div>
        {own && <><div className="fx-sec"><b>{t('L’explosion tombe sur')}</b><span className="muted">{dur(own.main)}</span></div>
          <div className="chips sx-hit">{ci >= 0 && now > 0.5 && <button className={`chip${Math.abs(own.main - now) < 0.15 ? ' on' : ''}`} onClick={() => moveHit(ci, Math.round((now - cuts[ci].at) * 100) / 100)}><Ico n="target" />{t('Le curseur ({x})', { x: dur(now) })}</button>}
            {cuts.map((c, i) => ({ ...c, i })).filter((c) => c.i > 0 && c.len > 0).map((c) => <button key={c.i} className={`chip${hi === c.i ? (c.hit ? '' : ' on') : hi < 0 && own.main >= c.at && own.main < c.at + 0.3 ? ' on' : ''}`} onClick={() => moveHit(c.i, 0)}>{c.i + 1}. {c.name}</button>)}</div>
          <p className="sx-hint">{t('Place le curseur de la frise sur le panier, puis touche « Le curseur ». La musique se refait toute seule quand tu modifies ton montage.')}</p></>}
        {!own && D > 0 && <>
          <div className="fx-sec"><b>{t('Moment du morceau')}</b><span className="muted">{dur(Math.max(0, start))} → {dur(Math.min(D, start + total))}</span></div>
          <div className="sx-wave" ref={box} onPointerDown={(e) => { e.preventDefault(); const r = box.current!.getBoundingClientRect(), p = ((e.clientX - r.left) / r.width) * D; e.currentTarget.setPointerCapture(e.pointerId);
            const s1 = p >= start && p <= start + total ? start : p - total / 2, tag = `mus${Date.now()}`; drag.current = { x: e.clientX, s: Math.min(room, Math.max(0, s1)), w: r.width, tag }; if (s1 !== start) setStart(s1, tag); }}
            onPointerMove={(e) => { const d = drag.current; if (d) setStart(d.s + ((e.clientX - d.x) / d.w) * D, d.tag); }}
            onPointerUp={() => { if (drag.current) { drag.current = null; listen(music.id, music.audio, Math.max(0, Math.min(room, music.start)), true); } }} onPointerCancel={() => { drag.current = null; }}>
            <Bars peaks={wave.data?.peaks} />{drop != null && <span className="sx-drop" style={{ left: `${(drop / D) * 100}%` }} aria-hidden />}<span className="sx-win" role="slider" tabIndex={0} aria-label={t('Moment du morceau')} aria-valuemin={0} aria-valuemax={Math.round(room)} aria-valuenow={Math.round(start)}
              onKeyDown={(e) => { const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (k) { e.preventDefault(); e.stopPropagation(); setStart(start + k); } }}
              style={{ left: `${(Math.max(0, start) / D) * 100}%`, width: `${Math.min(100, ((total + Math.min(0, start)) / D) * 100)}%` }} /></div>
          {drop != null && <><div className="fx-sec"><b>{t('L’explosion tombe sur')}</b><span className="muted">{fit ? t('Écoute du rythme…') : hit > 0 && hit < total ? dur(hit) : t('hors du montage')}</span></div>
            <div className="chips sx-hit">{<button disabled={now <= 0.5 || !can(now)} className={`chip${now > 0.5 && Math.abs(hit - now) < 0.15 ? ' on' : ''}`} onClick={() => void setHit(now)}><Ico n="target" />{t('Le curseur ({x})', { x: dur(now) })}</button>}
              {spots.map((c) => <button key={c.i} className={`chip${Math.abs(hit - c.at) < 0.15 ? ' on' : ''}`} onClick={() => void setHit(c.at)}>{c.i + 1}. {c.name} · {dur(c.at)}</button>)}</div>
            {twoWays && <><div className="fx-sec"><b>{t('Avant l’explosion')}</b></div><div className="seg">{([[true, t('Calme')], [false, t('Morceau tel quel')]] as const).map(([k, l]) => <button key={l} className={isCalm === k ? 'on' : ''} aria-pressed={isCalm === k} disabled={fit} onClick={() => { calm.current = k; if (k !== isCalm) void setHit(hit); }}>{l}</button>)}</div></>}
            {music?.loop && <p className="sx-hint">{t('La partie calme du morceau tourne en rythme jusqu’à l’explosion.')}</p>}<p className="sx-hint">{t('Pour un instant précis, place le curseur de la frise sur le panier, puis touche « Le curseur ».')}</p></>}
          {room > 0.5 && wave.data && <button className="btn secondary small block sx-best" onClick={() => { haptic(); const x = bestStart(wave.data!.peaks, D, total, cuts.map((c) => c.at)); setStart(x); listen(music.id, music.audio, x, true); }}><Ico n="sparkles" />{t('Trouver le meilleur moment')}</button>}
          {room <= 0.5 && D < total && <p className="sx-hint bad">{t('Ce morceau est plus court que ton montage : la fin sera sans musique.')}</p>}
        </>}
      </div>
      <div>
        {!mute && <><label className="row st-switch"><div className="grow">{t('Garder le son des vidéos')}</div><input type="checkbox" className="switch" checked={matchSound} onChange={(e) => setMatchSound(e.target.checked)} /></label>
        {matchSound && <><div className="fx-sec"><b>{t('Équilibre')}</b><span className="muted">{t('musique {a} % · vidéos {b} %', { a: mix, b: 100 - mix })}</span></div>
          <input type="range" className="sx-range" min={10} max={95} value={mix} aria-label={t('Équilibre entre musique et vidéos')} onChange={(e) => set((m) => m && { ...m, mix: Number(e.target.value) / 100 }, 'mix')} />
          <label className="row st-switch"><div className="grow">{t('Laisser passer le public')}<div className="sub">{t('La musique baisse quand la salle crie (dans la vidéo finale)')}</div></div><input type="checkbox" className="switch" checked={!!music.duck} onChange={(e) => set((m) => m && { ...m, duck: e.target.checked || undefined })} /></label></>}</>}
        <button className="btn secondary small block sx-best" disabled={beat === 'busy' || (!music.audio && !own)} onClick={onBeat}><Ico n="music" />{beat === 'busy' ? t('Écoute du rythme…') : t('Caler les coupes sur le rythme')}</button>
        <button className="btn ghost small block" onClick={() => setBrowse((x) => !x)}>{browse ? t('Fermer le catalogue') : t('Changer de morceau')}</button>
      </div>
    </div>}
    {(browse || !music) && <>
      {cuts.length > 0 && <><div className="group-title"><Ico n="sparkles" />{t('Sur mesure pour ton montage')}</div>
        <p className="sx-hint">{t('Faite à la durée exacte de ta vidéo : elle monte, explose sur l’action que tu choisis et finit avec elle.')}</p>
        <div className="mus-list sx-own">{OWN.map((o) => { const cur = music?.id === o.id; return (
          <div key={o.id} className={`mus-row${cur ? ' on' : ''}`}>
            <button className="mus-play" aria-label={on === o.id ? t('Pause') : t('Écouter')} onClick={() => { haptic(); playOwn(planOf(o.id)); }}><Ico n={on === o.id ? 'pause' : 'play'} /></button>
            <div className="grow ellipsis"><b>{t(o.label)}</b><div className="sub ellipsis">{t(o.sub)}</div></div>
            <button className={`btn small${cur ? '' : ' ghost'}`} aria-label={cur ? undefined : `${t('Choisir')} ${t(o.label)}`} onClick={() => pickOwn(o.id)}>{cur ? <Ico n="check" /> : t('Choisir')}</button>
          </div>); })}</div>
        <div className="group-title mt">{t('Catalogue')}</div></>}
      <div className="mus-moods">{MOODS.map(([k, label]) => <button key={k} className={`chip${mood === k ? ' on' : ''}`} onClick={() => setMood(k)}>{t(label)}</button>)}</div>
      <div className="chips sx-filt">{([['v', 'Chanté'], ['i', 'Instrumental']] as const).map(([k, l]) => <button key={k} className={`chip${voice === k ? ' on' : ''}`} aria-pressed={voice === k} onClick={() => setVoice(voice === k ? '' : k)}>{t(l)}</button>)}
        {([['high', 'Rapide'], ['low', 'Lent']] as const).map(([k, l]) => <button key={k} className={`chip${speed === k ? ' on' : ''}`} aria-pressed={speed === k} onClick={() => setSpeed(speed === k ? '' : k)}>{t(l)}</button>)}</div>
      {list.loading ? <Skeleton h={56} n={3} /> : list.error ? <p className="hint">{t('Catalogue injoignable. Réessaie.')}</p> : !list.data?.available ? <p className="hint">{s.isAdmin ? t('Catalogue à activer : Modération › YouTube › Musique (Client ID Jamendo).') : t('Catalogue de musique bientôt disponible.')}</p>
        : !tracks.length ? <p className="hint">{t('Aucun morceau pour ces choix.')}</p>
        : <div className="mus-list sx-mus">{tracks.map((tr) => { const cur = music?.id === tr.id; return (
          <div key={tr.id} className={`mus-row${cur ? ' on' : ''}`}>
            <button className="mus-play" aria-label={on === tr.id ? t('Pause') : t('Écouter')} onClick={() => { haptic(); listen(tr.id, tr.audio); }} style={tr.image ? { backgroundImage: `url(${tr.image})` } : undefined}><Ico n={on === tr.id ? 'pause' : 'play'} /></button>
            <div className="grow ellipsis"><b>{tr.title}</b><div className="sub ellipsis">{tr.artist} · {dur(tr.duration)}</div></div>
            <button className={`btn small${cur ? '' : ' ghost'}`} disabled={tr.duration < total || picking != null} onClick={() => void pickTr(tr)}>{picking === tr.id ? '…' : cur ? <Ico n="check" /> : t('Choisir')}</button>
          </div>); })}</div>}
      <p className="sx-hint">{t('Musique libre de droits (Creative Commons) via Jamendo. L’artiste est cité automatiquement.')}{(mood === 'rap' || voice === 'v') && ` ${t('Écoute les paroles en entier avant de publier : certaines peuvent être crues.')}`}</p>
    </>}
  </>;
}

/** Forme du son (tout le morceau, ou de a à b en part de sa durée) */
export function Bars({ peaks, a = 0, b = 1 }: { peaks?: number[] | null; a?: number; b?: number }) {
  if (!peaks?.length) return null;
  const l = peaks.slice(Math.floor(a * peaks.length), Math.max(Math.floor(a * peaks.length) + 2, Math.ceil(b * peaks.length))), m = Math.max(...peaks, 1);
  return <svg className="sx-bars" viewBox={`0 0 ${l.length * 3} 40`} preserveAspectRatio="none" aria-hidden><path d={l.map((p, i) => { const h = Math.max(1, (p / m) * 18); return `M${i * 3} ${20 - h}h2v${h * 2}h-2z`; }).join('')} /></svg>;
}

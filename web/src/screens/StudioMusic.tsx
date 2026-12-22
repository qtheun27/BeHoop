// Studio : la bande-son. Choisir un morceau, le moment à garder (proposé d'office), l'équilibre avec les vidéos, caler les coupes sur le rythme.
import { useEffect, useRef, useState } from 'react';
import { Skeleton, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { api } from '../lib/api';
import { haptic } from '../lib/util';
import { useSession } from '../lib/session';
import { findDrop, fitStart, hitAt, MIX_DEF } from '../../../shared/musicFit';
import type { StudioMusic } from '../../../shared/studio';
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

export function MusicPanel({ music, total, cuts, now, matchSound, set, setMatchSound, onBeat, beat, pauseStage }: { music: StudioMusic | null; total: number; /** début et nom de chaque élément */ cuts: { at: number; name: string }[]; /** curseur de lecture */ now: number; matchSound: boolean; set: (f: (m: StudioMusic | null) => StudioMusic | null, tag?: string) => void;
  setMatchSound: (x: boolean) => void; /** cale les coupes sur le rythme */ onBeat: () => void; beat: 'idle' | 'busy'; pauseStage: () => void }) {
  const s = useSession();
  const [mood, setMood] = useState('monte'), [voice, setVoice] = useState<'' | 'v' | 'i'>(''), [speed, setSpeed] = useState<'' | 'high' | 'low'>('');
  const list = useAsync(() => tracksOf(mood), [mood]), wave = useAsync(() => (music ? waveOfTrack(music.id).catch(() => null) : Promise.resolve(null)), [music?.id]);
  const au = useRef<HTMLAudioElement | null>(null), [on, setOn] = useState<string | null>(null), [picking, setPicking] = useState<string | null>(null), [browse, setBrowse] = useState(!music);
  const audio = () => (au.current ??= new Audio());
  useEffect(() => () => au.current?.pause(), []);
  const listen = (id: string, src?: string, from = 0, again = false) => { const el = audio(); if (!src) return; if (on === id && !again) { el.pause(); setOn(null); return; }
    pauseStage(); if (el.src !== src) el.src = src; el.currentTime = from; el.onended = () => setOn(null); el.play().then(() => setOn(id)).catch(() => setOn(null)); };
  const D = music?.dur || wave.data?.dur || 0, room = Math.max(0, D - total), start = Math.min(room, music?.start ?? 0);
  const drag = useRef<{ x: number; s: number; w: number; tag: string } | null>(null), box = useRef<HTMLDivElement>(null);
  const setStart = (x: number, tag?: string) => set((m) => m && { ...m, dur: D || undefined, start: Math.round(Math.min(room, Math.max(0, x)) * 10) / 10 }, tag);
  const pickTr = async (tr: Track) => { haptic(); setPicking(tr.id); try { const m = await placeTrack(tr, total, cuts.map((c) => c.at)); set((o) => ({ ...m, ...(o?.mix != null ? { mix: o.mix } : {}), ...(o?.duck ? { duck: true } : {}) })); setBrowse(false); listen(tr.id, tr.audio, m.start, true); } catch (e) { s.toast(msg(e)); } finally { setPicking(null); } };
  const tracks = (list.data?.tracks ?? []).filter((x) => (!voice || (voice === 'v' ? x.voice === true : x.voice === false)) && (!speed || (speed === 'high' ? /high/.test(x.speed ?? '') : /low/.test(x.speed ?? ''))));
  // Explosion du morceau : sur quelle action du montage elle tombe
  const drop = wave.data && D ? findDrop(wave.data.peaks, D) : null, hit = drop != null ? drop - start : -1, can = (at: number) => drop != null && drop - at >= 0 && drop - at <= room;
  const setHit = (at: number) => { haptic(); const x = drop! - at; setStart(x); listen(music!.id, music!.audio, Math.max(x, drop! - 4), true); };
  const spots = cuts.map((c, i) => ({ ...c, i })).filter((c) => c.at > 0.5 && can(c.at));
  const mix = Math.round((music?.mix ?? MIX_DEF) * 100);
  return <>
    {music && <div className="sx-cols">
      <div>
        <div className="mus-sel"><button className="mus-play" aria-label={on === music.id ? t('Pause') : t('Écouter')} disabled={!music.audio} onClick={() => listen(music.id, music.audio, start)}><Ico n={on === music.id ? 'pause' : 'play'} /></button>
          <div className="grow" style={{ minWidth: 0 }}><b className="ellipsis" style={{ display: 'block' }}>{music.title || t('Morceau choisi')}</b><div className="sub ellipsis">{music.artist}</div></div>
          <button className="btn ghost small" onClick={() => { audio().pause(); setOn(null); set(() => null); setBrowse(true); }}>{t('Retirer')}</button></div>
        {D > 0 && <>
          <div className="fx-sec"><b>{t('Moment du morceau')}</b><span className="muted">{dur(start)} → {dur(Math.min(D, start + total))}</span></div>
          <div className="sx-wave" ref={box} onPointerDown={(e) => { e.preventDefault(); const r = box.current!.getBoundingClientRect(), p = ((e.clientX - r.left) / r.width) * D; e.currentTarget.setPointerCapture(e.pointerId);
            const s1 = p >= start && p <= start + total ? start : p - total / 2, tag = `mus${Date.now()}`; drag.current = { x: e.clientX, s: Math.min(room, Math.max(0, s1)), w: r.width, tag }; if (s1 !== start) setStart(s1, tag); }}
            onPointerMove={(e) => { const d = drag.current; if (d) setStart(d.s + ((e.clientX - d.x) / d.w) * D, d.tag); }}
            onPointerUp={() => { if (drag.current) { drag.current = null; listen(music.id, music.audio, Math.min(room, music.start), true); } }} onPointerCancel={() => { drag.current = null; }}>
            <Bars peaks={wave.data?.peaks} />{drop != null && <span className="sx-drop" style={{ left: `${(drop / D) * 100}%` }} aria-hidden />}<span className="sx-win" role="slider" tabIndex={0} aria-label={t('Moment du morceau')} aria-valuemin={0} aria-valuemax={Math.round(room)} aria-valuenow={Math.round(start)}
              onKeyDown={(e) => { const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (k) { e.preventDefault(); e.stopPropagation(); setStart(start + k); } }}
              style={{ left: `${(start / D) * 100}%`, width: `${Math.min(100, (total / D) * 100)}%` }} /></div>
          {drop != null && room > 0.5 && <><div className="fx-sec"><b>{t('L’explosion tombe sur')}</b><span className="muted">{hit > 0 && hit < total ? dur(hit) : t('hors du montage')}</span></div>
            <div className="chips sx-hit">{now > 0.5 && can(now) && <button className={`chip${Math.abs(hit - now) < 0.15 ? ' on' : ''}`} onClick={() => setHit(now)}><Ico n="target" />{t('Le curseur ({x})', { x: dur(now) })}</button>}
              {spots.map((c) => <button key={c.i} className={`chip${Math.abs(hit - c.at) < 0.15 ? ' on' : ''}`} onClick={() => setHit(c.at)}>{c.i + 1}. {c.name}</button>)}</div></>}
          {room > 0.5 && wave.data && <button className="btn secondary small block sx-best" onClick={() => { haptic(); const x = bestStart(wave.data!.peaks, D, total, cuts.map((c) => c.at)); setStart(x); listen(music.id, music.audio, x, true); }}><Ico n="sparkles" />{t('Trouver le meilleur moment')}</button>}
          {room <= 0.5 && D < total && <p className="sx-hint bad">{t('Ce morceau est plus court que ton montage : la fin sera sans musique.')}</p>}
        </>}
      </div>
      <div>
        <label className="row st-switch"><div className="grow">{t('Garder le son des vidéos')}</div><input type="checkbox" className="switch" checked={matchSound} onChange={(e) => setMatchSound(e.target.checked)} /></label>
        {matchSound && <><div className="fx-sec"><b>{t('Équilibre')}</b><span className="muted">{t('musique {a} % · vidéos {b} %', { a: mix, b: 100 - mix })}</span></div>
          <input type="range" className="sx-range" min={10} max={95} value={mix} aria-label={t('Équilibre entre musique et vidéos')} onChange={(e) => set((m) => m && { ...m, mix: Number(e.target.value) / 100 }, 'mix')} />
          <label className="row st-switch"><div className="grow">{t('Laisser passer le public')}<div className="sub">{t('La musique baisse quand la salle crie (dans la vidéo finale)')}</div></div><input type="checkbox" className="switch" checked={!!music.duck} onChange={(e) => set((m) => m && { ...m, duck: e.target.checked || undefined })} /></label></>}
        <button className="btn secondary small block sx-best" disabled={beat === 'busy' || !music.audio} onClick={onBeat}><Ico n="music" />{beat === 'busy' ? t('Écoute du rythme…') : t('Caler les coupes sur le rythme')}</button>
        <button className="btn ghost small block" onClick={() => setBrowse((x) => !x)}>{browse ? t('Fermer le catalogue') : t('Changer de morceau')}</button>
      </div>
    </div>}
    {(browse || !music) && <>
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

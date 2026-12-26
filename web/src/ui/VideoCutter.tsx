// Couper une vidéo du montage : fin d'un quart et début du suivant dans la même vidéo, ou match entier filmé d'un seul tenant.
// On pose des coupures en regardant la vidéo ; chaque morceau est rangé dans un quart, ou exclu (mi-temps, temps morts…).
import { useEffect, useRef, useState } from 'react';
import { Sheet } from './kit';
import { Ico } from './icons';
import { t, lang } from '../lib/i18n';
import { haptic } from '../lib/util';
import { LONG_VIDEO, moveCut, numberSegs, segsFromCuts } from '../../../shared/quarters';
import type { VideoSeg } from '../../../shared/types';

export const clock = (x: number) => {
  const s = Math.max(0, Math.round(x)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};
/** Au dixième de seconde : « 13:24,3 » */
const clock1 = (x: number) => { const d = Math.max(0, Math.round(x * 10)); return `${clock(Math.floor(d / 10))}${lang() === 'en' ? '.' : ','}${d % 10}`; };
/** « Revoir » : secondes jouées avant et après la coupure */
const AROUND = 2;

export function VideoCutter({ name, src, duration, segs, quarter, onSave, onClose }: {
  name: string; src: string | null; duration: number; segs?: VideoSeg[] | null; quarter: 1 | 2 | 3 | 4;
  onSave: (segs: VideoSeg[] | null) => void; onClose: () => void;
}) {
  const v = useRef<HTMLVideoElement>(null);
  const [dur, setDur] = useState(duration || 0);
  const [time, setTime] = useState(0);
  const [list, setList] = useState<VideoSeg[]>(() => (segs?.length ? segs : [{ start: 0, end: duration || 0, quarter }]));
  // Mi-temps ou match entier : Q1, Q2, Q3, Q4 à la suite, tant qu'aucun quart n'a été choisi à la main
  const [auto, setAuto] = useState(() => !segs?.length || JSON.stringify(numberSegs(segs, quarter)) === JSON.stringify(segs));
  const num = (l: VideoSeg[]) => (auto && dur >= LONG_VIDEO ? numberSegs(l, quarter) : l);
  const [failed, setFailed] = useState(false);
  // Durée réelle lue dans la vidéo (celle du montage peut être arrondie)
  useEffect(() => { if (dur && list.length === 1 && list[0].end !== dur) setList([{ ...list[0], end: dur }]); }, [dur]); // eslint-disable-line react-hooks/exhaustive-deps
  const seek = (x: number) => { const y = Math.min(dur, Math.max(0, x)); setTime(y); if (v.current) v.current.currentTime = y; };
  const cuts = list.slice(1).map((s) => s.start);
  const rebuild = (c: number[]) => setList(num(segsFromCuts(c, dur, list, quarter)));
  const cutHere = () => rebuild([...cuts, time]);
  const canCut = dur > 2 && time >= 1 && time <= dur - 1 && !cuts.some((c) => Math.abs(c - time) < 1);
  // Réglage fin : l'image de la vidéo suit la coupure
  const nudge = (i: number, d: number) => { haptic(); stop(); const l = moveCut(list, i, d); setList(l); v.current?.pause(); seek(l[i].start); };
  // « Revoir » : deux secondes avant et après la coupure ; le morceau en cours est écrit sur la vidéo
  const [rev, setRev] = useState<{ i: number; after: boolean } | null>(null), raf = useRef(0), turn = useRef(0);
  const stop = () => { turn.current++; cancelAnimationFrame(raf.current); setRev(null); };
  useEffect(() => () => { turn.current++; cancelAnimationFrame(raf.current); }, []);
  const review = (i: number) => {
    const el = v.current; if (!el) return; haptic();
    if (rev?.i === i) { stop(); el.pause(); return; }
    cancelAnimationFrame(raf.current); const me = ++turn.current;
    const at = list[i].start, from = Math.max(0, at - AROUND), to = Math.min(dur, at + AROUND);
    el.currentTime = from; setTime(from); setRev({ i, after: false });
    const tick = () => {
      const x = el.currentTime;
      if (el.ended || (x >= to - 0.03 && !el.seeking)) { stop(); el.pause(); seek(at); return; }
      if (!el.seeking) { const after = x >= at; setTime(x); setRev((r) => (r && r.after !== after ? { ...r, after } : r)); }
      raf.current = requestAnimationFrame(tick);
    };
    el.play().then(() => { if (me === turn.current) raf.current = requestAnimationFrame(tick); }).catch(() => { if (me === turn.current) stop(); });
  };
  const nameOf = (i: number) => `${t('Morceau {n}', { n: i + 1 })} · ${list[i].off ? t('exclu') : `Q${list[i].quarter}`}`;
  const patch = (i: number, p: Partial<VideoSeg>) => setList(list.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const save = () => { onSave(list.length >= 2 ? list.map(({ start, end, quarter: q, off }) => ({ start, end, quarter: q, ...(off ? { off: true } : {}) })) : null); onClose(); };
  return (
    <Sheet title={t('Couper la vidéo')} onClose={onClose}>
      <p className="muted ellipsis" style={{ margin: '0 0 8px' }}>{name}</p>
      {src && !failed ? <div className="vc-v"><video ref={v} src={src} controls playsInline preload="metadata" style={{ width: '100%', borderRadius: 12, background: '#000', maxHeight: '38vh' }}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d); }}
        onTimeUpdate={(e) => { if (!e.currentTarget.paused) setTime(e.currentTarget.currentTime); }} onPause={(e) => { if (rev) stop(); setTime(e.currentTarget.currentTime); }} onError={() => setFailed(true)} />
        {rev && <span className={`vc-tag${rev.after ? ' after' : ''}`}>{nameOf(rev.after ? rev.i : rev.i - 1)}</span>}</div>
        : <div className="banner"><Ico n="alert" /><div style={{ fontSize: 14 }}>{t('Aperçu indisponible sur cet appareil : place les coupures avec le curseur et les minutes.')}</div></div>}
      <input type="range" min={0} max={dur || 1} step={0.1} value={time} onChange={(e) => { stop(); seek(Number(e.target.value)); }} aria-label={t('Position dans la vidéo')} style={{ width: '100%', marginTop: 10, accentColor: 'var(--accent)' }} />
      <p className="center" style={{ margin: '2px 0 6px', fontVariantNumeric: 'tabular-nums' }}><b>{clock1(time)}</b> / {clock(dur)}</p>
      <div className="hstack" style={{ justifyContent: 'space-between', gap: 6 }}>
        {[-10, -1].map((d) => <button key={d} className="btn small secondary" onClick={() => { stop(); seek(time + d); }}>{d} s</button>)}
        {[1, 10].map((d) => <button key={d} className="btn small secondary" onClick={() => { stop(); seek(time + d); }}>+{d} s</button>)}
      </div>
      <button className="btn mt" disabled={!canCut} onClick={cutHere}><Ico n="scissors" />{t('Couper ici ({t})', { t: clock1(time) })}</button>
      <p className="hint">{dur >= LONG_VIDEO ? t('Coupe à la fin de chaque quart-temps : les morceaux se rangent à la suite (Q1, Q2, Q3, Q4). Exclus la mi-temps ou un temps mort : la suite se renumérote.') : t('Coupe à la fin de chaque quart-temps, puis range chaque morceau dans son quart. Un morceau sans intérêt (mi-temps, temps mort) peut être exclu.')}</p>
      <div className="group">{list.map((s, i) => (
        <div key={i} className="row" style={{ display: 'block' }}>
          {i > 0 && <div className="vc-cut"><div className="vc-h"><Ico n="scissors" size={16} /><b>{t('Coupure à {t}', { t: clock1(s.start) })}</b>
              {src && !failed && <button className="btn small secondary" onClick={() => review(i)}><Ico n={rev?.i === i ? 'pause' : 'play'} size={14} />{rev?.i === i ? t('Stop') : t('Revoir')}</button>}</div>
            <div className="vc-n" role="group" aria-label={t('Déplacer la coupure')}>{[-1, -0.1, 0.1, 1].map((d) => <button key={d} className="btn small secondary" disabled={moveCut(list, i, d)[i].start === s.start} onClick={() => nudge(i, d)}>{d < 0 ? '−' : '+'}{String(Math.abs(d)).replace('.', lang() === 'en' ? '.' : ',')} s</button>)}</div></div>}
          <div style={{ opacity: s.off ? 0.55 : 1 }}>
          <div className="hstack" style={{ justifyContent: 'space-between', gap: 8 }}>
            <button className="grow vc-p" style={{ textAlign: 'left' }} onClick={() => { stop(); seek(s.start); }}><b>{t('Morceau {n}', { n: i + 1 })}</b>
              <span className="sub">{clock1(s.start)} – {clock1(s.end)}{s.off ? ` · ${t('exclu')}` : ''}</span></button>
            {list.length > 1 && <button className="btn small ghost" onClick={() => setList(num(list.map((x, j) => (j === i ? { ...x, off: !x.off } : x))))}>{s.off ? t('Réintégrer') : t('Exclure')}</button>}
            {i > 0 && <button className="icon-btn" aria-label={t('Retirer la coupure à {t}', { t: clock(s.start) })} onClick={() => rebuild(cuts.filter((c) => c !== s.start))}><Ico n="close" /></button>}
          </div>
          {!s.off && <div className="seg" style={{ margin: '8px 0 0' }}>{([1, 2, 3, 4] as const).map((q) => <button key={q} className={s.quarter === q ? 'on' : ''} onClick={() => { setAuto(false); patch(i, { quarter: q }); }}>Q{q}</button>)}</div>}
          </div></div>))}</div>
      <button className="btn mt" onClick={save}><Ico n="check" />{list.length >= 2 ? t('Valider le découpage') : t('Garder la vidéo entière')}</button>
    </Sheet>
  );
}

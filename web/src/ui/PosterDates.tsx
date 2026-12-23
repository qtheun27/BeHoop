// Vidéo d'un montage dont une affiche annonce une date : bouton posé sur l'image tant que l'affiche est là, et sous la vidéo.
import { useRef, useState, type ReactNode, type VideoHTMLAttributes } from 'react';
import { allEvents, eventDay, upcoming, webCal, type PosterDates } from '../../../shared/calendar';
import { WORKER_URL } from '../lib/config';
import { teamIndex } from '../lib/data';
import { lang, t, tn } from '../lib/i18n';
import { haptic } from '../lib/util';
import { CalendarButton } from './CalendarButton';
import { Ico } from './icons';
import { Sheet, useAsync } from './kit';

export function DatesVideo({ id, dates, after, ...v }: { id: string; dates: PosterDates[]; after?: ReactNode } & VideoHTMLAttributes<HTMLVideoElement>) {
  const [on, setOn] = useState(false), [open, setOpen] = useState(false), el = useRef<HTMLVideoElement>(null), next = upcoming(allEvents(dates));
  const look = () => { const x = el.current?.currentTime ?? 0; setOn(x > 0 && dates.some((d) => d.at != null && d.to != null && x >= d.at + 0.4 && x < d.to && upcoming(d.ev).length > 0)); };
  const go = () => { haptic(); el.current?.pause(); setOpen(true); };
  return <>
    <div className="bo-vid"><video ref={el} {...v} onTimeUpdate={look} onSeeked={look} />
      {on && !open && <button className="bo-cal" aria-label={t('Ajouter au calendrier')} onClick={go}><span className="btn"><Ico n="calendarAdd" />{t('Ajouter au calendrier')}</span></button>}</div>
    {after}
    {next.length > 0 && <div className="bo-calb"><button className="btn secondary" onClick={go}><Ico n="calendarAdd" />{t('Ajouter au calendrier')}</button></div>}
    {open && <DatesSheet id={id} dates={dates} onClose={() => setOpen(false)} />}
  </>;
}

function DatesSheet({ id, dates, onClose }: { id: string; dates: PosterDates[]; onClose: () => void }) {
  const next = upcoming(allEvents(dates)), teams = [...new Map(dates.flatMap((d) => d.t ?? []).map((x) => [x.id, x])).values()], idx = useAsync(() => (teams.length ? teamIndex() : Promise.resolve(null)), []);
  const known = teams.filter((x) => idx.data?.has(x.id));
  return <Sheet title={t('Ajouter au calendrier')} onClose={onClose}>
    <div className="group">{next.map((e) => <a key={`${e.n}${e.d}${e.h}`} className="row" href={webCal(e)} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}><Ico n="calendar" /><div className="grow" style={{ minWidth: 0 }}>{e.n}<div className="sub">{[eventDay(e, lang()), e.p].filter(Boolean).join(' · ')}</div></div><Ico n="external" /></a>)}</div>
    <p className="group-foot">{t('Touche une ligne pour l’ajouter dans ton agenda en ligne.')}</p>
    <a className="btn block" href={`${WORKER_URL}/q/${id}.ics`}><Ico n="calendarAdd" />{tn(next.length, 'Ajouter la date', 'Ajouter les {n} dates')}</a>
    {known.length > 0 && <><div className="group-title mt">{t('Tous les matchs, mis à jour tout seuls')}</div>
      <div className="group">{known.map((x) => <div key={x.id} className="row bo-calt"><div className="grow ellipsis">{x.n}</div><CalendarButton teamId={x.id} label={t('Suivre')} /></div>)}</div></>}
    <p className="muted" style={{ fontSize: 13, textAlign: 'center', margin: '14px 0 0' }}>{t('Si la date change, ton calendrier ne le saura pas : vérifie avant de partir.')}</p>
  </Sheet>;
}

// Événements du club dans l'Agenda (admin : tout le club ou des équipes ; coach : ses équipes) et dans le Vestiaire
// (joueurs, parents) : carte avec affiche, détail avec liens, réponse « je viens / je ne viens pas ».
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn, locale } from '../lib/i18n';
import { PreviewError } from '../lib/preview';
import { Sheet, Skeleton, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { today } from '../hoopcamp/engine';
import { useClub } from './ctx';
import * as E from './events';
import './events.css';

const day = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${d}T12:00`).toLocaleDateString(locale(), o);
export function evWhen(e: E.ClubEvent) {
  const d = e.end_date && e.end_date !== e.date ? `${day(e.date, { day: 'numeric', month: 'short' })} → ${day(e.end_date, { day: 'numeric', month: 'short' })}` : day(e.date);
  return `${d}${e.time ? ` · ${e.time}${e.end_time ? `–${e.end_time}` : ''}` : ''}`;
}
/** Prénom et initiale (réponses visibles par l'organisateur) */
const shortName = (n?: string | null) => { const p = (n ?? '').trim().split(/\s+/); return p[0] ? `${p[0]}${p[1] ? ` ${p[1][0].toUpperCase()}.` : ''}`.slice(0, 40) : ''; };

/** Qui peut créer / modifier : l'admin du club ; un coach pour ses équipes seulement */
export function useEvRights() {
  const k = useClub() as ReturnType<typeof useClub> | null; // null hors Espace Club (Vestiaire)
  const s = useSession();
  if (!k) return { admin: false, mine: [] as string[], can: (_: E.ClubEvent) => false };
  const admin = k.isClubAdmin || s.isAdmin;
  const mine = (k.club?.teams ?? []).map((x) => String(x.id)).filter((id) => admin || k.canEdit(id));
  return { admin, mine, can: (e: E.ClubEvent) => admin || (e.teams.length > 0 && e.teams.every((x) => k.canEdit(x))) };
}

// ---------------------------------------------------------------- Création / modification
export function EventSheet({ ev, onClose, onSaved }: { ev?: E.ClubEvent; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const k = useClub();
  const r = useEvRights();
  const [f, setF] = useState({ title: ev?.title ?? '', date: ev?.date ?? today(), end_date: ev?.end_date ?? '', time: ev?.time ?? '', end_time: ev?.end_time ?? '',
    location: ev?.location ?? '', desc: ev?.desc ?? '', rsvp: ev?.rsvp ?? true });
  const [teams, setTeams] = useState<string[]>(ev?.teams ?? (r.admin ? [] : r.mine.slice(0, 1)));
  const [links, setLinks] = useState<E.EvLink[]>(ev?.links?.length ? ev.links : []);
  // Affiche : undefined = inchangée, null = retirée, texte = nouvelle
  const [poster, setPoster] = useState<string | null | undefined>(undefined);
  const [thumb, setThumb] = useState(ev?.thumb ?? '');
  const old = useAsync(() => (ev?.poster ? E.posterOf(ev.id) : Promise.resolve(null)), [ev?.id]);
  const [notify, setNotify] = useState(!ev);
  const [busy, setBusy] = useState(false);
  const all = !teams.length;
  const badLink = links.some((l) => (l.url.trim() || l.label.trim()) && !E.cleanUrl(l.url));
  const ok = !!f.title.trim() && !!f.date && (r.admin || teams.length > 0) && !badLink && (!f.end_date || f.end_date >= f.date);
  const pick = async (file?: File) => {
    if (!file) return;
    const [big, small] = await Promise.all([E.jpegOf(file, 1080, 560_000), E.jpegOf(file, 360, 55_000)]);
    if (!big || !small) { s.toast(t('Image illisible par ton appareil. Fais une capture d’écran ou enregistre-la en JPEG.')); return; }
    setPoster(big); setThumb(small);
  };
  const save = async () => {
    if (!k.club) return;
    setBusy(true);
    try {
      const id = await E.saveClubEvent({ id: ev?.id, club_id: String(k.club.id), teams, title: f.title, date: f.date, end_date: f.end_date && f.end_date > f.date ? f.end_date : undefined,
        time: f.time || undefined, end_time: f.time && f.end_time ? f.end_time : undefined, location: f.location.trim().slice(0, 150) || undefined, desc: f.desc.trim().slice(0, 3000) || undefined,
        links: links.map((l) => ({ label: l.label.trim().slice(0, 60), url: E.cleanUrl(l.url) ?? '' })).filter((l) => l.url), thumb: poster === null ? undefined : thumb || undefined,
        poster: ev?.poster, rsvp: f.rsvp, created_by: ev?.created_by ?? s.user!.uid, by_name: ev?.by_name ?? (shortName(s.profile?.displayName) || undefined) }, poster);
      let msg = t('Enregistré.');
      if (notify) { const n = await E.notifyClubEvent(id); msg = n > 0 ? tn(n, 'Enregistré · {n} personne prévenue', 'Enregistré · {n} personnes prévenues') : n === 0 ? t('Enregistré · personne à prévenir pour l’instant') : t('Enregistré, mais la notification n’est pas partie.'); }
      s.toast(msg); onSaved(); onClose();
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!ev || !confirm(t('Supprimer cet événement ? Les réponses seront aussi supprimées.'))) return;
    try { await E.deleteClubEvent(ev); onSaved(); onClose(); } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); }
  };
  const shown = poster === undefined ? old.data : poster;
  const tg = (id: string) => setTeams(teams.includes(id) ? teams.filter((x) => x !== id) : [...teams, id]);
  return (
    <Sheet title={ev ? t('Modifier l’événement') : t('Événement du club')} onClose={onClose}>
      <div className="form">
        <div className="ev-aud">
          <span className="lbl-t">{t('Pour qui ?')}</span>
          <div className="chips wrap">
            {r.admin && <button className={`chip${all ? ' on' : ''}`} onClick={() => setTeams([])}><Ico n="club" />{t('Tout le club')}</button>}
            {r.mine.map((id) => <button key={id} className={`chip${teams.includes(id) ? ' on' : ''}`} onClick={() => tg(id)}>{k.team(id)?.cat ?? id}</button>)}
          </div>
          <small className="muted">{all ? t('Tous les membres du club : joueurs, parents, coachs et admins.') : tn(teams.length, 'Joueurs, parents et coachs de cette équipe.', 'Joueurs, parents et coachs de ces {n} équipes.')}</small>
        </div>
        <input className="field ev-title-in" placeholder={t('Titre (souper du club, stage de Pâques, tournoi…)')} value={f.title} maxLength={100} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <div className="two"><label className="lbl">{t('Date')}<input className="field" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="lbl">{t('Jusqu’au (facultatif)')}<input className="field" type="date" min={f.date} value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></label></div>
        <div className="two"><label className="lbl">{t('Début')}<input className="field" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
          <label className="lbl">{t('Fin')}<input className="field" type="time" value={f.end_time} disabled={!f.time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></label></div>
        <input className="field" placeholder={t('Lieu (salle, adresse)')} value={f.location} maxLength={150} onChange={(e) => setF({ ...f, location: e.target.value })} />
        <textarea className="field" rows={4} placeholder={t('Description : programme, prix, ce qu’il faut apporter…')} value={f.desc} maxLength={3000} onChange={(e) => setF({ ...f, desc: e.target.value })} />

        <span className="lbl-t">{t('Affiche ou image')}</span>
        {shown ? <div className="ev-poster-edit"><img src={shown} alt="" />
          <div className="hstack"><label className="btn small secondary"><Ico n="image" />{t('Changer')}<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
            <button className="btn small ghost danger" onClick={() => { setPoster(null); setThumb(''); }}>{t('Retirer')}</button></div></div>
          : <label className="ev-drop"><Ico n="image" /><b>{t('Ajouter une affiche')}</b><small>{t('Photo ou image (JPEG, PNG…), réduite automatiquement')}</small><input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>}
        <p className="hint" style={{ marginTop: 0 }}>{t('Pas de photo d’enfant reconnaissable sans l’accord de ses parents.')}</p>

        <span className="lbl-t">{t('Liens (inscription, billetterie, plan…)')}</span>
        {links.map((l, i) => {
          const bad = !!(l.url.trim() || l.label.trim()) && !E.cleanUrl(l.url);
          return <div key={i} className="ev-link-edit">
            <input className="field" placeholder={t('Texte du bouton')} value={l.label} maxLength={60} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <input className={`field${bad ? ' bad' : ''}`} inputMode="url" placeholder="https://…" value={l.url} maxLength={500} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
            <button className="icon-btn" aria-label={t('Retirer')} onClick={() => setLinks(links.filter((_, j) => j !== i))}><Ico n="close" /></button>
          </div>;
        })}
        {badLink && <small style={{ color: '#d64545' }}>{t('Adresse de lien invalide (elle doit commencer par https://).')}</small>}
        {links.length < 5 && <button className="btn small ghost" onClick={() => setLinks([...links, { label: '', url: '' }])}><Ico n="plus" />{t('Ajouter un lien')}</button>}

        <label className="row-check"><input type="checkbox" checked={f.rsvp} onChange={(e) => setF({ ...f, rsvp: e.target.checked })} />
          <span><b>{t('Demander « je viens / je ne viens pas »')}</b><small>{t('Tu vois qui vient et combien de personnes. Les réponses ne sont visibles que par l’admin du club et les coachs des équipes choisies.')}</small></span></label>
        <label className="row-check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          <span><b>{ev ? t('Prévenir à nouveau par notification') : t('Prévenir par notification')}</b><small>{t('Les personnes concernées qui ont activé les notifications.')}</small></span></label>
        <button className="btn volt" disabled={busy || !ok} onClick={save}>{busy ? t('Enregistrement…') : ev ? t('Enregistrer') : t('Publier l’événement')}</button>
        {ev && <button className="btn ghost danger" onClick={del}>{t('Supprimer')}</button>}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Affichage
function Audience({ e }: { e: E.ClubEvent }) {
  const k = useClub() as ReturnType<typeof useClub> | null;
  return <span className="ev-aud-pill">{!e.teams.length ? t('Tout le club') : e.teams.map((x) => k?.team(x)?.cat ?? '').filter(Boolean).join(' · ') || tn(e.teams.length, '{n} équipe', '{n} équipes')}</span>;
}
/** Carte d'un événement (Agenda, Vestiaire) */
export function EventCard({ e, onOpen, aud = true }: { e: E.ClubEvent; onOpen: () => void; aud?: boolean }) {
  const past = (e.end_date || e.date) < today();
  return (
    <button className={`ev-card${past ? ' past' : ''}`} onClick={onOpen}>
      {e.thumb ? <img className="ev-thumb" src={e.thumb} alt="" /> : <span className="ev-date"><b>{+e.date.slice(8)}</b><small>{day(e.date, { month: 'short' })}</small></span>}
      <span className="ev-body">
        <span className="ev-kick"><Ico n="calendar" />{t('Événement')}{aud ? <Audience e={e} /> : null}</span>
        <b className="ev-title">{e.title}</b>
        <span className="ev-sub">{evWhen(e)}{e.location ? ` · ${e.location}` : ''}</span>
      </span>
      <span className="chev">›</span>
    </button>
  );
}

/** Détail : affiche en grand, description, liens, réponse ; l'organisateur voit les réponses */
export function EventDetail({ e, onClose, onEdit }: { e: E.ClubEvent; onClose: () => void; onEdit?: () => void }) {
  const s = useSession();
  const r = useEvRights();
  const manage = !!s.user && r.can(e);
  const poster = useAsync(() => (e.poster ? E.posterOf(e.id) : Promise.resolve(null)), [e.id]);
  const [big, setBig] = useState(false);
  return (
    <Sheet title={e.title} onClose={onClose} right={manage && onEdit ? <button className="btn ghost small" onClick={onEdit}>{t('Modifier')}</button> : undefined}>
      <div className="form ev-detail">
        {e.poster && (poster.data ? <img className="ev-poster" src={poster.data} alt={e.title} onClick={() => setBig(true)} /> : poster.loading ? <div className="ev-poster ph" /> : null)}
        <div className="ev-facts">
          <div><Ico n="calendar" /><span>{evWhen(e)}</span></div>
          {e.location && <div><Ico n="pin" /><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}`} target="_blank" rel="noopener noreferrer">{e.location}</a></div>}
          <div><Ico n="users" /><Audience e={e} />{e.by_name ? <small className="muted"> · {t('par {n}', { n: e.by_name })}</small> : null}</div>
        </div>
        {e.desc && <p className="ev-desc">{e.desc}</p>}
        {!!e.links?.length && <div className="ev-links">{e.links.map((l, i) => <a key={i} className="btn secondary" href={l.url} target="_blank" rel="noopener noreferrer nofollow"><Ico n="external" />{l.label || new URL(l.url).hostname}</a>)}</div>}
        {e.rsvp && s.user && (e.end_date || e.date) >= today() && <Rsvp e={e} />}
        {e.rsvp && manage && <Replies e={e} />}
      </div>
      {big && poster.data && <div className="ev-zoom" onClick={() => setBig(false)} role="button" aria-label={t('Fermer')}><img src={poster.data} alt={e.title} /></div>}
    </Sheet>
  );
}

function Rsvp({ e }: { e: E.ClubEvent }) {
  const s = useSession();
  const cur = useAsync(() => E.myEvReply(e.id, s.user!.uid), [e.id]);
  const [v, setV] = useState<E.EvReply | null>(null);
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  const r = v ?? cur.data ?? null;
  useEffect(() => { if (cur.data?.n) setN(cur.data.n); }, [cur.data]);
  const send = async (st: 'p' | 'a', cnt = n) => {
    setBusy(true);
    try { await E.saveEvReply(e.id, s.user!.uid, st, cnt, shortName(s.profile?.displayName)); setV({ s: st, n: st === 'p' ? cnt : 0 }); s.toast(st === 'p' ? t('Super, c’est noté !') : t('C’est noté.')); }
    catch (x) { if (!(x instanceof PreviewError)) s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.')); } finally { setBusy(false); }
  };
  return (
    <div className="ev-rsvp">
      <b>{t('Tu viens ?')}</b>
      <div className="ev-rsvp-btns">
        <button className={`ev-yes${r?.s === 'p' ? ' on' : ''}`} disabled={busy} onClick={() => send('p')}><Ico n="checkCircle" />{t('Je viens')}</button>
        <button className={`ev-no${r?.s === 'a' ? ' on' : ''}`} disabled={busy} onClick={() => send('a')}><Ico n="close" />{t('Je ne viens pas')}</button>
      </div>
      {r?.s === 'p' && <div className="ev-count"><span>{t('Nombre de personnes')}</span>
        <button className="icon-btn" disabled={busy || n <= 1} onClick={() => { setN(n - 1); send('p', n - 1); }} aria-label="−">−</button><b>{n}</b>
        <button className="icon-btn" disabled={busy || n >= 9} onClick={() => { setN(n + 1); send('p', n + 1); }} aria-label="+">+</button></div>}
    </div>
  );
}

function Replies({ e }: { e: E.ClubEvent }) {
  const l = useAsync(() => E.evRepliesOf(e.id), [e.id]);
  if (l.loading) return <Skeleton n={1} />;
  const yes = (l.data ?? []).filter((x) => x.s === 'p'), no = (l.data ?? []).filter((x) => x.s === 'a');
  const people = yes.reduce((a, x) => a + (x.n || 1), 0);
  return (
    <div className="ev-replies">
      <h3 className="group-title">{t('Réponses')}</h3>
      <div className="ev-tally"><span className="yes"><b>{people}</b>{tn(people, 'personne vient', 'personnes viennent')}</span><span className="no"><b>{no.length}</b>{tn(no.length, 'ne vient pas', 'ne viennent pas')}</span></div>
      {!!yes.length && <p className="ev-names">{yes.map((x) => `${x.name || t('Sans nom')}${(x.n ?? 1) > 1 ? ` (${x.n})` : ''}`).join(' · ')}</p>}
      {!!no.length && <p className="ev-names muted">{t('Absents : {l}', { l: no.map((x) => x.name || t('Sans nom')).join(', ') })}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Vestiaire (joueurs, parents)
/** Les événements à venir des clubs et équipes de mes joueurs (moi, mes enfants) */
export function MyClubEvents({ clubs, teams }: { clubs: string[]; teams: string[] }) {
  const d = useAsync(async () => (await Promise.all(clubs.map((c) => E.clubEventsOf(c, today())))).flat().filter((e) => E.forTeams(e, teams)), [clubs.join(), teams.join()]);
  const [open, setOpen] = useState<E.ClubEvent | null>(null);
  if (!d.data?.length) return null;
  return (<>
    <div className="group-title">{t('Événements du club')}</div>
    <div className="ev-list">{d.data.slice(0, 6).map((e) => <EventCard key={e.id} e={e} aud={false} onOpen={() => setOpen(e)} />)}</div>
    {open && <EventDetail e={open} onClose={() => setOpen(null)} />}
  </>);
}

// Messages : annonces du club (admin, coachs → équipes et rôles choisis) et discussions privées entre ADULTES du club
// (admins, coachs, parents ; jamais de joueur ni d'enfant). Route #/messages, #/messages/<discussion>, #/messages/a-<annonce>.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn } from '../lib/i18n';
import { PreviewError } from '../lib/preview';
import { loadClub } from '../lib/data';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import * as E from './events';
import * as T from './talk';
import { useMyClubs, ADULT, short, when, type MyClub } from './myClubs';
import './space.css';

export default function Inbox({ id }: { id?: string }) {
  const s = useSession();
  const clubs = useMyClubs();
  const [tab, setTab] = useState<'ann' | 'disc'>(() => { try { return (sessionStorage.getItem('bh-inbox') as 'ann' | 'disc') || 'ann'; } catch { return 'ann'; } });
  useEffect(() => { document.title = `${t('Messages')} · BeHoop`; }, []);
  if (!s.user) return <main className="screen"><Empty ill="lock" title={t('Connecte-toi pour voir tes messages')} action={<button className="btn volt" onClick={() => s.requireAuth()}>{t('Se connecter')}</button>} /></main>;
  if (clubs.loading) return <main className="screen"><Skeleton n={4} /></main>;
  const my = clubs.data ?? [];
  const adult = my.some((c) => ADULT.some((r) => c.roles.has(r)));
  if (id === 'nouvelle') return <main className="screen inbox"><header className="inbox-head"><h1>{t('Messages')}</h1></header><AnnList clubs={my} openNew /></main>;
  if (id?.startsWith('a-')) return <main className="screen inbox"><AnnonceView id={id.slice(2)} clubs={my} /></main>;
  if (id && adult) return <main className="screen inbox thread-screen"><Thread id={id} /></main>;
  const go = (x: 'ann' | 'disc') => { setTab(x); try { sessionStorage.setItem('bh-inbox', x); } catch { /* */ } };
  return (
    <main className="screen inbox">
      <header className="inbox-head"><h1>{t('Messages')}</h1></header>
      {!my.length ? <Empty ill="users" title={t('Pas encore de club')} text={t('Les annonces et les messages de ton club arrivent ici dès que tu en fais partie.')} /> : <>
        {adult && <div className="seg" role="tablist">
          <button role="tab" className={tab === 'ann' ? 'on' : ''} aria-selected={tab === 'ann'} onClick={() => go('ann')}>{t('Annonces')}</button>
          <button role="tab" className={tab === 'disc' ? 'on' : ''} aria-selected={tab === 'disc'} onClick={() => go('disc')}>{t('Discussions')}<UnreadDot /></button>
        </div>}
        {tab === 'disc' && adult ? <DiscList clubs={my} /> : <AnnList clubs={my} />}
      </>}
    </main>
  );
}

function UnreadDot() {
  const s = useSession();
  const [n, setN] = useState(0);
  useEffect(() => (s.user ? T.watchDiscs(s.user.uid, (l) => setN(l.filter((d) => T.unread(d, s.user!.uid)).length)) : undefined), [s.user?.uid]);
  return n ? <span className="inbox-badge">{n}</span> : null;
}

// ---------- Annonces ----------
/** Ce que je peux gérer : admin du club (tout), coach (ses équipes) */
const canPublish = (c: MyClub) => c.roles.has('club_admin') || c.coachTeams.size > 0;

function AnnList({ clubs, openNew }: { clubs: MyClub[]; openNew?: boolean }) {
  const s = useSession();
  const uid = s.user!.uid;
  const [edit, setEdit] = useState(!!openNew && clubs.some(canPublish));
  const d = useAsync(async () => {
    const all = (await Promise.all(clubs.map(async (c) => (await T.annoncesOf(c.id, [...c.roles], uid, s.isAdmin)).filter((a) => a.created_by === uid || c.roles.has('club_admin') || !a.teams.length || a.teams.some((x) => c.teams.has(x))).map((a) => ({ a, c }))))).flat();
    return all.sort((x, y) => (y.a.created_at?.toMillis?.() ?? Date.now()) - (x.a.created_at?.toMillis?.() ?? Date.now()));
  }, [clubs.map((c) => c.id).join(), uid]);
  const pub = clubs.filter(canPublish);
  return (
    <>
      {pub.length > 0 && <button className="obs-new" onClick={() => setEdit(true)}><Ico n="bell" /><span><b>{t('Nouvelle annonce')}</b><small>{t('À tout le club, à des équipes, aux parents, aux coachs…')}</small></span><Ico n="plus" /></button>}
      {d.loading ? <Skeleton n={3} /> : !d.data?.length ? <Empty ill="bell" title={t('Aucune annonce')} text={t('Les annonces de ton club et de ton équipe apparaîtront ici.')} /> : (
        <div className="ann-list">{d.data.map(({ a, c }) => (
          <a key={a.id} className="ann-card" href={`#/messages/a-${a.id}`}>
            {a.thumb && <img src={a.thumb} alt="" />}
            <span className="grow"><small>{clubs.length > 1 ? `${c.name} · ` : ''}{a.by_name}{a.created_at ? ` · ${when(a.created_at)}` : ''}</small>
              <b>{a.title}</b>{a.text && <span className="ann-prev">{a.text}</span>}
              {a.ack && <span className="ann-ack">{t('Confirmation demandée')}</span>}</span>
          </a>))}</div>)}
      {edit && pub.length > 0 && <AnnSheet clubs={pub} onClose={() => { setEdit(false); if (openNew) location.hash = '/messages'; }} onSaved={() => d.reload()} />}
    </>
  );
}

function AnnonceView({ id, clubs }: { id: string; clubs: MyClub[] }) {
  const s = useSession();
  const uid = s.user!.uid;
  const a = useAsync(() => T.annonceOf(id), [id]);
  const mine = useAsync(() => T.myLu(id, uid), [id, uid]);
  const c = clubs.find((x) => x.id === a.data?.club_id);
  const manage = !!a.data && !!c && (a.data.created_by === uid || c.roles.has('club_admin') || (a.data.teams.length > 0 && a.data.teams.every((x) => c.coachTeams.has(x))));
  const lus = useAsync(() => (manage ? T.lusOf(id) : Promise.resolve(null)), [id, manage]);
  const name = short(s.profile?.displayName);
  useEffect(() => { if (a.data && !mine.loading && !mine.data && a.data.created_by !== uid) T.setLu(id, uid, name, false).catch(() => {}); }, [a.data, mine.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  if (a.loading) return <Skeleton n={3} />;
  if (!a.data) return <Empty ill="bell" title={t('Annonce introuvable')} text={t('Elle a peut-être été supprimée.')} action={<a className="btn secondary" href="#/messages">{t('Retour')}</a>} />;
  const x = a.data;
  const aud = [x.to_parent && t('parents'), x.to_player && t('joueurs'), x.to_coach && t('coachs'), x.to_admin && t('admins')].filter(Boolean).join(', ');
  const del = async () => { if (!confirm(t('Supprimer cette annonce ?'))) return; try { await T.deleteAnnonce(id); location.hash = '/messages'; } catch { s.toast(t('Accès refusé.')); } };
  return (
    <article className="ann-view">
      <a className="back-link" href="#/messages">‹ {t('Messages')}</a>
      {x.thumb && <img className="ann-img" src={x.thumb} alt="" />}
      <small className="muted">{c?.name}{x.by_name ? ` · ${x.by_name}` : ''}{x.created_at ? ` · ${when(x.created_at)}` : ''}</small>
      <h2>{x.title}</h2>
      {x.text && <p className="ann-text">{x.text}</p>}
      {!!x.links?.length && <div className="ev-links">{x.links.map((l, i) => <a key={i} className="btn secondary" href={l.url} target="_blank" rel="noopener noreferrer nofollow"><Ico n="external" />{l.label || new URL(l.url).hostname}</a>)}</div>}
      {x.ack && x.created_by !== uid && (mine.data?.ok ? <p className="ann-ok"><Ico n="checkCircle" />{t('Tu as confirmé avoir bien reçu cette annonce.')}</p>
        : <button className="btn volt" onClick={async () => { await T.setLu(id, uid, name, true); mine.reload(); }}><Ico n="check" />{t('Bien reçu')}</button>)}
      {manage && <section className="ann-stats">
        <small className="muted">{t('Pour : {a}', { a: aud })}{x.teams.length ? ` · ${tn(x.teams.length, '{n} équipe', '{n} équipes')}` : ` · ${t('tout le club')}`}</small>
        {lus.loading ? <Skeleton n={1} /> : <>
          <b>{tn(lus.data?.length ?? 0, 'Lue par {n} personne', 'Lue par {n} personnes')}{x.ack ? ` · ${tn((lus.data ?? []).filter((l) => l.ok).length, '{n} a confirmé', '{n} ont confirmé')}` : ''}</b>
          {!!lus.data?.length && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{lus.data.map((l) => `${l.name || '—'}${x.ack && l.ok ? ' ✓' : ''}`).join(', ')}</p>}
        </>}
        <button className="btn ghost danger" onClick={del}>{t('Supprimer l’annonce')}</button>
      </section>}
    </article>
  );
}

function AnnSheet({ clubs, onClose, onSaved }: { clubs: MyClub[]; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [cid, setCid] = useState(clubs[0].id);
  const c = clubs.find((x) => x.id === cid)!;
  const admin = c.roles.has('club_admin');
  const teamsInfo = useAsync(() => loadClub(Number(cid)).then((x) => x.club.teams).catch(() => []), [cid]);
  const pickable = (teamsInfo.data ?? []).filter((tm) => admin || c.coachTeams.has(String(tm.id)));
  const [teams, setTeams] = useState<string[]>(admin ? [] : [...c.coachTeams].slice(0, 1));
  const [aud, setAud] = useState<Set<T.Aud>>(new Set(['parent', 'player']));
  const [f, setF] = useState({ title: '', text: '', ack: false });
  const [links, setLinks] = useState<E.EvLink[]>([]);
  const [thumb, setThumb] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const badLink = links.some((l) => (l.url.trim() || l.label.trim()) && !E.cleanUrl(l.url));
  const ok = !!f.title.trim() && aud.size > 0 && (admin || teams.length > 0) && !badLink;
  const tg = (id: string) => setTeams(teams.includes(id) ? teams.filter((x) => x !== id) : [...teams, id]);
  const ta = (r: T.Aud) => { const n = new Set(aud); if (n.has(r)) n.delete(r); else n.add(r); setAud(n); };
  const pick = async (file?: File) => { if (!file) return; const x = await E.jpegOf(file, 720, 58_000); if (!x) s.toast(t('Image illisible par ton appareil. Fais une capture d’écran ou enregistre-la en JPEG.')); else setThumb(x); };
  const save = async () => {
    setBusy(true);
    try {
      const id = await T.saveAnnonce({ club_id: cid, teams, to_admin: aud.has('club_admin'), to_coach: aud.has('coach'), to_parent: aud.has('parent'), to_player: aud.has('player'),
        title: f.title, text: f.text, ack: f.ack, links: links.map((l) => ({ label: l.label.trim().slice(0, 60), url: E.cleanUrl(l.url) ?? '' })).filter((l) => l.url), thumb: thumb || undefined,
        created_by: s.user!.uid, by_name: short(s.profile?.displayName) });
      let msg = t('Annonce publiée.');
      if (notify) { const n = await T.notifyAnnonce(id); msg = n > 0 ? tn(n, 'Annonce publiée · {n} personne prévenue', 'Annonce publiée · {n} personnes prévenues') : n === 0 ? t('Annonce publiée · personne à prévenir pour l’instant') : t('Annonce publiée, mais la notification n’est pas partie.'); }
      s.toast(msg); onSaved(); onClose();
    } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Nouvelle annonce')} onClose={onClose}>
      <div className="form">
        {clubs.length > 1 && <select className="field" value={cid} onChange={(e) => { setCid(e.target.value); setTeams([]); }}>{clubs.map((x) => <option key={x.id} value={x.id}>{x.name || x.id}</option>)}</select>}
        <span className="lbl-t">{t('Quelles équipes ?')}</span>
        <div className="chips wrap">
          {admin && <button className={`chip${!teams.length ? ' on' : ''}`} onClick={() => setTeams([])}><Ico n="club" />{t('Tout le club')}</button>}
          {pickable.map((tm) => <button key={tm.id} className={`chip${teams.includes(String(tm.id)) ? ' on' : ''}`} onClick={() => tg(String(tm.id))}>{tm.cat}</button>)}
        </div>
        <span className="lbl-t">{t('Pour qui ?')}</span>
        <div className="chips wrap">{(['parent', 'player', 'coach', 'club_admin'] as T.Aud[]).map((r) => <button key={r} className={`chip${aud.has(r) ? ' on' : ''}`} aria-pressed={aud.has(r)} onClick={() => ta(r)}>
          {r === 'parent' ? t('Parents') : r === 'player' ? t('Joueurs') : r === 'coach' ? t('Coachs') : t('Admins')}</button>)}</div>
        <input className="field ev-title-in" placeholder={t('Titre')} value={f.title} maxLength={100} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <textarea className="field" rows={5} placeholder={t('Ton message…')} value={f.text} maxLength={3000} onChange={(e) => setF({ ...f, text: e.target.value })} />
        {thumb ? <div className="ev-poster-edit"><img src={thumb} alt="" /><div className="hstack"><button className="btn small ghost danger" onClick={() => setThumb('')}>{t('Retirer')}</button></div></div>
          : <label className="btn small secondary" style={{ justifySelf: 'start' }}><Ico n="image" />{t('Ajouter une image')}<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>}
        {links.map((l, i) => {
          const bad = (l.url.trim() || l.label.trim()) && !E.cleanUrl(l.url);
          return <div key={i} className="ev-link-row">
            <input className="field" placeholder={t('Texte du bouton')} value={l.label} maxLength={60} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <input className={`field${bad ? ' bad' : ''}`} inputMode="url" placeholder="https://…" value={l.url} maxLength={500} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
            <button className="icon-btn" aria-label={t('Retirer')} onClick={() => setLinks(links.filter((_, j) => j !== i))}><Ico n="close" /></button></div>;
        })}
        {links.length < 5 && <button className="btn small ghost" style={{ justifySelf: 'start' }} onClick={() => setLinks([...links, { label: '', url: '' }])}><Ico n="plus" />{t('Ajouter un lien')}</button>}
        <label className="hstack" style={{ fontSize: 14 }}><input type="checkbox" checked={f.ack} onChange={(e) => setF({ ...f, ack: e.target.checked })} />{t('Demander une confirmation « bien reçu »')}</label>
        <label className="hstack" style={{ fontSize: 14 }}><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />{t('Prévenir par notification')}</label>
        <p className="hint" style={{ marginTop: 0 }}>{t('Pas de photo d’enfant reconnaissable sans l’accord de ses parents.')}</p>
        <button className="btn volt" disabled={!ok || busy} onClick={save}>{t('Publier l’annonce')}</button>
      </div>
    </Sheet>
  );
}

// ---------- Discussions ----------
function DiscList({ clubs }: { clubs: MyClub[] }) {
  const s = useSession();
  const uid = s.user!.uid;
  const [l, setL] = useState<T.Disc[] | null>(null);
  const [nw, setNw] = useState(false);
  useEffect(() => T.watchDiscs(uid, setL), [uid]);
  const adultClubs = clubs.filter((c) => ADULT.some((r) => c.roles.has(r)));
  return (
    <>
      <button className="obs-new" onClick={() => setNw(true)}><Ico n="comment" /><span><b>{t('Nouvelle discussion')}</b><small>{t('Avec un coach, un parent, l’admin du club…')}</small></span><Ico n="plus" /></button>
      {l === null ? <Skeleton n={3} /> : !l.length ? <Empty ill="users" title={t('Aucune discussion')} text={t('Discussions privées entre adultes du club : coachs, admins et parents.')} /> : (
        <div className="group">{l.map((d) => {
          const un = T.unread(d, uid), title = T.discTitle(d, uid);
          return (
            <a key={d.id} className={`row disc-row${un ? ' un' : ''}`} href={`#/messages/${d.id}`}>
              <span className="mem-av">{d.kind === 'direct' ? (title[0] ?? '?').toUpperCase() : <Ico n="users" />}</span>
              <span className="grow"><span className="nm">{title}</span><span className="sub">{d.last ? `${d.last.by === uid ? t('Toi') : d.last.name ?? ''} : ${d.last.text}` : t('Pas encore de message')}</span></span>
              <span className="disc-meta"><small>{when(d.last?.at ?? d.at)}</small>{un && <i className="disc-dot" />}</span>
            </a>);
        })}</div>)}
      <p className="hint">{t('Privé : seuls les participants lisent une discussion. Pas de joueurs ni d’enfants. Les messages sont effacés après 12 mois.')}</p>
      {nw && <NewDisc clubs={adultClubs} onClose={() => setNw(false)} />}
    </>
  );
}

function NewDisc({ clubs, onClose }: { clubs: MyClub[]; onClose: () => void }) {
  const s = useSession();
  const [cid, setCid] = useState(clubs[0]?.id ?? '');
  const c = clubs.find((x) => x.id === cid);
  const ct = useAsync(() => (cid ? T.contactsOf(cid) : Promise.resolve([] as T.Contact[])), [cid]);
  const teamsInfo = useAsync(() => (cid ? loadClub(Number(cid)).then((x) => x.club.teams).catch(() => []) : Promise.resolve([])), [cid]);
  const [sel, setSel] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const staffTeams = (teamsInfo.data ?? []).filter((tm) => c?.roles.has('club_admin') || c?.coachTeams.has(String(tm.id)));
  const cat = (id: string) => teamsInfo.data?.find((x) => String(x.id) === id)?.cat ?? '';
  const ROLE: Record<string, string> = { club_admin: 'Admin du club', coach: 'Coach', parent: 'Parent' };
  const shown = (ct.data ?? []).filter((x) => !q.trim() || x.name.toLowerCase().includes(q.trim().toLowerCase()));
  const open = async (p: Parameters<typeof T.newDisc>[1]) => {
    setBusy(true);
    try { const id = await T.newDisc(cid, p); onClose(); location.hash = `/messages/${id}`; } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Nouvelle discussion')} onClose={onClose}>
      <div className="form">
        {clubs.length > 1 && <select className="field" value={cid} onChange={(e) => { setCid(e.target.value); setSel([]); }}>{clubs.map((x) => <option key={x.id} value={x.id}>{x.name || x.id}</option>)}</select>}
        {staffTeams.length > 0 && <>
          <span className="lbl-t">{t('Groupe avec les parents d’une équipe')}</span>
          <div className="chips wrap">{staffTeams.map((tm) => <button key={tm.id} className="chip" disabled={busy} onClick={() => open({ team_id: String(tm.id), team_label: t('Parents {c}', { c: tm.cat }) })}><Ico n="users" />{tm.cat}</button>)}</div>
        </>}
        <span className="lbl-t">{t('Ou choisis une ou plusieurs personnes')}</span>
        <input className="field" type="search" placeholder={t('Rechercher…')} value={q} onChange={(e) => setQ(e.target.value)} />
        {ct.loading ? <Skeleton n={3} /> : ct.error ? <p className="hint">{t('Accès refusé.')}</p> : !shown.length ? <p className="hint">{t('Personne à contacter pour l’instant.')}</p> : (
          <div className="group contact-list">{shown.map((x) => {
            const on = sel.includes(x.uid);
            return <button key={x.uid} className={`row${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setSel(on ? sel.filter((u) => u !== x.uid) : [...sel, x.uid])}>
              <span className="mem-av">{on ? <Ico n="check" /> : (x.name[0] ?? '?').toUpperCase()}</span>
              <span className="grow"><span className="nm">{x.name}</span><span className="sub">{x.roles.map((r) => t(ROLE[r] ?? r)).join(', ')}{x.teams.length ? ` · ${x.teams.map(cat).filter(Boolean).join(', ')}` : ''}</span></span>
            </button>;
          })}</div>)}
        {sel.length > 1 && <input className="field" placeholder={t('Nom du groupe (facultatif)')} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />}
        <button className="btn volt" disabled={!sel.length || busy} onClick={() => open({ uids: sel, title: title.trim() || undefined })}>{sel.length > 1 ? t('Créer le groupe ({n})', { n: sel.length + 1 }) : t('Écrire')}</button>
      </div>
    </Sheet>
  );
}

function Thread({ id }: { id: string }) {
  const s = useSession();
  const uid = s.user!.uid;
  const [d, setD] = useState<T.Disc | null | undefined>(undefined);
  const [msgs, setMsgs] = useState<T.Msg[] | null>(null);
  const [txt, setTxt] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => T.watchDiscs(uid, (l) => setD(l.find((x) => x.id === id) ?? null)), [uid, id]);
  useEffect(() => (d ? T.watchMsgs(id, setMsgs) : undefined), [id, !!d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (msgs?.length) { end.current?.scrollIntoView({ block: 'end' }); if (d && T.unread(d, uid)) T.markSeen(id, uid); } }, [msgs?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = useMemo(() => (d ? T.discTitle(d, uid) : ''), [d, uid]);
  if (d === undefined) return <Skeleton n={4} />;
  if (d === null) return <Empty ill="users" title={t('Discussion introuvable')} text={t('Tu n’en fais plus partie, ou elle n’existe plus.')} action={<a className="btn secondary" href="#/messages">{t('Retour')}</a>} />;
  const send = async () => {
    const x = txt;
    if (!x.trim()) return;
    // Zone vidée tout de suite : on peut écrire le message suivant pendant l'envoi ; le texte revient si l'envoi échoue
    setTxt('');
    try { await T.sendMsg(id, uid, short(s.profile?.displayName) || '—', x); } catch (e) { setTxt((cur) => (cur ? `${x}\n${cur}` : x)); if (!(e instanceof PreviewError)) s.toast(t('Envoi impossible.')); }
  };
  const leave = async () => { if (!confirm(t('Quitter cette discussion ? Tu ne verras plus ses messages.'))) return; try { await T.leaveDisc(d, uid); location.hash = '/messages'; } catch { s.toast(t('Accès refusé.')); } };
  const others = d.members.filter((u) => u !== uid).map((u) => d.names?.[u] ?? '—');
  return (
    <>
      <header className="thread-head">
        <a className="back-link" href="#/messages" aria-label={t('Messages')}>‹</a>
        <span className="grow"><b>{title}</b>{d.kind !== 'direct' && <small>{tn(d.members.length, '{n} participant', '{n} participants')} · {others.join(', ')}</small>}</span>
        <button className="btn small ghost" onClick={leave}>{t('Quitter')}</button>
      </header>
      <div className="thread-msgs">
        <p className="thread-note"><Ico n="lock" />{t('Discussion privée entre adultes du club. Messages effacés après 12 mois.')}</p>
        {msgs === null ? <Skeleton n={3} /> : msgs.map((m, i) => {
          const me = m.by === uid, first = i === 0 || msgs[i - 1].by !== m.by;
          return (
            <div key={m.id} className={`bubble${me ? ' me' : ''}`}>
              {!me && first && d.kind !== 'direct' && <small className="bubble-who">{m.name}</small>}
              <span className="bubble-txt">{m.text}</span>
              <small className="bubble-at">{when(m.at)}{me && <button className="bubble-del" aria-label={t('Supprimer le message')} onClick={async () => { if (confirm(t('Supprimer ce message ?'))) await T.deleteMsg(id, m.id).catch(() => s.toast(t('Accès refusé.'))); }}>×</button>}</small>
            </div>);
        })}
        <div ref={end} />
      </div>
      <div className="thread-input">
        <textarea className="field" rows={1} placeholder={t('Écris un message…')} maxLength={2000} value={txt} onChange={(e) => setTxt(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(); } }} />
        <button className="btn volt" disabled={!txt.trim()} onClick={send} aria-label={t('Envoyer')}><Ico n="chevRight" /></button>
      </div>
    </>
  );
}

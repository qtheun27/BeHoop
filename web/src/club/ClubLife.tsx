// Vie du club : bénévoles (créneaux publiés par l'admin du club ou par un coach pour ses équipes ; les adultes du club
// s'inscrivent, prénom + initiale) et documents du club (lien ou PDF, publiés par l'admin, lus par les membres).
// Route #/club-vie (onglet « benevoles » ou « docs »).
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn, locale } from '../lib/i18n';
import { PreviewError } from '../lib/preview';
import { loadClub } from '../lib/data';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { today } from '../hoopcamp/engine';
import * as L from './clublife';
import { useMyClubs, ADULT, short, type MyClub } from './myClubs';
import './space.css';

type Tab = 'benevoles' | 'docs';
type TeamInfo = { id: number | string; cat: string };
const canSlots = (c: MyClub) => c.roles.has('club_admin') || c.coachTeams.size > 0;
const dayOf = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });

export default function ClubLife({ tab: t0 }: { tab?: string }) {
  const s = useSession();
  const clubs = useMyClubs();
  const [tab, setTab] = useState<Tab>(t0 === 'docs' ? 'docs' : 'benevoles');
  useEffect(() => { document.title = `${t('Vie du club')} · BeHoop`; }, []);
  if (!s.user) return <main className="screen"><Empty ill="lock" title={t('Connecte-toi pour voir la vie du club')} action={<button className="btn volt" onClick={() => s.requireAuth()}>{t('Se connecter')}</button>} /></main>;
  if (clubs.loading) return <main className="screen"><Skeleton n={4} /></main>;
  const my = clubs.data ?? [];
  return (
    <main className="screen inbox">
      <header className="inbox-head"><h1>{t('Vie du club')}</h1></header>
      {!my.length ? <Empty ill="users" title={t('Pas encore de club')} text={t('Les bénévoles et les documents de ton club arrivent ici dès que tu en fais partie.')} /> : <>
        <div className="seg" role="tablist">
          <button role="tab" className={tab === 'benevoles' ? 'on' : ''} aria-selected={tab === 'benevoles'} onClick={() => setTab('benevoles')}>{t('Bénévoles')}</button>
          <button role="tab" className={tab === 'docs' ? 'on' : ''} aria-selected={tab === 'docs'} onClick={() => setTab('docs')}>{t('Documents')}</button>
        </div>
        {tab === 'benevoles' ? <Slots clubs={my} /> : <Docs clubs={my} />}
      </>}
    </main>
  );
}

/** Équipes de chaque club (pour les noms de catégories) */
function useTeams(clubs: MyClub[]) {
  return useAsync(async () => {
    const out: Record<string, TeamInfo[]> = {};
    await Promise.all(clubs.map(async (c) => { out[c.id] = await loadClub(Number(c.id)).then((x) => x.club.teams as TeamInfo[]).catch(() => []); }));
    return out;
  }, [clubs.map((c) => c.id).join()]);
}

// ---------- Bénévoles ----------
function Slots({ clubs }: { clubs: MyClub[] }) {
  const s = useSession();
  const uid = s.user!.uid;
  const teams = useTeams(clubs);
  const [edit, setEdit] = useState(false);
  const d = useAsync(async () => {
    const from = today();
    const all = (await Promise.all(clubs.map(async (c) => (await L.slotsOf(c.id).catch(() => [])).filter((x) => x.date >= from && (c.roles.has('club_admin') || x.created_by === uid || !x.teams.length || x.teams.some((tm) => c.teams.has(tm)))).map((x) => ({ x, c }))))).flat();
    const ins = await Promise.all(all.map(({ x }) => L.inscritsOf(x.id).catch(() => [] as L.Inscrit[])));
    return all.map((a, i) => ({ ...a, ins: ins[i] })).sort((a, b) => `${a.x.date} ${a.x.time ?? ''}`.localeCompare(`${b.x.date} ${b.x.time ?? ''}`));
  }, [clubs.map((c) => c.id).join(), uid]);
  const pub = clubs.filter(canSlots);
  const name = short(s.profile?.displayName);
  const act = async (f: () => Promise<unknown>, ok: string) => { try { await f(); s.toast(ok); d.reload(); } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } };
  return (
    <>
      {pub.length > 0 && <button className="obs-new" onClick={() => setEdit(true)}><Ico n="users" /><span><b>{t('Demander des bénévoles')}</b><small>{t('Bar, table de marque, transport, arbitrage…')}</small></span><Ico n="plus" /></button>}
      {d.loading ? <Skeleton n={3} /> : !d.data?.length ? <Empty ill="users" title={t('Aucun créneau à venir')} text={t('Quand le club ou un coach cherche de l’aide (bar, table de marque, transport…), les créneaux apparaissent ici.')} /> : (
        <div className="ann-list">{d.data.map(({ x, c, ins }) => {
          const mine = ins.some((i) => i.uid === uid), full = ins.length >= x.need;
          const manage = c.roles.has('club_admin') || x.created_by === uid || (x.teams.length > 0 && x.teams.every((tm) => c.coachTeams.has(tm)));
          const adult = ADULT.some((r) => c.roles.has(r));
          const cats = x.teams.map((tm) => (teams.data?.[c.id] ?? []).find((y) => String(y.id) === tm)?.cat).filter(Boolean).join(', ');
          return (
            <section key={x.id} className="slot-card">
              <small className="muted">{dayOf(x.date)}{x.time ? ` · ${x.time}${x.end_time ? `–${x.end_time}` : ''}` : ''}{clubs.length > 1 ? ` · ${c.name}` : ''}</small>
              <b className="slot-title">{x.title}</b>
              <small className="muted">{cats || t('Tout le club')}{x.by_name ? ` · ${x.by_name}` : ''}</small>
              {x.note && <p className="slot-note">{x.note}</p>}
              <div className="slot-bar" aria-hidden><i style={{ width: `${Math.min(100, (ins.length / x.need) * 100)}%` }} /></div>
              <span className="slot-count">{full ? t('Complet · {n}/{m}', { n: ins.length, m: x.need }) : tn(x.need - ins.length, 'Encore {n} place · {i}/{m}', 'Encore {n} places · {i}/{m}', { i: ins.length, m: x.need })}</span>
              {ins.length > 0 && <div className="chips wrap">{ins.map((i) => <span key={i.uid} className="chip on slot-who">{i.name}
                {manage && i.uid !== uid && <button className="slot-x" aria-label={t('Retirer {n}', { n: i.name })} onClick={() => confirm(t('Retirer {n} de ce créneau ?', { n: i.name })) && act(() => L.leaveSlot(x.id, i.uid), t('Retiré.'))}>×</button>}</span>)}</div>}
              <div className="hstack">
                {adult && (mine ? <button className="btn small secondary" onClick={() => act(() => L.leaveSlot(x.id, uid), t('Désinscription faite.'))}>{t('Me désinscrire')}</button>
                  : !full && <button className="btn small volt" onClick={() => act(() => L.joinSlot(x.id, uid, name), t('Merci ! Tu es inscrit·e.'))}><Ico n="check" />{t('Je m’inscris')}</button>)}
                {manage && <button className="btn small ghost danger" onClick={() => confirm(t('Supprimer ce créneau et ses inscriptions ?')) && act(() => L.deleteSlot(x.id), t('Créneau supprimé.'))}>{t('Supprimer')}</button>}
              </div>
            </section>);
        })}</div>)}
      <p className="hint">{t('Seuls les membres du club voient les créneaux et les prénoms des inscrits. Les créneaux passés disparaissent de la liste et sont effacés après 3 mois.')}</p>
      {edit && <SlotSheet clubs={pub} teams={teams.data ?? {}} onClose={() => setEdit(false)} onSaved={() => d.reload()} />}
    </>
  );
}

const IDEAS = ['Bar', 'Table de marque', 'Transport', 'Arbitrage', 'Rangement', 'Accueil'];
function SlotSheet({ clubs, teams, onClose, onSaved }: { clubs: MyClub[]; teams: Record<string, TeamInfo[]>; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [cid, setCid] = useState(clubs[0].id);
  const c = clubs.find((x) => x.id === cid)!;
  const admin = c.roles.has('club_admin');
  const pickable = (teams[cid] ?? []).filter((tm) => admin || c.coachTeams.has(String(tm.id)));
  const [sel, setSel] = useState<string[]>(admin ? [] : [...c.coachTeams].slice(0, 1));
  const [f, setF] = useState({ title: '', date: today(), time: '', end_time: '', need: 2, note: '' });
  const [busy, setBusy] = useState(false);
  const ok = !!f.title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.date >= today() && f.need >= 1 && (admin || sel.length > 0);
  const tg = (id: string) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const save = async () => {
    setBusy(true);
    try { await L.saveSlot({ club_id: cid, teams: sel, ...f, created_by: s.user!.uid, by_name: short(s.profile?.displayName) }); s.toast(t('Créneau publié.')); onSaved(); onClose(); }
    catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Demander des bénévoles')} onClose={onClose}>
      <div className="form">
        {clubs.length > 1 && <select className="field" value={cid} onChange={(e) => { setCid(e.target.value); setSel([]); }}>{clubs.map((x) => <option key={x.id} value={x.id}>{x.name || x.id}</option>)}</select>}
        <span className="lbl-t">{t('Pour quelles équipes ?')}</span>
        <div className="chips wrap">
          {admin && <button className={`chip${!sel.length ? ' on' : ''}`} onClick={() => setSel([])}><Ico n="club" />{t('Tout le club')}</button>}
          {pickable.map((tm) => <button key={tm.id} className={`chip${sel.includes(String(tm.id)) ? ' on' : ''}`} onClick={() => tg(String(tm.id))}>{tm.cat}</button>)}
        </div>
        <span className="lbl-t">{t('Quoi ?')}</span>
        <div className="chips wrap">{IDEAS.map((x) => <button key={x} className={`chip${f.title === t(x) ? ' on' : ''}`} onClick={() => setF({ ...f, title: t(x) })}>{t(x)}</button>)}</div>
        <input className="field" placeholder={t('Ou écris ta demande')} value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <label className="lbl">{t('Date')}<input className="field" type="date" min={today()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <div className="ev-link-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="lbl">{t('De')}<input className="field" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
          <label className="lbl">{t('À')}<input className="field" type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></label>
        </div>
        <label className="lbl">{t('Combien de personnes ?')}<input className="field" type="number" min={1} max={30} value={f.need} onChange={(e) => setF({ ...f, need: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} /></label>
        <textarea className="field" rows={3} placeholder={t('Précisions (facultatif)')} value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className="btn volt" disabled={!ok || busy} onClick={save}>{t('Publier le créneau')}</button>
      </div>
    </Sheet>
  );
}

// ---------- Documents ----------
function Docs({ clubs }: { clubs: MyClub[] }) {
  const s = useSession();
  const d = useAsync(async () => (await Promise.all(clubs.map(async (c) => (await L.docsOf(c.id).catch(() => [])).map((x) => ({ x, c }))))).flat(), [clubs.map((c) => c.id).join()]);
  const adm = clubs.filter((c) => c.roles.has('club_admin'));
  const [add, setAdd] = useState(false);
  const open = async (x: L.ClubDoc) => {
    if (!x.file) { if (x.url) window.open(x.url, '_blank', 'noopener,noreferrer'); return; }
    try { await L.openPdf(x.id, x.title); } catch { s.toast(t('Document introuvable.')); }
  };
  const del = async (x: L.ClubDoc) => { if (!confirm(t('Supprimer « {t} » ?', { t: x.title }))) return; try { await L.deleteClubDoc(x); d.reload(); } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } };
  return (
    <>
      {adm.length > 0 && <button className="obs-new" onClick={() => setAdd(true)}><Ico n="folder" /><span><b>{t('Ajouter un document')}</b><small>{t('Règlement, formulaire, calendrier… (lien ou PDF)')}</small></span><Ico n="plus" /></button>}
      {d.loading ? <Skeleton n={3} /> : !d.data?.length ? <Empty ill="folder" title={t('Aucun document')} text={t('Le règlement, les formulaires et autres documents du club apparaîtront ici.')} /> : (
        <div className="group">{d.data.map(({ x, c }) => (
          <div key={x.id} className="row">
            <button className="doc-open" onClick={() => open(x)}><Ico n={x.file ? 'folder' : 'external'} /><span className="grow"><span className="nm">{x.title}</span>
              <span className="sub">{x.file ? `PDF · ${Math.max(1, Math.round((x.size ?? 0) / 1024))} Ko` : (() => { try { return new URL(x.url ?? '').hostname; } catch { return ''; } })()}{clubs.length > 1 ? ` · ${c.name}` : ''}</span></span></button>
            {c.roles.has('club_admin') && <button className="icon-btn" aria-label={t('Supprimer « {t} »', { t: x.title })} onClick={() => del(x)}><Ico n="close" /></button>}
          </div>))}</div>)}
      {add && <DocSheet clubs={adm} onClose={() => setAdd(false)} onSaved={() => d.reload()} />}
    </>
  );
}

function DocSheet({ clubs, onClose, onSaved }: { clubs: MyClub[]; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [cid, setCid] = useState(clubs[0].id);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [pdf, setPdf] = useState<{ data: string; size: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const urlOk = /^https?:\/\/[^\s]+$/.test(url.trim());
  const ok = !!title.trim() && (!!pdf || urlOk);
  const pick = async (f?: File) => {
    if (!f) return;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { s.toast(t('Choisis un fichier PDF.')); return; }
    if (f.size > L.PDF_MAX) { s.toast(t('PDF trop lourd : 700 Ko au plus. Sinon, mets-le en ligne et ajoute le lien.')); return; }
    const raw = await L.fileToDataUrl(f);
    setPdf({ data: `data:application/pdf;base64,${raw.slice(raw.indexOf(',') + 1)}`, size: f.size, name: f.name });
    if (!title.trim()) setTitle(f.name.replace(/\.pdf$/i, '').slice(0, 100));
  };
  const save = async () => {
    setBusy(true);
    try { await L.addClubDoc(cid, s.user!.uid, title, url, pdf?.data ?? null, pdf?.size ?? 0); s.toast(t('Document ajouté.')); onSaved(); onClose(); }
    catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Ajouter un document')} onClose={onClose}>
      <div className="form">
        {clubs.length > 1 && <select className="field" value={cid} onChange={(e) => setCid(e.target.value)}>{clubs.map((x) => <option key={x.id} value={x.id}>{x.name || x.id}</option>)}</select>}
        <input className="field" placeholder={t('Titre (ex. Règlement d’ordre intérieur)')} value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        {pdf ? <div className="hstack"><Ico n="folder" /><span className="grow">{pdf.name} · {Math.max(1, Math.round(pdf.size / 1024))} Ko</span><button className="btn small ghost danger" onClick={() => setPdf(null)}>{t('Retirer')}</button></div> : <>
          <label className="btn small secondary" style={{ justifySelf: 'start' }}><Ico n="folder" />{t('Choisir un PDF (700 Ko max.)')}<input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
          <span className="lbl-t">{t('ou un lien')}</span>
          <input className={`field${url.trim() && !urlOk ? ' bad' : ''}`} inputMode="url" placeholder="https://…" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} />
        </>}
        <p className="hint" style={{ marginTop: 0 }}>{t('Visible par tous les membres du club. Pas de données personnelles (listes de noms, adresses, certificats…).')}</p>
        <button className="btn volt" disabled={!ok || busy} onClick={save}>{t('Ajouter')}</button>
      </div>
    </Sheet>
  );
}

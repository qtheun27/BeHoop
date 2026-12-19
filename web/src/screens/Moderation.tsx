// Console de modération (super admin) : signalements, contenus masqués, bannissement, responsables, Jeunes/Seniors.
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { teamIndex, teamLabel, loadIndex } from '../lib/data';
import { api } from '../lib/api';
import { Ico } from '../ui/icons';
import { Conversation, type SupportThread } from '../ui/Help';
import { Screen, Empty, Skeleton, useAsync, Avatar, Sheet, MoreList } from '../ui/kit';
import { PostCard } from './Feed';
import { YtPending } from '../ui/YtBehoop';
import { RELATION_FR } from './Explore';
import { t, tn } from '../lib/i18n';
import { usageItems, type UsageSnapshot, type UsageItem } from '../../../shared/usage';
import { AI_MODELS, AI_USES, type AiUse } from '../../../shared/aiModels';

export default function Moderation() {
  const s = useSession();
  useEffect(() => { if (!s.isAdmin) return; try { if (sessionStorage.getItem('clean-resp')) return; sessionStorage.setItem('clean-resp', '1'); } catch { /* */ }
    (async () => { let after: string | null = ''; for (let i = 0; after != null && i < 200; i++) after = (await api<{ next: string | null }>('/admin/clean-responsables', { after })).next; })().catch(() => {}); }, [s.isAdmin]);
  // 6 rubriques ; anciens liens (?tab=support, youtube, costs…) redirigés vers la bonne rubrique
  const [tab, setTabState] = useState<Section>(() => {
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '').get('tab') ?? '';
    return (SECTIONS.some((x) => x.id === q) ? q : ({ support: 'todo', requests: 'todo', reports: 'todo', users: 'people', teams: 'clubs', hidden: 'content', youtube: 'settings' } as Record<string, Section>)[q] ?? 'todo') as Section;
  });
  const setTab = (x: Section) => { setTabState(x); history.replaceState(null, '', `#/moderation?tab=${x}`); };
  const todo = useTodoCount(s.isAdmin);
  if (!s.isAdmin) return <Screen title={t('Modération')} back="profil"><Empty ill="ban" title={t('Réservé au super admin')} /></Screen>;
  const cur = SECTIONS.find((x) => x.id === tab)!;
  return (
    <Screen title={t('Modération')} back="profil">
      <div className="seg mod-tabs">{SECTIONS.map((x) => <button key={x.id} className={tab === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>
        {t(x.label)}{x.id === 'todo' && todo > 0 && <b className="mod-count">{todo}</b>}</button>)}</div>
      <p className="muted mod-intro">{t(cur.note)}</p>
      {tab === 'todo' && <>
        <h3 className="group-title">{t('Demandes d’accès aux équipes')}</h3><Requests />
        <h3 className="group-title mt">{t('Signalements')}</h3><Reports />
        <h3 className="group-title mt">{t('Messages (Aide / Contact)')}</h3><Support />
      </>}
      {tab === 'people' && <Users />}
      {tab === 'clubs' && <>
        <h3 className="group-title">{t('Clubs et leurs admins')}</h3><Clubs />
        <h3 className="group-title mt">{t('Équipes : classement et coach')}</h3><Teams />
        <h3 className="group-title mt">{t('Invitations en attente')}</h3><AllInvitations />
      </>}
      {tab === 'content' && <Hidden />}
      {tab === 'settings' && <><GoogleSetup /><BehoopChannel /><MusicSetup /></>}
      {tab === 'costs' && <Costs />}
    </Screen>
  );
}
type Section = 'todo' | 'people' | 'clubs' | 'content' | 'settings' | 'costs';
const SECTIONS: { id: Section; label: string; note: string }[] = [
  { id: 'todo', label: 'À traiter', note: 'Ce qui attend une action : demandes d’accès aux équipes en attente, signalements, messages reçus.' },
  { id: 'people', label: 'Personnes', note: 'Tous les comptes. Touche un compte pour voir et modifier au même endroit ses rôles dans les clubs, ses équipes, ses enfants ; bannir ou supprimer.' },
  { id: 'clubs', label: 'Clubs', note: 'Les clubs (admins, invitations, ouvrir l’Espace Club) et les équipes (Jeunes ou Seniors, nommer un coach).' },
  { id: 'content', label: 'Contenus', note: 'Publications masquées (modération, signalement, retrait demandé par un parent).' },
  { id: 'settings', label: 'Réglages', note: 'Publication sur YouTube et musique des Moments. La clé IA est dans Coûts.' },
  { id: 'costs', label: 'Coûts', note: 'Limites gratuites, frais du mois, IA (clé, modèles, budget) et statistiques Cloudflare. Chiffres de BeHoop seul ; le gratuit Cloudflare est partagé avec les autres applis du même compte.' },
];
/** Nombre de choses à traiter (demandes en attente, signalements ouverts, messages non lus) pour la pastille de la rubrique */
function useTodoCount(on: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    Promise.all([
      D.getDocs(D.query(D.collectionGroup(D.db, 'members'), D.where('status', '==', 'pending'))).then((x) => x.size).catch(() => 0),
      D.openReports().then((x) => x.length).catch(() => 0),
      api<SupportThread[]>('/admin/support', {}).then((x) => x.filter((m) => m.unread_admin).length).catch(() => 0),
    ]).then((l) => setN(l.reduce((a, b) => a + b, 0)));
  }, [on]);
  return n;
}
/** Demandes d'accès en attente, toutes équipes confondues (utile tant qu'une équipe n'a pas de responsable). */
function Requests() {
  const idx = useAsync(teamIndex, []);
  const { data, reload } = useAsync(async () => {
    const s = await D.getDocs(D.query(D.collectionGroup(D.db, 'members'), D.where('status', '==', 'pending')));
    return s.docs.map((d) => d.data() as D.Membership);
  }, []);
  if (!data) return <Skeleton />;
  if (!data.length) return <p className="muted mod-none">✓ {t('Aucune demande en attente')}</p>;
  const act = async (f: () => Promise<unknown>) => { await f(); reload(); };
  return (
    <div className="group">{data.map((m) => { const e = idx.data?.get(m.teamId); return (
      <div key={`${m.teamId}-${m.uid}`} className="row" style={{ flexWrap: 'wrap' }}>
        <div className="grow"><div style={{ fontWeight: 600 }}>{m.displayName}</div>
          <div className="sub">{e ? `${e.club.short} · ${teamLabel(e.team)}` : `${t('Équipe')} ${m.teamId}`}</div>
          {m.message && <div className="sub">« {m.message} »</div>}</div>
        <button className="btn small" onClick={() => act(() => D.setMember(m.teamId, m.uid, { status: 'accepted' }))}>{t('Accepter')}</button>
        <button className="btn small danger" onClick={() => act(() => D.removeMember(m.teamId, m.uid))}>{t('Refuser')}</button>
      </div>); })}</div>
  );
}

function Reports() {
  const { data, reload } = useAsync(D.openReports, []);
  if (!data) return <Skeleton />;
  if (!data.length) return <p className="muted mod-none">✓ {t('Aucun signalement ouvert')}</p>;
  return <>{data.map((r) => <Report key={r.id} r={r} done={reload} />)}</>;
}
/** Signalement d'un commentaire : postId = « c~{fil}~{commentaire} » */
function CommentReport({ r, done }: { r: { id: string; postId: string; reason: string }; done: () => void }) {
  const [, key, cid] = r.postId.split('~') as [string, D.ThreadKey, string];
  const c = useAsync(async () => { const x = await D.getDoc(D.doc(D.db, 'threads', key, 'comments', cid)); return x.exists() ? (x.data() as D.Comment) : null; }, [r.postId]);
  return (
    <div className="group" style={{ padding: 12 }}>
      <div className="hstack"><b style={{ flex: 1 }}>« {t(r.reason)} » · {t('Commentaire')}</b>
        <button className="btn small danger" onClick={async () => { await D.hideComment(key, cid).catch(() => {}); await D.closeReport(r.id); done(); }}>{t('Masquer')}</button>
        <button className="btn small secondary" onClick={async () => { await D.closeReport(r.id); done(); }}>{t('Ignorer')}</button></div>
      {c.data === null && <div className="sub mt">{t('Commentaire supprimé')}</div>}
      {c.data && <div className="mt"><div className="sub">{c.data.authorName} · {key}</div><div style={{ whiteSpace: 'pre-wrap' }}>{c.data.text}</div></div>}
      {c.data?.authorUid && <button className="btn small danger mt" onClick={async () => { if (confirm(t('Bannir l’auteur ?'))) { await D.banUser(c.data!.authorUid, true); done(); } }}>{t('Bannir l\'auteur')}</button>}
    </div>
  );
}
function Report({ r, done }: { r: { id: string; postId: string; reason: string }; done: () => void }) {
  if (r.postId.startsWith('c~')) return <CommentReport r={r} done={done} />;
  return <PostReport r={r} done={done} />;
}
function PostReport({ r, done }: { r: { id: string; postId: string; reason: string }; done: () => void }) {
  const post = useAsync(() => D.getPost(r.postId), [r.postId]);
  return (
    <div className="group" style={{ padding: 12 }}>
      <div className="hstack"><b style={{ flex: 1 }}>« {t(r.reason)} »</b>
        <button className="btn small danger" onClick={async () => { await D.hidePost(r.postId, 'admin', 'admin'); await D.closeReport(r.id); done(); }}>{t('Masquer')}</button>
        <button className="btn small secondary" onClick={async () => { await D.closeReport(r.id); done(); }}>{t('Ignorer')}</button></div>
      {post.data && <div className="mt"><PostCard post={post.data} /></div>}
      {post.data?.authorUid && <button className="btn small danger" onClick={async () => { if (confirm(t('Bannir l’auteur ?'))) { await D.banUser(post.data!.authorUid!, true); done(); } }}>{t('Bannir l\'auteur')}</button>}
    </div>
  );
}
function Hidden() {
  const { data } = useAsync(D.hiddenPosts, []);
  if (!data) return <Skeleton />;
  return data.length ? <>{data.map((p) => <div key={p.id}><div className="muted" style={{ fontSize: 13 }}>{t('Motif')} : {p.hiddenReason}</div><PostCard post={p} /></div>)}</> : <Empty ill="eyeOff" title={t('Aucun contenu masqué')} />;
}
function Teams() {
  const s = useSession();
  const [q, setQ] = useState('');
  const idx = useAsync(teamIndex, []);
  const [sel, setSel] = useState<number | null>(null);
  const info = useAsync(() => (sel ? D.getTeamInfo(sel) : Promise.resolve(null)), [sel]);
  const list = idx.data ? [...idx.data.values()].filter((e) => q.length > 1 && `${e.club.name} ${e.team.name}`.toLowerCase().includes(q.toLowerCase())).slice(0, 20) : [];
  return (
    <>
      <div className="search"><input className="field" placeholder={t('Rechercher une équipe')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="group">{list.map((e) => <button key={e.team.id} className="row" onClick={() => setSel(e.team.id)}><div className="grow">{e.club.short} · {teamLabel(e.team)}<div className="sub">{e.team.cat} → {e.team.ag}</div></div></button>)}</div>
      {sel && <div className="group" style={{ padding: 14 }}>
        <b>Équipe {sel}</b>
        <div className="hstack mt">{t('Classement')} :
          {(['jeunes', 'seniors'] as const).map((g) => <button key={g} className={`btn small${(info.data?.ageGroupOverride ?? info.data?.ageGroup ?? idx.data?.get(sel)?.team.ag) === g ? '' : ' secondary'}`}
            onClick={async () => { await D.setAgeGroupOverride(sel, g); info.reload(); }}>{g === 'jeunes' ? t('Jeunes') : t('Seniors')}</button>)}</div>
        <label className="label">{t('Nommer le coach de l’équipe')}</label>
        <AccountPicker onPick={() => {}} action={(a) => <button className="btn small" onClick={async () => { const e = idx.data?.get(sel); if (!e) return;
          // Responsable d'équipe = coach de l'équipe (un seul système de rôles)
          // Le serveur pose le rôle coach et en déduit l'accès « responsable » de l'équipe
          await api('/admin/set-role', { uid: a.uid, club_id: e.club.id, club_name: e.club.name, role: 'coach', add_team: String(sel), name: a.name, email: a.email }); s.toast(t('{n} est coach de l’équipe', { n: a.name })); }}>{t('Nommer coach')}</button>} />
      </div>}
    </>
  );
}
/** Tous les comptes BeHoop (profils) avec leur rôle éventuel dans l'Espace Club : recherche par nom */
interface Account { superAdmin?: boolean; uid: string; name: string; avatar?: string; banned?: boolean; created?: string | number; profile: boolean; email?: string; clubs?: { role: string; club_name?: string; club_id: string; team_ids?: string[]; team_id?: string | null }[];
  /** droits suspects détectés par le serveur (champs cachés, équipe d'un autre club, rôle super admin) */ alerts?: { code: string; detail: string }[] }
/** Explication d'un droit suspect */
function alertText(a: { code: string; detail: string }) {
  if (a.code === 'hidden_coach') return t('Coach caché d’équipes : {d}', { d: a.detail });
  if (a.code === 'hidden_admin') return t('Admin caché de clubs : {d}', { d: a.detail });
  if (a.code === 'hidden_club') return t('Membre caché de clubs : {d}', { d: a.detail });
  if (a.code === 'foreign_team') return t('Équipe d’un autre club : {d}', { d: a.detail });
  if (a.code === 'super_role') return t('Rôle super admin');
  return a.code;
}
/** Liste fusionnée côté serveur (réservée au super admin) : comptes BeHoop et comptes Espace Club */
const loadAccounts = async () => (await api<Account[]>('/admin/accounts')).sort((a, b) => a.name.localeCompare(b.name));
const ROLE_FR: Record<string, string> = { super_admin: 'Super admin', club_admin: 'Admin du club', coach: 'Coach', player: 'Joueur', parent: 'Parent' };
function AccountPicker({ onPick, action }: { onPick: (a: Account) => void; action: (a: Account) => React.ReactNode }) {
  const acc = useAsync(loadAccounts, []);
  const idx = useAsync(loadIndex, []);
  const cname = (c: { club_id: string; club_name?: string }) => idx.data?.clubs.find((x) => String(x.id) === String(c.club_id))?.name ?? (c.club_name || c.club_id || '');
  const [q, setQ] = useState('');
  if (acc.loading) return <Skeleton n={3} />;
  if (acc.error) return <Empty ill="alert" title={acc.error} />;
  const list = (acc.data ?? []).filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()) || (a.clubs ?? []).some((c) => (c.club_name ?? '').toLowerCase().includes(q.toLowerCase())) || (a.email ?? '').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(!!b.alerts?.length) - Number(!!a.alerts?.length)); // droits suspects en premier
  const bad = (acc.data ?? []).filter((a) => a.alerts?.length).length;
  return (
    <>
      {bad > 0 && <div className="next-card" style={{ borderColor: 'var(--red)', marginBottom: 10 }}>
        <b style={{ color: 'var(--red)' }}>⚠ {tn(bad, '{n} compte avec des droits suspects', '{n} comptes avec des droits suspects')}</b>
        <span>{t('Droits qui ne correspondent pas à ses espaces visibles. Vérifie qui c’est ; en cas de doute, retire-le de l’Espace Club.')}</span></div>}
      <div className="search"><input className="field" placeholder={t('Rechercher un compte (nom ou club)')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <p className="muted" style={{ fontSize: 13, margin: '0 4px 8px' }}>{t('{n} comptes', { n: list.length })}</p>
      <MoreList items={list} step={100} resetKey={q} render={(a) => (
          <div key={a.uid} className="row" style={{ cursor: 'pointer' }} onClick={() => onPick(a)}>
            <Avatar name={a.name} src={a.avatar} />
            <div className="grow">{a.name}{a.banned && <b style={{ color: 'var(--red)' }}> · {t('banni')}</b>}
              {!!a.alerts?.length && <b style={{ color: 'var(--red)' }}> · ⚠ {t('Droits suspects')}</b>}
              {!!a.alerts?.length && <div className="sub" style={{ color: 'var(--red)' }}>{a.alerts.map(alertText).join(' · ')}</div>}
              <div className="sub">{a.superAdmin ? `${t('Super admin')} · ` : ''}{a.clubs?.length ? a.clubs.map((c) => `${t(ROLE_FR[c.role] ?? c.role)}${cname(c) ? ` · ${cname(c)}` : ''}`).join(' / ') : t('Pas d’Espace Club')}{!a.profile ? ` · ${t('pas de profil BeHoop')}` : ''}{a.email ? ` · ${a.email}` : ''}{a.created ? ` · ${new Date(a.created).toLocaleDateString()}` : ''}</div></div>
            <span onClick={(e) => e.stopPropagation()}>{action(a)}</span>
          </div>
        )} />
    </>
  );
}
function Users() {
  const s = useSession();
  const [n, setN] = useState(0);
  const removeClub = async (a: Account) => {
    if (!confirm(t('Retirer {n} de l’Espace Club ? Son compte BeHoop reste actif.', { n: a.name }))) return;
    try { await api('/admin/remove-club-user', { uid: a.uid }); s.toast(t('Retiré de l’Espace Club.')); setN(n + 1); } catch { s.toast(t('Accès refusé.')); }
  };
  const [open, setOpen] = useState<Account | null>(null);
  const [all, setAll] = useState<Account[]>([]);
  useEffect(() => { loadAccounts().then(setAll).catch(() => {}); }, [n]);
  if (open) return <AccountSheet a={open} all={all} onClose={(changed) => { setOpen(null); if (changed) setN(n + 1); }} />;
  return <AccountPicker key={n} onPick={setOpen} action={(a) => !a.profile ? (a.clubs?.length && a.uid !== s.user?.uid ? <button className="btn small danger" onClick={() => removeClub(a)}>{t('Retirer de l’Espace Club')}</button> : null) : (a.banned
    ? <button className="btn small secondary" onClick={async () => { await D.banUser(a.uid, false); s.toast(t('Compte rétabli')); setN(n + 1); }}>{t('Rétablir')}</button>
    : a.profile && a.uid !== s.user?.uid && <button className="btn small danger" onClick={async () => { if (confirm(t('Bannir {n} ?', { n: a.name }))) { await D.banUser(a.uid, true); s.toast(t('Compte banni')); setN(n + 1); } }}>{t('Bannir')}</button>)} />;
}

/** Espace Club des clubs : qui administre quel club ; inviter l'admin d'un club (super admin) */
function Clubs() {
  const s = useSession();
  const idx = useAsync(loadIndex, []);
  const acc = useAsync(loadAccounts, []);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<{ id: number; name: string } | null>(null);
  const [email, setEmail] = useState('');
  const [old, setOld] = useState<{ id: string; name: string } | null>(null);
  const known = new Set((idx.data?.clubs ?? []).map((c) => String(c.id)));
  const unknown = idx.data ? [...new Map((acc.data ?? []).flatMap((a) => a.clubs ?? []).filter((c) => c.club_id && !known.has(String(c.club_id))).map((c) => [String(c.club_id), c.club_name ?? ''] as [string, string])).entries()] : [];
  const admins = (id: number) => (acc.data ?? []).filter((a) => a.clubs?.some((c) => c.club_id === String(id) && c.role === 'club_admin'));
  const active = new Set((acc.data ?? []).flatMap((a) => (a.clubs ?? []).map((c) => c.club_id)));
  const list = (idx.data?.clubs ?? []).filter((c) => (q.length > 1 ? c.name.toLowerCase().includes(q.toLowerCase()) : active.has(String(c.id)))).slice(0, 30);
  return (
    <>
      <div className="search"><input className="field" placeholder={t('Rechercher un club')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {q.length < 2 && <p className="muted" style={{ fontSize: 13, margin: '0 4px 8px' }}>{t('Clubs avec un Espace Club actif')}</p>}
      <div className="group">
        {list.map((c) => <button key={c.id} className="row" onClick={() => setSel({ id: c.id, name: c.name })}><div className="grow">{c.name}
          <div className="sub">{admins(c.id).map((a) => a.name).join(', ') || t('Aucun admin')}</div></div><span className="chev">›</span></button>)}
      </div>
      {unknown.length > 0 && <>
        <p className="muted" style={{ fontSize: 13, margin: '12px 4px 8px' }}>{t('Anciens clubs (identifiant inconnu) : à rattacher à leur club actuel')}</p>
        <div className="group">{unknown.map(([id, nm]) => <button key={id} className="row" onClick={() => setOld({ id, name: nm })}><div className="grow">{nm || id}<div className="sub">{id} · {t('{n} comptes', { n: (acc.data ?? []).filter((a) => a.clubs?.some((c) => c.club_id === id)).length })}</div></div><span className="chev">›</span></button>)}</div>
      </>}
      {old && <div className="group" style={{ padding: 14 }}>
        <b>{t('Rattacher « {n} »', { n: old.name || old.id })}</b>
        <p className="muted" style={{ fontSize: 13 }}>{t('Cherche le club actuel ci-dessus, touche-le, puis confirme ici.')}</p>
        {sel && <button className="btn small" onClick={async () => { if (!confirm(t('Déplacer tous les comptes et fiches vers {n} ?', { n: sel.name }))) return;
          try { const r = await api<{ n: number }>('/admin/move-club', { from: old.id, to: sel.id, to_name: sel.name }); s.toast(t('{n} éléments déplacés', { n: r.n })); setOld(null); acc.reload(); } catch { s.toast(t('Accès refusé.')); } }}>{t('Rattacher à {n}', { n: sel.name })}</button>}
      </div>}
      {sel && !old && <div className="group" style={{ padding: 14 }}>
        <b>{sel.name}</b>
        <p className="muted" style={{ fontSize: 13 }}>{t('Admins : {n}', { n: admins(sel.id).map((a) => `${a.name}${a.email ? ` (${a.email})` : ''}`).join(', ') || '—' })}</p>
        <label className="label">{t('Inviter un admin du club (e-mail)')}</label>
        <div className="hstack"><input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@club.be" />
          <button className="btn small" disabled={!email.includes('@')} onClick={async () => {
            try { await api('/admin/invite-admin', { email, club_id: sel.id, club_name: sel.name }); s.toast(t('Invitation créée. La personne se connecte sur BeHoop avec cette adresse.')); setEmail(''); }
            catch { s.toast(t('Accès refusé.')); }
          }}>{t('Inviter')}</button></div>
        <p className="muted" style={{ fontSize: 13 }}>{t('L’admin du club invite ensuite lui-même ses coachs, joueurs et parents (ou partage le QR code des équipes).')}</p>
        <button className="btn small secondary mt" onClick={async () => {
          // Super admin : on entre dans l'Espace Club de ce club comme son admin, sans s'ajouter de rôle
          try { for (const st of [sessionStorage, localStorage]) st.setItem('espace-gerer', String(sel.id)); sessionStorage.removeItem('espace-voir'); } catch { /* */ }
          location.hash = '/espace';
        }}>{t('Gérer ce club dans l’Espace Club')} ›</button>
      </div>}
    </>
  );
}

const ROLES = ['club_admin', 'coach', 'parent', 'player'] as const;
/** Fiche d'un compte (super admin) : ses clubs et rôles, équipes coachées, retirer d'un club, ajouter à un club, supprimer le compte */
function AccountSheet({ a, all, onClose }: { a: Account; all: Account[]; onClose: (changed: boolean) => void }) {
  const s = useSession();
  const idx = useAsync(loadIndex, []);
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState({ q: '', club: null as null | { id: number; name: string }, role: 'coach' as string, team: '' });
  const club = (id: string) => idx.data?.clubs.find((c) => String(c.id) === String(id));
  const run = async (path: string, body: object, msg: string) => {
    setBusy(true);
    try { await api(path, body); s.toast(msg); onClose(true); } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={a.name} onClose={() => onClose(false)}>
      <div style={{ padding: '0 16px 24px' }}>
        <p className="muted" style={{ fontSize: 13 }}>{a.email ?? ''}{a.superAdmin ? ` · ${t('Super admin')}` : ''}{a.profile ? '' : ` · ${t('pas de profil BeHoop')}`}</p>
        <h3 className="group-title">{t('Rôles dans les clubs')}</h3>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>{t('C’est la référence : les accès aux équipes (Saison) en découlent automatiquement.')}</p>
        {!a.clubs?.length && <p className="muted">{t('Aucun rôle dans un club')}</p>}
        {a.clubs?.map((c) => <RoleRow key={`${c.club_id}~${c.role}`} c={c} a={a} all={all} teams={club(c.club_id)?.teams ?? []} clubName={club(c.club_id)?.name ?? c.club_name ?? c.club_id} busy={busy}
          onSave={(role, team_ids, team_id) => run('/admin/set-role', { uid: a.uid, club_id: c.club_id, club_name: club(c.club_id)?.name ?? c.club_name, role, old_role: c.role, team_ids, team_id, name: a.name, email: a.email }, t('Enregistré.'))}
          onRemove={() => confirm(t('Retirer ce rôle ?')) && run('/admin/set-role', { uid: a.uid, club_id: c.club_id, role: null, old_role: c.role }, t('Retiré du club.'))} />)}
        <AccountTeams uid={a.uid} />
        <h3 className="group-title mt">{t('Ajouter à un club')}</h3>
        <input className="field" placeholder={t('Rechercher un club')} value={add.club ? add.club.name : add.q} onChange={(e) => setAdd({ ...add, q: e.target.value, club: null })} />
        {!add.club && add.q.length > 1 && <div className="group">{(idx.data?.clubs ?? []).filter((c) => c.name.toLowerCase().includes(add.q.toLowerCase())).slice(0, 8)
          .map((c) => <button key={c.id} className="row" onClick={() => setAdd({ ...add, club: { id: c.id, name: c.name } })}>{c.name}</button>)}</div>}
        {add.club && <div className="hstack mt">
          <select className="field" value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{t(ROLE_FR[r])}</option>)}</select>
          {(add.role === 'player' || add.role === 'coach') && <select className="field" value={add.team} onChange={(e) => setAdd({ ...add, team: e.target.value })} aria-label={t('Équipe')}>
            <option value="">{t('Équipe (facultatif)')}</option>{(club(String(add.club.id))?.teams ?? []).map((tm) => <option key={tm.id} value={String(tm.id)}>{tm.cat}</option>)}</select>}
          <button className="btn small" disabled={busy} onClick={() => run('/admin/set-role', { uid: a.uid, club_id: add.club!.id, club_name: add.club!.name, role: add.role, email: a.email, name: a.name,
            ...(add.role === 'player' ? { team_id: add.team || null } : add.role === 'coach' && add.team ? { team_ids: [add.team] } : {}) }, t('Club ajouté.'))}>{t('Ajouter')}</button>
        </div>}
        {a.email && <PasswordHelp uid={a.uid} />}
        {a.uid !== s.user?.uid && <button className="btn danger mt" style={{ width: '100%' }} disabled={busy}
          onClick={() => confirm(t('Supprimer définitivement le compte de {n} ? Il ne pourra plus se connecter.', { n: a.name })) && run('/admin/delete-account', { uid: a.uid }, t('Compte supprimé.'))}>{t('Supprimer le compte')}</button>}
      </div>
    </Sheet>
  );
}
/** Mot de passe oublié ou jamais créé (compte par lien) : e-mail de Firebase, ou lien à transmettre soi-même quand
 *  la messagerie de la personne (souvent Outlook) ne reçoit pas les e-mails de connexion */
function PasswordHelp({ uid }: { uid: string }) {
  const s = useSession();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const go = async (mode: 'email' | 'link') => {
    setBusy(true);
    try {
      const r: any = await api('/admin/password-link', { uid, mode });
      if (mode === 'email') s.toast(t('E-mail envoyé. Demande-lui de regarder aussi dans les courriers indésirables.'));
      else if (r?.link) setLink(r.link);
      else s.toast(t('Lien indisponible.'));
    } catch { s.toast(t('Impossible pour ce compte.')); } finally { setBusy(false); }
  };
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ text: link }); return; } } catch { return; }
    try { await navigator.clipboard.writeText(link); s.toast(t('Lien copié.')); } catch { /* sélection manuelle */ }
  };
  return (
    <>
      <h3 className="group-title mt">{t('Mot de passe')}</h3>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>{t('Pour un mot de passe oublié ou jamais créé (compte ouvert par lien). Si ses e-mails n’arrivent pas, envoie-lui le lien toi-même (WhatsApp, SMS) : il est personnel, valable peu de temps et ne sert qu’une fois.')}</p>
      <button className="btn" style={{ width: '100%' }} disabled={busy} onClick={() => go('email')}><Ico n="mail" />{t('Envoyer l’e-mail')}</button>
      <button className="btn secondary mt" style={{ width: '100%' }} disabled={busy} onClick={() => go('link')}><Ico n="external" />{t('Obtenir le lien')}</button>
      {link && <div className="mt">
        <input className="field" readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t('Lien')} />
        <button className="btn small mt" style={{ width: '100%' }} onClick={share}>{t('Partager le lien')}</button>
      </div>}
    </>
  );
}
/** Équipes du compte dans BeHoop (Vestiaire) : celles qui viennent d'un rôle de club, et les autres (membre accepté sur demande) */
function AccountTeams({ uid }: { uid: string }) {
  const s = useSession();
  const idx = useAsync(teamIndex, []);
  const ms = useAsync(async () => (await D.getDocs(D.query(D.collectionGroup(D.db, 'members'), D.where('uid', '==', uid)))).docs.map((d) => d.data() as D.Membership & { source?: string }), [uid]);
  const act = async (f: () => Promise<unknown>, msg: string) => { try { await f(); s.toast(msg); ms.reload(); } catch { s.toast(t('Accès refusé.')); } };
  const label = (id: number) => { const e = idx.data?.get(id); return e ? `${e.club.short || e.club.name} · ${teamLabel(e.team)}` : t('Équipe {n}', { n: id }); };
  return (
    <>
      <h3 className="group-title mt">{t('Équipes dans BeHoop (Saison)')}</h3>
      {ms.loading ? <Skeleton n={1} h={40} /> : !ms.data?.length ? <p className="muted">{t('Aucune équipe')}</p> : (
        <div className="group">{ms.data.map((m) => (
          <div key={m.teamId} className="row" style={{ display: 'block' }}>
            <div className="hstack"><span className="grow" style={{ fontWeight: 600 }}>{label(m.teamId)}</span>
              <span className="pill">{m.status === 'pending' ? t('En attente') : m.role === 'responsable' ? t('Responsable') : t('Membre')}</span></div>
            <div className="sub">{m.source === 'club' ? t('Vient de son rôle dans le club : change le rôle ci-dessus pour le modifier.') : m.relation ? t('Accepté sur demande ({r})', { r: t(RELATION_FR[m.relation]) }) : t('Accepté sur demande')}</div>
            {m.source !== 'club' && <div className="hstack mt">
              {m.role === 'responsable' && <button className="btn small secondary" onClick={() => act(() => D.setMember(m.teamId, uid, { role: 'membre' }), t('Passé membre.'))}>{t('Passer membre')}</button>}
              <button className="btn small danger" onClick={() => confirm(t('Retirer l’accès à cette équipe ?')) && act(() => D.removeMember(m.teamId, uid), t('Accès retiré.'))}>{t('Retirer de l’équipe')}</button>
            </div>}
          </div>))}</div>)}
    </>
  );
}
function RoleRow({ c, a, all, teams, clubName, busy, onSave, onRemove }: { c: { club_id: string; role: string; team_ids?: string[]; team_id?: string | null }; a: Account; all: Account[]; teams: { id: number; cat: string }[]; clubName: string; busy: boolean;
  onSave: (role: string, team_ids?: string[], team_id?: string | null) => void; onRemove: () => void }) {
  const [role, setRole] = useState(c.role);
  const [sel, setSel] = useState<string[]>(c.team_ids ?? []);
  const [team, setTeam] = useState<string>(c.team_id ?? '');
  return (
    <div className="group" style={{ padding: 12, marginBottom: 10 }}>
      <b>{clubName}</b>
      <div className="hstack mt">
        <select className="field" value={role} onChange={(e) => setRole(e.target.value)}>{[...ROLES, ...(c.role === 'super_admin' ? ['super_admin'] : [])].map((r) => <option key={r} value={r}>{t(ROLE_FR[r])}</option>)}</select>
        <button className="btn small" disabled={busy} onClick={() => onSave(role, role === 'coach' ? sel : undefined, role === 'player' ? team || null : undefined)}>{t('Enregistrer')}</button>
      </div>
      {role === 'coach' && <><p className="muted" style={{ fontSize: 13 }}>{t('Équipes coachées')}</p>
        <div className="chips" style={{ flexWrap: 'wrap' }}>{teams.map((tm) => { const id = String(tm.id); return <button key={id} className={`chip${sel.includes(id) ? ' on' : ''}`} onClick={() => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])}>{tm.cat}</button>; })}</div></>}
      {role === 'player' && <select className="field mt" value={team} onChange={(e) => setTeam(e.target.value)} aria-label={t('Équipe')}>
        <option value="">{t('Sans équipe')}</option>{teams.map((tm) => <option key={tm.id} value={String(tm.id)}>{tm.cat}</option>)}</select>}
      {(c.role === 'parent' || c.role === 'player') && <Links c={c} a={a} all={all} clubName={clubName} />}
      <button className="btn small danger mt" disabled={busy} onClick={onRemove}>{t('Retirer ce rôle')}</button>
    </div>
  );
}

interface PlayerCard { id: string; prenom: string; nom?: string; team_id?: string | null; account_uid?: string; parent_uids: string[] }
/** Liens parent ↔ joueur (super admin) : enfants d'un parent, ou parents d'un joueur */
function Links({ c, a, all, clubName }: { c: { club_id: string; role: string }; a: Account; all: Account[]; clubName: string }) {
  const s = useSession();
  const ps = useAsync(() => api<PlayerCard[]>('/admin/players', { club_id: c.club_id }), [c.club_id]);
  const [q, setQ] = useState('');
  if (ps.loading) return <Skeleton n={1} h={40} />;
  const list = ps.data ?? [];
  const link = async (player: string, parent: Account, on: boolean) => {
    try { await api('/admin/link', { player_id: player, parent_uid: parent.uid, on, club_name: clubName, email: parent.email, name: parent.name }); s.toast(on ? t('Relié.') : t('Lien retiré.')); ps.reload(); }
    catch { s.toast(t('Accès refusé.')); }
  };
  const pname = (p: PlayerCard) => `${p.prenom}${p.nom ? ` ${p.nom}` : ''}`;
  if (c.role === 'parent') {
    const kids = list.filter((p) => p.parent_uids.includes(a.uid));
    const cand = list.filter((p) => !p.parent_uids.includes(a.uid) && q.length > 1 && pname(p).toLowerCase().includes(q.toLowerCase())).slice(0, 8);
    return (
      <div className="mt">
        <p className="muted" style={{ fontSize: 13 }}>{t('Enfants')} : {kids.length ? '' : '—'}</p>
        {kids.map((p) => <div key={p.id} className="hstack"><span style={{ flex: 1 }}>{pname(p)}</span><button className="btn small secondary" onClick={() => link(p.id, a, false)}>{t('Délier')}</button></div>)}
        <input className="field mt" placeholder={t('Relier un joueur du club (prénom)')} value={q} onChange={(e) => setQ(e.target.value)} />
        {cand.map((p) => <button key={p.id} className="row" onClick={() => link(p.id, a, true)}>{pname(p)}<span className="sub" style={{ marginLeft: 'auto' }}>{p.account_uid ? t('a son compte') : t('sans compte')}</span></button>)}
      </div>
    );
  }
  // Joueur avec compte : sa fiche dans ce club, et ses parents
  const me = list.find((p) => p.account_uid === a.uid);
  if (!me) return <p className="muted" style={{ fontSize: 13 }}>{t('Pas de fiche joueur dans ce club.')}</p>;
  const parents = all.filter((x) => me.parent_uids.includes(x.uid));
  const cand = all.filter((x) => x.uid !== a.uid && !me.parent_uids.includes(x.uid) && q.length > 1 && `${x.name} ${x.email ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return (
    <div className="mt">
      <p className="muted" style={{ fontSize: 13 }}>{t('Parents')} : {parents.length ? '' : '—'}</p>
      {parents.map((x) => <div key={x.uid} className="hstack"><span style={{ flex: 1 }}>{x.name}</span><button className="btn small secondary" onClick={() => link(me.id, x, false)}>{t('Délier')}</button></div>)}
      <input className="field mt" placeholder={t('Relier un parent (nom ou e-mail)')} value={q} onChange={(e) => setQ(e.target.value)} />
      {cand.map((x) => <button key={x.uid} className="row" onClick={() => link(me.id, x, true)}>{x.name}<span className="sub" style={{ marginLeft: 'auto' }}>{x.email ?? ''}</span></button>)}
    </div>
  );
}

/** Toutes les invitations (super admin) */
function AllInvitations() {
  const s = useSession();
  const inv = useAsync(() => api<{ email: string; role: string; club_name?: string; status: string }[]>('/admin/invitations', {}), []);
  if (inv.loading) return <Skeleton n={2} />;
  return (
    <>
      <p className="muted" style={{ fontSize: 13, margin: '16px 4px 8px' }}>{t('Invitations en attente')} · {(inv.data ?? []).length}</p>
      <div className="group">
        {(inv.data ?? []).map((i) => (
          <div key={i.email} className="row"><div className="grow">{i.email}<div className="sub">{t(ROLE_FR[i.role] ?? i.role)}{i.club_name ? ` · ${i.club_name}` : ''} · {i.status === 'used' ? t('Utilisée') : t('En attente')}</div></div>
            {i.status !== 'used' && <button className="btn small secondary" onClick={async () => { await api('/admin/invitations', { cancel: i.email }).catch(() => s.toast(t('Accès refusé.'))); inv.reload(); }}>{t('Annuler')}</button>}</div>
        ))}
      </div>
    </>
  );
}

/** Messages « Aide / Contact » : conversations avec les utilisateurs, réponse dans l'appli (notification) */
function Support() {
  const [all, setAll] = useState(false);
  const m = useAsync(() => api<SupportThread[]>('/admin/support', { all }), [all]);
  const [open, setOpen] = useState<string | null>(null);
  const th = m.data?.find((x) => x.id === open);
  useEffect(() => { if (th?.unread_admin) api<SupportThread[]>('/admin/support', { read: th.id, all }).then(m.set).catch(() => {}); }, [th?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (m.loading) return <Skeleton n={2} />;
  if (th) return (
    <div className="group" style={{ padding: 14 }}>
      <button className="btn ghost small" onClick={() => setOpen(null)}>‹ {t('Messages')}</button>
      <b style={{ display: 'block', marginTop: 6 }}>{th.subject || t('Sans sujet')}</b>
      <p className="muted" style={{ fontSize: 13 }}>{th.name} · {th.email}{th.page ? ` · ${th.page}` : ''}</p>
      <Conversation th={th} me="admin" onSend={async (text) => { await api('/admin/support', { reply: th.id, text }); m.set(await api<SupportThread[]>('/admin/support', { all })); }} />
      <div className="hstack mt">
        <a className="btn small secondary" href={`mailto:${th.email}?subject=${encodeURIComponent(`Re: ${th.subject || 'BeHoop'}`)}`}>{t('Répondre par e-mail')}</a>
        <button className="btn small secondary" onClick={async () => { await api('/admin/support', { close: th.id, reopen: th.status === 'closed' }); setOpen(null); m.reload(); }}>{th.status === 'closed' ? t('Rouvrir') : t('Traité')}</button>
      </div>
    </div>
  );
  return (
    <>
      <label className="hstack" style={{ margin: '0 4px 10px', fontSize: 14 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t('Afficher aussi les conversations traitées')}</label>
      {!m.data?.length ? <p className="muted mod-none">✓ {t('Aucun message')}</p> : (
        <div className="group">
          {m.data.map((x) => (
            <button key={x.id} className="row" onClick={() => setOpen(x.id)}>
              <div className="grow">{x.unread_admin && <b style={{ color: 'var(--accent)' }}>● </b>}{x.subject || t('Sans sujet')}{x.status === 'closed' && <span className="muted"> · {t('traité')}</span>}
                <div className="sub ellipsis">{x.name || x.email} · {x.messages[x.messages.length - 1]?.text}</div></div><span className="chev">›</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Catalogue de musique des Moments : Client ID de l'application Jamendo (devportal.jamendo.com), vérifié avant d'être rangé */
function MusicSetup() {
  const s = useSession();
  const st = useAsync(() => api<{ configured: boolean }>('/admin/jamendo', {}), []);
  const [id, setId] = useState(''), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api('/admin/jamendo', { clientId: id.trim() }); setId(''); st.reload(); s.toast(t('Catalogue de musique activé.')); } catch (e) { s.toast(String((e as Error).message || t('Client ID refusé'))); } finally { setBusy(false); } };
  return (
    <div className="form mt">
      <h3 style={{ margin: '0 0 4px' }}>{t('Musique des Moments')}</h3>
      <p className="muted">{t('Catalogue de musique libre de droits (Jamendo) : crée une application gratuite sur devportal.jamendo.com puis colle ici son Client ID.')}</p>
      {st.data && <p><b>{st.data.configured ? t('✓ Configuré') : t('Pas encore configuré')}</b></p>}
      <label className="label">{t('Client ID Jamendo')}</label><input className="field" value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" />
      <button className="btn" disabled={busy || !id.trim()} onClick={save}>{t('Enregistrer')}</button>
    </div>
  );
}

/** Chaîne YouTube BeHoop : la chaîne unique où sont publiées les vidéos validées par les responsables d'équipe */
function BehoopChannel() {
  const s = useSession();
  const st = useAsync(() => api<{ available: boolean; behoop: { channelId: string; channelTitle: string } | null }>('/youtube/status', {}), []);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const r = new URLSearchParams(location.hash.split('?')[1] ?? '').get('yt'); if (r) s.toast(r === 'ok' ? t('Chaîne YouTube BeHoop connectée.') : t('Connexion à YouTube non terminée ({r}).', { r })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const connect = async () => { setBusy(true); try { location.href = (await api<{ url: string }>('/youtube/behoop/start', {})).url; } catch { s.toast(t('Connexion à YouTube indisponible pour le moment.')); setBusy(false); } };
  const disconnect = async () => { if (!confirm(t('Déconnecter la chaîne YouTube BeHoop ? Les vidéos déjà publiées restent sur YouTube, plus rien n’est envoyé.'))) return;
    setBusy(true); try { await api('/youtube/behoop/disconnect', {}); st.reload(); } catch { s.toast(t('Action impossible. Réessaie.')); } finally { setBusy(false); } };
  if (!st.data?.available) return null;
  const ch = st.data.behoop;
  return (
    <div className="form mt">
      <h3 style={{ margin: '0 0 4px' }}>{t('Chaîne YouTube BeHoop')}</h3>
      <p className="muted">{t('Toutes les vidéos publiées sur YouTube depuis BeHoop vont sur cette chaîne, rangées en playlists par équipe et par saison. Un responsable de l’équipe valide chaque vidéo. Équipes Jeunes : non répertoriées.')}</p>
      <p><b>{ch ? t('Connectée : {c}', { c: ch.channelTitle }) : t('Pas encore connectée')}</b></p>
      {ch ? <button className="btn ghost" disabled={busy} onClick={disconnect}>{t('Déconnecter')}</button>
        : <button className="btn" disabled={busy} onClick={connect}><Ico n="video" />{t('Connecter la chaîne BeHoop')}</button>}
      <YtPending />
    </div>
  );
}

/** Identifiants du client OAuth Google (publication YouTube) : collés ici une fois, rangés côté serveur (jamais relisibles) */
function GoogleSetup() {
  const s = useSession();
  const st = useAsync(() => api<{ configured: boolean; clientId: string | null }>('/admin/google', {}), []);
  const [id, setId] = useState(''), [secret, setSecret] = useState(''), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api('/admin/google', { clientId: id.trim(), clientSecret: secret.trim() }); setId(''); setSecret(''); st.reload(); s.toast(t('Identifiants enregistrés.')); } catch { s.toast(t('Identifiants refusés : vérifie l’ID client et le code secret.')); } finally { setBusy(false); } };
  return (
    <div className="form">
      <p className="muted">{t('Publication sur YouTube : colle ici l’ID client et le code secret créés dans Google Cloud (type « Application Web », URI de redirection https://media.behoop.be/youtube/callback). Ils sont rangés sur le serveur et ne s’affichent plus ensuite.')}</p>
      {st.data && <p><b>{st.data.configured ? t('✓ Configuré') : t('Pas encore configuré')}</b>{st.data.clientId && <span className="muted" style={{ display: 'block', fontSize: 13, wordBreak: 'break-all' }}>{st.data.clientId}</span>}</p>}
      <label className="label">{t('ID client')}</label><input className="field" value={id} onChange={(e) => setId(e.target.value)} placeholder="…apps.googleusercontent.com" autoComplete="off" />
      <label className="label">{t('Code secret du client')}</label><input className="field" value={secret} onChange={(e) => setSecret(e.target.value)} type="password" autoComplete="off" />
      <button className="btn" disabled={busy || !id.trim() || !secret.trim()} onClick={save}>{t('Enregistrer')}</button>
    </div>
  );
}

/* ---------- Coûts et limites ---------- */
type UsageState = { snapshot: UsageSnapshot | null; cloudflare: boolean; anthropicKey: boolean; anthropicKeySource?: 'admin' | 'worker' | null; aiModels?: Record<string, string>; aiBudgetUsd: number };
const fmtBytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toLocaleString(undefined, { maximumFractionDigits: 2 })} Go` : `${Math.round(b / 1e6).toLocaleString()} Mo`);
const fmtUsd = (n: number) => `${n < 0.01 && n > 0 ? '< 0,01' : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const fmtVal = (i: UsageItem, v: number) => (i.kind === 'bytes' ? fmtBytes(v) : i.kind === 'usd' ? fmtUsd(v) : Math.round(v).toLocaleString());
/** Dossiers du stockage R2 (voir worker/src/index.ts) */
const R2_DIRS: Record<string, string> = { rushes: 'Vidéos brutes en attente de montage', videos: 'Montages terminés', photos: 'Photos', moments: 'Moments', clips: 'Extraits', avatars: 'Photos de profil', share: 'Images de partage' };

/** Tableau des postes qui peuvent coûter ou bloquer, relevé 4 fois par jour (ops/usage.ts) avec alerte push près d'une limite */
function Costs() {
  const s = useSession();
  const st = useAsync(() => api<UsageState>('/admin/usage', {}), []);
  const [token, setToken] = useState(''), [aiKey, setAiKey] = useState(''), [budget, setBudget] = useState(''), [busy, setBusy] = useState(false);
  const send = async (b: Record<string, unknown>, ok: string) => { setBusy(true); try { st.set(await api<UsageState>('/admin/usage', b)); s.toast(ok); } catch (e) { s.toast(String((e as Error).message || t('Refusé'))); } finally { setBusy(false); } };
  if (st.loading && !st.data) return <Skeleton n={3} />;
  if (!st.data) return <Empty ill="alert" title={t('Relevé indisponible')} />;
  const { snapshot: snap, cloudflare, anthropicKey, anthropicKeySource, aiModels, aiBudgetUsd } = st.data;
  const items = usageItems(snap, aiBudgetUsd);
  const worst = items.some((i) => i.level === 'over') ? 'over' : items.some((i) => i.level === 'warn') || snap?.github?.private ? 'warn' : 'ok';
  const billed = items.filter((i) => i.billed && i.costUsd != null).reduce((n, i) => n + (i.costUsd ?? 0), 0);
  return (
    <>
      <div className={`group usage-head ${worst}`} style={{ padding: 14 }}>
        <b>{!snap ? t('Pas encore de relevé') : worst === 'ok' ? t('✓ Tout est sous les limites gratuites') : worst === 'warn' ? t('⚠️ Un poste approche de sa limite') : t('⛔ Une limite est dépassée')}</b>
        {snap && <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{t('Relevé du {d}', { d: new Date(snap.at).toLocaleString() })} · {t('Estimation des frais du mois : {c}', { c: fmtUsd(billed) })}</p>}
        <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{t('Relevé automatique 4 fois par jour ; une notification t’avertit dès qu’un poste dépasse 80 % de sa limite.')}</p>
        <button className="btn small secondary mt" disabled={busy} onClick={() => send({ refresh: true }, t('Relevé demandé : actualise cet onglet dans 2 à 3 minutes.'))}>{t('Actualiser maintenant')}</button>
      </div>
      <div className="group">
        {items.map((i) => (
          <div key={i.key} className="row" style={{ display: 'block' }}>
            <div className="hstack"><span className="grow" style={{ fontWeight: 600 }}>{t(i.label)}</span>
              <span className={`usage-lv ${i.level}`}>{i.ratio == null ? t('non mesuré') : `${Math.round(i.ratio * 100)} %`}</span></div>
            {i.ratio != null && <div className="usage-bar"><i className={i.level} style={{ width: `${Math.min(100, i.ratio * 100)}%` }} /></div>}
            <div className="sub">
              {i.value != null ? `${fmtVal(i, i.value)} / ${fmtVal(i, i.limit)} ${i.key === 'ai' ? t('(budget que tu fixes ci-dessous)') : i.period === 'mois' ? t('gratuits par mois') : t('gratuites par jour')}` : unmeasured(i.key, snap, cloudflare, anthropicKey)}
            </div>
            <div className="sub">{i.key === 'ai' ? t('Facturé par Anthropic à l’usage, selon le modèle choisi pour chaque usage (voir ci-dessous).')
              : i.billed ? (i.costUsd ? t('Au-delà du gratuit : facturé, environ {c} ce mois-ci.', { c: fmtUsd(i.costUsd) }) : t('Au-delà du gratuit : facturé par Cloudflare.'))
              : t('Au-delà : le service se bloque jusqu’au lendemain, rien n’est facturé.')}</div>
          </div>
        ))}
        {snap?.github?.private && <div className="row" style={{ display: 'block' }}><b>{t('⚠️ Dépôt GitHub privé')}</b><div className="sub">{t('Les montages et mises à jour consomment alors les minutes GitHub Actions (2 000 gratuites par mois sur l’offre gratuite).')}</div></div>}
      </div>
      {snap?.r2 && (
        <div className="group" style={{ padding: 14 }}>
          <b>{t('Stockage par type ({n} fichiers)', { n: snap.r2.objects.toLocaleString() })}</b>
          {Object.entries(snap.r2.byPrefix).sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k} className="hstack" style={{ fontSize: 14, marginTop: 4 }}><span className="grow">{R2_DIRS[k] ? t(R2_DIRS[k]) : k}</span><span className="muted">{fmtBytes(v)}</span></div>)}
          <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>{t('Les vidéos brutes sont effacées 48 h après un montage réussi.')} {t('Les fichiers MP4 (téléchargement, YouTube) sont effacés après 7 jours et refaits à la demande.')}</p>
        </div>
      )}
      <div className="form mt">
        <h3 style={{ margin: '0 0 4px' }}>{t('Statistiques Cloudflare')}</h3>
        <p className="muted">{cloudflare ? t('✓ Jeton enregistré (lecture des statistiques seulement). Tu peux le remplacer ci-dessous.') : t('Pour mesurer les opérations R2 et les requêtes du serveur : sur dash.cloudflare.com, Gérer le compte → Jetons d’API → Créer un jeton personnalisé avec la seule permission « Compte · Account Analytics · Lecture », puis colle-le ici. Il est rangé sur le serveur et ne s’affiche plus ensuite.')}</p>
        <label className="label">{t('Jeton Cloudflare')}</label><input className="field" value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" />
        <button className="btn" disabled={busy || !token.trim()} onClick={async () => { await send({ cloudflareToken: token.trim(), refresh: true }, t('Jeton vérifié et enregistré : relevé en cours.')); setToken(''); }}>{t('Enregistrer')}</button>
      </div>
      <div className="form mt">
        <h3 style={{ margin: '0 0 4px' }}>{t('IA (API Claude d’Anthropic)')}</h3>
        <p className="muted">{anthropicKeySource === 'admin' ? t('✓ Clé enregistrée ici (rangée sur le serveur, elle ne s’affiche plus). Tu peux la remplacer ou la retirer.')
          : anthropicKeySource === 'worker' ? t('✓ Clé configurée comme secret du serveur (Cloudflare). Une clé enregistrée ici la remplace.')
          : t('Colle ici ta clé d’API (console.anthropic.com → API Keys, elle commence par « sk-ant- »). Elle est vérifiée auprès d’Anthropic, rangée sur le serveur et ne s’affiche plus ensuite.')}</p>
        <label className="label">{t('Clé d’API Anthropic')}</label><input className="field" value={aiKey} onChange={(e) => setAiKey(e.target.value)} type="password" autoComplete="off" placeholder="sk-ant-…" />
        <div className="hstack">
          <button className="btn" disabled={busy || !aiKey.trim()} onClick={async () => { await send({ anthropicKey: aiKey.trim() }, t('Clé vérifiée et enregistrée.')); setAiKey(''); }}>{t('Enregistrer')}</button>
          {anthropicKeySource === 'admin' && <button className="btn secondary" disabled={busy} onClick={() => confirm(t('Retirer la clé enregistrée ici ?')) && send({ removeAnthropicKey: true }, t('Clé retirée.'))}>{t('Retirer')}</button>}
        </div>
        {aiModels && <>
          <p className="muted mt">{t('Modèle utilisé pour chaque usage. Prix Anthropic en dollars par million de jetons (entrée / sortie) ; un modèle plus capable lit mieux les documents difficiles mais coûte plus cher.')}</p>
          {(Object.keys(AI_USES) as AiUse[]).map((u) => (
            <div key={u}>
              <label className="label" htmlFor={`ai-model-${u}`}>{t(AI_USES[u].label)}</label>
              <select id={`ai-model-${u}`} className="field" value={aiModels[u]} disabled={busy} onChange={(e) => send({ aiModels: { ...aiModels, [u]: e.target.value } }, t('Modèle enregistré.'))}>
                {AI_MODELS.map((m) => <option key={m.id} value={m.id}>{`${m.name} · ${t(m.note)} · ${m.input} / ${m.output} $${m.id === AI_USES[u].def ? ` · ${t('par défaut')}` : ''}`}</option>)}
              </select>
            </div>
          ))}
        </>}
      </div>
      <div className="form mt">
        <h3 style={{ margin: '0 0 4px' }}>{t('Budget mensuel de l’IA')}</h3>
        <p className="muted">{anthropicKey ? t('Seuil d’alerte pour l’IA (lecture du score, feuilles de stats et Assist), en dollars par mois (actuellement {b} $). Pour un plafond strict, fixe aussi une limite de dépense dans la console Anthropic (Limits).', { b: aiBudgetUsd }) : t('Aucune clé IA configurée : la lecture automatique du score et des feuilles de match est désactivée et ne coûte rien.')}</p>
        <label className="label">{t('Budget ($ par mois)')}</label><input className="field" value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="decimal" placeholder={String(aiBudgetUsd)} />
        <button className="btn" disabled={busy || !budget.trim() || !Number.isFinite(Number(budget.replace(',', '.')))} onClick={async () => { await send({ aiBudget: Number(budget.replace(',', '.')) }, t('Budget enregistré.')); setBudget(''); }}>{t('Enregistrer')}</button>
      </div>
      <div className="group mt" style={{ padding: 14 }}>
        <b>{t('Sans facturation possible')}</b>
        <ul className="muted" style={{ fontSize: 14, margin: '6px 0 0', paddingLeft: 18 }}>
          <li>{t('Firebase (formule Spark, gratuite) : au-delà des quotas, les opérations sont refusées jusqu’au lendemain ; aucune carte n’est liée.')}</li>
          <li>{t('Serveur Cloudflare Workers sur l’offre gratuite (celle par défaut) : au-delà de 100 000 requêtes par jour, erreurs jusqu’à minuit UTC ; rien n’est facturé.')}</li>
          <li>{t('GitHub Actions : gratuit tant que le dépôt est public.')}</li>
          <li>{t('YouTube : quota quotidien gratuit ; s’il est atteint, les publications échouent jusqu’à sa remise à zéro le lendemain.')}</li>
        </ul>
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>{t('Seuls R2 (Cloudflare) et l’IA (Anthropic) peuvent être facturés, plus le renouvellement annuel du nom de domaine.')}</p>
      </div>
    </>
  );
}
function unmeasured(key: string, snap: UsageSnapshot | null, cloudflare: boolean, anthropicKey: boolean) {
  if (!snap) return t('En attente du premier relevé.');
  if ((key === 'fsWrites' || key === 'fsDeletes') && snap.firestoreError) return t('Non mesuré (voir ci-dessus).');
  if (key.startsWith('fs') && /billing/i.test(snap.firestoreError ?? '')) return t('Non mesurable en formule gratuite (Spark) : Google ne donne ces compteurs qu’aux projets avec facturation. À voir dans la console Firebase → Firestore → Utilisation.');
  if (key.startsWith('fs')) return snap.firestoreError ? t('Non mesuré : le compte de service n’a pas accès à Cloud Monitoring (Google Cloud → IAM → compte firebase-adminsdk → rôle « Lecteur Monitoring »). En attendant : console Firebase → Firestore → Utilisation.') : t('En attente du prochain relevé.');
  if (key === 'ai') return anthropicKey ? t('En attente du prochain relevé.') : t('Pas de clé IA : rien n’est consommé.');
  if (!cloudflare) return t('Non mesuré : enregistre un jeton Cloudflare ci-dessous.');
  return snap.cfError ? t('Non mesuré : Cloudflare a refusé la demande ({e}).', { e: snap.cfError }) : t('En attente du prochain relevé.');
}

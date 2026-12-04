// Administration du club : tableau de bord et membres (une ligne par personne, tous ses rôles, recherche et filtres).
// Les invitations en attente apparaissent dans la même liste (filtre « Invités »).
import { useMemo, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn } from '../lib/i18n';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import * as A from './api';
import { useClub, playerName, ROLE_LABEL } from './ctx';
import { certState, identitiesOf } from './identity';
import { certText } from './IdentityCard';
import { AddRole, PlayerTeam } from './Admin';
import { feeSettingsOf, feesOf, expected, due, fmtComm, structComm } from './fees';
import { today } from '../hoopcamp/engine';
import { downloadCsv } from './clublife';

type CU = A.ClubUser & { id: string };
type Inv = A.Invitation & { id: string };
export interface Person { uid: string; name: string; email: string; roles: CU[]; teams: string[]; children: A.Player[] }
const ORDER: A.Role[] = ['club_admin', 'coach', 'parent', 'player', 'super_admin'];

/** Les personnes du club : rôles regroupés par compte, équipes (coach, joueur, enfants) */
export function peopleOf(users: CU[], players: A.Player[]): Person[] {
  const m = new Map<string, Person>();
  for (const u of users) {
    const p = m.get(u.uid) ?? m.set(u.uid, { uid: u.uid, name: u.display_name || '', email: u.email || '', roles: [], teams: [], children: [] }).get(u.uid)!;
    p.roles.push(u); p.name ||= u.display_name || ''; p.email ||= u.email || '';
  }
  for (const p of m.values()) {
    const tm = new Set<string>();
    for (const r of p.roles) if (r.role === 'coach') for (const x of r.team_ids ?? []) tm.add(String(x));
    for (const pl of players) {
      if (pl.account_uid === p.uid && pl.team_id) tm.add(String(pl.team_id));
      if (pl.parent_uids?.includes(p.uid)) { p.children.push(pl); if (pl.team_id) tm.add(String(pl.team_id)); }
    }
    p.teams = [...tm];
    p.roles.sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role));
  }
  return [...m.values()].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
}

/** Message d'invitation à transmettre soi-même (BeHoop n'envoie pas d'e-mail) */
export async function shareInvite(i: { email: string }, club: string, toast: (s: string) => void) {
  const text = t('Bonjour ! Tu es invité·e à rejoindre {c} sur BeHoop. Ouvre {u} et connecte-toi avec l’adresse {e}.', { c: club, u: 'https://behoop.be/app/', e: i.email });
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
  } catch { return; }
  try { await navigator.clipboard.writeText(text); toast(t('Message copié : colle-le dans un e-mail ou un SMS.')); } catch { toast(text); }
}

// ---------- Tableau de bord ----------
type TeamOf = (id: string | null | undefined) => { cat: string } | null | undefined;
const cat = (team: TeamOf, id?: string | number | null) => (id ? team(String(id))?.cat ?? '' : '');
const stamp = () => today();
function exportMembers(people: Person[], team: TeamOf) {
  downloadCsv(`${t('membres')}-${stamp()}`, [[t('Nom'), t('E-mail'), t('Rôles'), t('Équipes'), t('Enfants')],
    ...people.map((p) => {
      // Compte uniquement joueur : pas d'adresse e-mail dans l'export (souvent un mineur)
      const adult = p.roles.some((r) => r.role !== 'player');
      return [p.name, adult ? p.email : '', [...new Set(p.roles.map((r) => t(ROLE_LABEL[r.role])))].join(', '), p.teams.map((x) => cat(team, x)).filter(Boolean).join(', '), p.children.map((c) => c.prenom).join(', ')];
    })]);
}
function exportPlayers(players: A.Player[], team: TeamOf) {
  downloadCsv(`${t('joueurs')}-${stamp()}`, [[t('Prénom'), t('Nom'), t('Équipe'), t('N°'), t('Compte joueur'), t('Parents reliés')],
    ...[...players].sort((a, b) => cat(team, a.team_id).localeCompare(cat(team, b.team_id)) || playerName(a).localeCompare(playerName(b)))
      .map((p) => [p.prenom, p.nom, cat(team, p.team_id), p.numero ?? '', p.account_uid ? t('oui') : t('non'), p.parent_uids?.length ?? 0])]);
}
async function exportFees(clubId: string, players: A.Player[], team: TeamOf) {
  const st = await feeSettingsOf(clubId);
  if (!st) { alert(t('Règle d’abord les cotisations de la saison (onglet Cotisations).')); return; }
  const got = await feesOf(clubId, st.season), exp = expected(players, st);
  const lab: Record<string, string> = { due: t('À payer'), partial: t('Payé en partie'), paid: t('Payé'), exempt: t('Exonéré') };
  downloadCsv(`${t('cotisations')}-${st.season}`, [[t('Joueur'), t('Équipe'), t('Montant'), t('Réduction'), t('À payer'), t('Reçu'), t('Statut'), t('Date'), t('Communication')],
    ...players.map((p) => {
      const f = got.find((x) => x.player_id === p.id), e = exp.get(p.id)!;
      const amount = f?.amount ?? e.amount, disc = f?.discount ?? e.discount;
      return [playerName(p), cat(team, p.team_id), amount, disc, f?.status === 'exempt' ? 0 : due({ amount, discount: disc }), f?.paid ?? 0, lab[f?.status ?? 'due'], f?.paid_at ?? '', f ? fmtComm(f.comm) : fmtComm(structComm(clubId, st.season, p.id))];
    })]);
}

export function Overview({ clubId, go }: { clubId: string; go: (tab: 'membres' | 'joueurs' | 'invitations' | 'cotisations', f?: string) => void }) {
  const s = useSession();
  const k = useClub();
  const d = useAsync(async () => {
    const [users, players, inv] = await Promise.all([A.usersOf(clubId), A.playersOfClub(clubId), A.invitationsOf(clubId).catch(() => [] as Inv[])]);
    const [ids, st] = await Promise.all([identitiesOf(players.map((p) => p.id)).catch(() => ({} as Awaited<ReturnType<typeof identitiesOf>>)), feeSettingsOf(clubId)]);
    // Cotisations : combien de joueurs n'ont pas encore payé (et combien sont en retard, échéance passée)
    let fees: { todo: number; late: number } | null = null;
    if (st) {
      const got = await feesOf(clubId, st.season).catch(() => []), exp = expected(players, st);
      const todo = players.filter((p) => { const f = got.find((x) => x.player_id === p.id); return f ? f.status === 'due' || f.status === 'partial' : due(exp.get(p.id)!) > 0; }).length;
      fees = { todo, late: st.due && st.due < today() ? todo : 0 };
    }
    return { people: peopleOf(users, players), players, inv: inv.filter((i) => i.status === 'pending'), ids, fees };
  }, [clubId]);
  if (d.loading || !d.data) return <Skeleton n={4} />;
  const { people, players, inv, ids, fees } = d.data;
  const n = (r: A.Role) => people.filter((p) => p.roles.some((x) => x.role === r)).length;
  const noAcc = players.filter((p) => !p.account_uid && !p.parent_uids?.length).length;
  const cert = players.map((p) => ({ p, s: certState(ids[p.id]?.cert_until) })).filter((x) => x.s === 'expired' || x.s === 'soon').sort((a, b) => (a.s === b.s ? 0 : a.s === 'expired' ? -1 : 1));
  const noCert = players.filter((p) => certState(ids[p.id]?.cert_until) === 'none').length;
  const coached = new Set(people.flatMap((p) => p.roles.filter((r) => r.role === 'coach').flatMap((r) => (r.team_ids ?? []).map(String))));
  const noCoach = (k.club?.teams ?? []).filter((tm) => !coached.has(String(tm.id)));
  const noTeam = players.filter((p) => !p.team_id).length;
  return (
    <>
      <div className="dash-tiles">
        <button onClick={() => go('membres')}><b>{people.length}</b><span>{tn(people.length, 'membre', 'membres')}</span></button>
        <button onClick={() => go('joueurs')}><b>{players.length}</b><span>{tn(players.length, 'fiche joueur', 'fiches joueurs')}</span></button>
        <button onClick={() => go('membres', 'coach')}><b>{n('coach')}</b><span>{tn(n('coach'), 'coach', 'coachs')}</span></button>
        <button onClick={() => go('membres', 'parent')}><b>{n('parent')}</b><span>{tn(n('parent'), 'parent', 'parents')}</span></button>
      </div>
      <h3 className="group-title mt">{t('À faire')}</h3>
      <div className="group">
        {inv.length > 0 && <button className="row" onClick={() => go('membres', 'invited')}><Ico n="mail" /><span className="grow"><span className="nm">{tn(inv.length, '{n} invitation en attente', '{n} invitations en attente')}</span><span className="sub">{t('Partage-les ou annule-les')}</span></span><span className="chev">›</span></button>}
        {fees && fees.todo > 0 && <button className="row" onClick={() => go('cotisations')}><span className="fee-ico" aria-hidden>💶</span><span className="grow"><span className="nm">{fees.late ? tn(fees.late, '{n} cotisation en retard', '{n} cotisations en retard') : tn(fees.todo, '{n} cotisation à recevoir', '{n} cotisations à recevoir')}</span><span className="sub">{t('Envoie un rappel ou coche les virements reçus')}</span></span><span className="chev">›</span></button>}
        {cert.length > 0 && <div className="row"><Ico n="alert" /><span className="grow"><span className="nm">{tn(cert.length, '{n} certificat médical à régler', '{n} certificats médicaux à régler')}</span>
          {cert.slice(0, 8).map(({ p }) => <a key={p.id} className="sub dash-link" href={`#/espace/joueur/${p.id}`}>{playerName(p)}{p.team_id && k.team(p.team_id) ? ` (${k.team(p.team_id)!.cat})` : ''} · {certText(ids[p.id]?.cert_until)} ›</a>)}
          {cert.length > 8 && <span className="sub">{t('et {n} autres', { n: cert.length - 8 })}</span>}</span></div>}
        {noCoach.length > 0 && <button className="row" onClick={() => go('membres', 'coach')}><Ico n="shield" /><span className="grow"><span className="nm">{tn(noCoach.length, '{n} équipe sans coach', '{n} équipes sans coach')}</span><span className="sub">{noCoach.slice(0, 6).map((x) => x.cat).join(', ')}{noCoach.length > 6 ? ` ${t('et {n} autres', { n: noCoach.length - 6 })}` : ''}</span></span><span className="chev">›</span></button>}
        {noTeam > 0 && <button className="row" onClick={() => go('joueurs')}><Ico n="users" /><span className="grow"><span className="nm">{tn(noTeam, '{n} joueur sans équipe', '{n} joueurs sans équipe')}</span><span className="sub">{t('Range-les dans une équipe')}</span></span><span className="chev">›</span></button>}
        {noAcc > 0 && <button className="row" onClick={() => go('joueurs')}><Ico n="userAdd" /><span className="grow"><span className="nm">{tn(noAcc, '{n} joueur sans compte', '{n} joueurs sans compte')}</span><span className="sub">{t('Ni compte ni parent relié : le QR code d’équipe leur permet de rejoindre')}</span></span><span className="chev">›</span></button>}
        {!inv.length && !cert.length && !noCoach.length && !noTeam && !noAcc && !fees?.todo && <div className="row"><Ico n="check" /><span className="grow"><span className="nm">{t('Rien d’urgent')}</span></span></div>}
      </div>
      <h3 className="group-title mt">{t('Exporter (Excel)')}</h3>
      <div className="chips wrap">
        <button className="chip" onClick={() => exportMembers(people, k.team)}>{t('Membres')}</button>
        <button className="chip" onClick={() => exportPlayers(players, k.team)}>{t('Joueurs')}</button>
        <button className="chip" onClick={() => exportFees(clubId, players, k.team).catch(() => s.toast(t('Accès refusé.')))}>{t('Cotisations')}</button>
      </div>
      <p className="hint" style={{ marginTop: 6 }}>{t('Fichier CSV qui s’ouvre dans Excel. Il contient des données personnelles : garde-le pour la gestion du club, ne le partage pas.')}</p>
      {noCert > 0 && <p className="hint">{tn(noCert, '{n} joueur sans date de certificat médical (à compléter par le coach ou la famille sur la fiche).', '{n} joueurs sans date de certificat médical (à compléter par le coach ou la famille sur la fiche).')}</p>}
    </>
  );
}

// ---------- Membres ----------
type Filter = 'all' | A.Role | 'invited';
export function Members({ clubId, initial = 'all' }: { clubId: string; initial?: string }) {
  const s = useSession();
  const k = useClub();
  const d = useAsync(async () => {
    const [users, players, inv] = await Promise.all([A.usersOf(clubId), A.playersOfClub(clubId).catch(() => [] as A.Player[]), A.invitationsOf(clubId).catch(() => [] as Inv[])]);
    return { people: peopleOf(users, players), inv: inv.filter((i) => i.status === 'pending') };
  }, [clubId]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>(initial as Filter);
  const [team, setTeam] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [inv, setInv] = useState<Inv | null>(null);
  const people = d.data?.people ?? [];
  const shown = useMemo(() => {
    const s2 = q.trim().toLowerCase();
    return people.filter((p) => (f === 'all' || p.roles.some((r) => r.role === f)) && (!team || p.teams.includes(team))
      && (!s2 || `${p.name} ${p.email} ${p.children.map((c) => playerName(c)).join(' ')}`.toLowerCase().includes(s2)));
  }, [people, q, f, team]);
  if (d.loading) return <Skeleton n={4} />;
  const invs = (d.data?.inv ?? []).filter((i) => (!team || String(i.team_id ?? '') === team) && (!q.trim() || i.email.includes(q.trim().toLowerCase())));
  const cnt = (r: Filter) => (r === 'all' ? people.length : r === 'invited' ? d.data?.inv.length ?? 0 : people.filter((p) => p.roles.some((x) => x.role === r)).length);
  const meIn = people.some((p) => p.uid === s.user?.uid);
  const person = people.find((p) => p.uid === open) ?? null;
  return (
    <>
      <div className="mem-tools">
        <input className="field" type="search" placeholder={t('Rechercher…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field" value={team} onChange={(e) => setTeam(e.target.value)} aria-label={t('Équipe')}>
          <option value="">{t('Toutes les équipes')}</option>
          {(k.club?.teams ?? []).map((tm) => <option key={tm.id} value={String(tm.id)}>{tm.cat}</option>)}
        </select>
      </div>
      <div className="chips scroll" role="radiogroup">
        {(['all', 'club_admin', 'coach', 'parent', 'player', 'invited'] as Filter[]).map((r) => (
          <button key={r} role="radio" aria-checked={f === r} className={`chip${f === r ? ' on' : ''}`} onClick={() => setF(r)}>
            {r === 'all' ? t('Tous') : r === 'invited' ? t('Invités') : t(ROLE_LABEL[r as A.Role])} <small>{cnt(r)}</small></button>))}
      </div>
      {s.isAdmin && !meIn && s.user && f === 'all' && <button className="row-card" onClick={() => setOpen(s.user!.uid)}>
        <Ico n="userAdd" /><span className="grow"><b>{t('Me donner un rôle dans ce club')}</b><small>{t('Par exemple coach d’une équipe, pour écrire les observations')}</small></span><span className="chev">›</span></button>}
      {f !== 'invited' && (!shown.length ? <p className="hint">{t('Personne ne correspond.')}</p> : (
        <div className="group">
          {shown.map((p) => (
            <button key={p.uid} className="row" onClick={() => setOpen(p.uid)}>
              <span className="mem-av">{(p.name || p.email || '?').trim()[0]?.toUpperCase()}</span>
              <span className="grow"><span className="nm">{p.name || p.email}</span>
                <span className="mem-roles">{p.roles.map((r) => <span key={r.id} className={`mem-role r-${r.role}`}>{t(ROLE_LABEL[r.role])}</span>)}
                  {p.teams.length > 0 && <small>{p.teams.map((x) => k.team(x)?.cat ?? x).join(', ')}</small>}</span></span>
              <span className="chev">›</span>
            </button>))}
        </div>))}
      {(f === 'invited' || f === 'all') && invs.length > 0 && <>
        <h3 className="group-title mt">{t('Invités')} · {invs.length}</h3>
        <div className="group">{invs.map((i) => (
          <button key={i.id} className="row" onClick={() => setInv(i)}>
            <span className="mem-av inv"><Ico n="mail" /></span>
            <span className="grow"><span className="nm">{i.email}</span><span className="sub">{t('Invitation en attente')} · {t(ROLE_LABEL[i.role])}{i.team_id && k.team(i.team_id) ? ` · ${k.team(i.team_id)!.cat}` : ''}</span></span><span className="chev">›</span>
          </button>))}</div></>}
      {f === 'invited' && !invs.length && <p className="hint">{t('Aucune invitation en attente.')}</p>}
      {open && <MemberSheet clubId={clubId} p={person} uid={open} onClose={() => setOpen(null)} onChanged={() => d.reload()} />}
      {inv && <Sheet title={inv.email} onClose={() => setInv(null)}>
        <div className="form">
          <p className="hint" style={{ marginTop: 0 }}>{t('Invitation en attente')} · {t(ROLE_LABEL[inv.role])}{inv.team_id && k.team(inv.team_id) ? ` · ${k.team(inv.team_id)!.cat}` : ''}</p>
          <p className="hint" style={{ marginTop: 0 }}>{t('BeHoop n’envoie pas d’e-mail : partage-lui ce message. Dès qu’il se connecte avec cette adresse, il arrive dans le club.')}</p>
          <button className="btn volt" onClick={() => shareInvite(inv, k.club?.name ?? '', s.toast)}><Ico n="external" />{t('Partager l’invitation')}</button>
          <button className="btn ghost danger" onClick={async () => { if (!confirm(t('Annuler cette invitation ?'))) return; try { await A.cancelInvitation(inv.id); setInv(null); d.reload(); } catch { s.toast(t('Accès refusé.')); } }}>{t('Annuler l’invitation')}</button>
        </div></Sheet>}
    </>
  );
}

function MemberSheet({ clubId, p, uid, onClose, onChanged }: { clubId: string; p: Person | null; uid: string; onClose: () => void; onChanged: () => void }) {
  const s = useSession();
  const k = useClub();
  const [coachEdit, setCoachEdit] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const me = uid === s.user?.uid;
  const roles = p?.roles ?? [];
  const done = () => { onChanged(); onClose(); };
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); s.toast(t('Enregistré.')); done(); } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); } };
  // Un admin ne retire pas son propre rôle d'admin (il perdrait l'accès à cet écran)
  const canDrop = (r: CU) => !(me && r.role === 'club_admin');
  const drop = (r: CU) => { if (confirm(t('Retirer le rôle « {r} » ? Ses autres rôles et son compte BeHoop restent.', { r: t(ROLE_LABEL[r.role]) }))) run(() => A.setMember({ uid, club_id: clubId, role: null, old_role: r.role })); };
  const dropAll = () => { if (confirm(t('Retirer cette personne du club (tous ses rôles) ? Son compte BeHoop reste actif.'))) run(async () => { for (const r of roles) await A.setMember({ uid, club_id: clubId, role: null, old_role: r.role }); }); };
  const base: CU = roles[0] ?? { uid, id: `${uid}~none`, role: 'super_admin', club_id: clubId, team_ids: [], email: s.user?.email ?? '', display_name: s.profile?.displayName ?? '' } as CU;
  return (
    <Sheet title={p?.name || p?.email || s.profile?.displayName || ''} onClose={onClose}>
      <div className="form">
        {p?.email && <p className="hint" style={{ margin: 0 }}>{p.email}</p>}
        {roles.length > 0 && <h3 className="group-title">{tn(roles.length, 'Son rôle', 'Ses rôles')}</h3>}
        {roles.map((r) => (
          <div key={r.id} className="mem-card">
            <div className="mem-card-h"><span className={`mem-role r-${r.role}`}>{t(ROLE_LABEL[r.role])}</span>
              {canDrop(r) && r.role !== 'super_admin' && <button className="btn small ghost danger" disabled={busy} aria-label={t('Retirer le rôle {r}', { r: t(ROLE_LABEL[r.role]) })} onClick={() => drop(r)}><Ico n="close" />{t('Retirer')}</button>}</div>
            {r.role === 'coach' && (coachEdit === null
              ? <button className="mem-sub" onClick={() => setCoachEdit((r.team_ids ?? []).map(String))}>{(r.team_ids ?? []).map((x) => k.team(x)?.cat ?? x).join(', ') || t('aucune équipe')} · <u>{t('modifier')}</u></button>
              : <><div className="chips wrap">{(k.club?.teams ?? []).map((tm) => { const id = String(tm.id); return <button key={id} className={`chip${coachEdit.includes(id) ? ' on' : ''}`} onClick={() => setCoachEdit(coachEdit.includes(id) ? coachEdit.filter((x) => x !== id) : [...coachEdit, id])}>{tm.cat}</button>; })}</div>
                <button className="btn volt small" disabled={busy} onClick={() => run(() => A.setMember({ uid, club_id: clubId, role: 'coach', old_role: 'coach', team_ids: coachEdit }))}>{t('Enregistrer les équipes')}</button></>)}
            {r.role === 'player' && <PlayerTeam clubId={clubId} uid={uid} name={p?.name || ''} onDone={done} />}
            {r.role === 'parent' && <span className="mem-sub">{p?.children.length ? p.children.map((c) => `${playerName(c)}${c.team_id && k.team(c.team_id) ? ` (${k.team(c.team_id)!.cat})` : ''}`).join(', ') : t('Aucun enfant relié pour l’instant')}</span>}
          </div>))}
        <AddRole clubId={clubId} u={base} held={roles.map((x) => x.role)} onDone={done} />
        {roles.length > 1 && !roles.some((r) => !canDrop(r)) && <button className="btn danger mt" disabled={busy} onClick={dropAll}>{t('Retirer du club')}</button>}
        {!roles.length && !s.isAdmin && <Empty ill="users" title={t('Plus de rôle dans le club')} />}
      </div>
    </Sheet>
  );
}

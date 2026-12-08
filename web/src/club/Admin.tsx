// Administration du club : invitations (seule porte d'entrée), membres et équipes des coachs, joueurs.
import { AssistCard } from '../assist/Assist';
import { clubContext } from '../assist/context';
import { useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn } from '../lib/i18n';
import { Sheet, Skeleton, Empty, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import * as A from './api';
import { useClub, playerName, ROLE_LABEL } from './ctx';
import { Members, Overview, shareInvite } from './Members';
import { QrSheet } from './Team';
import { FeesAdmin } from './Fees';
import { deleteFeesOfPlayer } from './fees';

export function AdminSpace() {
  const k = useClub();
  const [tab, setTab] = useState<Tab>(() => { try { return (sessionStorage.getItem('bh-admin-tab') as Tab) || 'accueil'; } catch { return 'accueil'; } });
  const [filter, setFilter] = useState<string | undefined>();
  const go = (x: Tab, f?: string) => { setFilter(f); setTab(x); try { sessionStorage.setItem('bh-admin-tab', x); } catch { /* */ } };
  const clubId = k.me!.club_id;
  return (
    <>
      <section className="hc-hero small">
        <div className="hc-kick"><Ico n="club" />{t('Mon club')}</div>
        <h2>{k.club?.name ?? clubId}</h2>
        <p>{t('Invite les coachs, les joueurs et les parents. Chacun ne voit que ce qui le concerne.')}</p>
      </section>
      {!k.preview && <AssistCard mode="club" context={() => clubContext(k)} club={k} />}
      <div className="seg work-seg" role="tablist">
        {([['accueil', 'Accueil'], ['membres', 'Membres'], ['joueurs', 'Joueurs'], ['cotisations', 'Cotisations'], ['invitations', 'Inviter']] as const).map(([id, l]) => <button key={id} role="tab" className={tab === id ? 'on' : ''} aria-selected={tab === id} onClick={() => go(id)}>{t(l)}</button>)}
      </div>
      {tab === 'accueil' && <Overview clubId={clubId} go={go} />}
      {tab === 'membres' && <Members key={filter ?? 'all'} clubId={clubId} initial={filter} />}
      {tab === 'joueurs' && <Players clubId={clubId} />}
      {tab === 'cotisations' && <FeesAdmin clubId={clubId} />}
      {tab === 'invitations' && <Invitations clubId={clubId} />}
    </>
  );
}
type Tab = 'accueil' | 'membres' | 'joueurs' | 'cotisations' | 'invitations';

function TeamSelect({ value, onChange, empty }: { value: string; onChange: (v: string) => void; empty?: string }) {
  const k = useClub();
  return (
    <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
      {empty && <option value="">{empty}</option>}
      {(k.club?.teams ?? []).map((tm) => <option key={tm.id} value={String(tm.id)}>{tm.cat}{tm.name && tm.name !== tm.cat ? ` · ${tm.name}` : ''}</option>)}
    </select>
  );
}

function Invitations({ clubId }: { clubId: string }) {
  const s = useSession();
  const k = useClub();
  const inv = useAsync(() => A.invitationsOf(clubId), [clubId]);
  const [f, setF] = useState({ emails: '', role: 'player' as A.Role, team_id: '' });
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Plusieurs adresses d'un coup : séparées par une virgule, un point-virgule, un espace ou un retour à la ligne
  const parts = f.emails.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const good = [...new Set(parts.filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))], bad = parts.filter((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  const send = async () => {
    setBusy(true);
    let n = 0;
    for (const email of good) { try { await A.invite({ email, role: f.role, club_id: clubId, club_name: k.club?.name, team_id: f.role === 'club_admin' ? null : f.team_id || null }); n++; } catch { /* compté plus bas */ } }
    setBusy(false);
    s.toast(n === good.length ? tn(n, '{n} invitation créée. Partage-la depuis la liste « En attente ».', '{n} invitations créées. Partage-les depuis la liste « En attente ».') : t('{n} sur {m} créées : accès refusé pour les autres.', { n, m: good.length }));
    setF({ ...f, emails: '' }); inv.reload();
  };
  const pending = (inv.data ?? []).filter((i) => i.status === 'pending');
  return (
    <>
      <h3 className="group-title">{t('QR code par équipe')}</h3>
      <p className="hint" style={{ marginTop: 0 }}>{t('Le plus simple : le joueur ou le parent scanne le QR code de son équipe et demande à rejoindre. Le coach ou toi acceptez la demande.')}</p>
      <div className="chips wrap">{(k.club?.teams ?? []).map((tm) => <button key={tm.id} className="chip" onClick={() => setQr(String(tm.id))}>{tm.cat}</button>)}</div>
      {qr && <QrSheet teamId={qr} onClose={() => setQr(null)} />}
      {/* Invitation par e-mail : réservée à l'administrateur BeHoop (les membres entrent par la demande d'accès ou le QR code) */}
      {s.isAdmin && <>
        <h3 className="group-title mt">{t('Inviter par e-mail')}</h3>
        <div className="form card-form">
          <textarea className="field" rows={3} inputMode="email" placeholder={t('Une ou plusieurs adresses e-mail (une par ligne, ou séparées par une virgule)')} value={f.emails} onChange={(e) => setF({ ...f, emails: e.target.value })} />
          {bad.length > 0 && <p className="hint" style={{ margin: 0, color: '#d64545' }}>{t('Adresse non valable : {l}', { l: bad.slice(0, 3).join(', ') })}</p>}
          <select className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as A.Role })}>
            {(['player', 'parent', 'coach', 'club_admin'] as A.Role[]).map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}
          </select>
          {f.role !== 'club_admin' && <TeamSelect value={f.team_id} onChange={(v) => setF({ ...f, team_id: v })} empty={t('Équipe (facultatif)')} />}
          <p className="hint">{f.role === 'player' ? t('Joueur : il aura son propre compte. Si l’enfant n’a pas d’e-mail, mets l’adresse d’un parent : il pourra choisir « je suis le parent ».')
            : f.role === 'parent' ? t('Parent : il ajoutera son enfant (ou le reliera à une fiche existante) à sa première connexion.')
              : f.role === 'coach' ? t('Coach : il gère l’équipe choisie (tu pourras lui en ajouter d’autres dans Membres).') : t('Admin : gère tout le club, comme toi.')}</p>
          <button className="btn volt" disabled={!good.length || bad.length > 0 || busy} onClick={send}><Ico n="mail" />{good.length > 1 ? t('Inviter {n} personnes', { n: good.length }) : t('Inviter')}</button>
        </div>
      </>}
      <h3 className="group-title mt">{t('En attente')}</h3>
      {inv.loading ? <Skeleton n={2} /> : !pending.length ? <p className="hint">{t('Aucune invitation en attente.')}</p> : (
        <>
          <p className="hint" style={{ marginTop: 0 }}>{t('BeHoop n’envoie pas d’e-mail : partage l’invitation (message prêt à envoyer).')}</p>
          <div className="group">
            {pending.map((i) => (
              <div key={i.id} className="row">
                <span className="grow"><span className="nm">{i.email}</span><span className="sub">{t(ROLE_LABEL[i.role])}{i.team_id && k.team(i.team_id) ? ` · ${k.team(i.team_id)!.cat}` : ''}</span></span>
                <button className="icon-btn" aria-label={t('Partager l’invitation')} onClick={() => shareInvite(i, k.club?.name ?? '', s.toast)}><Ico n="external" /></button>
                <button className="icon-btn" aria-label={t('Annuler')} onClick={async () => { if (!confirm(t('Annuler cette invitation ?'))) return; try { await A.cancelInvitation(i.id); inv.reload(); } catch { s.toast(t('Accès refusé.')); } }}><Ico n="close" /></button>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Players({ clubId }: { clubId: string }) {
  const s = useSession();
  const k = useClub();
  const ps = useAsync(() => A.playersOfClub(clubId), [clubId]);
  const [edit, setEdit] = useState<A.Player | null>(null);
  const [team, setTeam] = useState('');
  const [add, setAdd] = useState({ open: false, prenom: '', nom: '', team: '' });
  if (ps.loading) return <Skeleton n={3} />;
  const groups = new Map<string, A.Player[]>();
  for (const p of ps.data ?? []) { const key = p.team_id ?? ''; (groups.get(key) ?? groups.set(key, []).get(key)!).push(p); }
  return (
    <>
      <button className="btn secondary" onClick={() => setAdd({ ...add, open: true })}><Ico n="userAdd" />{t('Ajouter un joueur')}</button>
      {!ps.data?.length && <Empty ill="users" title={t('Aucun joueur')} />}
      {[...groups].sort(([a], [b]) => (k.team(a)?.cat ?? 'zz').localeCompare(k.team(b)?.cat ?? 'zz')).map(([tid, l]) => (
        <section key={tid}>
          <h3 className="group-title mt">{tid ? `${k.team(tid)?.cat ?? tid}` : t('Sans équipe')} · {tn(l.length, '{n} joueur', '{n} joueurs')}</h3>
          <div className="group">
            {l.map((p) => (
              <button key={p.id} className="row" onClick={() => { setEdit(p); setTeam(p.team_id ?? ''); }}>
                <span className="grow"><span className="nm">{playerName(p)}</span><span className="sub">{p.account_uid ? t('a son compte') : p.parent_uids.length ? t('géré par un parent') : t('sans compte')}</span></span><span className="chev">›</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {edit && (
        <Sheet title={playerName(edit)} onClose={() => setEdit(null)}>
          <div className="form">
            <label className="lbl">{t('Équipe')}<TeamSelect value={team} onChange={setTeam} empty={t('Sans équipe')} /></label>
            <button className="btn volt" onClick={async () => { await A.movePlayer(edit.id, team || null); setEdit(null); ps.reload(); }}>{t('Enregistrer')}</button>
            <a className="btn secondary" href={`#/espace/hoopcamp/${edit.id}`}>{t('Voir son Hoop Camp')}</a>
            <button className="btn danger" onClick={async () => { if (confirm(t('Supprimer la fiche de ce joueur ?'))) { try { await deleteFeesOfPlayer(clubId, edit.id).catch(() => {}); await A.deletePlayer(edit.id); setEdit(null); ps.reload(); } catch { s.toast(t('Accès refusé.')); } } }}>{t('Supprimer la fiche')}</button>
          </div>
        </Sheet>
      )}
      {add.open && (
        <Sheet title={t('Ajouter un joueur')} onClose={() => setAdd({ ...add, open: false })}>
          <div className="form">
            <input className="field" placeholder={t('Prénom')} value={add.prenom} onChange={(e) => setAdd({ ...add, prenom: e.target.value })} />
            <input className="field" placeholder={t('Nom (facultatif)')} value={add.nom} onChange={(e) => setAdd({ ...add, nom: e.target.value })} />
            <TeamSelect value={add.team} onChange={(v) => setAdd({ ...add, team: v })} empty={t('Sans équipe')} />
            <button className="btn volt" disabled={!add.prenom.trim()} onClick={async () => { await A.addPlayer(clubId, add.team || null, add.prenom.trim(), add.nom.trim()); setAdd({ open: false, prenom: '', nom: '', team: '' }); ps.reload(); }}>{t('Ajouter')}</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Équipe d'un joueur qui a son compte : sa fiche joueur dans le club (créée si elle manque) */
export function PlayerTeam({ clubId, uid, name, onDone }: { clubId: string; uid: string; name: string; onDone: () => void }) {
  const s = useSession();
  const card = useAsync(() => A.myPlayerCards(uid).then((l) => l.find((p) => p.club_id === clubId) ?? null).catch(() => null), [uid]);
  const [team, setTeam] = useState<string | null>(null);
  if (card.loading) return <Skeleton n={1} h={44} />;
  const cur = team ?? card.data?.team_id ?? '';
  return (
    <>
      <label className="lbl">{t('Équipe')}<TeamSelect value={cur} onChange={setTeam} empty={t('Sans équipe')} /></label>
      <button className="btn volt" onClick={async () => {
        try {
          if (card.data) await A.movePlayer(card.data.id, cur || null);
          else await A.addPlayerCard(clubId, cur || null, uid, name.split(' ')[0] || name);
          s.toast(t('Enregistré.')); onDone();
        } catch { s.toast(t('Accès refusé.')); }
      }}>{t('Enregistrer')}</button>
    </>
  );
}

const ADDABLE: A.Role[] = ['coach', 'club_admin', 'parent', 'player'];
/** Donner une casquette de plus à un membre (coach d'autres équipes, admin, parent, joueur), ou changer son rôle */
export function AddRole({ clubId, u, held, onDone }: { clubId: string; u: A.ClubUser & { id: string }; held: A.Role[]; onDone: () => void }) {
  const s = useSession();
  const k = useClub();
  const free = ADDABLE.filter((r) => !held.includes(r));
  const [role, setRole] = useState<A.Role | ''>('');
  const [teams, setTeams] = useState<string[]>([]);
  const [team, setTeam] = useState('');
  const [swap, setSwap] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!free.length) return null;
  const real = held.includes(u.role) && u.role !== 'super_admin';
  const ok = !!role && (role !== 'coach' || teams.length > 0);
  const save = async () => {
    if (!role) return;
    if (swap && real && !confirm(t('Remplacer « {a} » par « {b} » ?', { a: t(ROLE_LABEL[u.role]), b: t(ROLE_LABEL[role]) }))) return;
    setBusy(true);
    try {
      await A.setMember({ uid: u.uid, club_id: clubId, role, ...(swap && real ? { old_role: u.role } : {}), ...(role === 'coach' ? { team_ids: teams } : {}), ...(role === 'player' ? { team_id: team || null, name: u.display_name || '' } : {}),
        club_name: k.club?.name, email: u.email, name: u.display_name || '' } as Parameters<typeof A.setMember>[0]);
      s.toast(t('Enregistré.')); onDone();
    } catch { s.toast(t('Accès refusé.')); } finally { setBusy(false); }
  };
  return (
    <>
      <h3 className="group-title mt">{real ? t('Ajouter une casquette') : t('Rôle dans le club')}</h3>
      <div className="chips wrap">{free.map((r) => <button key={r} className={`chip${role === r ? ' on' : ''}`} onClick={() => setRole(role === r ? '' : r)}>{t(ROLE_LABEL[r])}</button>)}</div>
      {role === 'coach' && <><p className="hint" style={{ margin: 0 }}>{t('Équipes coachées')}</p>
        <div className="chips wrap">{(k.club?.teams ?? []).map((tm) => { const id = String(tm.id); return <button key={id} className={`chip${teams.includes(id) ? ' on' : ''}`} onClick={() => setTeams(teams.includes(id) ? teams.filter((x) => x !== id) : [...teams, id])}>{tm.cat}</button>; })}</div></>}
      {role === 'player' && <label className="lbl">{t('Équipe')}<TeamSelect value={team} onChange={setTeam} empty={t('Sans équipe')} /></label>}
      {role === 'parent' && <p className="hint" style={{ margin: 0 }}>{t('Parent : depuis son compte, il ajoute son enfant ou se relie à sa fiche (« Ajouter un enfant »).')}</p>}
      {role === 'club_admin' && <p className="hint" style={{ margin: 0 }}>{t('Admin : gère tout le club, comme toi.')}</p>}
      {role && real && <label className="hstack" style={{ fontSize: 14 }}><input type="checkbox" checked={swap} onChange={(e) => setSwap(e.target.checked)} />{t('Remplacer son rôle actuel ({r}) au lieu de l’ajouter', { r: t(ROLE_LABEL[u.role]) })}</label>}
      {role && <button className="btn volt" disabled={!ok || busy} onClick={save}>{swap && real ? t('Changer de rôle') : t('Ajouter ce rôle')}</button>}
    </>
  );
}

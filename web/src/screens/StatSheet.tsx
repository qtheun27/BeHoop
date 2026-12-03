// Feuille de stats (tablette) : une personne tient la feuille de son équipe ; en direct, les points alimentent le score en direct.
// Feuille complète : responsable, coach (Espace Club), super admin et la personne qui la tient. Chaque joueur / parent : ses lignes
// (statLines), publiées à la fin. Adversaire : score seulement.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { haptic } from '../lib/util';
import { loadSerie, isPlayed, type Game } from '../lib/data';
import { Screen, Empty, Tabs, useAsync } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { useLive, pushScore } from './Live';
import { useClubRoles } from '../club/roles';
import * as A from '../club/api';
import { type Kind, type LiveStats, type RosterPlayer, type StatEvent, type StatLine, boxScore, points, fouls, teamFouls, pct } from '../lib/stats';

const ACTIONS: [Kind, string, string][] = [
  ['2+', '2 pts', 'ok'], ['2-', '2 pts', 'ko'], ['3+', '3 pts', 'ok'], ['3-', '3 pts', 'ko'], ['1+', 'LF', 'ok'], ['1-', 'LF', 'ko'],
  ['ro', 'Rebond off.', ''], ['rd', 'Rebond déf.', ''], ['pd', 'Passe déc.', ''], ['in', 'Interception', ''], ['bp', 'Balle perdue', ''], ['ct', 'Contre', ''], ['f', 'Faute', ''],
];
const label = (k: Kind) => { const a = ACTIONS.find((x) => x[0] === k)!; return `${t(a[1])}${a[2] === 'ok' ? ' ✓' : a[2] === 'ko' ? ' ✗' : ''}`; };
const qLabel = (q: number) => (q <= 4 ? `Q${q}` : `${t('Prol.')} ${q - 4}`);

/** Accès à la feuille d'une équipe : membre accepté, coach / admin de l'Espace Club, super admin. staff = voit tout et peut reprendre. */
export function useStatAccess(teams: number[]) {
  const s = useSession(), roles = useClubRoles();
  const m = s.memberships.find((x) => x.status === 'accepted' && teams.includes(x.teamId));
  const sp = roles?.spaces.find((x) => (x.role === 'coach' || x.role === 'club_admin') && teams.some((tm) => (x.team_ids ?? []).includes(String(tm))));
  const teamId = m?.teamId ?? (sp ? teams.find((tm) => (sp.team_ids ?? []).includes(String(tm))) : undefined) ?? (s.isAdmin ? teams[0] : undefined);
  const staff = s.isAdmin || m?.role === 'responsable' || !!sp;
  return { ready: !!roles || !s.user, teamId, staff, clubSpace: sp ?? null };
}

export function StatSheet({ serie, id }: { serie: number; id: number }) {
  const d = useAsync(async () => (await loadSerie(serie)).games.find((x) => x.id === id) ?? null, [serie, id]);
  const g = d.data ?? null;
  const acc = useStatAccess(g ? [g.h, g.a] : []);
  if ((!d.data && !d.error) || !acc.ready) return <Screen title={t('Feuille de stats')} back="matchs"><div className="muted center">{t('Chargement…')}</div></Screen>;
  if (!g) return <Screen title={t('Feuille de stats')} back="matchs"><Empty ill="ball" title={t('Match introuvable')} /></Screen>;
  if (!acc.teamId) return <Screen title={t('Feuille de stats')} back="matchs"><Empty ill="lock" title={t('Réservé à l’équipe')} text={t('La feuille de stats est tenue par un membre de l’équipe. Les stats complètes sont visibles du coach ; chaque joueur et ses parents voient les siennes.')} /></Screen>;
  return <Sheet g={g} teamId={acc.teamId} staff={acc.staff} clubSpace={acc.clubSpace} />;
}

function Sheet({ g, teamId, staff, clubSpace }: { g: Game; teamId: number; staff: boolean; clubSpace: A.Space | null }) {
  const s = useSession();
  const side: 'h' | 'a' = g.h === teamId ? 'h' : 'a';
  const after = isPlayed(g); // saisie après match (vidéo, notes) : pas de score en direct
  const official = after ? { us: side === 'h' ? g.hs! : g.as!, them: side === 'h' ? g.as! : g.hs! } : null;
  const us = side === 'h' ? g.hn : g.an, them = side === 'h' ? g.an : g.hn;
  const ref = useMemo(() => D.doc(D.db, 'liveStats', `${g.id}_${teamId}`), [g.id, teamId]);
  const [st, setSt] = useState<LiveStats | null | undefined>(undefined);
  const [denied, setDenied] = useState(false);
  // Écoute : refusée si la feuille existe et qu'on n'est ni staff ni celui qui la tient
  useEffect(() => D.onSnapshot(ref, (x) => { setDenied(false); setSt(x.exists() ? (x.data() as LiveStats) : null); }, () => setDenied(true)), [ref]);
  const live = useLive(g.id);
  const [tab, setTab] = useState<'saisie' | 'fiche' | 'effectif'>('saisie');
  const [sel, setSel] = useState<string | null>(null);
  const uid = s.user?.uid ?? '', name = s.profile?.displayName ?? '';
  const keeper = !!st && st.keeper === uid;

  const write = async (next: Partial<LiveStats>) => {
    const base: LiveStats = st ?? { gameId: g.id, teamId, roster: [], ev: [], q: 1, keeper: uid, keeperName: name, status: 'live' };
    const doc = { ...base, ...next, keeper: uid, keeperName: name, date: g.d, opp: them, serie: g.s, updatedAt: D.serverTimestamp() };
    try { await D.setDoc(ref, doc); } catch { s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.')); throw new Error('stats'); }
    if (doc.status === 'final' && (next.ev || next.roster || next.status)) await publish(doc).catch(() => s.toast(t('Lignes des joueurs non publiées : réessaie « Terminer la feuille ».')));
    return doc;
  };
  // Fin de feuille : une ligne par joueur, lisible par lui / ses parents (comptes reliés dans l'effectif)
  const publish = async (doc: LiveStats) => {
    const { by } = boxScore(doc.ev);
    for (const p of doc.roster) {
      const line = by.get(p.k); if (!line) continue;
      const l: StatLine = { gameId: g.id, teamId, k: p.k, n: p.n, name: p.name, uids: (p.uids ?? []).slice(0, 6), line, date: g.d, opp: them, serie: g.s, ...(p.pid ? { pid: p.pid } : {}) };
      await D.setDoc(D.doc(D.db, 'statLines', `${g.id}_${teamId}_${p.k}`), l);
    }
  };
  // Score en direct : nos points = somme de la feuille ; ceux de l'adversaire = boutons +1/+2/+3
  const sync = async (ev: StatEvent[], q: number, opp?: number, status: 'live' | 'final' = 'live') => {
    if (after) return; // match déjà joué : le score officiel fait foi, rien n'est envoyé au score en direct
    const ours = points(ev), theirs = opp ?? (live ? (side === 'h' ? live.away : live.home) : 0);
    await pushScore(g, g.hn, g.an, live, { home: side === 'h' ? ours : theirs, away: side === 'h' ? theirs : ours, quarter: Math.min(q, 4), status }, uid, name);
  };
  const record = async (k: Kind) => {
    if (sel === null || !st) return;
    haptic();
    const ev = [...st.ev, { p: sel, k, q: st.q, t: Date.now() }];
    setSel(null);
    await write({ ev });
    if (k.endsWith('+')) await sync(ev, st.q);
  };
  const undo = async () => {
    if (!st?.ev.length) return;
    const last = st.ev[st.ev.length - 1];
    if (!confirm(t('Annuler « {a} » ?', { a: `${label(last.k)} · ${who(last.p)}` }))) return;
    const ev = st.ev.slice(0, -1);
    await write({ ev });
    if (last.k.endsWith('+')) await sync(ev, st.q);
  };
  const opp = async (n: number) => { haptic(); if (!st) return; const cur = live ? (side === 'h' ? live.away : live.home) : 0; await sync(st.ev, st.q, Math.max(0, cur + n)); };
  const setQ = async (q: number) => { if (!st) return; await write({ q }); await sync(st.ev, q); };
  const finish = async () => {
    if (!st || !confirm(after ? t('Terminer la feuille ?') : t('Terminer le match et envoyer le score final ?'))) return;
    await write({ status: 'final' }); await sync(st.ev, st.q, undefined, 'final'); s.toast(after ? t('Feuille terminée') : t('Score final envoyé'));
  };
  const who = (p: string) => { if (!p) return t('Équipe'); const r = st?.roster.find((x) => x.k === p); return r ? `#${r.n} ${r.name}` : '?'; };

  // Démarrage : effectif repris du dernier match de l'équipe (teamRosters/{teamId})
  const start = async () => {
    const r = await D.getDoc(D.doc(D.db, 'teamRosters', String(teamId))).catch(() => null);
    const roster = (r?.exists() ? (r.data().roster as RosterPlayer[]) : []) ?? [];
    await write({ roster });
    if (!roster.length) setTab('effectif');
  };

  const box = st ? boxScore(st.ev) : null;
  const ours = st ? points(st.ev) : 0, theirs = official ? official.them : live ? (side === 'h' ? live.away : live.home) : 0;
  return (
    <Screen title={t('Feuille de stats')} back="matchs" right={<a className="btn small ghost" href={`#/stats-saison/${teamId}`}>{t('Saison')}</a>}>
      <div className="card sp stat-score">
        <div style={{ flex: 1, minWidth: 0 }}><div className="ellipsis muted">{us}</div><div className="stat-big">{ours}</div>{official && <div className="muted" style={{ fontSize: 13 }}>{t('Score officiel : {n}', { n: official.us })}{ours !== official.us ? ` · ${t('écart {n}', { n: official.us - ours })}` : ' ✓'}</div>}</div>
        <div className="center muted">{st ? qLabel(st.q) : ''}{st && <div style={{ fontSize: 13 }}>{t('Fautes d’équipe : {n}', { n: teamFouls(st.ev, st.q) })}</div>}</div>
        <div style={{ flex: 1, minWidth: 0, textAlign: 'right' }}><div className="ellipsis muted">{them}</div><div className="stat-big">{theirs}</div></div>
      </div>
      {denied ? <Empty ill="lock" title={t('Feuille tenue par un autre membre')} text={t('Les stats complètes sont visibles du coach et du responsable. Chaque joueur et ses parents verront les siennes à la fin du match.')} /> : st === undefined ? null : !st ? (
        <Empty ill="stats" title={t('Pas encore de feuille pour ce match')} text={after ? t('Match déjà joué : note les stats après coup, par exemple en regardant la vidéo. Le score officiel ne change pas.') : t('Une seule personne tient la feuille, sur une tablette ou un téléphone. Les points notés mettent à jour le score en direct.')}
          action={<button className="btn" onClick={start}>{t('Tenir la feuille de stats')}</button>} />
      ) : (
        <>
          {!keeper && staff && (
            <div className="card sp hstack"><div className="muted" style={{ flex: 1 }}>{t('Feuille tenue par {name}', { name: st.keeperName })}</div>
              <button className="btn small secondary" onClick={() => confirm(t('Reprendre la feuille ? {name} ne pourra plus la modifier.', { name: st.keeperName })) && write({})}>{t('Reprendre')}</button></div>
          )}
          <Tabs value={tab} onChange={setTab} items={[['saisie', 'edit', 'Saisie'], ['fiche', 'stats', 'Fiche'], ['effectif', 'users', 'Effectif']] as const} />
          {tab === 'saisie' && (keeper && st.status === 'live' ? (
            <div className="stat-entry">
              <div className="seg">{[1, 2, 3, 4, 5].map((q) => <button key={q} className={st.q === q ? 'on' : ''} onClick={() => setQ(q)}>{qLabel(q)}</button>)}</div>
              <div className="stat-players">
                {st.roster.map((p) => (
                  <button key={p.k} className={`stat-p${sel === p.k ? ' on' : ''}${fouls(st.ev, p.k) >= 5 ? ' out' : ''}`} onClick={() => setSel(sel === p.k ? null : p.k)}>
                    <b>{p.n}</b><span className="ellipsis">{p.name}</span><small>{box!.by.get(p.k)?.pts ?? 0} pts · {fouls(st.ev, p.k)} f</small>
                  </button>))}
                <button className={`stat-p${sel === '' ? ' on' : ''}`} onClick={() => setSel(sel === '' ? null : '')}><b>⛹</b><span>{t('Équipe')}</span><small>{t('rebond, perte…')}</small></button>
              </div>
              <div className={`stat-actions${sel === null ? ' off' : ''}`}>
                {ACTIONS.map(([k, l, ok]) => <button key={k} className={`stat-a ${ok}`} disabled={sel === null} onClick={() => record(k)}>{t(l)}{ok === 'ok' ? ' ✓' : ok === 'ko' ? ' ✗' : ''}</button>)}
              </div>
              {sel === null && <p className="muted center" style={{ fontSize: 14 }}>{t('Touche un joueur, puis l’action.')}</p>}
              {!after && <div className="card sp">
                <div className="hstack"><b style={{ flex: 1, minWidth: 0 }}>{t('Adversaire')}</b>{[1, 2, 3].map((n) => <button key={n} className="btn small" onClick={() => opp(n)}>+{n}</button>)}<button className="btn small ghost" onClick={() => opp(-1)}>−1</button></div>
              </div>}
              <div className="hstack mt"><button className="stat-a" style={{ flex: 1 }} disabled={!st.ev.length} onClick={undo}>↶ {t('Annuler la dernière action')}</button></div>
              {st.ev.length > 0 && <div className="card sp muted" style={{ fontSize: 14 }}>{[...st.ev].reverse().slice(0, 6).map((e, i) => <div key={i}>{qLabel(e.q)} · {who(e.p)} · {label(e.k)}</div>)}</div>}
              <button className="stat-a mt" onClick={finish}>{after ? t('Terminer la feuille') : t('Fin du match')}</button>
            </div>
          ) : <Fiche st={st} who={who} />)}
          {tab === 'fiche' && <Fiche st={st} who={who} />}
          {tab === 'effectif' && <Roster st={st} keeper={keeper} staff={staff} teamId={teamId} clubSpace={clubSpace} onSave={(roster) => write({ roster })} />}
        </>
      )}
    </Screen>
  );
}

function Fiche({ st, who }: { st: LiveStats; who: (p: string) => string }) {
  const [q, setQ] = useState(0);
  const { by, tot } = boxScore(st.ev, q || undefined);
  const rows = [...st.roster.map((p) => p.k), ''].filter((k) => by.has(k));
  if (!st.ev.length) return <p className="muted center">{t('Aucune action notée pour l’instant.')}</p>;
  const cols: [string, (l: ReturnType<typeof boxScore>['tot']) => string | number][] = [
    ['Pts', (l) => l.pts], ['2 pts', (l) => `${l.m2}/${l.a2}`], ['3 pts', (l) => `${l.m3}/${l.a3}`], ['LF', (l) => `${l.m1}/${l.a1}`],
    ['Reb', (l) => l.ro + l.rd], ['PD', (l) => l.pd], ['Int', (l) => l.in], ['BP', (l) => l.bp], ['Ct', (l) => l.ct], ['F', (l) => l.f],
  ];
  return (
    <>
      <div className="seg">{[0, 1, 2, 3, 4].map((n) => <button key={n} className={q === n ? 'on' : ''} onClick={() => setQ(n)}>{n ? qLabel(n) : t('Match')}</button>)}</div>
      <div className="card sp stat-table-wrap"><table className="stat-table">
        <thead><tr><th>{t('Joueur')}</th>{cols.map(([c]) => <th key={c}>{t(c)}</th>)}</tr></thead>
        <tbody>{rows.map((k) => <tr key={k}><td className="ellipsis">{who(k)}</td>{cols.map(([c, f]) => <td key={c}>{f(by.get(k)!)}</td>)}</tr>)}
          <tr className="tot"><td>{t('Total')}</td>{cols.map(([c, f]) => <td key={c}>{f(tot)}</td>)}</tr></tbody>
      </table></div>
      <p className="muted" style={{ fontSize: 13 }}>{t('Réussite : 2 pts {a} · 3 pts {b} · LF {c}', { a: pct(tot.m2, tot.a2), b: pct(tot.m3, tot.a3), c: pct(tot.m1, tot.a1) })}</p>
    </>
  );
}

function Roster({ st, keeper, staff, teamId, clubSpace, onSave }: { st: LiveStats; keeper: boolean; staff: boolean; teamId: number; clubSpace: A.Space | null; onSave: (r: RosterPlayer[]) => Promise<unknown> }) {
  const s = useSession();
  const [r, setR] = useState<RosterPlayer[]>(st.roster);
  const [n, setN] = useState(''), [name, setName] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const num = useRef<HTMLInputElement>(null);
  useEffect(() => setR(st.roster), [st.roster]);
  const members = useAsync(async () => (staff ? (await D.teamMembersList(teamId)).filter((m) => m.status === 'accepted') : []), [teamId, staff]);
  const save = async (next: RosterPlayer[]) => {
    const sorted = [...next].sort((a, b) => (+a.n || 999) - (+b.n || 999));
    setR(sorted); await onSave(sorted);
    await D.setDoc(D.doc(D.db, 'teamRosters', String(teamId)), { teamId, roster: sorted, updatedAt: D.serverTimestamp() }).catch(() => {});
  };
  const add = () => {
    const nn = n.trim().slice(0, 3), nm = name.trim().slice(0, 30);
    if (!nn && !nm) return;
    save([...r, { k: `p${Date.now().toString(36)}`, n: nn, name: nm }]); setN(''); setName(''); num.current?.focus();
  };
  const toggleUid = (k: string, u: string) => save(r.map((p) => (p.k !== k ? p : { ...p, uids: (p.uids ?? []).includes(u) ? p.uids!.filter((x) => x !== u) : [...(p.uids ?? []), u].slice(0, 6) })));
  // Fiches de l'Espace Club créées pour les joueurs qui n'en ont pas (coach / admin du club)
  const createCards = async () => {
    if (!clubSpace) return;
    const next = [...r];
    for (const p of next) if (!p.pid && p.name) { const c = await A.addPlayer(clubSpace.club_id, String(teamId), p.name, ''); p.pid = c.id; }
    await save(next); s.toast(t('Fiches créées dans l’Espace Club'));
  };
  const used = (k: string) => st.ev.some((e) => e.p === k);
  const mname = (u: string) => { const m = members.data?.find((x) => x.uid === u); return m ? `${m.displayName ?? '?'}${m.child ? ` (${m.child})` : ''}` : '…'; };
  return (
    <>
      <p className="muted" style={{ fontSize: 14 }}>{t('Numéro et prénom suffisent. L’effectif est gardé pour les prochains matchs de l’équipe.')}{staff ? ` ${t('Relie chaque joueur à son compte ou à celui de ses parents : ils verront ses stats, et seulement les siennes.')}` : ''}</p>
      {r.map((p) => <div key={p.k} className="card sp">
        <div className="hstack"><b style={{ width: 40 }}>#{p.n}</b><span style={{ flex: 1, minWidth: 0 }}>{p.name}{p.pid ? ' · ' + t('fiche club') : ''}</span>
          {staff && <button className="btn small ghost" onClick={() => setLink(link === p.k ? null : p.k)}>{t('Relier')}{p.uids?.length ? ` (${p.uids.length})` : ''}</button>}
          {keeper && !used(p.k) && <button className="btn small ghost" onClick={() => save(r.filter((x) => x.k !== p.k))} aria-label={t('Retirer')}><Ico n="close" /></button>}</div>
        {p.uids?.length && link !== p.k ? <div className="muted" style={{ fontSize: 13 }}>{p.uids.map(mname).join(', ')}</div> : null}
        {link === p.k && <div className="chips wrap mt">{(members.data ?? []).map((m) => <button key={m.uid} className={`chip${(p.uids ?? []).includes(m.uid) ? ' on' : ''}`} onClick={() => toggleUid(p.k, m.uid)}>{m.displayName ?? '?'}{m.child ? ` (${m.child})` : ''}</button>)}
          {!members.data?.length && <span className="muted">{t('Aucun membre accepté dans l’équipe.')}</span>}</div>}
      </div>)}
      {keeper && <div className="hstack mt">
        <input ref={num} className="field" style={{ width: 70 }} inputMode="numeric" placeholder="N°" aria-label={t('Numéro')} value={n} onChange={(e) => setN(e.target.value)} />
        <input className="field" style={{ flex: 1 }} placeholder={t('Prénom')} aria-label={t('Prénom')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn small" onClick={add}><Ico n="plus" /></button></div>}
      {clubSpace && keeper && r.some((p) => !p.pid) && <button className="btn secondary mt" onClick={createCards}>{t('Créer les fiches joueurs dans l’Espace Club')}</button>}
    </>
  );
}

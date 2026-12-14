// Feuille de stats (tablette) : une personne tient la feuille de son équipe ; en direct, les points alimentent le score en direct.
// Feuille complète : responsable, coach (Espace Club), super admin et la personne qui la tient. Chaque joueur / parent : ses lignes
// (statLines), publiées à la fin. Adversaire : paniers, tirs ratés, rebonds et pertes (oev), pour le +/- et les stats face à l'adversaire.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { haptic, store } from '../lib/util';
import { loadSerie, isPlayed, teamIndex, type Game } from '../lib/data';
import { Screen, Empty, Tabs, Sheet as Modal, useAsync } from '../ui/kit';
import { api, ensureMediaCookie, mediaUrl } from '../lib/api';
import { autoLink } from '../club/teamStats';
import { cleanTeams, pickTeam, mergeRoster, rowPoints, rowOk, rowEvents, replacedKinds, type ImportTeam, type ImportRow } from '../../../shared/statsImport';
import { toPayload, ACCEPT, FileError } from '../lib/fileText';
import { Ico, type IconName } from '../ui/icons';
import { MatchVisual } from './MatchVisual';
import { FeatChips } from '../club/Feats';
import { CheckList } from '../club/ImportChecks';
import { t } from '../lib/i18n';
import { useLive, pushScore } from './Live';
import { useClubRoles } from '../club/roles';
import * as A from '../club/api';
import { statsSource } from '../lib/statsButton';
import { PreviewError } from '../lib/preview';
import { loadGameVideos } from '../lib/matchVideos';
import { type Kind, type Line, type LiveStats, type RosterPlayer, type StatEvent, type StatLine, type PointValues, type PeriodMode, box, points, pointValues, periodMode, periodResult, fouls, teamFouls, pct, shotsKnown, noAttempts, reb, minutes, onCourt, running, efficiency, courtStats, oppLine, oppReboundKind, type OppKind } from '../lib/stats';

const ACTIONS: [Kind, string, string][] = [
  ['2+', '2 pts', 'ok'], ['2-', '2 pts', 'ko'], ['3+', '3 pts', 'ok'], ['3-', '3 pts', 'ko'], ['1+', 'LF', 'ok'], ['1-', 'LF', 'ko'],
  ['ro', 'Rebond off.', ''], ['rd', 'Rebond déf.', ''], ['pd', 'Passe déc.', ''], ['in', 'Interception', ''], ['bp', 'Balle perdue', ''], ['ct', 'Contre', ''], ['f', 'Faute', ''], ['fp', 'Faute provoquée', ''],
];
const label = (k: Kind) => { const a = ACTIONS.find((x) => x[0] === k) ?? (['r', 'Rebond', ''] as const); return `${t(a[1])}${a[2] === 'ok' ? ' ✓' : a[2] === 'ko' ? ' ✗' : ''}`; };
/** Actions de l'adversaire : paniers (score) et le reste (+/-, rebonds disputés, possessions adverses) ; rebond : offensif ou défensif d'après le dernier tir raté */
const OPP_MADE: OppKind[] = ['2+', '3+', '1+'];
const OPP_MORE: [OppKind | 'reb', string][] = [['2-', '2 pts ✗'], ['3-', '3 pts ✗'], ['1-', 'LF ✗'], ['reb', 'Rebond'], ['bp', 'Balle perdue']];
const oppName = (k: OppKind) => ({ '2+': '2 pts ✓', '2-': '2 pts ✗', '3+': '3 pts ✓', '3-': '3 pts ✗', '1+': 'LF ✓', '1-': 'LF ✗', ro: 'Rebond off.', rd: 'Rebond déf.', bp: 'Balle perdue' } as Record<OppKind, string>)[k].replace(/^(.*?)( [✓✗])?$/, (_m, a: string, b?: string) => t(a) + (b ?? ''));
/** Concours AWBB (U9-U10) : points de période gagnés */
const CONTEST = [{ c: 3, label: 'Gagné' }, { c: 2, label: 'Nul' }, { c: 1, label: 'Perdu' }];
/** pm : U9-U10 en résultat par période (AWBB : 8 périodes P1-P8 ; Flandre : quarts-temps) */
const qLabel = (q: number, pm?: PeriodMode | null) => (pm?.n === 8 ? `P${q}` : q <= 4 || pm ? `Q${q}` : `${t('Prol.')} ${q - 4}`);

/** Accès à la feuille d'une équipe : membre accepté, coach / admin de l'Espace Club, super admin. staff = voit tout et peut reprendre. */
export function useStatAccess(teams: number[]) {
  const s = useSession(), roles = useClubRoles();
  const m = s.memberships.find((x) => x.status === 'accepted' && teams.includes(x.teamId));
  const sp = roles?.spaces.find((x) => (x.role === 'coach' || x.role === 'club_admin') && teams.some((tm) => (x.team_ids ?? []).includes(String(tm))));
  const teamId = m?.teamId ?? (sp ? teams.find((tm) => (sp.team_ids ?? []).includes(String(tm))) : undefined) ?? (s.isAdmin ? teams[0] : undefined);
  const staff = s.isAdmin || m?.role === 'responsable' || !!sp;
  return { ready: !!roles || !s.user, teamId, staff, clubSpace: sp ?? null };
}

/** Feuille ouverte depuis l'Espace Club : elle s'affiche dans l'Espace Club (sa barre, sa navigation), pas dans BeHoop */
const InClub = createContext(false);
function Frame({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const club = useContext(InClub);
  useEffect(() => { if (club) document.title = `${t('Feuille de stats')} · ${t('Espace Club')}`; }, [club]);
  if (!club) return <Screen title={t('Feuille de stats')} back="matchs" right={right}>{children}</Screen>;
  return <><div className="hstack" style={{ alignItems: 'center' }}><h1 className="large-title" style={{ flex: 1, minWidth: 0 }}>{t('Feuille de stats')}</h1>{right}</div>{children}</>;
}

export function StatSheet({ serie, id, club = false, hl }: { serie: number; id: number; club?: boolean; /** fiche du joueur à mettre en avant (venu de sa fiche) */ hl?: string }) {
  return <InClub.Provider value={club}><StatSheetIn serie={serie} id={id} hl={hl} /></InClub.Provider>;
}

function StatSheetIn({ serie, id, hl }: { serie: number; id: number; hl?: string }) {
  // serie 0 : match amical / de tournoi ajouté dans l'Agenda de l'Espace Club (extraGames)
  const d = useAsync(async () => {
    if (serie !== 0) return (await loadSerie(serie)).games.find((x) => x.id === id) ?? null;
    const x = await A.extraGameByGid(id); if (!x) return null;
    const tm = (await teamIndex()).get(Number(x.team_id))?.team;
    return A.extraAsGame(x, tm ? (tm.name || tm.cat) : t('Nous'));
  }, [serie, id]);
  const g = d.data ?? null;
  const acc = useStatAccess(g ? [g.h, g.a] : []);
  if ((!d.data && !d.error) || !acc.ready) return <Frame><div className="muted center">{t('Chargement…')}</div></Frame>;
  if (!g) return <Frame><Empty ill="ball" title={t('Match introuvable')} /></Frame>;
  if (!statsSource(g.id) && !A.isExtraId(g.id)) return <Frame><Empty ill="stats" title={t('Pas de feuille de stats pour ce match')} text={t('La feuille de stats est prévue pour les matchs des championnats belges (AWBB, Basketbal Vlaanderen) de tes équipes.')} /></Frame>;
  if (!acc.teamId) return <Frame><Empty ill="lock" title={t('Réservé à l’équipe')} text={t('La feuille de stats est tenue par un membre de l’équipe. Les stats complètes sont visibles du coach ; chaque joueur et ses parents voient les siennes.')} /></Frame>;
  return <Sheet hl={hl} g={g} teamId={acc.teamId} staff={acc.staff} clubSpace={acc.clubSpace} />;
}

function Sheet({ g, teamId, staff, clubSpace, hl }: { g: Game; teamId: number; staff: boolean; clubSpace: A.Space | null; hl?: string }) {
  const s = useSession();
  const inClub = useContext(InClub);
  const side: 'h' | 'a' = g.h === teamId ? 'h' : 'a';
  const extra = A.isExtraId(g.id); // amical / tournoi : pas de score en direct public, stats séparées du championnat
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
  const [subMode, setSubMode] = useState(false);
  const [imp, setImp] = useState(false);
  const [fix, setFix] = useState(false);
  const uid = s.user?.uid ?? '', name = s.profile?.displayName ?? '';
  const keeper = !!st && st.keeper === uid;
  // Valeur des paniers selon le règlement de la catégorie (minibasket : tout panier à 2 en Flandre, lancer franc à 2 en 4c4 AWBB)
  const pvq = useAsync(async () => { const cat = (await teamIndex()).get(teamId)?.team.cat; return { pv: pointValues(cat, teamId), pm: periodMode(cat, teamId) }; }, [teamId]);
  const pv: PointValues | undefined = pvq.data?.pv ?? st?.pv ?? undefined;
  const pm: PeriodMode | undefined = pvq.data?.pm ?? st?.pm ?? undefined;

  const write = async (next: Partial<LiveStats>) => {
    const base: LiveStats = st ?? { gameId: g.id, teamId, roster: [], ev: [], q: 1, keeper: uid, keeperName: name, status: 'live' };
    const doc = { ...base, ...next, keeper: uid, keeperName: name, date: g.d, opp: them, serie: g.s, ...(extra ? { friendly: true } : {}), ...(pv ? { pv } : {}), ...(pm ? { pm } : {}), updatedAt: D.serverTimestamp() };
    try { await D.setDoc(ref, doc); } catch (e) { if (!(e instanceof PreviewError)) s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.')); throw new Error('stats'); }
    if (doc.status === 'final' && (next.ev || next.roster || next.status)) await publish(doc).catch(() => s.toast(t('Lignes des joueurs non publiées : réessaie « Terminer la feuille ».')));
    return doc;
  };
  // Fin de feuille : une ligne par joueur, lisible par lui / ses parents (comptes reliés dans l'effectif)
  const publish = async (doc: LiveStats) => {
    const { by } = box(doc), mins = minutes(doc), court = courtStats(doc);
    for (const p of doc.roster) {
      const raw = by.get(p.k); if (!raw) continue;
      const line = shotsKnown(doc) ? raw : noAttempts(raw);
      const l: StatLine = { gameId: g.id, teamId, k: p.k, n: p.n, name: p.name, uids: (p.uids ?? []).slice(0, 6), line, date: g.d, opp: them, serie: g.s, ...(p.pid ? { pid: p.pid } : {}), ...(mins?.has(p.k) ? { min: mins.get(p.k)! } : {}), ...(extra ? { friendly: true } : {}), ...(court ? { court: court.get(p.k) ?? { pm: 0, pts: 0, opts: 0, ro: 0, rd: 0, oro: 0, ord: 0 } } : {}) };
      await D.setDoc(D.doc(D.db, 'statLines', `${g.id}_${teamId}_${p.k}`), l);
    }
    // Chaque nom de la feuille rejoint la fiche du joueur dans l'Espace Club (créée si besoin) : tout arrive chez le coach
    void autoLink(teamId);
  };
  // Score en direct : nos points = somme de la feuille ; ceux de l'adversaire = boutons +1/+2/+3
  const sync = async (ev: StatEvent[], q: number, opp?: number, status: 'live' | 'final' = 'live', per?: { oq?: number[]; contest?: number }) => {
    if (after || extra) return; // match déjà joué : le score officiel fait foi ; amical : pas de score en direct public
    // U9-U10 : le score affiché est celui des périodes (3 / 2 / 1), comme au marquoir officiel
    if (pm && st) { const r = periodResult({ ev, pv, oq: per?.oq ?? st.oq, contest: per?.contest ?? st.contest }, pm, q); await pushScore(g, g.hn, g.an, live, { home: side === 'h' ? r.us : r.them, away: side === 'h' ? r.them : r.us, quarter: Math.min(q, 4), status }, uid, name); return; }
    const ours = points(ev, pv), theirs = opp ?? (live ? (side === 'h' ? live.away : live.home) : 0);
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
  // Corriger une action plus ancienne (joueur, action, quart-temps) ou la supprimer ; l'action est retrouvée par son heure
  const correct = async (old: StatEvent, next: StatEvent | null) => {
    if (!st) return false;
    const i = st.ev.findIndex((e) => e.t === old.t && e.p === old.p && e.k === old.k && e.q === old.q);
    if (i < 0) { s.toast(t('Cette action a changé entre-temps : rouvre la liste.')); return false; }
    const ev = next ? st.ev.map((e, j) => (j === i ? next : e)) : st.ev.filter((_, j) => j !== i);
    await write({ ev });
    if (old.k.endsWith('+') || next?.k.endsWith('+')) await sync(ev, st.q);
    s.toast(next ? t('Action corrigée.') : t('Action supprimée.'));
    return true;
  };
  // U9-U10 : points de l'adversaire de la période en cours, et concours (AWBB)
  const oppQ = async (n: number) => { haptic(); if (!st || !pm) return; const oq = Array.from({ length: pm.n }, (_, i) => st.oq?.[i] ?? 0); oq[st.q - 1] = Math.max(0, oq[st.q - 1] + n); await write({ oq }); await sync(st.ev, st.q, undefined, 'live', { oq }); };
  const setContest = async (c: number) => { if (!st) return; haptic(); const contest = st.contest === c ? 0 : c; await write({ contest }); await sync(st.ev, st.q, undefined, 'live', { contest }); };
  // Adversaire : chaque action est notée avec son heure (+/- de nos joueurs sur le terrain) ; ses paniers mettent aussi à jour le score en direct
  const oppPts = (k: OppKind) => (k === '2+' ? 2 : k === '3+' ? pv?.three ?? 3 : k === '1+' ? pv?.ft ?? 1 : 0);
  const oppRecord = async (k: OppKind | 'reb') => {
    haptic(); if (!st) return;
    const kk: OppKind = k === 'reb' ? oppReboundKind(st.ev, st.oev ?? []) : k;
    await write({ oev: [...(st.oev ?? []), { k: kk, q: st.q, t: Date.now() }].slice(-1200) });
    const n = oppPts(kk); if (n) { const cur = live ? (side === 'h' ? live.away : live.home) : 0; await sync(st.ev, st.q, cur + n); }
  };
  const oppUndo = async () => {
    const last = st?.oev?.[st.oev.length - 1]; if (!st || !last) return;
    if (!confirm(t('Annuler « {a} » ?', { a: `${t('Adversaire')} · ${oppName(last.k)}` }))) return;
    await write({ oev: st.oev!.slice(0, -1) });
    const n = oppPts(last.k); if (n) { const cur = live ? (side === 'h' ? live.away : live.home) : 0; await sync(st.ev, st.q, Math.max(0, cur - n)); }
  };
  // Changer de quart-temps arrête le chrono du quart-temps en cours (le suivant démarre avec « Début »)
  const setQ = async (q: number) => { if (!st) return; const r = running(st.qt); await write({ q, ...(r && r !== q ? { qt: [...(st.qt ?? []), { q: r, t: Date.now(), end: true }] } : {}) }); await sync(st.ev, q); };
  // Temps de jeu : entrées / sorties et début / fin des quarts-temps (shared/minutes.ts)
  const toggleCourt = async (k: string) => { if (!st) return; haptic(); const on = !onCourt(st.sub).has(k); await write({ sub: [...(st.sub ?? []), { p: k, on, t: Date.now() }].slice(-600) }); };
  const clock = async (end: boolean) => { if (!st) return; haptic(); await write({ qt: [...(st.qt ?? []), end ? { q: running(st.qt), t: Date.now(), end: true } : { q: st.q, t: Date.now() }].slice(-40) }); };
  const finish = async () => {
    if (!st || !confirm(after ? t('Terminer la feuille ?') : t('Terminer le match et envoyer le score final ?'))) return;
    await write({ status: 'final', ...(running(st.qt) ? { qt: [...(st.qt ?? []), { q: running(st.qt), t: Date.now(), end: true }] } : {}) }); await sync(st.ev, st.q, undefined, 'final'); s.toast(after ? t('Feuille terminée') : t('Score final envoyé'));
  };
  // Feuille terminée (ou importée) : on la rouvre pour corriger ; « Terminer la feuille » republie les lignes des joueurs
  const editing = !!st && st.status === 'live' && keeper;
  const view = tab === 'saisie' && !editing ? 'fiche' : tab;
  const reopen = async () => {
    if (!st) return;
    if (!keeper && !confirm(t('Reprendre la feuille ? {name} ne pourra plus la modifier.', { name: st.keeperName }))) return;
    await write({ status: 'live' }).then(() => setTab('saisie')).catch(() => {});
  };
  const who = (p: string) => { if (!p) return t('Équipe'); const r = st?.roster.find((x) => x.k === p); return r ? `#${r.n} ${r.name}` : '?'; };

  // Démarrage : effectif repris du dernier match de l'équipe (teamRosters/{teamId})
  const start = async () => {
    const r = await D.getDoc(D.doc(D.db, 'teamRosters', String(teamId))).catch(() => null);
    const roster = (r?.exists() ? (r.data().roster as RosterPlayer[]) : []) ?? [];
    await write({ roster });
    if (!roster.length) setTab('effectif');
  };
  // Import de la feuille officielle : la feuille de stats est créée d'abord (c'est elle qui autorise la lecture de la photo)
  const openImport = async () => { if (!st) { const r = await D.getDoc(D.doc(D.db, 'teamRosters', String(teamId))).catch(() => null); await write({ roster: (r?.exists() ? (r.data().roster as RosterPlayer[]) : []) ?? [] }); } setImp(true); };

  // Scores par quart-temps (match joué) : feuille importée, sinon la vidéo du match (scores saisis pour le montage)
  const vq = useAsync(async () => {
    if (!after || !uid) return null;
    const v = (await loadGameVideos([g.id], { uid, isAdmin: s.isAdmin, teams: s.privateTeams })).get(g.id);
    if (!v) return null;
    const doc = (await D.getDoc(D.doc(D.db, 'matchVideos', v.id)).catch(() => null))?.data();
    const set = doc?.settings as { home?: { awbbTeamId?: number }; scores?: { home: number; away: number }[] } | undefined;
    const hls = doc?.hls as { masterKey?: string; duration?: number; chapters?: { title?: string; start?: number }[] } | undefined;
    const video = hls?.masterKey ? { id: v.id, masterKey: hls.masterKey, chapters: (Array.isArray(hls.chapters) ? hls.chapters : []).filter((c) => typeof c?.start === 'number' && /^(Q\d|Prol)/.test(c.title ?? '')).map((c) => ({ title: c.title!, start: c.start! })) } : null;
    const cum = (set?.scores ?? []).map((x) => [Number(x?.home), Number(x?.away)] as [number, number]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    if (!cum.length) return { q: null, video };
    const last = cum[cum.length - 1];
    // Côté de l'équipe locale du montage : identifiant AWBB, sinon le score final
    const swap = set?.home?.awbbTeamId ? set.home.awbbTeamId !== g.h : last[0] === g.as && last[1] === g.hs && g.hs !== g.as;
    const per = cum.map(([h, a], i) => (swap ? [a, h] : [h, a]).map((x, k) => x - (i ? (swap ? [cum[i - 1][1], cum[i - 1][0]] : cum[i - 1])[k] : 0)));
    const home = per.map((x) => x[0]), away = per.map((x) => x[1]);
    return { q: side === 'h' ? { us: home, them: away } : { us: away, them: home }, video };
  }, [g.id, after, uid]);
  const video = vq.data?.video ?? null;
  const quarters = st?.quarters && (st.quarters.us.length || st.quarters.them.length) ? { ...st.quarters, src: t('feuille importée') } : vq.data?.q ? { ...vq.data.q, src: t('vidéo du match') } : null;
  const bx = st ? box({ ev: st.ev, pv }) : null;
  const court = onCourt(st?.sub), mins = st ? minutes(st) : null;
  const per = st && pm ? periodResult({ ev: st.ev, pv, oq: st.oq, contest: st.contest }, pm, st.status === 'final' ? pm.n : st.q) : null;
  const ours = per ? per.us : st ? points(st.ev, pv) : 0, theirs = official ? official.them : per ? per.them : live ? (side === 'h' ? live.away : live.home) : 0;
  return (
    <Frame right={inClub ? <a className="btn small ghost" href={`#/espace/equipe/${teamId}`} onClick={() => { try { sessionStorage.setItem('espace-equipe-onglet', 'stats'); } catch { /* */ } }}>{t('Saison')}</a> : <a className="btn small ghost" href={`#/stats-saison/${teamId}`}>{t('Saison')}</a>}>
      {video && <MatchVideoInline v={video} />}
      {official ? <div className="card sp">
        {/* Match joué : score officiel des deux équipes, quarts-temps, et où en est la feuille par rapport au score */}
        <div className="stat-score">
          <div style={{ flex: 1, minWidth: 0 }}><div className="ellipsis muted">{us}</div><div className="stat-big">{official.us}</div></div>
          <div className="center muted" style={{ fontSize: 13 }}>{t('Score final')}</div>
          <div style={{ flex: 1, minWidth: 0, textAlign: 'right' }}><div className="ellipsis muted">{them}</div><div className="stat-big">{official.them}</div></div>
        </div>
        {quarters && <QuarterTable q={quarters} us={us} them={them} />}
        {per && per.rows.length > 0 && <PeriodTable per={per} pm={pm!} us={us} them={them} contest={st?.contest} />}
        {st && <div className="muted" style={{ fontSize: 13, marginTop: 6, color: ours === official.us ? '#1f9d55' : undefined }}>
          {ours === official.us ? t('Feuille de stats : {n} pts ✓ complète', { n: ours }) : ours < official.us ? t('Feuille de stats : {n} pts noté(s) sur {o} (il manque {d} pts)', { n: ours, o: official.us, d: official.us - ours }) : t('Feuille de stats : {n} pts noté(s), {d} de plus que le score officiel ({o}) : vérifie', { n: ours, o: official.us, d: ours - official.us })}</div>}
      </div> : <div className="card sp stat-score">
        <div style={{ flex: 1, minWidth: 0 }}><div className="ellipsis muted">{us}</div><div className="stat-big">{ours}</div></div>
        <div className="center muted">{st ? qLabel(st.q, pm) : ''}{st && !pm && <div style={{ fontSize: 13 }}>{t('Fautes d’équipe : {n}', { n: teamFouls(st.ev, st.q) })}</div>}
          {st && pm && <div style={{ fontSize: 13 }}>{t('Points de période')}<br />{t('Paniers {q} : {a} – {b}', { q: qLabel(st.q, pm), a: points(st.ev.filter((e) => e.q === st.q), pv), b: st.oq?.[st.q - 1] ?? 0 })}</div>}</div>
        <div style={{ flex: 1, minWidth: 0, textAlign: 'right' }}><div className="ellipsis muted">{them}</div><div className="stat-big">{theirs}</div></div>
      </div>}
      {!official && per && per.rows.length > 0 && <div className="card sp"><PeriodTable per={per} pm={pm!} us={us} them={them} contest={st?.contest} /></div>}
      {denied ? <Empty ill="lock" title={t('Feuille tenue par un autre membre')} text={t('Les stats complètes sont visibles du coach et du responsable. Chaque joueur et ses parents verront les siennes à la fin du match.')} /> : st === undefined ? null : !st ? (
        <Empty ill="stats" title={t('Pas encore de feuille pour ce match')} text={after ? t('Match déjà joué : note les stats après coup, par exemple en regardant la vidéo. Le score officiel ne change pas.') : t('Une seule personne tient la feuille, sur une tablette ou un téléphone. Les points notés mettent à jour le score en direct.')}
          action={<div style={{ display: 'grid', gap: 8 }}><button className="btn" onClick={start}>{t('Tenir la feuille de stats')}</button>
            {after && <button className="btn secondary" onClick={openImport}><Ico n="folder" />{t('Importer une feuille de match ou de stats')}</button>}
            {after && <div className="muted" style={{ fontSize: 13 }}>{t('Photo, PDF, Excel, CSV, Word…')}</div>}</div>} />
      ) : (
        <>
          {!keeper && staff && st.status === 'live' && (
            <div className="card sp hstack"><div className="muted" style={{ flex: 1 }}>{t('Feuille tenue par {name}', { name: st.keeperName })}</div>
              <button className="btn small secondary" onClick={() => confirm(t('Reprendre la feuille ? {name} ne pourra plus la modifier.', { name: st.keeperName })) && write({})}>{t('Reprendre')}</button></div>
          )}
          {/* Saisie (noter les actions) : seulement sur une feuille en cours, pour celui qui la tient. Feuille terminée : Fiche + « Modifier la feuille ». */}
          <Tabs value={view} onChange={setTab} items={(editing ? [['saisie', 'edit', 'Saisie'], ['fiche', 'stats', 'Fiche'], ['effectif', 'users', 'Effectif']] : [['fiche', 'stats', 'Fiche'], ['effectif', 'users', 'Effectif']]) as [typeof tab, IconName, string][]} />
          {view === 'fiche' && st.status === 'final' && (keeper || staff) && <div className="card sp hstack"><div className="muted" style={{ flex: 1 }}>{t('Feuille terminée.')}</div>
            <button className="btn small secondary" onClick={reopen}><Ico n="edit" />{t('Modifier la feuille')}</button></div>}
          {view === 'saisie' && (
            <div className="stat-entry">
              {after && <button className="btn secondary" onClick={() => setImp(true)}><Ico n="folder" />{st.imported ? t('Importer à nouveau une feuille') : t('Pré-remplir avec une feuille (photo, PDF, Excel…)')}</button>}
              {st.imported && <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t('Stats reprises d’une feuille importée (quart-temps inconnu). Tu peux compléter ce qui manque en regardant la vidéo.')}</p>}
              <div className="seg">{(pm ? Array.from({ length: pm.n }, (_, i) => i + 1) : [1, 2, 3, 4, 5]).map((q) => <button key={q} className={st.q === q ? 'on' : ''} onClick={() => setQ(q)}>{qLabel(q, pm)}</button>)}</div>
              <PlayTime st={st} subMode={subMode} onSubs={() => { setSubMode(!subMode); setSel(null); }} onClock={clock} onLen={(qlen) => write({ qlen })} />
              <div className={`stat-players${subMode ? ' subs' : ''}`}>
                {(court.size || subMode ? [...st.roster].sort((a, b) => Number(court.has(b.k)) - Number(court.has(a.k))) : st.roster).map((p) => (
                  <button key={p.k} className={`stat-p${sel === p.k ? ' on' : ''}${court.has(p.k) ? ' court' : ''}${fouls(st.ev, p.k) >= 5 ? ' out' : ''}`} aria-pressed={subMode ? court.has(p.k) : undefined}
                    onClick={() => (subMode ? toggleCourt(p.k) : setSel(sel === p.k ? null : p.k))}>
                    <b>{p.n}</b><span className="ellipsis">{p.name}</span><small>{bx!.by.get(p.k)?.pts ?? 0} pts · {fouls(st.ev, p.k)} f{mins?.has(p.k) ? ` · ${mins.get(p.k)}′` : ''}</small>
                  </button>))}
                {!subMode && <button className={`stat-p${sel === '' ? ' on' : ''}`} onClick={() => setSel(sel === '' ? null : '')}><b>⛹</b><span>{t('Équipe')}</span><small>{t('rebond, perte…')}</small></button>}
              </div>
              {!subMode && <div className={`stat-actions${sel === null ? ' off' : ''}`}>
                {ACTIONS.filter(([k]) => !(pv?.three && (k === '3+' || k === '3-'))).map(([k, l, ok]) => <button key={k} className={`stat-a ${ok}`} disabled={sel === null} onClick={() => record(k)}>{t(l)}{ok === 'ok' ? ' ✓' : ok === 'ko' ? ' ✗' : ''}</button>)}
              </div>}
              {sel === null && !subMode && <p className="muted center" style={{ fontSize: 14 }}>{t('Touche un joueur, puis l’action.')}</p>}
              {pm && <div className="card sp">
                <div className="hstack"><b style={{ flex: 1, minWidth: 0 }}>{t('Adversaire ({q})', { q: qLabel(st.q, pm) })}</b>{[1, 2].map((n) => <button key={n} className="btn small" onClick={() => oppQ(n)}>+{n}</button>)}<button className="btn small ghost" onClick={() => oppQ(-1)}>−1</button></div>
                {pm.contest && <div className="hstack mt"><span style={{ flex: 1, minWidth: 0 }}>{t('Concours')}</span>{CONTEST.map(({ c, label: l }) => <button key={c} className={`btn small${st.contest === c ? '' : ' ghost'}`} onClick={() => setContest(c)}>{t(l)}</button>)}</div>}
              </div>}
              {!pm && <div className="card sp stat-opp">
                <div className="hstack"><b style={{ flex: 1, minWidth: 0 }}>{t('Adversaire')}</b>
                  {OPP_MADE.filter((k) => !(pv?.three && k === '3+')).map((k) => <button key={k} className="btn small" onClick={() => oppRecord(k)}>+{oppPts(k)}{k === '1+' ? ` ${t('LF')}` : ''}</button>)}</div>
                <div className="stat-opp-more">{OPP_MORE.filter(([k]) => !(pv?.three && k === '3-')).map(([k, l]) => <button key={k} className="btn small ghost" onClick={() => oppRecord(k)}>{t(l)}</button>)}
                  <button className="btn small ghost" disabled={!st.oev?.length} onClick={oppUndo} aria-label={t('Annuler la dernière action de l’adversaire')}>↶</button></div>
                <small className="muted">{st.oev?.length ? t('Dernière : {a}', { a: oppName(st.oev[st.oev.length - 1].k) }) : t('Ses tirs ratés, rebonds et pertes donnent le +/- des joueurs (avec les entrées / sorties) et les stats face à l’adversaire.')}</small>
              </div>}
              <div className="hstack mt"><button className="stat-a" style={{ flex: 1 }} disabled={!st.ev.length} onClick={undo}>↶ {t('Annuler la dernière action')}</button></div>
              {st.ev.length > 0 && <div className="card sp muted" style={{ fontSize: 14 }}>{[...st.ev].reverse().slice(0, 6).map((e, i) => <div key={i}>{qLabel(e.q, pm)} · {who(e.p)} · {label(e.k)}</div>)}
                <button className="btn small ghost mt" onClick={() => setFix(true)}><Ico n="edit" />{t('Corriger une action plus ancienne')}</button></div>}
              <button className="stat-a mt" onClick={finish}>{after ? t('Terminer la feuille') : t('Fin du match')}</button>
            </div>
          )}
          {view === 'fiche' && <Fiche st={st} who={who} staff={staff} hl={hl} />}
          {view === 'effectif' && <Roster st={st} keeper={keeper} staff={staff} teamId={teamId} clubSpace={clubSpace} onSave={(roster) => write({ roster })} />}
        </>
      )}
      {fix && st && <FixActions st={st} who={who} onClose={() => setFix(false)} onSave={correct} />}
      {imp && st && <ImportOfficial st={st} us={us} them={them} official={official} gameId={g.id} teamId={teamId}
        onClose={() => setImp(false)} onSave={async (next) => { await write(next); setImp(false); setTab('fiche'); s.toast(t('Feuille pré-remplie')); }} />}
    </Frame>
  );
}

/** Corriger une action déjà notée : liste complète (filtrable par joueur), puis changement ou suppression,
 *  toujours avec un écran de confirmation « avant → après » pour ne rien changer par erreur. */
function FixActions({ st, who, onClose, onSave }: { st: LiveStats; who: (p: string) => string; onClose: () => void; onSave: (old: StatEvent, next: StatEvent | null) => Promise<boolean> }) {
  const [only, setOnly] = useState<string | null>(null);
  const [cur, setCur] = useState<StatEvent | null>(null);
  const [draft, setDraft] = useState<StatEvent | null>(null);
  const [ask, setAsk] = useState<'edit' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const list = [...st.ev].reverse().filter((e) => only === null || e.p === only);
  // Feuille importée : quart-temps inconnu (0)
  const qName = (q: number) => (q === 0 ? t('Quart-temps inconnu') : qLabel(q));
  const desc = (e: StatEvent) => `${qName(e.q)} · ${who(e.p)} · ${label(e.k)}`;
  const same = !!cur && !!draft && cur.p === draft.p && cur.k === draft.k && cur.q === draft.q;
  const go = async () => {
    if (!cur) return;
    setBusy(true);
    try { if (await onSave(cur, ask === 'delete' ? null : draft)) { setCur(null); setDraft(null); setAsk(null); } } catch { /* message déjà affiché */ } finally { setBusy(false); }
  };
  return (
    <Modal title={t('Corriger une action')} onClose={onClose}>
      <div className="form">
        {!cur ? <>
          <div className="chips wrap"><button className={`chip${only === null ? ' on' : ''}`} onClick={() => setOnly(null)}>{t('Tous')}</button>
            {st.roster.map((p) => <button key={p.k} className={`chip${only === p.k ? ' on' : ''}`} onClick={() => setOnly(p.k)}>#{p.n} {p.name}</button>)}
            <button className={`chip${only === '' ? ' on' : ''}`} onClick={() => setOnly('')}>{t('Équipe')}</button></div>
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t('De la plus récente à la plus ancienne. Touche l’action à corriger.')}</p>
          <div className="group">{list.map((e, i) => <button key={`${e.t}_${i}`} className="row" onClick={() => { setCur(e); setDraft(e); setAsk(null); }}>
            <span className="grow">{desc(e)}</span><Ico n="edit" /></button>)}
            {!list.length && <div className="row muted">{t('Aucune action.')}</div>}</div>
        </> : !ask ? <>
          <div className="card sp"><small className="muted">{t('Action notée')}</small><div><b>{desc(cur)}</b></div></div>
          <label className="lbl">{t('Joueur')}<select className="field" value={draft!.p} onChange={(e) => setDraft({ ...draft!, p: e.target.value })}>
            {st.roster.map((p) => <option key={p.k} value={p.k}>#{p.n} {p.name}</option>)}<option value="">{t('Équipe')}</option></select></label>
          <label className="lbl">{t('Action')}<select className="field" value={draft!.k} onChange={(e) => setDraft({ ...draft!, k: e.target.value as Kind })}>
            {ACTIONS.map(([k]) => <option key={k} value={k}>{label(k)}</option>)}{cur.k === 'r' && <option value="r">{label('r')}</option>}</select></label>
          <label className="lbl">{t('Quart-temps')}<select className="field" value={draft!.q} onChange={(e) => setDraft({ ...draft!, q: Number(e.target.value) })}>
            {[...(cur.q === 0 ? [0] : []), 1, 2, 3, 4, 5, 6].map((q) => <option key={q} value={q}>{qName(q)}</option>)}</select></label>
          <button className="btn volt" disabled={same} onClick={() => setAsk('edit')}>{t('Corriger…')}</button>
          <button className="btn danger" onClick={() => setAsk('delete')}>{t('Supprimer cette action…')}</button>
          <button className="btn ghost" onClick={() => { setCur(null); setDraft(null); }}>{t('Retour à la liste')}</button>
        </> : <>
          {/* Sécurité : on montre exactement ce qui va changer, il faut confirmer */}
          <div className="card sp fix-confirm">
            <small className="muted">{t('Avant')}</small><div><b>{desc(cur)}</b></div>
            <small className="muted">{t('Après')}</small><div><b>{ask === 'delete' ? t('Action supprimée') : desc(draft!)}</b></div>
          </div>
          <p className="hint">{t('Le score, les stats du joueur et la fiche du match seront recalculés.')}</p>
          <button className={`btn ${ask === 'delete' ? 'danger' : 'volt'}`} disabled={busy} onClick={go}>{ask === 'delete' ? t('Oui, supprimer') : t('Oui, corriger')}</button>
          <button className="btn ghost" disabled={busy} onClick={() => setAsk(null)}>{t('Non, revenir')}</button>
        </>}
      </div>
    </Modal>
  );
}

/** Vidéo du match au-dessus de la feuille : on note les stats en la regardant. Lecteur simple (HLS natif sur Safari, hls.js ailleurs),
 *  position reprise comme dans le lecteur BeHoop, accès direct aux quarts-temps (chapitres du montage). */
function MatchVideoInline({ v }: { v: { id: string; masterKey: string; chapters: { title: string; start: number }[] } }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!open) return;
    const el = ref.current; if (!el) return;
    let h: { destroy: () => void } | null = null, gone = false;
    const posKey = `behoop.pos.${v.id}`;
    const resume = Number(store.get(posKey, 0)) || 0;
    (async () => {
      await ensureMediaCookie();
      if (gone) return;
      const src = mediaUrl(v.masterKey);
      if (el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; el.currentTime = resume; return; }
      const { default: Hls } = await import('hls.js');
      if (gone || !Hls.isSupported()) return;
      const x = new Hls({ xhrSetup: (r) => { r.withCredentials = true; }, startPosition: resume, capLevelToPlayerSize: true });
      x.loadSource(src); x.attachMedia(el); h = x;
    })();
    const save = () => { if (el.currentTime > 0) store.set(posKey, el.currentTime); };
    el.addEventListener('pause', save);
    return () => { gone = true; save(); el.removeEventListener('pause', save); h?.destroy(); };
  }, [v.id, v.masterKey, open]);
  const go = (sec: number) => { const el = ref.current; if (el) { el.currentTime = sec; void el.play().catch(() => {}); } };
  return (
    <div className="card sp stat-video">
      <div className="hstack"><b style={{ flex: 1 }}><Ico n="video" /> {t('Vidéo du match')}</b>
        <a className="btn small ghost" href={`#/video/${v.id}`}>{t('Ouvrir')}</a>
        <button className="btn small ghost" onClick={() => setOpen(!open)}>{open ? t('Masquer') : t('Afficher')}</button></div>
      {open && <video ref={ref} className="stat-video-el" controls playsInline preload="metadata" />}
      {open && v.chapters.length > 1 && <div className="seg mt">{v.chapters.map((c, i) => <button key={i} onClick={() => go(c.start)}>{c.title}</button>)}</div>}
    </div>
  );
}

/** Points par quart-temps des deux équipes (match joué) */
/** U9-U10 : points par période (3 victoire, 2 nul, 1 défaite) et paniers de chaque période */
function PeriodTable({ per, pm, us, them, contest }: { per: ReturnType<typeof periodResult>; pm: PeriodMode; us: string; them: string; contest?: number }) {
  return (
    <div className="stat-table-wrap"><table className="stat-table">
      <thead><tr><th className="muted" style={{ fontWeight: 400, fontSize: 12 }}>{t('Points de période (paniers)')}</th>{per.rows.map((r) => <th key={r.q}>{qLabel(r.q, pm)}</th>)}{pm.contest && <th>{t('Conc.')}</th>}<th>{t('Total')}</th></tr></thead>
      <tbody>
        <tr><td className="ellipsis">{us}</td>{per.rows.map((r) => <td key={r.q}><b>{r.pu}</b> <small className="muted">({r.us})</small></td>)}{pm.contest && <td>{contest || '–'}</td>}<td><b>{per.us}</b></td></tr>
        <tr><td className="ellipsis">{them}</td>{per.rows.map((r) => <td key={r.q}><b>{r.pt}</b> <small className="muted">({r.them})</small></td>)}{pm.contest && <td>{contest ? 4 - contest : '–'}</td>}<td><b>{per.them}</b></td></tr>
      </tbody>
    </table></div>
  );
}
function QuarterTable({ q, us, them }: { q: { us: number[]; them: number[]; src: string }; us: string; them: string }) {
  const n = Math.max(q.us.length, q.them.length);
  return (
    <div className="stat-table-wrap"><table className="stat-table">
      <thead><tr><th className="muted" style={{ fontWeight: 400, fontSize: 12 }}>{t('Quarts-temps ({s})', { s: q.src })}</th>{Array.from({ length: n }, (_, i) => <th key={i}>{qLabel(i + 1)}</th>)}</tr></thead>
      <tbody>{([[us, q.us], [them, q.them]] as const).map(([name, l], j) => <tr key={j}><td className="ellipsis">{name}</td>{Array.from({ length: n }, (_, i) => <td key={i}>{l[i] ?? '–'}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

/** Temps de jeu (facultatif) : les 5 sur le terrain, les changements, début / fin de chaque quart-temps → minutes jouées estimées */
function PlayTime({ st, subMode, onSubs, onClock, onLen }: { st: LiveStats; subMode: boolean; onSubs: () => void; onClock: (end: boolean) => void; onLen: (n: number) => void }) {
  const court = onCourt(st.sub), run = running(st.qt), used = !!(st.sub?.length || st.qt?.length), five = st.pm ? 4 : 5;
  return (
    <div className="card sp play-time">
      <div className="hstack"><b className="grow">{t('Temps de jeu')}</b>
        <select className="field mini" aria-label={t('Durée d’un quart-temps')} value={st.qlen ?? (st.pm?.n === 8 ? 4 : 10)} onChange={(e) => onLen(Number(e.target.value))}>
          {[4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{st.pm ? t('Période de {n} min', { n }) : t('QT de {n} min', { n })}</option>)}</select></div>
      <div className="hstack wrap">
        <button className={`btn small ${subMode ? 'volt' : 'secondary'}`} onClick={onSubs}>⇄ {subMode ? t('Changements terminés') : t('Changements')}</button>
        {run ? <button className="btn small" onClick={() => onClock(true)}>■ {t('Fin du {q}', { q: qLabel(run, st.pm) })}</button>
          : <button className="btn small secondary" disabled={!court.size} onClick={() => onClock(false)}>▶ {t('Début du {q}', { q: qLabel(st.q, st.pm) })}</button>}
        <span className="muted" style={{ fontSize: 13, color: used && court.size !== five ? '#d64545' : undefined }}>{t('{n} sur le terrain', { n: court.size })}{run ? ` · ${t('{q} en cours', { q: qLabel(run, st.pm) })}` : ''}</span>
      </div>
      {subMode ? <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t('Touche le joueur qui sort, puis celui qui entre. En vert : sur le terrain.')}</p>
        : !used && <p className="muted" style={{ fontSize: 13, margin: 0 }}>{st.pm ? t('Facultatif, pour les minutes jouées : « Changements », choisis les 4 sur le terrain, puis « Début du P1 ». À chaque changement, refais « Changements ». Minutes estimées au prorata du temps passé sur le terrain.') : t('Facultatif, pour les minutes jouées : « Changements », choisis les 5 sur le terrain, puis « Début du Q1 ». À chaque changement, refais « Changements ». Minutes estimées au prorata du temps passé sur le terrain.')}</p>}
    </div>
  );
}

function Fiche({ st, who, staff, hl }: { st: LiveStats; who: (p: string) => string; staff: boolean; hl?: string }) {
  const [q, setQ] = useState(0);
  // Joueur venu de sa fiche : sa ligne est mise en avant (lien nom de feuille → fiche : sur la feuille ou dans teamRosters)
  const links = useAsync(async () => (hl ? ((await D.getDoc(D.doc(D.db, 'teamRosters', String(st.teamId))).catch(() => null))?.data()?.links ?? {}) as Record<string, string> : {}), [hl, st.teamId]);
  const isHl = (k: string) => !!hl && !!k && (st.roster.find((p) => p.k === k)?.pid === hl || links.data?.[k] === hl);
  const { by, tot } = box(st, q || undefined);
  const rows = [...st.roster.map((p) => p.k), ''].filter((k) => by.has(k));
  if (!st.ev.length) return <p className="muted center">{t('Aucune action notée pour l’instant.')}</p>;
  // Feuille importée sans tirs ratés notés : seulement les paniers réussis, pas de pourcentage
  const known = shotsKnown(st), sh = (m: number, a: number) => (known ? `${m}/${a}` : `${m}`);
  // Minutes (si le temps de jeu a été suivi, match entier) ; efficacité seulement si les tirs ratés sont notés
  const mins = q ? null : minutes(st);
  // +/- (adversaire et changements suivis, match entier) ; ligne de l'adversaire si ses actions sont notées
  const court = q ? null : courtStats(st);
  const opp = st.oev?.length ? oppLine(q ? st.oev.filter((e) => e.q === q) : st.oev, st.pv) : null;
  const cols: [string, (l: Line, k?: string) => string | number][] = [
    ...(mins ? [['Min', (_l: Line, k?: string) => (k === undefined ? '' : mins.get(k) ?? 0)] as [string, (l: Line, k?: string) => string | number]] : []),
    ['Pts', (l) => l.pts], ['2 pts', (l) => sh(l.m2, l.a2)], ['3 pts', (l) => sh(l.m3, l.a3)], ['LF', (l) => sh(l.m1, l.a1)],
    ['Reb', (l) => reb(l)], ['PD', (l) => l.pd], ['Int', (l) => l.in], ['BP', (l) => l.bp], ['Ct', (l) => l.ct], ['F', (l) => l.f],
    ...(known ? [['Eff', (l: Line) => efficiency(l)] as [string, (l: Line, k?: string) => string | number]] : []),
    ...(court ? [['+/-', (_l: Line, k?: string) => { if (!k) return ''; const v = court.get(k)?.pm ?? 0; return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'; }] as [string, (l: Line, k?: string) => string | number]] : []),
  ];
  return (
    <>
      {st.status === 'final' && <MatchVisual st={st} who={who} staff={staff} />}
      {staff && !!st.checks?.length && <div className="card sp warn-card"><b>{t('Fichier importé : lignes qui se contredisaient')}</b><CheckList checks={st.checks} /></div>}
      <div className="seg">{[0, ...Array.from({ length: st.pm?.n ?? 4 }, (_, i) => i + 1)].map((n) => <button key={n} className={q === n ? 'on' : ''} onClick={() => setQ(n)}>{n ? qLabel(n, st.pm) : t('Match')}</button>)}</div>
      <div className="card sp stat-table-wrap"><table className="stat-table">
        <thead><tr><th>{t('Joueur')}</th>{cols.map(([c]) => <th key={c}>{t(c)}</th>)}</tr></thead>
        <tbody>{rows.map((k) => <tr key={k} className={isHl(k) ? 'hl' : undefined} ref={(el) => { if (el?.classList.contains('hl') && !el.dataset.seen) { el.dataset.seen = '1'; el.scrollIntoView({ block: 'center' }); } }}><td className="ellipsis">{who(k)}{!q && k && <FeatChips l={by.get(k)!} known={known} big />}</td>{cols.map(([c, f]) => <td key={c}>{k || c !== 'Min' ? f(by.get(k)!, k) : ''}</td>)}</tr>)}
          <tr className="tot"><td>{t('Total')}</td>{cols.map(([c, f]) => <td key={c}>{f(tot)}</td>)}</tr>
          {opp && <tr className="opp"><td>{t('Adversaire')}</td>{cols.map(([c, f]) => <td key={c}>{['Min', 'PD', 'Int', 'Ct', 'F', 'Eff', '+/-'].includes(c) ? '' : f(opp)}</td>)}</tr>}</tbody>
      </table></div>
      {known ? <p className="muted" style={{ fontSize: 13 }}>{t('Réussite : 2 pts {a} · 3 pts {b} · LF {c}', { a: pct(tot.m2, tot.a2), b: pct(tot.m3, tot.a3), c: pct(tot.m1, tot.a1) })}</p>
        : <p className="muted" style={{ fontSize: 13 }}>{t('Paniers réussis seulement : la feuille importée ne donne pas les tirs ratés.')}</p>}
      {q > 0 && st.imported && <p className="muted" style={{ fontSize: 13 }}>{t('Les stats importées d’une feuille ne sont comptées que dans « Match » (quart-temps inconnu).')}</p>}
    </>
  );
}

function Roster({ st, keeper, staff, teamId, clubSpace, onSave }: { st: LiveStats; keeper: boolean; staff: boolean; teamId: number; clubSpace: A.Space | null; onSave: (r: RosterPlayer[]) => Promise<unknown> }) {
  const s = useSession();
  const [r, setR] = useState<RosterPlayer[]>(st.roster);
  const [n, setN] = useState(''), [name, setName] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [ed, setEd] = useState<{ k: string; n: string; name: string } | null>(null);
  const num = useRef<HTMLInputElement>(null);
  const canEdit = keeper || staff;
  // Corriger le numéro ou le prénom : même clé, donc les stats déjà notées restent à ce joueur
  const saveEdit = async () => {
    if (!ed) return;
    const cur = r.find((p) => p.k === ed.k), nn = ed.n.trim().slice(0, 3), nm = ed.name.trim().slice(0, 30);
    if (!cur || (!nn && !nm)) return;
    try {
      await save(r.map((p) => (p.k === ed.k ? { ...p, n: nn, name: nm } : p))); setEd(null);
      // Fiche du club reliée : son numéro suit (coach, admin du club)
      if (cur.pid && nn !== cur.n) await A.updatePlayer(cur.pid, { numero: nn }).catch(() => {});
      // Feuille déjà publiée : la ligne vue par le joueur et ses parents suit aussi (celui qui tient la feuille)
      if (st.status === 'final' && keeper) await D.setDoc(D.doc(D.db, 'statLines', `${st.gameId}_${teamId}_${ed.k}`), { n: nn, name: nm }, { merge: true }).catch(() => {});
      s.toast(t('Enregistré.'));
    } catch { s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.')); }
  };
  useEffect(() => setR(st.roster), [st.roster]);
  const members = useAsync(async () => (staff ? (await D.teamMembersList(teamId)).filter((m) => m.status === 'accepted') : []), [teamId, staff]);
  const save = async (next: RosterPlayer[]) => {
    const sorted = [...next].sort((a, b) => (+a.n || 999) - (+b.n || 999));
    setR(sorted); await onSave(sorted);
    // merge : garde les liens nom → fiche joueur faits par le coach dans l'Espace Club (links)
      await D.setDoc(D.doc(D.db, 'teamRosters', String(teamId)), { teamId, roster: sorted, updatedAt: D.serverTimestamp() }, { merge: true }).catch(() => {});
      void autoLink(teamId);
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
      <p className="muted" style={{ fontSize: 14 }}>{t('Numéro et prénom suffisent. L’effectif est gardé pour les prochains matchs de l’équipe.')}{canEdit ? ` ${t('Crayon : corriger un numéro ou un prénom, ses stats restent les siennes.')}` : ''}{staff ? ` ${t('Relie chaque joueur à son compte ou à celui de ses parents : ils verront ses stats, et seulement les siennes.')}` : ''}</p>
      {r.map((p) => <div key={p.k} className="card sp">
        {ed?.k === p.k ? <div className="hstack">
          <input className="field" style={{ width: 70 }} inputMode="numeric" aria-label={t('Numéro')} value={ed.n} onChange={(e) => setEd({ ...ed, n: e.target.value })} />
          <input className="field" style={{ flex: 1 }} aria-label={t('Prénom')} value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && saveEdit()} />
          <button className="btn small" onClick={saveEdit}>{t('OK')}</button><button className="btn small ghost" onClick={() => setEd(null)} aria-label={t('Annuler')}><Ico n="close" /></button></div>
        : <div className="hstack"><b style={{ width: 40 }}>#{p.n}</b><span style={{ flex: 1, minWidth: 0 }}>{p.name}{p.pid ? ' · ' + t('fiche club') : ''}</span>
          {canEdit && <button className="btn small ghost" onClick={() => setEd({ k: p.k, n: p.n, name: p.name })} aria-label={t('Modifier {n}', { n: p.name || p.n })}><Ico n="edit" /></button>}
          {staff && <button className="btn small ghost" onClick={() => setLink(link === p.k ? null : p.k)}>{t('Relier')}{p.uids?.length ? ` (${p.uids.length})` : ''}</button>}
          {keeper && !used(p.k) && <button className="btn small ghost" onClick={() => save(r.filter((x) => x.k !== p.k))} aria-label={t('Retirer')}><Ico n="close" /></button>}</div>}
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

/** Importer une feuille faite ailleurs (feuille officielle, stats ou scouting : photo, PDF, tableur, Word, texte) :
 *  lecture par l'IA → vérification (tout est modifiable) → pré-remplissage. Les stats que le fichier ne donne pas sont gardées. */
function ImportOfficial({ st, us, them, official, gameId, teamId, onClose, onSave }: {
  st: LiveStats; us: string; them: string; official: { us: number; them: number } | null; gameId: number; teamId: number;
  onClose: () => void; onSave: (next: Partial<LiveStats>) => Promise<void>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<'pick' | 'read' | 'review' | 'save'>('pick');
  const [err, setErr] = useState('');
  const [teams, setTeams] = useState<ImportTeam[]>([]);
  const [side, setSide] = useState(0);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const read = async (f: File | undefined) => {
    if (!f) return;
    setErr(''); setPhase('read');
    try {
      const pl = await toPayload(f);
      const tm = cleanTeams(await api<{ teams: unknown[] }>('/stats-ocr', { gameId, teamId, kind: pl.kind, type: pl.type, data: pl.data, name: pl.name }));
      if (!tm.length || !tm.some((x) => x.rows.length)) throw new Error(t('Aucun joueur trouvé dans le fichier.'));
      const i = pickTeam(tm, us, them);
      setTeams(tm); setSide(i); setRows(tm[i].rows); setPhase('review');
    } catch (e) {
      const m = String((e as Error)?.message ?? '');
      setErr(e instanceof FileError ? ({ format: t('Format non pris en charge. Utilise une photo, un PDF, un fichier Excel (.xlsx), LibreOffice (.ods), CSV, Word (.docx) ou texte.'),
        size: t('Fichier trop lourd (10 Mo au plus). Envoie seulement la page des stats.'), empty: t('Le fichier est vide.'),
        image: t('Image illisible par ton appareil. Fais une capture d’écran ou enregistre-la en JPEG.'), zip: t('Fichier abîmé ou protégé par mot de passe.') } as Record<string, string>)[m] ?? m
        : /Limite/.test(m) ? t('Limite de lectures atteinte pour aujourd’hui (20). Réessaie demain.') : /indisponible/.test(m) ? t('Lecture automatique indisponible pour le moment.')
        : m && !/^Erreur|Failed|abort|timed? ?out|illisible/i.test(m) ? m : t('Fichier illisible ou connexion interrompue. Pour une photo : nette, bien cadrée et de face.'));
      setPhase('pick');
    }
  };
  const chooseSide = (i: number) => { setSide(i); setRows(teams[i].rows); };
  const set = (i: number, patch: Partial<ImportRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const has = teams[side]?.has ?? { att: false, reb: false, pd: false, in: false, bp: false, ct: false, f: true };
  const total = rows.reduce((a, r) => a + rowPoints(r), 0);
  const sheetScore = teams[side]?.score ?? null;
  const target = official?.us ?? sheetScore;
  const kinds = replacedKinds(has);
  const already = st.ev.some((e) => kinds.includes(e.k));
  const save = async () => {
    if (already && !confirm(t('Les stats déjà notées que le fichier donne aussi seront remplacées par celles du fichier ; les autres sont gardées. Continuer ?'))) return;
    setPhase('save');
    const keep = rows.filter((r) => r.n || r.first);
    const { roster, keys } = mergeRoster(st.roster, keep, (i) => `p${Date.now().toString(36)}${i}`);
    const now = Date.now();
    const ev: StatEvent[] = st.ev.filter((e) => !kinds.includes(e.k));
    keep.forEach((r, i) => rowEvents(r, keys[i]).forEach((e) => ev.push({ p: e.p, k: e.k as Kind, q: 0, t: now + ev.length })));
    const sorted = [...roster].sort((a, b) => (+a.n || 999) - (+b.n || 999));
    try {
      // Minutes jouées données par le fichier
      const mins = Object.fromEntries(keep.map((r, i) => [keys[i], r.min]).filter(([, m]) => m !== null)) as Record<string, number>;
      await onSave({ roster: sorted, ev: ev.slice(0, 1500), imported: true, shots: has.att || !!st.shots, ...(Object.keys(mins).length ? { mins } : {}), quarters: { us: teams[side]?.quarters ?? [], them: teams[1 - side]?.quarters ?? [] } });
      // merge : garde les liens nom → fiche joueur faits par le coach dans l'Espace Club (links)
      await D.setDoc(D.doc(D.db, 'teamRosters', String(teamId)), { teamId, roster: sorted, updatedAt: D.serverTimestamp() }, { merge: true }).catch(() => {});
      void autoLink(teamId);
    } catch { setPhase('review'); }
  };
  const num = (v: number, f: (n: number) => void, label: string) => <input className="field" inputMode="numeric" aria-label={label} value={v} onChange={(e) => f(Math.max(0, Math.min(99, Number(e.target.value.replace(/\D/g, '')) || 0)))} />;
  // Tir : réussis, et tentés quand le fichier les donne
  const shot = (r: ImportRow, i: number, m: 'ft' | 'm2' | 'm3', a: 'a1' | 'a2' | 'a3', label: string) => <td><div className="shot">
    {num(r[m], (v) => set(i, { [m]: v }), t('{x} réussis', { x: label }))}{has.att && <>/{num(r[a] ?? r[m], (v) => set(i, { [a]: v }), t('{x} tentés', { x: label }))}</>}</div></td>;
  const extra = ([['ro', 'RO', has.reb], ['rd', 'RD', has.reb], ['r', 'Reb', has.reb && rows.some((r) => r.r > 0)], ['pd', 'PD', has.pd], ['in', 'Int', has.in], ['bp', 'BP', has.bp], ['ct', 'Ct', has.ct]] as const).filter((c) => c[2]);
  return (
    <Modal title={t('Importer une feuille')} onClose={onClose}>
      {phase !== 'review' && phase !== 'save' ? <>
        <p>{t('Feuille de match officielle (écran de la feuille numérique ou papier) ou feuille de stats / de scouting faite ailleurs : photo, PDF, Excel, LibreOffice, CSV, Word ou texte. Tout ce que le fichier donne est pré-rempli (points, tirs, rebonds, passes, fautes…) ; tu vérifies avant d’enregistrer.')}</p>
        <p className="muted" style={{ fontSize: 13 }}>{t('Le fichier est lu par l’IA de notre prestataire (Anthropic) puis n’est pas gardé par BeHoop. On ne garde que les numéros, les prénoms (avec l’initiale du nom si deux joueurs ont le même prénom) et les chiffres de ton équipe.')}</p>
        {err && <div className="card sp" style={{ color: '#d64545' }}>{err}</div>}
        <input ref={file} type="file" accept={ACCEPT} hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
        <button className="btn" style={{ width: '100%' }} disabled={phase === 'read'} onClick={() => file.current?.click()}><Ico n="folder" />{phase === 'read' ? t('Lecture de la feuille… (jusqu’à une minute)') : t('Choisir un fichier ou prendre une photo')}</button>
      </> : <>
        {teams.length > 1 && <><div className="muted" style={{ fontSize: 13 }}>{t('Ton équipe sur la feuille :')}</div>
          <div className="seg">{teams.map((tm, i) => <button key={i} className={side === i ? 'on' : ''} onClick={() => chooseSide(i)}>{tm.name || t('Équipe {n}', { n: i + 1 })}</button>)}</div></>}
        <div className="card sp" style={{ marginTop: 10 }}>
          <b>{t('Total des joueurs : {n} pts', { n: total })}</b>
          {target !== null && <div className="muted" style={{ fontSize: 14, color: total === target ? '#1f9d55' : '#d64545' }}>
            {total === target ? t('✓ Égal au score officiel ({n})', { n: target }) : t('⚠ Score officiel : {n} (écart {d}) — vérifie les lignes marquées', { n: target, d: target - total })}</div>}
          {official && sheetScore !== null && sheetScore !== official.us && <div className="muted" style={{ fontSize: 13, color: '#d64545' }}>{t('La feuille lue indique {a} pour cette équipe, le résultat officiel {b} : vérifie que tu as choisi la bonne équipe.', { a: sheetScore, b: official.us })}</div>}
        </div>
        <div className="stat-table-wrap"><table className="stat-table stat-import">
          <thead><tr><th>{t('N°')}</th><th>{t('Prénom')}</th><th>{t('LF')}</th><th>{t('2 pts')}</th><th>{t('3 pts')}</th>{extra.map(([, l]) => <th key={l}>{t(l)}</th>)}<th>{t('F')}</th><th>{t('Pts')}</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => { const ok = rowOk(r) && (r.pts !== null || r.ok); return (
            <tr key={i} className={ok ? '' : 'warn'}>
              <td><input className="field" value={r.n} aria-label={t('Numéro')} onChange={(e) => set(i, { n: e.target.value.slice(0, 3) })} /></td>
              <td><input className="field name" value={r.first} aria-label={t('Prénom')} onChange={(e) => set(i, { first: e.target.value.slice(0, 30) })} /></td>
              {shot(r, i, 'ft', 'a1', t('Lancers francs'))}{shot(r, i, 'm2', 'a2', t('Tirs à 2 points'))}{shot(r, i, 'm3', 'a3', t('Tirs à 3 points'))}
              {extra.map(([k, l]) => <td key={k}>{num(r[k], (v) => set(i, { [k]: v }), t(l))}</td>)}
              <td>{num(r.f, (v) => set(i, { f: Math.min(v, 6) }), t('Fautes'))}</td>
              <td title={r.pts !== null ? t('Feuille : {n}', { n: r.pts }) : undefined}><b>{rowPoints(r)}</b>{r.pts !== null && rowPoints(r) !== r.pts && <div style={{ fontSize: 11, color: '#d64545' }}>{t('feuille {n}', { n: r.pts })}</div>}</td>
              <td><button className="btn small ghost" aria-label={t('Retirer')} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Ico n="close" /></button></td>
            </tr>); })}</tbody>
        </table></div>
        <p className="muted" style={{ fontSize: 13 }}>{has.att ? t('Tirs : réussis / tentés. Les lignes en rouge ne retombent pas sur les points de la feuille, ou ont plus de tirs réussis que tentés : corrige-les.') : t('LF, 2 pts, 3 pts : nombre de paniers réussis. Les lignes en rouge ne retombent pas sur les points de la feuille : corrige-les.')}</p>
        <div className="mt" style={{ display: 'grid', gap: 8 }}>
          <button className="btn" disabled={phase === 'save' || !rows.length} onClick={save}>{phase === 'save' ? t('Enregistrement…') : t('Pré-remplir la feuille')}</button>
          <button className="btn secondary" onClick={() => { setPhase('pick'); setTeams([]); }}>{t('Autre fichier')}</button></div>
      </>}
    </Modal>
  );
}

// Espace Club · Équipe › Stats : importer d'un coup les stats de plusieurs matchs (coach qui commence BeHoop en cours de saison).
// Le fichier (tableur, PDF, photo… dans n'importe quelle mise en page) est lu par l'IA ; chaque match trouvé est rattaché au match
// du calendrier officiel (date, adversaire, score), le coach vérifie, puis on écrit une feuille de stats par match (comme un import
// de feuille officielle), les lignes des joueurs, et le serveur relie chaque nom à sa fiche (créée s'il le faut).
import { useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn, locale } from '../lib/i18n';
import { api } from '../lib/api';
import * as D from '../lib/db';
import { isPlayed, type Game } from '../lib/data';
import { statsSource } from '../lib/statsButton';
import { ACCEPT, FileError, toPayload } from '../lib/fileText';
import { box, pointValues, noAttempts, shotsKnown, minutes, type Kind, type LiveStats, type RosterPlayer, type StatEvent, type StatLine } from '../lib/stats';
import { cleanSeason, matchGame, mergeByName, rowEvents, rowPoints, type SeasonGame } from '../../../shared/statsImport';
import { checksOf, CheckList } from './ImportChecks';
import { Sheet } from '../ui/kit';
import { Ico } from '../ui/icons';
import { previewOn, PreviewError } from '../lib/preview';
import { autoLink, teamRosterDoc, saveNotes } from './teamStats';
import * as A from './api';
import { useClub } from './ctx';
import { today } from '../hoopcamp/engine';

/** gameId : match du calendrier officiel ; 0 = ne pas importer ; NEW = créer un match amical dans l'agenda */
interface Item { x: SeasonGame; gameId: number; on: boolean; replace: boolean; /** fichier d'origine (envoi de plusieurs fichiers) */ src?: string }
const MAX_FILES = 30;
const NEW = -1;
const day = (d: string) => (d ? new Date(`${d}T12:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) : t('date inconnue'));

export function SeasonImport({ teamId, games, sheets, onClose, onDone }: { teamId: string; games: Game[]; sheets: LiveStats[]; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const k = useClub();
  const file = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<'pick' | 'read' | 'review' | 'save' | 'done'>('pick');
  const [err, setErr] = useState('');
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [fails, setFails] = useState<string[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [result, setResult] = useState<{ games: number; created: number; ambiguous: string[]; linked: boolean; notesLost: number } | null>(null);
  const tid = Number(teamId);
  // Matchs joués de l'équipe (calendrier officiel) avec notre score et l'adversaire
  const cal = useMemo(() => games.filter((g) => isPlayed(g) && statsSource(g.id)).sort((a, b) => b.d.localeCompare(a.d)).map((g) => {
    const home = g.h === tid;
    return { id: g.id, d: g.d, opp: home ? g.an : g.hn, us: home ? g.hs : g.as, them: home ? g.as : g.hs, home, g };
  }), [games, tid]);
  const sheetOf = (id: number) => sheets.find((x) => x.gameId === id);
  // Nom de notre équipe (le plus fréquent au calendrier) : sur une feuille officielle à deux équipes, seuls nos joueurs sont relevés
  const ourName = useMemo(() => {
    const c = new Map<string, number>();
    for (const g of games) { const n = g.h === tid ? g.hn : g.a === tid ? g.an : ''; if (n) c.set(n, (c.get(n) ?? 0) + 1); }
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }, [games, tid]);

  const readOne = async (f: File, batch: boolean) => {
    const pl = await toPayload(f);
    return cleanSeason(await api<{ games: unknown[] }>('/stats-season', { teamId: tid, kind: pl.kind, type: pl.type, data: pl.data, name: pl.name, team: ourName, ...(batch ? { batch: true } : {}) }));
  };
  const place = (found: { x: SeasonGame; src?: string }[]) => {
    const used = new Set<number>();
    setItems(found.sort((a, b) => b.x.date.localeCompare(a.x.date)).map(({ x, src }) => {
      const m = matchGame(x, cal.filter((c) => !used.has(c.id)));
      if (m) used.add(m.id);
      return { x, src, gameId: m?.id ?? 0, on: !!m && !sheetOf(m.id), replace: false };
    }));
    setPhase('review');
  };
  const read = async (list: File[]) => {
    if (!list.length) return;
    setErr(''); setFails([]); setProg(null);
    if (list.length > MAX_FILES) { setErr(t('{n} fichiers au plus à la fois.', { n: MAX_FILES })); return; }
    setPhase('read');
    if (list.length > 1) return readMany(list);
    try {
      const found = await readOne(list[0], false);
      if (!found.length) throw new Error(t('Aucun match avec des stats de joueurs trouvé dans le fichier.'));
      place(found.map((x) => ({ x })));
    } catch (e) { setErr(errText(e)); setPhase('pick'); }
  };
  // Plusieurs fichiers (par ex. les PDF des feuilles de match reçues par mail) : lus 3 par 3, un fichier illisible n'arrête pas les autres
  const readMany = async (list: File[]) => {
    const found: { x: SeasonGame; src: string }[] = [], bad: string[] = [];
    let done = 0, stop = '';
    setProg({ done, total: list.length });
    const queue = [...list];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        if (stop) { bad.push(`${f.name} : ${stop}`); continue; }
        try {
          const g = await readOne(f, true);
          if (g.length) g.forEach((x) => found.push({ x, src: f!.name })); else bad.push(`${f.name} : ${t('aucune stat de joueur trouvée')}`);
        } catch (e) {
          const m = errText(e, true);
          if (/Limite/.test(String((e as Error)?.message ?? ''))) stop = m;
          bad.push(`${f.name} : ${m}`);
        }
        setProg({ done: ++done, total: list.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setFails(bad);
    if (!found.length) { setErr(t('Aucun match avec des stats de joueurs trouvé dans ces fichiers.')); setPhase('pick'); setProg(null); return; }
    place(found);
    setProg(null);
  };
  const errText = (e: unknown, batch = false) => {
      const m = String((e as Error)?.message ?? '');
      return e instanceof FileError ? ({ format: t('Format non pris en charge. Utilise une photo, un PDF, un fichier Excel (.xlsx), LibreOffice (.ods), CSV, Word (.docx) ou texte.'),
        size: t('Fichier trop lourd (10 Mo au plus). Envoie seulement la page des stats.'), empty: t('Le fichier est vide.'),
        image: t('Image illisible par ton appareil. Fais une capture d’écran ou enregistre-la en JPEG.'), zip: t('Fichier abîmé ou protégé par mot de passe.') } as Record<string, string>)[m] ?? m
        : /Limite/.test(m) ? (batch ? t('Limite atteinte pour aujourd’hui (40 feuilles). Réessaie demain.') : t('Limite atteinte pour aujourd’hui (5 fichiers de saison). Réessaie demain.')) : /indisponible/.test(m) ? t('Lecture automatique indisponible pour le moment.')
        : /FORBIDDEN|403/.test(m) ? t('Réservé au coach de l’équipe et à l’admin du club.')
        : m && !/^Erreur|Failed|abort|timed? ?out|illisible/i.test(m) ? m : t('Fichier illisible ou connexion interrompue.');
  };

  const set = (i: number, p: Partial<Item>) => setItems((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const dup = (i: number) => items[i].gameId > 0 && items.some((x, j) => j < i && x.on && x.gameId === items[i].gameId);
  const ready = items.filter((x, i) => x.on && x.gameId && !dup(i) && (x.gameId === NEW || !sheetOf(x.gameId) || x.replace));
  const names = useMemo(() => [...new Set(items.flatMap((x) => x.x.team.rows.map((r) => r.first).filter(Boolean)))].sort((a, b) => a.localeCompare(b)), [items]);

  const save = async () => {
    // Aperçu « Voir comme » : rien n'est enregistré (sinon une partie des données partait quand même)
    if (previewOn()) { s.toast(t('Aperçu : rien n’est enregistré. Quitte « Voir comme » pour importer.')); return; }
    setPhase('save');
    try {
      const uid = s.user!.uid, keeperName = s.profile?.displayName ?? '';
      // Effectif commun à la saison (mêmes clés que les feuilles déjà faites) : un joueur = une seule ligne de saison
      const rd = await teamRosterDoc(teamId);
      let roster: RosterPlayer[] = [...rd.roster.map((p) => ({ ...p })), ...sheets.flatMap((x) => x.roster).filter((p, i, a) => !rd.roster.some((r) => r.k === p.k) && a.findIndex((y) => y.k === p.k) === i)];
      let n = 0, notesLost = 0;
      for (const it of ready) {
        // Absent du calendrier officiel : match amical ajouté à l'agenda, stats comptées à part du championnat
        let c: { id: number; d: string; opp: string; g: { s: number } }, friendly = false;
        if (it.gameId === NEW) {
          const gid = A.newGid(), d = it.x.date || today(), opp = (it.x.opp || t('Adversaire inconnu')).slice(0, 80);
          await A.saveExtraGame({ team_id: teamId, club_id: String(k.club!.id), kind: 'amical', date: d, opp, home: true, us: it.x.us, them: it.x.them, gid, created_by: uid });
          c = { id: gid, d, opp, g: { s: 0 } }; friendly = true;
        } else c = cal.find((g) => g.id === it.gameId)!;
        const rows = it.x.team.rows.filter((r) => r.n || r.first);
        const m = mergeByName(roster, rows, (i) => `s${Date.now().toString(36)}${n}${i}`);
        roster = m.roster;
        const now = Date.now(), ev: StatEvent[] = [];
        rows.forEach((r, i) => rowEvents(r, m.keys[i]).forEach((e) => ev.push({ p: e.p, k: e.k as Kind, q: 0, t: now + ev.length })));
        const mine = new Set(m.keys);
        const mins = Object.fromEntries(rows.map((r, i) => [m.keys[i], r.min]).filter(([, x]) => x !== null)) as Record<string, number>;
        const doc: LiveStats = { gameId: c.id, teamId: tid, roster: roster.filter((p) => mine.has(p.k)).sort((a, b) => (+a.n || 999) - (+b.n || 999)), ev: ev.slice(0, 1500), q: 1,
          keeper: uid, keeperName, status: 'final', date: c.d, opp: c.opp, serie: c.g.s, imported: true, shots: it.x.team.has.att, ...(friendly ? { friendly: true } : {}), ...(pointValues(k.team(teamId)?.cat, tid) ? { pv: pointValues(k.team(teamId)?.cat, tid)! } : {}), ...(Object.keys(mins).length ? { mins } : {}), ...(checksOf(rows).length ? { checks: checksOf(rows) } : {}) };
        await D.setDoc(D.doc(D.db, 'liveStats', `${c.id}_${tid}`), { ...doc, updatedAt: D.serverTimestamp() });
        // Feuille remplacée : les lignes de joueurs absents du fichier disparaissent (pas de doublon sur leurs fiches)
        for (const p of sheetOf(c.id)?.roster ?? []) if (!mine.has(p.k)) await D.deleteDoc(D.doc(D.db, 'statLines', `${c.id}_${tid}_${p.k}`)).catch(() => {});
        // Lignes des joueurs (lisibles par le joueur et ses parents une fois reliés à la fiche)
        const { by } = box(doc), mn = minutes(doc);
        for (const p of doc.roster) {
          const raw = by.get(p.k); if (!raw) continue;
          const l: StatLine = { gameId: c.id, teamId: tid, k: p.k, n: p.n, name: p.name, uids: (p.uids ?? []).slice(0, 6), line: shotsKnown(doc) ? raw : noAttempts(raw), date: c.d, opp: c.opp, serie: c.g.s, ...(p.pid ? { pid: p.pid } : {}), ...(mn?.has(p.k) ? { min: mn.get(p.k)! } : {}), ...(friendly ? { friendly: true } : {}) };
          await D.setDoc(D.doc(D.db, 'statLines', `${c.id}_${tid}_${p.k}`), l);
        }
        // Observations du fichier : notes du coach, privées (coachs de l'équipe seulement) ; reliées aux fiches par le serveur
        const obs = Object.fromEntries(rows.map((r, i) => [m.keys[i], r.obs]).filter(([, x]) => x));
        if (Object.keys(obs).length || it.x.note) await saveNotes(teamId, c.id, { ...(it.x.note ? { note: it.x.note } : {}), keys: obs, date: c.d, opp: c.opp }, uid).catch((e) => { if (e instanceof PreviewError) throw e; notesLost++; });
        n++;
      }
      await D.setDoc(D.doc(D.db, 'teamRosters', teamId), { teamId: tid, roster: roster.slice(0, 30), updatedAt: D.serverTimestamp() }, { merge: true }).catch(() => {});
      const r = await autoLink(teamId);
      setResult({ games: n, created: r?.created ?? 0, ambiguous: r?.ambiguous ?? [], linked: !!r, notesLost });
      setPhase('done');
    } catch (e) {
      if (!(e instanceof PreviewError)) s.toast(t('Pas enregistré : vérifie ta connexion et réessaie.'));
      setPhase('review');
    }
  };

  return (
    <Sheet title={t('Importer plusieurs matchs')} onClose={phase === 'done' ? onDone : onClose}>
      <div className="form">
        {(phase === 'pick' || phase === 'read') && <>
          <p className="hint" style={{ marginTop: 0 }}>{t('Tu commences BeHoop en cours de saison ? Envoie ton fichier de suivi (Excel, LibreOffice, CSV, PDF, Word ou photo), quelle que soit sa mise en page : chaque match est retrouvé dans le calendrier officiel, tu vérifies, puis les stats arrivent sur les fiches des joueurs.')}</p>
          <p className="hint">{t('Tu peux aussi choisir plusieurs fichiers d’un coup, par exemple les PDF des feuilles de match reçues par mail : seuls les joueurs de ton équipe sont repris.')}</p>
          <p className="muted" style={{ fontSize: 13 }}>{t('Le fichier est lu par l’IA de notre prestataire (Anthropic) puis n’est pas gardé par BeHoop. On ne garde que les numéros, les prénoms (avec l’initiale du nom si deux joueurs ont le même prénom) et les chiffres.')}</p>
          {err && <div className="card sp" style={{ color: '#d64545' }}>{err}</div>}
          <input ref={file} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { read([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <button className="btn volt" disabled={phase === 'read'} onClick={() => file.current?.click()}><Ico n="folder" />{phase === 'read' ? (prog ? t('Lecture des fichiers… {d}/{n}', { d: prog.done, n: prog.total }) : t('Lecture du fichier… (jusqu’à deux minutes)')) : t('Choisir le ou les fichiers')}</button>
        </>}

        {(phase === 'review' || phase === 'save') && <>
          {fails.length > 0 && <div className="card sp" style={{ color: '#d64545', fontSize: 14 }}><b>{tn(fails.length, '{n} fichier non lu', '{n} fichiers non lus')}</b>{fails.map((f, i) => <div key={i}>{f}</div>)}</div>}
          {(() => { const n = items.reduce((a, it) => a + checksOf(it.x.team.rows).length, 0);
            return n > 0 && <div className="card sp warn-card"><b>⚠ {tn(n, '{n} ligne du fichier se contredit', '{n} lignes du fichier se contredisent')}</b>
              <div style={{ fontSize: 14 }}>{t('Les points notés ne correspondent pas aux paniers notés. Le détail est indiqué sous chaque match : vérifie sur la feuille de match et corrige ton fichier.')}</div></div>; })()}
          <p className="hint" style={{ marginTop: 0 }}>{tn(items.length, '{n} match trouvé dans le fichier. Vérifie le match du calendrier choisi pour chacun.', '{n} matchs trouvés dans le fichier. Vérifie le match du calendrier choisi pour chacun.')}</p>
          {items.map((it, i) => {
            const c = cal.find((g) => g.id === it.gameId), total = it.x.team.rows.reduce((a, r) => a + rowPoints(r), 0), ex = it.gameId ? sheetOf(it.gameId) : undefined;
            return (
              <div key={i} className="card sp season-item">
                <label className="hstack"><input type="checkbox" checked={it.on} disabled={!it.gameId} onChange={(e) => set(i, { on: e.target.checked })} />
                  <b className="grow">{it.src && <small className="muted" style={{ display: 'block', fontWeight: 400 }}>{it.src}</small>}{t('Fichier : {d}', { d: day(it.x.date) })}{it.x.opp ? ` · ${it.x.opp}` : ''}{it.x.us !== null && it.x.them !== null ? ` · ${it.x.us}-${it.x.them}` : ''}</b></label>
                <select className="field mt" aria-label={t('Match du calendrier')} value={it.gameId} onChange={(e) => { const v = Number(e.target.value); set(i, { gameId: v, on: v === NEW || (v > 0 && !sheetOf(v)) }); }}>
                  <option value={0}>{t('Pas dans le calendrier officiel : ne pas importer')}</option>
                  {k.club && <option value={NEW}>{t('Pas dans le calendrier officiel : créer un match amical')}</option>}
                  {cal.map((g) => <option key={g.id} value={g.id}>{day(g.d)} · {g.home ? t('vs {o}', { o: g.opp }) : t('à {o}', { o: g.opp })} · {g.us}-{g.them}</option>)}
                </select>
                <small className="muted">{tn(it.x.team.rows.length, '{n} joueur', '{n} joueurs')} · {t('{n} pts', { n: total })}
                  {c && c.us !== null && <span style={{ color: total === c.us ? '#1f9d55' : '#d64545' }}> · {total === c.us ? t('✓ égal au score officiel') : t('⚠ score officiel {n}', { n: c.us })}</span>}</small>
                <CheckList checks={checksOf(it.x.team.rows)} />
                {dup(i) && <small style={{ color: '#d64545', display: 'block' }}>{t('Ce match est déjà choisi plus haut.')}</small>}
                {ex && <label className="hstack" style={{ fontSize: 14 }}><input type="checkbox" checked={it.replace} onChange={(e) => set(i, { replace: e.target.checked, on: e.target.checked || it.on })} />
                  {t('Une feuille de stats existe déjà pour ce match : la remplacer')}</label>}
                <details><summary className="muted" style={{ fontSize: 13 }}>{t('Voir les lignes')}</summary>
                  <div style={{ fontSize: 13 }}>{it.x.team.rows.map((r) => `${r.n ? `#${r.n} ` : ''}${r.first || '?'} ${rowPoints(r)}`).join(' · ')}</div></details>
              </div>
            );
          })}
          {items.some((x) => x.gameId <= 0) && <p className="hint">{t('Un match absent du calendrier officiel (amical, tournoi) peut être créé comme match amical : il s’ajoute à l’agenda et ses stats sont comptées à part du championnat.')}</p>}
          <div className="card sp"><b>{tn(names.length, '{n} joueur trouvé', '{n} joueurs trouvés')}</b>
            <div className="muted" style={{ fontSize: 14 }}>{names.join(', ')}</div>
            <small className="muted">{t('Chacun est relié à sa fiche dans l’Espace Club (créée si elle n’existe pas). Si deux fiches ont le même prénom, tu choisis ensuite la bonne.')}</small></div>
          <button className="btn volt" disabled={phase === 'save' || !ready.length} onClick={save}>{phase === 'save' ? t('Enregistrement…') : ready.length ? tn(ready.length, 'Importer {n} match', 'Importer {n} matchs') : t('Aucun match à importer')}</button>
          <button className="btn secondary" disabled={phase === 'save'} onClick={() => { setItems([]); setFails([]); setPhase('pick'); }}>{t('Autres fichiers')}</button>
        </>}

        {phase === 'done' && result && <>
          <div className="card sp"><b>{tn(result.games, '{n} match importé', '{n} matchs importés')}</b>
            {result.linked ? <div className="muted" style={{ fontSize: 14 }}>{result.created ? tn(result.created, 'Stats reliées aux fiches · {n} fiche créée', 'Stats reliées aux fiches · {n} fiches créées') : t('Stats reliées aux fiches des joueurs.')}</div>
              : <div className="muted" style={{ fontSize: 14 }}>{t('Les noms seront reliés aux fiches à ta prochaine visite.')}</div>}
            {result.ambiguous.length > 0 && <div style={{ fontSize: 14, color: '#d64545' }}>{t('À vérifier (plusieurs fiches au même prénom) : {l}', { l: result.ambiguous.join(', ') })}</div>}
            {result.notesLost > 0 && <div style={{ fontSize: 14, color: '#d64545' }}>{tn(result.notesLost, 'Observations de {n} match non enregistrées : seuls les coachs de l’équipe peuvent les écrire. Ajoute-toi comme coach de l’équipe puis réimporte le fichier.', 'Observations de {n} matchs non enregistrées : seuls les coachs de l’équipe peuvent les écrire. Ajoute-toi comme coach de l’équipe puis réimporte le fichier.')}</div>}</div>
          <button className="btn volt" onClick={onDone}>{t('Voir les stats')}</button>
        </>}
      </div>
    </Sheet>
  );
}

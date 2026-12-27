// Studio : réglages d'une affiche animée. L'occasion choisit les champs utiles ; le match (ou le club) remplit logos, noms, date, heure, lieu et couleurs.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { getDocs, query, collection, where, db } from '../lib/db';
import { Drawn } from './Drawn';
import { loadClub, loadIndex, normalize, isPlayed, teamIndex, teamLabel, type Club, type Game } from '../lib/data';
import { Ico, type IconName } from '../ui/icons';
import { Sheet, Skeleton, useAsync } from '../ui/kit';
import { lang, t } from '../lib/i18n';
import { haptic } from '../lib/util';
import { SIZE_MAX, SIZE_MIN, type PosterSize, POSTER_KINDS, POSTER_ROWS, POSTER_STYLES, posterColor, type PosterData, type PosterField, type PosterKind, type PosterLeg, type PosterStyle, type PosterTeam } from '../../../shared/poster';
import { oldPosters, type OldPoster } from '../../../shared/oldPosters';
import { DATED, posterEvents } from '../../../shared/calendar';
import type { Block } from '../../../shared/studio';
import type { Sources } from './studioLib';

export const posterThumb = (s: PosterStyle): CSSProperties => ({ backgroundImage: `url(${import.meta.env.BASE_URL}poster/thumbs/${s}.webp)` });
/** Élément de la frise : couleurs et logo de l'affiche */
export const posterTile = (p: PosterData): CSSProperties => ({ background: `${p.h?.l ? `url(${p.h.l}) center 40%/auto 82% no-repeat, ` : ''}linear-gradient(150deg, ${p.c1}, ${p.c2})` });
const side = (c: Club): PosterTeam => ({ n: c.short || c.name, ...(c.logo ? { l: c.logo } : {}) });
const second = (c: Club) => { const a = posterColor(c), b = (c.c2 || '').toLowerCase(), o = (c.c1 || '').toLowerCase(); return [b, o].find((x) => /^#[0-9a-f]{6}$/.test(x) && x !== a) ?? '#16264a'; };
const catOf = (x: { cat: string; name: string }) => /U\d{1,2}/.exec(`${x.cat} ${x.name}`)?.[0] ?? teamLabel(x).slice(0, 16);
/** Couleurs de l'affiche : celle de son club d'abord, puis celle de l'adversaire */
const colors = (h: Club | undefined, a: Club | undefined) => { const c1 = posterColor(h ?? a), o = a && h ? posterColor(a) : h ? second(h) : '#16264a'; return { c1, c2: o === c1 && a ? second(a) : o }; };

/** Nouvelle affiche : le match déjà présent dans le montage, sinon le club du montage ou le premier club suivi */
export function newPoster(items: Block[], src: Sources | undefined, clubs: Club[], club: Club | null, myTeams: number[], followed: number[], lg: 'fr' | 'nl' | 'en'): PosterData {
  const clip = items.find((b) => b.k === 'clip'), v = clip?.k === 'clip' ? src?.videos.find((x) => x.id === clip.v) : undefined;
  const of = (id?: number) => clubs.find((c) => c.teams.some((x) => x.id === id)), h = of(v?.teams?.[0]), a = of(v?.teams?.[1]);
  const base = { s: 'encre' as const, o: 'match' as const, lg, title: t('Jour de match') };
  if (v?.home && v.away) { const tm = h?.teams.find((x) => x.id === v.teams?.[0]); return { ...base, h: h ? side(h) : { n: v.home }, a: a ? side(a) : { n: v.away }, ...colors(h, a), ...(v.date ? { dt: v.date } : {}), ...(tm ? { cat: catOf(tm) } : {}) }; }
  const c = club ?? clubs.find((x) => x.teams.some((y) => myTeams.includes(y.id))) ?? clubs.find((x) => followed.includes(x.id));
  return { ...base, ...(c ? { h: side(c), ...colors(c, undefined) } : { c1: '#f26a1b', c2: '#16264a' }) };
}

type Set = (f: (p: PosterData) => PosterData, tag?: string) => void;
export function PosterPanel({ x, set, clubs, myTeams }: { x: PosterData; set: Set; src?: Sources; clubs: Club[]; myTeams: number[] }) {
  const kind = POSTER_KINDS.find((k) => k.id === x.o)!, has = (f: PosterField) => (kind.fields as readonly string[]).includes(f), two = kind.teams === 2;
  const [pick, setPick] = useState<'game' | 'h' | 'a' | null>(null), [pair, setPair] = useState<Pair | null>(null);
  const put = (p: Partial<PosterData>, tag = '') => set((o) => ({ ...o, ...p }), tag);
  const toKind = (o: PosterKind) => { haptic(); const k = POSTER_KINDS.find((y) => y.id === o)!, ideas = kind.ideas.map((i) => t(i)) as string[];
    // Le style suit l'occasion tant qu'il n'a pas été changé ; un titre écrit à la main est gardé
    put({ o, ...(x.s === kind.style ? { s: k.style } : {}), ...(!x.title || ideas.includes(x.title) ? { title: t(k.ideas[0]) } : {}), ...(o === 'result' && !x.sc ? { sc: [0, 0] } : {}), ...(o === 'match' ? {} : { leg: undefined, g2: undefined }),
      // D'un match à une fête ou un programme : la compétition, la date et la salle du match ne valent plus
      ...(k.teams !== kind.teams ? { ti: undefined, over: undefined, dt: undefined, dt2: undefined, hr: undefined, pl: undefined, sc: o === 'result' ? [0, 0] as [number, number] : undefined } : {}) }, 'look'); };
  const games = (g: Pair) => { setPair(g); setPick(null); set((o) => ({ ...o, ...fill(g, o.o === 'result' ? undefined : o.leg, o.o, myTeams) }), 'look'); };
  const leg = (l?: PosterLeg) => { haptic(); if (pair) set((o) => ({ ...o, ...fill(pair, l, o.o, myTeams) }), 'look'); else put({ leg: l, ...(l === 'deux' ? {} : { g2: undefined }), ...(l === 'retour' || l === 'deux' ? {} : { sc: undefined }) }, 'look'); };
  const T = (k: 'cat' | 'over' | 'title' | 'sub' | 'pl' | 'note', label: string, max: number, ph = '') => <label>{label}<input className="field" maxLength={max} value={x[k] ?? ''} placeholder={ph} onChange={(e) => put({ [k]: e.target.value }, k)} /></label>;
  const D = (k: 'dt' | 'dt2', label: string) => <label>{label}<input className="field" type="date" value={x[k] ?? ''} onChange={(e) => put({ [k]: e.target.value || undefined }, k)} /></label>;
  const G2 = (k: 'dt' | 'hr' | 'pl', type: string, label: string) => <label>{label}<input className="field" type={type} maxLength={60} value={x.g2?.[k] ?? ''} onChange={(e) => put({ g2: { ...x.g2, [k]: e.target.value || undefined } }, `g2${k}`)} /></label>;
  const hr = <label>{t('Heure')}<input className="field" type="time" value={x.hr ?? ''} onChange={(e) => put({ hr: e.target.value || undefined }, 'hr')} /></label>;
  const N = (i: 0 | 1) => <input className="field" inputMode="numeric" aria-label={x[i ? 'a' : 'h']?.n ?? t('Score')} value={x.sc?.[i] ?? ''} onChange={(e) => { const n = Math.min(250, Number(e.target.value.replace(/\D/g, '')) || 0); put({ sc: i ? [x.sc?.[0] ?? 0, n] : [n, x.sc?.[1] ?? 0] }, `sc${i}`); }} />;
  const teamRow = (k: 'h' | 'a') => <button className="row" onClick={() => setPick(k)}><Logo x={x[k]} /><div className="grow ellipsis">{x[k]?.n ?? (two ? t('Choisir l’équipe') : t('Aucun club'))}</div><span className="chev">›</span></button>;
  const dated = posterEvents(x).length > 0;
  const rows = x.rows ?? [], setRow = (i: number, p: { a?: string; b?: string }) => put({ rows: rows.map((r, j) => (j === i ? { ...r, ...p } : r)) }, `r${i}`);
  // Tailles : seulement pour ce qui est sur l'affiche
  const sizes = ([['title', t('Titre'), x.title], ['note', t('En bas'), has('note') && x.note], ['sub', t('Sous-titre'), has('sub') && x.sub], ['info', t('Dates et lieux'), (has('dates') && x.dt) || (has('hr') && x.hr) || (has('pl') && x.pl) || rows.length || x.g2], ['cat', t('Catégorie'), has('cat') && x.cat], ['over', t('Au-dessus'), x.over], ['mark', t('Logos'), x.h && x.s !== 'duel']] as [PosterSize, string, unknown][]).filter((z) => z[2]);
  return <>
    <div className="group-title">{t('Occasion')}</div>
    <div className="chips sx-scr">{POSTER_KINDS.map((k) => <button key={k.id} className={`chip${x.o === k.id ? ' on' : ''}`} aria-pressed={x.o === k.id} onClick={() => toKind(k.id)}><Ico n={k.icon as IconName} />{t(k.label)}</button>)}</div>
    <div className="group-title">{t('Style')}</div>
    <div className="sx-psts">{POSTER_STYLES.map((s) => <button key={s.id} className={x.s === s.id ? 'on' : ''} aria-pressed={x.s === s.id} onClick={() => { haptic(); put({ s: s.id }, 'look'); }}><i style={posterThumb(s.id)} /><span>{t(s.label)}</span></button>)}</div>
    <div className="sx-cols"><div>
      {two && <button className="btn secondary block sx-all" onClick={() => setPick('game')}><Ico n="calendar" />{t('Choisir le match')}</button>}
      <div className="group">{teamRow('h')}{two && teamRow('a')}</div>
      {two && x.h && x.a && <button className="btn small secondary sx-swap" onClick={() => put({ h: x.a, a: x.h, ...(x.sc ? { sc: [x.sc[1], x.sc[0]] } : {}), ...(x.ti ? { ti: [x.ti[1], x.ti[0]] as [number, number] } : {}) }, 'look')}><Ico n="transition" />{t('Inverser les équipes')}</button>}
      {x.o === 'result' && <div className="sx-pf"><label>{t('Score final')}<span className="sx-two">{N(0)}<b>–</b>{N(1)}</span></label></div>}
      {x.o === 'match' && <><div className="group-title">{t('Nombre de matchs')}</div>
        <div className="chips sx-wr">{([[undefined, t('Un seul match')], ['aller', t('Match aller')], ['retour', t('Match retour')], ['deux', t('Aller et retour')]] as const).map(([l, n]) => <button key={n} className={`chip${x.leg === l ? ' on' : ''}`} aria-pressed={x.leg === l} onClick={() => leg(l)}>{n}</button>)}</div></>}
      <div className="sx-pf">
        {has('dates') && <span className="sx-two">{D('dt', x.leg === 'deux' ? t('Date de l’aller') : two ? t('Date') : t('Du'))}{has('hr') ? hr : null}</span>}
        {has('dates') && !two && D('dt2', t('Au (facultatif)'))}
        {has('pl') && T('pl', x.leg === 'deux' ? t('Lieu de l’aller') : t('Lieu'), 60)}
        {x.leg === 'deux' && <><span className="sx-two">{G2('dt', 'date', t('Date du retour'))}{G2('hr', 'time', t('Heure'))}</span>{G2('pl', 'text', t('Lieu du retour'))}</>}
        {(x.leg === 'retour' || x.leg === 'deux') && <label>{t('Score de l’aller (s’il est joué)')}<span className="sx-two">{N(0)}<b>–</b>{N(1)}{x.sc && <button className="icon-btn" aria-label={t('Retirer')} onClick={() => put({ sc: undefined }, 'look')}><Ico n="close" /></button>}</span></label>}
      </div>
      {DATED.has(x.o) && <label className="row st-switch"><div className="grow">{t('QR code pour le calendrier')}<div className="sub">{dated ? t('On le scanne sur un écran ou une TV, sans compte.') : t('Choisis d’abord une date.')}</div></div><input type="checkbox" className="switch" disabled={!dated} checked={dated && !!x.qr} onChange={(e) => { haptic(); put({ qr: e.target.checked || undefined }, 'look'); }} /></label>}
    </div><div>
      <div className="sx-pf">{T('title', t('Titre'), 100)}</div>
      <div className="chips sx-scr">{kind.ideas.map((i) => <button key={i} className={`chip${x.title === t(i) ? ' on' : ''}`} onClick={() => put({ title: t(i) }, 'look')}>{t(i)}</button>)}</div>
      <div className="sx-pf"><span className="sx-two">{has('cat') && T('cat', t('Catégorie'), 16, 'U14')}{T('over', t('Au-dessus'), 48, two ? t('Ex. Coupe du Hainaut') : t('Ex. Le club présente'))}</span>
        {has('sub') && T('sub', t('Sous-titre'), 60)}{has('note') && T('note', t('En bas'), 100, two ? t('Ex. Venez nombreux !') : t('Ex. Réservation au bar'))}</div>
      {has('rows') && <><div className="group-title">{t('Programme')}</div><div className="sx-pf">{rows.map((r, i) => <span key={i} className="sx-two sx-row"><input className="field" maxLength={14} value={r.a} placeholder={x.o === 'week' ? t('SAM 15:00') : '18:30'} aria-label={t('Heure')} onChange={(e) => setRow(i, { a: e.target.value })} /><input className="field" maxLength={48} value={r.b} placeholder={x.o === 'week' ? 'U14 – BC Exemple' : t('Ex. Apéro')} aria-label={t('Texte')} onChange={(e) => setRow(i, { b: e.target.value })} />
        <button className="icon-btn" aria-label={t('Retirer')} onClick={() => put({ rows: rows.filter((_, j) => j !== i) })}><Ico n="close" /></button></span>)}
        <span className="sx-two">{rows.length < POSTER_ROWS && <button className="btn small secondary" onClick={() => put({ rows: [...rows, { a: '', b: '' }] })}><Ico n="plus" />{t('Ajouter une ligne')}</button>}
          {x.o === 'week' && <WeekFill x={x} put={put} clubs={clubs} />}</span></div></>}
      {sizes.length > 0 && <><div className="group-title sx-szt">{t('Taille des textes')}{x.z && <button className="btn small ghost" onClick={() => put({ z: undefined }, 'look')}>{t('Remettre')}</button>}</div>
        <div className="sx-szs">{sizes.map(([k, n]) => { const v = x.z?.[k] ?? 0, to = (d: number) => { haptic(); put({ z: { ...x.z, [k]: v + d } }, 'look'); }; return <div key={k} role="group" aria-label={n}><span className="ellipsis">{n}</span>
          <button disabled={v <= SIZE_MIN} aria-label={t('{n} : plus petit', { n })} onClick={() => to(-1)}>A</button><i aria-hidden>{v > 0 ? `+${v}` : v}</i><button disabled={v >= SIZE_MAX} aria-label={t('{n} : plus grand', { n })} onClick={() => to(1)}>A</button></div>; })}</div></>}
      <div className="group-title">{t('Couleurs')}</div>
      <div className="st-wpick sx-cols2"><label>{t('Couleur 1')}<input type="color" value={x.c1} onChange={(e) => put({ c1: e.target.value }, 'c1')} /></label><label>{t('Couleur 2')}<input type="color" value={x.c2} onChange={(e) => put({ c2: e.target.value }, 'c2')} /></label></div>
    </div></div>
    {pick === 'game' && <GameSheet played={x.o === 'result'} myTeams={myTeams} onClose={() => setPick(null)} onPick={games} />}
    {(pick === 'h' || pick === 'a') && <ClubSheet clubs={clubs} mine={myTeams} none={!two} onClose={() => setPick(null)} onPick={(c) => { const k = pick; setPick(null); setPair(null);
      set((o) => { const of = (s?: PosterTeam) => clubs.find((y) => (s?.l ? y.logo === s.l : (y.short || y.name) === s?.n)), h = k === 'h' ? c ?? undefined : of(o.h), a = !two ? undefined : k === 'a' ? c ?? undefined : of(o.a); return { ...o, ti: undefined, [k]: c ? side(c) : undefined, ...(k === 'h' || !o.h ? colors(h, a) : { c2: colors(h, a).c2 }) }; }, 'look'); }} />}
  </>;
}
const Logo = ({ x }: { x?: PosterTeam }) => <span className="fl-logo" style={{ width: 34, height: 34 }}>{x?.l ? <img src={x.l} alt="" /> : <Ico n="ball" />}</span>;

/** Match choisi, et l'autre match entre les deux mêmes équipes dans la même compétition (aller ou retour) */
interface Pair { g: Game; o?: Game; h: { club?: Club; cat?: string }; a: { club?: Club; cat?: string } }
function fill({ g, o, h, a }: Pair, leg: PosterLeg | undefined, kind: PosterKind, myTeams: number[]): Partial<PosterData> {
  // Les deux matchs sur l'affiche : l'aller d'abord, dans l'ordre de ses équipes
  const flip = leg === 'deux' && !!o && o.d < g.d, m = flip ? o! : g, n = flip ? g : o, H = flip ? a : h, A = flip ? h : a, nm = (x: { club?: Club }, f: string): PosterTeam => (x.club ? side(x.club) : { n: f });
  const mineAway = !!A.club?.teams.some((x) => myTeams.includes(x.id)) && !H.club?.teams.some((x) => myTeams.includes(x.id)), c = mineAway ? colors(A.club, H.club) : colors(H.club, A.club);
  // Affiche partagée en deux : la couleur 1 est toujours du côté de la première équipe
  const [c1, c2] = mineAway ? [c.c2, c.c1] : [c.c1, c.c2], cup = /^(coupe|beker|ch )/i.test(m.sn) ? m.sn.replace(/\s*-?\s*U\d+\w*\s*$/i, '').trim() : undefined;
  const sc: [number, number] | undefined = kind === 'result' ? (isPlayed(m) ? [m.hs!, m.as!] : [0, 0]) : leg === 'deux' ? (isPlayed(m) ? [m.hs!, m.as!] : undefined) : leg === 'retour' && o && isPlayed(o) && o.d < g.d ? (o.h === g.h ? [o.hs!, o.as!] : [o.as!, o.hs!]) : undefined;
  return { h: nm(H, m.hn), a: nm(A, m.an), c1, c2, cat: H.cat ?? A.cat, ...(cup ? { over: cup } : {}), ti: [m.h, m.a], dt: m.d, hr: /^\d\d:\d\d$/.test(m.t) ? m.t : undefined, pl: m.v || undefined, sc, leg,
    g2: leg === 'deux' ? (n ? { dt: n.d, ...(/^\d\d:\d\d$/.test(n.t) ? { hr: n.t } : {}), ...(n.v ? { pl: n.v } : {}) } : {}) : undefined };
}

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang(), { weekday: 'short', day: 'numeric', month: 'short' });
const today = () => new Date().toLocaleDateString('sv');
/** Choix du match : ses équipes d'abord, ou n'importe quel club */
/** Affiches déjà faites dans ses autres montages : une copie est ajoutée, l'originale ne change pas */
export function OldPosters({ uid, here, onClose, onPick }: { uid: string; /** montage ouvert */ here: string | null; onClose: () => void; onPick: (x: OldPoster) => void }) {
  const l = useAsync(async () => oldPosters((await getDocs(query(collection(db, 'bestofs'), where('authorUid', '==', uid)))).docs.map((d) => ({ id: d.id, ...d.data() })), here), [uid, here]), [n, setN] = useState(12);
  return <Sheet title={t('Mes affiches')} onClose={onClose}>
    {l.loading ? <Skeleton h={160} n={2} /> : l.error ? <p className="muted">{t('Action impossible. Réessaie.')}</p> : !l.data?.length ? <p className="muted">{t('Les affiches de tes autres montages apparaîtront ici.')}</p> : <>
      <p className="sx-hint">{t('Une copie est ajoutée à ce montage : tu peux la modifier, l’originale ne change pas.')}</p>
      <div className="sx-olds">{l.data.slice(0, n).map((x) => <button key={x.key} onClick={() => onPick(x)}><Mini x={x} /><b className="ellipsis">{[x.p.h?.n, x.p.a?.n].filter(Boolean).join(' – ') || x.p.title || t('Affiche animée')}</b><span className="ellipsis">{x.from || t('Montage sans titre')}</span></button>)}</div>
      {l.data.length > n && <button className="btn secondary block mt" onClick={() => setN(n + 12)}>{t('Voir plus')}</button>}</>}
  </Sheet>;
}
/** L'affiche telle qu'elle est (sans mouvement), dessinée quand elle arrive à l'écran */
function Mini({ x }: { x: OldPoster }) {
  const r = useRef<HTMLElement>(null), [on, setOn] = useState(false);
  useEffect(() => { const o = new IntersectionObserver((e) => { if (e.some((y) => y.isIntersecting)) { setOn(true); o.disconnect(); } }, { rootMargin: '200px' }); o.observe(r.current!); return () => o.disconnect(); }, []);
  return <i ref={r} style={posterThumb(x.p.s)}>{on && <Drawn spec={{ p: x.p, d: 5 }} format="v" draw={(f) => f(3.75)} onReady={() => {}} />}</i>;
}
function GameSheet({ played, myTeams, onClose, onPick }: { played: boolean; myTeams: number[]; onClose: () => void; onPick: (p: Pair) => void }) {
  const idx = useAsync(() => teamIndex(), []), [club, setClub] = useState<Club | null>(null), [past, setPast] = useState(played), [team, setTeam] = useState(0), [other, setOther] = useState(false);
  const mine = useMemo(() => myTeams.filter((x) => idx.data?.has(x)), [idx.data, myTeams.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useAsync(async () => { if (!idx.data) return []; const ids = club ? [club.id] : [...new Set(mine.map((x) => idx.data!.get(x)!.club.id))]; const l = await Promise.all(ids.map((x) => loadClub(x).catch(() => null))); return [...new Map(l.flatMap((x) => x?.games ?? []).map((g) => [g.id, g])).values()]; }, [idx.data, club?.id, mine.join()]);
  const on = club ? (team ? [team] : club.teams.map((x) => x.id)) : team ? [team] : mine, now = today();
  const l = (all.data ?? []).filter((g) => (on.includes(g.h) || on.includes(g.a)) && (past ? isPlayed(g) : !isPlayed(g) && g.d >= now)).sort((a, b) => (past ? -1 : 1) * `${a.d}${a.t}`.localeCompare(`${b.d}${b.t}`)).slice(0, 40);
  const go = (g: Game) => { haptic(); const s = (id: number) => { const e = idx.data?.get(id); return { club: e?.club, cat: e ? catOf(e.team) : undefined }; }, o = (all.data ?? []).filter((y) => y.id !== g.id && y.sn === g.sn && ((y.h === g.a && y.a === g.h) || (y.h === g.h && y.a === g.a))).sort((a, b) => Math.abs(Date.parse(a.d) - Date.parse(g.d)) - Math.abs(Date.parse(b.d) - Date.parse(g.d)))[0]; onPick({ g, o, h: s(g.h), a: s(g.a) }); };
  if (other || (idx.data && !mine.length && !club)) return <ClubSheet clubs={[...new Set([...(idx.data?.values() ?? [])].map((x) => x.club))]} mine={myTeams} onClose={() => (mine.length ? setOther(false) : onClose())} onPick={(c) => { setClub(c); setTeam(0); setOther(false); }} />;
  const chips = club ? club.teams.map((x) => ({ id: x.id, n: teamLabel(x) })) : mine.map((x) => ({ id: x, n: teamLabel(idx.data!.get(x)!.team) }));
  return <Sheet title={t('Choisir le match')} onClose={onClose}>
    <div className="seg">{([[false, t('À venir')], [true, t('Joués')]] as const).map(([k, n]) => <button key={n} className={past === k ? 'on' : ''} onClick={() => setPast(k)}>{n}</button>)}</div>
    <div className="chips sx-scr mt">{chips.length > 1 && <button className={`chip${!team ? ' on' : ''}`} onClick={() => setTeam(0)}>{club ? club.short || club.name : t('Mes équipes')}</button>}{chips.map((c) => <button key={c.id} className={`chip${team === c.id ? ' on' : ''}`} onClick={() => setTeam(c.id)}>{c.n}</button>)}<button className="chip" onClick={() => setOther(true)}><Ico n="search" />{t('Autre club')}</button></div>
    {all.loading || idx.loading ? <Skeleton h={60} n={4} /> : !l.length ? <p className="muted">{past ? t('Aucun match joué trouvé.') : t('Aucun match à venir trouvé.')}</p>
      : <div className="group mt">{l.map((g) => <button key={g.id} className="row" onClick={() => go(g)}><div className="grow" style={{ minWidth: 0 }}><span className="ellipsis" style={{ display: 'block' }}>{g.hn} – {g.an}</span><div className="sub">{day(g.d)} · {past ? `${g.hs} – ${g.as}` : g.t} · {g.sn}</div></div><span className="chev">›</span></button>)}</div>}
  </Sheet>;
}

function ClubSheet({ clubs, mine, none, onClose, onPick }: { clubs: Club[]; mine: number[]; none?: boolean; onClose: () => void; onPick: (c: Club | null) => void }) {
  const [q, setQ] = useState(''), n = normalize(q.trim());
  const l = (n ? clubs.filter((c) => normalize(`${c.name} ${c.short} ${c.city}`).includes(n)) : clubs.filter((c) => c.teams.some((x) => mine.includes(x.id)))).slice(0, 30);
  return <Sheet title={t('Choisir le club')} onClose={onClose}>
    <input className="field" type="search" autoFocus value={q} placeholder={t('Nom ou ville du club')} aria-label={t('Nom ou ville du club')} onChange={(e) => setQ(e.target.value)} />
    <div className="group mt">{none && <button className="row" onClick={() => onPick(null)}><Logo /><div className="grow">{t('Aucun club')}</div></button>}
      {l.map((c) => <button key={c.id} className="row" onClick={() => onPick(c)}><Logo x={side(c)} /><div className="grow" style={{ minWidth: 0 }}><span className="ellipsis" style={{ display: 'block' }}>{c.short || c.name}</span><div className="sub">{c.city}</div></div><span className="chev">›</span></button>)}</div>
    {n && !l.length ? <p className="muted">{t('Aucun club trouvé.')}</p> : null}
  </Sheet>;
}

/** Programme : les prochains matchs à domicile du club de l'affiche, sur les deux jours du premier week-end (ou aux dates choisies) */
function WeekFill({ x, put, clubs }: { x: PosterData; put: (p: Partial<PosterData>, tag?: string) => void; clubs: Club[] }) {
  const [busy, setBusy] = useState(false), club = clubs.find((c) => (x.h?.l ? c.logo === x.h.l : (c.short || c.name) === x.h?.n)); if (!club) return null;
  const go = async () => {
    setBusy(true);
    try {
      const { games } = await loadClub(club.id), idx = await loadIndex(), own = new Map(club.teams.map((y) => [y.id, y])), from = x.dt && x.dt >= today() ? x.dt : today();
      const home = games.filter((g) => own.has(g.h) && !own.has(g.a) && !isPlayed(g) && g.d >= from).sort((a, b) => `${a.d}${a.t}`.localeCompare(`${b.d}${b.t}`)), d0 = home[0]?.d; if (!d0) return;
      const end = x.dt === d0 && x.dt2 ? x.dt2 : new Date(Date.parse(`${d0}T12:00:00Z`) + (new Date(`${d0}T12:00:00Z`).getUTCDay() === 6 ? 864e5 : 0)).toISOString().slice(0, 10), l = home.filter((g) => g.d <= end).slice(0, POSTER_ROWS), last = l.at(-1)!.d;
      const wd = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lang(), { weekday: 'short', timeZone: 'UTC' }).replace('.', '').toUpperCase(), opp = (id: number, f: string) => { const c = idx.clubs.find((y) => y.teams.some((z) => z.id === id)); return c ? c.short || c.name : f; };
      put({ dt: d0, dt2: last > d0 ? last : undefined, pl: l.every((g) => g.v === l[0].v) ? l[0].v || undefined : undefined, rows: l.map((g) => ({ a: `${last > d0 ? `${wd(g.d)} ` : ''}${g.t}`, b: `${catOf(own.get(g.h)!)} – ${opp(g.a, g.an)}`.slice(0, 48) })) }, 'look');
    } finally { setBusy(false); }
  };
  return <button className="btn small secondary" disabled={busy} onClick={() => void go()}><Ico n="calendar" />{t('Remplir avec nos matchs à domicile')}</button>;
}

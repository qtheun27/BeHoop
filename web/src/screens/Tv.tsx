// BeHoop TV (behoop.be/tv → #/tv) : page pour télévision, pilotée à la télécommande (flèches, OK, retour).
// 1) Sans appareil connecté : un code (et son QR code) à confirmer dans l'appli (Profil › BeHoop TV).
// 2) « Ma TV » : dernières vidéos, puis une rangée par équipe (saison au choix) et les Moments ; lecture plein écran,
//    gauche/droite = 10 s, haut/bas = quart-temps précédent/suivant, OK = pause.
// 3) « Écran du club » : défilement automatique (résultats, prochains matchs, classements, vidéos du club).
// L'appareil n'a pas de compte : identifiant gardé dans ce navigateur, déconnectable depuis le profil.
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import qrcode from 'qrcode-generator';
import { WORKER_URL } from '../lib/config';
import { mediaUrl } from '../lib/api';
import { hideSplash } from '../lib/splash';
import { teamIndex, teamLabel, loadClub, loadSerie, isPlayed, ranked, type Game, type Club, type Standing } from '../lib/data';
import { clubColors } from '../lib/theme';
import { Logo } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t, lang } from '../lib/i18n';
import { seasonOf } from '../../../shared/ytBehoop';
import { thumbKey } from '../../../shared/library';
import type { LiveStats } from '../lib/stats';
import { TeamDash } from '../club/TeamDash';
import { StatBoard, rowOf, type BoardRow } from '../club/StatBoard';
import { seasonByPlayer } from '../club/teamStats';
import { thOf } from '../club/thresholds';
import { thDefault } from '../club/catProfile';

const KEY = 'behoop.tv';
const read = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
const write = (v: string) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* navigateur sans stockage */ } };
const post = async <T,>(path: string, body: unknown, device?: string): Promise<T> => {
  const r = await fetch(`${WORKER_URL}/api${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(device ? { Authorization: `TV ${device}` } : {}) }, body: JSON.stringify(body) });
  if (r.status === 401) throw new Error('UNLINKED');
  if (!r.ok) throw new Error((await r.text().catch(() => '')) || `Erreur ${r.status}`);
  return r.json() as Promise<T>;
};

interface Side { name: string; logo: string | null; color: string | null }
export interface TvVideo { id: string; title: string; date: string; season: string; teamIds: number[]; youth: boolean; poster: string | null; master: string; duration: number;
  chapters: { title: string; start: number; end: number }[]; home: Side | null; away: Side | null; score: [number, number] | null }
export interface TvMoment { id: string; video: string; title: string; key: string; poster: string | null; duration: number; teamIds: number[]; date: string }
export interface TvPhoto { id: string; keys: string[]; date: string; season: string; teamIds: number[]; text: string }
export interface TvStats { teamId: number; th: unknown; sheets: LiveStats[] }
export interface Feed { mode: 'foyer' | 'club'; name: string | null; clubId: number | null; teams: number[]; videos: TvVideo[]; moments: TvMoment[]; photos?: TvPhoto[]; stats?: TvStats[] }
type Playing = { kind: 'video'; v: TvVideo } | { kind: 'moment'; list: TvMoment[]; i: number };
type Open = Playing | { kind: 'photos'; list: TvPhoto[]; i: number } | { kind: 'stats'; s: TvStats };

const BACK = new Set(['Escape', 'Backspace', 'GoBack', 'BrowserBack']);
const isBack = (e: KeyboardEvent) => BACK.has(e.key) || e.keyCode === 461 || e.keyCode === 10009;
/** Dates et heure dans la langue de l'appli (pas celle du navigateur de la TV, souvent en anglais) */
const loc = () => ({ fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' } as Record<string, string>)[lang()] ?? 'fr-BE';
/** Plein écran (cache la barre du navigateur de la TV), si le navigateur le permet */
const canFull = () => { try { return !!document.fullscreenEnabled; } catch { return false; } };
const enterFull = () => { try { if (canFull() && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); } catch { /* non pris en charge */ } };
const fmtDate = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const clock = (s: number) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`; };

export default function Tv() {
  const [device, setDevice] = useState(read);
  useEffect(() => {
    hideSplash(() => []);
    document.documentElement.classList.add('tv-mode');
    return () => document.documentElement.classList.remove('tv-mode');
  }, []);
  const unlink = useCallback(() => { write(''); setDevice(''); }, []);
  return device ? <Linked device={device} onUnlinked={unlink} /> : <Pairing onLinked={(d) => { write(d); setDevice(d); }} />;
}

/* ---------------- Appairage ---------------- */
function Pairing({ onLinked }: { onLinked: (device: string) => void }) {
  const [p, setP] = useState<{ code: string; secret: string; exp: number } | null>(null);
  const [err, setErr] = useState('');
  const [n, setN] = useState(0); // nouveau code
  useEffect(() => {
    let on = true, timer = 0;
    setErr('');
    post<{ code: string; secret: string; ttl: number }>('/tv/code', {}).then((r) => {
      if (!on) return;
      setP({ code: r.code, secret: r.secret, exp: Date.now() + r.ttl });
      const poll = async () => {
        if (!on) return;
        try {
          const x = await post<{ device?: string; expired?: boolean }>('/tv/poll', { code: r.code, secret: r.secret });
          if (x.device) { onLinked(x.device); return; }
          if (x.expired) { setN((k) => k + 1); return; }
        } catch { /* réseau : on réessaie */ }
        timer = window.setTimeout(poll, 3000);
      };
      timer = window.setTimeout(poll, 3000);
    }).catch((e) => on && setErr(String(e.message || e)));
    return () => { on = false; clearTimeout(timer); };
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // Code expiré sans réponse : un nouveau
  useEffect(() => { if (!p) return; const k = setTimeout(() => setN((x) => x + 1), Math.max(1000, p.exp - Date.now())); return () => clearTimeout(k); }, [p]);
  const url = p ? `${location.origin}/app/#/profil?tv=${p.code}` : '';
  const svg = useMemo(() => { if (!url) return ''; const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }, [url]);
  return (
    <main className="tv tv-pair">
      <div className="tv-pair-l">
        <Logo size={72} />
        <h1>BeHoop TV</h1>
        <ol>
          <li>{t('Ouvre BeHoop sur ton téléphone.')}</li>
          <li>{t('Va dans Profil › BeHoop TV.')}</li>
          <li>{t('Tape ce code, ou scanne le QR code :')}</li>
        </ol>
        {p ? <div className="tv-code" aria-label={p.code.split('').join(' ')}>{p.code.slice(0, 3)} {p.code.slice(3)}</div> : <div className="tv-code off">{err ? '' : '··· ···'}</div>}
        {err ? <p className="tv-err">{err}</p> : <p className="tv-muted">{t('Le code change toutes les 10 minutes.')}</p>}
        {err && <button className="tv-btn" data-tvf autoFocus onClick={() => setN((k) => k + 1)}>{t('Réessayer')}</button>}
      </div>
      <div className="tv-qr" aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />
    </main>
  );
}

/* ---------------- TV connectée ---------------- */
function Linked({ device, onUnlinked }: { device: string; onUnlinked: () => void }) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let on = true;
    const load = () => post<Feed>('/tv/feed', {}, device).then((f) => { if (on) { setFeed(f); setErr(''); } })
      .catch((e) => { if (!on) return; if (e.message === 'UNLINKED') onUnlinked(); else setErr(t('BeHoop est injoignable. Nouvel essai dans une minute.')); });
    load();
    const i = setInterval(load, 20 * 60 * 1000); // nouvelles vidéos et cookie de lecture renouvelé
    return () => { on = false; clearInterval(i); };
  }, [device]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!err) return; const k = setTimeout(() => post<Feed>('/tv/feed', {}, device).then(setFeed).then(() => setErr('')).catch(() => {}), 60_000); return () => clearTimeout(k); }, [err, device]);
  if (!feed) return <main className="tv tv-center">{err ? <p className="tv-err">{err}</p> : <div className="tv-spin" aria-label={t('Chargement')} />}</main>;
  return feed.mode === 'club' ? <ClubScreen feed={feed} /> : <Home feed={feed} />;
}

/** Navigation aux flèches entre les éléments [data-tvf] (le plus proche dans la direction demandée) */
function useSpatialNav(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      const dir = ({ ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' } as Record<string, string>)[e.key];
      if (!dir) return;
      const all = [...document.querySelectorAll<HTMLElement>('[data-tvf]')].filter((el) => el.offsetParent !== null);
      const cur = document.activeElement as HTMLElement;
      e.preventDefault();
      if (!all.includes(cur)) { all[0]?.focus(); return; }
      const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      let best: HTMLElement | null = null, bd = Infinity;
      for (const el of all) {
        if (el === cur) continue;
        const b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
        const h = dir === 'l' || dir === 'r';
        if (!(dir === 'l' ? dx < -4 : dir === 'r' ? dx > 4 : dir === 'u' ? dy < -4 : dy > 4)) continue;
        const d = (h ? Math.abs(dx) : Math.abs(dy)) + (h ? Math.abs(dy) * 4 : Math.abs(dx) * 0.6);
        if (d < bd) { bd = d; best = el; }
      }
      if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); }
    };
    // Navigateur de TV avec curseur (télécommande en mode pointeur) : l'élément survolé prend le cadre orange
    const over = (e: MouseEvent) => { const el = (e.target as HTMLElement)?.closest?.('[data-tvf]') as HTMLElement | null; if (el && el !== document.activeElement) el.focus({ preventScroll: true }); };
    addEventListener('keydown', on); addEventListener('mouseover', over);
    return () => { removeEventListener('keydown', on); removeEventListener('mouseover', over); };
  }, [active]);
}

function useNow(ms = 30_000) { const [n, set] = useState(Date.now()); useEffect(() => { const i = setInterval(() => set(Date.now()), ms); return () => clearInterval(i); }, [ms]); return n; }
function FullBtn() {
  const [on, set] = useState(() => !!document.fullscreenElement);
  useEffect(() => { const f = () => set(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  if (on) return null;
  return <button className="tv-btn ghost tv-fullbtn" data-tvf onClick={enterFull}><Ico n="expand" />{t('Plein écran')}</button>;
}
const TopBar = ({ right }: { right?: React.ReactNode }) => {
  const now = useNow();
  return <header className="tv-top"><Logo size={44} /><b className="tv-brand">TV</b><span className="grow" />{right}{canFull() && <FullBtn />}<span className="tv-clock">{new Date(now).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' })}</span></header>;
};

function useTeamNames() {
  const [m, set] = useState<Map<number, { team: { cat: string; name: string; ag: string }; club: Club }> | null>(null);
  useEffect(() => { teamIndex().then(set).catch(() => set(new Map())); }, []);
  return (id: number) => { const x = m?.get(id); return x ? `${x.club.short || x.club.name} · ${teamLabel(x.team)}` : ''; };
}

/* ---------------- « Ma TV » ---------------- */
function Home({ feed }: { feed: Feed }) {
  const name = useTeamNames();
  const photos = feed.photos ?? [], stats = feed.stats ?? [];
  const seasons = useMemo(() => [...new Set([...feed.videos.map((v) => v.season), ...photos.map((p) => p.season),
    ...stats.flatMap((x) => x.sheets.map((sh) => seasonOf(sh.date ?? '')))])].sort().reverse(), [feed]); // eslint-disable-line react-hooks/exhaustive-deps
  const [season, setSeason] = useState(seasons[0] ?? '');
  const [play, setPlay] = useState<Open | null>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  useSpatialNav(!play);
  // Focus sur la première carte (réessayé tant que l'écran d'ouverture la masque encore)
  useEffect(() => {
    if (play) return;
    let n = 0, k = 0;
    const tryFocus = () => {
      if ((document.activeElement as HTMLElement | null)?.hasAttribute?.('data-tvf')) return;
      (lastFocus.current ?? document.querySelector<HTMLElement>('[data-tvf]'))?.focus({ preventScroll: true });
      if (++n < 25) k = window.setTimeout(tryFocus, 200);
    };
    tryFocus();
    return () => clearTimeout(k);
  }, [play]);
  const open = (p: Open) => { lastFocus.current = document.activeElement as HTMLElement; enterFull(); setPlay(p); };
  const inSeason = feed.videos.filter((v) => v.season === season);
  const rows = feed.teams.map((tid) => ({ tid, list: inSeason.filter((v) => v.teamIds.includes(tid)) })).filter((r) => r.list.length);
  const moments = feed.moments.filter((m) => !season || feed.videos.find((v) => v.id === m.video)?.season === season);
  const pics = photos.filter((p) => p.season === season);
  const st = stats.map((x) => ({ ...x, sheets: x.sheets.filter((sh) => seasonOf(sh.date ?? '') === season) })).filter((x) => x.sheets.length);
  const nothing = !feed.videos.length && !photos.length && !stats.length;
  let first = true; const af = () => { const f = first; first = false; return f; };
  return (
    <main className="tv">
      <TopBar right={feed.name ? <span className="tv-who">{feed.name}</span> : null} />
      {seasons.length > 1 && <div className="tv-seasons">{seasons.map((s) => <button key={s} data-tvf className={`tv-chip${s === season ? ' on' : ''}`} onClick={() => setSeason(s)}>{t('Saison {s}', { s })}</button>)}</div>}
      {nothing && <div className="tv-empty"><Ico n="video" size={64} /><h2>{t('Pas encore de vidéo')}</h2><p>{t('Les vidéos des matchs de tes équipes apparaîtront ici dès qu’elles sont prêtes dans BeHoop.')}</p></div>}
      {st.length > 0 && <Row title={t('Stats de mes équipes')}>{st.map((x) => <StatsCard key={x.teamId} name={name(x.teamId) || t('Équipe')} n={x.sheets.length} autoFocus={af()} onOpen={() => open({ kind: 'stats', s: x })} />)}</Row>}
      {inSeason.length > 0 && <Row title={t('Dernières vidéos')}>{inSeason.slice(0, 12).map((v) => <VideoCard key={v.id} v={v} autoFocus={af()} onOpen={() => open({ kind: 'video', v })} />)}</Row>}
      {moments.length > 0 && <Row title={t('Moments')}>{moments.slice(0, 20).map((m, i) => <MomentCard key={m.id} m={m} onOpen={() => open({ kind: 'moment', list: moments, i })} />)}</Row>}
      {pics.length > 0 && <Row title={t('Photos')}>{pics.map((p, i) => <PhotoCard key={p.id} p={p} label={name(p.teamIds[0])} autoFocus={af()} onOpen={() => open({ kind: 'photos', list: pics, i })} />)}</Row>}
      {rows.map((r) => <Row key={r.tid} title={name(r.tid) || t('Équipe')}>{r.list.map((v) => <VideoCard key={v.id} v={v} onOpen={() => open({ kind: 'video', v })} />)}</Row>)}
      {play && (play.kind === 'video' || play.kind === 'moment') && <Player p={play} onClose={() => setPlay(null)} onMoment={(i) => setPlay(play.kind === 'moment' ? { ...play, i } : play)} />}
      {play?.kind === 'photos' && <PhotoView list={play.list} start={play.i} onClose={() => setPlay(null)} />}
      {play?.kind === 'stats' && <StatsView s={play.s} name={name(play.s.teamId) || t('Équipe')} onClose={() => setPlay(null)} />}
    </main>
  );
}

const Img = ({ k, alt = '' }: { k: string; alt?: string }) => {
  const [src, setSrc] = useState(mediaUrl(thumbKey(k)));
  return <img src={src} alt={alt} loading="lazy" onError={() => { const full = mediaUrl(k); if (src !== full) setSrc(full); }} />;
};
function PhotoCard({ p, label, onOpen, autoFocus }: { p: TvPhoto; label: string; onOpen: () => void; autoFocus?: boolean }) {
  return (
    <button className="tv-card" data-tvf autoFocus={autoFocus} onClick={onOpen}>
      <span className="tv-poster"><Img k={p.keys[0]} />{p.keys.length > 1 && <span className="tv-dur"><Ico n="image" size={14} /> {p.keys.length}</span>}</span>
      <span className="tv-card-t">{p.text || label || t('Photos')}</span>
      <span className="tv-card-s">{fmtDate(p.date)}</span>
    </button>
  );
}
function StatsCard({ name, n, onOpen, autoFocus }: { name: string; n: number; onOpen: () => void; autoFocus?: boolean }) {
  return (
    <button className="tv-card" data-tvf autoFocus={autoFocus} onClick={onOpen}>
      <span className="tv-poster tv-statposter"><Ico n="stats" size={56} /><b>{t('Tableau de bord')}</b></span>
      <span className="tv-card-t">{name}</span>
      <span className="tv-card-s">{t('{n} feuilles de stats', { n })}</span>
    </button>
  );
}

/** Photos plein écran : gauche / droite, défilement automatique (OK : pause) */
function PhotoView({ list, start, onClose }: { list: TvPhoto[]; start: number; onClose: () => void }) {
  const all = useMemo(() => list.flatMap((p) => p.keys.map((k) => ({ k, p }))), [list]);
  const [i, setI] = useState(() => all.findIndex((x) => x.p === list[start])), [paused, setPaused] = useState(false);
  const go = (d: number) => setI((x) => (x + d + all.length) % all.length);
  useEffect(() => { if (paused) return; const k = setTimeout(() => go(1), 6000); return () => clearTimeout(k); }, [i, paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (isBack(e)) onClose(); else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(-1); else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(1);
      else if (e.key === 'Enter' || e.key === ' ') setPaused((x) => !x); else return;
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', on, true); return () => removeEventListener('keydown', on, true);
  });
  const cur = all[Math.max(0, i)];
  if (!cur) return null;
  return (
    <div className="tv-player tv-photos show" onClick={() => go(1)}>
      <img src={mediaUrl(cur.k)} alt="" />
      <div className="tv-ov"><div className="tv-ov-top"><button className="tv-btn ghost" onClick={(e) => { e.stopPropagation(); onClose(); }}><Ico n="close" />{t('Retour')}</button>
        <h2>{cur.p.text}</h2><span className="tv-muted">{fmtDate(cur.p.date)}</span></div>
        <div className="tv-ov-row"><span>{i + 1} / {all.length}</span><span className="grow" />{paused && <b>{t('Pause')}</b>}<span className="tv-muted">{t('Gauche / droite : photo précédente / suivante · OK : pause')}</span></div></div>
    </div>
  );
}

/** Coach : tableau de bord de l'équipe et tableau des joueurs (comme dans BeHoop), en grand */
function StatsView({ s, name, onClose }: { s: TvStats; name: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cat, setCat] = useState<string | null>(null);
  useEffect(() => { teamIndex().then((m) => setCat(m.get(s.teamId)?.team.cat ?? null)).catch(() => {}); }, [s.teamId]);
  const [per, setPer] = useState<'moy' | 'tot'>('moy');
  const sheets = s.sheets.filter((x) => !x.friendly).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const th = thOf(s.th, thDefault(cat));
  const season = seasonByPlayer(sheets, { roster: [], links: {} }, (p) => p.k);
  const names = new Map<string, { n: string; name: string }>();
  for (const sh of [...sheets].reverse()) for (const p of sh.roster) names.set(p.k, { n: p.n, name: p.name });
  const rows: BoardRow[] = [...season.entries()].map(([k, se]) => rowOf(k, names.get(k)?.name ?? '?', names.get(k)?.name ?? '?', names.get(k)?.n ?? '', se));
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = ref.current!;
      if (isBack(e)) onClose(); else if (e.key === 'ArrowDown') el.scrollBy({ top: 260, behavior: 'smooth' }); else if (e.key === 'ArrowUp') el.scrollBy({ top: -260, behavior: 'smooth' });
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter') setPer((x) => (x === 'moy' ? 'tot' : 'moy')); else return;
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', on, true); return () => removeEventListener('keydown', on, true);
  }, [onClose]);
  return (
    <div className="tv-full tv-statsview" ref={ref}>
      <div className="tv-ov-top"><button className="tv-btn ghost" onClick={onClose}><Ico n="close" />{t('Retour')}</button><h2>{name}</h2><span className="grow" />
        <div className="seg mini" role="tablist">{([['moy', 'Par match'], ['tot', 'Total']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={per === k} className={per === k ? 'on' : ''} onClick={() => setPer(k)}>{t(l)}</button>)}</div></div>
      <TeamDash sheets={sheets} th={th} />
      {rows.length > 0 && <StatBoard rows={rows} per={per} th={th} mode="tableau" link={() => undefined} />}
      <p className="tv-muted">{t('Haut / bas : faire défiler · Gauche / droite : par match ou total · Retour : fermer')}</p>
    </div>
  );
}

/** Rangée défilante ; avec un curseur, flèches aux bords pour voir la suite */
function Row({ title, children }: { title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const upd = () => { const el = ref.current; if (!el) return; const l = el.scrollLeft > 8, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 8; setEdge((o) => (o.l === l && o.r === r ? o : { l, r })); };
  useEffect(() => { upd(); addEventListener('resize', upd); return () => removeEventListener('resize', upd); });
  const by = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <section className="tv-row"><h2>{title}</h2>
      <div className="tv-strip-wrap">
        {edge.l && <button className="tv-scroll l" tabIndex={-1} aria-label={t('Précédent')} onClick={() => by(-1)}>‹</button>}
        <div className="tv-strip" ref={ref} onScroll={upd}>{children}</div>
        {edge.r && <button className="tv-scroll r" tabIndex={-1} aria-label={t('Suivant')} onClick={() => by(1)}>›</button>}
      </div>
    </section>
  );
}
function VideoCard({ v, onOpen, autoFocus }: { v: TvVideo; onOpen: () => void; autoFocus?: boolean }) {
  return (
    <button className="tv-card" data-tvf autoFocus={autoFocus} onClick={onOpen}>
      <span className="tv-poster">{v.poster && <img src={mediaUrl(v.poster)} alt="" loading="lazy" />}
        {v.duration > 0 && <span className="tv-dur">{clock(v.duration)}</span>}</span>
      <span className="tv-card-t">{v.home && v.away ? <>{v.home.name} <b>{v.score ? `${v.score[0]}–${v.score[1]}` : '–'}</b> {v.away.name}</> : v.title}</span>
      <span className="tv-card-s">{fmtDate(v.date)}</span>
    </button>
  );
}
function MomentCard({ m, onOpen }: { m: TvMoment; onOpen: () => void }) {
  return (
    <button className="tv-card tv-moment" data-tvf onClick={onOpen}>
      <span className="tv-poster">{m.poster && <img src={mediaUrl(m.poster)} alt="" loading="lazy" />}<span className="tv-dur">{clock(m.duration)}</span></span>
      <span className="tv-card-t">{m.title || t('Moment')}</span>
    </button>
  );
}

/* ---------------- Lecteur plein écran ---------------- */
/** Branche un flux HLS : hls.js d'abord (navigateurs de TV : leur lecteur HLS natif n'envoie pas toujours
 *  le cookie d'accès), le lecteur natif seulement sans MediaSource (iPhone, Apple TV). */
function attachHls(el: HTMLVideoElement, src: string, start: number, onErr: (c: string) => void) {
  let hls: any = null, gone = false;
  const native = () => {
    el.addEventListener('loadedmetadata', () => { if (start) el.currentTime = start; }, { once: true });
    el.src = src; el.play().catch(() => {});
  };
  const mse = typeof window !== 'undefined' && ('MediaSource' in window || 'ManagedMediaSource' in window);
  if (!mse && el.canPlayType('application/vnd.apple.mpegurl')) native();
  else import('hls.js').then(({ default: Hls }) => {
    if (gone) return;
    if (!Hls.isSupported()) { if (el.canPlayType('application/vnd.apple.mpegurl')) native(); else onErr('hls'); return; }
    hls = new Hls({ xhrSetup: (x) => { x.withCredentials = true; }, startPosition: start, capLevelToPlayerSize: true });
    hls.on(Hls.Events.ERROR, (_: unknown, d: any) => { if (d?.fatal) onErr(`${d.type}/${d.details}${d.response?.code ? `/${d.response.code}` : ''}`); });
    hls.loadSource(src); hls.attachMedia(el); el.play().catch(() => {});
  }).catch(() => onErr('load'));
  return () => { gone = true; hls?.destroy(); };
}

function Player({ p, onClose, onMoment }: { p: Playing; onClose: () => void; onMoment: (i: number) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0), [paused, setPaused] = useState(false), [err, setErr] = useState(''), [show, setShow] = useState(true), [poke, setPoke] = useState(0);
  const v = p.kind === 'video' ? p.v : null, m = p.kind === 'moment' ? p.list[p.i] : null;
  const chapters = v?.chapters ?? [];
  const dur = v?.duration || m?.duration || 0;
  useEffect(() => {
    const el = ref.current!; setErr('');
    if (m) { el.src = mediaUrl(m.key); el.play().catch(() => {}); return; }
    // Commence au premier quart-temps (on passe l'avant-match)
    if (v) return attachHls(el, mediaUrl(v.master), chapters.find((c) => /^Q|^1/.test(c.title))?.start ?? 0, setErr);
  }, [v?.id, m?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShow(true); if (paused) return; const k = setTimeout(() => setShow(false), 4000); return () => clearTimeout(k); }, [poke, paused]);
  const cur = chapters.findIndex((c) => time >= c.start && time < c.end);
  const seek = (x: number) => { const el = ref.current!; el.currentTime = Math.max(0, Math.min((el.duration || dur) - 0.5, x)); setPoke((k) => k + 1); };
  const toggle = () => { const el = ref.current!; if (el.paused) el.play().catch(() => {}); else el.pause(); setPoke((k) => k + 1); };
  const chapter = (d: 1 | -1) => {
    if (m) { const i = p.kind === 'moment' ? p.i + d : 0; if (p.kind === 'moment' && i >= 0 && i < p.list.length) onMoment(i); return; }
    if (!chapters.length) return seek(time + d * 60);
    // Haut : début du quart-temps en cours (ou le précédent si on vient d'y entrer) ; bas : le suivant
    const i = d > 0 ? cur + 1 : time - (chapters[cur]?.start ?? 0) > 3 ? cur : cur - 1;
    const c = chapters[Math.max(0, Math.min(chapters.length - 1, i))];
    if (c) seek(c.start);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (isBack(e)) { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      const k = e.key;
      if (k === 'ArrowLeft') seek(time - 10); else if (k === 'ArrowRight') seek(time + 10);
      else if (k === 'ArrowUp') chapter(-1); else if (k === 'ArrowDown') chapter(1);
      else if (k === 'Enter' || k === ' ' || k === 'MediaPlayPause') toggle();
      else { setPoke((x) => x + 1); return; }
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', on, true);
    return () => removeEventListener('keydown', on, true);
  });
  const title = v ? (v.home && v.away ? `${v.home.name} ${v.score ? `${v.score[0]}–${v.score[1]}` : '–'} ${v.away.name}` : v.title) : m?.title || t('Moment');
  return (
    <div className={`tv-player${show ? ' show' : ''}${m ? ' vertical' : ''}`} onMouseMove={() => setPoke((k) => k + 1)}>
      <video ref={ref} playsInline crossOrigin="use-credentials" poster={(v?.poster || m?.poster) ? mediaUrl((v?.poster || m?.poster)!) : undefined}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onPlay={() => setPaused(false)} onCanPlay={(e) => setPaused(e.currentTarget.paused)} onPause={() => setPaused(true)} onClick={toggle}
        onError={(e) => { if (!v || e.currentTarget.src) setErr(`media/${e.currentTarget.error?.code ?? '?'}`); }}
        onEnded={() => { if (p.kind === 'moment' && p.i + 1 < p.list.length) onMoment(p.i + 1); else onClose(); }} />
      {err ? <div className="tv-perr"><b>{t('Cette vidéo ne se lance pas sur cet écran.')}</b><span>{t('Réessaie, ou regarde-la dans BeHoop sur ton téléphone.')}</span><small>{err}</small></div>
        : paused && <button className="tv-bigplay" tabIndex={-1} aria-label={t('Lecture')} onClick={toggle}><Ico n="play" /></button>}
      <div className="tv-ov">
        <div className="tv-ov-top"><button className="tv-btn ghost" onClick={onClose}><Ico n="close" />{t('Retour')}</button><h2>{title}</h2>{v && <span className="tv-muted">{fmtDate(v.date)}</span>}</div>
        <div className="tv-ov-bot">
          {chapters.length > 1 && <div className="tv-chaps">{chapters.map((c, i) => <button key={i} className={`tv-chip${i === cur ? ' on' : ''}`} onClick={() => seek(c.start)}>{c.title}</button>)}</div>}
          <div className="tv-bar" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * dur); }}><i style={{ width: `${dur ? Math.min(100, (time / dur) * 100) : 0}%` }} />{chapters.slice(1).map((c, i) => <b key={i} style={{ left: `${(c.start / dur) * 100}%` }} />)}</div>
          <div className="tv-ov-row">
            <button className="tv-btn ghost" onClick={() => chapter(-1)}>{m ? t('Précédent') : t('Quart-temps précédent')}</button>
            <button className="tv-btn ghost" onClick={() => seek(time - 10)}>−10 s</button>
            <button className="tv-btn" onClick={toggle} aria-label={paused ? t('Lecture') : t('Pause')}><Ico n={paused ? 'play' : 'pause'} /></button>
            <button className="tv-btn ghost" onClick={() => seek(time + 10)}>+10 s</button>
            <button className="tv-btn ghost" onClick={() => chapter(1)}>{m ? t('Suivant') : t('Quart-temps suivant')}</button>
            <span>{clock(time)} / {clock(dur)}</span><span className="grow" />
            <span className="tv-muted">{m ? t('Gauche / droite : 10 s · Haut / bas : Moment précédent / suivant · OK : pause') : t('Gauche / droite : 10 s · Haut / bas : quart-temps · OK : pause')}</span></div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Écran du club (défilement automatique) ---------------- */
type Slide = { k: 'results' | 'next' } | { k: 'table'; serie: number } | { k: 'video'; v: TvVideo } | { k: 'photos'; p: TvPhoto };
function ClubScreen({ feed }: { feed: Feed }) {
  const [data, setData] = useState<{ club: Club; games: Game[] } | null>(null);
  const [tables, setTables] = useState<Map<number, { name: string; rows: (Standing & { rank: number })[] }>>(new Map());
  const [i, setI] = useState(0);
  const name = useTeamNames();
  useEffect(() => {
    if (!feed.clubId) return;
    const load = () => loadClub(feed.clubId!).then(async (d) => {
      setData(d);
      const k = clubColors(d.club); document.documentElement.style.setProperty('--accent', k.accent);
      // Classements : séries des équipes Seniors du club (4 au plus)
      const sen = new Set(d.club.teams.filter((x) => x.ag === 'seniors').map((x) => x.id));
      const series = [...new Set(d.games.filter((g) => sen.has(g.h) || sen.has(g.a)).map((g) => g.s))].slice(0, 4);
      const m = new Map<number, { name: string; rows: (Standing & { rank: number })[] }>();
      for (const s of series) { try { const x = await loadSerie(s); if (x.standings.length) m.set(s, { name: x.serie.name, rows: ranked(x.standings) }); } catch { /* série indisponible */ } }
      setTables(m);
    }).catch(() => {});
    load();
    const r = setInterval(load, 30 * 60 * 1000);
    return () => { clearInterval(r); document.documentElement.style.removeProperty('--accent'); };
  }, [feed.clubId]);
  const slides: Slide[] = useMemo(() => [{ k: 'results' }, { k: 'next' }, ...[...tables.keys()].map((serie) => ({ k: 'table' as const, serie })),
    ...feed.videos.slice(0, 4).map((v) => ({ k: 'video' as const, v })), ...(feed.photos ?? []).slice(0, 4).map((p) => ({ k: 'photos' as const, p }))], [tables, feed.videos, feed.photos]);
  const s = slides[i % slides.length];
  // Diapositive suivante : 15 s (vidéo : 45 s au plus)
  useEffect(() => { const k = setTimeout(() => setI((x) => x + 1), s?.k === 'video' ? 45_000 : 15_000); return () => clearTimeout(k); }, [i, s?.k]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') setI((x) => x + 1); else if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1 + slides.length)); };
    addEventListener('keydown', on); return () => removeEventListener('keydown', on);
  }, [slides.length]);
  if (!data) return <main className="tv tv-center"><div className="tv-spin" /></main>;
  const mine = new Set(data.club.teams.map((x) => x.id));
  const today = new Date().toISOString().slice(0, 10);
  const played = data.games.filter((g) => isPlayed(g) && !g.locked).sort((a, b) => (b.d + b.t).localeCompare(a.d + a.t)).slice(0, 7);
  const next = data.games.filter((g) => !isPlayed(g) && g.d >= today).sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t)).slice(0, 7);
  const label = (id: number, fallback: string) => (mine.has(id) ? name(id) || fallback : fallback);
  return (
    <main className="tv tv-club">
      <TopBar right={<span className="tv-who">{data.club.name}</span>} />
      <div className="tv-slide" key={i}>
        {s.k === 'results' && <><h1>{t('Derniers résultats')}</h1><GameList games={played} label={label} mine={mine} score /></>}
        {s.k === 'next' && <><h1>{t('Prochains matchs')}</h1><GameList games={next} label={label} mine={mine} /></>}
        {s.k === 'table' && tables.get(s.serie) && <><h1>{tables.get(s.serie)!.name}</h1><Table rows={tables.get(s.serie)!.rows} mine={mine} games={data.games} /></>}
        {s.k === 'video' && <ClubVideo v={s.v} />}
        {s.k === 'photos' && <><h1>{name(s.p.teamIds.find((x) => mine.has(x)) ?? 0) || t('Photos')} <small className="tv-muted">{fmtDate(s.p.date)}</small></h1>
          <div className={`tv-pgrid n${Math.min(3, s.p.keys.length)}`}>{s.p.keys.slice(0, 3).map((k) => <img key={k} src={mediaUrl(k)} alt="" />)}</div></>}
      </div>
      <div className="tv-dots">{slides.map((_, k) => <i key={k} className={k === i % slides.length ? 'on' : ''} />)}</div>
    </main>
  );
}
function GameList({ games, label, mine, score }: { games: Game[]; label: (id: number, f: string) => string; mine: Set<number>; score?: boolean }) {
  if (!games.length) return <p className="tv-muted big">{score ? t('Pas encore de résultat cette saison.') : t('Aucun match prévu pour le moment.')}</p>;
  return (
    <ul className="tv-games">{games.map((g) => {
      const win = score && g.hs !== null && g.as !== null ? (mine.has(g.h) ? g.hs > g.as : g.as > g.hs) : null;
      return (
        <li key={g.id}><span className="tv-gd">{fmtDate(g.d)}{!score && g.t ? ` · ${g.t.slice(0, 5)}` : ''}</span>
          <span className={`tv-gt${mine.has(g.h) ? ' me' : ''}`}>{label(g.h, g.hn)}</span>
          <b className={`tv-gs${win === true ? ' w' : win === false ? ' l' : ''}`}>{score ? `${g.hs}–${g.as}` : t('contre')}</b>
          <span className={`tv-gt${mine.has(g.a) ? ' me' : ''}`}>{label(g.a, g.an)}</span></li>);
    })}</ul>
  );
}
function Table({ rows, mine, games }: { rows: (Standing & { rank: number })[]; mine: Set<number>; games: Game[] }) {
  const names = new Map<number, string>(); games.forEach((g) => { names.set(g.h, g.hn); names.set(g.a, g.an); });
  return (
    <table className="tv-table"><thead><tr><th>#</th><th>{t('Équipe')}</th><th>{t('J')}</th><th>{t('V')}</th><th>{t('D')}</th><th>{t('Pts')}</th></tr></thead>
      <tbody>{rows.slice(0, 12).map((r) => <tr key={r.team} className={mine.has(r.team) ? 'me' : ''}><td>{r.rank}</td><td>{names.get(r.team) ?? ''}</td><td>{r.played}</td><td>{r.wins}</td><td>{r.losses}</td><td><b>{r.pts}</b></td></tr>)}</tbody></table>
  );
}
function ClubVideo({ v }: { v: TvVideo }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    return attachHls(ref.current!, mediaUrl(v.master), v.chapters.find((c) => /^Q|^1/.test(c.title))?.start ?? 0, () => {});
  }, [v.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tv-cvideo">
      <video ref={ref} muted playsInline crossOrigin="use-credentials" poster={v.poster ? mediaUrl(v.poster) : undefined} />
      <div className="tv-cv-cap"><b>{v.home && v.away ? `${v.home.name} ${v.score ? `${v.score[0]}–${v.score[1]}` : ''} ${v.away.name}` : v.title}</b><span>{fmtDate(v.date)}</span></div>
    </div>
  );
}

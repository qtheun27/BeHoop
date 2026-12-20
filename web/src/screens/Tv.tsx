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
import { t } from '../lib/i18n';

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
export interface Feed { mode: 'foyer' | 'club'; name: string | null; clubId: number | null; teams: number[]; videos: TvVideo[]; moments: TvMoment[] }
type Playing = { kind: 'video'; v: TvVideo } | { kind: 'moment'; list: TvMoment[]; i: number };

const BACK = new Set(['Escape', 'Backspace', 'GoBack', 'BrowserBack']);
const isBack = (e: KeyboardEvent) => BACK.has(e.key) || e.keyCode === 461 || e.keyCode === 10009;
const fmtDate = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '');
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
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [active]);
}

function useNow(ms = 30_000) { const [n, set] = useState(Date.now()); useEffect(() => { const i = setInterval(() => set(Date.now()), ms); return () => clearInterval(i); }, [ms]); return n; }
const TopBar = ({ right }: { right?: React.ReactNode }) => {
  const now = useNow();
  return <header className="tv-top"><Logo size={44} /><b className="tv-brand">TV</b><span className="grow" />{right}<span className="tv-clock">{new Date(now).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span></header>;
};

function useTeamNames() {
  const [m, set] = useState<Map<number, { team: { cat: string; name: string; ag: string }; club: Club }> | null>(null);
  useEffect(() => { teamIndex().then(set).catch(() => set(new Map())); }, []);
  return (id: number) => { const x = m?.get(id); return x ? `${x.club.short || x.club.name} · ${teamLabel(x.team)}` : ''; };
}

/* ---------------- « Ma TV » ---------------- */
function Home({ feed }: { feed: Feed }) {
  const name = useTeamNames();
  const seasons = useMemo(() => [...new Set(feed.videos.map((v) => v.season))].sort().reverse(), [feed]);
  const [season, setSeason] = useState(seasons[0] ?? '');
  const [play, setPlay] = useState<Playing | null>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  useSpatialNav(!play);
  useEffect(() => { if (!play) { (lastFocus.current ?? document.querySelector<HTMLElement>('[data-tvf]'))?.focus({ preventScroll: true }); } }, [play]);
  const open = (p: Playing) => { lastFocus.current = document.activeElement as HTMLElement; setPlay(p); };
  const inSeason = feed.videos.filter((v) => v.season === season);
  const rows = feed.teams.map((tid) => ({ tid, list: inSeason.filter((v) => v.teamIds.includes(tid)) })).filter((r) => r.list.length);
  const moments = feed.moments.filter((m) => !season || feed.videos.find((v) => v.id === m.video)?.season === season);
  return (
    <main className="tv">
      <TopBar right={feed.name ? <span className="tv-who">{feed.name}</span> : null} />
      {seasons.length > 1 && <div className="tv-seasons">{seasons.map((s) => <button key={s} data-tvf className={`tv-chip${s === season ? ' on' : ''}`} onClick={() => setSeason(s)}>{t('Saison {s}', { s })}</button>)}</div>}
      {!feed.videos.length && <div className="tv-empty"><Ico n="video" size={64} /><h2>{t('Pas encore de vidéo')}</h2><p>{t('Les vidéos des matchs de tes équipes apparaîtront ici dès qu’elles sont prêtes dans BeHoop.')}</p></div>}
      {inSeason.length > 0 && <Row title={t('Dernières vidéos')}>{inSeason.slice(0, 12).map((v, i) => <VideoCard key={v.id} v={v} autoFocus={i === 0} onOpen={() => open({ kind: 'video', v })} />)}</Row>}
      {moments.length > 0 && <Row title={t('Moments')}>{moments.slice(0, 20).map((m, i) => <MomentCard key={m.id} m={m} onOpen={() => open({ kind: 'moment', list: moments, i })} />)}</Row>}
      {rows.map((r) => <Row key={r.tid} title={name(r.tid) || t('Équipe')}>{r.list.map((v) => <VideoCard key={v.id} v={v} onOpen={() => open({ kind: 'video', v })} />)}</Row>)}
      {play && <Player p={play} onClose={() => setPlay(null)} onMoment={(i) => setPlay(play.kind === 'moment' ? { ...play, i } : play)} />}
    </main>
  );
}

const Row = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="tv-row"><h2>{title}</h2><div className="tv-strip">{children}</div></section>
);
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
function Player({ p, onClose, onMoment }: { p: Playing; onClose: () => void; onMoment: (i: number) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0), [paused, setPaused] = useState(false), [show, setShow] = useState(true), [poke, setPoke] = useState(0);
  const v = p.kind === 'video' ? p.v : null, m = p.kind === 'moment' ? p.list[p.i] : null;
  const chapters = v?.chapters ?? [];
  const dur = v?.duration || m?.duration || 0;
  useEffect(() => {
    const el = ref.current!; let hls: any = null, gone = false;
    if (m) { el.src = mediaUrl(m.key); el.play().catch(() => {}); }
    else if (v) {
      const src = mediaUrl(v.master);
      // Commence au premier quart-temps (on passe l'avant-match)
      const start = chapters.find((c) => /^Q|^1/.test(c.title))?.start ?? 0;
      if (el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; el.currentTime = start; el.play().catch(() => {}); }
      else import('hls.js').then(({ default: Hls }) => {
        if (gone || !Hls.isSupported()) return;
        hls = new Hls({ xhrSetup: (x) => { x.withCredentials = true; }, startPosition: start, capLevelToPlayerSize: true });
        hls.loadSource(src); hls.attachMedia(el); el.play().catch(() => {});
      });
    }
    return () => { gone = true; hls?.destroy(); };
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
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onClick={toggle}
        onEnded={() => { if (p.kind === 'moment' && p.i + 1 < p.list.length) onMoment(p.i + 1); else onClose(); }} />
      <div className="tv-ov">
        <div className="tv-ov-top"><button className="tv-btn ghost" onClick={onClose}><Ico n="close" />{t('Retour')}</button><h2>{title}</h2>{v && <span className="tv-muted">{fmtDate(v.date)}</span>}</div>
        <div className="tv-ov-bot">
          {chapters.length > 1 && <div className="tv-chaps">{chapters.map((c, i) => <button key={i} className={`tv-chip${i === cur ? ' on' : ''}`} onClick={() => seek(c.start)}>{c.title}</button>)}</div>}
          <div className="tv-bar"><i style={{ width: `${dur ? Math.min(100, (time / dur) * 100) : 0}%` }} />{chapters.slice(1).map((c, i) => <b key={i} style={{ left: `${(c.start / dur) * 100}%` }} />)}</div>
          <div className="tv-ov-row"><button className="tv-btn" onClick={toggle} aria-label={paused ? t('Lecture') : t('Pause')}><Ico n={paused ? 'play' : 'pause'} /></button>
            <span>{clock(time)} / {clock(dur)}</span><span className="grow" />
            <span className="tv-muted">{m ? t('Gauche / droite : 10 s · Haut / bas : Moment précédent / suivant · OK : pause') : t('Gauche / droite : 10 s · Haut / bas : quart-temps · OK : pause')}</span></div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Écran du club (défilement automatique) ---------------- */
type Slide = { k: 'results' | 'next' } | { k: 'table'; serie: number } | { k: 'video'; v: TvVideo };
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
    ...feed.videos.slice(0, 4).map((v) => ({ k: 'video' as const, v }))], [tables, feed.videos]);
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
    const el = ref.current!; let hls: any = null, gone = false;
    const start = v.chapters.find((c) => /^Q|^1/.test(c.title))?.start ?? 0;
    const src = mediaUrl(v.master);
    if (el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; el.currentTime = start; el.play().catch(() => {}); }
    else import('hls.js').then(({ default: Hls }) => {
      if (gone || !Hls.isSupported()) return;
      hls = new Hls({ xhrSetup: (x) => { x.withCredentials = true; }, startPosition: start, capLevelToPlayerSize: true });
      hls.loadSource(src); hls.attachMedia(el); el.play().catch(() => {});
    });
    return () => { gone = true; hls?.destroy(); };
  }, [v.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tv-cvideo">
      <video ref={ref} muted playsInline crossOrigin="use-credentials" poster={v.poster ? mediaUrl(v.poster) : undefined} />
      <div className="tv-cv-cap"><b>{v.home && v.away ? `${v.home.name} ${v.score ? `${v.score[0]}–${v.score[1]}` : ''} ${v.away.name}` : v.title}</b><span>{fmtDate(v.date)}</span></div>
    </div>
  );
}

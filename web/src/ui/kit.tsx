import { useEffect, useRef, useState, type ReactNode } from 'react';
import { initials } from '../lib/util';
import { useSession } from '../lib/session';
import { t, lang, setLang, LANGS, type Lang } from '../lib/i18n';
import { Ico, type IconName } from './icons';
import { CenterSvg, BallSvg } from './HoopLoader';

/** Écran d'ordinateur (≥ 1100 px, même seuil que le CSS) : navigation latérale et colonne de droite n'existent que là */
export function useWide() {
  const q = '(min-width: 1100px)';
  const [w, setW] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return w;
}

/** Logo BeHoop : emblème détouré (ballon, panier, filet bleu sur fond clair / blanc sur fond sombre) + lettrage sportif */
export const Logo = ({ size = 38 }: { size?: number }) => (
  <span className="logo" style={{ '--lg': `${size}px` } as React.CSSProperties}>
    <img className="em-light" src="/icons/emblem-light-128.webp" alt="" /><img className="em-dark" src="/icons/emblem-dark-128.webp" alt="" />
    <span className="wm"><b>Be</b><i>Hoop</i></span>
  </span>
);

/** Choix de la langue : liste courte dans l'en-tête mobile ; seg : trois boutons côte à côte (barre latérale ordinateur) */
export function LangSwitch({ seg }: { seg?: boolean }) {
  if (seg) return (
    <div className="lang-seg" role="group" aria-label={t('Langue')}>
      <Ico n="globe" />
      {LANGS.map((l) => <button key={l.id} className={lang() === l.id ? 'on' : ''} aria-pressed={lang() === l.id} onClick={() => setLang(l.id)}>{l.id.toUpperCase()}</button>)}
    </div>
  );
  return (
    <label className="lang-switch" title={t('Langue')}>
      <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{t('Langue')}</span>
      <select value={lang()} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t('Langue')}>
        {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>
    </label>
  );
}

/**
 * Écran avec barre du haut flottante (verre dépoli) :
 *  - écrans principaux : logo BEHOOP + avatar (Profil) ;
 *  - sous-écrans : bouton Retour + titre. Le grand titre en lettres de match suit en dessous.
 */
/** aside : colonne de droite sur ordinateur (masquée sur téléphone) */
export function Screen({ title, children, left, right, tabs = true, back, home, hideTitle, aside, narrow, cls }: { title: string; children: ReactNode; left?: ReactNode; right?: ReactNode; tabs?: boolean; back?: string; home?: boolean; hideTitle?: boolean; aside?: ReactNode; narrow?: boolean; cls?: string }) {
  const s = useSession();
  const wide = useWide();
  if (!wide) aside = undefined;
  useEffect(() => { document.title = `${title} · BeHoop`; }, [title]);
  return (
    <main className={`screen${tabs ? '' : ' no-tabs'}${aside ? ' has-aside' : ''}${narrow ? ' narrow' : ''}${cls ? ` ${cls}` : ''}`}>
      <div className="col-main">
      <div className="navbar">
        <div className="bar">
          {back ? <button className="back" onClick={() => (history.length > 1 ? history.back() : (location.hash = back))} aria-label={t('Retour')}>‹ {t('Retour')}</button> : left}
          {home || !back ? <a className="brand m-only" href="#/fil" aria-label={t('BeHoop, accueil')}><Logo /></a> : <div className="small-title ellipsis">{title}</div>}
          {right}
          {/* Langue : dans l'en-tête pour les visiteurs ; avec un compte, dans Profil → Langue */}
          {!back && !s.user && <LangSwitch />}
          {/* Profil (et la modération, dans Profil) : avatar en haut à droite ; le reste est dans la barre du bas. */}
          {!back && (s.user ? <a className="top-av m-only" href="#/profil" aria-label={t('Mon profil')}><Avatar name={s.profile?.displayName ?? '?'} src={s.profile?.avatarUrl} /></a>
            : <a className="btn small secondary m-only" href="#/fil" style={{ width: 'auto' }}>‹ {t('Accueil')}</a>)}
        </div>
      </div>
      {!hideTitle && <h1 className="large-title">{title}</h1>}
      {children}
      </div>
      {aside && <aside className="col-aside">{aside}</aside>}
    </main>
  );
}

export function Sheet({ title, onClose, children, right }: { title: string; onClose: () => void; children: ReactNode; right?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    // Page derrière figée (iOS ignore overflow:hidden sur body) : on la fixe à sa position et on la remet en place à la fermeture
    // Dans le Studio, déjà en plein écran, rien à figer (et figer raccourcit la page de l'appli installée)
    if (document.documentElement.classList.contains('sx-on')) return () => window.removeEventListener('keydown', k);
    const y = window.scrollY, b = document.body.style;
    Object.assign(b, { position: 'fixed', top: `-${y}px`, left: '0', right: '0', overflow: 'hidden' });
    return () => { window.removeEventListener('keydown', k); Object.assign(b, { position: '', top: '', left: '', right: '', overflow: '' }); window.scrollTo(0, y); };
  }, [onClose]);
  // Glisser vers le bas pour fermer (depuis la poignée, ou n'importe où quand le contenu est tout en haut)
  const drag = useRef<{ y0: number; dy: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { if ((ref.current?.scrollTop ?? 0) <= 0) drag.current = { y0: e.touches[0].clientY, dy: 0 }; };
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current; if (!d || !ref.current) return;
    d.dy = Math.max(0, e.touches[0].clientY - d.y0);
    if (d.dy > 0) { ref.current.style.transform = `translateY(${d.dy}px)`; ref.current.style.transition = 'none'; }
  };
  const onTouchEnd = () => {
    const d = drag.current; drag.current = null; if (!d || !ref.current) return;
    ref.current.style.transition = 'transform .2s ease';
    if (d.dy > 90) { ref.current.style.transform = 'translateY(100%)'; setTimeout(onClose, 180); } else ref.current.style.transform = '';
  };
  return (
    <>
      <div className="sheet-back" onClick={onClose} onTouchMove={(e) => e.preventDefault()} />
      <div className="sheet" ref={ref} role="dialog" aria-modal="true" aria-label={title} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        <div className="grab" />
        <div className="sheet-head"><button className="btn ghost small" onClick={onClose}>{t('Fermer')}</button><h2>{title}</h2><div style={{ minWidth: 72, textAlign: 'right' }}>{right}</div></div>
        {children}
      </div>
    </>
  );
}

/** Onglets d'une page (club, équipe, compétition) : même composant partout, icône au-dessus du libellé */
export function Tabs<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: readonly (readonly [K, IconName, string])[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(([k, ic, l]) => <button key={k} role="tab" className={value === k ? 'on' : ''} aria-selected={value === k} onClick={() => onChange(k)}><Ico n={ic} /><span>{t(l)}</span></button>)}
    </div>
  );
}

export const Empty = ({ ill, title, text, action }: { ill: IconName; title: string; text?: string; action?: ReactNode }) => (
  <div className="empty"><div className="ill" aria-hidden><Ico n={ill} /></div><h3>{title}</h3>{text && <p>{text}</p>}{action && <div className="mt">{action}</div>}</div>
);
/** Animation de chargement BeHoop : rond central + logo à l'ouverture (full), ballon dessiné ailleurs (full : plein écran, à l'ouverture de l'appli) */
export const Loader = ({ full }: { full?: boolean }) => (
  <div className={`loader${full ? ' full' : ''}`} role="status" aria-label={t('Chargement')}>
    {full ? <><CenterSvg /><div className="wm-load"><span style={{ fontWeight: 300 }}>Be</span><i>Hoop</i></div></> : <BallSvg />}
  </div>
);
/** Chargement : blocs gris d'abord ; si ça dure (> 0,7 s), l'animation BeHoop prend le relais */
/** Liste longue affichée par tranches avec « Voir plus » : jamais de coupe silencieuse en bas d'une liste */
export function MoreList<T>({ items, step = 60, render, className = 'group', resetKey }: { items: T[]; step?: number; render: (x: T, i: number) => ReactNode; className?: string; resetKey?: unknown }) {
  const [n, setN] = useState(step);
  useEffect(() => setN(step), [resetKey, step]);
  return (
    <>
      <div className={className}>{items.slice(0, n).map(render)}</div>
      {items.length > n && <button className="btn ghost small more-btn" onClick={() => setN(n + step)}>{t('Voir plus ({k} restants)', { k: items.length - n })}</button>}
    </>
  );
}

export function Skeleton({ h = 120, n = 3 }: { h?: number; n?: number }) {
  const [long, setLong] = useState(false);
  useEffect(() => { const id = setTimeout(() => setLong(true), 700); return () => clearTimeout(id); }, []);
  if (long) return <Loader />;
  return <div className="stack" aria-busy="true" aria-label={t('Chargement')}>{Array.from({ length: n }, (_, i) => <div key={i} className="skel" style={{ height: h }} />)}</div>;
}
export const ErrorBox = ({ msg, retry }: { msg: string; retry?: () => void }) => (
  <div className="err" role="alert"><span style={{ flex: 1 }}>{msg}</span>{retry && <button className="btn small" onClick={retry}>{t('Réessayer')}</button>}</div>
);
/** Logo de club affiché petit (≤ 48 px, donc ≤ 96 px à l'écran Retina) : la version 96 px de logos/s/ (~3 Ko au lieu de ~10) */
const smallLogo = (src: string, size: number) => (size <= 48 ? src.replace(/^\/logos\/(\d+)\.webp$/, '/logos/s/$1.webp') : src);
/** eager : chargé tout de suite (bandeau qui défile : en différé, chaque logo n'arriverait qu'en entrant à l'écran) */
export function Disc({ src, name, size = 56, ring = '#fff', eager }: { src?: string | null; name: string; size?: number; ring?: string; eager?: boolean }) {
  const [err, setErr] = useState(0); // 1 : petite version absente → logo complet ; 2 : aucun logo → initiales
  const url = src ? (err ? src : smallLogo(src, size)) : null;
  return (
    <div className={`disc${size >= 48 ? ' big' : ''}`} style={{ '--s': `${size}px`, '--ring': ring } as React.CSSProperties}>
      {url && err < 2 ? <img src={url} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setErr(url !== src ? 1 : 2)} style={url.startsWith('/logos/flags/') ? { width: '100%', height: '100%', objectFit: 'cover' } : url.startsWith('/logos/') ? { width: '86%', height: '86%' } : undefined} /> : <span>{initials(name)}</span>}
    </div>
  );
}
export const Avatar = ({ name, src }: { name: string; src?: string }) => <div className="avatar" aria-hidden>{src ? <img src={src} alt="" referrerPolicy="no-referrer" /> : initials(name || '?')}</div>;

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const n = useRef(0);
  const run = () => {
    const id = ++n.current;
    set((s) => ({ ...s, loading: true, error: undefined }));
    fn().then((data) => id === n.current && set({ data, loading: false }))
      .catch((e) => id === n.current && set({ error: e?.code === 'permission-denied' || /permission/i.test(e?.message ?? '') ? t('Accès refusé.') : t('Impossible de charger. Vérifie ta connexion.'), loading: false }));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(run, deps);
  return { ...state, reload: run, set: (data: T) => set({ data, loading: false }) };
}

const I = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
export const Icons = {
  home: I('M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'),
  search: I('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3'),
  plus: <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>,
  cal: I('M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'),
  user: I('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0'),
  more: I('M5 12h.01M12 12h.01M19 12h.01'),
  share: I('M12 3v12M7 8l5-5 5 5M5 13v7h14v-7'),
  bell: I('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0'),
  users: I('M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75'),
  shield: I('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'),
  camera: I('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'),
};

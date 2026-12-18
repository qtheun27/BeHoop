// « Jouer » : le ballon de la barre du bas ouvre des actions rapides, chacune un geste de basket.
// Passe = photo / message · Alley-oop = montage de match · Shoot = filmer autonome (bêta, super admin) · Vestiaire = ma bibliothèque.
// Animation : le ballon devient un panier, la ligne à 3 points se dessine à la craie, puis les actions (icônes rondes)
// rebondissent hors du ballon et se posent sur l'arc ; à la fermeture elles reviennent dans le ballon.
import { useEffect, useId, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAsync } from './kit';
import { filmSupport } from '../lib/filmSupport';
import { t } from '../lib/i18n';
import { Ico, type IconName } from './icons';
import { haptic } from '../lib/util';

type Item = { href: string; ic: IconName; title: string; sub: string; tone: string };

export function PlayMenu({ onClose, side }: { onClose: () => void; side?: boolean }) {
  const s = useSession();
  const film = useAsync(() => (s.isAdmin ? filmSupport() : Promise.resolve({ ok: false })), [s.isAdmin]);
  const [out, setOut] = useState(false);
  const shut = useRef(onClose); shut.current = onClose;
  // Fermeture animée : les actions retombent vers le ballon, puis le menu disparaît
  const close = () => { if (out) return; setOut(true); setTimeout(() => shut.current(), 230); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const items: Item[] = [
    { href: '#/publier?photo=1', ic: 'pass', title: t('Passe'), sub: t('Photo ou message'), tone: 'pass' },
    { href: '#/montage/new', ic: 'alleyoop', title: t('Alley-oop'), sub: t('Montage de match'), tone: 'oop' },
    ...(s.isAdmin && film.data?.ok ? [{ href: '#/filmer', ic: 'shoot' as IconName, title: t('Shoot'), sub: t('Filmer le match'), tone: 'shoot' }] : []),
    { href: '#/vestiaire', ic: 'locker', title: t('Vestiaire'), sub: t('Mes créations'), tone: 'locker' },
  ];
  const n = items.length;
  // Positions sur l'arc à 3 points : demi-ellipse au-dessus du ballon, de gauche à droite
  const vw = typeof innerWidth === 'number' ? innerWidth : 390;
  const rx = side ? 190 : Math.min(140, vw * 0.36);
  const four = n >= 4;
  const ry = side ? 170 : four ? 170 : 130;
  const lift = side ? 0 : four ? 92 : 64;
  const ang = n === 4 ? [168, 122, 58, 12] : n === 3 ? [156, 90, 24] : [140, 40];
  // L'arc va d'une action extrême à l'autre (il ne passe pas sous leurs noms)
  const pt = (deg: number) => { const r = (deg * Math.PI) / 180; return `${(rx + Math.cos(r) * rx).toFixed(1)} ${(ry - Math.sin(r) * ry).toFixed(1)}`; };
  const arc = `M${pt(ang[0])} A${rx} ${ry} 0 0 1 ${pt(ang[n - 1])}`;
  return (
    <div className={`play-menu${side ? ' side' : ''}${four ? ' four' : ''}${out ? ' out' : ''}`} role="dialog" aria-modal="true" aria-label={t('Jouer')}>
      <div className="play-back" onClick={close} />
      <div className="play-court" style={{ '--rx': `${rx}px`, '--ry': `${ry}px`, '--lift': `${lift}px` } as React.CSSProperties}>
        {/* La ligne à 3 points se dessine à la craie autour du ballon */}
        <svg className="play-arc" viewBox={`0 0 ${2 * rx} ${ry}`} aria-hidden>
          <path d={arc} pathLength={100} />
        </svg>
        {side && <span className="play-origin" aria-hidden><BallHoop /></span>}
        <div className="play-head">{t('Jouer')}</div>
        {items.map((it, i) => {
          const a = (ang[i] * Math.PI) / 180;
          const x = Math.round(Math.cos(a) * rx);
          const y = Math.round(Math.sin(a) * ry + lift);
          return (
            <a key={it.href} className={`play-item ${it.tone}`} href={it.href}
              style={{ '--x': `${x}px`, '--y': `${-y}px`, '--d': `${90 + i * 70}ms` } as React.CSSProperties}
              onClick={() => { haptic(12); close(); }}>
              <span className="play-ic" aria-hidden><Ico n={it.ic} draw /></span>
              <b>{it.title}</b><small>{it.sub}</small>
            </a>
          );
        })}
      </div>
    </div>
  );
}

/** Le bouton « Jouer » : un vrai ballon (grain, coutures en relief) qui devient un panier (planche, cercle, filet) quand le menu
 *  est ouvert, avec un petit ballon qui tombe dans le filet. Identifiants uniques : le dessin peut être deux fois sur la page. */
export function BallHoop() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const seams = <><path d="M-1 20.5C9 16.5 31 16.5 41 20.5" /><path d="M20 -1C15.6 9 15.6 31 20 41" /><path d="M7.2 3.2C13.6 10 13.6 30 7.2 36.8" /><path d="M32.8 3.2C26.4 10 26.4 30 32.8 36.8" /></>;
  return (
    <svg className="ballhoop" viewBox="0 0 40 40" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <pattern id={`pb${id}`} width="1.6" height="1.6" patternUnits="userSpaceOnUse"><circle cx=".8" cy=".8" r=".32" fill="rgba(70,20,0,.16)" /></pattern>
        <linearGradient id={`gb${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".22" /><stop offset="1" stopColor="#fff" stopOpacity=".05" /></linearGradient>
        <linearGradient id={`rim${id}`} x1="0" x2="1"><stop offset="0" stopColor="#c94a10" /><stop offset=".5" stopColor="#ff8a3d" /><stop offset="1" stopColor="#c94a10" /></linearGradient>
      </defs>
      <g className="bh-ball">
        <circle cx="20" cy="20" r="20" fill={`url(#pb${id})`} />
        <g transform="rotate(-24 20 20)">
          <g stroke="rgba(255,220,190,.35)" strokeWidth="1.5" transform="translate(.45 .45)">{seams}</g>
          <g stroke="#3a1606" strokeOpacity=".78" strokeWidth="1.5">{seams}</g>
        </g>
      </g>
      <g className="bh-hoop">
        <rect x="8" y="5.5" width="24" height="15" rx="2.6" fill={`url(#gb${id})`} stroke="#fff" strokeWidth="1.5" />
        <rect x="15" y="11" width="10" height="6.5" rx="1" stroke="#f2c14e" strokeWidth="1.4" />
        <path d="M11.4 21.6C11.4 20.3 28.6 20.3 28.6 21.6" stroke="#9a3a0c" strokeWidth="1.6" />
        <circle className="bh-drop" cx="20" cy="14" r="3.4" fill="#f26a1b" stroke="#3a1606" strokeWidth=".6" />
        <g className="bh-net" stroke="#fff" strokeOpacity=".88" strokeWidth=".9">
          <path d="M12 22 L14.6 33.5 M16 22.3 L17.3 33.8 M20 22.4 V34 M24 22.3 L22.7 33.8 M28 22 L25.4 33.5" />
          <path d="M12 22 L17.3 33.8 M16 22.3 L20 34 M20 22.4 L22.7 33.8 M24 22.3 L25.4 33.5 M28 22 L22.7 33.8 M24 22.3 L20 34 M20 22.4 L17.3 33.8 M16 22.3 L14.6 33.5" strokeOpacity=".45" />
          <path d="M14.6 33.5C17 34.6 23 34.6 25.4 33.5" />
        </g>
        <ellipse cx="20" cy="21.9" rx="8.8" ry="2.3" stroke={`url(#rim${id})`} strokeWidth="2.4" />
      </g>
    </svg>
  );
}

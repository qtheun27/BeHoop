// « Jouer » : le ballon de la barre du bas ouvre des actions rapides, chacune un geste de basket.
// Passe = photo / message · Alley-oop = montage de match · Shoot = filmer autonome (bêta, super admin) · Vestiaire = ma bibliothèque.
// Animation : le ballon devient un panier, la ligne à 3 points se dessine à la craie, puis les actions (icônes rondes)
// rebondissent hors du ballon et se posent sur l'arc ; à la fermeture elles reviennent dans le ballon.
import { useEffect, useRef, useState } from 'react';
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
  const ry = side ? 170 : 130;
  const lift = side ? 0 : 64;
  const ang = n === 4 ? [166, 118, 62, 14] : n === 3 ? [156, 90, 24] : [140, 40];
  // L'arc va d'une action extrême à l'autre (il ne passe pas sous leurs noms)
  const pt = (deg: number) => { const r = (deg * Math.PI) / 180; return `${(rx + Math.cos(r) * rx).toFixed(1)} ${(ry - Math.sin(r) * ry).toFixed(1)}`; };
  const arc = `M${pt(ang[0])} A${rx} ${ry} 0 0 1 ${pt(ang[n - 1])}`;
  return (
    <div className={`play-menu${side ? ' side' : ''}${out ? ' out' : ''}`} role="dialog" aria-modal="true" aria-label={t('Jouer')}>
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

/** Le bouton « Jouer » : un ballon (coutures) qui devient un panier (planche, cercle, filet) quand le menu est ouvert */
export function BallHoop() {
  return (
    <svg className="ballhoop" viewBox="0 0 40 40" aria-hidden>
      <g className="bh-ball" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
        <path d="M20 3v34M3 20h34M8 8c5 5 5 19 0 24M32 8c-5 5-5 19 0 24" />
      </g>
      <g className="bh-hoop" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9" y="5" width="22" height="15" rx="2.5" stroke="#fff" strokeWidth="2" />
        <rect x="15.5" y="10.5" width="9" height="6" rx="1" stroke="#fff" strokeWidth="1.6" />
        <path className="bh-net" d="M12 21l3 12M16 21l2 12M20 21v12M24 21l-2 12M28 21l-3 12M13.3 26h13.4M14.6 30.5h10.8" stroke="#fff" strokeWidth="1.3" opacity=".9" />
        <ellipse cx="20" cy="21" rx="9" ry="2.6" stroke="var(--accent)" strokeWidth="2.6" />
      </g>
    </svg>
  );
}

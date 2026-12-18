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
        {side && <span className="play-origin"><HoopBall on /></span>}
        <div className="play-head">{t('Jouer')}</div>
        {items.map((it, i) => {
          const a = (ang[i] * Math.PI) / 180;
          const x = Math.round(Math.cos(a) * rx);
          const y = Math.round(Math.sin(a) * ry + lift);
          return (
            <a key={it.href} className={`play-item ${it.tone}`} href={it.href}
              style={{ '--x': `${x}px`, '--y': `${-y}px`, '--d': `${440 + i * 70}ms` } as React.CSSProperties}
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

/** Le bouton « Jouer » : un ballon dans son anneau. Les coutures, tracées au pinceau (épaisses au centre, plus fortes du côté
 *  où il tourne), donnent le mouvement sans rien ajouter autour. Ouvert : l'anneau s'aplatit et devient le cercle du panier,
 *  le ballon passe dedans, le filet apparaît ; les actions sortent ensuite du cercle. Fermé : l'inverse.
 *  Couleurs : celles de l'appli (clair : dégradé et coutures blanches ; sombre : ballon nuit et coutures de la couleur). */
const SEAMS = 'M1.5 18.4 Q20 24.2 38.5 18.4 Q20 27.4 1.5 18.4Z M20 1 Q22 20 20 39 Q18.7 20 20 1Z M6.8 4.4 C14.6 11 14.6 29 6.8 35.6 C12.6 29 12.6 11 6.8 4.4Z M33.2 4.4 C24.2 11 24.2 29 33.2 35.6 C27.8 29 27.8 11 33.2 4.4Z';
const NET = 'M1.0 0.0 L11.8 20.5 M4.9 3.7 L9.0 18.0 M4.9 3.7 L19.5 22.3 M15.5 6.5 L11.8 20.5 M15.5 6.5 L30.0 23.0 M30.0 7.5 L19.5 22.3 M30.0 7.5 L40.5 22.3 M44.5 6.5 L30.0 23.0 M44.5 6.5 L48.2 20.5 M55.1 3.7 L40.5 22.3 M55.1 3.7 L51.0 18.0 M59.0 0.0 L48.2 20.5 M9.0 18.0 L17.0 30.8 M11.8 20.5 L15.0 29.0 M11.8 20.5 L22.5 32.0 M19.5 22.3 L17.0 30.8 M19.5 22.3 L30.0 32.5 M30.0 23.0 L22.5 32.0 M30.0 23.0 L37.5 32.0 M40.5 22.3 L30.0 32.5 M40.5 22.3 L43.0 30.8 M48.2 20.5 L37.5 32.0 M48.2 20.5 L45.0 29.0 M51.0 18.0 L43.0 30.8 M1.0 0.0 L9.0 18.0 L15.0 29.0 M59.0 0.0 L51.0 18.0 L45.0 29.0';
export function HoopBall({ on }: { on?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <span className={`hb${on ? ' on' : ''}`} aria-hidden>
      <span className="hb-rim back" />
      <span className="hb-ball">
        <svg viewBox="0 0 40 40">
          <defs>
            <linearGradient id={`l${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: 'var(--accent)' }} /><stop offset="1" style={{ stopColor: 'var(--accent-2, var(--accent))' }} /></linearGradient>
            <radialGradient id={`d${id}`} cx=".32" cy=".26" r=".9"><stop offset="0" stopColor="#3a4664" /><stop offset=".6" stopColor="#141a2b" /><stop offset="1" stopColor="#080b14" /></radialGradient>
            <radialGradient id={`s${id}`} cx=".3" cy=".24" r=".95"><stop offset="0" stopColor="#fff" stopOpacity=".42" /><stop offset=".34" stopColor="#fff" stopOpacity="0" /><stop offset=".78" stopColor="#000" stopOpacity=".08" /><stop offset="1" stopColor="#000" stopOpacity=".3" /></radialGradient>
            <clipPath id={`c${id}`}><circle cx="20" cy="20" r="20" /></clipPath>
          </defs>
          <g className="hb-l">
            <circle cx="20" cy="20" r="20" fill={`url(#l${id})`} />
            <circle cx="20" cy="20" r="20" fill={`url(#s${id})`} />
            <g clipPath={`url(#c${id})`}><path d={SEAMS} transform="rotate(-28 20 20) translate(.5 .6)" fill="rgba(90,30,0,.25)" /><path d={SEAMS} transform="rotate(-28 20 20)" fill="#fff" /></g>
          </g>
          <g className="hb-d">
            <circle cx="20" cy="20" r="20" fill={`url(#d${id})`} />
            <g clipPath={`url(#c${id})`} transform="rotate(-28 20 20)"><path d={SEAMS} fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeOpacity=".35" strokeLinejoin="round" /><path d={SEAMS} style={{ fill: 'var(--accent)' }} /></g>
            {/* Lumière de bord, du côté où il tourne */}
            <path d="M31 6.5 A19 19 0 0 1 33.5 33.5" fill="none" stroke="#fff" strokeOpacity=".16" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        </svg>
      </span>
      <svg className="hb-net" viewBox="0 0 60 34"><path d={NET} pathLength={100} /></svg>
      <span className="hb-rim front" />
    </span>
  );
}

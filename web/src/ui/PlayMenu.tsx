// « Jouer » : le ballon de la barre du bas ouvre des actions rapides, chacune un geste de basket.
// Passe = photo / message · Alley-oop = montage de match · Shoot = filmer autonome (bêta, super admin) · Vestiaire = ma bibliothèque.
// Animation : le ballon dribble (il s'écrase, rebondit et tourne), une onde part du parquet, les actions arrivent en passes
// alternées gauche / droite depuis le ballon, puis leurs icônes se dessinent comme un schéma au tableau.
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
  const close = () => { if (out) return; setOut(true); setTimeout(() => shut.current(), 190); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const items: Item[] = [
    { href: '#/publier?photo=1', ic: 'pass', title: t('Passe'), sub: t('Photo ou message pour ton équipe ou ton club'), tone: 'pass' },
    { href: '#/montage/new', ic: 'alleyoop', title: t('Alley-oop'), sub: t('Ton montage de match, monté par BeHoop'), tone: 'oop' },
    ...(s.isAdmin && film.data?.ok ? [{ href: '#/filmer', ic: 'shoot' as IconName, title: t('Shoot'), sub: t('Le téléphone filme le match tout seul (bêta)'), tone: 'shoot' }] : []),
    { href: '#/vestiaire', ic: 'locker', title: t('Vestiaire'), sub: t('Tes vidéos, photos et créations'), tone: 'locker' },
  ];
  const n = items.length;
  return (
    <div className={`play-menu${side ? ' side' : ''}${out ? ' out' : ''}`} role="dialog" aria-modal="true" aria-label={t('Jouer')}>
      <div className="play-back" onClick={close} />
      {!side && <span className="play-wave" aria-hidden />}
      <div className="play-list">
        <div className="play-head">{t('Jouer')}</div>
        {items.map((it, i) => {
          // La plus proche du ballon part en premier ; une passe sur deux arrive de gauche, l'autre de droite
          const k = n - 1 - i;
          return (
            <a key={it.href} className={`play-item ${it.tone}`} href={it.href}
              style={{ '--d': `${120 + k * 55}ms`, '--dx': `${k % 2 ? -70 : 70}px`, '--dy': `${70 + k * 70}px`, '--r': k % 2 ? '10deg' : '-10deg' } as React.CSSProperties}
              onClick={() => { haptic(12); close(); }}>
              <span className="play-ic" aria-hidden><Ico n={it.ic} draw /></span>
              <span className="grow"><b>{it.title}</b><small>{it.sub}</small></span>
              <span className="chev" aria-hidden>›</span>
            </a>
          );
        })}
      </div>
    </div>
  );
}

// « Jouer » : le ballon de la barre du bas ouvre des actions rapides, chacune un geste de basket.
// Passe = photo / message · Alley-oop = montage de match · Shoot = filmer autonome (bêta, super admin) · Vestiaire = ma bibliothèque.
import { useEffect } from 'react';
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
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  const items: Item[] = [
    { href: '#/publier?photo=1', ic: 'pass', title: t('Passe'), sub: t('Photo ou message pour ton équipe ou ton club'), tone: 'pass' },
    { href: '#/montage/new', ic: 'alleyoop', title: t('Alley-oop'), sub: t('Ton montage de match, monté par BeHoop'), tone: 'oop' },
    ...(s.isAdmin && film.data?.ok ? [{ href: '#/filmer', ic: 'shoot' as IconName, title: t('Shoot'), sub: t('Le téléphone filme le match tout seul (bêta)'), tone: 'shoot' }] : []),
    { href: '#/vestiaire', ic: 'locker', title: t('Vestiaire'), sub: t('Tes vidéos, photos et créations'), tone: 'locker' },
  ];
  // Les actions montent depuis le ballon : la plus proche du ballon apparaît en premier
  return (
    <div className={`play-menu${side ? ' side' : ''}`} role="dialog" aria-modal="true" aria-label={t('Jouer')}>
      <div className="play-back" onClick={onClose} />
      <div className="play-list">
        <div className="play-head">{t('Jouer')}</div>
        {items.map((it, i) => (
          <a key={it.href} className={`play-item ${it.tone}`} href={it.href} style={{ animationDelay: `${(items.length - 1 - i) * 45}ms` }}
            onClick={() => { haptic(10); onClose(); }}>
            <span className="play-ic" aria-hidden><Ico n={it.ic} /></span>
            <span className="grow"><b>{it.title}</b><small>{it.sub}</small></span>
            <span className="chev" aria-hidden>›</span>
          </a>
        ))}
      </div>
    </div>
  );
}

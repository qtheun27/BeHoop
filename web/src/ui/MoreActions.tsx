// Actions secondaires d'une carte (itinéraire, calendrier…) : rangées derrière « ⋯ » pour garder la carte légère.
// Un appui les affiche à la suite des actions principales ; rien n'est retiré.
import { useState, type ReactNode } from 'react';
import { Ico } from './icons';
import { t } from '../lib/i18n';

export function MoreActions({ children, label }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <>{children}</>;
  return <button className="btn small secondary more-actions" aria-label={label ?? t('Plus d’actions')} onClick={() => setOpen(true)}><Ico n="more" />{label && <span>{label}</span>}</button>;
}

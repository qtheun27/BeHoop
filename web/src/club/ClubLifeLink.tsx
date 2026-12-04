// Accès à « Vie du club » (bénévoles et documents) depuis le Vestiaire et l'Espace Club.
import { t } from '../lib/i18n';
import { Ico } from '../ui/icons';

export function ClubLifeLink({ work }: { work?: boolean }) {
  return (
    <a className="row-card inbox-link" href={work ? '#/espace/club-vie' : '#/club-vie'}>
      <Ico n="folder" /><span className="grow"><b>{t('Vie du club')}</b><small>{t('Bénévoles et documents du club')}</small></span><span className="chev">›</span>
    </a>
  );
}

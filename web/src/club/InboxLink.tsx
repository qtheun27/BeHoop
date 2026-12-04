// Accès à « Messages » (annonces et discussions) depuis le Vestiaire et l'Espace Club, avec le nombre de discussions non lues.
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { t, tn } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { watchDiscs, unread } from './talk';

export function InboxLink({ adult, work }: { adult: boolean; work?: boolean }) {
  const s = useSession();
  const [n, setN] = useState(0);
  useEffect(() => (s.user && adult ? watchDiscs(s.user.uid, (l) => setN(l.filter((d) => unread(d, s.user!.uid)).length)) : undefined), [s.user?.uid, adult]);
  return (
    <a className="row-card inbox-link" href={work ? '#/espace/messages' : '#/messages'}>
      <Ico n="comment" /><span className="grow"><b>{adult ? t('Messages et annonces') : t('Annonces du club')}</b>
        <small>{n ? tn(n, '{n} discussion non lue', '{n} discussions non lues') : adult ? t('Annonces du club, discussions avec les coachs et les parents') : t('Les annonces de ton club et de ton équipe')}</small></span>
      {n > 0 && <span className="inbox-badge">{n}</span>}<span className="chev">›</span>
    </a>
  );
}

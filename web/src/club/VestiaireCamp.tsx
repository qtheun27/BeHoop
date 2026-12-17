// Vestiaire : les convocations de mon équipe (réponse présent / absent) et le Hoop Camp de mes joueurs (ma fiche, mes enfants), avec les exercices à valider pour les parents
import { useEffect, useState } from 'react';
import { t, tn } from '../lib/i18n';
import { HoopCampCard } from './HoopCamp';
import { MyConvocations } from './Convoke';
import { MyClubEvents } from './ClubEvents';
import { MyFees } from './Fees';
import { InboxLink } from './InboxLink';
import { ClubLifeLink } from './ClubLifeLink';
import { useSession } from '../lib/session';
import { pendingOf } from './Validate';
import { watchDays, type Player } from './api';
import { addDays, today } from '../hoopcamp/engine';
import { AssistCard, AssistTip } from '../assist/Assist';
import { campContext } from '../assist/context';
import './space.css';

/** part : 'top' = messages, convocations, cotisations, événements ; 'camp' = Hoop Camp et Playbook ; absent = tout */
export default function VestiaireCamp({ players, part }: { players: Player[]; part?: 'top' | 'camp' }) {
  const s = useSession();
  // Parent d'un de ces joueurs : adulte du club (discussions) ; sinon seulement les annonces
  const adult = !!s.user && players.some((p) => p.parent_uids?.includes(s.user!.uid));
  return (
    <>
      {part !== 'camp' && <>
        <InboxLink adult={adult} />
        <ClubLifeLink />
        <MyConvocations players={players} />
        <MyFees players={players} />
        <MyClubEvents clubs={[...new Set(players.map((p) => String(p.club_id ?? '')).filter(Boolean))]} teams={[...new Set(players.map((p) => String(p.team_id ?? '')).filter(Boolean))]} />
      </>}
      {part !== 'top' && <>
        {players.map((p) => <CampBlock key={p.id} p={p} parent={!!p.parent_uids.length && !p.account_uid} />)}
        <a className="next-game" href="#/camp/playbook"><span className="grow"><b>Playbook</b><small>{t('Les systèmes et exercices de ton coach, animés')}</small></span><span className="chev">›</span></a>
      </>}
    </>
  );
}
function CampBlock({ p, parent }: { p: Player; parent: boolean }) {
  const s = useSession();
  const mine = !!s.user && p.parent_uids.includes(s.user.uid);
  const [pending, setPending] = useState(0);
  useEffect(() => watchDays(p.id, addDays(today(), -21), (d) => setPending(pendingOf(d))), [p.id]);
  return (
    <section className="child">
      {parent && <div className="child-head"><b>{p.prenom}</b>{pending > 0 && <a className="pill-pend big" href={`#/camp/valider/${p.id}`}>{tn(pending, '{n} exercice à valider', '{n} exercices à valider')} ›</a>}</div>}
      <HoopCampCard p={p} viewer={parent ? 'parent' : 'player'} />
      {/* Parent : discussion avec Assist ; enfant : seulement un conseil tout fait */}
      {mine ? <AssistCard mode="camp" pid={p.id} sub={t('Des idées pour accompagner {n} dans ses progrès.', { n: p.prenom })} context={() => campContext(p)} />
        : p.account_uid === s.user?.uid ? <AssistTip /> : null}
    </section>
  );
}

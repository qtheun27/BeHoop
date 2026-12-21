import { lazy, Suspense, Component, useEffect, useState, type ReactNode } from 'react';
import { LegalUpdate } from './ui/LegalUpdate';
import { NewsReader } from './ui/NewsReader';
import { hideSplash } from './lib/splash';
import { CourtBg } from './ui/CourtBg';
import { useRoute } from './lib/router';
import { useSession } from './lib/session';
import { Icons, Logo, LangSwitch, Avatar, useWide, Loader, Screen } from './ui/kit';
import { Ico } from './ui/icons';
import { t } from './lib/i18n';
import { setReturnTo, takeReturnTo, haptic, store } from './lib/util';
import { AuthSheet, Onboarding, LinkFollowUp } from './screens/Auth';
import { Welcome } from './screens/Welcome';
import { Explore, ClubPage, TeamPage } from './screens/Explore';
import { Profile } from './screens/Profile';
import { Legal } from './screens/Legal';
import { Feed, PostPage } from './screens/Feed';
import { Season } from './screens/Season';
import { Locker } from './screens/Locker';
import { PlayMenu, HoopBall } from './ui/PlayMenu';
import { Publish } from './screens/Publish';
import { NewsPage } from './screens/News';
import { ClubHub } from './screens/ClubHub';
import { CompPage } from './screens/CompPage';
import { MatchPage } from './screens/MatchPage';
import { useClubRoles } from './club/roles';

const Montage = lazy(() => import('./screens/Montage'));
const Moderation = lazy(() => import('./screens/Moderation'));
const Watch = lazy(() => import('./screens/Watch'));
const BestofPage = lazy(() => import('./screens/Bestof'));
const StudioPage = lazy(() => import('./screens/Studio'));
const Film = lazy(() => import('./screens/Film'));
const Tv = lazy(() => import('./screens/Tv'));
const StatsSeason = lazy(() => import('./screens/StatsSeason'));
const StatSheet = lazy(() => import('./screens/StatSheet').then((m) => ({ default: m.StatSheet })));
// Espace Club (espace « travail » : Hoop Camp, entraînements, Tactique) : chargé à la demande
const Space = lazy(() => import('./club/Space'));
const Camp = lazy(() => import('./club/Camp'));
const Inbox = lazy(() => import('./club/Inbox'));
const ClubLife = lazy(() => import('./club/ClubLife'));

const tr = t;
/** Sans compte : les onglets utiles (le reste se débloque en se connectant) */
const ANON_TABS: [string, React.ReactNode, string][] = [['fil', Icons.home, 'Accueil'], ['explorer', Icons.search, 'Arena'], ['actus', <Ico n="news" />, 'Actus']];
const LOCKED = ['Tribune', 'Saison', 'Vestiaire', 'Jouer'];
/** Pages réservées aux comptes (onglets verrouillés et leurs sous-pages) */
const MEMBERS_ONLY = new Set(['stats', 'stats-saison', 'filmer', 'matchs', 'equipes', 'vestiaire', 'publier', 'montage', 'camp', 'espace', 'moderation', 'messages', 'club-vie']);
/** Toucher l'onglet où l'on est déjà (à sa racine) : remonte en haut en douceur, comme dans les applis du téléphone */
const toTopIfHere = (id: string) => (e: React.MouseEvent) => {
  const here = (location.hash.replace(/^#\/?/, '') || 'fil').split(/[/?]/)[0];
  if (here === id && location.hash.replace(/^#\/?/, '').split('/').length <= 1) { e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); }
};
const TABS = [
  { id: 'fil', label: 'Tribune', icon: Icons.home }, { id: 'explorer', label: 'Arena', icon: Icons.search },
  { id: 'jouer', label: 'Jouer', icon: <HoopBall /> },
  { id: 'matchs', label: 'Saison', icon: Icons.cal }, { id: 'vestiaire', label: 'Vestiaire', icon: <Ico n="locker" /> },
];

export function App() {
  const s = useSession();
  const wide = useWide();
  const [page, a, b] = useRoute();
  // « Jouer » : le ballon ouvre les actions rapides (fermées à chaque changement de page)
  const [play, setPlay] = useState(false);
  // Après une première fermeture, le bouton joue l'animation inverse (le ballon ressort du panier) au lieu de l'arrivée
  const [playBack, setPlayBack] = useState(false);
  useEffect(() => { if (play) setPlayBack(true); }, [play]);
  useEffect(() => setPlay(false), [page, a]);
  useEffect(() => { if (s.ready) hideSplash(); }, [s.ready]);
  // Sans compte, une page réservée (lien direct) : retour à l'accueil, et on y reviendra après la connexion
  useEffect(() => {
    if (s.ready && !s.user && MEMBERS_ONLY.has(page)) { setReturnTo(location.hash); location.replace('#/fil'); }
  }, [s.ready, s.user, page]);
  // Connecté (profil prêt, accueil passé) et arrivé sur la Tribune : la page demandée avant la connexion, s'il y en a une
  useEffect(() => {
    if (s.user && s.profile?.onboarded && page === 'fil') { const back = takeReturnTo(); if (back && back !== location.hash) location.hash = back; }
  }, [s.user, s.profile?.onboarded, page]); // eslint-disable-line react-hooks/exhaustive-deps
  // BeHoop TV (behoop.be/tv) : page plein écran pour télévision, sans compte ni barre de navigation
  if (page === 'tv') return <Guard key="tv"><Suspense fallback={<Loader full />}><Tv /></Suspense></Guard>;
  if (!s.ready) return <Loader full />;
  // Arrivé par un lien de vidéo partagée : directement la vidéo ; le choix des clubs viendra à la prochaine ouverture
  if (s.user && s.profile && !s.profile.onboarded && !/^#\/video\//.test(location.hash)) return <Onboarding />;
  if (s.user && !s.profile && !s.authSheet) return <AuthSheet onClose={() => {}} finishOnly />;

  // Écran de départ sans compte (behoop.be) : l'accueil, plein écran, avec la connexion sur place ; connecté : la Tribune
  if (!s.user && (page === '' || page === 'fil' || MEMBERS_ONLY.has(page))) return (
    <>
      <NewsReader />
      <Welcome />
      {s.authSheet !== undefined && <AuthSheet onClose={s.closeAuth} />}
      <LinkFollowUp />
      {s.toastMsg && <div className="toast" role="status">{s.toastMsg}</div>}
    </>
  );

  // Espace Club : sa propre ambiance et sa propre navigation (pas de parquet, pas de barre du bas de l'espace loisir)
  if (page === 'espace') return (
    <>
      <NewsReader />
      <Guard key="espace"><Suspense fallback={<main className="screen"><Loader /></main>}><Space sub={a} arg={b} /></Suspense></Guard>
      {s.authSheet !== undefined && <AuthSheet onClose={s.closeAuth} />}
      <LinkFollowUp />
      {s.toastMsg && <div className="toast" role="status">{s.toastMsg}</div>}
    </>
  );

  let el;
  switch (page) {
    case 'explorer': el = <Explore />; break;
    // Connecté : page club/équipe avec son propre fil ; sinon fiches publiques
    case 'club': el = s.user ? <ClubHub clubId={+a} /> : <ClubPage id={+a} />; break;
    case 'equipe': el = s.user ? <ClubHub teamId={+a} /> : <TeamPage id={+a} />; break;
    case 'competition': el = <CompPage id={a} />; break;
    case 'match': el = <MatchPage serie={+a} id={+b} />; break;
    case 'publier': el = s.isChild ? <ChildOnly /> : <Publish />; break;
    case 'montage': el = s.isChild ? <ChildOnly /> : <Montage id={a} />; break;
    case 'matchs': el = <Season sub={a} arg={b} />; break;
    case 'vestiaire': el = <Locker />; break;
    case 'profil': el = <Profile />; break;
    case 'legal': el = <Legal doc={a} />; break;
    case 'moderation': el = <Moderation />; break;
    case 'camp': el = <Camp sub={a} arg={b} />; break;
    case 'video': el = <Watch id={a} t={b} />; break;
    case 'bestof': el = s.isChild ? <ChildOnly /> : <BestofPage id={a ?? 'nouveau'} />; break;
    case 'studio': el = s.isChild ? <ChildOnly /> : <StudioPage key={a ?? 'nouveau'} id={a} />; break;
    case 'stats': el = <StatSheet serie={+a} id={+b} />; break;
    case 'stats-saison': el = <StatsSeason teamId={+a} />; break;
    // Filmer (beta) : réservé au super admin tant que la fonction n'est pas aboutie
    case 'filmer': el = s.isAdmin ? <Film /> : s.isChild ? <ChildOnly /> : <Publish />; break;
    case 'post': el = <PostPage id={a} />; break;
    case 'actus': el = <NewsPage />; break;
    // Ancien onglet équipe (liens des notifications) : tout est maintenant dans Saison, l'équipe choisie est gardée
    case 'equipes': el = <ToSeason team={a ? +a : undefined} />; break;
    case 'messages': el = s.isChild ? <ChildOnly /> : <Inbox key={a ?? ''} id={a} />; break;
    case 'club-vie': el = s.isChild ? <ChildOnly /> : <ClubLife tab={a} />; break;
    default: el = <Feed />;
  }
  const tab = page === 'camp' || page === 'messages' || page === 'club-vie' || page === 'stats-saison' || page === 'equipes' ? 'matchs' : page === 'club' || page === 'equipe' || page === 'actus' || page === 'competition' || page === 'match' ? 'explorer' : page === 'montage' ? 'publier' : page;
  return (
    <>
      <CourtBg />
      <NewsReader />
      <Guard key={location.hash}><Suspense fallback={<main className="screen"><Loader /></main>}>{el}</Suspense></Guard>
      <LegalUpdate />
      {wide && <SideNav tab={page === 'actus' ? 'actus' : tab} onPlay={() => setPlay(true)} />}
      {play && s.user && !s.isChild && <PlayMenu side={wide} onClose={() => setPlay(false)} />}
      <nav className={`tabbar${s.user ? '' : ' anon'}`} aria-label={tr('Navigation principale')}>
        {/* Sans compte : seulement ce qui sert (accueil, Arena, actus) et la connexion mise en avant */}
        {!s.user && <>
          {ANON_TABS.map(([id, ic, l]) => <a key={id} href={`#/${id}`} onClick={toTopIfHere(id)} className={(page === 'actus' ? 'actus' : tab) === id ? 'on' : ''}>{ic}<span>{tr(l)}</span></a>)}
          <button className="tab-login" onClick={() => s.requireAuth()}><Ico n="user" /><span>{tr('Connexion')}</span></button>
        </>}
        {s.user && TABS.filter((t) => !(s.isChild && t.id === 'jouer')).map((t) => t.id === 'jouer' ? (
          <button key={t.id} className="tab-ball" data-back={playBack || undefined} aria-expanded={play} aria-haspopup="dialog" onClick={() => { haptic(10); if (play) dispatchEvent(new Event('behoop:play-close')); else setPlay(true); }}>
            {t.icon}<span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{tr('Jouer')}</span>
          </button>) : (
          <a key={t.id} href={`#/${t.id}`} onClick={toTopIfHere(t.id)} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined}>
            {t.icon}<span>{tr(t.label)}</span>
          </a>
        ))}
      </nav>
      {s.authSheet !== undefined && <AuthSheet onClose={s.closeAuth} />}
      <LinkFollowUp />
      {s.toastMsg && <div className="toast" role="status">{s.toastMsg}</div>}
    </>
  );
}

/** Ordinateur : navigation à gauche (la barre du bas est masquée), même destinations que sur téléphone, plus les actus */
function SideNav({ tab, onPlay }: { tab: string; onPlay: () => void }) {
  const s = useSession();
  // Espace Club : seulement pour les coachs et les admins (joueurs et parents ont tout dans le Vestiaire)
  const roles = useClubRoles();
  const items: [string, React.ReactNode, string][] = [
    ['fil', Icons.home, 'Tribune'], ['explorer', Icons.search, 'Arena'], ['actus', <Ico n="news" />, 'Actus'],
    ['matchs', Icons.cal, 'Saison'], ['vestiaire', <Ico n="locker" />, 'Vestiaire'],
  ];
  if (!s.user) return (
    <nav className="sidenav" aria-label={tr('Navigation principale')}>
      <a className="brand" href="#/fil" aria-label={tr('BeHoop, accueil')}><Logo size={40} /></a>
      <div className="side-items">
        {ANON_TABS.map(([id, ic, l]) => <a key={id} href={`#/${id}`} onClick={toTopIfHere(id)} className={tab === id ? 'on' : ''}>{ic}<span>{tr(l)}</span></a>)}
      </div>
      {/* Le reste de l'appli, verrouillé : on montre ce qu'on gagne à se connecter */}
      <div className="side-unlock">
        <b>{tr('Débloque toute l’appli')}</b>
        <ul>{LOCKED.map((l) => <li key={l}><Ico n="lock" size={15} />{tr(l)}</li>)}</ul>
        <button className="btn" onClick={() => s.requireAuth()}>{tr('Se connecter')}</button>
        <small>{tr('Gratuit · un compte pour tout')}</small>
      </div>
      <div className="side-foot"><LangSwitch seg /></div>
    </nav>
  );
  return (
    <nav className="sidenav" aria-label={tr('Navigation principale')}>
      <a className="brand" href="#/fil" aria-label={tr('BeHoop, accueil')}><Logo size={40} /></a>
      <div className="side-items">
        {items.map(([id, ic, l]) => <a key={id} href={`#/${id}`} onClick={toTopIfHere(id)} className={tab === id ? 'on' : ''}>{ic}<span>{tr(l)}</span></a>)}
      </div>
      {/* Actions de la barre latérale : toutes en .side-cta (même taille, même forme) ; seule la couleur change */}
      {!s.isChild && <button className="btn side-cta" onClick={onPlay}><Ico n="ball" />{tr('Jouer')}</button>}
      {(roles?.manage || roles?.invited) && <a className="btn side-cta side-club" href="#/espace" title={tr('Hoop Camp, entraînements, tactique')}><Ico n="bolt" />{tr('Espace Club')}</a>}
      <div className="side-foot">
        {s.user ? <a className={`side-me${tab === 'profil' ? ' on' : ''}`} href="#/profil"><Avatar name={s.profile?.displayName ?? '?'} src={s.profile?.avatarUrl} /><span className="ellipsis">{s.profile?.displayName ?? tr('Mon profil')}</span></a>
          : <button className="btn secondary" onClick={() => s.requireAuth()}>{tr('Se connecter')}</button>}
        <LangSwitch seg />
      </div>
    </nav>
  );
}

/** Ancien lien #/equipes/{id} : ouvre Saison sur cette équipe */
function ToSeason({ team }: { team?: number }) {
  useEffect(() => { if (team) store.set('behoop.equipe', team); location.replace('#/matchs'); }, [team]);
  return null;
}

/** Accès enfant : publier et monter des vidéos sont réservés aux adultes */
function ChildOnly() {
  return <Screen title={tr('BeHoop')}><p className="center muted" style={{ marginTop: 40 }}>{tr('Cette partie est réservée aux parents et aux coachs.')}</p></Screen>;
}

/** Une erreur dans un écran n'efface pas toute l'appli : message et bouton pour recharger (remis à zéro à chaque navigation) */
class Guard extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() {
    if (!this.state.err) return this.props.children;
    return <main className="screen"><div className="err" role="alert" style={{ marginTop: 40 }}><span style={{ flex: 1 }}>{t('Cette page n’a pas pu s’afficher.')}</span>
      <button className="btn small" onClick={() => location.reload()}>{t('Recharger')}</button></div></main>;
  }
}

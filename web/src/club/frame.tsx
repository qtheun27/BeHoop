// Cadre commun de « Messages » et « Vie du club » : même contenu, habillé selon l'espace où on l'ouvre.
//  • BeHoop (Vestiaire) : écran BeHoop (barre du haut sous l'encoche, grand titre, styles BeHoop) ;
//  • Espace Club : page de l'Espace Club (bandeau de titre, styles de l'Espace Club), routes #/espace/…
import { createContext, useContext, type ReactNode } from 'react';
import { Screen } from '../ui/kit';
import { Ico, type IconName } from '../ui/icons';

const WorkCtx = createContext(false);
export const useWork = () => useContext(WorkCtx);
/** Adresse d'une page selon l'espace : #/messages ou #/espace/messages */
export const useHref = () => { const w = useWork(); return (p: string) => (w ? `#/espace/${p}` : `#/${p}`); };

export function Frame({ work, title, head, icon, intro, back, children }: { work?: boolean; title: string; head: string; icon: IconName; intro?: string; back: string; children: ReactNode }) {
  if (work) return (
    <WorkCtx.Provider value>
      <section className="hc-hero small"><div className="hc-kick"><Ico n={icon} />{title}</div><h2>{head}</h2>{intro && <p>{intro}</p>}</section>
      <div className="ib">{children}</div>
    </WorkCtx.Provider>
  );
  return <WorkCtx.Provider value={false}><Screen title={title} back={back}><div className="ib">{children}</div></Screen></WorkCtx.Provider>;
}

/** Bouton « créer » en tête de liste */
export function NewBtn({ icon, title, sub, onClick }: { icon: IconName; title: string; sub: string; onClick: () => void }) {
  return <button className="cta-new" onClick={onClick}><Ico n={icon} /><span><b>{title}</b><small>{sub}</small></span><Ico n="plus" /></button>;
}

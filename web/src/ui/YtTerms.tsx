import { t } from '../lib/i18n';

/** Mention exigée par YouTube là où l'on connecte sa chaîne (lien seulement hors d'un bouton) */
export function YtTerms({ link = true }: { link?: boolean }) {
  const txt = t("En connectant ta chaîne, tu acceptes les Conditions d'utilisation de YouTube.");
  if (!link) return <>{txt}</>;
  return <span className="muted" style={{ fontSize: 13 }}>{txt.replace(/\.$/, '')} (<a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">youtube.com/t/terms</a>).</span>;
}

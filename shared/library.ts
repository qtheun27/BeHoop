// « Mes créations » : une fiche par personne (libraries/{uid}) qui liste ses Passes et Moments avec leurs photos.
// L'appli la lit en une seule lecture (galerie complète, compteurs), puis ne charge que les Passes affichées.
// Écrite seulement par le serveur (Worker, rendu des Moments) ; lisible par son propriétaire.

export const LIB_V = 1;
export interface LibEntry { id: string; at: number; type: string; photos: string[]; off?: boolean }

/** Entrée de la fiche pour une publication (null : pas une Passe ni un Moment) */
export function libEntry(id: string, p: { type?: string; createdAt?: unknown; hidden?: boolean; hiddenReason?: string | null; payload?: { photos?: { key?: unknown }[] } }): LibEntry | null {
  if (!p || !['photo', 'message', 'moment'].includes(String(p.type))) return null;
  const at = typeof p.createdAt === 'number' ? p.createdAt : p.createdAt instanceof Date ? p.createdAt.getTime()
    : typeof (p.createdAt as { toMillis?: () => number })?.toMillis === 'function' ? (p.createdAt as { toMillis: () => number }).toMillis() : Date.now();
  const photos = (p.payload?.photos ?? []).map((x) => x?.key).filter((k): k is string => typeof k === 'string' && k.length > 0);
  // Masquée par la modération (pas par l'auteur lui-même) : hors de la galerie
  const off = !!p.hidden && p.hiddenReason !== 'auteur';
  return { id, at, type: String(p.type), photos, ...(off ? { off: true } : {}) };
}

/** Vignette (480 px) d'une photo stockée : même dossier, suffixe _t ; les autres adresses n'en ont pas */
export const thumbKey = (key: string) => (/^photos\/.+\.jpg$/.test(key) && !key.endsWith('_t.jpg') ? key.replace(/\.jpg$/, '_t.jpg') : key);

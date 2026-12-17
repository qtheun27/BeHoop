// « Filmer autonome » : le matériel convient-il ? Vérifié avant d'afficher le bouton (sans demander la caméra),
// puis de nouveau à l'ouverture de la caméra (résolution réelle) et pendant le tournage (images traitées par seconde).

export interface Support { ok: boolean; reason?: string }

/** Vérification sans permission : fonctions du navigateur, processeur et mémoire annoncés, présence d'une caméra */
export async function filmSupport(): Promise<Support> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return { ok: false, reason: 'Pas d’accès à la caméra sur cet appareil.' };
  if (typeof MediaRecorder === 'undefined') return { ok: false, reason: 'Cet appareil ne sait pas enregistrer de vidéo depuis l’appli.' };
  const c = document.createElement('canvas') as HTMLCanvasElement & { captureStream?: unknown };
  if (typeof c.captureStream !== 'function') return { ok: false, reason: 'Cet appareil ne sait pas enregistrer le cadrage automatique.' };
  const cores = navigator.hardwareConcurrency, mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (cores && cores < 4) return { ok: false, reason: 'Processeur trop juste pour suivre le jeu en direct.' };
  if (mem && mem < 3) return { ok: false, reason: 'Mémoire trop juste pour suivre le jeu en direct.' };
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    if (!devs.some((d) => d.kind === 'videoinput')) return { ok: false, reason: 'Aucune caméra trouvée.' };
  } catch { /* liste indisponible : on laisse essayer */ }
  return { ok: true };
}

/** Résolution minimale de la caméra pour un cadrage utile (en dessous, recadrer donne une image floue) */
export const MIN_SRC_W = 1280;

/** Largeur de la vidéo produite selon la caméra : 1080p si la caméra le permet, sinon 720p */
export const outWidthFor = (srcW: number) => (srcW >= 1920 ? 1920 : 1280);

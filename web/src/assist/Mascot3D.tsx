// Assist en 3D dans la discussion : l'image 2D reste affichée pendant le chargement, si WebGL échoue
// ou si l'appareil demande moins d'animations.
import { useEffect, useRef, useState } from 'react';
import { Mascot, type Pose } from './Mascot';
import type { Mascot3D as M3, Mode3D } from './assist3d';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// pas de 3D seulement si la connexion est vraiment mauvaise (économie de données, 2G)
export const light = () => { const n = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  return !!n.connection?.saveData || /2g/.test(n.connection?.effectiveType || ''); };
const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };

/** Démarre le téléchargement de la 3D en avance (au toucher de la carte Assist) */
export function preload3D() { if (reduced() || light() || !webgl()) return; import('./assist3d').then((x) => x.preload()).catch(() => {}); }

export function Mascot3D({ mode, pose, talking }: { mode: Mode3D; pose: Pose; talking?: boolean }) {
  const box = useRef<HTMLDivElement>(null), m = useRef<M3 | null>(null);
  const [state, setState] = useState<'load' | 'ok' | 'off'>(() => (reduced() || light() || !webgl() ? 'off' : 'load'));
  useEffect(() => {
    if (state === 'off' || !box.current) return;
    let alive = true;
    // une toile neuve à chaque montage (un contexte WebGL libéré ne se réutilise pas)
    const cv = document.createElement('canvas'); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Assist'); cv.onclick = () => m.current?.poke();
    box.current.appendChild(cv);
    import('./assist3d').then((x) => x.createMascot3D(cv, mode)).then((inst) => { if (!alive) { inst.dispose(); return; } m.current = inst; cv.className = 'on'; setState('ok'); })
      .catch(() => { if (alive) setState('off'); });
    return () => { alive = false; m.current?.dispose(); m.current = null; cv.remove(); };
  }, [state === 'off']); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { m.current?.setMode(mode); }, [mode, state]);
  useEffect(() => { m.current?.setTalking(!!talking); }, [talking, state]);
  if (state === 'off') return <Mascot pose={pose} talking={talking} />;
  return (
    <div className="mascot3d" ref={box}>
      {state !== 'ok' && <Mascot pose={pose} talking={talking} />}
    </div>
  );
}

// Assist en 3D partout (cartes et discussion) : l'image 2D ne sert que pendant le chargement,
// si WebGL échoue ou si la connexion est vraiment mauvaise (économie de données, 2G).
import { useEffect, useRef, useState } from 'react';
import { Mascot, miniOf, type Pose } from './Mascot';
import type { Mascot3D as M3, Mode3D } from './assist3d';

// pas de 3D seulement si la connexion est vraiment mauvaise (économie de données, 2G)
export const light = () => { const n = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  return !!n.connection?.saveData || /2g/.test(n.connection?.effectiveType || ''); };
const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };

/** Démarre le téléchargement de la 3D en avance (au toucher de la carte Assist) */
export function preload3D() { if (light() || !webgl()) return; import('./assist3d').then((x) => x.preload()).catch(() => {}); }

export function Mascot3D({ mode, pose, talking, mini, paused }: { mode: Mode3D; pose: Pose; talking?: boolean; mini?: boolean; paused?: boolean }) {
  const box = useRef<HTMLDivElement>(null), m = useRef<M3 | null>(null);
  const [state, setState] = useState<'load' | 'ok' | 'off'>(() => (light() || !webgl() ? 'off' : 'load'));
  useEffect(() => {
    if (state === 'off' || !box.current) return;
    let alive = true;
    // une toile neuve à chaque montage (un contexte WebGL libéré ne se réutilise pas)
    const cv = document.createElement('canvas'); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Assist'); if (!mini) cv.onclick = () => m.current?.poke();
    box.current.appendChild(cv);
    import('./assist3d').then((x) => x.createMascot3D(cv, mode, mini)).then((inst) => { if (!alive) { inst.dispose(); return; } m.current = inst; cv.className = 'on'; setState('ok'); })
      .catch(() => { if (alive) setState('off'); });
    return () => { alive = false; m.current?.dispose(); m.current = null; cv.remove(); };
  }, [state === 'off']); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { m.current?.setMode(mode); }, [mode, state]);
  useEffect(() => { m.current?.setTalking(!!talking); }, [talking, state]);
  useEffect(() => { m.current?.pause(!!paused); }, [paused, state]);
  const flat = mini ? <img src={miniOf(pose)} alt="" /> : <Mascot pose={pose} talking={talking} />;
  if (state === 'off') return flat;
  return (
    <div className={`mascot3d${mini ? ' mini' : ''}`} ref={box}>
      {state !== 'ok' && flat}
    </div>
  );
}

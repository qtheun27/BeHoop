// Assist, la mascotte BeHoop : images 3D détourées (corps + tête séparés), animées en CSS
// (respiration, rebond, tête qui suit, clignement des yeux). Une pose par rôle : ballon (club), tablette (coach), sifflet (Hoop Camp).
import { useId } from 'react';
import sifB from './img/sifflet-body.webp';
import sifH from './img/sifflet-head.webp';
import sifM from './img/sifflet-mini.webp';
import tabB from './img/tablette-body.webp';
import tabH from './img/tablette-head.webp';
import tabM from './img/tablette-mini.webp';
import balB from './img/ballon-body.webp';
import balH from './img/ballon-head.webp';
import balM from './img/ballon-mini.webp';
import './assist.css';

export type Pose = 'sifflet' | 'tablette' | 'ballon';
type Eye = [number, number, number, number];
/** Coordonnées dans l'image d'origine (détourage) : taille, yeux (centre, rayons), pivot de la tête, couleur des paupières */
const P: Record<Pose, { w: number; h: number; body: string; head: string; mini: string; eyes: Eye[]; pivot: [number, number]; lid: string[] }> = {
  sifflet: { w: 554, h: 814, body: sifB, head: sifH, mini: sifM, eyes: [[165, 195, 36, 42], [290, 192, 30, 40]], pivot: [250, 305], lid: ['#dc6f3a', '#cc4c17'] },
  tablette: { w: 508, h: 819, body: tabB, head: tabH, mini: tabM, eyes: [[178, 200, 38, 44], [291, 195, 34, 42]], pivot: [205, 365], lid: ['#d96937', '#d84e16'] },
  ballon: { w: 481, h: 824, body: balB, head: balH, mini: balM, eyes: [[211, 198, 38, 44], [325, 194, 34, 42]], pivot: [228, 355], lid: ['#cb693c', '#ce4a17'] },
};
export const miniOf = (p: Pose) => P[p].mini;
const darker = (hex: string) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.85).toString(16).padStart(2, '0')).join('');

export function Mascot({ pose, talking, className }: { pose: Pose; talking?: boolean; className?: string }) {
  const id = useId().replace(/:/g, '');
  const c = P[pose];
  return (
    <svg className={`mascot${talking ? ' talking' : ''}${className ? ` ${className}` : ''}`} viewBox={`-40 -30 ${c.w + 80} ${c.h + 50}`} role="img" aria-label="Assist">
      <defs><radialGradient id={`${id}ao`}><stop offset="0" stopColor="#000" stopOpacity=".7" /><stop offset=".6" stopColor="#000" stopOpacity=".3" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient></defs>
      <ellipse className="m-shadow" cx={c.w / 2} cy={c.h - 8} rx={c.w * 0.38} ry={18} fill={`url(#${id}ao)`} />
      <g className="m-rig" style={{ transformOrigin: `${c.w / 2}px ${c.h}px` }}>
        <g className="m-body" style={{ transformOrigin: `${c.w / 2}px ${c.h}px` }}><image href={c.body} width={c.w} height={c.h} /></g>
        <g className="m-head" style={{ transformOrigin: `${c.pivot[0]}px ${c.pivot[1]}px` }}>
          <image href={c.head} width={c.w} height={c.h} />
          {c.eyes.map(([x, y, rx, ry], i) => (
            <g key={i}>
              <clipPath id={`${id}e${i}`}><ellipse cx={x} cy={y} rx={rx + 6} ry={ry + 4} /></clipPath>
              <g clipPath={`url(#${id}e${i})`}>
                <g className="m-lid" style={{ '--d': `${2 * ry + 6}px`, '--c': `${Math.round(ry * 0.92)}px` } as React.CSSProperties}><ellipse cx={x} cy={y} rx={rx + 12} ry={ry + 3} fill={darker(c.lid[i]!)} /></g>
                <g className="m-lid" style={{ '--d': `${-2 * ry - 6}px`, '--c': `${-Math.round(ry * 0.92)}px` } as React.CSSProperties}>
                  <ellipse cx={x} cy={y} rx={rx + 12} ry={ry + 3} fill={c.lid[i]} />
                  <ellipse cx={x} cy={y} rx={rx + 12} ry={ry + 3} fill="none" stroke="#3a1606" strokeWidth={4} />
                </g>
              </g>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

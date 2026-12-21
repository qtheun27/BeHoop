import { Logo } from './kit';
import type { TextBg } from '../../../shared/studio';

/** Logo BeHoop de la carte de fin d'un montage (emblème clair ou sombre selon le fond), en petit en bas */
export const EndLogo = ({ bg, solo }: { bg: TextBg; solo?: boolean }) => (
  <div className={`st-endlogo${solo ? ' solo' : ''}${bg === 'white' ? ' light' : ''}${bg === 'orange' ? ' onorange' : ''}`} aria-hidden><Logo size={solo ? 40 : 22} /><small>behoop.be</small></div>
);

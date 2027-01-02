import { describe, it, expect } from 'vitest';
import { clipPartArgs, studioJoinArgs } from './studioCore';
import { TR_LEN } from '../../shared/studio';

describe('Studio : assemblage FFmpeg', () => {
  it('enchaîne coupe, vague et transition avec les bons instants', () => {
    const r = studioJoinArgs({ W: 1080, H: 1920, output: 'o.mp4', wave: 'w/%04d.png', whoosh: 'wh.m4a', matchSound: true, music: { path: 'm.mp3', start: 3 },
      parts: [{ path: 'a.mp4', duration: 3, tr: 'fade', sfx: 'ballon.m4a' }, { path: 'b.mp4', duration: 4, tr: 'wave' }, { path: 'c.mp4', duration: 5, tr: 'cut', sfx: 'impact.m4a' }, { path: 'd.mp4', duration: 2 }] });
    expect(r.starts).toEqual([0, 3 - TR_LEN, 3 - TR_LEN + 4, 3 - TR_LEN + 4 + 5]);
    expect(r.duration).toBeCloseTo(3 + 4 + 5 + 2 - TR_LEN);
    const fc = r.args[r.args.indexOf('-filter_complex') + 1];
    expect(fc).toContain(`xfade=transition=fade:duration=${TR_LEN}:offset=2.500`);
    expect(fc).toContain('concat=n=2:v=1:a=1');
    expect(fc).toContain('setpts=PTS-STARTPTS+6.150/TB'); // vague centrée sur la coupure à 6,5 s
    expect(fc).toContain('adelay=6500|6500'); // bruitage du 3e bloc à son début (6,5 s)
    expect(fc).toContain('adelay=6200|6200'); // whoosh de la vague, juste avant la coupure
    expect(fc).toMatch(/amix=inputs=\d+/);
    expect(fc).toContain('volume=0.45'); // son des vidéos baissé sous la musique
  });
  it('coupe le son des vidéos quand la musique les remplace', () => {
    const r = studioJoinArgs({ W: 1920, H: 1080, output: 'o.mp4', matchSound: false, music: { path: 'm.mp3', start: 0 }, parts: [{ path: 'a.mp4', duration: 3 }, { path: 'b.mp4', duration: 3 }] });
    const fc = r.args[r.args.indexOf('-filter_complex') + 1];
    expect(fc).toContain('anullsink');
    expect(fc).not.toContain('volume=0.45');
  });
});
describe('Studio : logo BeHoop', () => {
  it('posé sur les passages, jamais sur un Moment (il a déjà le sien) ni sur la carte de fin', () => {
    const r = studioJoinArgs({ W: 1080, H: 1920, output: 'o.mp4', bug: 'bug.mov', parts: [{ path: 'a', duration: 3, logo: true, tr: 'fade' }, { path: 'b', duration: 4, logo: true }, { path: 'm', duration: 5 }, { path: 'c', duration: 2, logo: true }, { path: 'end', duration: 2.5 }] });
    const fc = r.args[r.args.indexOf('-filter_complex') + 1];
    expect(fc).toContain("overlay=W-w-24:300:shortest=1:enable='between(t,0.000,6.499)+between(t,11.500,13.499)'");
    expect(studioJoinArgs({ W: 1920, H: 1080, output: 'o', bug: 'b', parts: [{ path: 'm', duration: 5 }] }).args.join(' ')).not.toContain('stream_loop');
  });
  it('coin repris avant le recadrage', () => {
    const a = clipPartArgs({ input: 'i', start: 2, len: 5, W: 1080, H: 1920, fit: 'full', pos: 1, sound: true, output: 'o', t0: 1, patch: 'p.mp4' }).join(' ');
    expect(a).toContain('[0:v]trim=start=3.000:duration=5.000,setpts=PTS-STARTPTS[m0];[m0][2:v]overlay=1164:20:eof_action=pass,scale=');
  });
  it('Pixels : carrés posés sur le début du bloc suivant, mêmes durées que les autres transitions', () => {
    const P = (tr: 'pixelize' | 'cut') => ({ path: 'x', duration: 3, tr }), j = studioJoinArgs({ parts: [P('pixelize'), P('cut')], output: 'o', W: 1080, H: 1920 } as Parameters<typeof studioJoinArgs>[0]), fc = j.args[j.args.indexOf('-filter_complex') + 1];
    expect(j.duration).toBeCloseTo(6 - TR_LEN); expect(fc).toContain('s=12x22'); expect(fc).toContain('alphamerge'); expect(fc).not.toContain('transition=pixelize');
  });
});

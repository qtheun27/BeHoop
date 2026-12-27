// Affiche animée, texte ou carte de fin à effet dans l'aperçu du Studio : le même dessin que la vidéo finale (shared/posterDraw.ts),
// mis à l'échelle. Une modification est préparée à côté puis remplace l'ancienne image : pas de clignotement pendant la frappe.
import { useEffect, useRef } from 'react';
import type { PosterData, TextFx } from '../../../shared/poster';
import type { TextLay } from '../../../shared/textLay';
import type { Mounted } from '../../../shared/posterDraw';

export type DrawnSpec = ({ p: PosterData; /** montage visé par le QR code */ id?: string } | ({ t: string; st: string; bg: string; fx: TextFx; /** carte de fin : logo BeHoop */ logo?: boolean } & TextLay)) & { d: number };

/** draw : reçoit la fonction qui affiche l'instant t (s) ; onReady : première image prête */
export function Drawn({ spec, format, draw, onReady }: { spec: DrawnSpec; format: 'v' | 'h'; draw: (f: (t: number) => void) => void; onReady: () => void }) {
  const box = useRef<HTMLDivElement>(null), cur = useRef<{ el: HTMLElement; m: Mounted } | null>(null), last = useRef(0), key = JSON.stringify(spec);
  const fit = (el: HTMLElement) => { const w = box.current?.clientWidth ?? 0; el.style.transform = `scale(${w / (format === 'v' ? 1080 : 1920)})`; };
  useEffect(() => { let shown = -1; draw((x) => { const f = Math.floor(Math.max(0, x) * 30), m = cur.current?.m; last.current = (f + 0.5) / 30; if (f !== shown && m) { shown = f; m.at(last.current); } }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let dead = false; const wrap = document.createElement('div');
    const go = async () => {
      try {
        const D = await import('../../../shared/posterDraw'); if (dead || !box.current) return;
        const el = document.createElement('div'); wrap.style.visibility = 'hidden'; wrap.append(el); box.current.append(wrap);
        const o = { format, d: spec.d, base: `${import.meta.env.BASE_URL}poster/` }, m = 'p' in spec ? D.mountPoster(el, spec.p, { ...o, id: spec.id }) : D.mountText(el, spec, { ...o, logo: spec.logo ? '/icons/' : undefined });
        fit(el); m.at(last.current); await m.ready; if (dead) return;
        cur.current?.el.parentElement?.remove(); cur.current = { el, m }; m.at(last.current); wrap.style.visibility = '';
      } finally { if (!dead) onReady(); }
    };
    const x = setTimeout(() => void go(), cur.current ? 120 : 0);
    return () => { dead = true; clearTimeout(x); if (cur.current?.el.parentElement !== wrap) wrap.remove(); };
  }, [key, format]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const o = new ResizeObserver(() => { if (cur.current) fit(cur.current.el); }); o.observe(box.current!); return () => o.disconnect(); }, [format]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box} className="sx-drawn" aria-hidden />;
}

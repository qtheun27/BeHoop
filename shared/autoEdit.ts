// « Monte pour moi » : à partir des éléments choisis (ou des moments forts d'un match), un montage complet proposé dans un style.
// Rien n'est retiré ni recoupé dans les passages choisis par l'utilisateur ; tout reste modifiable ensuite.
import { STUDIO_MAX_ITEMS, type Block, type SfxId, type StudioEnd, type TrId } from './studio';
import type { Highlight } from './highlights';

export const AUTO_STYLES = [
  { id: 'best', label: 'Highlights', sub: 'Coupes rapides, flashs et ralentis', mood: 'trap', own: ['bh-trap', 'bh-drill'], mix: 0.64, snap: true },
  { id: 'hype', label: 'Hype', sub: 'Très rythmé, gros effets', mood: 'monte', own: ['bh-electro', 'bh-jersey'], mix: 0.8, snap: true },
  { id: 'emo', label: 'Émotion', sub: 'Fondus et musique douce', mood: 'chill', own: [], mix: 0.76, snap: false },
  { id: 'recap', label: 'Résumé de match', sub: 'Dans l’ordre du match, son du public', mood: 'electro', own: ['bh-playground'], mix: 0.48, snap: false },
] as const;
export type AutoStyle = (typeof AUTO_STYLES)[number]['id'];
export interface AutoVideo { id: string; date: string; duration: number; chapters: { title: string; start: number; end: number }[]; highlights?: Highlight[] }

/** Passages proposés à partir des moments forts repérés dans un match */
export function fromHighlights(v: AutoVideo, h: Highlight[], style: AutoStyle, format: 'v' | 'h'): Block[] {
  const n = { best: 8, hype: 10, emo: 6, recap: 12 }[style], [pre, post] = { best: [3.5, 2], hype: [2.2, 1.3], emo: [4.5, 3], recap: [4, 2.5] }[style];
  const out: Highlight[] = [];
  for (const x of [...h].sort((a, b) => b.s - a.s)) { if (out.length >= n) break; if (out.every((o) => Math.abs(o.t - x.t) > pre + post)) out.push(x); }
  const r = (x: number) => Math.round(x * 10) / 10, end = v.duration || Infinity;
  return out.sort((a, b) => a.t - b.t).map((x) => { const s = Math.max(0, r(x.t - pre)); return { k: 'clip', v: v.id, s, e: Math.min(end, r(s + pre + post)), fit: format === 'v' ? 'full' : 'fit', pos: 0.5, snd: true } as Block; })
    .filter((b) => b.k === 'clip' && b.e - b.s >= 1);
}

const quarterOf = (v: AutoVideo | undefined, s: number) => v?.chapters.find((c) => s >= c.start && s < c.end)?.title ?? '';
export function autoEdit(items: Block[], style: AutoStyle, o: { title: string; videos: AutoVideo[] }): { items: Block[]; end: StudioEnd } {
  const vid = new Map(o.videos.map((v) => [v.id, v]));
  // Écran de titre déjà posé en tête par une proposition précédente : remplacé, pas empilé
  const body = items.filter((b, i) => !(i === 0 && b.k === 'text' && o.title && b.t === o.title.toUpperCase().slice(0, 120)));
  let l = body;
  if (style === 'recap') {
    // Ordre du match pour les passages seulement : photos, textes et Moments gardent leur place
    const clips = body.filter((b) => b.k === 'clip').sort((a, b) => (a.k === 'clip' && b.k === 'clip' ? (vid.get(a.v)?.date ?? '').localeCompare(vid.get(b.v)?.date ?? '') || a.v.localeCompare(b.v) || a.s - b.s : 0));
    let j = 0; l = body.map((b) => (b.k === 'clip' ? clips[j++] : b));
  }
  let c = 0; const last = l.map((b) => b.k).lastIndexOf('clip');
  const out = l.map((b, i): Block => {
    const nx = l[i + 1], new_ = b.k === 'clip' && nx?.k === 'clip' && (b.v !== nx.v || (style === 'recap' && quarterOf(vid.get(b.v), b.s) !== quarterOf(vid.get(nx.v), nx.s)));
    const cyc = (x: TrId[]) => x[i % x.length];
    const tr: TrId = !nx ? (style === 'emo' ? 'fadeblack' : 'wave') : style === 'emo' ? cyc(['fade', 'dissolve']) : style === 'recap' ? (new_ ? 'wave' : 'cut')
      : new_ ? 'wave' : style === 'hype' ? cyc(['zoomin', 'cut', 'fadewhite', 'hblur']) : cyc(['cut', 'fadewhite', 'cut']);
    if (b.k !== 'clip' && b.k !== 'vid') return { ...b, tr };
    const len = b.e - b.s, k = c++, slow = (style === 'best' && (k % 3 === 2 || i === last)) || (style === 'hype' && k % 4 === 3) || (style === 'emo' && i === last);
    // Réglages déjà faits à la main sur le passage : gardés
    if (b.replay || b.slow != null) return { ...b, tr };
    // Ralenti progressif sur l'action, seulement si on sait où elle est (moment fort repéré dans le passage)
    const h = b.k === 'clip' && !slow && ((style === 'best' && k % 3 === 1) || (style === 'emo' && k % 2 === 0)) ? (vid.get(b.v)?.highlights ?? []).filter((x) => x.t > b.s + 0.5 && x.t < b.e - 0.5).sort((x, y) => y.s - x.s)[0] : undefined;
    return { ...b, tr, ...(slow && len >= 3 ? { replay: style === 'emo' && len >= 4 ? 3 : 2 } : h && len >= 3 ? { slow: Math.round((h.t - b.s) * 10) / 10 } : {}) };
  });
  const st = style === 'emo' ? 'clean' as const : 'impact' as const, sfx: SfxId | undefined = style === 'emo' ? undefined : style === 'hype' ? 'impact' : 'whoosh';
  const intro: Block[] = o.title ? [{ k: 'text', t: o.title.toUpperCase().slice(0, 120), st, bg: style === 'hype' ? 'grad' : 'black', d: 2, tr: style === 'emo' ? 'fadeblack' : 'wave', ...(sfx ? { sfx } : {}) }] : [];
  return { items: [...(out.length < STUDIO_MAX_ITEMS ? intro : []), ...out], end: { t: o.title, st, bg: 'black' } };
}

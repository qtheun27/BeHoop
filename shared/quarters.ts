import type { MediaItem, VideoSeg } from './types';

/**
 * Classe automatiquement les médias par quart-temps.
 * 1. tri par date de prise de vue ;
 * 2. si des photos de tableau d'affichage sont marquées « fin du quart N », elles servent de bornes ;
 * 3. sinon (ou pour compléter), on coupe aux plus grands écarts de temps entre médias consécutifs.
 */
export function assignQuarters<T extends MediaItem>(items: T[]): T[] {
  if (!items.length) return [];
  const whole = longTakes(items); if (whole) return whole;
  // Dates aberrantes : une vidéo « préparée » par l'iPhone au moment de la sélection peut porter la date du jour au lieu
  // de celle du match. À plus de 3 h de la médiane, un média ne sert pas au découpage (il créerait une fausse coupure
  // et décalerait tout d'un quart) ; il est rangé à part : les longues vidéos (un quart entier) dans l'ordre de leur nom
  // sur Q1, Q2…, les autres réparties dans l'ordre.
  const times = items.map((m) => m.takenAt).sort((a, b) => a - b);
  const med = times[Math.floor(times.length / 2)];
  const odd = (m: T) => Math.abs(m.takenAt - med) > 3 * 3600e3;
  const dated = byTime(items.filter((m) => !odd(m)));
  const undated = items.filter(odd).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const spread = (l: T[]) => l.map((m, i) => ({ ...m, quarter: (Math.min(4, Math.floor((i * 4) / l.length) + 1)) as 1 | 2 | 3 | 4, order: items.length + i }));
  const long = undated.filter((m) => m.kind === 'video' && (m.duration ?? 0) >= 300);
  return [...dated, ...(long.length <= 4 ? long.map((m, i) => ({ ...m, quarter: (i + 1) as 1 | 2 | 3 | 4, order: items.length + i })) : spread(long)),
    ...spread(undated.filter((m) => !long.includes(m)))];
}

/** Match filmé d'une traite (une vidéo de 40 min ou plus) ou en deux mi-temps (deux vidéos de 22 min ou plus) : une seule
 *  vidéo → tout en Q1 ; deux → Q1 et Q3 (le montage affiche alors le score de la mi-temps entre les deux). Les photos
 *  suivent la vidéo pendant laquelle elles ont été prises. L'utilisateur peut toujours couper la vidéo quart par quart. */
export function longTakes<T extends MediaItem>(items: T[]): T[] | null {
  const v = items.filter((m) => m.kind === 'video' && !m.excluded).sort((a, b) => a.takenAt - b.takenAt || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const min = v.length === 1 ? 40 * 60 : v.length === 2 ? 22 * 60 : Infinity;
  if (!v.length || v.some((m) => !((m.duration ?? 0) >= min))) return null;
  const second = v[1];
  /** Quart joué au moment t : celui du morceau en cours si la vidéo est coupée (pendant la mi-temps exclue : le quart d'avant) */
  const at = (t: number): 1 | 2 | 3 | 4 => {
    const cur = second && t >= second.takenAt ? second : v[0], own = cur === second ? 3 : 1;
    const s = validSegs(cur)?.filter((x) => !x.off); if (!s?.length) return own;
    return (s.filter((x) => x.start <= (t - cur.takenAt) / 1000).pop() ?? s[0]).quarter;
  };
  return [...items].sort((a, b) => a.takenAt - b.takenAt).map((m, i) => ({ ...m, order: i, quarter: m === second ? 3 : m === v[0] ? 1 : at(m.takenAt) }));
}

function byTime<T extends MediaItem>(items: T[]): T[] {
  const sorted = [...items].sort((a, b) => a.takenAt - b.takenAt);
  if (sorted.length === 0) return [];
  // bornes : index du dernier média de chaque quart 1..3
  const bounds = new Map<number, number>();
  sorted.forEach((m, i) => {
    if (m.scoreboardOfQuarter && m.scoreboardOfQuarter <= 3) bounds.set(m.scoreboardOfQuarter, i);
  });
  const missing = [1, 2, 3].filter((q) => !bounds.has(q));
  if (missing.length) {
    const gaps = sorted.slice(1).map((m, i) => ({ i, gap: m.takenAt - sorted[i].takenAt }));
    const used = new Set(bounds.values());
    const candidates = gaps
      .filter((g) => !used.has(g.i))
      .sort((a, b) => b.gap - a.gap);
    // On prend autant de coupures que de bornes manquantes, en respectant l'ordre des quarts.
    const chosen: number[] = [];
    for (const c of candidates) {
      if (chosen.length >= missing.length) break;
      chosen.push(c.i);
    }
    const all = [...bounds.entries()];
    const free = chosen.sort((a, b) => a - b);
    // Répartit les coupures libres entre les quarts manquants en restant monotone
    for (const q of missing) {
      const before = all.filter(([k]) => k < q).map(([, v]) => v);
      const after = all.filter(([k]) => k > q).map(([, v]) => v);
      const min = before.length ? Math.max(...before) : -1;
      const max = after.length ? Math.min(...after) : Infinity;
      const idx = free.findIndex((v) => v > min && v < max);
      if (idx >= 0) { all.push([q, free[idx]]); free.splice(idx, 1); }
      else all.push([q, Math.min(max - 1, sorted.length - 1)]);
    }
    all.forEach(([k, v]) => bounds.set(k, v));
  }
  const b1 = bounds.get(1)!, b2 = bounds.get(2)!, b3 = bounds.get(3)!;
  return sorted.map((m, i) => {
    const quarter = (i <= b1 ? 1 : i <= b2 ? 2 : i <= b3 ? 3 : 4) as 1 | 2 | 3 | 4;
    return { ...m, quarter, order: i };
  });
}

/** Médias d'un quart, dans l'ordre, sans les exclus. */
export function quarterItems<T extends MediaItem>(items: T[], q: number): T[] {
  return items.filter((m) => m.quarter === q && !m.excluded).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** Photos utilisables pour une mosaïque : vedette d'abord, sans « hors jeu » ni tableau. */
export function mosaicPhotos<T extends MediaItem>(items: T[], q: number, max = 6): T[] {
  const photos = quarterItems(items, q).filter((m) => m.kind === 'photo' && !m.offPlay && !m.scoreboardOfQuarter);
  photos.sort((a, b) => Number(!!b.featured) - Number(!!a.featured));
  return photos.slice(0, max);
}

/** Durée minimale d'un morceau de vidéo coupée (s) */
export const SEG_MIN = 1;
/** Coupures (s) d'une vidéo → morceaux ; chaque morceau garde le quart et l'état d'exclusion de celui qui le contenait */
export function segsFromCuts(cuts: number[], duration: number, prev: VideoSeg[] | null | undefined, fallback: 1 | 2 | 3 | 4): VideoSeg[] {
  const at = [...new Set(cuts.map((c) => Math.round(c * 10) / 10))].filter((c) => c >= SEG_MIN && c <= duration - SEG_MIN).sort((a, b) => a - b)
    .filter((c, i, a) => i === 0 || c - a[i - 1] >= SEG_MIN);
  const bounds = [0, ...at, Math.round(duration * 10) / 10];
  const old = (t: number) => (prev ?? []).find((s) => t >= s.start && t < s.end);
  return bounds.slice(0, -1).map((start, i) => {
    const end = bounds[i + 1], o = old((start + end) / 2);
    return { start, end, quarter: o?.quarter ?? fallback, ...(o?.off ? { off: true } : {}) };
  });
}
/** Coupure entre les morceaux i-1 et i déplacée de d secondes (au dixième, au moins SEG_MIN s de chaque côté) : quarts et exclusions gardés */
export function moveCut(segs: VideoSeg[], i: number, d: number): VideoSeg[] {
  const a = segs[i - 1], b = segs[i]; if (!a || !b) return segs;
  const at = Math.round(Math.min(b.end - SEG_MIN, Math.max(a.start + SEG_MIN, b.start + d)) * 10) / 10;
  return segs.map((s, j) => (j === i - 1 ? { ...s, end: at } : j === i ? { ...s, start: at } : s));
}
/** Vidéo d'une mi-temps ou d'un match entier : ses morceaux sont numérotés tout seuls */
export const LONG_VIDEO = 22 * 60;
/** Quarts à la suite depuis le premier (Q1, Q2, Q3, Q4), sans compter les morceaux exclus */
export function numberSegs(segs: VideoSeg[], first: 1 | 2 | 3 | 4): VideoSeg[] {
  let q: number = first;
  return segs.map((s) => (s.off ? s : { ...s, quarter: Math.min(4, q++) as 1 | 2 | 3 | 4 }));
}
/** Morceaux valides d'une vidéo (au moins 2, dans l'ordre, sans chevauchement) ; sinon null (vidéo entière) */
export function validSegs(m: { segs?: VideoSeg[] | null; duration?: number }): VideoSeg[] | null {
  const s = m.segs;
  if (!Array.isArray(s) || s.length < 2) return null;
  const ok = s.every((x, i) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end - x.start >= SEG_MIN * 0.99 && [1, 2, 3, 4].includes(x.quarter)
    && (i === 0 || x.start >= s[i - 1].end - 0.01));
  return ok ? s : null;
}
/** Quarts où apparaît un média (une vidéo coupée peut en avoir plusieurs) */
export const quartersOf = (m: MediaItem): number[] => { const s = validSegs(m); return s ? [...new Set(s.filter((x) => !x.off).map((x) => x.quarter))] : m.excluded ? [] : [m.quarter ?? 1]; };
/** Au rendu : chaque vidéo coupée devient un média par morceau (même fichier, passage start → end) */
export function expandSegs<T extends MediaItem>(items: T[]): T[] {
  return items.flatMap((m) => {
    const s = m.kind === 'video' ? validSegs(m) : null;
    if (!s) return [m];
    return s.map((x, i) => ({ ...m, id: `${m.id}_${Math.round(x.start * 10)}_${Math.round(x.end * 10)}`, quarter: x.quarter, order: (m.order ?? 0) + i / 100,
      excluded: m.excluded || !!x.off, cut: { start: x.start, end: x.end }, segs: null }));
  });
}

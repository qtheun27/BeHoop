// Temps de jeu et efficacité, sans chronomètre officiel : la personne qui tient la feuille marque le début et la fin de chaque
// quart-temps et les entrées / sorties des joueurs. Le temps réel ne s'arrête pas comme le chrono du match (temps morts, lancers…),
// donc on répartit la durée officielle du quart-temps au prorata du temps passé sur le terrain : 10 min de QT, présent 60 % du
// temps réel du QT → 6 min. Une estimation, honnête et la même pour tous. Fonctions pures (minutes.test.ts).

/** Entrée (on) ou sortie d'un joueur, à l'instant t (ms) */
export interface Sub { p: string; on: boolean; t: number }
/** Début (end absent) ou fin (end: true) d'un quart-temps q, à l'instant t */
export interface QMark { q: number; t: number; end?: boolean }

/** Joueurs sur le terrain d'après les entrées / sorties notées */
export function onCourt(subs: Sub[] = [], at = Infinity): Set<string> {
  const s = new Set<string>();
  for (const x of [...subs].sort((a, b) => a.t - b.t)) { if (x.t > at) break; if (x.on) s.add(x.p); else s.delete(x.p); }
  return s;
}

/** Quart-temps en cours (commencé, pas fini) : son numéro, sinon 0 */
export function running(qt: QMark[] = []): number {
  const last = [...qt].sort((a, b) => a.t - b.t).pop();
  return last && !last.end ? last.q : 0;
}

/** Périodes jouées : [début, fin] de chaque quart-temps (un QT en cours s'arrête à `now`) */
export function periods(qt: QMark[] = [], now = Date.now()) {
  const l = [...qt].sort((a, b) => a.t - b.t), out: { q: number; a: number; b: number; open: boolean }[] = [];
  l.forEach((m, i) => { if (m.end) return; const nx = l[i + 1]; const b = nx ? nx.t : now; if (b > m.t) out.push({ q: m.q, a: m.t, b, open: !nx }); });
  return out;
}

/** Minutes jouées par joueur (arrondies à la minute ; pendant un QT en cours, temps réel) ; null si le temps de jeu n'a pas été suivi. qlen : durée d'un QT (prolongation : 5 min) */
export function minutes(sh: { qt?: QMark[]; sub?: Sub[]; qlen?: number; mins?: Record<string, number> }, now = Date.now()): Map<string, number> | null {
  if (sh.mins && Object.keys(sh.mins).length) return new Map(Object.entries(sh.mins).map(([k, v]) => [k, Math.round(Number(v) || 0)]));
  const ps = periods(sh.qt, now);
  if (!ps.length || !sh.sub?.length) return null;
  const subs = [...sh.sub].sort((a, b) => a.t - b.t), acc = new Map<string, number>();
  // Intervalles de présence de chaque joueur
  const open = new Map<string, number>(), spans: { p: string; a: number; b: number }[] = [];
  for (const x of subs) {
    if (x.on && !open.has(x.p)) open.set(x.p, x.t);
    else if (!x.on && open.has(x.p)) { spans.push({ p: x.p, a: open.get(x.p)!, b: x.t }); open.delete(x.p); }
  }
  for (const [p, a] of open) spans.push({ p, a, b: Infinity });
  for (const per of ps) {
    const len = (per.q >= 5 ? 5 : sh.qlen || 10), d = per.b - per.a;
    for (const s of spans) {
      const o = Math.min(s.b, per.b) - Math.max(s.a, per.a);
      // QT terminé : prorata de sa durée officielle ; QT en cours (durée réelle encore inconnue) : temps réel, au plus la durée du QT
      if (o > 0) acc.set(s.p, (acc.get(s.p) ?? 0) + (per.open ? Math.min(o / 60_000, len) : (len * o) / d));
    }
  }
  return new Map([...acc].map(([p, m]) => [p, Math.round(m)]));
}

/** Efficacité (évaluation FIBA) : points + rebonds + passes + interceptions + contres − tirs ratés − lancers ratés − balles perdues */
export function efficiency(l: { pts: number; m2: number; a2: number; m3: number; a3: number; m1: number; a1: number; ro: number; rd: number; r?: number; pd: number; in: number; ct: number; bp: number }) {
  return l.pts + l.ro + l.rd + (l.r ?? 0) + l.pd + l.in + l.ct - (l.a2 - l.m2) - (l.a3 - l.m3) - (l.a1 - l.m1) - l.bp;
}

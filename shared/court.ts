// Actions de l'adversaire et stats « sur le terrain » (+/-, rebonds disputés), à partir de la feuille de stats :
// la personne qui tient la feuille note aussi les paniers, tirs ratés, rebonds et balles perdues de l'adversaire (oev),
// et les entrées / sorties de nos joueurs (sub). Chaque action a son heure : on sait qui était sur le terrain. Fonctions pures (court.test.ts).
import type { Sub } from './minutes';

export type OppKind = '2+' | '2-' | '3+' | '3-' | '1+' | '1-' | 'ro' | 'rd' | 'bp';
export interface OppEvent { k: OppKind; q: number; t: number }
interface Ev { p: string; k: string; t: number }
interface Pv { ft?: number; three?: number }

/** Valeur d'un panier (minibasket : lancer franc à 2 en 4c4 AWBB, tir lointain à 2 en Flandre) */
export const evPoints = (k: string, pv?: Pv | null) => (k === '2+' ? 2 : k === '3+' ? pv?.three ?? 3 : k === '1+' ? pv?.ft ?? 1 : 0);

/** Rebond de l'adversaire : offensif si le dernier tir raté était le sien, défensif si c'était le nôtre */
export function oppReboundKind(ev: Ev[], oev: OppEvent[]): 'ro' | 'rd' {
  const miss = (k: string) => k === '2-' || k === '3-' || k === '1-';
  const ours = ev.filter((e) => miss(e.k)).reduce((a, e) => Math.max(a, e.t), -Infinity);
  const theirs = oev.filter((e) => miss(e.k)).reduce((a, e) => Math.max(a, e.t), -Infinity);
  return theirs > ours ? 'ro' : 'rd';
}

/** Ligne de l'adversaire (mêmes champs qu'une ligne de joueur) */
export function oppLine(oev: OppEvent[] = [], pv?: Pv | null) {
  const l = { pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, m1: 0, a1: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, bp: 0, ct: 0, f: 0 };
  for (const e of oev) {
    switch (e.k) {
      case '2+': l.m2++; l.a2++; break; case '2-': l.a2++; break;
      case '3+': l.m3++; l.a3++; break; case '3-': l.a3++; break;
      case '1+': l.m1++; l.a1++; break; case '1-': l.a1++; break;
      default: l[e.k]++;
    }
    l.pts += evPoints(e.k, pv);
  }
  return l;
}

/** Sur le terrain : pm = écart de points (+/-) ; pts / opts = points marqués / encaissés ;
 *  ro, rd = rebonds de notre équipe ; oro, ord = rebonds de l'adversaire (offensifs, défensifs) */
export interface Court { pm: number; pts: number; opts: number; ro: number; rd: number; oro: number; ord: number }

/** Stats sur le terrain de chaque joueur ; null si l'adversaire ou les entrées / sorties ne sont pas suivis */
export function courtStats(st: { ev: Ev[]; oev?: OppEvent[]; sub?: Sub[]; pv?: Pv | null }): Map<string, Court> | null {
  if (!st.oev?.length || !st.sub?.length) return null;
  const subs = [...st.sub].sort((a, b) => a.t - b.t), out = new Map<string, Court>();
  const at = (t: number) => { const s = new Set<string>(); for (const x of subs) { if (x.t > t) break; if (x.on) s.add(x.p); else s.delete(x.p); } return s; };
  const bump = (t: number, f: (c: Court) => void) => { for (const p of at(t)) { const c = out.get(p) ?? { pm: 0, pts: 0, opts: 0, ro: 0, rd: 0, oro: 0, ord: 0 }; f(c); out.set(p, c); } };
  for (const e of st.ev) {
    const n = evPoints(e.k, st.pv);
    if (n) bump(e.t, (c) => { c.pm += n; c.pts += n; });
    else if (e.k === 'ro') bump(e.t, (c) => { c.ro++; });
    else if (e.k === 'rd') bump(e.t, (c) => { c.rd++; });
  }
  for (const e of st.oev) {
    const n = evPoints(e.k, st.pv);
    if (n) bump(e.t, (c) => { c.pm -= n; c.opts += n; });
    else if (e.k === 'ro') bump(e.t, (c) => { c.oro++; });
    else if (e.k === 'rd') bump(e.t, (c) => { c.ord++; });
  }
  return out;
}

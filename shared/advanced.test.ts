import { describe, it, expect } from 'vitest';
import { playerAdvanced, teamAdvanced, gameScore, pir, teamCtx, compareAdv, used, type AdvLine } from './advanced';
const L = (o: Partial<Record<string, number>>) => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, m1: 0, a1: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, bp: 0, ct: 0, f: 0, ...o });
const get = (g: ReturnType<typeof playerAdvanced>, k: string) => g.flatMap((x) => x.items).find((x) => x.k === k)!;
// Hugo, match de coupe (fichier) : 20 pts, 5/10 à 2, 2/3 à 3, 4/4 LF
const hugo = L({ pts: 20, m2: 5, a2: 10, m3: 2, a3: 3, m1: 4, a1: 4, r: 8, pd: 5, in: 6, bp: 4, f: 2 });
describe('stats avancées', () => {
  it('tir : FG, eFG, TS, LF, part des 3 pts, lancers par tir', () => {
    const g = playerAdvanced([{ line: hugo, known: true }]);
    expect(get(g, 'fg').v).toBeCloseTo(7 / 13); expect(get(g, 'efg').v).toBeCloseTo(8 / 13);
    expect(get(g, 'ts').v).toBeCloseTo(20 / (2 * (13 + 1.76))); expect(get(g, 'ft').v).toBe(1);
    expect(get(g, '3par').v).toBeCloseTo(3 / 13); expect(get(g, 'ftr').v).toBeCloseTo(4 / 13);
    expect(g[0].origin).toEqual({ two: 0.5, three: 0.3, ft: 0.2 });
  });
  it('feuille officielle sans tirs ratés : pas de pourcentage, raison donnée', () => {
    const g = playerAdvanced([{ line: L({ pts: 10, m2: 4, a2: 4, m1: 2, a1: 2 }), known: false }]);
    expect(get(g, 'ts')).toMatchObject({ v: null, why: 'miss' }); expect(get(g, 'pir').why).toBe('miss');
    expect(get(g, 'stl').v).toBe(0); expect(g[0].origin).toEqual({ two: 0.8, three: 0, ft: 0.2 });
  });
  it('rebonds non séparés, minutes inconnues, sans équipe', () => {
    const g = playerAdvanced([{ line: hugo, known: true }]);
    expect(get(g, 'orb').why).toBe('split'); expect(get(g, 'pts40').why).toBe('min'); expect(get(g, 'usage').why).toBe('team');
  });
  it('par 40 minutes (au moins 20 minutes jouées), passes / balles perdues, balles perdues en %', () => {
    const g = playerAdvanced([{ line: hugo, known: true, min: 20 }, { line: hugo, known: true, min: 20 }]);
    expect(get(g, 'pts40').v).toBe(40); expect(get(g, 'astto').v).toBeCloseTo(5 / 4);
    expect(get(g, 'tov').v).toBeCloseTo(4 / (13 + 1.76 + 4));
  });
  it('Game Score et efficacité (PIR)', () => {
    expect(gameScore(hugo)).toBeCloseTo(20 + 2.8 - 9.1 - 0 + 2.4 + 6 + 3.5 - 0.8 - 4);
    expect(pir(hugo)).toBe(20 + 8 + 5 + 6 - 5 - 1 - 0 - 4);
  });
  it('parts de l’équipe (points, possessions utilisées)', () => {
    const lina = L({ pts: 10, m2: 5, a2: 10, bp: 2 });
    const t = teamCtx([[{ line: hugo, known: true }], [{ line: lina, known: true }]]);
    expect(t.eff).toBe(pir(hugo) + pir(lina));
    const g = playerAdvanced([{ line: hugo, known: true }], t);
    expect(get(g, 'ptshare').v).toBeCloseTo(20 / 30); expect(get(g, 'usage').v).toBeCloseTo((13 + 1.76 + 4) / (13 + 1.76 + 4 + 12));
  });
  it('parts de l’équipe : points sur la saison, attaques sur ses matchs', () => {
    const lina = L({ pts: 10, m2: 5, a2: 10 });
    const me = [{ line: hugo, known: true, id: 1 }];
    const t = teamCtx([me, [{ line: lina, known: true, id: 1 }, { line: lina, known: true, id: 2 }]], me);
    expect(get(playerAdvanced(me, t), 'ptshare').v).toBeCloseTo(20 / 40);
    expect(t.use).toBeCloseTo(used(hugo) + used(lina));
  });
  it('équipe : possessions et points par possession', () => {
    const g = teamAdvanced([{ tot: L({ pts: 60, m2: 20, a2: 50, m3: 4, a3: 12, m1: 8, a1: 15, ro: 10, rd: 20, bp: 18, pd: 12 }), known: true }]);
    const poss = 62 - 10 + 18 + 6.6;
    expect(get(g, 'poss').v).toBeCloseTo(poss); expect(get(g, 'ppp').v).toBeCloseTo(60 / poss); expect(get(g, 'astfg').v).toBeCloseTo(12 / 24);
  });
  it('sur le terrain : +/- et rebonds disputés', () => {
    const l = L({ ro: 2, rd: 4 });
    const g = playerAdvanced([{ line: l, known: true, court: { pm: 6, ro: 5, rd: 15, oro: 4, ord: 10 } }, { line: l, known: true, court: { pm: -2, ro: 5, rd: 15, oro: 4, ord: 10 } }]);
    expect(get(g, 'pm').v).toBe(2);
    expect(get(g, 'rebpct').v).toBeCloseTo(12 / 68); expect(get(g, 'orbpct').v).toBeCloseTo(4 / 30); expect(get(g, 'drbpct').v).toBeCloseTo(8 / 38);
    expect(get(playerAdvanced([{ line: l, known: true }]), 'pm').why).toBe('opp');
  });
  it('face à l’adversaire : notes pour 100 possessions', () => {
    const tot = L({ pts: 60, m2: 24, a2: 50, m3: 4, a3: 12, m1: 0, a1: 0, ro: 10, rd: 20, bp: 12 });
    const opp = L({ pts: 50, m2: 20, a2: 55, m3: 2, a3: 10, m1: 4, a1: 10, ro: 12, rd: 25, bp: 15 });
    const g = teamAdvanced([{ tot, known: true, opp, oppFull: true }]);
    const pu = 62 - 10 + 12, po = 65 - 12 + 15 + 4.4;
    expect(get(g, 'ortg').v).toBeCloseTo(6000 / pu); expect(get(g, 'drtg').v).toBeCloseTo(5000 / po);
    expect(get(g, 'orbpct').v).toBeCloseTo(10 / 35); expect(get(g, 'drbpct').v).toBeCloseTo(20 / 32);
    expect(get(teamAdvanced([{ tot, known: true }]), 'drtg').why).toBe('opp');
  });
  it('équipe : pas de possessions sans rebonds offensifs séparés (chiffre faux)', () => {
    const g = teamAdvanced([{ tot: L({ pts: 60, m2: 30, a2: 70, r: 40, bp: 20 }), known: true, res: { us: 60, them: 50 } }]);
    expect(get(g, 'poss')).toMatchObject({ v: null, why: 'split' }); expect(get(g, 'ppp').v).toBeNull();
    expect(get(g, 'opts')).toMatchObject({ v: 50, n: { a: 50, b: 1 } }); expect(get(g, 'diff').v).toBe(10);
    expect(get(g, 'fg')).toMatchObject({ n: { a: 30, b: 70 } });
  });
});

describe('points forts et à améliorer', () => {
  const L2 = (o: Partial<AdvLine>): AdvLine => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, m1: 0, a1: 0, ro: 0, rd: 0, r: 0, pd: 0, in: 0, bp: 0, ct: 0, f: 0, ...o });
  const pl = (o: Partial<AdvLine>) => playerAdvanced([{ line: L2(o), known: true }]);
  it('compare à la médiane des coéquipiers', () => {
    const me = pl({ pd: 5, bp: 5, m2: 5, a2: 10, f: 2 });
    const mates = [pl({ pd: 2, bp: 2, m2: 3, a2: 10, f: 2 }), pl({ pd: 2, bp: 3, m2: 4, a2: 10, f: 2 }), pl({ pd: 3, bp: 2, m2: 3, a2: 10, f: 2 })];
    const c = compareAdv(me, mates, { minRefs: 3 });
    expect(c.get('ast')).toMatchObject({ level: 'fort', ref: 2 });
    expect(c.get('fg')).toMatchObject({ level: 'fort', ref: 0.3 });
    expect(c.get('tov')?.level).toBe('travail'); // plus de pertes : à améliorer
    expect(c.get('pf')?.level).toBe('ok');
    expect(c.has('3par')).toBe(false);
  });
  it('pas assez de références : rien', () => {
    expect(compareAdv(pl({ pd: 5 }), [pl({ pd: 1 })], { minRefs: 3 }).size).toBe(0);
  });
  it('pas de jugement sur moins de 10 tentatives', () => {
    const me = pl({ m1: 1, a1: 4 }), mates = [pl({ m1: 7, a1: 10 }), pl({ m1: 6, a1: 10 }), pl({ m1: 8, a1: 10 })];
    expect(compareAdv(me, mates, { minRefs: 3 }).has('ft')).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { BY_ID } from '../../web/src/hoopcamp/library';
import { campPlan, EX_NAME, matchInsights, playerGames, playerInsights, teamInsights } from '../../web/src/club/insights';
import { emptyLine, type LiveStats, type StatEvent } from '../../web/src/lib/stats';

const roster = [{ k: 'a', n: '4', name: 'Léo' }, { k: 'b', n: '7', name: 'Noah' }, { k: 'c', n: '9', name: 'Tom' }, { k: 'd', n: '11', name: 'Adam' }, { k: 'e', n: '13', name: 'Hugo' }];
type Plan = Record<string, Partial<Record<StatEvent['k'], number[]>>>; // joueur → action → nombre par quart-temps
let T = 0;
function sheet(id: number, d: string, plan: Plan, extra: Partial<LiveStats> = {}): LiveStats {
  const ev: StatEvent[] = [];
  for (const [p, acts] of Object.entries(plan)) for (const [k, qs] of Object.entries(acts)) qs!.forEach((n, q) => { for (let i = 0; i < n; i++) ev.push({ p, k: k as StatEvent['k'], q: q + 1, t: T++ }); });
  return { gameId: id, teamId: 1, roster, ev, q: 4, keeper: '', keeperName: '', status: 'final', date: d, opp: `Adv ${id}`, ...extra };
}
const keyOf = (p: { k: string }) => p.k, who = (k: string) => roster.find((r) => r.k === k)?.name ?? k;

describe('constats', () => {
  it('exercices Hoop Camp proposés : identifiants existants', () => {
    for (const [id, name] of Object.entries(EX_NAME)) expect(BY_ID.get(id)?.name, id).toBe(name);
  });

  it('joueur : rien sous 3 matchs', () => {
    const s = [sheet(1, '2026-10-01', { a: { '2+': [1, 1, 1, 1] } }), sheet(2, '2026-10-08', { a: { '2+': [1, 1, 1, 1] } })];
    expect(playerInsights(playerGames(s, 'a', keyOf), new Map(), 'a')).toEqual([]);
  });

  it('joueur : forme, record au dernier match, série, finit fort, lancers francs faibles', () => {
    const pts = [2, 2, 3, 4, 6, 6]; // paniers à 2 pts, tous au 4e QT pour les derniers
    const s = pts.map((n, i) => sheet(i + 1, `2026-10-0${i + 1}`, { a: { '2+': [0, 0, 0, n], '1+': [1, 0, 0, 0], '1-': [2, 0, 0, 0] } }));
    const g = playerGames(s, 'a', keyOf);
    expect(g.map((x) => x.l.pts)).toEqual([5, 5, 7, 9, 13, 13]);
    const ins = playerInsights(g, new Map(), 'a');
    const notes = ins.map((x) => x.note);
    expect(notes).toContain('En forme : {a} pts par match sur ses 3 derniers matchs, contre {b} avant.');
    expect(ins.find((x) => x.note.startsWith('En forme'))!.v).toEqual({ a: '11.7', b: '5.7' });
    // 13 au dernier match, mais déjà 13 avant : pas un record « au dernier match »
    expect(notes).not.toContain('Record personnel au dernier match : {n} pts contre {o}.');
    expect(ins.find((x) => x.note.startsWith('{n} matchs d’affilée'))!.v).toEqual({ n: 6, t: 5 });
    expect(notes).toContain('Finit fort : {p} % de ses points au 4e quart-temps.');
    const lf = ins.find((x) => x.note.startsWith('Lancers francs'))!;
    expect(lf.v).toEqual({ p: 33, m: 6, a: 18, s: 50 });
    expect(lf.ex).toBe('mec-lf-routine');
    // Hoop Camp sur mesure : accents et exercices des points à travailler
    expect(campPlan(ins)).toEqual({ goals: ['tir'], focus: ['mec-lf-routine'] });
  });

  it('joueur : meilleur de l’équipe seulement s’il dépasse tous les autres (au moins 4 comparés)', () => {
    const line = (pts: number) => ({ ...emptyLine(), pts: pts * 3 });
    const mates = new Map([['a', { gp: 3, tot: line(10) }], ['b', { gp: 3, tot: line(8) }], ['c', { gp: 3, tot: line(4) }], ['d', { gp: 3, tot: line(2) }]]);
    const s = [1, 2, 3].map((i) => sheet(i, `2026-10-0${i}`, { a: { '2+': [5, 0, 0, 0] } }));
    const ins = playerInsights(playerGames(s, 'a', keyOf), mates, 'a');
    expect(ins[0]).toMatchObject({ level: 'fort', v: { s: 'points', x: '10' } });
    mates.set('b', { gp: 3, tot: line(12) });
    expect(playerInsights(playerGames(s, 'a', keyOf), mates, 'a').some((x) => x.note.startsWith('N°1 de l’équipe aux'))).toBe(false);
  });

  it('équipe : quart-temps faible, clés des victoires, dépendance, série de victoires', () => {
    const s = [1, 2, 3, 4].map((i) => sheet(i, `2026-10-0${i}`, {
      a: { '2+': [3, 3, 0, 3] }, b: { '2+': [1, 1, 0, 1] },
      c: { in: i <= 2 ? [3, 3, 0, 0] : [1, 0, 0, 0] },
    }));
    const results = new Map([[1, { us: 50, them: 40 }], [2, { us: 50, them: 40 }], [3, { us: 30, them: 40 }], [4, { us: 30, them: 40 }]]);
    const ins = teamInsights(s, { results, streak: 3, keyOf, who });
    const by = (p: string) => ins.find((x) => x.note.startsWith(p));
    expect(by('{n} victoires d’affilée')!.v).toEqual({ n: 3 });
    expect(by('Quart-temps le plus faible')!.v).toEqual({ q: '3e', a: '0', b: '8' });
    expect(by('Clé des victoires')!.v).toEqual({ a: '6', s: 'interceptions', b: '1' });
    expect(by('{p} marque')!.v).toEqual({ p: 'Léo', s: 75 });
  });

  it('match : record personnel, premiers points, meilleur total', () => {
    const prev = [1, 2].map((i) => sheet(i, `2026-10-0${i}`, { a: { '2+': [2, 0, 0, 0] }, b: { rd: [1, 0, 0, 0] } }));
    const st = sheet(3, '2026-10-03', { a: { '2+': [2, 2, 0, 0] }, b: { '2+': [1, 0, 0, 0] } });
    const ins = matchInsights(st, [...prev, st], keyOf, who);
    expect(ins.find((x) => x.note.startsWith('Premiers points'))!.v).toEqual({ p: 'Noah' });
    expect(ins.find((x) => x.note.startsWith('Record personnel pour'))!.v).toEqual({ p: 'Léo', n: 8, s: 'points', b: 4 });
    expect(ins.find((x) => x.note.startsWith('Meilleur total'))!.v).toEqual({ n: 10, s: 'points', b: 4 });
  });

  it('feuille importée sans quarts-temps : pas de constat de quart-temps', () => {
    const s = [1, 2, 3].map((i) => sheet(i, `2026-10-0${i}`, {}, { ev: [{ p: 'a', k: '2+', q: 0, t: i }] }));
    expect(playerGames(s, 'a', keyOf)[0].qp).toBeUndefined();
  });
});

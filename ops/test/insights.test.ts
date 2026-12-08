import { describe, it, expect } from 'vitest';
import { BY_ID } from '../../web/src/hoopcamp/library';
import { campPlan, coachPlan, EX_NAME, matchInsights, playerGames, playerInsights, teamInsights, type Insight } from '../../web/src/club/insights';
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
    expect(lf.ex).toEqual(['mec-lf-routine', 'tir-lancers-francs']);
    expect(lf.train && lf.game).toBeTruthy();
    // Hoop Camp sur mesure : accents et exercices des points à travailler
    expect(campPlan(ins).goals).toContain('tir');
    expect(campPlan(ins).focus).toContain('mec-lf-routine');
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
    expect(by('Clé des victoires')!.v).toEqual({ a: '6', s: 'interceptions', b: '1', o: 6 });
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

  it('regard de coach : un leader a aussi ses points à travailler (balles perdues, irrégularité), avec conseils', () => {
    const line = (pts: number, bp = 1) => ({ ...emptyLine(), pts: pts * 5, pd: 5, bp: bp * 5 });
    const mates = new Map([['a', { gp: 5, tot: { ...line(15, 5), reb: 0, rd: 40, in: 40 } }], ['b', { gp: 5, tot: line(6) }], ['c', { gp: 5, tot: line(5) }], ['d', { gp: 5, tot: line(4) }]]);
    const pts = [9, 4, 24, 8, 29]; // très irrégulier
    const s = pts.map((n, i) => sheet(i + 1, `2026-11-0${i + 1}`, { a: { '1+': [n % 2, 0, 0, 0], '2+': [Math.floor(n / 2), 0, 0, 0], pd: [6, 0, 0, 0], bp: [5, 0, 0, 0], in: [8, 0, 0, 0], rd: [8, 0, 0, 0] } }));
    const ins = playerInsights(playerGames(s, 'a', keyOf), mates, 'a');
    const by = (p: string) => ins.find((x) => x.note.startsWith(p));
    // Une seule ligne « leader »
    expect(ins.filter((x) => x.note.startsWith('N°1')).length).toBe(0);
    expect(by('Leader de l’équipe')!.v!.s).toBe('points|rebonds|passes décisives|interceptions');
    expect(ins.some((x) => x.note.startsWith('Défense active'))).toBe(false);
    const bp = by('Balles perdues')!;
    expect(bp.level).toBe('attention');
    expect(bp.v).toEqual({ b: '5', p: '6', r: '1.2' });
    expect(bp.train && bp.game && bp.ex!.length).toBeTruthy();
    expect(by('Irrégulier')!.v).toEqual({ a: 4, b: 29, t: 9, n: 2, g: 5 });
  });

  it('équipe : beaucoup de balles perdues et de fautes → à travailler, avec consignes de match', () => {
    const s = [1, 2, 3].map((i) => sheet(i, `2026-10-0${i}`, { a: { bp: [5, 5, 5, 5], f: [5, 4, 4, 4], pd: [3, 3, 3, 3], in: [4, 4, 3, 3] } }));
    const ins = teamInsights(s, { keyOf, who });
    const by = (p: string) => ins.find((x) => x.note.startsWith(p));
    expect(by('Balles perdues')).toMatchObject({ level: 'attention', v: { b: '20', p: '12' } });
    expect(by('Fautes')).toMatchObject({ level: 'attention', v: { a: '17', q: '4.3' } });
    expect(by('Fautes')!.game).toBeTruthy();
    expect(by('Pression défensive')).toMatchObject({ level: 'fort', v: { n: '14' } });
  });

  it('joueur sans point faible net : un axe de progression quand même', () => {
    const line = (r: number) => ({ ...emptyLine(), pts: 15, rd: r * 3 });
    const mates = new Map([['a', { gp: 3, tot: line(1) }], ['b', { gp: 3, tot: line(5) }], ['c', { gp: 3, tot: line(5) }], ['d', { gp: 3, tot: line(5) }]]);
    const s = [1, 2, 3].map((i) => sheet(i, `2026-10-0${i}`, { a: { '2+': [1, 1, 0, 0], rd: [1, 0, 0, 0] } }));
    const ax = playerInsights(playerGames(s, 'a', keyOf), mates, 'a').find((x) => x.note.startsWith('Axe de progression'))!;
    expect(ax).toMatchObject({ level: 'attention', v: { s: 'rebonds', x: '1', m: '5' }, ex: ['def-boxout'] });
  });

  it('plan du coach : point propre au joueur → Hoop Camp ; point de toute l’équipe → entraînement collectif ; conseils regroupés', () => {
    const lf: Insight = { level: 'attention', note: 'LF', theme: 'lf', ex: ['mec-lf-routine'], train: 'T-lf', game: 'G-lf', score: 60 };
    const bp: Insight = { level: 'attention', note: 'BP', theme: 'bp', ex: ['dri-petit-espace'], train: 'T-bp', game: 'G-bp', score: 70 };
    const info: Insight = { level: 'info', note: 'I', game: 'G-info', score: 10 };
    // Joueur : l'équipe entière perd trop de ballons, pas ses lancers francs
    const p = coachPlan([bp, lf, info], new Set(['bp']));
    expect(p.train.map((a) => a.key)).toEqual(['T-bp']);
    expect(p.camp).toEqual(['mec-lf-routine']);
    expect(p.game.map((a) => a.key)).toEqual(['G-bp', 'G-lf', 'G-info']);
    expect(campPlan([bp, lf], new Set(['bp'])).focus).toEqual(['mec-lf-routine']);
    // Équipe : pas de Hoop Camp individuel, entraînement collectif
    const t = coachPlan([bp, lf]);
    expect(t.camp).toEqual([]);
    expect(t.train.map((a) => a.key)).toEqual(['T-bp', 'T-lf']);
  });

  it('feuille importée sans quarts-temps : pas de constat de quart-temps', () => {
    const s = [1, 2, 3].map((i) => sheet(i, `2026-10-0${i}`, {}, { ev: [{ p: 'a', k: '2+', q: 0, t: i }] }));
    expect(playerGames(s, 'a', keyOf)[0].qp).toBeUndefined();
  });
});

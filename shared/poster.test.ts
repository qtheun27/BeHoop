import { justify } from './textLay';
import { oldPosters } from './oldPosters';
import { describe, expect, it } from 'vitest';
import { cleanPoster, posterColor, posterContent, posterDate, posterHit, sizeOf, lumHex, POSTER_KINDS, POSTER_STYLES, TEXT_FX } from './poster';
import { cleanStudio, timeline, TEXT_BGS, TEXT_STYLES } from './studio';
import { EN as en } from '../web/src/i18n/en';
import { NL as nl } from '../web/src/i18n/nl';

const base = { s: 'encre', o: 'match', h: { n: 'BC Exemple', l: '/logos/1.webp' }, a: { n: 'Visiteurs' }, c1: '#B20000', c2: '#4c2f08', cat: 'U14', title: 'Demi-finale', dt: '2027-01-03', hr: '11:00', pl: 'Hall' };

describe('affiches animées', () => {
  it('nettoie : valeurs inconnues retirées, rien d’indéfini (Firestore)', () => {
    const p = cleanPoster({ ...base, s: 'zzz', hr: '25:00', dt: 'demain', h: { n: 'X', l: 'https://pirate.test/a.png' }, a: { n: 'Y', l: '/logos/../secret.png' }, rows: [{ a: '', b: '' }], foo: 1 })!;
    expect(p).toEqual({ s: 'encre', o: 'match', lg: 'fr', h: { n: 'X' }, a: { n: 'Y' }, c1: '#b20000', c2: '#4c2f08', cat: 'U14', title: 'Demi-finale', pl: 'Hall' });
    expect(cleanPoster({ o: 'match' })).toBeNull(); expect(cleanPoster({ ...base, o: 'inconnu' })).toBeNull();
  });
  it('tailles des textes : bornées, rien si tout est normal', () => {
    expect(cleanPoster({ ...base, z: { title: 9, note: -9, cat: 0, over: 1.5, zzz: 3 } })!.z).toEqual({ title: 4, note: -2 }); expect(cleanPoster({ ...base, z: { cat: 0 } })).not.toHaveProperty('z'); expect(cleanPoster({ ...base, z: 'x' })).not.toHaveProperty('z');
    expect(sizeOf({}, 'title')).toBe(1); expect(sizeOf({ z: { title: 1 } }, 'title')).toBeGreaterThan(1.2);
  });
  it('dates', () => {
    expect(posterDate('2027-01-03')).toBe('DIM. 3 JANVIER 2027'); expect(posterDate('2027-04-03', '2027-04-05')).toBe('3 AU 5 AVRIL 2027');
    expect(posterDate('2027-01-16', '2027-01-17', 'nl')).toBe('16 EN 17 JANUARI 2027'); expect(posterDate('2027-03-30', '2027-04-02')).toBe('30 MARS AU 2 AVRIL 2027'); expect(posterDate('2026-12-28', '2027-01-02')).toBe('28 DÉCEMBRE 2026 AU 2 JANVIER 2027');
  });
  it('un seul match, aller, retour ou les deux', () => {
    const c = (x: object) => posterContent(cleanPoster({ ...base, ...x })!);
    expect(c({})).toMatchObject({ duel: true, sub: '', pl: 'Hall', rows: [{ a: 'DIM. 3 JANVIER 2027', b: '11:00' }] });
    expect(c({ leg: 'aller', sc: [1, 2] })).toMatchObject({ sub: 'MATCH ALLER', rows: [{ b: '11:00' }] });
    expect(c({ leg: 'retour', sc: [61, 58] })).toMatchObject({ sub: 'MATCH RETOUR', rows: [{ b: '11:00' }, { k: 'ALLER', a: 'BC Exemple 61 – 58 Visiteurs' }] });
    expect(c({ leg: 'deux', g2: { dt: '2027-01-10', hr: '14:30', pl: 'Dôme' } })).toMatchObject({ pl: '', rows: [{ k: 'ALLER', a: 'DIM. 3 JANVIER', b: '11:00', p: 'Hall' }, { k: 'RETOUR', a: 'DIM. 10 JANVIER', b: '14:30', p: 'Dôme' }] });
    expect(c({ o: 'result', sc: [61, 58] }).score).toEqual([61, 58]); expect(c({ o: 'result' }).score).toEqual([0, 0]); expect(c({}).score).toBeNull();
    expect(posterContent(cleanPoster({ ...base, o: 'tournoi' })!).duel).toBe(false);
  });
  it('couleur d’un club : vive, jamais trop claire', () => { expect(posterColor({ c1: '#c7c7c7', c2: '#b20000' })).toBe('#b20000'); expect(lumHex(posterColor({ c1: '#ffffff', c2: '#ffff00' }))).toBeLessThanOrEqual(0.55); expect(posterColor(null)).toBe('#f26a1b'); });
  it('bruitage calé dans la durée de l’affiche', () => { for (const s of POSTER_STYLES) for (const d of [1, 3, 5, 10]) expect(posterHit(s.id, d)).toBeLessThan(d * 0.4); });
  it('dans un montage : durée comptée, texte ancien inchangé, nouveaux styles toujours animés', () => {
    const r = cleanStudio({ title: 'T', items: [{ k: 'poster', p: base, d: 5 }, { k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3 }, { k: 'text', t: 'b', st: 'brush', bg: 'black', d: 3 }, { k: 'text', t: 'c', st: 'impact', bg: 'black', fx: 'rise', d: 3 }], end: { t: 'x', st: 'impact', bg: 'wood' } });
    if (!r.ok) throw new Error(r.err);
    expect(r.s.items[1]).toEqual({ k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3 }); expect(r.s.items[2]).toMatchObject({ st: 'brush', fx: 'slam' }); expect(r.s.items[3]).toMatchObject({ fx: 'rise' }); expect(r.s.end).toMatchObject({ bg: 'wood', fx: 'slam' });
    expect(timeline(r.s.items, () => 0, false).total).toBe(14); expect(JSON.stringify(r.s)).not.toContain('null,null');
    expect(cleanStudio({ items: [{ k: 'poster', p: { o: 'match' } }] }).ok).toBe(false);
  });
  it('tous les libellés sont traduits', () => {
    const l = [...POSTER_STYLES, ...POSTER_KINDS, ...TEXT_FX, ...TEXT_STYLES, ...TEXT_BGS].map((x) => x.label as string).concat(POSTER_KINDS.flatMap((k) => k.ideas as readonly string[]));
    for (const d of [en, nl] as Record<string, unknown>[]) expect(l.filter((x) => d[x] === undefined)).toEqual([]);
  });
});

it('mise en page d’un texte : gardée si elle est connue, absente sinon ; lignes justifiées de même largeur', () => {
  const r = cleanStudio({ title: 'a', format: 'v', items: [{ k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3, sz: 's', al: 'j', va: 'b' }, { k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3, sz: 'z', al: 4 }], end: { t: 'b', st: 'impact', bg: 'red', al: 'r', sz: 'x' } });
  if (!r.ok) throw new Error(r.err); expect(r.s.items[0]).toMatchObject({ sz: 's', al: 'j', va: 'b' }); expect(r.s.items[1]).toEqual({ k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3 }); expect(r.s.end).toMatchObject({ al: 'r', sz: 'x' });
  const f = justify([1.5, 3, 4], 1.2, 900, 2000); expect(f.map((x, i) => Math.round(x * [1.5, 3, 4][i]))).toEqual([900, 900, 900]); const g = justify([1.5, 3, 4], 1.2, 900, 600); expect(g.reduce((a, b) => a + b * 1.2, 0)).toBeCloseTo(600); expect(g[0] * 1.5).toBeCloseTo(g[2] * 4);
});
it('mes affiches : reprises des autres montages, sans doublon, les plus récentes d’abord', () => {
  const P = (title: string) => ({ k: 'poster', d: 4, sfx: 'impact', p: { s: 'encre', o: 'match', title, c1: '#112233', c2: '#445566' } }), doc = (id: string, at: number, ...items: unknown[]) => ({ id, kind: 'studio', createdAt: at, studio: { title: `M${id}`, items } });
  const l = oldPosters([doc('1', 1, P('A'), P('B')), doc('2', 2, P('A'), { k: 'text', t: 'x' }), doc('3', 3, P('C')), { id: '4', kind: 'bestof' }], '3');
  expect(l.map((x) => [x.p.title, x.from])).toEqual([['A', 'M2'], ['B', 'M1']]); expect(l[0]).toMatchObject({ d: 4, sfx: 'impact' });
});

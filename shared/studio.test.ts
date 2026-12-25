import { describe, it, expect } from 'vitest';
import { cleanStudio, timeline, parseTime, parseRange, fmtTime, TR_LEN, STUDIO_END, SFX, TRANSITIONS, deviceKeys, blockLen, retime, toOut, toSrc, paceAt, heard, passLen, SLOW_ADD, FREEZE_LEN } from './studio';

describe('Studio : temps tapés comme dans un tableur', () => {
  it('lit 39\'19, 39:19, 1:02:03, 125 et les plages', () => {
    expect(parseTime("39'19")).toBe(2359);
    expect(parseTime('39:19')).toBe(2359);
    expect(parseTime('1:02:03')).toBe(3723);
    expect(parseTime('125')).toBe(125);
    expect(parseTime("0'55")).toBe(55);
    expect(parseTime("2'75")).toBeNull();
    expect(parseRange("39'19-39'24")).toEqual([2359, 2364]);
    expect(parseRange("44'04 – 44'09")).toEqual([2644, 2649]);
    expect(parseRange("44'09-44'04")).toBeNull();
    expect(fmtTime(2359)).toBe("39'19");
    expect(fmtTime(65.5)).toBe("1'05.5");
  });
});

describe('Studio : nettoyage du montage', () => {
  it('garde les blocs valides et borne les durées', () => {
    const r = cleanStudio({ title: ' Vidéo 1 ', format: 'h', items: [
      { k: 'text', t: '  UNE SAISON.  ', st: 'neon', bg: 'orange', d: 50, sfx: 'ballon', tr: 'fadeblack' },
      { k: 'clip', v: 'abcd1234', s: 2359, e: 2364, tr: 'wave', sfx: 'inconnu' },
      { k: 'photo', key: 'clips/uid_1/studio/x1.jpg', d: 0.2 },
      { k: 'moment', id: '0123456789abcdef', tr: 'nimporte' },
    ], music: { id: '123', start: 4 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.s.title).toBe('Vidéo 1');
    expect(r.s.format).toBe('h');
    expect(r.s.items[0]).toMatchObject({ k: 'text', t: 'UNE SAISON.', st: 'neon', bg: 'orange', d: 10, sfx: 'ballon', tr: 'fadeblack' });
    expect(r.s.items[1]).toMatchObject({ k: 'clip', s: 2359, e: 2364, fit: 'fit', snd: true, tr: 'wave' });
    expect(r.s.items[1].sfx).toBeUndefined();
    expect(r.s.items[2]).toMatchObject({ k: 'photo', d: 1 });
    expect(r.s.items[3].tr).toBeUndefined();
    expect(r.s.music).toMatchObject({ id: '123', start: 4 });
  });
  it('refuse les sources douteuses', () => {
    expect(cleanStudio({ items: [{ k: 'photo', key: 'rushes/x/1.jpg' }] }).ok).toBe(false);
    expect(cleanStudio({ items: [{ k: 'photo', key: 'photos/team-3/../x.jpg' }] }).ok).toBe(false);
    expect(cleanStudio({ items: [{ k: 'clip', v: 'abcd1234', s: 10, e: 100 }] }).ok).toBe(false);
    expect(cleanStudio({ items: [{ k: 'text', t: '   ' }] }).ok).toBe(false);
    expect(cleanStudio({ items: Array.from({ length: 41 }, () => ({ k: 'text', t: 'x' })) }).ok).toBe(false);
  });
  it('accepte une vidéo de l’appareil (dossier privé) et refuse les autres', () => {
    const r = cleanStudio({ items: [{ k: 'vid', key: 'clips/u1/studio/abc123.mov', s: 1.23, e: 7, n: 12, fit: 'full', pos: 2 }, { k: 'photo', key: 'clips/u1/studio/x.jpg', d: 3 }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.s.items[0]).toEqual({ k: 'vid', key: 'clips/u1/studio/abc123.mov', s: 1.23, e: 7, n: 12, fit: 'full', pos: 1, snd: true });
    expect(blockLen(r.s.items[0], () => 0)).toBeCloseTo(5.77);
    expect(deviceKeys(r.s.items, 'u1')).toEqual(['clips/u1/studio/abc123.mov', 'clips/u1/studio/x.jpg']);
    expect(deviceKeys(r.s.items, 'u2')).toEqual([]);
    expect(cleanStudio({ items: [{ k: 'vid', key: 'rushes/x/a.mp4', s: 0, e: 3 }] }).ok).toBe(false);
    expect(cleanStudio({ items: [{ k: 'vid', key: 'clips/u1/studio/../a.mp4', s: 0, e: 3 }] }).ok).toBe(false);
    expect(cleanStudio({ items: [{ k: 'vid', key: 'clips/u1/studio/a.mp4', s: 0, e: 90 }] }).ok).toBe(false);
  });
  it('garde le cadrage et les effets d’un passage (comme un Moment)', () => {
    const r = cleanStudio({ items: [{ k: 'clip', v: 'abcd1234', s: 10, e: 18, fit: 'full', keys: [{ t: 3, pos: 0.8 }, { t: 0, pos: 0.2 }, { t: 40, pos: 0.5 }],
      texts: [{ t: 2, w: ' SWISH ! ', k: 'hit', y: 'top' }, { t: 99, w: 'x' }, { t: 1, w: '' }], replay: 3, zoom: 5 }] });
    expect(r.ok).toBe(true); if (!r.ok) return;
    const c = r.s.items[0];
    expect(c).toMatchObject({ keys: [{ t: 0, pos: 0.2 }, { t: 3, pos: 0.8 }], texts: [{ t: 2, w: 'SWISH !', k: 'hit', y: 'top' }], replay: 3, zoom: 5 });
    expect(blockLen(c, () => 0)).toBe(14);
    const f = cleanStudio({ items: [{ k: 'clip', v: 'abcd1234', s: 10, e: 18, fit: 'fit', keys: [{ t: 0, pos: 0.2 }], replay: 5, zoom: -1 }] });
    expect(f.ok && f.s.items[0]).not.toHaveProperty('keys');
    expect(f.ok && f.s.items[0]).not.toHaveProperty('replay');
  });
});

describe('Studio : ligne de temps', () => {
  it('déduit les chevauchements des transitions et ajoute la carte de fin', () => {
    const items = [{ k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3, tr: 'fade' }, { k: 'clip', v: 'abcd1234', s: 0, e: 5, tr: 'cut' }, { k: 'moment', id: '0123456789abcdef', tr: 'wave' }] as never[];
    const { starts, total } = timeline(items, () => 4);
    expect(starts).toEqual([0, 3 - TR_LEN, 3 - TR_LEN + 5]);
    expect(total).toBeCloseTo(3 + 5 + 4 - TR_LEN + STUDIO_END);
  });
  it('garde le recadrage zoomé (plein écran seulement, zoom de 1 à 2)', () => {
    const r = cleanStudio({ items: [{ k: 'vid', key: 'clips/u1/studio/abc123.mov', s: 0, e: 5, fit: 'full', zf: 3, py: 0.2 },
      { k: 'vid', key: 'clips/u1/studio/abc123.mov', s: 0, e: 5, fit: 'fit', zf: 1.5, py: 0.2 },
      { k: 'clip', v: 'abcdefgh', s: 0, e: 5, fit: 'full', zf: 1.25 }] });
    if (!r.ok) throw new Error(r.err);
    expect(r.s.items.map((x: any) => [x.zf, x.py])).toEqual([[2, 0.2], [undefined, undefined], [1.25, undefined]]);
  });
  it('garde une carte de fin personnalisée valide', () => {
    const r = cleanStudio({ title: 'T', items: [{ k: 'text', t: 'x', d: 3 }], end: { t: '  Merci\nà tous  ', st: 'band', bg: 'nope' } });
    if (!r.ok) throw new Error(r.err);
    expect(r.s.end).toEqual({ t: 'Merci\nà tous', st: 'band', bg: 'black' });
    const r2 = cleanStudio({ title: 'T', items: [{ k: 'text', t: 'x', d: 3 }] });
    expect(r2.ok && r2.s.end).toBeUndefined();
  });
  it('garde des couleurs de vague valides seulement', () => {
    const ok = cleanStudio({ title: 'T', items: [{ k: 'text', t: 'x', d: 3 }], wave: ['#C8102E', '#ffd100'] });
    expect(ok.ok && ok.s.wave).toEqual(['#c8102e', '#ffd100']);
    const bad = cleanStudio({ title: 'T', items: [{ k: 'text', t: 'x', d: 3 }], wave: ['red', '#ffd100'] });
    expect(bad.ok && bad.s.wave).toBeUndefined();
    const def = cleanStudio({ title: 'T', items: [{ k: 'text', t: 'x', d: 3 }], wave: null });
    expect(def.ok && def.s.wave).toBeNull();
  });
  it('a des listes de bruitages et de transitions sans doublon', () => {
    expect(new Set(SFX.map((s) => s.id)).size).toBe(SFX.length);
    expect(new Set(TRANSITIONS.map((s) => s.id)).size).toBe(TRANSITIONS.length);
  });
});

describe('ralenti progressif, arrêt sur image, score', () => {
  const b = { k: 'clip' as const, v: 'abcdefgh1', s: 10, e: 16, slow: 3, freeze: { t: 4.5, n: 'Alex' } };
  it('temps monté : durée exacte, aller-retour, jamais en arrière', () => {
    expect(blockLen(b, () => 0)).toBeCloseTo(6 + SLOW_ADD + FREEZE_LEN); expect(toOut(b, 6)).toBeCloseTo(passLen(b)); expect(toOut(b, 1)).toBe(1);
    let p = -1; for (let r = 0; r <= 6; r += 0.05) { const o = toOut(b, r); expect(o).toBeGreaterThan(p); p = o; expect(toSrc(b, o)).toBeCloseTo(r, 3); }
    expect(toSrc(b, toOut(b, 4.5) + 1)).toBe(4.5); expect(paceAt(b, 3)).toBeCloseTo(0.5); expect(paceAt(b, 0.5)).toBe(1);
  });
  it('ralenti gardé entier au bord du passage, ignoré si le passage est trop court', () => {
    expect(passLen({ s: 0, e: 4, slow: 3.9 })).toBeCloseTo(4 + SLOW_ADD); expect(toOut({ s: 0, e: 4, slow: 3.9 }, 4)).toBeCloseTo(4 + SLOW_ADD); expect(passLen({ s: 0, e: 1.5, slow: 1 })).toBe(1.5);
  });
  it('coupe déplacée : effets sur la même image ; nettoyage des valeurs reçues', () => {
    const r = retime(b, 11, 16); expect(r.slow).toBe(2); expect(r.freeze).toEqual({ t: 3.5, n: 'Alex' }); expect(retime(b, 15, 18).freeze).toBeUndefined();
    const c = cleanStudio({ title: 'x', items: [{ ...b, score: { h: ' A ', a: 'B', hs: 12.4, as: -3, q: 9, hc: 'red', ac: '#AABBCC' } }] }); if (!c.ok) throw new Error(c.err);
    expect(c.s.items[0]).toMatchObject({ slow: 3, freeze: { t: 4.5, n: 'Alex' }, score: { h: 'A', a: 'B', hs: 12, as: 0, ac: '#aabbcc' } }); expect((c.s.items[0] as { score: object }).score).not.toHaveProperty('q');
  });
});

describe('son coupé', () => {
  const m = { id: '123', start: 12.5, mix: 0.6 }, it0 = [{ k: 'text', t: 'a', st: 'impact', bg: 'black', d: 3 }], cl = (x: object) => { const r = cleanStudio({ title: 'T', items: it0, ...x }); if (!r.ok) throw new Error(r.err); return r.s; };
  it('réglages de la musique gardés, musique absente de la vidéo', () => { const s = cl({ music: m, mute: 'music' }); expect(s.mute).toBe('music'); expect(s.music).toMatchObject(m); expect(heard(s).music).toBeNull(); expect(heard(cl({ music: m })).music).toMatchObject(m); });
  it('valeurs inconnues ou sans objet retirées', () => { expect('mute' in cl({ mute: 'music' })).toBe(false); expect('mute' in cl({ music: m, mute: 'x' })).toBe(false); expect(cl({ mute: 'all' }).mute).toBe('all'); });
});

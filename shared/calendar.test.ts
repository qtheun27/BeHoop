import { describe, expect, it } from 'vitest';
import { allEvents, icsOf, posterDates, posterEvents, upcoming, videoDates, webCal } from './calendar';
import { cleanPoster } from './poster';
import type { Block } from './studio';
const m = { s: 'duel', o: 'match', c1: '#112233', c2: '#445566', h: { n: 'Lions' }, a: { n: 'Tigres' }, cat: 'U14', over: 'Coupe', dt: '2027-01-16', hr: '15:00', pl: 'Salle A, rue 1', leg: 'deux', g2: { dt: '2027-07-23' }, qr: true, ti: [7, 9] };
const P = (x: object = {}) => cleanPoster({ ...m, ...x })!;
describe('dates des affiches', () => {
  it('aller et retour : deux dates ; rien d’inventé', () => {
    expect(posterEvents(P())).toEqual([{ n: 'Lions – Tigres (U14, aller)', d: '2027-01-16', h: '15:00', p: 'Salle A, rue 1', x: 'Coupe' }, { n: 'Lions – Tigres (U14, retour)', d: '2027-07-23', x: 'Coupe' }]);
    expect(posterEvents(P({ leg: undefined, dt: undefined }))).toEqual([]); expect(posterEvents(P({ o: 'result', sc: [1, 2] }))).toEqual([]); expect(posterEvents(P({ o: 'week' }))).toEqual([]);
    expect(posterEvents(P({ o: 'stage', title: 'Stage', dt2: '2027-01-18' }))).toEqual([{ n: 'Stage · Lions', d: '2027-01-16', d2: '2027-01-18', h: '15:00', p: 'Salle A, rue 1' }]);
  });
  it('QR code et équipes gardés seulement là où ils ont un sens', () => { expect(P().qr).toBe(true); expect(P({ qr: 'x' }).qr).toBeUndefined(); expect(P().ti).toEqual([7, 9]); expect(P({ ti: [1] }).ti).toBeUndefined(); expect(P({ o: 'stage', title: 'S' }).ti).toBeUndefined(); });
  it('fichier : heure belge (hiver, été), journée entière, virgules et longues lignes', () => {
    const s = icsOf('x', [...posterEvents(P()), { n: 'É'.repeat(80), d: '2027-07-23', h: '15:00' }], 0);
    expect(s).toContain('DTSTART:20270116T140000Z\r\nDTEND:20270116T160000Z'); expect(s).toContain('DTSTART;VALUE=DATE:20270723\r\nDTEND;VALUE=DATE:20270724'); expect(s).toContain('DTSTART:20270723T130000Z');
    expect(s).toContain('LOCATION:Salle A\\, rue 1'); expect(s.endsWith('END:VCALENDAR\r\n')).toBe(true); for (const l of s.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(s.replace(/\r\n /g, '')).toContain(`SUMMARY:${'É'.repeat(80)}`); expect(webCal(posterEvents(P())[0])).toContain('dates=20270116T140000Z/20270116T160000Z&location=Salle%20A%2C%20rue%201');
  });
  it('instants dans la vidéo, dates passées, vidéo modifiée', () => {
    const items = [{ k: 'text', u: 'a', t: 'x', d: 3 }, { k: 'poster', u: 'b', p: P(), d: 5 }, { k: 'moment', u: 'c', id: 'm' }] as unknown as Block[];
    expect(posterDates(items, () => 9)[0]).toMatchObject({ at: 3, to: 8, t: [{ id: 7, n: 'Lions' }, { id: 9, n: 'Tigres' }] }); expect(posterDates(items)[0].at).toBeUndefined(); expect(posterDates(items.slice(0, 2))[0].at).toBe(3);
    const b = { kind: 'studio', r2Key: 'k', studio: { items } }; expect(videoDates(b)).toHaveLength(1); expect(videoDates({ ...b, dirty: true })).toEqual([]); expect(videoDates({ ...b, dirty: true, dates: [] })).toEqual([]);
    const l = allEvents([...videoDates(b), ...videoDates(b)]); expect(l).toHaveLength(2); expect(upcoming(l, Date.parse('2027-01-16T22:30:00Z'))).toHaveLength(2); expect(upcoming(l, Date.parse('2027-01-16T23:30:00Z'))).toHaveLength(1);
  });
});

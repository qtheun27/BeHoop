import { describe, it, expect } from 'vitest';
import { parseMomentImport } from './momentImport';

describe('parseMomentImport', () => {
  it('lit les lignes copiées d’un tableur (tabulations) et ignore l’en-tête', () => {
    const txt = "Highlight\tFraternité\nMarco\t44'12-44'25\t38'41-38'58\nEquipe\t\t29'30-29'38\n\n";
    const { rows, ignored } = parseMomentImport(txt, 3000);
    expect(ignored).toBe(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ title: 'Marco', clips: [{ start: 2652, end: 2665 }, { start: 2321, end: 2338 }], errors: [] });
    expect(rows[1]).toMatchObject({ title: 'Equipe', clips: [{ start: 1770, end: 1778 }], errors: [] });
  });
  it('accepte 44:12, 44.12, apostrophe typographique, heures et tirets longs', () => {
    const { rows } = parseMomentImport("Contre ; 0:08 – 0:17 ; 3.37-3.45\n1:02:03-1:02:13\nX 6’29-6’36", 4000);
    expect(rows[0].clips).toEqual([{ start: 8, end: 17 }, { start: 217, end: 225 }]);
    expect(rows[0].title).toBe('Contre');
    expect(rows[1]).toMatchObject({ title: '', clips: [{ start: 3723, end: 3733 }] });
    expect(rows[2].clips).toEqual([{ start: 389, end: 396 }]);
  });
  it('signale les passages hors limites', () => {
    const { rows } = parseMomentImport("A 1:00-1:03\nB 2:00-1:50\nC 50:00-50:10\nD 1:00-1:30 2:00-2:30 3:00-3:10", 2000);
    expect(rows[0].errors[0].k).toContain('entre 5 et 30 s');
    expect(rows[1].errors[0].k).toContain('la fin doit venir après le début');
    expect(rows[2].errors[0].k).toContain('après la fin de la vidéo');
    expect(rows[3].errors.map((e) => e.k)).toContain('{n} s au total : 60 s au maximum');
    expect(rows[3].errors.length).toBe(1);
  });
});

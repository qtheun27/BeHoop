import { describe, it, expect } from 'vitest';
import { parseMomentImport, matchesFromTable } from './momentImport';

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

describe('matchesFromTable', () => {
  it('tableur à plusieurs matchs, en-têtes fusionnés : chaque colonne va au match de gauche', () => {
    const txt = "## Feuille 1 « Matchs »\nDate\tAdversaire\n12/10\tDottignies\n\n## Feuille 5 « Highlight »\nHighlight\tFraternité\tDottignies\t\t\tCuesmes\nThéo\t\t\t\t\t15'46-15'57\t16'34-16'48\nMarco\t44'12-44'25\t38'41-38'58\nKais\t35'08-35'18\t39'20-39'28\t49'15-49'21\t49'43-49'50\nRaphael\t31'51-32'05";
    const m = matchesFromTable(txt);
    expect(m.map((x) => x.name)).toEqual(['Cuesmes', 'Fraternité', 'Dottignies']);
    expect(m.find((x) => x.name === 'Dottignies')!.rows).toEqual([{ name: 'Marco', clips: ["38'41-38'58"] }, { name: 'Kais', clips: ["39'20-39'28", "49'15-49'21", "49'43-49'50"] }]);
    expect(m.find((x) => x.name === 'Cuesmes')!.rows).toEqual([{ name: 'Théo', clips: ["15'46-15'57", "16'34-16'48"] }]);
  });
  it('CSV sans en-tête de match : un seul match sans nom', () => {
    expect(matchesFromTable("Marco;0'06-0'15;0'20-0'31\nAndrea;0'33-0'45")).toEqual([{ name: '', rows: [{ name: 'Marco', clips: ["0'06-0'15", "0'20-0'31"] }, { name: 'Andrea', clips: ["0'33-0'45"] }] }]);
  });
  it('aucun temps : rien', () => { expect(matchesFromTable('Nom\tPoints\nMarco\t12')).toEqual([]); });
});

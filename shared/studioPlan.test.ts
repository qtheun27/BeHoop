import { describe, it, expect } from 'vitest';
import { parsePaste, analyse, quoted, ranges, guessVideo } from './studioPlan';

// Même disposition que la feuille « Highlight Vidéo » (noms fictifs)
const T = (rows: string[][]) => rows.map((r) => r.map((c) => (/[\n\t"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n');
const SHEET = [
  ['Highlight', 'Club Alpha B', 'Club Beta', '', '', 'Club Gamma'],
  ['Joueur A', "44'12-44'25", "38'41-38'58", '', '', "15'51-15'57"],
  ['Joueur B', '', "3'51-3'57", "49'15-49'21", '', ''],
  ['Equipe', '', "29'30-29'38", '', '', ''],
  ['', '', '', '', '', ''],
  ['Vidéo 1 \n"Ils ont mérité leur place"', '', '', '', 'Vidéo 2 \n"Nos joueurs sont prêts"', ''],
  ['Temps', '', '', '', 'Temps', ''],
  ["0-5'", "écran noir, bruit d'un ballon qui rebondit, puis apparition du texte « UNE SAISON. UN GROUPE. UN RÊVE.", '', '', "0-3'", '« ILS SONT PRÊTS. ET VOUS ? »'],
  ["5'-10'", 'Club Alpha', "39'19-39'24", '', "3'-8'", 'Club Gamma', "12'53-12'58"],
  ["10'15'", 'Club Beta', "32'14-32'19", '', "8'13'", 'Club Alpha', "44'04-44'09"],
  ["30'-40'", 'célébration de la qualification, puis annonce des deux rencontres.', '', '', "34'-40'", 'affiche des demi-finales'],
];

describe('import de plan', () => {
  it('lit les cellules collées (guillemets, retours à la ligne)', () => {
    const r = parsePaste(T(SHEET));
    expect(r.length).toBe(SHEET.length);
    expect(r[5][0]).toBe('Vidéo 1 \n"Ils ont mérité leur place"'.trim());
    expect(r[7][1]).toContain('« UNE SAISON');
  });
  it('trouve les deux plans et le tableau par joueur', () => {
    const { plans, grid } = analyse(parsePaste(T(SHEET)));
    expect(plans.map((p) => p.title)).toEqual(['Ils ont mérité leur place', 'Nos joueurs sont prêts']);
    expect(plans[0].items).toEqual([
      { kind: 'text', t: 'UNE SAISON.\nUN GROUPE.\nUN RÊVE.', d: 5, sfx: 'ballon' },
      { kind: 'clip', match: 'Club Alpha', s: 39 * 60 + 19, e: 39 * 60 + 24 },
      { kind: 'clip', match: 'Club Beta', s: 32 * 60 + 14, e: 32 * 60 + 19 },
      { kind: 'note', t: 'célébration de la qualification, puis annonce des deux rencontres.' },
    ]);
    expect(plans[1].items[0]).toEqual({ kind: 'text', t: 'ILS SONT PRÊTS.\nET VOUS ?', d: 3 });
    expect(plans[1].items.at(-1)).toEqual({ kind: 'note', t: 'affiche des demi-finales' });
    expect(grid?.matches).toEqual(['Club Alpha B', 'Club Beta', 'Club Gamma']);
    expect(grid?.rows.map((r) => [r.name, r.clips.length])).toEqual([['Joueur A', 3], ['Joueur B', 2], ['Equipe', 1]]);
    // Colonne sans en-tête (cellules fusionnées) : rattachée au match à sa gauche
    expect(grid?.rows[1].clips[1]).toEqual({ match: 'Club Beta', s: 49 * 60 + 15, e: 49 * 60 + 21 });
  });
  it('plan collé sans titre « Vidéo »', () => {
    const { plans, grid } = analyse(parsePaste("0-3'\t« GO »\n3'-8'\tClub Alpha\t1'02-1'07"));
    expect(grid).toBeNull();
    expect(plans[0].items).toEqual([{ kind: 'text', t: 'GO', d: 3 }, { kind: 'clip', match: 'Club Alpha', s: 62, e: 67 }]);
  });
  it('outils', () => {
    expect(quoted('« ILS SONT PRÊTS. ET VOUS ? »')).toBe('ILS SONT PRÊTS.\nET VOUS ?');
    expect(quoted('affiche des demi-finales')).toBeNull();
    expect(ranges("1'00-1'05; 2'00-2'04")).toEqual([[60, 65], [120, 124]]);
    expect(ranges("10'15'")).toBeNull();
    const v = [{ id: 'a', label: 'Club Alpha – Nous' }, { id: 'b', label: 'Nous – Club Beta' }];
    expect(guessVideo('Club Alpha B', v)).toBe('a');
    expect(guessVideo('Inconnu', v)).toBeNull();
  });
});

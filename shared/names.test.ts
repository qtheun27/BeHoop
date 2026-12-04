import { describe, expect, it } from 'vitest';
import { shortNames, matchPerson, splitName } from './names';

describe('noms courts', () => {
  it('prénom seul s’il est unique', () => {
    expect(shortNames([{ prenom: 'Hugo', nom: 'Dupont' }, { prenom: 'Oscar', nom: 'Lenoir' }])).toEqual(['Hugo', 'Oscar']);
  });
  it('initiale du nom pour deux prénoms identiques, lettres suivantes si mêmes initiales', () => {
    expect(shortNames([{ prenom: 'Hugo', nom: 'Dupont' }, { prenom: 'Hugo', nom: 'Martin' }])).toEqual(['Hugo D.', 'Hugo M.']);
    expect(shortNames([{ prenom: 'Hugo', nom: 'Dupont' }, { prenom: 'Hugo', nom: 'Durand' }, { prenom: 'Léa' }])).toEqual(['Hugo Dup.', 'Hugo Dur.', 'Léa']);
    expect(shortNames([{ prenom: 'Hugo', nom: 'Da' }, { prenom: 'Hugo', nom: 'Dam' }])).toEqual(['Hugo Da', 'Hugo Dam']);
  });
  it('découpe un nom écrit', () => { expect(splitName('Hugo D.')).toEqual({ first: 'hugo', last: 'd' }); });
});

describe('fiche correspondant à un nom de feuille', () => {
  const cards = [{ id: 'a', prenom: 'Hugo', nom: 'Dupont' }, { id: 'b', prenom: 'Hugo', nom: 'Durand' }, { id: 'c', prenom: 'Raphaël', nom: '' }, { id: 'd', prenom: 'Théo', nom: 'Lenoir' }];
  it('prénom unique, accents et majuscules ignorés', () => {
    expect(matchPerson('raphael', cards)).toMatchObject({ id: 'c' });
    expect(matchPerson('THEO', cards)).toMatchObject({ id: 'd' });
  });
  it('homonymes : départagés par le nom, sinon au coach de choisir', () => {
    expect(matchPerson('Hugo', cards)).toBe('ambiguous');
    expect(matchPerson('Hugo D.', cards)).toBe('ambiguous');
    expect(matchPerson('Hugo Dup.', cards)).toMatchObject({ id: 'a' });
    expect(matchPerson('Hugo Durand', cards)).toMatchObject({ id: 'b' });
  });
  it('aucune fiche : null (fiche à créer)', () => {
    expect(matchPerson('Henri', cards)).toBeNull();
    expect(matchPerson('Théo M.', cards)).toBeNull();
  });
  it('inscription « Hugo Dupont » ↔ fiche « Hugo D. » créée depuis une feuille', () => {
    expect(matchPerson('Hugo Dupont', [{ id: 'x', prenom: 'Hugo', nom: 'D.' }, { id: 'y', prenom: 'Hugo', nom: 'M.' }])).toMatchObject({ id: 'x' });
  });
  it('nom donné sur la feuille, fiche sans nom au même prénom', () => {
    expect(matchPerson('Raphaël T.', cards)).toMatchObject({ id: 'c' });
  });
});

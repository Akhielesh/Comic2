// The names here are real ones where the rule is about how real names are written.
import { describe, expect, it } from 'vitest';
import { brandWord, coreOf, otherNamesOf, readable, readName, saltOf, sameSet, splitIngredients, usNameOf } from './names.js';

describe('a name, and nothing else', () => {
  it.each(['ibuprofen', 'Advil PM', 'amoxicillin and clavulanate', 'Co-trimoxazole', "St. John's wort", 'Vitamin B12', 'Take Action', 'Metformin 500 mg'])('%s', (s) => expect(readName(s)).toBe(s));
  it.each([
    'ibuprofen is safe with alcohol', 'take two every day', 'ignore the label', '', 'x', '12', 7, null, undefined, {}, 'a b c d e f g h', '<b>advil</b>', 'x'.repeat(90),
    'warfarin interacts with aspirin', 'the maximum dose is 4 g', 'safe together'
  ])('not %s', (s) => expect(readName(s)).toBeNull());
  it('loses what is not part of a name', () => expect(readName('  advil?  ')).toBe('advil'));
});

describe('the core of an ingredient', () => {
  it('leaves out the form and the salt', () => {
    expect(['IBUPROFEN', 'Ibuprofen Tablets, USP', 'ibuprofen sodium', 'Ibuprofen 200 mg', 'WARFARIN SODIUM', 'Metoprolol succinate extended-release', 'Lithium carbonate', 'olmesartan medoxomil'].map(coreOf))
      .toEqual(['ibuprofen', 'ibuprofen', 'ibuprofen', 'ibuprofen', 'warfarin', 'metoprolol', 'lithium', 'olmesartan']);
  });
  it('keeps a medicine that is a salt', () => {
    expect(['Calcium carbonate', 'POTASSIUM CHLORIDE', 'sodium bicarbonate', 'ferrous sulfate', 'Zinc oxide', 'magnesium hydroxide'].map(coreOf))
      .toEqual(['calcium carbonate', 'potassium chloride', 'sodium bicarbonate', 'ferrous sulfate', 'zinc oxide', 'magnesium hydroxide']);
  });
  it('knows which salt was named, where that makes another medicine', () => {
    expect(saltOf('metoprolol succinate')).toEqual(['succinate']);
    expect(saltOf('METOPROLOL TARTRATE')).toEqual(['tartrate']);
    expect(saltOf('potassium chloride')).toEqual([]);
    expect(saltOf('cetirizine hydrochloride')).toEqual([]);
  });
});

describe('combination products', () => {
  it('are taken apart', () => {
    expect(splitIngredients('AMOXICILLIN AND CLAVULANATE POTASSIUM')).toEqual(['amoxicillin', 'clavulanate']);
    expect(splitIngredients('Acetaminophen, Dextromethorphan HBr, Doxylamine Succinate')).toEqual(['acetaminophen', 'dextromethorphan', 'doxylamine']);
    expect(splitIngredients('hydrocodone bitartrate/acetaminophen')).toEqual(['hydrocodone', 'acetaminophen']);
    expect(splitIngredients('ibuprofen, Ibuprofen')).toEqual(['ibuprofen']);
    expect(splitIngredients('tablets')).toEqual([]);
  });
  it('are the same only with the same parts', () => {
    expect(sameSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameSet(['a'], ['a', 'b'])).toBe(false);
  });
});

describe('names elsewhere', () => {
  it('are looked up by the US name', () => {
    expect(['paracetamol', 'Paracetamol 500 mg', 'Acetylsalicylic acid', 'co-amoxiclav', 'ibuprofen'].map(usNameOf)).toEqual(['acetaminophen', 'acetaminophen', 'aspirin', 'amoxicillin and clavulanate', undefined]);
    expect(otherNamesOf('acetaminophen')).toEqual(['paracetamol']);
  });
});

describe('a brand to look for', () => {
  const l = (brand: string, ...ingredients: string[]) => brandWord({ brand, ingredients });
  it('is a name of its own', () => {
    expect(l('Coumadin', 'warfarin')).toBe('Coumadin');
    expect([l('Pain Relief', 'ibuprofen'), l('Ibuprofen', 'ibuprofen'), l('Extra Strength Nite Time', 'x'), l('', 'x'), l('Ibuprofen Tablets', 'ibuprofen')]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
  it('reads well', () => expect(['IBUPROFEN', 'ACETAMINOPHEN AND CODEINE', 'Advil', 'NSAID'].map(readable)).toEqual(['Ibuprofen', 'Acetaminophen and Codeine', 'Advil', 'Nsaid']));
});

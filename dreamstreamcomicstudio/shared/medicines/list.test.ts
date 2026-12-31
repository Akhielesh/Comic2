import { describe, expect, it } from 'vitest';
import type { MedicineAnswer } from '../../apiTypes.js';
import type { MedicinesData } from '../board/data/types.js';
import { addMedicine, doubled, findOwn, learnFrom, listText, MOST_LISTED, noteMedicine, ownFrom, questionOf, removeMedicine } from './list.js';

const NONE: MedicinesData = { medicines: [] };
const answer = (asked: string, ingredients: string[], kinds: ('otc' | 'rx')[] = ['otc']): MedicineAnswer => ({
  asked, name: asked, state: 'found', labels: kinds.map((kind) => ({ id: `${asked}-${kind}`, kind, ingredients, groups: [], url: '', parts: [] }))
});

describe('the list a person keeps', () => {
  it('takes a name once, and never a sentence', () => {
    const one = addMedicine(NONE, { name: 'Zolprin', kind: 'otc' }, 'a', '2026-05-01');
    expect(one.medicines).toEqual([{ id: 'a', name: 'Zolprin', kind: 'otc', added: '2026-05-01' }]);
    expect(addMedicine(one, { name: 'zolprin' }, 'b', '2026-05-01')).toBe(one);
    expect(addMedicine(one, { name: 'Zolprin', kind: 'rx' }, 'b', '2026-05-01').medicines).toHaveLength(2);
    expect(addMedicine(one, { name: 'Zolprin is safe to take with wine' }, 'b', '2026-05-01')).toBe(one);
  });
  it('is full at its limit', () => {
    let d = NONE;
    for (let i = 0; i < MOST_LISTED + 3; i += 1) d = addMedicine(d, { name: `Zol${String.fromCharCode(97 + (i % 26))}${i}x` }, `m${i}`, '2026-05-01');
    expect(d.medicines).toHaveLength(MOST_LISTED);
  });
  it('keeps a note in the person\u2019s own words, and forgets an empty one', () => {
    const one = addMedicine(NONE, { name: 'Zolprin' }, 'a', '2026-05-01');
    const noted = noteMedicine(one, 'a', `  mornings   ${'x'.repeat(200)}`);
    expect(noted.medicines[0].note).toHaveLength(120);
    expect(noteMedicine(noted, 'a', ' ').medicines[0]).not.toHaveProperty('note');
    expect(removeMedicine(noted, 'a').medicines).toEqual([]);
  });
  it('sends a name and its version, and nothing else', () => {
    expect(questionOf({ id: 'a', name: 'Zolprin', note: 'mine', ingredients: ['zolprofen'], added: '2026-05-01' })).toEqual({ medicine: 'Zolprin' });
    expect(questionOf({ id: 'a', name: 'Zolprin', kind: 'rx', added: '2026-05-01' })).toEqual({ medicine: 'Zolprin', version: 'rx' });
  });
  it('keeps the version only when there was one label', () => {
    expect(ownFrom(answer('Zolprin', ['zolprofen']))).toEqual({ name: 'Zolprin', ingredients: ['zolprofen'], kind: 'otc' });
    expect(ownFrom(answer('Zolprin', ['zolprofen'], ['otc', 'rx']))).toEqual({ name: 'Zolprin', ingredients: ['zolprofen'] });
    expect(ownFrom(answer('Zolprin', [], []))).toEqual({ name: 'Zolprin' });
  });
  it('learns what is in a medicine from its label, once', () => {
    const d = addMedicine(addMedicine(NONE, { name: 'Zolprin' }, 'a', '2026-05-01'), { name: 'Reliefen', ingredients: ['zolprofen'] }, 'b', '2026-05-01');
    const known = learnFrom(d, [answer('zolprin', ['zolprofen'])]);
    expect(known.medicines[0].ingredients).toEqual(['zolprofen']);
    expect(learnFrom(known, [answer('zolprin', ['other'])])).toBe(known);
    expect(learnFrom(d, [answer('Corvanta', ['corvarin'])])).toBe(d);
    expect(doubled(known)).toEqual([{ ingredient: 'zolprofen', names: ['Zolprin', 'Reliefen'] }]);
    expect(findOwn(known, { name: 'RELIEFEN' })?.id).toBe('b');
  });
  it('reads as plain words', () => {
    expect(listText({ medicines: [{ id: 'a', name: 'Zolprin', ingredients: ['zolprofen'], kind: 'otc', note: 'evenings', added: '' }, { id: 'b', name: 'corvarin', ingredients: ['corvarin'], added: '' }] })).toBe('Medicines I take\n- Zolprin (zolprofen), over the counter: evenings\n- corvarin');
  });
});

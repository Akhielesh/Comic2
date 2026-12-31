// The strength and the form in a name that somebody asked for, and in a label. Made-up names.
import { describe, expect, it } from 'vitest';
import { amountFit, amountsIn, askedFor, formFit, formOf, sameAmount, waysToWrite } from './asked.js';

const said = (t: string) => amountsIn(t).map((a) => a.said);

describe('amounts', () => {
  it('are read the ways people and labels write them', () => {
    expect(said('Zolprin 500 mg')).toEqual(['500 mg']);
    expect(said('zolprin 1,000mg')).toEqual(['1,000 mg']);
    expect(said('Tablets: 400 mg, 600 mg, and 800 mg')).toEqual(['400 mg', '600 mg', '800 mg']);
    expect(said('5/325')).toEqual(['5 mg', '325 mg']);
    expect(said('0.5 mcg and 1% gel')).toEqual(['0.5 mcg', '1%']);
    expect(said('take 2 every 4 hours, call 911')).toEqual([]);
  });
  it('are the same in another unit, and not in another amount of liquid', () => {
    const [a, b, c, d] = ['0.05 mg', '50 mcg', '160 mg/5 mL', '160 mg/15 mL'].map((t) => amountsIn(t)[0]);
    expect([sameAmount(a, b), sameAmount(c, d), sameAmount(c, amountsIn('(in each 5 mL) Zol 160 mg')[0])]).toEqual([true, false, true]);
    expect(waysToWrite(amountsIn('1,000 mg')[0])).toEqual(['1000 mg', '1000mg', '1 g', '1,000 mg']);
  });
  it('fit only when each one that was asked for is on the label', () => {
    expect(amountFit(amountsIn('5/325'), amountsIn('Zol 5 mg and Dox 325 mg'))).toBe('same');
    expect(amountFit(amountsIn('10/325'), amountsIn('Zol 5 mg and Dox 325 mg'))).toBe('other');
    expect([amountFit(amountsIn('5 mg'), []), amountFit([], amountsIn('5 mg'))]).toEqual(['unknown', 'same']);
  });
});

describe('a name taken apart', () => {
  it('has the medicine, the strength and the form', () => {
    expect(askedFor('zolprofen tablets 50 mg')).toMatchObject({ bare: 'zolprofen', ways: ['mouth'], body: 'solid', said: 'tablets', amounts: [{ value: 50 }] });
    expect(askedFor('Zolprin ER')).toMatchObject({ bare: 'Zolprin', slow: true, said: 'er' });
    expect(askedFor('timol eye drops').ways).toEqual(['eye']);
    expect(askedFor('levo 0,05 mg').amounts[0].value).toBe(0.05);
  });
  it('leaves a brand that sounds like a form alone', () => {
    for (const name of ['Clear Eyes', 'Dr Zol', 'Zolprin PM', 'aspirin 81']) expect(askedFor(name)).toMatchObject({ bare: name, ways: [] });
    expect(askedFor('Tablets').bare).toBe('Tablets');
  });
});

describe('what a label is for', () => {
  it('is said in plain words', () => {
    expect(formOf(['OPHTHALMIC'], ['Ophthalmic solution 0.1%']).words).toBe('eye drops');
    expect(formOf(['ORAL'], ['Extended-release tablets: 500 mg']).words).toBe('extended-release tablets');
    expect(formOf(['TOPICAL'], ['Gel, 1%']).words).toBe('gel for the skin');
    expect(formOf(['TRANSDERMAL'], ['Patch']).words).toBe('skin patches');
    expect(formOf([], ['(in each caplet)']).words).toBe('caplets');
    expect(formOf([], []).words).toBeUndefined();
  });
  it('fits what was asked, or not, or cannot be told', () => {
    const tablets = askedFor('zol tablets');
    expect(formFit(tablets, formOf(['ORAL'], ['tablet']))).toBe('same');
    expect(formFit(tablets, formOf(['OPHTHALMIC'], []))).toBe('other');
    expect(formFit(tablets, formOf(['ORAL'], ['Oral solution 5 mg/mL']))).toBe('other');
    expect(formFit(tablets, formOf([], []))).toBe('unknown');
    expect(formFit(askedFor('zol er'), formOf(['ORAL'], ['tablet 500 mg']))).toBe('other');
  });
  it('is read in a moment out of a very long text', () => {
    const t0 = performance.now();
    for (const s of ['1,', '5/', '10 mg / ', 'extended ', 'in each 5']) {
      amountsIn(s.repeat(20_000));
      formOf([], [s.repeat(20_000)]);
      askedFor(s.repeat(200));
    }
    expect(performance.now() - t0).toBeLessThan(4_000);
  });
});

import { describe, expect, it } from 'vitest';
import type { RecallAnswer, RecallNotice } from '../../apiTypes.js';
import { blankData, isEmptyDataset, safeData } from '../board/data/shapes.js';
import { summarizeDataset } from '../board/data/summarize.js';
import type { BelongingsData } from '../board/data/types.js';
import { addThing, editThing, findThing, fitAnswer, keepCheck, markNotice, MOST_THINGS, ownedLike, questionFor, removeThing, thingView, thingViews, watchLine, withoutVin } from './things.js';

const DAY = '2026-12-30';
const notice = (id: string, over: Partial<RecallNotice> = {}): RecallNotice => ({ id, source: 'cpsc', title: 'Northbay Recalls Cribs', url: 'https://www.cpsc.gov/x', strength: 'brand', why: 'w', products: ['Cribs'], companies: ['Northbay'], codes: 'NB-2040', date: '2025-03-14', text: 'long', ...over });
const answer = (notices: RecallNotice[], over: Partial<RecallAnswer> = {}): RecallAnswer => ({
  thing: { product: 'crib', brand: 'Northbay' }, kind: 'product', notices, checks: [{ source: 'cpsc', state: 'ok' }], checkedAt: '2026-12-30T10:00:00Z',
  found: { exact: notices.filter((n) => n.strength === 'exact').length, brand: notices.filter((n) => n.strength === 'brand').length, similar: notices.filter((n) => n.strength === 'similar').length }, ...over
});
const start = (): BelongingsData => addThing(addThing(blankData('belongings'), { product: 'crib', brand: 'Northbay' }, 'a', DAY), { product: 'kettle', brand: 'Acorn', lot: 'L1' }, 'b', DAY);

describe('a VIN', () => {
  it('is taken out of a car, wherever it was typed, whole or with a mistake', () => {
    expect(withoutVin({ product: '2021 Honda CR-V 1M8GDM9AXKP042788' })).toEqual({ product: '2021 Honda CR-V' });
    expect(withoutVin({ brand: 'Honda', product: 'CR-V', year: 2021, lot: '1M8GDM9AXKP04278' })).toEqual({ brand: 'Honda', product: 'CR-V', year: 2021 });
    expect(withoutVin({ product: '1M8GDM9AXKP042788' })).toEqual({ product: '' });
    expect(withoutVin({ product: 'VIN 1M8GDM9AXKP042788' })).toEqual({ product: '' });
  });
  it('is not found in a lot or serial number of something else', () => {
    const milk = { product: 'baby formula', brand: 'Acorn', lot: 'LOT2024B12345678' };
    expect(withoutVin(milk)).toBe(milk);
    const crib = { product: 'crib', brand: 'Northbay', model: 'NB-2041-2042-2043' };
    expect(withoutVin(crib)).toBe(crib);
  });
});

describe('the list', () => {
  it('holds a thing once, and nothing without a name', () => {
    const d = start();
    expect(d.things.map((t) => [t.id, t.kind])).toEqual([['a', 'product'], ['b', 'product']]);
    expect(addThing(d, { product: ' Crib', brand: 'NORTHBAY' }, 'c', DAY)).toBe(d);
    expect(addThing(d, { product: '  ' }, 'c', DAY)).toBe(d);
    expect(findThing(d, { product: 'kettle', brand: 'Acorn' })).toBeUndefined();
    const full = { ...d, things: Array.from({ length: MOST_THINGS }, (_, i) => ({ id: `${i}`, product: `thing ${i}`, added: DAY })) };
    expect(addThing(full, { product: 'one more' }, 'z', DAY)).toBe(full);
  });
  it('knows a thing again when only one side has its model, and never by another one', () => {
    const d = addThing(blankData('belongings'), { product: 'crib', brand: 'Northbay', model: 'NB-2041' }, 'a', DAY);
    expect(ownedLike(d, { product: 'Crib', brand: 'northbay' })?.id).toBe('a');
    expect(ownedLike(d, { product: 'crib', brand: 'Northbay', model: 'nb 2041' })?.id).toBe('a');
    expect(ownedLike(d, { product: 'crib', brand: 'Northbay', model: 'NB-7' })).toBeUndefined();
    expect(ownedLike(d, { product: 'crib' })).toBeUndefined();
  });
  it('sends only the words that look one thing up', () => {
    expect(questionFor(start().things[1])).toEqual({ product: 'kettle', brand: 'Acorn', kind: 'product' });
  });
  it('forgets everything about a thing that is taken off', () => {
    const d = removeThing(markNotice(keepCheck(start(), 'a', answer([notice('n1')]), ['US']), 'a', 'n1', 'done', DAY), 'a');
    expect([d.things.length, d.checks.length, d.marks.length]).toEqual([1, 0, 0]);
  });
});

describe('what is new', () => {
  it('leads until it is opened or answered, and "seen" never undoes more', () => {
    let d = keepCheck(start(), 'a', answer([notice('n1'), notice('s', { strength: 'similar' })]), ['US']);
    expect(d.checks[0].notices.map((n) => n.key)).toEqual(['n1']);
    expect(thingViews(d)[0]).toMatchObject({ name: 'Northbay crib', state: 'close', fresh: [{ id: 'n1' }] });
    expect(watchLine(d)).toEqual({ say: 'New for Northbay crib. 1 not checked yet.', fresh: 1, open: 1 });
    d = markNotice(d, 'a', 'n1', 'seen', DAY);
    expect(watchLine(d).say).toBe('One thing still to deal with: Northbay crib. 1 not checked yet.');
    d = markNotice(d, 'a', 'n1', 'not_mine', DAY);
    expect(markNotice(d, 'a', 'n1', 'seen', DAY)).toBe(d);
    expect(thingView(d, d.things[0])).toMatchObject({ state: 'handled', open: [], handled: [{ id: 'n1' }] });
    expect(thingView(markNotice(d, 'a', 'n1', null, DAY), d.things[0]).fresh).toHaveLength(1);
  });
  it('is only what was not there before', () => {
    let d = markNotice(keepCheck(start(), 'a', answer([notice('n1')]), ['US']), 'a', 'n1', 'done', DAY);
    d = keepCheck(d, 'a', answer([notice('n2', { date: '2026-12-29' }), notice('n1')]), ['US']);
    expect(thingView(d, d.things[0]).fresh.map((n) => n.id)).toEqual(['n2']);
  });
});

describe('a register that does not answer', () => {
  const silent = answer([], { checks: [{ source: 'cpsc', state: 'missed', why: 'too busy' }] });
  it('takes nothing away', () => {
    const d = keepCheck(keepCheck(start(), 'a', answer([notice('n1')]), ['US']), 'a', silent, ['US']);
    expect(thingView(d, d.things[0])).toMatchObject({ state: 'close', open: [{ id: 'n1' }], missed: [{ source: 'cpsc' }] });
  });
  it.each(['part', 'ask'] as const)('or only half answers ("%s") takes nothing away either', (state) => {
    const half = answer([], { checks: [{ source: 'cpsc', state }] });
    const d = keepCheck(keepCheck(start(), 'a', answer([notice('n1')]), ['US']), 'a', half, ['US']);
    expect(thingView(d, d.things[0])).toMatchObject({ state: 'close', open: [{ id: 'n1' }] });
    // Asked and answered whole, a notice that is gone is gone.
    expect(thingView(keepCheck(d, 'a', answer([]), ['US']), d.things[0])).toMatchObject({ state: 'none', open: [] });
  });
  it('and another list being asked takes nothing away', () => {
    const eu = answer([], { checks: [{ source: 'safety_gate', state: 'ok' }] });
    const d = keepCheck(keepCheck(start(), 'a', answer([notice('n1')]), ['US']), 'a', eu, ['EU']);
    expect(thingView(d, d.things[0]).open).toHaveLength(1);
  });
  it('is never an all clear', () => {
    const d = keepCheck(keepCheck(start(), 'a', silent, ['US']), 'b', answer([]), ['US']);
    expect(thingViews(d).map((v) => v.state)).toEqual(['unsure', 'none']);
    expect(watchLine(d).say).toBe('No open recall for 1 of your 2 things. 1 could not be fully checked.');
  });
});

describe('an answer read with a model the register was never told', () => {
  const listed = answer([notice('n1'), notice('n2', { codes: 'NB-7' })], { found: { exact: 0, brand: 5, similar: 9 } });
  it('moves the notice that names it, and keeps counting the ones that are not here', () => {
    const fit = fitAnswer({ product: 'crib', brand: 'Northbay', model: 'NB-7' }, listed);
    expect(fit.notices.map((n) => [n.id, n.strength])).toEqual([['n2', 'exact'], ['n1', 'brand']]);
    expect(fit.found).toEqual({ exact: 1, brand: 4, similar: 9 });
    expect(fit.thing).toMatchObject({ model: 'NB-7', kind: 'product' });
  });
  it('is the same answer for the same thing', () => {
    expect(fitAnswer(listed.thing, listed)).toMatchObject({ found: listed.found, checkedAt: listed.checkedAt });
  });
});

describe('changing a thing', () => {
  const checked = () => keepCheck(start(), 'a', answer([notice('n1')]), ['US']);
  it('sorts what was found again for a new model, without asking', () => {
    const d = editThing(checked(), 'a', { product: 'crib', brand: 'Northbay', model: 'NB 2040' });
    expect(thingView(d, d.things[0])).toMatchObject({ state: 'match', open: [{ strength: 'exact' }] });
  });
  it('asks again when it is another question, or when not all of it is here', () => {
    expect(editThing(checked(), 'a', { product: 'crib', brand: 'Acorn' }).checks).toEqual([]);
    const cut = keepCheck(start(), 'a', answer([notice('n1')], { found: { exact: 0, brand: 9, similar: 0 } }), ['US']);
    expect(editThing(cut, 'a', { product: 'crib', brand: 'Northbay', model: 'NB-1' }).checks).toEqual([]);
    expect(editThing(checked(), 'a', { product: '' })).toEqual(checked());
  });
});

describe('a medicine on the list', () => {
  it('is never named in the line a board and the day\'s words show', () => {
    const drug = (n: number) => notice(`d${n}`, { source: 'fda_drug', title: 'Losartan Potassium Tablets' });
    let d = addThing(addThing(start(), { product: 'losartan tablets', lot: 'X1' }, 'm', DAY), { product: 'insulin pump' }, 'p', DAY);
    d = keepCheck(d, 'm', answer([drug(1)], { kind: 'medicine' }), ['US']);
    expect(watchLine(d).say).toBe('New for a medicine. 3 not checked yet.');
    d = keepCheck(keepCheck(d, 'p', answer([drug(2)], { kind: 'device' }), ['US']), 'a', answer([notice('n1')]), ['US']);
    expect(watchLine(d).say).toBe('New for Northbay crib, a medicine and 1 more. 1 not checked yet.');
    expect(watchLine(d).say).not.toMatch(/losartan|insulin/i);
  });
});

describe('kept with the other personal data', () => {
  it('is empty at first, safe to read back, and sums itself up privately', () => {
    const set = (data: BelongingsData) => ({ id: 'd', kind: 'belongings' as const, title: 'My things', data, rev: 1, updatedAt: DAY });
    expect(isEmptyDataset(set(blankData('belongings')))).toBe(true);
    const d = keepCheck(start(), 'a', answer([notice('n1')]), ['US']);
    expect(safeData('belongings', JSON.parse(JSON.stringify(d)))).toEqual(JSON.parse(JSON.stringify(d)));
    expect(safeData('belongings', { things: [{ id: 'x' }, 4], checks: [{ id: 'x' }], marks: 'no' })).toEqual({ things: [], checks: [], marks: [] });
    expect(summarizeDataset(set(d), undefined, new Date())).toMatchObject({ headline: expect.stringContaining('New for Northbay crib'), private: true, urgency: 2 });
  });
  it('stays small with a full list', () => {
    let d = blankData('belongings');
    for (let i = 0; i < MOST_THINGS; i += 1) {
      d = addThing(d, { product: `thing ${i}` }, `t${i}`, DAY);
      d = keepCheck(d, `t${i}`, answer(Array.from({ length: 9 }, (_, n) => notice(`n${n}`, { hazard: 'h'.repeat(900), remedy: 'r'.repeat(900), codes: 'c'.repeat(900) }))), ['US']);
    }
    expect(JSON.stringify(d).length).toBeLessThan(450_000);
  });
  it('is empty in words too', () => expect(watchLine(blankData('belongings')).say).toBe('Nothing on your list yet.'));
});

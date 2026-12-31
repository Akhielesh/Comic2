import { describe, expect, it } from 'vitest';
import type { ProductFinderArtifact, ProductItem, ProductNeed, ProductOffer } from '../../apiTypes';
import { bestAt, bestOffer, criteriaOf, fairStars, leadersOf, lower, needWords, priceStanding, rankProducts, standingWords, startChoices, whyFirst } from './rank';

const noise: ProductNeed = { id: 'noise', label: 'Noise level', kind: 'number', unit: 'dB', better: 'low' };
const rack: ProductNeed = { id: 'rack', label: 'Third rack', kind: 'yes' };
const offer = (price: number, over: Partial<ProductOffer> = {}): ProductOffer => ({ id: `o${price}`, seller: 'Example Shop', url: 'https://shop.example', price, currency: 'USD', inStock: true, condition: 'new', ...over });
const item = (name: string, price: number | null, specs: Record<string, number | boolean> = {}, over: Partial<ProductItem> = {}): ProductItem => ({
  id: name.toLowerCase(),
  name,
  ids: [`gid://shopify/p/${name}`],
  offers: price === null ? [] : [offer(price)],
  specs: Object.entries(specs).map(([need, value]) => ({ need, value, text: typeof value === 'number' ? `${value} dB` : value ? 'Yes' : 'No', says: '', url: 'https://tests.example', site: 'tests.example', from: 'test' })),
  liked: [],
  disliked: [],
  pages: [],
  ...over
});
type D = Pick<ProductFinderArtifact, 'needs' | 'products' | 'currency' | 'budget' | 'used'>;
const finder = (products: ProductItem[], needs: ProductNeed[] = [noise, rack], more: Partial<D> = {}): D => ({ products, needs, currency: 'USD', ...more });
const order = (d: D, change: Partial<ReturnType<typeof startChoices>> = {}) => rankProducts(d, { ...startChoices(d), ...change });
const names = (r: ReturnType<typeof order>) => r.list.map((x) => x.item.name);

describe('the order', () => {
  const d = finder([item('Loud', 400, { noise: 52 }), item('Quiet', 640, { noise: 42 }), item('Middle', 520, { noise: 46 })]);
  it('moves with what matters', () => {
    expect(names(order(d, { weights: { price: 3, noise: 0 } }))).toEqual(['Loud', 'Middle', 'Quiet']);
    expect(names(order(d, { weights: { price: 0, noise: 3 } }))).toEqual(['Quiet', 'Middle', 'Loud']);
  });
  it('puts what misses a limit after what does not, and says by how much', () => {
    const r = order(d, { budget: 500, weights: { price: 0, noise: 3 } });
    expect(names(r)[0]).toBe('Loud');
    expect(r.list.slice(1)).toMatchObject([{ over: 20, misses: ['$20 over your budget'] }, { over: 140 }]);
    expect(order(d, { budget: 640 }).list.every((p) => p.misses.length === 0)).toBe(true);
  });
  it('puts the nearest first when nothing is within the budget, and says so', () => {
    const over = { budget: 300, weights: { price: 0, noise: 3 } } as const;
    expect(names(order(d, over))).toEqual(['Loud', 'Middle', 'Quiet']);
    expect(whyFirst(d, order(d, over))).toBe('Nothing here is within $300. The Loud comes first, $100 over. The Middle does better on noise level (46 dB against 52 dB).');
    expect(whyFirst(d, order(d, over), { amounts: false })).toBe('Nothing here is within your budget. The Loud comes first. The Middle does better on noise level (46 dB against 52 dB).');
  });
  it('says so when each one misses something, and puts a little too dear before a must-have it lacks', () => {
    const both = finder(
      [item('Dear', 720, { noise: 40, rack: true }), item('Bare', 500, { noise: 40, rack: false }), item('Dearer', 900, { noise: 30, rack: true })],
      [noise, rack],
      { budget: 700 }
    );
    const r = order(both, { must: { rack: true } });
    expect(names(r)).toEqual(['Dear', 'Dearer', 'Bare']);
    expect(whyFirst(both, order(both, { must: { rack: true }, out: ['dearer'] }))).toBe('Each one misses something you asked for. The Dear: $20 over your budget. The Bare: no third rack.');
  });
  it('counts a must-have that is known to be missing, and only that', () => {
    const r = order(finder([item('None', 300, { rack: false }), item('Unsaid', 400), item('Has', 500, { rack: true })]), { must: { rack: true }, weights: { price: 3, rack: 0 } });
    // Known to have it comes before nobody says, and both before known not to.
    expect(names(r)).toEqual(['Has', 'Unsaid', 'None']);
    expect(r.list[1]).toMatchObject({ misses: [], unsure: ['Third rack'] });
    expect(r.list[2].misses).toEqual(['no third rack']);
  });
  it('says when no page answers for a must-have', () => {
    const two = finder([item('Unsaid', 400), item('Has', 500, { rack: true })]);
    expect(whyFirst(two, order(two, { must: { rack: true }, weights: { price: 3 } }))).toBe('The Has comes first. You cannot do without this, and no page says if the Unsaid has it: third rack. The Unsaid costs $100 less.');
    const none = finder([item('One', 400), item('Two', 500), item('Three', 900, { rack: false })]);
    expect(whyFirst(none, order(none, { must: { rack: true } }))).toBe('The One comes first: next to the Two it costs $100 less. No page says if the One has this, which you cannot do without: third rack.');
  });
  it('puts what no shop has after what can be bought, unless the shops did not answer about it', () => {
    const d = finder([item('Gone', null, { noise: 30 }), item('Here', 500, { noise: 50 })]);
    expect(names(order(d))).toEqual(['Here', 'Gone']);
    expect(whyFirst(d, order(d))).toBe('The Here comes first. No shop in the list has the Gone right now.');
    expect(names(order(d, { budget: 400 }))).toEqual(['Here', 'Gone']);
    const silent = finder([item('Unasked', null, { noise: 30 }, { unasked: true }), item('Here', 500, { noise: 50 })]);
    expect(names(order(silent, { weights: { noise: 3, price: 0 } }))).toEqual(['Unasked', 'Here']);
    expect(whyFirst(silent, order(silent, { weights: { noise: 1, price: 3 } }))).not.toMatch(/No shop/);
  });
  it('shows a figure without ranking by it when nobody said which way is better', () => {
    const drop: ProductNeed = { id: 'drop', label: 'Heel drop', kind: 'number', unit: 'mm' };
    const r = order(finder([item('A', 500, { drop: 12 }), item('B', 500, { drop: 4 })], [drop]));
    expect(names(r)).toEqual(['A', 'B']);
    expect(r.criteria.find((c) => c.id === 'drop')).toMatchObject({ shownOnly: true, weight: 0 });
    expect(r.list.every((p) => Number.isFinite(p.score) && !('drop' in p.parts))).toBe(true);
    expect(whyFirst(finder([], [drop]), r)).not.toMatch(/drop/);
  });
  it('puts a model that a recall names last, and says so', () => {
    const notice = (strength: 'exact' | 'brand') => ({ recalls: { notices: [{ id: 'cpsc:1', source: 'cpsc' as const, title: 'Example recall', url: 'https://example.org', strength, why: 'names the model' }], checks: [], checkedAt: '2026-01-01T00:00:00Z' } });
    const two = finder([item('Named', 300, { noise: 40 }, notice('exact')), item('Dear', 900, { noise: 60 })]);
    expect(names(order(two, { budget: 500 }))).toEqual(['Dear', 'Named']);
    expect(whyFirst(two, order(two))).toBe('The Dear comes first. A safety recall names the Named, so it goes last.');
    expect(names(order(finder([item('Kind', 300, {}, notice('brand')), item('Dear', 900)])))).toEqual(['Kind', 'Dear']);
    const one = finder([item('Named', 300, {}, notice('exact'))]);
    expect(whyFirst(one, order(one))).toBe('A safety recall names the Named. Read it before you buy.');
  });
  it('treats silence as neither good nor bad', () => {
    const r = order(finder([item('Good', 500, { noise: 40 }), item('Silent', 500), item('Bad', 500, { noise: 60 })]));
    expect(names(r)).toEqual(['Good', 'Silent', 'Bad']);
    expect(r.list[1].parts).not.toHaveProperty('noise');
  });
  it('keeps a small difference small', () => {
    const r = order(finder([item('A', 500), item('B', 501)], []));
    expect(r.list[1].score).toBeGreaterThan(0.95);
  });
  it('leaves out what the person left out, and is the same every time for equals', () => {
    expect(names(order(d, { out: ['quiet'] }))).toEqual(['Loud', 'Middle']);
    expect(names(order(finder([item('B', 500), item('A', 500)], [])))).toEqual(['B', 'A']);
    expect(names(order(finder([item('Dear', 600), item('Unlisted', null), item('Cheap', 500)], []), { weights: { price: 0 } }))).toEqual(['Cheap', 'Dear', 'Unlisted']);
    expect(order(finder([])).list).toEqual([]);
  });
  it('works with no price at all', () => {
    const r = order(finder([item('Loud', null, { noise: 52 }), item('Quiet', null, { noise: 42 })]), { budget: 100 });
    expect(names(r)).toEqual(['Quiet', 'Loud']);
    expect(r.criteria.map((c) => c.id)).toEqual(['noise']);
    expect(r.list[0].misses).toEqual([]);
  });
});

describe('which offer counts', () => {
  const p = item('A', null, {}, { offers: [offer(300, { condition: 'used' }), offer(350, { inStock: false }), offer(400), offer(200, { currency: 'EUR' })] });
  it('is the lowest that can be bought, new unless used is fine, in their own money', () => {
    expect(bestOffer(p, { currency: 'USD', used: false })?.price).toBe(400);
    expect(bestOffer(p, { currency: 'USD', used: true })?.price).toBe(300);
    expect(bestOffer(p, { currency: 'GBP', used: true })).toBeNull();
    expect(bestOffer({ ...p, offers: [offer(350, { inStock: false })] }, { currency: 'USD', used: false })?.price).toBe(350);
  });
  it('does not weigh the price of something that is out of stock', () => {
    const r = order(finder([item('Gone', null, {}, { offers: [offer(100, { inStock: false })] }), item('Here', 500), item('Dear', 900)], []));
    expect(r.list.find((x) => x.item.name === 'Gone')!.parts).not.toHaveProperty('price');
  });
});

it('does not take five stars from two people for better than 4.7 from nine hundred', () => {
  expect(fairStars({ value: 5, outOf: 5, count: 2 })!).toBeLessThan(fairStars({ value: 4.7, outOf: 5, count: 900 })!);
  expect(fairStars({ value: 9.4, outOf: 10, count: 900 })).toBeCloseTo(fairStars({ value: 4.7, outOf: 5, count: 900 })!, 5);
  expect(fairStars(undefined)).toBeUndefined();
});

describe('the sentence', () => {
  const say = (d: D, change = {}, o = {}) => whyFirst(d, order(d, change), o);
  it('says why the first leads and what the second does better', () => {
    expect(say(finder([item('Quiet', 640, { noise: 42 }), item('Loud', 560, { noise: 52 })]), { weights: { noise: 3, price: 1 } })).toBe(
      'The Quiet comes first: next to the Loud it does better on noise level (42 dB against 52 dB). The Loud costs $80 less.'
    );
  });
  it('has no amount of money in words that are saved', () => {
    const d = finder([item('Quiet', 640, { noise: 42 }), item('Loud', 560, { noise: 52 })], undefined, { budget: 600 });
    expect(say(d, { weights: { noise: 3, price: 1 } }, { amounts: false })).not.toMatch(/\$|\d{3}/);
    expect(say(d, {}, { amounts: false })).toContain('is over your budget');
  });
  it('says what a cheaper one misses', () => {
    expect(say(finder([item('Has', 500, { rack: true }), item('None', 300, { rack: false })]), { must: { rack: true } })).toBe('The Has comes first. The None misses something you asked for: no third rack, though it costs $200 less.');
  });
  it('never calls a silent product worse', () => {
    expect(say(finder([item('Says', 500, { noise: 40 }), item('Silent', 500), item('Third', 500, { noise: 60 })]))).toBe('The Says comes first for its noise level (40 dB), which no page gives for the Silent.');
    expect(say(finder([item('A', 500), item('B', 500)], []))).toBe('Nothing that is known separates the A from the B.');
  });
  it('says what the second does better when the two come out level', () => {
    const water: ProductNeed = { id: 'water', label: 'Water per cycle', kind: 'number', unit: 'gal', better: 'low' };
    const d = finder([item('One', null, { noise: 42, water: 30 }), item('Two', null, { noise: 38 }), item('Three', null, { noise: 46, water: 40 })], [noise, water]);
    expect(say(d)).toBe('The One comes first for its water per cycle (30 dB), which no page gives for the Two. The Two does better on noise level (38 dB against 42 dB).');
  });
  it('is empty for one product or none', () => {
    expect(say(finder([item('A', 500)]))).toBe('');
    expect(say(finder([]))).toBe('');
  });
});

describe('small words', () => {
  it('says what one product is best at, only when it is alone there', () => {
    const r = order(finder([item('A', 400, { noise: 44 }), item('B', 500, { noise: 42 }), item('C', 600)]));
    const by = Object.fromEntries(r.list.map((p) => [p.item.name, bestAt(p, r)]));
    expect(by).toEqual({ A: 'Lowest price of the three', B: 'Lowest noise level listed', C: null });
    expect([...leadersOf(r.criteria.find((c) => c.id === 'price')!, r)]).toEqual(['a']);
    const level = order(finder([item('A', 400), item('B', 400)], []));
    expect(leadersOf(level.criteria[0], level).size).toBe(0);
  });
  it('writes a need with its limit, and keeps names in capitals', () => {
    expect(needWords({ ...noise, limit: 45 })).toBe('Noise level, at most 45 dB');
    expect([lower('Noise level'), lower('USB-C'), lower('OLED panel'), lower('Third rack')]).toEqual(['noise level', 'USB-C', 'OLED panel', 'third rack']);
  });
  it('weighs only what at least one product says', () => {
    const d = finder([item('A', 400), item('B', 500)]);
    expect(criteriaOf(d, startChoices(d)).map((c) => c.id)).toEqual(['price']);
  });
});

describe('is this a good price', () => {
  const offers = [offer(480, { seller: 'A' }), offer(520, { seller: 'B' }), offer(610, { seller: 'C' }), offer(700, { seller: 'A' }), offer(100, { seller: 'D', inStock: false })];
  it('places it among the shops, one price a shop', () => {
    const s = priceStanding(offers, 500)!;
    expect(s).toMatchObject({ shops: 3, below: 1, above: 2 });
    expect(standingWords(s, 'USD', 500)).toBe('$500 is not the lowest: 1 of three shops asks less, from $480 at A.');
    expect(standingWords(priceStanding(offers, 450)!, 'USD', 450)).toBe('$450 is less than every one of the three shops asks ($480 at A).');
    expect(standingWords(priceStanding(offers)!, 'USD')).toBe('From $480 at A to $610 at C, in three shops.');
    expect(standingWords(priceStanding(offers, 900)!, 'USD', 900)).toBe('$900 is not the lowest: all three shops ask less, from $480 at A.');
  });
  it('does not judge a price among prices for other sizes', () => {
    const sizes = [offer(300, { seller: 'A', option: 'Twin' }), offer(900, { seller: 'B', option: 'King' })];
    const s = priceStanding(sizes, 700)!;
    expect(s).toMatchObject({ mixed: true });
    expect(s).not.toHaveProperty('below');
    expect(standingWords(s, 'USD', 700)).toBe('These prices are for different sizes or versions of it, so the one you were given cannot be placed among them. Say which size or version it is for. The lowest is $300 for Twin, at A.');
    expect(standingWords(s, 'USD', 700, { amounts: false })).not.toMatch(/\d{3}|lowest/);
    expect(priceStanding([offer(300, { others: true })], 700)).toMatchObject({ mixed: true });
    expect(priceStanding([offer(300, { seller: 'A', option: 'Black' }), offer(310, { seller: 'B', option: 'White' })], 305)).toMatchObject({ below: 1, above: 1 });
  });
  it('has nothing to say without an offer', () => expect(priceStanding([], 500)).toBeNull());
  it('has a version with no amount', () => expect(standingWords(priceStanding(offers, 500)!, 'USD', 500, { amounts: false })).not.toMatch(/\d{3}/));
});

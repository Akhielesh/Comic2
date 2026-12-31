import { describe, expect, it } from 'vitest';
import type { ArticleBlock } from '../../../../shared/article.js';
import { pageKind, partAbout, prosAndCons, settle, specOn, type NeedWords, type ProductPage } from './pages.js';
import { factsFrom, namesIn } from './research.js';

const h = (text: string, level: 2 | 3 | 4 = 2): ArticleBlock => ({ type: 'h', text, level });
const p = (text: string): ArticleBlock => ({ type: 'p', text });
const list = (...items: string[]): ArticleBlock => ({ type: 'list', text: items.join('\n'), items: items.map((text) => ({ text })) });
const table = (rows: string[][], head?: string[]): ArticleBlock => ({ type: 'table', text: '', rows, ...(head ? { head } : {}) });
const page = (title: string, blocks: ArticleBlock[], site = 'tests.example'): ProductPage => ({ url: `https://${site}/a`, title, site, blocks });

const noise: NeedWords = { id: 'noise', label: 'Noise level', kind: 'number', unit: 'dB', better: 'low', words: ['noise level', 'sound level', 'decibels', 'noise'] };
const rack: NeedWords = { id: 'rack', label: 'Third rack', kind: 'yes', words: ['third rack', '3rd rack'] };
const width: NeedWords = { id: 'width', label: 'Width', kind: 'number', unit: 'cm', better: 'low', words: ['width'] };
const battery: NeedWords = { id: 'battery', label: 'Battery life', kind: 'number', unit: 'hours', better: 'high', words: ['battery life'] };
const NAME = 'Acme D100';
const say = (blocks: ArticleBlock[], need: NeedWords, title = 'Acme D100 review') => {
  const pg = page(title, blocks);
  return specOn(pg, partAbout(pg, NAME), NAME, need, 'test');
};

describe('a value beside its own name', () => {
  it.each<[string, ArticleBlock[], NeedWords, unknown, string]>([
    ['a spec table', [table([['Noise level', '44 dBA']])], noise, 44, '44 dB'],
    ['a table with the unit in the label', [table([['Noise level (dB)', '44']])], noise, 44, '44 dB'],
    ['a list line', [list('Weight: 41 kg', 'Sound level: 42 dB')], noise, 42, '42 dB'],
    ['a sentence', [p('We measured a noise level of 45 decibels in our lab.')], noise, 45, '45 dB'],
    ['a figure before its name', [p('At 44 dB, its noise level is low for the price.')], noise, 44, '44 dB'],
    ['another unit', [table([['Width', '23.6 in']])], width, 59.9, '59.9 cm (23.6 in)'],
    ['minutes for hours', [p('Battery life: 90 minutes.')], battery, 1.5, '1.5 hours (90 minutes)'],
    ['a yes', [table([['Third rack', '✓']])], rack, true, 'Yes'],
    ['a no', [table([['3rd rack', 'No']])], rack, false, 'No'],
    ['a yes in a sentence', [p('A third rack holds cutlery and small lids.')], rack, true, 'Yes'],
    ['a no in a sentence', [p('There is no third rack.')], rack, false, 'No']
  ])('%s', (_, blocks, need, value, text) => {
    expect(say(blocks, need)).toMatchObject({ need: need.id, value, text, url: 'https://tests.example/a' });
  });

  it('copies the words it read', () => {
    expect(say([p('We ran it for weeks. We measured a noise level of 45 decibels in our lab.')], noise)?.says).toBe('We measured a noise level of 45 decibels in our lab.');
  });

  it.each([
    ['a range', p('Expect a noise level of 42 to 50 dB, depending on the cycle.')],
    ['a comparison', p('Its noise level is better than 44 dB rivals.')],
    ['a limit', p('A good noise level is under 45 dB.')],
    ['no unit', p('The noise level scored 8 of 10.')],
    ['another thing far away', p(`The noise level surprised us. ${'We used it every day in a small open kitchen next to the table and the door, '.repeat(2)}and a hairdryer reaches 70 dB`)],
    ['a question', p('Is a noise level of 44 dB quiet?')]
  ])('says nothing for %s', (_, block) => expect(say([block], noise)).toBeNull());

  it.each([
    ['sold apart', p('A third rack is sold separately.')],
    ['a wish', p('We wish it had a third rack.')],
    ['another model', p('Unlike the D200, a third rack is standard elsewhere.')]
  ])('does not settle a feature that is %s', (_, block) => expect(say([block], rack)).toBeNull());
});

describe('a cell that is neither yes nor no', () => {
  const cell = (text: string, need = rack, label = need.label) => say([table([[label, text]])], need)?.value ?? null;
  it.each<[string, boolean | null]>([
    ['Yes, height adjustable', true], ['Included', true], ['True', true], ['Adjustable third rack', true],
    ['No, cutlery basket instead', false], ['False', false], ['Unsupported', false], ['Without', false], ['No third rack', false],
    ['Optional, sold separately', null], ['Only on the D200 model', null], ['Removed', null], ['See manual', null], ['–', null], ['N/A', null]
  ])('“%s”: %s', (text, value) => expect(cell(text)).toBe(value));
  it('takes neither the care of a pan nor what a food holds for a yes', () => {
    expect(cell('Hand wash only', { id: 'dw', label: 'Dishwasher safe', kind: 'yes', words: ['dishwasher safe'] })).toBe(false);
    expect(cell('Contains wheat', { id: 'gf', label: 'Gluten free', kind: 'yes', words: ['gluten free'] })).toBeNull();
  });
  it.each(['You have to give up the third rack.', 'The older model used to have a third rack.', 'Step up a class for a third rack.'])('settles nothing: %s', (text) => expect(say([p(text)], rack)).toBeNull());
});

describe('a figure of something else under a name like it', () => {
  const weight: NeedWords = { id: 'weight', label: 'Weight', kind: 'number', unit: 'kg', better: 'low', words: ['weight'] };
  it.each<[string, ArticleBlock, NeedWords]>([
    ['what it can carry', table([['Weight capacity', '136 kg']]), weight],
    ['its heaviest user', table([['Maximum user weight', '120 kg']]), weight],
    ['the parcel', list('Shipping weight: 14 kg'), weight],
    ['the time to charge it', table([['Battery charge time', '3 hours']]), { ...battery, words: ['battery life', 'battery'] }],
    ['the case', table([['Battery life (case)', '24 hours']]), battery],
    ['the case, in a sentence', p('The charging case has a battery life of 24 hours.'), battery],
    ['what it holds, in a sentence', p('The maximum weight is 120 kg.'), weight]
  ])('%s', (_, block, need) => expect(say([block], need)).toBeNull());
  it('reads its own figure beside such a line', () => {
    expect(say([table([['Weight capacity', '136 kg'], ['Weight', '9 kg']])], weight)).toMatchObject({ value: 9 });
    expect(say([p('Battery life is 6 hours, or 24 hours with the case.')], battery)).toMatchObject({ value: 6 });
    expect(say([table([['Weight capacity', '136 kg']])], { ...weight, label: 'Weight capacity', words: ['weight capacity'] })).toMatchObject({ value: 136 });
  });
});

describe('a page that is made to be slow', () => {
  const many = 100_000;
  it.each<[string, string]>([['digits', '1'], ['digits and commas', '1,'], ['digits and dots', '1.'], ['spaces', ' '], ['dots', '.'], ['lines', '\n'], ['its own words', 'noise level '], ['numbers with a unit', '44 dB '], ['ranges', '4-'], ['quotes', '’s ']])('%s', (_, piece) => {
    const long = `Noise level ${piece.repeat(Math.ceil(many / piece.length))} dB`;
    const started = performance.now();
    const blocks = [h(long), p(long), list(long, 'Pros'), list('Pros', long), table([[long, long], ['Noise level', long]], [long, long]), h('Pros'), p(`Pros: ${long}`)];
    for (const title of [`Acme D100 review ${long}`, 'Acme D100 review', long]) {
      const pg = page(title, blocks);
      for (const need of [noise, rack]) factsFrom([pg], NAME, [need], ['Acme D200']);
      namesIn([pg]);
    }
    expect(performance.now() - started).toBeLessThan(1_500);
  });
});

describe('a page about several products', () => {
  const guide = page('The best dishwashers', [
    p('Noise level: 60 dB is loud.'),
    h('Best overall: Acme D100'),
    list('Noise level: 42 dB'),
    h('Pros', 3),
    list('Very quiet', 'Dries plastic well'),
    h('Best budget: Acme D200'),
    list('Noise level: 50 dB')
  ]);
  it('reads only the part under its heading', () => {
    expect(factsFrom([guide], 'Acme D100', [noise], ['Acme D100', 'Acme D200']).specs[0]).toMatchObject({ value: 42 });
    expect(factsFrom([guide], 'Acme D200', [noise], ['Acme D100', 'Acme D200']).specs[0]).toMatchObject({ value: 50 });
    expect(factsFrom([guide], 'Acme D300', [noise], []).specs).toEqual([]);
  });
  it('takes the names from the headings', () => expect(namesIn([guide])).toEqual(['Acme D100', 'Acme D200']));
  it('reads its own column or row of a comparison table, never a neighbour’s', () => {
    const cols = page('Acme D100 vs Acme D200', [table([['Noise level', '42 dB', '50 dB']], ['', 'Acme D100', 'Acme D200'])]);
    const rows = page('Dishwashers compared', [table([['Acme D200', '50 dB'], ['Acme D100', '42 dB']], ['Model', 'Noise'])]);
    for (const pg of [cols, rows]) {
      expect(specOn(pg, partAbout(pg, 'Acme D100', ['Acme D200']), 'Acme D100', noise, 'test')).toMatchObject({ value: 42 });
      expect(specOn(pg, partAbout(pg, 'Acme D200', ['Acme D100']), 'Acme D200', noise, 'test')).toMatchObject({ value: 50 });
      expect(specOn(pg, partAbout(pg, 'Acme D300'), 'Acme D300', noise, 'test')).toBeNull();
    }
  });
});

describe('when pages disagree', () => {
  const spec = (value: number, from: 'maker' | 'test', site: string) => ({ need: 'noise', value, text: `${value} dB`, says: '', url: `https://${site}`, site, from });
  it('puts the maker first and tells the other figure', () => {
    expect(settle([spec(46, 'test', 'tests.example'), spec(42, 'maker', 'acme.example')])).toMatchObject({ value: 42, other: { text: '46 dB', site: 'tests.example' } });
    expect(settle([spec(42, 'test', 'a.example'), spec(42, 'maker', 'b.example')])).not.toHaveProperty('other');
    expect(settle([])).toBeNull();
  });
});

describe('what testers liked and disliked', () => {
  const quotes = (...b: ArticleBlock[]) => {
    const got = prosAndCons(page('Acme D100 review', b), b);
    return [got.liked.map((q) => q.text), got.disliked.map((q) => q.text)];
  };
  it.each([
    ['lists under headings', [h('Pros'), list('Very quiet'), h('Cons'), list('Slow cycle')]],
    ['short lines as headings', [p('What we like'), list('Very quiet'), p('What we don’t like'), list('Slow cycle')]],
    ['one line each', [p('Pros: Very quiet'), p('Cons: Slow cycle')]],
    ['lists that name themselves', [list('Pros', 'Very quiet'), list('Cons', 'Slow cycle')]],
    ['a table', [table([['Very quiet', 'Slow cycle']], ['Pros', 'Cons'])]]
  ])('%s', (_, blocks) => expect(quotes(...blocks)).toEqual([['Very quiet'], ['Slow cycle']]));

  it('takes nothing that is not under such a heading, and at most three', () => {
    expect(quotes(p('It is very quiet.'), list('Very quiet'))).toEqual([[], []]);
    expect(quotes(h('Pros'), h('Verdict'), list('Buy it'))).toEqual([[], []]);
    expect(quotes(h('Pros'), list('Quiet one', 'Quiet two', 'Quiet three', 'Quiet four'))[0]).toHaveLength(3);
  });
  it('does not quote a maker about its own product', () => {
    const own = page('Acme D100', [h('Pros'), list('The best ever made')], 'www.acme.example');
    expect(factsFrom([own], 'Acme D100', [], []).liked).toEqual([]);
  });
});

it('knows the maker’s own site from a test and from any page', () => {
  expect(pageKind('www.bosch-home.com', 'Bosch SHE53C85N', 'SHE53C85N dishwasher')).toBe('maker');
  expect(pageKind('tests.example', 'Bosch SHE53C85N', 'Bosch SHE53C85N review')).toBe('test');
  for (const [site, name] of [['appleinsider.com', 'Apple AirPods Pro'], ['www.canonrumors.com', 'Canon EOS R6'], ['sonyalpharumors.com', 'Sony A7 IV'], ['nintendolife.com', 'Nintendo Switch'], ['bosch.repairclinic.com', 'Bosch SHE53C85N']]) expect(pageKind(site, name, name)).toBe('page');
  for (const [site, name] of [['store.google.com', 'Google Pixel 8'], ['www.lg.com', 'LG C3'], ['www.bosch-home.co.uk', 'Bosch SHE53C85N'], ['brooksrunning.com', 'Brooks Ghost 16'], ['coolermaster.com', 'Cooler Master NR200']]) expect(pageKind(site, name, name)).toBe('maker');
  expect(pageKind('shop.example', 'Bosch SHE53C85N', 'Bosch SHE53C85N dishwasher')).toBe('page');
});

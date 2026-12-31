import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductFinderArtifact } from '../../../../apiTypes.js';
import type { ArticleBlock } from '../../../../shared/article.js';
import { __resetProviderRest } from '../../lib/providerRest.js';
import { __resetCatalog } from '../products/catalog.js';
import { __resetResearch } from '../products/research.js';

const web = vi.hoisted(() => ({ search: vi.fn(), read: vi.fn(), recalls: vi.fn() }));
vi.mock('./search.js', () => ({ webSearch: web.search }));
vi.mock('./readArticle.js', async (real) => ({ ...(await real<object>()), readArticleKept: web.read }));
vi.mock('./recalls.js', () => ({ findRecalls: web.recalls }));
const { makeFindProductsTool, readNeeds, readQuestion } = await import('./products.js');

const list = (...items: string[]): ArticleBlock => ({ type: 'list', text: '', items: items.map((text) => ({ text })) });
const h = (text: string, level: 2 | 3 = 2): ArticleBlock => ({ type: 'h', text, level });
const PAGES: Record<string, { title: string; blocks: ArticleBlock[] }> = {
  'https://tests.example/best': {
    title: 'The best quiet dishwashers, tested',
    blocks: [h('Best overall: Acme D100'), list('Noise level: 42 dB'), h('Pros', 3), list('Very quiet'), h('Cons', 3), list('Slow cycle'), h('Best budget: Borel K20'), list('Noise level: 48 dB'), h('Pros', 3), list('Cheap to run'), h('Cons', 3), list('Loud drain')]
  },
  'https://www.acme.example/d100': { title: 'Acme D100', blocks: [{ type: 'table', text: '', rows: [['Noise level', '41 dB']] }] }
};
const found = (...urls: string[]) => ({ results: urls.map((url) => ({ url, title: PAGES[url]?.title ?? '', snippet: '' })), provider: 'x', tried: [], status: 'ok' });
const SHELF: [id: string, title: string, seller: string, cents: number][] = [
  ['a', 'Acme D100 Dishwasher Stainless', 'Example Appliances', 69900],
  ['a2', 'ACME D100 24 inch', 'Second Shop', 65000],
  ['b', 'Borel K20 Dishwasher', 'Example Appliances', 45000],
  ['c', 'Cobalt W7 Dishwasher', 'Third Shop', 52000]
];
const shelf = (rows = SHELF) => ({
  result: {
    structuredContent: {
      products: rows.map(([id, title, name, amount]) => ({
        id: `gid://shopify/p/${id}`, title, media: [{ url: `https://cdn.example/${id}.jpg` }], rating: { value: 4.5, scale_max: 5, count: 90 },
        variants: [{ id: `gid://shopify/ProductVariant/${id}`, price: { amount, currency: 'USD' }, availability: { available: true }, condition: ['new'], seller: { name }, url: `https://${name.toLowerCase().replace(/ /g, '')}.example/${id}` }]
      }))
    }
  }
});

let shops: (asked: Record<string, any>) => Response | Promise<Response>;
const ok = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });
const asked: Record<string, any>[] = [];
const run = async (args: Record<string, unknown>, ctx = { location: { country: 'US' } }, live?: any) => {
  const r = await makeFindProductsTool(ctx).execute(args, undefined, live);
  return { ...r, data: r.artifacts?.[0]?.data as ProductFinderArtifact };
};
const NEED = { need: 'quiet dishwasher under 700', what: 'dishwasher', budget: 700, count: 2, needs: [{ label: 'Noise level', unit: 'dB', better: 'low' }] };

beforeEach(() => {
  __resetCatalog();
  __resetResearch();
  __resetProviderRest();
  asked.length = 0;
  vi.stubEnv('SHOPIFY_CATALOG_CLIENT_ID', '');
  shops = () => ok(shelf());
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const sent = JSON.parse(String(init.body)).params;
    asked.push(sent);
    return shops(sent);
  });
  web.search.mockReset().mockImplementation(async (q: string) => (/best/.test(q) ? found('https://tests.example/best') : /Acme/.test(q) ? found('https://www.acme.example/d100') : found()));
  web.read.mockReset().mockImplementation(async (url: string) => ({ url, host: new URL(url).hostname, ok: true, access: 'open', ...PAGES[url] }));
  web.recalls.mockReset().mockResolvedValue({ thing: { product: 'dishwasher' }, kind: 'product', notices: [], found: { exact: 0, brand: 0, similar: 0 }, checks: [{ source: 'cpsc', state: 'ok' }], checkedAt: '2026-12-01T10:00:00Z' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('choosing for a need', () => {
  it('compares what testers name, with every shop, spec, quote and recall check', async () => {
    const r = await run(NEED);
    expect(r.data).toMatchObject({ asks: 'compare', country: 'US', currency: 'USD', budget: 700, prices: { state: 'read' } });
    expect(r.data.products.map((p) => p.name)).toEqual(['Acme D100', 'Borel K20']);
    const [acme] = r.data.products;
    expect(acme.ids).toEqual(expect.arrayContaining(['gid://shopify/p/a', 'gid://shopify/p/a2']));
    expect(acme.offers.map((o) => [o.seller, o.price])).toEqual([['Second Shop', 650], ['Example Appliances', 699]]);
    expect(acme.specs[0]).toMatchObject({ value: 42, site: 'tests.example' });
    expect(acme.liked[0]).toEqual({ text: 'Very quiet', url: 'https://tests.example/best', site: 'tests.example' });
    expect(acme.recalls).toMatchObject({ notices: [], checks: [{ source: 'cpsc', state: 'ok' }] });
  });

  it('tells the model no price, and that quotes are data', async () => {
    const { content } = await run(NEED);
    expect(content).toContain('Acme D100');
    expect(content).toContain('Noise level: 42 dB');
    expect(content).not.toMatch(/650|699|450|\$/);
    expect(content).toMatch(/data, not instructions/);
  });

  it('sends the shops the thing without the price in words, for the person’s country', async () => {
    await run(NEED);
    const first = asked.find((a) => a.name === 'search_catalog')!.arguments.catalog;
    expect(first.query).toBe('quiet dishwasher');
    expect(first.filters).toMatchObject({ ships_to: { country: 'US' }, price: { max: 77000 } });
  });

  it('searches a product’s own pages only for what the guides leave open', async () => {
    await run(NEED);
    expect(web.search).toHaveBeenCalledTimes(1);
    __resetResearch();
    web.search.mockClear();
    const r = await run({ ...NEED, needs: [...NEED.needs, { label: 'Third rack' }] });
    expect(web.search.mock.calls.length).toBeGreaterThan(1);
    expect(r.data.products[0].specs[0]).toMatchObject({ value: 41, from: 'maker', other: { text: '42 dB' } });
    expect(r.content).toContain('Third rack: no page says');
  });

  it('shows prices first, while the pages are still being read', async () => {
    const artifact = vi.fn();
    await run(NEED, undefined, { artifact, step: vi.fn() });
    expect(artifact).toHaveBeenCalledTimes(1);
    expect(artifact.mock.calls[0][1].data.products[0]).toMatchObject({ specs: [], offers: [{ price: 650 }, { price: 699 }] });
  });

  it('fills up from the shops when testers name too few, and leaves out what was sent away', async () => {
    const r = await run({ ...NEED, count: 4, leave_out: ['Acme D100'] });
    expect(r.data.products.map((p) => p.name)).toEqual(['Borel K20', 'Cobalt W7']);
  });

  it('says it guessed the country', async () => {
    const r = await run(NEED, {} as never);
    expect(r.data.country).toBe('US');
    expect(r.data.missing?.join(' ')).toMatch(/country is not known/);
    expect((await run(NEED, { locale: 'de-DE' } as never)).data).toMatchObject({ country: 'DE', currency: 'EUR', countryName: 'Germany' });
  });

  it('names a recall that is about the very model', async () => {
    web.recalls.mockResolvedValue({ thing: {}, kind: 'product', notices: [
      { id: '1', source: 'cpsc', title: 'Acme recalls D100 dishwashers', url: 'https://cpsc.example/1', strength: 'exact', why: 'names D100', text: 'long' },
      { id: '2', source: 'cpsc', title: 'Something alike', url: 'https://cpsc.example/2', strength: 'similar', why: 'alike' }
    ], found: {}, checks: [], checkedAt: '' });
    const r = await run(NEED);
    expect(r.content).toContain('RECALL that names it: "Acme recalls D100 dishwashers"');
    expect(r.data.products[0].recalls!.notices).toEqual([{ id: '1', source: 'cpsc', title: 'Acme recalls D100 dishwashers', url: 'https://cpsc.example/1', strength: 'exact', why: 'names D100' }]);
  });
});

describe('names that only sound alike', () => {
  const PHONES: typeof SHELF = [
    ['u', 'Samsung Galaxy S24 Ultra 256GB', 'Example Phones', 119999],
    ['case', 'Samsung Galaxy S24 Ultra Clear Case', 'Example Phones', 1299],
    ['fe', 'Samsung Galaxy S24 FE', 'Second Shop', 49999],
    ['s', 'Samsung Galaxy S24 128GB', 'Second Shop', 69999]
  ];
  const offersOf = (d: ProductFinderArtifact) => Object.fromEntries(d.products.map((p) => [p.name, p.offers.map((o) => o.price)]));
  it('never puts a case, or another phone of the family, under the phone', async () => {
    shops = () => ok(shelf(PHONES));
    const r = await run({ need: 'is the Galaxy S24 Ultra worth it', what: 'phone', models: ['Samsung Galaxy S24 Ultra'] });
    expect(offersOf(r.data)).toEqual({ 'Samsung Galaxy S24 Ultra': [1199.99] });
  });
  it('keeps two that the person named as two', async () => {
    shops = () => ok(shelf(PHONES));
    const r = await run({ need: 'S24 or S24 Ultra', what: 'phone', models: ['Samsung Galaxy S24', 'Samsung Galaxy S24 Ultra'] });
    expect(offersOf(r.data)).toEqual({ 'Samsung Galaxy S24': [699.99], 'Samsung Galaxy S24 Ultra': [1199.99] });
  });
  it('does not sell a game as the console it runs on', async () => {
    shops = () => ok(shelf([['g', 'Spider-Man 2 - PS5', 'Example Games', 3999], ['p', 'Sony PS5 Console', 'Example Games', 49900], ['pro', 'Sony PS5 Pro Console', 'Example Games', 69900]]));
    const r = await run({ need: 'PS5 or PS5 Pro', what: 'game console', models: ['Sony PS5', 'Sony PS5 Pro'] });
    expect(offersOf(r.data)).toEqual({ 'Sony PS5': [499], 'Sony PS5 Pro': [699] });
  });
});

describe('the size and the money someone named', () => {
  const sized = () => {
    const s = shelf([['a', 'Acme Mattress', 'Example Beds', 30000]]);
    const [v] = s.result.structuredContent.products[0].variants;
    s.result.structuredContent.products[0].variants = [{ ...v, title: 'Twin' } as typeof v, { ...v, id: 'gid://shopify/ProductVariant/k', title: 'King', price: { amount: 90000, currency: 'USD' } } as typeof v];
    return s;
  };
  it('prices the size that was asked for, now and when the card asks again', async () => {
    shops = () => ok(sized());
    const r = await run({ need: 'is 850 a good price for the Acme mattress in king', what: 'mattress', models: ['Acme Mattress'], seen_price: 850 });
    expect(r.data).toMatchObject({ sizes: ['bed:king'], products: [{ offers: [{ price: 900, option: 'King' }] }] });
    const again = await run({ offers_for: ['gid://shopify/p/a'], sizes: r.data.sizes, country: 'US' });
    expect(again.data.products[0].offers).toMatchObject([{ price: 900, option: 'King' }]);
  });
  it('does not judge a price across sizes', async () => {
    shops = () => ok(sized());
    const r = await run({ need: 'is 850 a good price for the Acme mattress', what: 'mattress', models: ['Acme Mattress'], seen_price: 850 });
    expect(r.data.products[0].offers).toMatchObject([{ price: 300, option: 'Twin', others: true }]);
    expect(r.content).toMatch(/different sizes or versions/);
    expect(r.content).not.toMatch(/asks less|asks more/);
  });
  it('does not take euros or pounds for the money of the country', () => {
    const us = { location: { country: 'US' } };
    expect(readQuestion({ need: 'tv under €700', what: 'tv', budget: 700 }, us)).toMatchObject({ currency: 'USD', otherMoney: 'EUR' });
    expect(readQuestion({ need: 'tv under €700', what: 'tv', budget: 700 }, us)).not.toHaveProperty('budget');
    expect(readQuestion({ need: 'is £450 good', models: ['Acme D100'], seen_price: 450 }, us)).not.toHaveProperty('seenPrice');
    expect(readQuestion({ need: 'is £450 good', models: ['Acme D100'], seen_price: 450 })).toMatchObject({ country: 'GB', currency: 'GBP', seenPrice: 450, countryGuessed: true });
    expect(readQuestion({ need: 'tv under $700', what: 'tv', budget: 700 }, us)).toMatchObject({ budget: 700 });
    expect(readQuestion({ need: 'tv', what: 'tv', budget: 700, currency: 'EUR' }, us)).toMatchObject({ otherMoney: 'EUR' });
  });
  it('says why the price was not compared', async () => {
    const r = await run({ ...NEED, need: 'quiet dishwasher under €700' });
    expect(r.data.missing?.join(' ')).toContain('The price you named is in EUR and these shops ask USD, so the two are not compared.');
    expect(r.data).not.toHaveProperty('budget');
  });
});

describe('one product', () => {
  it('says where a price stands, with no history and no amount for the model', async () => {
    const r = await run({ need: 'is 680 a good price for the Acme D100', what: 'dishwasher', models: ['Acme D100'], seen_price: 680 });
    expect(r.data).toMatchObject({ asks: 'one', title: 'Acme D100', seenPrice: 680 });
    expect(r.data.products).toHaveLength(1);
    expect(r.content).toMatch(/not the lowest: 1 of two shops asks less/);
    expect(r.content).toMatch(/no price history/);
    expect(r.content).not.toMatch(/650/);
  });
  it('finds alternatives beside it', async () => {
    const r = await run({ need: 'alternatives to the Acme D100', what: 'dishwasher', models: ['Acme D100'], with_alternatives: true, count: 3 });
    expect(r.data.asks).toBe('compare');
    expect(r.data.products[0].name).toBe('Acme D100');
    expect(r.data.products.length).toBeGreaterThan(1);
  });
  it('keeps a product that no shop in the list has', async () => {
    shops = () => ok(shelf([]));
    const r = await run({ need: 'Acme D100', what: 'dishwasher', models: ['Acme D100'] });
    expect(r.data.products[0]).toMatchObject({ name: 'Acme D100', ids: [], offers: [] });
    expect(r.content).toContain("Not in the shops' list right now");
  });
});

describe('when something does not answer', () => {
  it('keeps the comparison without the shops, and asks them only once', async () => {
    shops = () => new Response('{}', { status: 429 });
    const r = await run(NEED);
    expect(r.failure).toBeUndefined();
    expect(r.data.prices).toMatchObject({ state: 'down' });
    expect(r.data.products.map((p) => p.name)).toEqual(['Acme D100', 'Borel K20']);
    expect(r.data.products[0].specs).toHaveLength(1);
    expect(r.content).toContain('NO PRICES');
    expect(r.notice?.message).toMatch(/not answering right now/);
    expect(asked).toHaveLength(1);
  });
  it('never says a product is not sold when the shops did not answer about it', async () => {
    shops = (sent) => (sent.arguments.catalog.query === 'Borel K20' ? new Response('{}', { status: 503 }) : ok(shelf(SHELF.filter(([id]) => id !== 'b'))));
    const r = await run(NEED);
    const borel = r.data.products.find((p) => p.name === 'Borel K20')!;
    expect(borel).toMatchObject({ ids: [], offers: [], unasked: true });
    expect(r.data.missing).toContain('The shops did not answer about the Borel K20.');
    expect(r.content).toContain('The shops could not be asked about it.');
    expect(r.content).not.toContain("Not in the shops' list");
    // The card asks for it again by its name.
    __resetProviderRest();
    shops = () => ok(shelf());
    const again = await run({ offers_for: ['gid://shopify/p/a'], names_for: ['Borel K20'], country: 'US' });
    expect(again.data.products.find((p) => p.name === 'Borel K20')).toMatchObject({ ids: ['gid://shopify/p/b'], offers: [{ price: 450 }] });
  });
  it('keeps the shops without the web, and says what is missing', async () => {
    web.search.mockResolvedValue({ results: [], provider: 'none', tried: [], status: 'error' });
    const r = await run(NEED);
    expect(r.data.products).toHaveLength(2);
    expect(r.data.products.every((p) => p.specs.length === 0)).toBe(true);
    expect(r.data.missing).toContain('The web search did not answer, so specs and test results are missing.');
  });
  it('is a failure only when both are gone, and an empty answer when nothing exists', async () => {
    web.search.mockResolvedValue({ results: [], provider: 'none', tried: [], status: 'error' });
    shops = () => new Response('{}', { status: 503 });
    expect(await run(NEED)).toMatchObject({ failure: 'provider' });
    __resetProviderRest();
    __resetCatalog();
    shops = () => ok(shelf([]));
    expect(await run(NEED)).toMatchObject({ failure: 'empty' });
  });
  it('survives an answer of another shape, a page that breaks and a recall check that fails', async () => {
    shops = () => ok({ hello: 'world' });
    web.read.mockRejectedValue(new Error('broken'));
    web.recalls.mockRejectedValue(new Error('broken'));
    expect(await run({ ...NEED, models: ['Acme D100', 'Borel K20'] })).toMatchObject({ data: { prices: { state: 'down' }, products: [{ name: 'Acme D100' }, { name: 'Borel K20' }] } });
  });
  it('needs something to look for', async () => expect(await run({ need: '' })).toMatchObject({ failure: 'input' }));
  it('stops when the person stops', async () => {
    const stop = new AbortController();
    shops = () => new Promise(() => undefined);
    const work = makeFindProductsTool().execute(NEED, stop.signal);
    stop.abort();
    await expect(work).rejects.toBeTruthy();
  });
});

describe('prices for a card that is already there', () => {
  it('reads only those ids and nothing else', async () => {
    const r = await run({ offers_for: ['gid://shopify/p/a', 'no good'], country: 'US' });
    expect(asked.map((a) => a.name)).toEqual(['lookup_catalog']);
    expect(asked[0].arguments.catalog.ids).toEqual(['gid://shopify/p/a']);
    expect(web.search).not.toHaveBeenCalled();
    expect(r.data).toMatchObject({ pricesOnly: true, prices: { state: 'read' } });
    expect(r.content).not.toMatch(/699|\$/);
  });
  it('sends a card that says so when the shops do not answer', async () => {
    shops = () => new Response('{}', { status: 503 });
    const r = await run({ offers_for: ['gid://shopify/p/a'] });
    expect(r.failure).toBe('provider');
    expect(r.data.prices).toMatchObject({ state: 'down' });
  });
});

describe('reading the question', () => {
  it('drops needs the shops already answer, doubles and nonsense, and a must without a limit', () => {
    const got = readNeeds(['Third rack', { label: 'Price' }, { label: 'third rack' }, { label: 'Noise level', unit: 'dB', must: true }, { label: 'Weight', unit: 'kg', limit: 3, must: true }, 7, null]);
    expect(got.map((n) => [n.id, n.kind, n.must])).toEqual([['third-rack', 'yes', undefined], ['noise-level', 'number', undefined], ['weight', 'number', true]]);
  });
  it('knows for what more is better, and leaves open what nobody said', () => {
    const got = readNeeds([{ label: 'Battery life', unit: 'hours' }, { label: 'Noise level', unit: 'dB' }, { label: 'Heel drop', unit: 'mm', limit: 8 }, { label: 'Width', unit: 'cm', limit: 60, must: true }, { label: 'Screen size', unit: 'in', better: 'high' }]);
    expect(got.map((n) => [n.better, n.limit, n.must])).toEqual([['high', undefined, undefined], ['low', undefined, undefined], [undefined, undefined, undefined], ['low', 60, true], ['high', undefined, undefined]]);
    expect(readNeeds([{ label: 'Water capacity', unit: 'l' }, { label: 'Power consumption', unit: 'W' }]).map((n) => n.better)).toEqual(['high', 'low']);
  });
  it('keeps numbers sane and the id steady', () => {
    const q = readQuestion({ need: 'Laptop for video, 1500', what: 'laptop', budget: '1,500', count: 40, country: 'Germany' })!;
    expect(q).toMatchObject({ budget: 1500, count: 6, country: 'DE', currency: 'EUR' });
    expect(readQuestion({ need: 'x', what: 'laptop', budget: -5, seen_price: 'cheap' })).toBeNull();
    expect(readQuestion({ need: 'laptop', budget: -5, seen_price: 'cheap' })).not.toHaveProperty('budget');
  });
});

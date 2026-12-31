import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetCatalog, fromGroup, groupProducts, isCatalogId, lookUpCatalog, readCatalog, searchCatalog } from './catalog.js';
import { __resetProviderRest } from '../../lib/providerRest.js';

const money = (amount: number, currency = 'USD') => ({ amount, currency });
const variant = (id: string, over: Record<string, unknown> = {}) => ({
  id: `gid://shopify/ProductVariant/${id}`,
  title: 'Default Title',
  price: money(69900),
  availability: { available: true, status: 'in_stock' },
  condition: ['new'],
  seller: { name: 'Example Appliances', links: [] },
  url: `https://shop${id}.example/products/x`,
  ...over
});
const product = (id: string, title: string, variants: unknown[], over: Record<string, unknown> = {}) => ({
  id: `gid://shopify/p/${id}`,
  title,
  url: `https://shop.example/${id}`,
  media: [{ type: 'image', url: `https://cdn.example/${id}.jpg` }],
  rating: { value: 4.6, scale_max: 5, count: 210 },
  metadata: { tech_specs: ['30 dB'] },
  variants,
  ...over
});
const body = (products: unknown[]) => ({ jsonrpc: '2.0', id: 1, result: { structuredContent: { products, messages: [] } } });

describe('reading the shops’ list', () => {
  it('turns the smallest unit into money, whatever the money', () => {
    const [p] = readCatalog(body([product('a', 'Acme D100', [variant('1'), variant('2', { price: money(89000, 'JPY'), seller: { name: 'Tokyo Shop' } }), variant('3', { price: money(1500, 'KWD'), seller: { name: 'Gulf Shop' } })])]));
    expect(p.offers.map((o) => [o.price, o.currency])).toEqual(expect.arrayContaining([[699, 'USD'], [89000, 'JPY'], [1.5, 'KWD']]));
  });

  it('never carries what the list guessed about a product', () => {
    expect(JSON.stringify(readCatalog(body([product('a', 'Acme D100', [variant('1')])])))).not.toContain('30 dB');
  });

  it('keeps one offer a shop, the lowest that is in stock, and says when a shop is silent about stock', () => {
    const [p] = readCatalog(
      body([product('a', 'Acme D100', [variant('1', { price: money(50000), availability: { available: false } }), variant('2', { price: money(65000), list_price: money(80000) }), variant('3', { price: money(70000) }), variant('4', { seller: { name: 'Quiet Shop' }, availability: undefined })])])
    );
    expect(p.offers).toHaveLength(2);
    expect(p.offers[0]).toMatchObject({ seller: 'Example Appliances', price: 650, was: 800, inStock: true, condition: 'new' });
    expect(p.offers[1]).not.toHaveProperty('inStock');
  });

  it('keeps every version a shop has until the question is known, then takes the size asked for', () => {
    const mattress = readCatalog(body([product('a', 'Acme Mattress', [variant('1', { title: 'Twin', price: money(30000) }), variant('2', { title: 'King', price: money(90000) }), variant('3', { title: 'King', price: money(85000), seller: { name: 'Second Shop' } })])]));
    const offers = (sizes?: string[]) => fromGroup({ products: mattress }, sizes).offers.map((o) => [o.seller, o.price, o.option, o.others]);
    expect(offers(['bed:king'])).toEqual([['Second Shop', 850, 'King', undefined], ['Example Appliances', 900, 'King', undefined]]);
    expect(offers()).toEqual([['Example Appliances', 300, 'Twin', true], ['Second Shop', 850, 'King', undefined]]);
    expect(offers(['bed:queen'])).toEqual([]);
  });

  it('sets a price aside that is far below what the others ask', () => {
    const read = readCatalog(body([product('a', 'Acme D100', [variant('1')]), product('b', 'Acme D100', [variant('2', { price: money(1299), seller: { name: 'Parts Shop' } })])]));
    expect(fromGroup({ products: read }).offers.map((o) => o.price)).toEqual([699]);
  });

  it('reads one that is refurbished as used, whatever the shop ticked', () => {
    const [p] = readCatalog(body([product('a', 'Acme D100 (Renewed)', [variant('1')])]));
    expect(p.offers[0].condition).toBe('used');
  });

  it('leaves out an offer with no price, no money, no shop or no https link, and a product with no name', () => {
    const got = readCatalog(
      body([
        product('a', 'Acme D100', [
          variant('1', { price: undefined }),
          variant('2', { price: { amount: 100 } }),
          variant('3', { url: 'javascript:alert(1)', seller: { name: 'Odd Shop' } }),
          variant('4', { price: money(0) })
        ], { url: undefined }),
        product('b', '', [variant('1')])
      ])
    );
    expect(got).toHaveLength(1);
    expect(got[0].offers).toEqual([]);
    expect(got[0].photo).toBeUndefined();
  });

  it('reads used goods as used', () => {
    const [p] = readCatalog(body([product('a', 'Acme D100', [variant('1', { condition: ['secondhand'] }), variant('2', { condition: undefined, seller: { name: 'B' } })])]));
    expect(p.offers.map((o) => o.condition)).toEqual(['used', 'unknown']);
  });

  it('reads the same answer sent as text', () => {
    const text = JSON.stringify({ products: [product('a', 'Acme D100', [variant('1')])] });
    expect(readCatalog({ result: { content: [{ type: 'text', text }] } })).toHaveLength(1);
  });

  it.each([[{}], [null], [[]], [{ error: { code: -32000 } }], [{ result: { isError: true, content: [{ type: 'text', text: 'no' }] } }], [{ result: { structuredContent: { products: 'none' } } }]])('says it is no answer: %j', (b) => {
    expect(() => readCatalog(b)).toThrow();
  });
});

describe('one entry a product', () => {
  const read = (...p: unknown[]) => readCatalog(body(p));
  it('joins what shares a barcode, a model number or a name, with every shop under it', () => {
    const groups = groupProducts(
      read(
        product('a', 'Acme D100 Dishwasher, Stainless', [variant('1', { barcodes: ['0012345678905'] })]),
        product('b', 'Dishwasher by Acme 24 inch', [variant('2', { barcodes: [{ type: 'GTIN', value: '12345678905' }], seller: { name: 'Second Shop' }, price: money(60000) })]),
        product('c', 'ACME D100 (white)', [variant('3', { seller: { name: 'Third Shop' } })]),
        product('d', 'Acme D200 Dishwasher', [variant('4')])
      )
    );
    expect(groups.map((g) => g.ids.length)).toEqual([3, 1]);
    expect(fromGroup(groups[0]).offers.map((o) => o.seller)).toEqual(['Second Shop', 'Example Appliances', 'Third Shop']);
  });
  it('drops parts for the thing unless they were asked for', () => {
    const parts = read(product('a', 'Replacement rack for Acme D100', [variant('1')]));
    expect(groupProducts(parts, 'quiet dishwasher')).toEqual([]);
    expect(groupProducts(parts, 'replacement rack')).toHaveLength(1);
  });
});

describe('asking', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  let reply: (url: string) => Response;
  beforeEach(() => {
    __resetCatalog();
    __resetProviderRest();
    calls.length = 0;
    vi.stubEnv('SHOPIFY_CATALOG_CLIENT_ID', '');
    vi.stubEnv('SHOPIFY_CATALOG_CLIENT_SECRET', '');
    reply = () => answer(body([product('a', 'Acme D100', [variant('1')])]));
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return reply(String(url));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const ask = () => searchCatalog({ query: ' quiet  dishwasher ', country: 'US', currency: 'USD', max: 700 }, undefined, 3_000);

  it('works without a key, says who asks, and sends the price in the smallest unit', async () => {
    const got = await ask();
    expect(got.products).toHaveLength(1);
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.params.name).toBe('search_catalog');
    expect(sent.params.arguments.meta['ucp-agent'].profile).toMatch(/^https:\/\/.*ucp-agent\.json$/);
    expect(sent.params.arguments.catalog).toMatchObject({ query: 'quiet dishwasher', filters: { price: { max: 70000 }, ships_to: { country: 'US' }, condition: ['new'] } });
    expect(new Headers(calls[0].init.headers).get('authorization')).toBeNull();
  });

  it('asks once for the same question', async () => {
    await Promise.all([ask(), ask()]);
    await ask();
    expect(calls).toHaveLength(1);
  });

  it('gets a pass with a key, once, and still works when the pass is refused', async () => {
    vi.stubEnv('SHOPIFY_CATALOG_CLIENT_ID', 'test-id');
    vi.stubEnv('SHOPIFY_CATALOG_CLIENT_SECRET', 'test-secret');
    reply = (url) => (url.includes('access_token') ? answer({ access_token: 'pass-1', expires_in: 3600 }) : answer(body([])));
    await ask();
    await lookUpCatalog(['gid://shopify/p/a'], 'US', undefined, 3_000);
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['api.shopify.com', 'catalog.shopify.com', 'catalog.shopify.com']);
    expect(new Headers(calls[2].init.headers).get('authorization')).toBe('Bearer pass-1');
    __resetCatalog();
    reply = (url) => (url.includes('access_token') ? answer({}, 403) : answer(body([])));
    expect((await ask()).products).toEqual([]);
  });

  it('throws when it is down, slow, or sends something else, and does not keep that', async () => {
    reply = () => answer({ error: 'busy' }, 429);
    await expect(ask()).rejects.toThrow();
    __resetProviderRest();
    reply = () => new Response('<html>', { status: 200 });
    await expect(ask()).rejects.toThrow();
    __resetProviderRest();
    reply = () => answer(body([]));
    expect((await ask()).products).toEqual([]);
  });

  it('looks up only what is shaped like an id', async () => {
    expect(isCatalogId('gid://shopify/p/7f3kQ')).toBe(true);
    for (const bad of ['', 'a b', '"}', 'x'.repeat(200), 5, null]) expect(isCatalogId(bad)).toBe(false);
    await lookUpCatalog(['gid://shopify/p/a', 'not an id'], 'US', undefined, 3_000);
    expect(JSON.parse(String(calls[0].init.body)).params.arguments.catalog.ids).toEqual(['gid://shopify/p/a']);
  });
});

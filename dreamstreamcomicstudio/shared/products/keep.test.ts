import { describe, expect, it } from 'vitest';
import type { ProductFinderArtifact } from '../../apiTypes';
import { PRICE_KEEP_MS, pricesFresh, savedCard, savedTurns, withFreshPrices } from './keep';

const at = Date.parse('2026-12-01T10:00:00Z');
const card = (over: Partial<ProductFinderArtifact> = {}): ProductFinderArtifact => ({
  id: 'x', title: 'T', need: 'n', asks: 'compare', country: 'US', countryName: 'United States', currency: 'USD', needs: [], readAt: new Date(at).toISOString(),
  prices: { state: 'read', readAt: new Date(at).toISOString() },
  products: [
    {
      id: 'a', name: 'Acme D100', ids: ['gid://shopify/p/a', 'gid://shopify/p/b'], title: 'Acme D100 Dishwasher', photo: { src: 'https://cdn.example/a.jpg', site: 'S', url: 'https://s.example' }, rating: { value: 4, outOf: 5 },
      offers: [{ id: 'o', seller: 'S', url: 'https://s.example', price: 699, currency: 'USD', condition: 'new', inStock: true }],
      specs: [{ need: 'noise', value: 42, text: '42 dB', says: 'x', url: 'https://t.example', site: 't.example', from: 'test' }], liked: [], disliked: [], pages: []
    }
  ],
  ...over
});
const wrap = (data: ProductFinderArtifact) => ({ type: 'product_finder', data });

describe('how long a price may be shown', () => {
  it('is ten minutes from when the shops were asked', () => {
    const { prices } = card();
    expect(pricesFresh(prices, at + PRICE_KEEP_MS - 1)).toBe(true);
    expect(pricesFresh(prices, at + PRICE_KEEP_MS)).toBe(false);
  });
  it('trusts neither a broken time nor one far ahead, and lets an example stand', () => {
    expect(pricesFresh({ state: 'read', readAt: 'soon' }, at)).toBe(false);
    expect(pricesFresh({ state: 'read', readAt: new Date(at + 3_600_000).toISOString() }, at)).toBe(false);
    expect(pricesFresh({ state: 'read', readAt: new Date(0).toISOString(), example: true }, at)).toBe(true);
    expect(pricesFresh({ state: 'down', readAt: new Date(at).toISOString() }, at)).toBe(false);
  });
});

describe('what a saved copy holds', () => {
  it('keeps the ids and what the web said, and nothing the shops said', () => {
    const saved = savedCard(wrap(card()));
    const text = JSON.stringify(saved);
    expect(text).not.toMatch(/699|cdn\.example|Dishwasher|"rating"/);
    expect(saved.data.products[0]).toMatchObject({ name: 'Acme D100', ids: ['gid://shopify/p/a', 'gid://shopify/p/b'], offers: [] });
    expect(saved.data.products[0].specs).toHaveLength(1);
    expect(saved.data.prices.state).toBe('unkept');
  });
  it('hands back the same card when there is nothing to take out', () => {
    const saved = savedCard(wrap(card()));
    expect(savedCard(saved)).toBe(saved);
    const other = { type: 'weather', data: { products: [1] } };
    expect(savedCard(other)).toBe(other);
    const broken = { type: 'product_finder', data: null };
    expect(savedCard(broken)).toBe(broken);
  });
  it('goes through every answer and every earlier version of one, and leaves the rest alone', () => {
    const plain = { id: '1', artifacts: [{ type: 'weather', data: {} }] };
    const turns = [plain, { id: '2', artifacts: [wrap(card())], variants: [{ content: 'a', artifacts: [wrap(card())] }, { content: 'b' }] }, { id: '3' }];
    const saved = savedTurns(turns as never) as typeof turns;
    expect(JSON.stringify(saved)).not.toContain('699');
    expect(saved[0]).toBe(plain);
    expect(turns[1].artifacts![0].data).toHaveProperty('prices.state', 'read');
    const none = [plain, { id: '3' }];
    expect(savedTurns(none as never)).toBe(none);
  });
});

it('puts in what the shops say now about a product they had not answered for', () => {
  const [known] = card().products;
  const d = card({ products: [known, { ...known, id: 'k', name: 'Borel K20', ids: [], offers: [], unasked: true }] });
  const fresh = { ...card({ pricesOnly: true }), products: [{ ...known, id: 'k', name: 'Borel K20', ids: ['gid://shopify/p/k'], title: 'Borel K20 Dishwasher', offers: [{ ...known.offers[0], id: 'k', price: 450 }] }] };
  const got = withFreshPrices(d, fresh).products[1];
  expect(got).toMatchObject({ ids: ['gid://shopify/p/k'], title: 'Borel K20 Dishwasher', offers: [{ price: 450 }] });
  expect(got).not.toHaveProperty('unasked');
  expect(withFreshPrices(d, { ...fresh, products: [] }).products[1]).toHaveProperty('unasked', true);
});

it('puts fresh prices on the products a card shows, and leaves one without an answer in place', () => {
  const saved = savedCard(wrap(card())).data;
  const two = { ...saved, products: [...saved.products, { ...saved.products[0], id: 'z', ids: ['gid://shopify/p/z'] }] };
  const fresh = card({ pricesOnly: true });
  const one = { ...fresh.products[0], offers: [{ ...fresh.products[0].offers[0], id: 'o2', price: 650 }] };
  const got = withFreshPrices(two, { ...fresh, products: [{ ...fresh.products[0], ids: ['gid://shopify/p/a'] }, { ...one, ids: ['gid://shopify/p/b'] }] });
  expect(got.products[0].offers.map((o) => o.price)).toEqual([650, 699]);
  expect(got.products[0]).toMatchObject({ title: 'Acme D100 Dishwasher', specs: [{ value: 42 }] });
  expect(got.products[1].offers).toEqual([]);
  expect(got.prices.state).toBe('read');
  const down = withFreshPrices(card(), { ...fresh, products: [], prices: { state: 'down', readAt: '', why: 'busy' } });
  expect(down.products[0].offers).toHaveLength(1);
  expect(down.prices.state).toBe('down');
});

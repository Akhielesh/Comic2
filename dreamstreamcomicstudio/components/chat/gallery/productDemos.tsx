// Made-up products for the gallery: no real brand, shop, price, test or recall. The pictures are drawn here, and the
// prices are marked as an example, so they never go out of date and no shop is asked.
import React from 'react';
import type { ProductFinderArtifact, ProductItem, ProductNeed, ProductOffer, ProductRecalls, ProductSpec } from '../../../apiTypes';
import { ProductFinderCard } from '../artifacts/ProductFinderCard';

const at = new Date(Date.now() - 2 * 60_000).toISOString();

/** A dishwasher from the front, drawn with a soft light from the left. */
const dishwasher = (body: string, dark: string, o: { handle: 'bar' | 'pocket' | 'none'; panel: 'top' | 'hidden'; narrow?: boolean; feet?: boolean }): string => {
  const [x, w] = o.narrow ? [62, 116] : [38, 164];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2=".25"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient></defs>
<ellipse cx="120" cy="222" rx="${w / 2 + 8}" ry="5" fill="#000" opacity=".12"/>
<rect x="${x + 6}" y="200" width="${w - 12}" height="18" fill="${dark}"/>
<rect x="${x}" y="18" width="${w}" height="184" rx="5" fill="${body}"/><rect x="${x}" y="18" width="${w}" height="184" rx="5" fill="url(#g)"/>
${o.panel === 'top' ? `<rect x="${x}" y="18" width="${w}" height="26" rx="5" fill="${dark}"/><rect x="${x}" y="38" width="${w}" height="6" fill="${dark}"/><circle cx="${x + 16}" cy="31" r="3.5" fill="#dfe5ea"/><rect x="${x + w - 58}" y="26" width="30" height="10" rx="2" fill="#0b1418"/><path d="M${x + w - 52} 31h6m4 0h6" stroke="#9fd6e8" stroke-width="2"/><g fill="#dfe5ea"><circle cx="${x + w - 18}" cy="31" r="2"/><circle cx="${x + w - 10}" cy="31" r="2"/></g>` : `<path d="M${x} 32h${w}" stroke="#000" stroke-opacity=".18"/>`}
${o.handle === 'bar' ? `<rect x="${x + 18}" y="56" width="${w - 36}" height="7" rx="3.5" fill="#f4f6f7" stroke="#000" stroke-opacity=".22"/><path d="M${x + 26} 63v5M${x + w - 26} 63v5" stroke="#000" stroke-opacity=".35" stroke-width="4"/>` : o.handle === 'pocket' ? `<rect x="${x + w / 2 - 34}" y="50" width="68" height="13" rx="4" fill="#000" opacity=".28"/>` : ''}
${o.feet ? `<path d="M${x + 14} 218v6M${x + w - 14} 218v6" stroke="#2b3136" stroke-width="7"/>` : ''}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/\n/g, ''))}`;
};

const needs: ProductNeed[] = [
  { id: 'noise-level', label: 'Noise level', kind: 'number', unit: 'dB', better: 'low', limit: 46 },
  { id: 'third-rack', label: 'Third rack', kind: 'yes', must: true },
  { id: 'water', label: 'Water per cycle', kind: 'number', unit: 'gal', better: 'low' }
];

const spec = (need: string, value: number | boolean, from: ProductSpec['from'], more: Partial<ProductSpec> = {}): ProductSpec => {
  const unit = needs.find((n) => n.id === need)?.unit ?? '';
  const site = from === 'maker' ? 'maker.example' : 'tests.example';
  const text = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : `${value} ${unit}`;
  const says = typeof value === 'boolean' ? (value ? 'A third rack at the top holds flat cutlery.' : 'Two racks. There is no third rack.') : need === 'water' ? `Uses ${value} gallons on the normal cycle.` : `Sound level: ${value} dB on the normal cycle.`;
  return { need, value, text, says, url: `https://${site}/${need}`, site, from, ...more };
};

const offer = (id: string, seller: string, price: number, more: Partial<ProductOffer> = {}): ProductOffer => ({ id, seller, url: 'https://shop.example/', price, currency: 'USD', inStock: true, condition: 'new', ...more });

const checked = (notices: ProductRecalls['notices'] = []): ProductRecalls => ({ notices, checks: [{ source: 'cpsc', state: 'ok' }], checkedAt: at });

const item = (id: string, name: string, src: string, offers: ProductOffer[], more: Partial<ProductItem>): ProductItem => ({
  id, name, ids: [`sample-${id}`], title: `${name} built-in dishwasher`, photo: { src, site: offers[0]?.seller ?? 'Sample Kitchens', url: 'https://shop.example/' }, offers, specs: [], liked: [], disliked: [],
  pages: [{ url: 'https://tests.example/', title: 'Sample test', site: 'tests.example', kind: 'test' }, { url: 'https://maker.example/', title: 'Sample maker page', site: 'maker.example', kind: 'maker' }], recalls: checked(), ...more
});
const quote = (text: string, site = 'tests.example') => ({ text, site, url: `https://${site}/` });

const halvor = item('halvor-s5', 'Halvor S5', dishwasher('#c9ced2', '#3c444a', { handle: 'bar', panel: 'top' }), [
  offer('h1', 'Example Appliances', 649, { was: 729 }), offer('h2', 'Sample Kitchens', 679), offer('h3', 'Demo Home Store', 689, { inStock: undefined }), offer('h4', 'Placeholder Outlet', 699), offer('h5', 'Example Returns', 498, { condition: 'used' })
], {
  rating: { value: 4.6, outOf: 5, count: 812 },
  specs: [spec('noise-level', 42, 'maker', { other: { text: '44 dB', url: 'https://tests.example/noise', site: 'tests.example' } }), spec('third-rack', true, 'maker'), spec('water', 2.9, 'test')],
  liked: [quote('Quiet enough to run while you sleep in the next room.'), quote('The third rack slides out on real rails.', 'kitchen.example')],
  disliked: [quote('The normal cycle takes well over two hours.')]
});
const nimbo = item('nimbo-d40', 'Nimbo D40', dishwasher('#f3f4f4', '#d7dbdd', { handle: 'pocket', panel: 'top' }), [
  offer('n1', 'Sample Kitchens', 529), offer('n2', 'Example Appliances', 549), offer('n3', 'Demo Home Store', 559, { inStock: false })
], {
  rating: { value: 4.3, outOf: 5, count: 1964 },
  specs: [spec('noise-level', 46, 'test'), spec('third-rack', true, 'test'), spec('water', 3.4, 'maker')],
  liked: [quote('Cleaned baked-on egg without a rinse first.')],
  disliked: [quote('Plastic tubs come out wet.'), quote('The racks feel thin.', 'kitchen.example')]
});
const vestra = item('vestra-quiet-3', 'Vestra Quiet 3', dishwasher('#3a4147', '#23282c', { handle: 'none', panel: 'hidden' }), [
  offer('v1', 'Demo Home Store', 879), offer('v2', 'Sample Kitchens', 899)
], {
  rating: { value: 4.8, outOf: 5, count: 236 },
  specs: [spec('noise-level', 38, 'maker'), spec('third-rack', true, 'maker')],
  liked: [quote('The quietest machine in this test.')],
  disliked: [quote('You pay a lot for the last few decibels.')]
});
const corin = item('corin-600', 'Corin 600', dishwasher('#dfe2e4', '#50585e', { handle: 'bar', panel: 'top', feet: true }), [
  offer('c1', 'Placeholder Outlet', 419), offer('c2', 'Example Appliances', 439)
], {
  rating: { value: 4.1, outOf: 5, count: 3310 },
  specs: [spec('noise-level', 50, 'maker'), spec('third-rack', false, 'maker'), spec('water', 3.2, 'maker')],
  liked: [quote('A solid, simple machine for the money.')],
  recalls: checked([{ id: 'cpsc:sample', source: 'cpsc', title: 'Sample notice: door latch on some Corin machines', date: '2024-05', url: 'https://recalls.example/', strength: 'brand', why: 'same brand and kind of product' }])
});
const tamsin = item('tamsin-mini', 'Tamsin Slim 45', '', [offer('t1', 'Sample Kitchens', 579)], {
  photo: undefined, specs: [spec('noise-level', 44, 'maker')], pages: [{ url: 'https://maker.example/', title: 'Sample maker page', site: 'maker.example', kind: 'maker' }],
  recalls: { notices: [], checks: [{ source: 'cpsc', state: 'missed', why: 'no answer in time' }], checkedAt: at }
});

const compare: ProductFinderArtifact = {
  id: 'sample-dishwashers', title: 'Quiet dishwasher under $700', need: 'quiet dishwasher under 700', asks: 'compare', country: 'US', countryName: 'United States', currency: 'USD', budget: 700,
  needs, products: [halvor, nimbo, vestra, corin, tamsin], prices: { state: 'read', readAt: at, example: true }, readAt: at
};
const single: ProductFinderArtifact = {
  ...compare, id: 'sample-one', title: 'Halvor S5', need: 'is 720 a good price for the Halvor S5 dishwasher', asks: 'one', budget: undefined, seenPrice: 720, needs: needs.map((n) => ({ ...n, must: undefined, limit: undefined })), products: [halvor]
};
const noShops: ProductFinderArtifact = {
  ...compare, id: 'sample-no-shops', prices: { state: 'down', readAt: at, why: 'no answer in time' },
  products: [halvor, nimbo, vestra].map((p) => ({ ...p, ids: [], offers: [], title: undefined, photo: undefined, rating: undefined })),
  missing: ['Pages about the Vestra Quiet 3 did not all answer in time.']
};

export const PRODUCT_DEMOS: { title: string; type: string; category: 'World & media'; state?: true; node: React.ReactNode }[] = [
  { title: 'Product finder (slide the budget and what matters · the order moves · shops, tests and recalls for each)', type: 'product_finder', category: 'World & media', node: <ProductFinderCard data={compare} /> },
  { title: 'Product finder · one product (is this a good price)', type: 'product_finder', category: 'World & media', state: true, node: <ProductFinderCard data={single} /> },
  { title: 'Product finder · the shops did not answer', type: 'product_finder', category: 'World & media', state: true, node: <ProductFinderCard data={noShops} /> }
];
export const SAMPLE_PRODUCTS = { compare, single, noShops };

// @vitest-environment jsdom
// A shop's price may be kept for ten minutes (shared/products/keep.ts). Every place that saves a card for good is
// checked here with the real store behind it: chats, pinned cards on a board, and the board's own cache.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductFinderArtifact } from '../apiTypes';
import { createFakeIndexedDb } from '../tests/fakeIndexedDb';

vi.stubGlobal('indexedDB', createFakeIndexedDb());
afterAll(() => vi.unstubAllGlobals());

import { createEmptySession, getChatSession, saveChatSession } from './chatStorage';
import { PINNED_TILE, addTile, createDashboard } from './customDashboards';

const finder: ProductFinderArtifact = {
  id: 'sample', title: 'Kettle', need: 'a kettle', asks: 'compare', country: 'US', countryName: 'United States', currency: 'USD', needs: [], readAt: '2026-01-01T10:00:00Z',
  prices: { state: 'read', readAt: '2026-01-01T10:00:00Z' },
  products: [{
    id: 'a', name: 'Sample A', ids: ['gid://shopify/p/a'], title: 'Sample A by the shop', photo: { url: 'https://photos.example/a.jpg', site: 'Example Shop', page: 'https://shop.example/' } as never,
    rating: { value: 4.4, outOf: 5, count: 7 }, offers: [{ id: 'o', seller: 'Example Shop', url: 'https://shop.example/', price: 61.27, currency: 'USD', inStock: true, condition: 'new' }],
    specs: [{ need: 'x', value: 3, text: '3 min', says: 'Boils in 3 min', url: 'https://maker.example/', site: 'maker.example', from: 'maker' }], liked: [], disliked: [], pages: []
  }]
};
const card = { type: 'product_finder' as const, data: finder };
const clean = (text: string) => {
  expect(text).toContain('gid://shopify/p/a');
  expect(text).toContain('Boils in 3 min');
  for (const word of ['61.27', 'Example Shop', 'photos.example', '4.4']) expect(text, word).not.toContain(word);
};

beforeEach(() => window.localStorage.clear());

describe('what is saved holds no price from a shop', () => {
  it('a chat, with the earlier versions of an answer', async () => {
    const session = { ...createEmptySession(), title: 'Kettle', turns: [{ id: 't', role: 'assistant', content: 'Here they are.', artifacts: [card], variants: [{ content: 'Before', artifacts: [card] }] }] as never };
    await saveChatSession(session);
    clean(JSON.stringify(await getChatSession(session.id)));
    // The one on the screen keeps what it has.
    expect(finder.products[0].offers).toHaveLength(1);
  });
  it('a card pinned to a board', () => {
    const board = createDashboard('Kitchen');
    addTile(board.id, { tool: PINNED_TILE, args: {}, density: 'compact', snapshot: card });
    clean(JSON.stringify({ ...window.localStorage }));
  });
});

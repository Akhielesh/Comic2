import { beforeEach, describe, expect, it, vi } from 'vitest';

const asked = vi.hoisted(() => [] as ((price: number) => void)[]);
vi.mock('../../../services/chatApi', () => ({
  refreshArtifact: () => new Promise((resolve) => asked.push((price) => resolve({ artifacts: [{ type: 'stock_quote', data: { price } }], asOf: '2026-11-26T09:00:00.000Z' })))
}));

import { wipeTiles } from '../../../services/board/tileWipe';
import { tileStore } from './tileStore';

const tile = { tool: 'get_stock', args: { symbol: 'AAA' } };
const priceOf = (id: string) => (tileStore.get(id).artifact?.data as { price?: number } | undefined)?.price;

beforeEach(() => void (asked.length = 0));

describe('two tiles that ask the same', () => {
  it('share one request, but not with somebody who signed out while it ran', async () => {
    const first = tileStore.read('a', tile);
    const twin = tileStore.read('b', tile);
    expect(asked).toHaveLength(1);
    await wipeTiles();
    const next = tileStore.read('c', tile);
    expect(asked).toHaveLength(2);
    asked[0](1);
    await Promise.all([first, twin]);
    expect([priceOf('a'), priceOf('c')]).toEqual([undefined, undefined]);
    // The first one ending does not make a third request of a tile that joins the second.
    const joins = tileStore.read('d', tile);
    expect(asked).toHaveLength(2);
    asked[1](2);
    await Promise.all([next, joins]);
    expect([priceOf('c'), priceOf('d')]).toEqual([2, 2]);
  });
});

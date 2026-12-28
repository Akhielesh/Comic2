import { beforeEach, describe, expect, it } from 'vitest';
import { clearTileCache, peekTile, putTile } from './tileCache';

const stock = (symbol: string) => ({ tool: 'get_stock', args: { symbol } });
const card = (price: number, asOf = '2026-11-26T09:00:00.000Z') => ({ artifact: { type: 'stock_quote', data: { price } }, asOf });

beforeEach(async () => {
  window.localStorage.clear();
  await clearTileCache();
});

describe('saved cards', () => {
  it('gives a card back by what was asked, whatever tile asked it', () => {
    putTile(stock('AAA'), card(1));
    expect(peekTile(stock('AAA'))?.artifact.data).toEqual({ price: 1 });
    expect(peekTile(stock('BBB'))).toBeNull();
  });
  it('takes no room from saved boards', () => {
    putTile(stock('AAA'), card(1));
    expect(window.localStorage.length).toBe(0);
  });
});

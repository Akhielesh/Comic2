import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTileCache, peekTile, putTile } from './tileCache';
import { TILE_DB, tileEra } from './tileWipe';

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

describe('a wipe', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const label = { tool: 'drug_label', args: { drug: 'examplozine' } };

  it('takes every card off the device, and the page forgets them at once', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('indexedDB', {
      deleteDatabase: (name: string) => {
        deleted.push(name);
        const request: { onsuccess?: () => void } = {};
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
      open: () => ({})
    });
    putTile(label, card(1));
    const wiped = clearTileCache();
    expect(peekTile(label)).toBeNull();
    await wiped;
    expect(deleted).toEqual([TILE_DB]);
  });
  it('keeps no answer that was asked for before it', async () => {
    const asked = tileEra();
    await clearTileCache();
    putTile(label, card(1), asked);
    expect(peekTile(label)).toBeNull();
    putTile(label, card(2));
    expect(peekTile(label)?.artifact.data).toEqual({ price: 2 });
  });
});

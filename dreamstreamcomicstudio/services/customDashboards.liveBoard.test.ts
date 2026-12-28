import { beforeEach, describe, expect, it } from 'vitest';
import {
  autoSaveLiveBoard, consumePendingOpenDashboard, findDashboardByKey, getCachedTile, listDashboards, putCachedTile,
  removeDashboard, requestOpenDashboard, tileRefreshMs, updateTile, upsertLiveBoard, wasAutoSaved
} from './customDashboards';
import { tripCalendarRequest } from '../components/chat/artifacts/ItineraryCard';
import { latestThought } from '../components/chat/ChatMessageView';

const board = (over: Partial<Parameters<typeof upsertLiveBoard>[0]> = {}) => ({
  key: 'trip-lisbon',
  name: 'Trip · Lisbon',
  icon: '🧳',
  tiles: [
    { tool: 'get_weather', args: { location: 'Lisbon' }, label: 'Weather', density: 'detailed' as const },
    { tool: 'get_news', args: { query: 'Lisbon' }, label: 'News', density: 'compact' as const }
  ],
  ...over
});

beforeEach(() => window.localStorage.clear());

describe('AI live boards', () => {
  it('saves once, then updates the same board by key (keeping the user’s tile sizing)', () => {
    const first = upsertLiveBoard(board());
    expect(first.created).toBe(true);
    const weather = first.board.tiles[0];
    updateTile(first.board.id, weather.id, { colSpan: 3, heightPx: 420 });

    const second = upsertLiveBoard(board({ name: 'Trip · Lisbon (Dec)', tiles: [...board().tiles, { tool: 'get_flight_status', args: { flightNumber: 'TP202' }, density: 'compact' }] }));
    expect(second.created).toBe(false);
    expect(listDashboards()).toHaveLength(1);
    expect(second.board.name).toBe('Trip · Lisbon (Dec)');
    expect(second.board.tiles).toHaveLength(3);
    expect(second.board.tiles[0]).toMatchObject({ id: weather.id, colSpan: 3, heightPx: 420 });
  });

  it('never re-creates a board the user removed on this device', () => {
    const saved = autoSaveLiveBoard(board())!;
    expect(wasAutoSaved('trip-lisbon')).toBe(true);
    removeDashboard(saved.id);
    expect(autoSaveLiveBoard(board())).toBeNull();
    expect(findDashboardByKey('trip-lisbon')).toBeUndefined();
  });

  it('a NEW revision of the same board (re-pin with another tile) updates it; replays change nothing', () => {
    const v1 = board();
    const v2 = board({ tiles: [...board().tiles, { tool: 'get_stock', args: { symbol: 'NVDA' }, density: 'compact' }] });
    autoSaveLiveBoard(v1);
    expect(autoSaveLiveBoard(v2)?.tiles).toHaveLength(3);
    // Reopening the chat re-renders BOTH cards: the older revision must not overwrite the newer one.
    autoSaveLiveBoard(v1);
    autoSaveLiveBoard(v2);
    expect(findDashboardByKey('trip-lisbon')?.tiles).toHaveLength(3);
    expect(listDashboards()).toHaveLength(1);
  });

  it('after the user removes a board, a replay stays removed but a fresh revision is applied', () => {
    const saved = autoSaveLiveBoard(board())!;
    removeDashboard(saved.id);
    expect(autoSaveLiveBoard(board())).toBeNull();
    const fresh = autoSaveLiveBoard(board({ tiles: [{ tool: 'get_weather', args: { location: 'Porto' }, density: 'detailed' }] }));
    expect(fresh?.tiles[0].args).toEqual({ location: 'Porto' });
  });

  it('an "Open dashboard" request is remembered once', () => {
    requestOpenDashboard('dash_1');
    expect(consumePendingOpenDashboard()).toBe('dash_1');
    expect(consumePendingOpenDashboard()).toBeNull();
  });
});

describe('tile cadence and cache', () => {
  it('prices refresh fast, places slowly, unknown tools at a sane default', () => {
    expect(tileRefreshMs('get_stock')).toBe(60_000);
    expect(tileRefreshMs('get_weather')).toBeGreaterThan(tileRefreshMs('get_news'));
    expect(tileRefreshMs('find_places')).toBeGreaterThan(60 * 60_000);
    expect(tileRefreshMs('something_new')).toBe(10 * 60_000);
  });

  it('serves the cached card only for the tile’s current tool + args', () => {
    const tile = { id: 't1', tool: 'get_stock', args: { symbol: 'NVDA' } };
    putCachedTile(tile, { artifact: { type: 'stock_quote', data: { price: 1 } }, asOf: '2026-12-02T20:00:00Z' });
    expect(getCachedTile(tile)?.artifact.type).toBe('stock_quote');
    expect(getCachedTile({ ...tile, args: { symbol: 'AMD' } })).toBeNull();
  });
});

describe('trip → calendar request', () => {
  it('lists dated, timed moments: legs with times, check-ins, timed stops', () => {
    const text = tripCalendarRequest({
      title: 'Lisbon long weekend',
      destination: 'Lisbon, Portugal',
      days: [
        {
          date: '2026-12-20',
          stops: [
            { name: 'Fly', kind: 'flight', transport: { mode: 'flight', carrier: 'TAP', code: 'TP202', from: 'JFK', to: 'LIS', depart: '08:15', arrive: '19:40' } },
            { name: 'Hotel Avenida', kind: 'hotel', time: '21:00' },
            { name: 'Belém Tower', kind: 'sight', time: '10:00', durationMin: 90 },
            { name: 'Wander Alfama', kind: 'sight' }
          ]
        },
        { label: 'Someday', stops: [{ name: 'Undated thing', time: '09:00' }] }
      ]
    })!;
    expect(text).toContain('- 2026-12-20 08:15–19:40: Flight TAP TP202 JFK → LIS');
    expect(text).toContain('Check in — Hotel Avenida');
    expect(text).toContain('- 2026-12-20 10:00 for 90 min: Belém Tower');
    expect(text).not.toContain('Wander Alfama');
    expect(text).not.toContain('Undated thing');
  });

  it('a trip with no dates has nothing to put on a calendar', () => {
    expect(tripCalendarRequest({ title: 'X', days: [{ stops: [{ name: 'A', time: '09:00' }] }] })).toBeNull();
  });
});

describe('live thinking ticker', () => {
  it('shows the latest thought, cleaned and trimmed', () => {
    expect(latestThought('**Plan**\nCheck the weather\n\nThen compare flights  ')).toBe('Then compare flights');
    expect(latestThought('x'.repeat(200)).length).toBe(141);
    expect(latestThought(undefined)).toBe('');
  });
});

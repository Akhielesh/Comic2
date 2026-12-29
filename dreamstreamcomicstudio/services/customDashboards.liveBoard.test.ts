import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  autoSaveLiveBoard, consumePendingOpenDashboard, findDashboardByKey, getDashboard, isAsMade, listDashboards,
  removeDashboard, requestOpenDashboard, takeBackBoard, tileRefreshMs, updateDashboard, updateTile, upsertLiveBoard, wasAutoSaved
} from './customDashboards';
import { boardHistory, commitOps, undoChange } from './board/commit';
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

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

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

describe('the same board asked for again', () => {
  /** What planning a trip saves (tripLiveBoard in server/src/ai/tools/travel.ts), with two stops a day on its map. */
  const trip = (days: number): Parameters<typeof upsertLiveBoard>[0] => ({
    key: 'trip-lisbon',
    name: 'Trip · Lisbon',
    icon: '🧳',
    reason: 'Your Lisbon trip, kept live.',
    tiles: [
      { tool: 'get_weather', args: { location: 'Lisbon, Portugal' }, label: 'Lisbon weather', density: 'detailed' },
      { tool: 'show_map', args: { places: Array.from({ length: days * 2 }, (_, i) => `Stop ${i + 1}, Lisbon, Portugal`) }, label: 'Trip map', density: 'detailed' },
      { tool: 'get_news', args: { query: 'Lisbon' }, label: 'Lisbon news', density: 'compact' },
      { tool: 'find_places', args: { query: 'restaurants', near: 'Lisbon, Portugal' }, label: 'Eat · Lisbon', density: 'compact' }
    ]
  });
  const tiles = (id: string) => getDashboard(id)!.tiles;
  const what = ({ rev: _rev, editedAt: _at, ...rest }: NonNullable<ReturnType<typeof getDashboard>>) => rest;
  const saved = () => upsertLiveBoard(trip(2)).board;
  const mine = (id: string, label: string, by: 'you' | 'suggestion' = 'you') =>
    expect(commitOps(id, [{ op: 'add', tile: { id: label, tool: 'pinned_artifact', args: {}, label, density: 'compact', snapshot: { type: 'chart', data: { label } } } }], { by }).ok).toBe(true);

  it('keeps every tile a person chose, however it got there, and turns the map to the new stops where it is', () => {
    const { id } = saved();
    const map = tiles(id).find((t) => t.tool === 'show_map')!;
    commitOps(id, [{ op: 'size', tileId: map.id, size: 'xl' }, { op: 'section_add', id: 's1', title: 'Getting around', tileIds: [map.id] }, { op: 'move', tileId: map.id, toIndex: 0 }], { by: 'you' });
    mine(id, 'Mine');
    mine(id, 'Offered', 'suggestion');
    // Saved before tiles said whose they are.
    const board = getDashboard(id)!;
    window.localStorage.setItem('ds.dashboards.v2', JSON.stringify({ boards: [{ ...board, tiles: [...board.tiles, { id: 'plain', tool: 'get_stock', args: { symbol: 'GOLD' }, label: 'Unmarked', density: 'compact' }] }] }));
    const again = upsertLiveBoard(trip(3)).board;
    expect(again.tiles.map((t) => t.label)).toEqual(['Trip map', 'Lisbon weather', 'Lisbon news', 'Eat · Lisbon', 'Mine', 'Offered', 'Unmarked']);
    expect(again.tiles[0]).toMatchObject({ id: map.id, size: 'xl', sectionId: 's1', by: 'ai' });
    expect((again.tiles[0].args.places as string[])).toHaveLength(6);
    expect(again.tiles.map((t) => t.by)).toEqual(['ai', 'ai', 'ai', 'ai', 'you', 'suggestion', undefined]);
  });

  it('keeps a tile of the AI\'s that the person pointed somewhere else', () => {
    const { board } = upsertLiveBoard({ key: 'desk', name: 'Desk', tiles: [{ tool: 'get_stock', args: { symbol: 'NVDA' }, density: 'compact' }, { tool: 'get_stock', args: { symbol: 'AMD' }, density: 'compact' }] });
    commitOps(board.id, [{ op: 'update', tileId: board.tiles[1].id, args: { symbol: 'GOOG' } }], { by: 'you' });
    upsertLiveBoard({ key: 'desk', name: 'Desk', tiles: [{ tool: 'get_stock', args: { symbol: 'NVDA' }, density: 'compact' }, { tool: 'get_stock', args: { symbol: 'TSM' }, density: 'compact' }] });
    expect(tiles(board.id).map((t) => t.args.symbol)).toEqual(['NVDA', 'TSM', 'GOOG']);
  });

  it('keeps a name the person gave the board', () => {
    const { id } = saved();
    commitOps(id, [{ op: 'board', name: 'Lisbon with Ana', icon: '🌞' }], { by: 'you' });
    upsertLiveBoard(trip(3));
    expect(getDashboard(id)).toMatchObject({ name: 'Lisbon with Ana', icon: '🌞' });
  });

  it('goes into the board\'s history, and Undo puts back exactly what was there', () => {
    const { id } = saved();
    mine(id, 'Mine');
    commitOps(id, [{ op: 'section_add', id: 's1', title: 'My things', tileIds: ['Mine'] }, { op: 'move', tileId: 'Mine', toIndex: 0 }, { op: 'size', tileId: tiles(id)[1].id, size: 's' }], { by: 'you' });
    const before = getDashboard(id)!;
    const again = upsertLiveBoard({ ...trip(3), name: 'Trip: Lisbon!', reason: 'Another day.', tiles: [...trip(3).tiles.slice(1), { tool: 'get_flight_status', args: { flightNumber: 'TP202' }, label: 'Flight TP202', density: 'compact' }] });
    expect(again.created).toBe(false);
    expect(what(again.board)).not.toEqual(what(before));
    expect(boardHistory(id)[0]).toMatchObject({ id: again.entryId, by: 'ai' });
    expect(undoChange(id, again.entryId).ok).toBe(true);
    expect(what(getDashboard(id)!)).toEqual(what(before));
  });

  it('leaves no trace when it is the board that is here already', () => {
    const { id } = saved();
    const before = getDashboard(id)!;
    const again = upsertLiveBoard(trip(2));
    expect(again).toEqual({ board: before, created: false });
    expect(boardHistory(id)).toEqual([]);
  });

  it('changes nothing on a locked board, and says so', () => {
    const { id } = saved();
    updateDashboard(id, { locked: true });
    const before = getDashboard(id);
    expect(upsertLiveBoard(trip(3))).toMatchObject({ created: false, reason: 'locked' });
    autoSaveLiveBoard(trip(3));
    expect(getDashboard(id)).toEqual(before);
    // It was not taken as seen, so it still works once the board is unlocked.
    updateDashboard(id, { locked: false });
    expect((autoSaveLiveBoard(trip(3))!.tiles[1].args.places as string[])).toHaveLength(6);
  });

  it('says which tiles a full board had no room for', () => {
    const { board } = upsertLiveBoard({ key: 'desk', name: 'Desk', tiles: [{ tool: 'get_news', args: {}, label: 'News', density: 'compact' }] });
    for (let i = 0; i < 39; i += 1) mine(board.id, `Mine ${i}`);
    const again = upsertLiveBoard({ key: 'desk', name: 'Desk', tiles: [{ tool: 'get_news', args: {}, label: 'News', density: 'compact' }, { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVIDIA', density: 'compact' }] });
    expect(again.leftOut).toEqual(['NVIDIA']);
    expect(tiles(board.id)).toHaveLength(40);
  });

  it('says so when the browser refuses the save, for a new board and for one that is here', () => {
    const { id } = saved();
    const before = getDashboard(id);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(upsertLiveBoard(trip(3))).toMatchObject({ created: false, reason: 'storage' });
    expect(upsertLiveBoard(board({ key: 'new' }))).toMatchObject({ created: false, reason: 'storage' });
    expect(autoSaveLiveBoard(board({ key: 'new' }))).toBeNull();
    vi.restoreAllMocks();
    expect(getDashboard(id)).toEqual(before);
    expect(listDashboards()).toHaveLength(1);
  });

  it('takes a board back only while it is as it was made', () => {
    const made = saved();
    expect(isAsMade(made)).toBe(true);
    mine(made.id, 'Mine');
    expect(isAsMade(made)).toBe(false);
    expect(takeBackBoard(made)).toBe(false);
    undoChange(made.id);
    expect(takeBackBoard(made)).toBe(true);
    expect(takeBackBoard(made)).toBe(false);
    expect(listDashboards()).toEqual([]);
  });
});

describe('tile cadence', () => {
  it('prices refresh fast, places slowly, unknown tools at a sane default', () => {
    expect(tileRefreshMs('get_stock')).toBe(60_000);
    expect(tileRefreshMs('get_weather')).toBeGreaterThan(tileRefreshMs('get_news'));
    expect(tileRefreshMs('find_places')).toBeGreaterThan(60 * 60_000);
    expect(tileRefreshMs('something_new')).toBe(10 * 60_000);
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

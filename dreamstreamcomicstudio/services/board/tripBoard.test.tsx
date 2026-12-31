/** A researched trip kept as a board: saved once, planned again without losing the person's part, one Undo per step, the same on every device. */
import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../apiClient', () => import('./testCloud'));

import { sampleTripBoard } from '../../shared/trip/sample';
import type { TripBoardArtifact, TripBoardData } from '../../shared/trip/types';
import { researchOf } from '../../shared/board/data/tripBoard';
import type { DatasetOf, TripData } from '../../shared/board/data/types';
import { OPEN_DASHBOARD_EVENT, addTile, createDashboard, getDashboard, listDashboards, removeDashboard, removeTile, updateDashboard } from '../customDashboards';
import { __resetResumeForTests } from '../resume';
import { clearLocalOwner, setLocalOwner } from '../localOwner';
import { tripView } from '../../shared/trip/when';
import { boardHistory, undoChange } from './commit';
import { createDataset, getDataset, listDatasets, loadDatasets, patchDataset, resetDatasetsForTests, settleDatasets } from './datasets';
import { memoryStorage, type DatasetStorage } from './datasetStorage';
import { setBoardSessionUser } from './owner';
import { PUSH_DELAY_MS, __resetBoardSyncForTests, startBoardSync } from './sync';
import { resetCloud, storedFor } from './testCloud';
import { SETTLE_MS, openTripBoard, removeTripsOf, resetTripBoardForTests, saveArrivedTrip, savePicksToTrip, saveTripBoard, settleTripDates, tripBoardFor, tripIdsOn, tripTile, useTripBoard, useTripSave, type TripBoardState, type TripSaveState } from './tripBoard';

const trip = (over: (b: TripBoardData) => void = () => undefined): TripBoardArtifact => {
  const b = sampleTripBoard();
  over(b);
  return b;
};
const later = (over: (b: TripBoardData) => void = () => undefined) => trip((b) => { b.runId = 'run-2'; b.asOf = '2027-01-05T00:00:00.000Z'; b.stays[0].name = 'Found the second time'; over(b); });
const rows = (id: string) => (getDataset(id) as DatasetOf<'tripboard'>).data;
const save = async (b = trip()) => {
  const done = await saveTripBoard(b);
  return { ...done, id: done.datasetId!, on: done.board!.id };
};
const use = (id: string, on?: string) => renderHook(() => useTripBoard(id, on)).result as { current: TripBoardState };
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

let disk: DatasetStorage;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 2, 12) });
  window.localStorage.clear();
  window.sessionStorage.clear();
  setBoardSessionUser(null);
  resetCloud();
  disk = memoryStorage();
  resetDatasetsForTests(disk);
  resetTripBoardForTests();
});
afterEach(() => {
  cleanup();
  __resetBoardSyncForTests();
  __resetResumeForTests();
  vi.useRealTimers();
});

describe('saving a trip', () => {
  it('makes one board with one full-width tile, for someone who is not signed in too', async () => {
    const done = await save({ ...trip(), density: 'compact' });
    expect(done).toMatchObject({ status: 'saved', created: true });
    expect(done.unsaved).toBeUndefined();
    const board = getDashboard(done.on)!;
    expect(board).toMatchObject({ name: 'Lisbon and Porto', key: 'trip-sample-lisbon', purpose: { kind: 'trip', subject: 'Lisbon and Porto', source: 'ai' } });
    // Nobody chose dates, so nothing may count down to them.
    expect(board.purpose).not.toHaveProperty('start');
    expect(board.tiles).toHaveLength(1);
    expect(board.tiles[0]).toMatchObject({ tool: 'trip_board', datasetId: done.id, size: 'xl', density: 'detailed', label: 'Lisbon and Porto' });
    expect(rows(done.id).research[0].payload).not.toHaveProperty('density');
    expect(await disk.get(done.id)).toMatchObject({ kind: 'tripboard' });
    expect(tripBoardFor('sample-lisbon')).toMatchObject({ datasetId: done.id, board: { id: done.on } });
    expect(tripBoardFor('another')).toBeNull();
    expect(tripIdsOn(getDashboard(done.on)!)).toEqual(['sample-lisbon']);
    expect(tripIdsOn({ tiles: [] })).toEqual([]);
  });
  it('starts on the dates in the question when it had them', async () => {
    const done = await save(trip((b) => { b.brief.start = '2027-05-04'; }));
    expect(getDashboard(done.on)!.purpose).toMatchObject({ start: '2027-05-04', end: '2027-05-10' });
  });
  it('writes down no figure and no picture that a service only lends: the pick, its name and its link stay', async () => {
    const b = trip((x) => {
      x.sources.push({ key: 'lent', url: 'https://www.google.com/maps/dir/', title: 'Routes', site: 'google.com', snippet: 'Three hours and a bit', readAt: x.asOf, credit: 'Google Maps' });
      const leg = x.legs.find((l) => l.kind === 'between')!;
      leg.options[0] = { ...leg.options[0], src: ['lent'], minutes: 187, minutesBasis: 'live', runs: 'Every hour' };
      x.stays[0].image = { url: 'https://pics.example.org/lent.jpg', alt: 'x', credit: 'Photo: A Person, Google Maps', pageUrl: 'https://maps.example.org/' };
    });
    const { id } = await save(b);
    const written = JSON.stringify(await disk.get(id));
    expect(written).not.toMatch(/187|Every hour|Three hours and a bit|lent\.jpg/);
    const leg = rows(id).research[0].payload.legs.find((l) => l.kind === 'between')!;
    expect(leg.options[0]).toMatchObject({ key: b.legs.find((l) => l.kind === 'between')!.options[0].key, name: b.legs.find((l) => l.kind === 'between')!.options[0].name, lent: 'away' });
    expect(leg.options[0].links.length).toBeGreaterThan(0);
  });
  it('ignores work in progress, and changes nothing when it is told the same thing twice', async () => {
    const early = trip((b) => { b.status[3].state = 'working'; });
    expect((await saveTripBoard(early)).status).toBe('unfinished');
    expect([listDashboards(), listDatasets()]).toEqual([[], []]);
    const [one, two] = await Promise.all([saveTripBoard(trip()), saveTripBoard(trip())]);
    expect(two).toBe(one);
    const rev = getDataset(one.datasetId!)!.rev;
    expect(await saveTripBoard(trip())).toMatchObject({ status: 'kept', created: false });
    expect([listDashboards().length, listDatasets('tripboard').length, getDataset(one.datasetId!)!.rev]).toEqual([1, 1, rev]);
  });
  it('replaces the research and keeps the picks, what was put away, the notes, the dates and the other tiles', async () => {
    const { id, on } = await save();
    addTile(on, { tool: 'get_news', args: { query: 'Lisbon' }, density: 'detailed', by: 'ai' });
    const at = use(id, on);
    act(() => at.current.edits.pick!('sight-1'));
    act(() => at.current.edits.pick!('stay-1'));
    act(() => at.current.edits.hide!('food-2'));
    act(() => at.current.edits.note!('d2', 'Slow morning'));
    act(() => at.current.setWhen({ start: '2027-05-01', nights: 5 }));
    await pass(SETTLE_MS + 10);

    let again = await save(later((b) => { b.brief.title = 'Lisbon, Porto and Braga'; }));
    await pass(0);
    expect(again).toMatchObject({ status: 'saved', created: false, id, on });
    expect(rows(id).research.map((r) => r.id)).toEqual(['run-2']);
    expect(at.current.board!.stays[0].name).toBe('Found the second time');
    expect([[...at.current.edits.picked], [...at.current.edits.hidden], at.current.edits.notes, at.current.when]).toEqual([['sight-1'], ['food-2'], { d2: 'Slow morning' }, { start: '2027-05-01', nights: 5 }]);
    // The hotel is not in the new research: said, not moved onto the one that has its key now.
    expect(at.current.lost.picks.map((p) => p.title)).toEqual(['Sample guesthouse in Alfama']);
    expect(getDashboard(on)!.tiles.map((t) => t.tool)).toEqual(['trip_board', 'get_news']);
    expect(getDashboard(on)!.name).toBe('Lisbon, Porto and Braga');
    // The page says that name in large letters, so the head of the board does not say it again.
    expect(getDashboard(on)!.tiles[0].label).toBe('Lisbon, Porto and Braga');

    // Taken back, the first research is there again with everything on it.
    act(() => void expect(again.undo!()).toBe(true));
    await pass(0);
    expect([rows(id).research.map((r) => r.id), getDashboard(on)!.name, [...at.current.edits.picked]]).toEqual([['sample-run'], 'Lisbon and Porto', ['sight-1', 'stay-1']]);
    expect(getDashboard(on)!.tiles[0].label).toBe('Lisbon and Porto');

    // A name of the person's own is not replaced, and neither is newer research by an older answer.
    updateDashboard(on, { name: 'Our spring trip' });
    again = await save(later((b) => { b.brief.title = 'Something else'; }));
    expect(getDashboard(on)!.name).toBe('Our spring trip');
    expect(getDashboard(on)!.tiles[0].label).toBe('Something else');
    expect(await saveTripBoard(trip())).toMatchObject({ status: 'older', created: false });
    expect(researchOf(rows(id))!.runId).toBe('run-2');
  });
  it('lets go of dates the new window cannot hold', async () => {
    const { id, on } = await save();
    const at = use(id, on);
    act(() => at.current.setWhen({ start: '2027-03-05', nights: 5 }));
    await pass(SETTLE_MS + 10);
    await save(later((b) => { b.brief.windowFrom = '2027-06-01'; b.brief.start = '2027-06-10'; }));
    await pass(0);
    expect([at.current.when, at.current.dates]).toEqual([{ start: '2027-06-10', nights: 6 }, 'asked']);
    expect(getDashboard(on)!.purpose).toMatchObject({ start: '2027-06-10', end: '2027-06-16' });
  });
  it('writes nothing on a locked board, and says so', async () => {
    const { id, on } = await save();
    updateDashboard(on, { locked: true });
    expect((await saveTripBoard(later())).status).toBe('locked');
    expect(rows(id).research.map((r) => r.id)).toEqual(['sample-run']);
  });
  it('leaves nothing behind when the browser has no room, and says when a trip is kept in this tab only', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => { if (key.startsWith('ds.dashboards')) throw new Error('QuotaExceededError'); });
    expect(await saveTripBoard(trip())).toMatchObject({ status: 'storage', created: false });
    full.mockRestore();
    expect([listDashboards(), listDatasets('tripboard')]).toEqual([[], []]);
    resetDatasetsForTests({ ...memoryStorage(), put: async () => { throw new Error('no'); } });
    expect(await saveTripBoard(trip())).toMatchObject({ status: 'saved', unsaved: true });
  });
  it('fits a trip into what an account can hold by leaving out photos first, and refuses one that cannot fit', async () => {
    const told = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const image = { url: `https://example.com/${'p'.repeat(4000)}`, alt: 'A', credit: 'B', pageUrl: 'https://example.com' };
    const { id } = await save(trip((b) => { b.photos = Array.from({ length: 90 }, () => image); b.stays[0].image = image; }));
    const kept = rows(id).research[0].payload;
    expect(JSON.stringify(kept).length).toBeLessThanOrEqual(300_000);
    expect([kept.photos, kept.stays[0].image, kept.sources[0].snippet]).toEqual([[], image, sampleTripBoard().sources[0].snippet]);
    told.mockRestore();
    expect(await saveTripBoard(later((b) => { b.sights[0].why = 'w'.repeat(310_000); }))).toMatchObject({ status: 'too_big' });
    expect(researchOf(rows(id))!.runId).toBe('sample-run');
  });
  it('comes back when it was taken off its board or the board was removed, and leaves other tiles where they are', async () => {
    const { id, on } = await save();
    addTile(on, { tool: 'get_news', args: { query: 'Lisbon' }, density: 'detailed', by: 'ai' });
    removeTile(on, getDashboard(on)!.tiles[0].id);
    expect(await saveTripBoard(later())).toMatchObject({ status: 'saved', created: false });
    expect(getDashboard(on)!.tiles.map((t) => t.tool)).toEqual(['trip_board', 'get_news']);
    removeDashboard(on);
    const back = await save(later());
    expect(back).toMatchObject({ status: 'saved', created: true, id });
    expect(back.on).not.toBe(on);
  });
});

describe('taking a new trip back', () => {
  it('removes the board and its rows while nobody has touched them, and not after', async () => {
    const one = await save();
    expect(one.undo!()).toBe(true);
    expect([listDashboards(), listDatasets('tripboard')]).toEqual([[], []]);
    const two = await save();
    const at = use(two.id, two.on);
    act(() => at.current.edits.pick!('stay-1'));
    expect(two.undo!()).toBe(false);
    expect(listDashboards()).toHaveLength(1);
  });
  it('takes the rows with a removed board unless another board shows them, and Undo brings them back', async () => {
    const { id, on } = await save();
    const other = createDashboard('Us', undefined, [tripTile(id, 'Lisbon')]);
    removeTripsOf(getDashboard(on)!);
    expect(getDataset(id)).not.toBeNull();
    removeDashboard(other.id);
    const back = removeTripsOf(getDashboard(on)!);
    expect(getDataset(id)).toBeNull();
    back();
    expect(researchOf(rows(id))!.runId).toBe('sample-run');
  });
});

describe('the slider', () => {
  it('moves at once, writes once when it rests, and is one step back', async () => {
    const { id, on } = await save();
    const at = use(id, on);
    const copy = use(id, on);
    const rev = getDataset(id)!.rev;
    expect([at.current.dates, at.current.when!.start]).toEqual(['open', '2027-06-28']);
    for (const start of ['2027-05-01', '2027-05-02', '2027-05-03']) {
      act(() => at.current.setWhen({ start, nights: 6 }));
      await pass(SETTLE_MS - 100);
      expect(at.current.when!.start).toBe(start);
    }
    // The opened copy of the same trip follows the finger.
    expect(copy.current.when!.start).toBe('2027-05-03');
    expect(getDataset(id)!.rev).toBe(rev);
    await pass(SETTLE_MS);
    expect([getDataset(id)!.rev, rows(id).choices[0]]).toEqual([rev + 1, expect.objectContaining({ id: 'when', start: '2027-05-03', nights: 6 })]);
    expect(getDashboard(on)!.purpose).toEqual({ kind: 'trip', subject: 'Lisbon and Porto', start: '2027-05-03', end: '2027-05-09', source: 'you' });
    expect(boardHistory(on).map((e) => e.label)).toEqual(['Moved the dates']);
    act(() => void expect(undoChange(on).ok).toBe(true));
    expect([at.current.when!.start, at.current.dates, rows(id).choices]).toEqual(['2027-06-28', 'open', []]);
    expect(getDashboard(on)!.purpose).toEqual({ kind: 'trip', subject: 'Lisbon and Porto', source: 'ai' });
  });
  it('stays inside what was researched, and is written when the page goes away', async () => {
    const { id, on } = await save();
    const at = use(id, on);
    act(() => at.current.setWhen({ start: '2029-01-01', nights: 6 }));
    expect(at.current.when).toEqual({ start: '2027-10-25', nights: 6 });
    act(() => settleTripDates());
    expect(rows(id).choices[0]).toMatchObject({ start: '2027-10-25' });
    act(() => at.current.setWhen({ start: '2027-04-01', nights: 6 }));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(rows(id).choices[0]).toMatchObject({ start: '2027-04-01' });
  });
  it('keeps the dates it opened on when the person says so', async () => {
    const { id, on } = await save();
    const at = use(id, on);
    act(() => at.current.setWhen(at.current.when!));
    await pass(SETTLE_MS + 10);
    expect([at.current.dates, getDashboard(on)!.purpose?.start]).toEqual(['you', '2027-06-28']);
  });
  it('looks at other dates on a locked board without writing them down', async () => {
    const { id, on } = await save();
    updateDashboard(on, { locked: true });
    const at = use(id, on);
    expect([at.current.locked, at.current.edits.pick, at.current.edits.hide, at.current.edits.note]).toEqual([true, undefined, undefined, undefined]);
    act(() => at.current.setWhen({ start: '2027-05-01', nights: 6 }));
    await pass(SETTLE_MS * 3);
    expect([at.current.when!.start, at.current.dates, rows(id).choices]).toEqual(['2027-05-01', 'open', []]);
    act(() => updateDashboard(on, { locked: false }));
    await pass(0);
    expect([at.current.when!.start, typeof at.current.edits.pick]).toEqual(['2027-06-28', 'function']);
  });
  it('follows another tab, and so do the board\'s dates', async () => {
    vi.useRealTimers();
    const { id, on } = await save();
    const at = use(id, on);
    const now = getDataset(id)!;
    await disk.put({ ...now, rev: now.rev + 1, data: { ...rows(id), choices: [{ id: 'when', start: '2027-09-01', nights: 4 }] } } as typeof now);
    const tab = new BroadcastChannel('ds-board-data');
    tab.postMessage({ id });
    await vi.waitFor(() => expect(at.current.when).toEqual({ start: '2027-09-01', nights: 4 }));
    await vi.waitFor(() => expect(getDashboard(on)!.purpose).toMatchObject({ start: '2027-09-01', end: '2027-09-05' }));
    tab.close();
  });
});

describe('marks on the trip', () => {
  it('are one step each in the Undo of the board they were made on', async () => {
    const { id, on } = await save();
    const other = createDashboard('Us', undefined, [tripTile(id, 'Lisbon')]);
    const at = use(id, on);
    const there = use(id, other.id);
    act(() => at.current.edits.pick!('train'));
    act(() => there.current.edits.hide!('train'));
    expect([boardHistory(on).map((e) => e.label), boardHistory(other.id).map((e) => e.label)]).toEqual([['Picked Alfa Pendular'], ['Put away Alfa Pendular']]);
    expect([[...at.current.edits.picked], [...at.current.edits.hidden]]).toEqual([[], ['train']]);
    act(() => void undoChange(other.id));
    expect([[...at.current.edits.picked], [...at.current.edits.hidden]]).toEqual([['train'], []]);
    // Dates moved on the other board still reach the trip's own.
    act(() => there.current.setWhen({ start: '2027-04-10', nights: 6 }));
    await pass(SETTLE_MS + 10);
    expect(getDashboard(on)!.purpose).toMatchObject({ start: '2027-04-10' });
    expect(getDashboard(other.id)!.purpose).toBeUndefined();
  });
  it('knows a trip that is not here from one that waits for its maker to keep it', async () => {
    const { id, on } = await save();
    expect(use('gone', on).current).toMatchObject({ status: 'missing', board: null, when: null });
    act(() => setBoardSessionUser('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
    expect(use(id, on).current.status).toBe('waiting');
  });
});

describe('saving the picks to the person\'s own trip', () => {
  const own = () => listDatasets('trip')[0].data as TripData;
  it('makes the trip and its tiles once, says what it did, and takes all of it back in one step', async () => {
    const { id, on } = await save();
    const at = use(id, on);
    act(() => at.current.edits.pick!('train'));
    act(() => at.current.edits.pick!('stay-1'));
    let said = { ok: false, says: '' } as ReturnType<typeof savePicksToTrip>;
    act(() => { said = savePicksToTrip(id, on); });
    expect(said).toMatchObject({ ok: true, says: 'Saved to your trip: 4 to book, 5 plans and 3 cost estimates', undo: { boardId: on } });
    expect(own()).toMatchObject({ destination: 'Lisbon and Porto', start: '2027-06-28', end: '2027-07-04' });
    // Saving for the dates on the slider is choosing them.
    expect(getDashboard(on)!.purpose).toMatchObject({ start: '2027-06-28' });
    const tiles = getDashboard(on)!.tiles;
    expect(tiles.map((t) => [t.tool, t.view])).toEqual([['trip_board', undefined], ['my_trip', 'timeline'], ['my_trip', 'bookings'], ['my_trip', 'budget']]);
    const n = own().stops.length;
    act(() => { said = savePicksToTrip(id, on); });
    expect([said.says, own().stops.length, listDatasets('trip').length, getDashboard(on)!.tiles.length, said.undo]).toEqual(['Your trip already has all of this', n, 1, 4, undefined]);
    act(() => void undoChange(on));
    expect([listDatasets('trip'), getDashboard(on)!.tiles.length, rows(id).choices, [...at.current.edits.picked]]).toEqual([[], 1, [], ['train', 'stay-1']]);
  });
  it('writes into the trip the person already has there, and leaves another trip alone', async () => {
    await loadDatasets();
    const mine = createDataset('trip', { title: 'Porto' }).dataset;
    patchDataset<'trip'>(mine.id, (d) => ({ ...d, destination: 'Porto', start: '2027-06-27', end: '2027-07-05', stops: [{ id: 'x', date: '2027-06-28', title: 'TP 214', kind: 'flight', ref: 'AB12CD' }] }), 'Planned');
    const tokyo = createDataset('trip', { title: 'Tokyo' }).dataset;
    patchDataset<'trip'>(tokyo.id, (d) => ({ ...d, destination: 'Tokyo', start: '2027-06-27', end: '2027-07-05' }), 'Planned');
    const { id, on } = await save();
    const at = use(id, on);
    act(() => at.current.edits.pick!('fly-stop'));
    act(() => void savePicksToTrip(id, on));
    const porto = getDataset(mine.id)!.data as TripData;
    expect(porto.stops.filter((s) => s.kind === 'flight').map((s) => s.title)).toEqual(['TP 214', 'Porto to Chicago']);
    expect(porto.stops.length).toBeGreaterThan(3);
    expect((getDataset(tokyo.id)!.data as TripData).stops).toEqual([]);
    expect(listDatasets('trip')).toHaveLength(2);
  });
  it('does nothing on a locked board', async () => {
    const { id, on } = await save();
    updateDashboard(on, { locked: true });
    expect(savePicksToTrip(id, on)).toMatchObject({ ok: false });
    expect(listDatasets('trip')).toEqual([]);
  });
});

describe('what a chat card shows of it', () => {
  const card = (data: TripBoardArtifact) => {
    const seen = { current: null as unknown as TripSaveState };
    const Card = () => { seen.current = useTripSave(data); return null; };
    render(<Card />);
    return seen;
  };
  it('is saved by the answer that brought it, can be opened, and can be taken back', async () => {
    const data = trip();
    const seen = card(data);
    await act(async () => { await saveArrivedTrip(data); });
    // The end of the answer names it again.
    await act(async () => { await saveArrivedTrip(data); });
    expect(seen.current).toMatchObject({ status: 'saved', newer: false, datasetId: listDatasets('tripboard')[0].id });
    const opened = vi.fn();
    window.addEventListener(OPEN_DASHBOARD_EVENT, opened, { once: true });
    seen.current.open!();
    expect(opened).toHaveBeenCalledOnce();
    expect(openTripBoard('another')).toBe(false);
    act(() => void expect(seen.current.undo!()).toBe(true));
    expect(seen.current.status).toBe('offer');
    await act(async () => { seen.current.save!(); await vi.advanceTimersByTimeAsync(5); });
    expect(seen.current.status).toBe('saved');
  });
  it('only offers it when the chat is opened again, and says when the board has moved on', async () => {
    const old = trip();
    await act(async () => { await loadDatasets(); });
    const seen = card(old);
    expect(seen.current.status).toBe('offer');
    await act(async () => { await saveTripBoard(later()); });
    expect(seen.current).toMatchObject({ status: 'saved', newer: true });
    expect(seen.current.datasetId).toBeUndefined();
  });
  it('waits while helpers work, and says why nothing was kept', async () => {
    expect(card(trip((b) => { b.status[0].state = 'waiting'; })).current).toEqual({ status: 'making', newer: false });
    const first = await save();
    updateDashboard(first.on, { locked: true });
    const seen = card(later());
    await act(async () => { await saveArrivedTrip(later()); });
    expect(seen.current).toMatchObject({ status: 'problem', says: expect.stringContaining('locked') });
  });
});

describe('one device, two people taking turns', () => {
  const ANA = '11111111-1111-4111-8111-111111111111';
  const BO = '22222222-2222-4222-8222-222222222222';
  const turn = async (id: string) => {
    act(() => { setBoardSessionUser(null); clearLocalOwner(); });
    act(() => { setBoardSessionUser(id); setLocalOwner(id); });
    await pass(10);
  };
  it('shows the second one nothing of the trip, and the first one all of it a month later', async () => {
    await turn(ANA);
    const board = trip();
    const { id, on } = await save(board);
    const at = use(id, on);
    act(() => at.current.edits.pick!('stay-1'));
    act(() => at.current.edits.note!('d2', 'Slow morning'));
    act(() => at.current.setWhen({ start: '2027-05-01', nights: 5 }));
    await pass(SETTLE_MS + 10);
    const money = tripView(at.current.board!, at.current.when!).budget;
    // Still moving as she goes: a date somebody is only trying is not left behind for the next one.
    act(() => at.current.setWhen({ start: '2027-05-02', nights: 5 }));

    await turn(BO);
    expect([listDashboards(), listDatasets(), tripBoardFor(board.tripId), openTripBoard(board.tripId), getDataset(id), getDashboard(on)]).toEqual([[], [], null, false, null, undefined]);
    expect(at.current).toMatchObject({ status: 'missing', board: null });
    await pass(SETTLE_MS + 10);
    // The same trip in his own chat is his own board, with none of her picks.
    const his = await save(board);
    expect(his).toMatchObject({ status: 'saved', created: true });
    expect(his.id).not.toBe(id);
    expect([...use(his.id, his.on).current.edits.picked]).toEqual([]);
    expect(JSON.stringify(listDatasets())).not.toContain('Slow morning');

    vi.setSystemTime(Date.now() + 31 * 86_400_000);
    await turn(ANA);
    expect(listDashboards().map((b) => b.id)).toEqual([on]);
    expect(at.current).toMatchObject({ status: 'ready', when: { start: '2027-05-01', nights: 5 } });
    expect([[...at.current.edits.picked], at.current.edits.notes]).toEqual([['stay-1'], { d2: 'Slow morning' }]);
    expect(tripView(at.current.board!, at.current.when!).budget).toEqual(money);
  });
});

describe('one person, two devices', () => {
  const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const disks: Record<string, { boards: Record<string, string>; rows: DatasetStorage }> = {};
  let current = '';
  beforeEach(() => {
    for (const name of Object.keys(disks)) delete disks[name];
    current = '';
  });
  const on = async (name: string) => {
    if (current) {
      await settleDatasets();
      disks[current].boards = { ...window.localStorage } as Record<string, string>;
    }
    __resetBoardSyncForTests();
    resetTripBoardForTests();
    setBoardSessionUser(null);
    window.localStorage.clear();
    window.sessionStorage.clear();
    disks[name] ??= { boards: {}, rows: memoryStorage() };
    for (const [k, v] of Object.entries(disks[name].boards)) window.localStorage.setItem(k, v);
    resetDatasetsForTests(disks[name].rows);
    current = name;
    setBoardSessionUser(A);
    await startBoardSync(A);
    await vi.advanceTimersByTimeAsync(50);
  };
  const synced = () => vi.advanceTimersByTimeAsync(PUSH_DELAY_MS + 50);

  it('keeps only the newest research after both planned the trip again', async () => {
    await on('phone');
    const { id, on: home } = await save();
    await synced();
    await on('laptop');
    await save(later());
    await synced();
    await on('phone');
    await saveTripBoard(later((b) => { b.runId = 'run-3'; b.asOf = '2027-01-06T00:00:00.000Z'; }));
    // What a merge of two runs leaves behind.
    patchDataset<'tripboard'>(id, (d) => ({ ...d, research: [...d.research, { id: 'run-2', asOf: '2027-01-05T00:00:00.000Z', payload: later() }] }), 'Merged');
    renderHook(() => useTripBoard(id, home));
    await pass(0);
    expect(rows(id).research.map((r) => r.id)).toEqual(['run-3']);
  });
  it('carries the trip, joins picks made apart, and moves the board\'s dates on both', async () => {
    await on('phone');
    const { id, on: home } = await save();
    await synced();
    expect(storedFor(A).map((d) => d.kind).sort()).toEqual(['board', 'tripboard']);
    await on('laptop');
    expect(researchOf(rows(id))!.runId).toBe('sample-run');
    const laptop = renderHook(() => useTripBoard(id, home));
    act(() => laptop.result.current.edits.pick!('stay-1'));
    act(() => laptop.result.current.setWhen({ start: '2027-05-01', nights: 6 }));
    await pass(SETTLE_MS + 10);
    laptop.unmount();
    // The phone picks something else before it hears about it.
    await on('phone');
    const phone = renderHook(() => useTripBoard(id, home));
    act(() => phone.result.current.edits.pick!('train'));
    await synced();
    phone.unmount();
    await on('laptop');
    await synced();
    await on('phone');
    const both = renderHook(() => useTripBoard(id, home));
    await pass(0);
    expect([...both.result.current.edits.picked].sort()).toEqual(['stay-1', 'train']);
    expect(both.result.current.when).toEqual({ start: '2027-05-01', nights: 6 });
    expect(getDashboard(home)!.purpose).toMatchObject({ start: '2027-05-01', end: '2027-05-07' });
    expect(getDashboard(home)!.tiles).toHaveLength(1);
  });
});

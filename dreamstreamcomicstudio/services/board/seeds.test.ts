import { beforeEach, describe, expect, it } from 'vitest';
import type { Board, BoardTile } from '../../shared/board/types';
import { createDataset, listDatasets, loadDatasets, patchDataset, resetDatasetsForTests } from './datasets';
import { plantBoard } from './seeds';

let n = 0;
const tile = (tool: string, view: string, args: Record<string, unknown>): BoardTile => ({ id: `t${++n}`, tool, view, args, density: 'compact' });
const board = (tiles: BoardTile[], purpose?: Board['purpose']): Board => ({ id: 'b', name: 'B', tiles, createdAt: '', updatedAt: '', ...(purpose ? { purpose } : {}) }) as Board;

describe('what a tile was asked with', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetDatasetsForTests();
    await loadDatasets();
  });

  it('becomes a countdown, a list item or a course', () => {
    const made = plantBoard(board([tile('my_pad', 'countdown', { title: 'Marathon', at: '2027-04-02T09:00' }), tile('my_pad', 'checklist', { text: 'Call Ana' }), tile('my_study', 'next', { course: 'Biology' })]))!;
    expect(made.board.tiles.map((t) => t.args)).toEqual([{}, {}, {}]);
    const pad = listDatasets('pad')[0].data;
    expect(pad.countdowns[0]).toMatchObject({ title: 'Marathon', date: '2027-04-02', time: '09:00' });
    expect(pad.checklist[0]).toMatchObject({ text: 'Call Ana', done: false });
    expect(listDatasets('study')[0].data.courses[0].name).toBe('Biology');
  });

  it('marks a money tile once this device has rows for it, and leaves the rest of the board alone', () => {
    const b = board([tile('my_money', 'month', {}), tile('my_holdings', 'summary', {}), tile('my_kitchen', 'week', {})]);
    expect(plantBoard(b)).toBeNull();
    const { dataset } = createDataset('ledger');
    expect(plantBoard(b)).toBeNull();
    patchDataset<'ledger'>(dataset.id, (d) => ({ ...d, tx: [{ id: 't', date: '2026-12-01', amount: -5, payee: 'Cafe', category: 'Eating out' }] }), 'x');
    const made = plantBoard(b)!.board;
    expect(made.tiles).toEqual([{ ...b.tiles[0], hasRows: true }, b.tiles[1], b.tiles[2]]);
    expect(plantBoard(made)).toBeNull();
  });

  it('is written once, even when the tile comes back with Undo', () => {
    const b = board([tile('my_pad', 'note', { text: 'buy milk' })]);
    expect(plantBoard(b)?.notes[b.tiles[0].id]).toBeTruthy();
    expect(plantBoard(b)).toBeNull();
    expect(listDatasets('pad')[0].data.notes).toHaveLength(1);
  });

  it('starts another trip for another place, and leaves the first alone', () => {
    const { dataset } = createDataset('trip', { title: 'Lisbon' });
    patchDataset<'trip'>(dataset.id, (d) => ({ ...d, destination: 'Lisbon', start: '2027-01-04', end: '2027-01-08' }), 'x');
    const made = plantBoard(board([tile('my_trip', 'today', { destination: 'Tokyo' }), tile('my_trip', 'packing', { destination: 'tokyo' })]))!;
    const trips = listDatasets('trip');
    expect(trips.map((t) => t.data.destination)).toEqual(['Lisbon', 'Tokyo']);
    expect(made.board.tiles.map((t) => t.datasetId)).toEqual([trips[1].id, trips[1].id]);
  });

  it('leaves a tile with nothing to write down alone', () => {
    expect(plantBoard(board([tile('get_weather', 'x', { text: 'no' }), tile('my_pad', 'countdown', { title: 'Someday' }), tile('my_money', 'month', {})]))).toBeNull();
  });
});

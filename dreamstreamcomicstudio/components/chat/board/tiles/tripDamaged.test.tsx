/** A saved trip with parts missing: what is there is shown, and one that cannot be read at all takes only its own place. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/apiClient', () => import('../../../../services/board/testCloud'));
const broken = vi.hoisted(() => ({ on: false }));
vi.mock('../../../../services/board/tripBoard', async (real) => {
  const m = await real<typeof import('../../../../services/board/tripBoard')>();
  return { ...m, useTripBoard: (...a: Parameters<typeof m.useTripBoard>) => { if (broken.on) throw new Error('unreadable'); return m.useTripBoard(...a); } };
});

import { sampleTripBoard } from '../../../../shared/trip/sample';
import type { BoardTile } from '../../../../shared/board/types';
import { getDashboard } from '../../../../services/customDashboards';
import { memoryStorage } from '../../../../services/board/datasetStorage';
import { getDataset, loadDatasets, patchDataset, resetDatasetsForTests } from '../../../../services/board/datasets';
import { resetTripBoardForTests, saveTripBoard } from '../../../../services/board/tripBoard';
import type { TripBoardSaved } from '../../../../shared/board/data/types';
import type { BoardActions } from '../boardActions';
import { TripBoardTile, TripPage } from './TripBoardTile';

vi.setConfig({ testTimeout: 30_000 });
type Rec = Record<string, unknown>;
const remove = vi.fn();
const actions = { remove, open: vi.fn() } as unknown as BoardActions;

/** The sample, saved, with parts of it gone from the stored copy. */
const saved = async (cut: (b: { [k: string]: Rec & Rec[] }) => void = () => undefined): Promise<{ tile: BoardTile; boardId: string }> => {
  const done = await saveTripBoard(sampleTripBoard());
  patchDataset<'tripboard'>(done.datasetId!, (d: TripBoardSaved) => ({
    ...d, research: d.research.map((r) => { const payload = JSON.parse(JSON.stringify(r.payload)); cut(payload); return { ...r, payload }; })
  }), 'test');
  const board = getDashboard(done.board!.id)!;
  expect(getDataset(done.datasetId!)).toBeTruthy();
  return { tile: board.tiles.find((t) => t.datasetId === done.datasetId)!, boardId: board.id };
};
const page = (tile: BoardTile, boardId: string) => render(<><TripPage tile={tile} boardId={boardId} sections={[]} locked={false} lit={false} actions={actions} onSaved={() => undefined} /><p>Another tile</p></>);

beforeEach(async () => {
  broken.on = false;
  remove.mockClear();
  window.localStorage.clear();
  resetDatasetsForTests(memoryStorage());
  resetTripBoardForTests();
  await loadDatasets();
  vi.stubGlobal('IntersectionObserver', undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a damaged trip on a board', () => {
  it.each<[string, (b: { [k: string]: Rec & Rec[] }) => void]>([
    ['a journey without its ways', (b) => { delete b.legs[0].options; }],
    ['a day without its items', (b) => { delete b.days[1].items; }],
    ['a place without its weeks', (b) => { delete b.climate[0].weeks; }],
    ['a hotel without its reasons and links', (b) => { for (const k of ['pros', 'cons', 'links', 'src']) delete b.stays[0][k]; }],
    ['a budget and a brief without their lists', (b) => { delete (b.budget as Rec).missing; for (const k of ['assumed', 'mustDo', 'interests', 'diet']) delete (b.brief as Rec)[k]; }]
  ])('shows the rest of it: %s', async (_, cut) => {
    const { tile, boardId } = await saved(cut);
    page(tile, boardId);
    expect(await screen.findByRole('heading', { level: 2, name: 'Lisbon and Porto' }, { timeout: 20_000 })).toBeInTheDocument();
    expect(screen.queryByText('This trip could not be shown')).toBeNull();
    cleanup();
    render(<TripBoardTile tile={{ ...tile, size: 'm' } as BoardTile} wide across={false} tall full={false} actions={actions} />);
    await act(async () => {});
    expect(screen.queryByText('This trip could not be shown')).toBeNull();
  });

  it('leaves the other tiles alone when it cannot be drawn at all, and can be tried again or taken off', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tile, boardId } = await saved();
    broken.on = true;
    page(tile, boardId);
    expect(screen.getByRole('alert')).toHaveTextContent('This trip could not be shown');
    expect(screen.getByText('Another tile')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove it from this board' }));
    expect(remove).toHaveBeenCalledWith(tile.id);
    broken.on = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Lisbon and Porto' }, { timeout: 20_000 })).toBeInTheDocument();
  });
});

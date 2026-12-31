/** Adding a researched trip to a board keeps the trip, not a picture of it. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData } from '../../../shared/trip/types';
import { createDashboard, getDashboard, listDashboards, updateDashboard } from '../../../services/customDashboards';
import { listDatasets, resetDatasetsForTests } from '../../../services/board/datasets';
import { memoryStorage } from '../../../services/board/datasetStorage';
import { resetTripBoardForTests } from '../../../services/board/tripBoard';
import { WidgetFrame } from './WidgetFrame';

// Menus and the store load on demand.
vi.setConfig({ testTimeout: 20_000 });

const card = (over: (b: TripBoardData) => void = () => undefined) => {
  const data = sampleTripBoard();
  over(data);
  render(<WidgetFrame type="trip_board" densityAware instanceKey="trip" title="Lisbon and Porto" snapshot={{ type: 'trip_board', data }}><p>The trip</p></WidgetFrame>);
};
const pin = async (to: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Add to dashboard' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(to) }));
  await act(async () => {});
};
const says = (words: string | RegExp) => waitFor(() => expect(screen.getAllByText(words).length).toBeGreaterThan(0));

beforeEach(() => {
  window.localStorage.clear();
  resetDatasetsForTests(memoryStorage());
  resetTripBoardForTests();
  vi.stubGlobal('matchMedia', undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('adding a trip to a board', () => {
  it('gives it a board of its own, once', async () => {
    card();
    await pin('Its own board');
    await says('Added to Lisbon and Porto');
    const [board] = listDashboards();
    expect(board).toMatchObject({ key: 'trip-sample-lisbon', tiles: [{ tool: 'trip_board', size: 'xl' }] });
    expect(board.tiles[0].snapshot).toBeUndefined();
    await pin('Its own board');
    await says('Already on Lisbon and Porto');
    expect([listDashboards().length, listDatasets('tripboard').length]).toEqual([1, 1]);
  });
  it('shows the same saved trip as a tile on another board', async () => {
    const other = createDashboard('Summer', undefined, []);
    card();
    await pin('Summer');
    await says('Added to Summer');
    const [data] = listDatasets('tripboard');
    expect(getDashboard(other.id)!.tiles[0]).toMatchObject({ tool: 'trip_board', datasetId: data.id, size: 'l' });
    await pin('Summer');
    await says('Already on Summer');
  });
  it('says why it was not added', async () => {
    card((b) => { b.status[0].state = 'working'; });
    await pin('Its own board');
    await says('Not added yet: this trip is still being put together');
    expect(listDashboards()).toHaveLength(0);
    cleanup();
    card();
    await pin('Its own board');
    await waitFor(() => expect(listDashboards()).toHaveLength(1));
    updateDashboard(listDashboards()[0].id, { locked: true });
    cleanup();
    card((b) => { b.runId = 'run-2'; b.asOf = '2027-06-01T00:00:00.000Z'; });
    await pin('Its own board');
    await says(/board is locked, so nothing changed/);
  });
});

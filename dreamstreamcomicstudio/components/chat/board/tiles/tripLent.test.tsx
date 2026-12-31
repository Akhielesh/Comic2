/** A saved trip whose train fare was only lent: the page asks for it again, and then every total of the trip has it in. */
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const asked = vi.hoisted(() => vi.fn());
vi.mock('../../../../services/apiClient', async () => {
  const cloud = await import('../../../../services/board/testCloud');
  return { ...cloud, post: (url: string, body: unknown) => (url === '/api/chat/trip-ways' ? asked(body) : (cloud as unknown as { post(u: string, b: unknown): unknown }).post(url, body)) };
});

import type { TripBoardSaved } from '../../../../shared/board/data/types';
import type { Board, BoardTile } from '../../../../shared/board/types';
import { sampleTripBoard } from '../../../../shared/trip/sample';
import type { TripBoardData } from '../../../../shared/trip/types';
import { memoryStorage } from '../../../../services/board/datasetStorage';
import { getDataset, loadDatasets, resetDatasetsForTests } from '../../../../services/board/datasets';
import { resetLentFactsForTests } from '../../../../services/board/lentFacts';
import { resetTripBoardForTests, saveTripBoard } from '../../../../services/board/tripBoard';
import { getDashboard } from '../../../../services/customDashboards';
import type { BoardActions } from '../boardActions';
import { summariesOf } from '../boardSummaries';
import { TripBoardTile, TripPage } from './TripBoardTile';

vi.setConfig({ testTimeout: 30_000 });
const actions = { remove: vi.fn(), open: vi.fn() } as unknown as BoardActions;
const digits = (text: string | null | undefined): string[] => [...(text ?? '').matchAll(/\$([\d,]+)/g)].map((m) => m[1]);

/** The train is known from the map service alone, and the sum of the trip has its fare in a line of its own. */
const lent = (): TripBoardData => {
  const b = sampleTripBoard();
  b.sources.push({ key: 's-goo', url: 'https://www.google.com/maps', title: 'Google Maps: Lisbon to Porto', site: 'google.com', readAt: b.asOf, credit: 'Google Maps' });
  const train = b.legs[1].options[0];
  Object.assign(train, { src: ['s-goo'], pros: [], cons: [], price: { ...train.price!, src: ['s-goo'] } });
  b.budget!.lines = [{ ...b.budget!.lines[0], key: 'flights' }, { ...b.budget!.lines[2], key: 'way-2', src: ['s-goo'] }, { ...b.budget!.lines[1], key: 'stays' }];
  b.budget!.missing = ['Food'];
  return b;
};
const save = async (closed = true) => {
  const done = await saveTripBoard(lent());
  const board = getDashboard(done.board!.id)! as Board;
  // The page was closed since: nothing is in memory any more.
  if (closed) resetLentFactsForTests();
  return { board, id: done.datasetId!, tile: board.tiles.find((t) => t.datasetId === done.datasetId)! };
};
const rows = (id: string) => getDataset(id)!.data as TripBoardSaved;
const pageTotal = () => digits(document.querySelector('[data-budget-total] > :last-child')?.textContent);
const headline = (board: Board, tile: BoardTile) => digits(summariesOf(board, new Date('2027-01-02T12:00:00Z'))[tile.id]?.headline);

beforeEach(async () => {
  window.localStorage.clear();
  resetDatasetsForTests(memoryStorage());
  resetTripBoardForTests();
  resetLentFactsForTests();
  await loadDatasets();
  vi.stubGlobal('IntersectionObserver', undefined);
  asked.mockReset().mockImplementation(async (body: { legs: (string | { key: string })[] }) => ({
    legs: body.legs.map((l) => (typeof l === 'string' ? l : l.key)).map((key) => ({ key, ways: key === 'leg-lis-opo' ? [{ mode: 'train', name: 'Alfa Pendular', minutes: 180, basis: 'live', price: { low: 30, high: 45, currency: 'EUR', per: 'person', basis: 'live', covers: 'one way' } }] : [] }))
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('a fare that is only lent', () => {
  it('is in the sum again once it was asked for, and in every other place that names the sum', async () => {
    const { board, id, tile } = await save();
    const kept = rows(id).research.at(-1)!.payload as TripBoardData;
    expect(kept.budget!.missing).toContain('Lisbon to Porto: the fare is not kept');
    const before = headline(board, tile);
    render(<TripPage tile={tile} boardId={board.id} sections={[]} locked={false} lit={false} actions={actions} onSaved={() => undefined} />);
    await screen.findByRole('heading', { level: 2, name: 'Lisbon and Porto' }, { timeout: 20_000 });
    // Two people at 30 euro and more. The figure on the page counts up to the new sum.
    const grown = (Number(before[0].replace(',', '')) + Math.round(60 / 0.87)).toLocaleString('en-US');
    await waitFor(() => expect(pageTotal()[0]).toBe(grown), { timeout: 5_000 });
    await waitFor(() => expect(pageTotal()).toEqual(headline(board, tile)), { timeout: 5_000 });
    expect(document.body.textContent).not.toContain('the fare is not kept');
    const total = pageTotal();
    cleanup();
    render(<TripBoardTile tile={{ ...tile, size: 'm' } as BoardTile} wide across={false} tall full={false} actions={actions} />);
    await act(async () => undefined);
    const inTile = [...document.querySelectorAll('dt')].find((x) => /So far|In all/.test(x.textContent!))!;
    expect(digits(inTile.nextElementSibling!.textContent)).toEqual(total);
    cleanup();
    render(<TripBoardTile tile={tile} wide across={false} tall={false} full={false} actions={actions} />);
    await act(async () => undefined);
    expect(digits(document.body.textContent)).toEqual(expect.arrayContaining(total));
  });

  it('is in every total while the page it was saved on is still open', async () => {
    const { board, id, tile } = await save(false);
    render(<TripPage tile={tile} boardId={board.id} sections={[]} locked={false} lit={false} actions={actions} onSaved={() => undefined} />);
    await waitFor(() => expect(pageTotal()).toHaveLength(2), { timeout: 20_000 });
    expect(asked).not.toHaveBeenCalled();
    expect(headline(board, tile)).toEqual(pageTotal());
    expect((rows(id).research.at(-1)!.payload as TripBoardData).budget!.missing).toContain('Lisbon to Porto: the fare is not kept');
  });

  it('is written down nowhere', async () => {
    const { board, id, tile } = await save();
    const was = JSON.stringify(rows(id));
    render(<TripPage tile={tile} boardId={board.id} sections={[]} locked={false} lit={false} actions={actions} onSaved={() => undefined} />);
    await waitFor(() => expect(asked).toHaveBeenCalled(), { timeout: 20_000 });
    await act(async () => undefined);
    expect(JSON.stringify(rows(id))).toBe(was);
  });
});

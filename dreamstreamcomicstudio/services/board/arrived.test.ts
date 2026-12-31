import { beforeEach, describe, expect, it, vi } from 'vitest';

const saveArrivedTrip = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('./tripBoard', () => ({ saveArrivedTrip }));

import type { ChatArtifact, LiveBoardArtifact } from '../../apiTypes';
import { sampleTripBoard } from '../../shared/trip/sample';
import type { TripBoardArtifact } from '../../shared/trip/types';
import { boardsArrived, hasArrived, resetArrivedForTests, takeArrival } from './arrived';

const trip = (over: Partial<TripBoardArtifact> = {}): TripBoardArtifact => ({ ...sampleTripBoard(), ...over });
const card = (type: string, data: unknown) => ({ type, data }) as unknown as ChatArtifact;
const live = { key: 'k', name: 'Markets', tiles: [{ tool: 'get_stock', args: { symbol: 'AAPL' } }] } as unknown as LiveBoardArtifact;
const soon = () => vi.waitFor(() => expect(saveArrivedTrip).toHaveBeenCalled());

beforeEach(() => {
  resetArrivedForTests();
  saveArrivedTrip.mockClear();
});

describe('what an answer brings', () => {
  it('saves a finished trip once, however often the answer names it', async () => {
    const answer = {};
    const data = trip();
    boardsArrived([card('trip_board', data)], answer);
    boardsArrived([card('trip_board', { ...data })], answer);
    await soon();
    await new Promise((r) => setTimeout(r, 10));
    expect(saveArrivedTrip).toHaveBeenCalledTimes(1);
    expect(hasArrived(data)).toBe(true);
  });
  it('waits until every helper is done', async () => {
    const answer = {};
    const [first, ...rest] = sampleTripBoard().status;
    boardsArrived([card('trip_board', trip({ status: [{ ...first, state: 'working' }, ...rest] }))], answer);
    await new Promise((r) => setTimeout(r, 10));
    expect(saveArrivedTrip).not.toHaveBeenCalled();
    expect(hasArrived(trip())).toBe(false);
    boardsArrived([card('trip_board', trip())], answer);
    await soon();
    // Planned again in another answer: newer research of the same trip arrives too.
    boardsArrived([card('trip_board', trip({ runId: 'run-2' }))], {});
    await vi.waitFor(() => expect(saveArrivedTrip).toHaveBeenCalledTimes(2));
  });
  it('still hands a live board to its card, and other cards to nobody', () => {
    boardsArrived([card('live_board', live), card('weather', { place: 'Lisbon' }), undefined], {});
    expect([takeArrival(live), takeArrival(live), hasArrived(live)]).toEqual([true, false, true]);
  });
});

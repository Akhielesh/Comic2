// A trip opened a month after it was planned. Its prices were live on the day they were read, not today: no place on the
// board, the card or the tile calls them live then, and the head says so once, with a way to look again.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankData } from '../../../shared/board/data/shapes';
import { readTripBoard, savedView, takeResearch, togglePick } from '../../../shared/board/data/tripBoard';
import { picksToTrip } from '../../../shared/board/data/tripPicks';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import type { TripBoardState, TripSaveState } from '../../../services/board/tripBoard';
import { DensityProvider } from '../artifacts/kit';
import { CardFrameProvider } from '../artifacts/kit/flow';
import { NO_EDITS } from './contract';
import TripBoardCard from './TripBoardCard';

vi.setConfig({ testTimeout: 30_000 });
const now: { save: TripSaveState; board: TripBoardState } = vi.hoisted(() => ({}) as never);
vi.mock('../../../services/apiClient', async (real) => ({ ...(await real<object>()), post: vi.fn() }));
vi.mock('../../../services/board/tripBoard', () => ({ useTripSave: () => now.save, useTripBoard: () => now.board }));

const DAY = 86_400_000;
const WHEN = { start: '2027-06-28', nights: 6 };
/** Every price a booking service gave, on a board read this many days ago. */
const readAgo = (days: number): TripBoardData => {
  const b = sampleTripBoard();
  b.asOf = new Date(Date.now() - days * DAY).toISOString();
  for (const s of b.stays) if (s.price) s.price = { ...s.price, basis: 'live', when: '2027-06-28' };
  return b;
};
const open = (board: TripBoardData, large: boolean) => {
  now.save = { status: 'saved', newer: false, datasetId: 'd1', open: vi.fn() } as unknown as TripSaveState;
  now.board = { status: 'ready', board, when: WHEN, dates: 'you', setWhen: vi.fn(), edits: NO_EDITS } as unknown as TripBoardState;
  const frame = (large ? { inAnswer: false, edged: true } : { inAnswer: true, edged: false }) as React.ComponentProps<typeof CardFrameProvider>['value'];
  return render(<DensityProvider value="detailed"><CardFrameProvider value={frame}><TripBoardCard data={board} /></CardFrameProvider></DensityProvider>).container;
};
afterEach(cleanup);

describe('prices of another day', () => {
  it.each([['in the answer', false], ['opened large', true]] as const)('are live on the day they were read, and not a month later, %s', (_where, large) => {
    expect(open(readAgo(0), large).textContent).toMatch(/live price/i);
    expect(screen.queryByText(/may have changed/)).toBeNull();
    cleanup();
    const text = open(readAgo(31), large).textContent!;
    expect(text).not.toMatch(/live (?:price|fare)|(?:price|fare)s?[^.]{0,20} live/i);
    expect(text).toMatch(/price when checked/i);
    expect(screen.getAllByText(/may have changed since/)).toHaveLength(1);
  });

  it('can be looked up again with one press', () => {
    const asked = vi.fn();
    window.addEventListener('dreamstream:send', (e) => asked((e as CustomEvent<{ text: string }>).detail.text), { once: true });
    open(readAgo(31), false);
    fireEvent.click(screen.getByRole('button', { name: /^Look up the prices again/ }));
    expect(asked).toHaveBeenCalledWith('Look up the prices of my trip "Lisbon and Porto" again: fares and places to stay. Keep the dates and everything else as they are.');
  });

  it('say nothing of looking again once the trip is over', () => {
    const b = readAgo(400);
    vi.useFakeTimers({ now: new Date('2027-08-01T12:00:00Z'), toFake: ['Date'] });
    try {
      open(b, false);
      expect(screen.queryByRole('button', { name: /^Look up the prices again/ })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('change no sum: only the word beside it', async () => {
    const { agedBoard } = await import('./seek');
    const b = readAgo(31);
    const money = (x: TripBoardData) => { const { low, high, missing } = tripView(x, WHEN, new Set(['fly-direct', 'stay-1'])).budget!; return { low, high, missing }; };
    expect(money(agedBoard(b))).toEqual(money(b));
    expect(agedBoard(readAgo(0)).stays[0].price!.basis).toBe('live');
    // Should one be stored or shared as it stands on the screen, its prices are still there when it is read.
    expect(readTripBoard(JSON.parse(JSON.stringify(agedBoard(b))))!.stays.map((x) => x.price?.low)).toEqual(b.stays.map((x) => x.price?.low));
  });

  it('are not written into the person\'s own trip as live', () => {
    const b = readAgo(0);
    for (const l of b.legs) for (const o of l.options) if (o.mode === 'flight' && o.price) o.price = { ...o.price, basis: 'live', when: WHEN.start };
    const d = { ...togglePick(takeResearch(blankData('tripboard'), b), b, 'fly-direct').data, choices: [{ id: 'when', ...WHEN }] };
    expect(savedView(d, b).view.budget!.lines.some((l) => l.basis === 'live')).toBe(true);
    const { planned } = picksToTrip(d, b, blankData('trip')).data;
    expect(planned!.map((p) => p.basis)).not.toContain('live');
    expect(planned!.map((p) => p.basis)).toContain('seen');
  });
});

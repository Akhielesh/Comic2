import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { emptyTripBoard, type TripBoardArtifact, type TripWhen } from '../../../shared/trip/types';
import { withoutLent } from '../../../shared/trip/lent';
import { resetLentFactsForTests } from '../../../services/board/lentFacts';
import type { TripBoardState, TripSaveState } from '../../../services/board/tripBoard';
import { DensityProvider } from '../artifacts/kit';
import { CardFrameProvider } from '../artifacts/kit/flow';
import { NO_EDITS } from './contract';
import TripBoardCard from './TripBoardCard';

// A whole board is a lot of page for jsdom on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const now: { save: TripSaveState; board: TripBoardState } = vi.hoisted(() => ({}) as never);
const post = vi.hoisted(() => vi.fn());
vi.mock('../../../services/apiClient', async (real) => ({ ...(await real<object>()), post }));
vi.mock('../../../services/board/tripBoard', () => ({ useTripSave: () => now.save, useTripBoard: () => now.board }));

const LOADING = { status: 'loading', board: null, when: null, dates: 'plan', setWhen: vi.fn(), edits: NO_EDITS } as unknown as TripBoardState;
beforeEach(() => {
  now.save = { status: 'offer', newer: false, save: vi.fn() } as unknown as TripSaveState;
  now.board = LOADING;
});
const trip = (over: Partial<TripBoardArtifact> = {}): TripBoardArtifact => ({ ...sampleTripBoard(), ...over });
const making = (): TripBoardArtifact => {
  const b = sampleTripBoard();
  return emptyTripBoard(b.brief, { tripId: b.tripId, runId: b.runId, asOf: b.asOf });
};
const earlier = () => fireEvent.click(screen.getByRole('button', { name: 'A day earlier' }));
type Frame = React.ComponentProps<typeof CardFrameProvider>['value'];
const show = (ui: React.ReactElement, frame: Partial<Frame>, density: 'compact' | 'detailed' = 'detailed') => (
  <DensityProvider value={density}><CardFrameProvider value={frame as Frame}>{ui}</CardFrameProvider></DensityProvider>
);

describe('a trip in an answer', () => {
  it('is the digest, with a way to keep it', () => {
    render(show(<TripBoardCard data={trip()} />, { inAnswer: true, edged: false }));
    expect(document.querySelector('[data-trip-board="card"]')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save as a board' }));
    expect(now.save.save).toHaveBeenCalled();
  });

  it('says where it is kept once it is saved, opens it, and takes the saving back', () => {
    now.save = { status: 'saved', newer: false, datasetId: 'd1', open: vi.fn(), undo: vi.fn(() => false) } as unknown as TripSaveState;
    render(show(<TripBoardCard data={trip()} />, { inAnswer: true, edged: false }));
    expect(screen.getByText(/Saved to your boards/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open the board' }));
    expect(now.save.open).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    // Someone changed the board since: it stays, and the card says why.
    expect(screen.getByText(/changed since, so nothing was taken back/)).toBeInTheDocument();
  });

  it('shows the board the person kept, not the answer, and moves its dates', () => {
    const setWhen = vi.fn();
    const board = sampleTripBoard();
    board.brief.title = 'Portugal in June';
    now.save = { status: 'saved', newer: true, datasetId: 'd1', open: vi.fn() } as unknown as TripSaveState;
    now.board = { status: 'ready', board, when: { start: '2027-06-07', nights: 6 }, dates: 'you', setWhen, edits: NO_EDITS } as unknown as TripBoardState;
    render(show(<TripBoardCard data={trip()} />, { inAnswer: true, edged: false }));
    expect(screen.getByRole('heading', { name: 'Portugal in June' })).toBeInTheDocument();
    expect(screen.getAllByText(/June 7 to 13/).length).toBeGreaterThan(0);
    expect(screen.getByText('Your board has newer research than this answer.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'A day later' }));
    expect(setWhen).toHaveBeenCalledWith(expect.objectContaining({ start: '2027-06-08' }));
  });

  it('carries dates moved while it was being made over to the board, once', () => {
    const setWhen = vi.fn();
    now.save = { status: 'making', newer: false } as unknown as TripSaveState;
    const ui = (data: TripBoardArtifact) => show(<TripBoardCard data={data} />, { inAnswer: true, edged: false });
    const { rerender } = render(ui(making()));
    earlier();
    expect(screen.getAllByText(/June 27 to July 3/).length).toBeGreaterThan(0);
    now.save = { status: 'saved', newer: false, datasetId: 'd1', open: vi.fn() } as unknown as TripSaveState;
    now.board = { status: 'ready', board: sampleTripBoard(), when: { start: '2027-06-28', nights: 6 }, dates: 'plan', setWhen, edits: NO_EDITS } as unknown as TripBoardState;
    rerender(ui(trip()));
    expect(setWhen.mock.calls.map(([w]: [TripWhen]) => w.start)).toEqual(['2027-06-27']);
  });

  it('never moves a board whose dates the person has set already', () => {
    const setWhen = vi.fn();
    now.save = { status: 'making', newer: false } as unknown as TripSaveState;
    const ui = () => show(<TripBoardCard data={trip()} />, { inAnswer: true, edged: false });
    const { rerender } = render(ui());
    earlier();
    now.board = { status: 'ready', board: sampleTripBoard(), when: { start: '2027-06-28', nights: 6 }, dates: 'you', setWhen, edits: NO_EDITS } as unknown as TripBoardState;
    rerender(ui());
    expect(setWhen).not.toHaveBeenCalled();
    expect(screen.getAllByText(/June 28 to July 4/).length).toBeGreaterThan(0);
  });

  it('is the whole board when it is opened large', () => {
    render(show(<TripBoardCard data={trip()} />, { inAnswer: false, edged: true }));
    expect(document.querySelector('[data-trip-board="page"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save as a board' })).toBeInTheDocument();
  });

  it('says so in a line when a newer app made it', () => {
    render(show(<TripBoardCard data={{ ...trip(), v: 99 } as never} />, { inAnswer: true, edged: false }));
    expect(screen.getByText(/made by a newer version of the app/)).toBeInTheDocument();
  });

  it('never offers to save a sample', () => {
    render(show(<TripBoardCard data={trip()} preview />, { inAnswer: false, edged: false }));
    expect(screen.queryByRole('button', { name: /board/i })).not.toBeInTheDocument();
  });
});

describe('a trip in a chat that was opened again', () => {
  const lentTrip = (runId: string): TripBoardArtifact => {
    const b = sampleTripBoard();
    b.sources.push({ key: 'maps', url: 'https://www.google.com/maps', title: 'Google Maps', site: 'google.com', credit: 'Google Maps', readAt: '2026-12-01T00:00:00Z' });
    const leg = b.legs.find((l) => l.key === 'leg-lis-opo')!;
    leg.options = [{ ...leg.options[0], src: ['maps'], price: undefined, minutes: 181 }];
    return { ...withoutLent({ ...b, runId }) };
  };
  beforeEach(() => {
    resetLentFactsForTests();
    post.mockReset().mockResolvedValue({ legs: [{ key: 'leg-lis-opo', ways: [{ mode: 'train', name: 'Alfa Pendular', minutes: 172, basis: 'live' }] }] });
  });

  it('asks for the times that may not be kept once it is opened large, and only once', async () => {
    const ui = () => show(<TripBoardCard data={lentTrip('r-large')} />, { inAnswer: false, edged: true });
    const { rerender } = render(ui());
    await waitFor(() => expect(screen.getAllByText(/2 h 52 min/).length).toBeGreaterThan(0));
    rerender(ui());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('asks nothing by itself in the chat, and shows them there by a press', async () => {
    render(show(<TripBoardCard data={lentTrip('r-chat')} />, { inAnswer: true, edged: false }));
    fireEvent.click(screen.getByRole('button', { name: /^(All|Both) \d* ?ways$|^More on this way$/ }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show them here' }));
    await waitFor(() => expect(screen.getAllByText(/2 h 52 min/).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'Show them here' })).toBeNull();
  });

  it('says that nobody answered, and tries again by a press', async () => {
    post.mockRejectedValueOnce(new Error('offline'));
    render(show(<TripBoardCard data={lentTrip('r-fail')} />, { inAnswer: false, edged: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getAllByText(/2 h 52 min/).length).toBeGreaterThan(0));
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('at a glance', () => {
  const words = () => document.body.textContent!.replace(/\s+/g, ' ');

  it('tells the dates, the weather, the fare, the total and the next step, and still moves', async () => {
    const showAll = vi.fn();
    render(show(<TripBoardCard data={trip()} preview />, { inAnswer: true, edged: false, showAll }, 'compact'));
    expect(words()).toContain('2 people, 6 nights');
    expect(words()).toContain('from $890 per person, live price');
    expect(words()).toMatch(/So far\$2,482 to \$3,080 for everyone/);
    expect(within(document.body).getByRole('link', { name: /See fares for/ })).toHaveAttribute('href', expect.stringContaining('2027-06-28'));
    fireEvent.click(screen.getByRole('button', { name: 'A day later' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /See fares for/ })).toHaveAttribute('href', expect.stringContaining('2027-06-29')));
    fireEvent.click(screen.getByRole('button', { name: 'Show the plan' }));
    expect(showAll).toHaveBeenCalled();
  });

  it('counts the parts while they are being checked', () => {
    render(show(<TripBoardCard data={making()} preview />, { inAnswer: true, edged: false }, 'compact'));
    expect(screen.getByRole('status')).toHaveTextContent(/^0 of \d+ parts checked\./);
  });
});

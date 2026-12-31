import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { emptyTripBoard, type TripBoardArtifact } from '../../../shared/trip/types';
import type { ChatArtifact } from '../../../apiTypes';
import type { TripSaveState } from '../../../services/board/tripBoard';
import { ChatArtifacts } from '../artifacts/ChatArtifacts';

// The whole way from a stored answer to the card: the list of cards, its frame, and the card fetched when it is needed.
vi.setConfig({ testTimeout: 60_000 });
vi.mock('../../../services/board/tripBoard', () => ({
  useTripSave: () => ({ status: 'offer', newer: false, save: vi.fn() }) as unknown as TripSaveState,
  useTripBoard: () => ({ status: 'loading', board: null, when: null, dates: 'plan', setWhen: vi.fn(), edits: {} })
}));

const cards = (data: TripBoardArtifact): ChatArtifact[] => [{ type: 'trip_board', data } as ChatArtifact];
const making = (): TripBoardArtifact => {
  const b = sampleTripBoard();
  return emptyTripBoard(b.brief, { tripId: b.tripId, runId: b.runId, asOf: b.asOf });
};

describe('a trip among the cards of an answer', () => {
  it('is fetched and shown under its own name', async () => {
    render(<ChatArtifacts artifacts={cards(sampleTripBoard())} />);
    await waitFor(() => expect(document.body).toHaveTextContent('Lisbon'), { timeout: 40_000 });
    await waitFor(() => expect(screen.getAllByText('Lisbon and Porto').length).toBeGreaterThan(0), { timeout: 40_000 });
    expect(document.body).not.toHaveTextContent('Trip board');
  });

  it('keeps the dates the reader moved, and the same card, as more of the trip is found', async () => {
    const { rerender } = render(<ChatArtifacts artifacts={cards(making())} />);
    const back = await screen.findByRole('button', { name: 'A day earlier' }, { timeout: 40_000 });
    const spoken = () => document.querySelector('[role="slider"], input[type="range"]')!.getAttribute('aria-valuetext') ?? '';
    // The dates and the nights come first; what is known about them follows, and that is meant to change.
    const dates = () => spoken().match(/^.*? nights/)?.[0];
    const before = dates();
    fireEvent.click(back);
    const moved = dates();
    const known = spoken();
    expect(moved).toBeTruthy();
    expect(moved).not.toBe(before);
    await act(async () => rerender(<ChatArtifacts artifacts={cards(sampleTripBoard())} />));
    expect(screen.getByRole('button', { name: 'A day earlier' })).toBe(back);
    expect(dates()).toBe(moved);
    expect(spoken()).not.toBe(known);
  });
});

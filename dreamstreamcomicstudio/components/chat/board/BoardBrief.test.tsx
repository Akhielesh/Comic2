import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TileSummaries } from '../../../shared/board/types';
import { signalsFor } from '../../../services/board/signals';
import { board as makeBoard, says, stock, tile } from '../../../services/board/testBoards';
import { __resetResumeForTests } from '../../../services/resume';
import { BoardBrief } from './BoardBrief';

const focus = vi.fn();
const lit = vi.fn();
const settle = (ms = 800) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const markets = makeBoard([tile('get_ticker_tape', {}, { id: 'tape', label: 'Markets' }), tile('get_stock', { symbol: 'NVDA' }, { id: 'nv', label: 'NVIDIA' })], { name: 'Watchlist' });
const said: TileSummaries = {
  tape: says('2 of 3 up', { movers: [{ name: 'Gold', symbol: 'GC=F', changePct: 0.7 }, { name: 'Bitcoin', symbol: 'BTC-USD', changePct: 1.2, crypto: true }] }),
  nv: stock('NVDA', 'NVIDIA', -4.1)
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 15) });
  window.localStorage.clear();
  window.sessionStorage.clear();
  focus.mockClear();
  lit.mockClear();
});
afterEach(() => {
  cleanup();
  __resetResumeForTests();
  vi.useRealTimers();
});

const show = (summaries: TileSummaries, board = markets) => render(<BoardBrief board={board} summaries={summaries} onFocusTile={focus} onHighlight={lit} />);

describe('the line at the top of a board', () => {
  it('says what matters and takes the person to the tile it came from', async () => {
    show(said);
    await settle();
    const line = screen.getByRole('link', { name: 'NVIDIA is down 4.1%, the biggest move here.' });
    fireEvent.mouseEnter(line);
    expect(lit).toHaveBeenLastCalledWith(['nv']);
    fireEvent.click(line);
    expect(focus).toHaveBeenCalledWith('nv');
    expect(signalsFor('b1').tiles.nv.opens).toHaveLength(1);
  });

  it('offers the rest as facts that jump to their tile', async () => {
    show(said);
    await settle();
    const facts = screen.getByRole('list', { name: 'More on this board' });
    fireEvent.click(facts.querySelector('button')!);
    expect(focus).toHaveBeenCalledWith('tape');
  });

  it('is written once the tiles have settled, not once per tile', async () => {
    const view = show({});
    await settle();
    expect(view.container.textContent).toBe('');
    const seen: string[] = [];
    view.rerender(<BoardBrief board={markets} summaries={{ tape: says('…') }} onFocusTile={focus} />);
    await settle(300);
    seen.push(view.container.textContent!);
    view.rerender(<BoardBrief board={markets} summaries={said} onFocusTile={focus} />);
    await settle();
    seen.push(view.container.textContent!);
    expect(seen[0]).toBe('');
    expect(seen[1]).toContain('NVIDIA is down 4.1%');
  });

  it('counts down to a trip before any tile has answered, and says nothing on an empty board', async () => {
    const trip = makeBoard([tile('get_weather', { location: 'Lisbon' }, { id: 'w' })], { id: 't', name: 'Lisbon', purpose: { kind: 'trip', subject: 'Lisbon', start: '2027-01-09', source: 'you' } });
    show({}, trip);
    expect(screen.getByText('Lisbon in 12 days.')).toBeInTheDocument();
    cleanup();
    const { container } = show({}, makeBoard([], { id: 'none' }));
    expect(container).toBeEmptyDOMElement();
  });
});

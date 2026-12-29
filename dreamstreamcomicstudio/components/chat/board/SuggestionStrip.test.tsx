import React, { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, TileSummaries } from '../../../shared/board/types';
import { reportAccountCopy } from '../../../services/board/accountCopy';
import { commitOps } from '../../../services/board/commit';
import { setBoardSessionUser } from '../../../services/board/owner';
import { signalsFor } from '../../../services/board/signals';
import { board as makeBoard, says, stock, tile } from '../../../services/board/testBoards';
import { getDashboard, onDashboardsChanged, saveBoard } from '../../../services/customDashboards';
import { __resetResumeForTests } from '../../../services/resume';
import { RECEIPT_MS, SuggestionStrip } from './SuggestionStrip';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const lit = vi.fn();

// The board view in small: it reads the board again after every change and commits what the strip hands it.
const Host: React.FC<{ id: string; summaries: TileSummaries; busy?: boolean }> = ({ id, summaries, busy = false }) => {
  const [board, setBoard] = useState<Board>(() => getDashboard(id)!);
  useEffect(() => onDashboardsChanged(() => setBoard(getDashboard(id)!)), [id]);
  return <SuggestionStrip board={board} summaries={summaries} busy={busy} onApply={(s, auto) => commitOps(id, s.ops, { by: 'suggestion', auto })} onHighlight={lit} />;
};

const markets = (more: Partial<Board> = {}) => {
  saveBoard(makeBoard([tile('get_ticker_tape', {}, { id: 'tape', label: 'Markets' }), tile('get_stock', { symbol: 'NVDA' }, { id: 'nv', label: 'NVIDIA' }), tile('get_stock', { symbol: 'AAPL' }, { id: 'a1', label: 'Apple' }), tile('get_stock', { symbol: 'aapl' }, { id: 'a2', label: 'Apple' })], { ownerUserId: A, ...more }));
  return { tape: says('4 of 6 up'), nv: stock('NVDA', 'NVIDIA', -4.1), a1: stock('AAPL', 'Apple', 3.4), a2: stock('AAPL', 'Apple', 3.4) } satisfies TileSummaries;
};
const quiet = (more: Partial<Board> = {}) => {
  saveBoard(makeBoard([tile('get_weather', { location: 'Porto' }, { id: 'w', label: 'Weather' }), tile('exchange_rate', { base: 'USD' }, { id: 'x', label: 'Rates' })], more));
  return { w: says('17°, clear'), x: says('1 USD is 0.92 EUR') } satisfies TileSummaries;
};
const settle = (ms = 800) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const strip = () => screen.queryByRole('region', { name: 'Suggestions' });
const tiles = () => getDashboard('b1')!.tiles.map((t) => t.id);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 15) });
  window.localStorage.clear();
  window.sessionStorage.clear();
  setBoardSessionUser(A);
  reportAccountCopy(A);
  lit.mockClear();
});
afterEach(() => {
  cleanup();
  setBoardSessionUser(null);
  reportAccountCopy(null);
  __resetResumeForTests();
  vi.useRealTimers();
});

describe('one suggestion at a time', () => {
  it('shows the first with its reason, and the rest behind "more"', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    const s = within(strip()!);
    expect(s.getByText('Look closer at NVIDIA.')).toBeInTheDocument();
    expect(s.getAllByRole('button', { name: 'Apply' })).toHaveLength(1);
    const more = s.getByRole('button', { name: /more$/ });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    await settle(400);
    expect(s.getAllByRole('button', { name: 'Apply' }).length).toBeGreaterThan(1);
  });

  it('applies the change, says what it did, and takes it back with Undo', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    const before = tiles();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await settle(50);
    expect(tiles()).toHaveLength(before.length + 1);
    expect(getDashboard('b1')!.tiles.find((t) => t.id === 'nv')!.size).toBe('m');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await settle(50);
    expect(tiles()).toEqual(before);
    // Taking it back counts as a no: it is not offered again straight away.
    expect(screen.queryByText('Look closer at NVIDIA.')).toBeNull();
  });

  it('lets the receipt go by itself, but not while it is pointed at', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await settle(50);
    const row = screen.getByRole('button', { name: 'Undo' }).closest('div[class*="flex"]')!.parentElement!;
    fireEvent.mouseEnter(row);
    await settle(RECEIPT_MS + 500);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    fireEvent.mouseLeave(row);
    await settle(RECEIPT_MS + 500);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('lets the receipt go although the button under the pointer vanished with its row', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    const apply = screen.getByRole('button', { name: 'Apply' });
    fireEvent.mouseEnter(apply.closest('div[class*="flex"]')!.parentElement!);
    fireEvent.focus(apply);
    fireEvent.click(apply);
    await settle(RECEIPT_MS + 600);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('forgets one on Not now and moves on to the next', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await settle(50);
    expect(screen.queryByText('Look closer at NVIDIA.')).toBeNull();
    expect(screen.getByText('Look closer at Apple.')).toBeInTheDocument();
    expect(Object.keys(signalsFor('b1').dismissed)).toHaveLength(1);
    expect(tiles()).toHaveLength(4);
  });

  it('outlines the tiles it is about while it is pointed at or focused', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    const apply = screen.getByRole('button', { name: 'Apply' });
    fireEvent.focus(apply);
    expect(lit).toHaveBeenLastCalledWith(expect.arrayContaining(['nv']));
    fireEvent.blur(apply);
    expect(lit).toHaveBeenLastCalledWith([]);
  });
});

describe('keeping out of the way', () => {
  it('shows nothing new while the person is busy, then arrives', async () => {
    const summaries = markets();
    const view = render(<Host id="b1" summaries={summaries} busy />);
    await settle(3000);
    expect(strip()).toBeNull();
    view.rerender(<Host id="b1" summaries={summaries} />);
    await settle();
    expect(strip()).not.toBeNull();
  });

  it('shows nothing on a board that is locked or has suggestions off', async () => {
    render(<Host id="b1" summaries={markets({ tidy: 'off' })} />);
    await settle();
    expect(strip()).toBeNull();
    cleanup();
    render(<Host id="b1" summaries={markets({ locked: true })} />);
    await settle();
    expect(strip()).toBeNull();
  });

  it('can be turned off from its own menu, and says so with a way back', async () => {
    render(<Host id="b1" summaries={markets()} />);
    await settle();
    fireEvent.keyDown(screen.getByRole('button', { name: 'About these suggestions' }), { key: 'Enter' });
    await settle(50);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Off/ }));
    await settle(400);
    expect(getDashboard('b1')!.tidy).toBe('off');
    expect(screen.getByText('Suggestions are off for this board.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await settle(400);
    expect(getDashboard('b1')!.tidy ?? 'suggest').toBe('suggest');
  });
});

describe('Do it for me', () => {
  const trip = () => {
    saveBoard(
      makeBoard(
        [tile('get_news', { query: 'Lisbon' }, { id: 'n', label: 'News' }), tile('exchange_rate', { base: 'USD' }, { id: 'x', label: 'Rates' }), tile('get_weather', { location: 'Lisbon' }, { id: 'w', label: 'Weather' }), tile('get_flight_status', { flightNumber: 'TP202' }, { id: 'f', label: 'TP 202' })],
        { ownerUserId: A, tidy: 'auto', purpose: { kind: 'trip', subject: 'Lisbon', start: '2026-12-30', end: '2027-01-04', source: 'you' } }
      )
    );
    return { n: says('Trams return'), x: says('1 USD is 0.92 EUR'), w: says('17°, clear', { subject: 'Lisbon' }), f: says('On time') } satisfies TileSummaries;
  };

  it('rearranges once a visit, says so, and never adds or removes a tile', async () => {
    const view = render(<Host id="b1" summaries={trip()} />);
    await settle();
    expect(tiles().slice(0, 2)).toEqual(['f', 'w']);
    expect(tiles().slice().sort()).toEqual(['f', 'n', 'w', 'x']);
    expect(within(strip()!).getByText(/^Tidied for you\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await settle(400);
    expect(tiles()).toEqual(['n', 'x', 'w', 'f']);
    view.unmount();
    render(<Host id="b1" summaries={trip()} />);
    await settle();
    expect(tiles()).toEqual(['n', 'x', 'w', 'f']);
  });

  it('waits for the account when another device may have changed the board', async () => {
    reportAccountCopy(null);
    render(<Host id="b1" summaries={trip()} />);
    await settle(5000);
    expect(tiles()).toEqual(['n', 'x', 'w', 'f']);
    act(() => reportAccountCopy(A));
    await settle();
    expect(tiles().slice(0, 2)).toEqual(['f', 'w']);
  });

  it('still asks before anything that adds or removes', async () => {
    render(<Host id="b1" summaries={markets({ tidy: 'auto' })} />);
    await settle();
    expect(tiles()).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
  });
});

describe('a board that is in no account yet', () => {
  it('offers to keep it, and does so only when asked', async () => {
    render(<Host id="b1" summaries={quiet({ ownerUserId: 'device' })} />);
    await settle();
    expect(getDashboard('b1')!.ownerUserId).toBe('device');
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    await settle(50);
    expect(getDashboard('b1')!.ownerUserId).toBe(A);
    // Nothing here talks to an account, so it says where the board really is (twoDevices.test.tsx has the rest).
    expect(screen.getByText('This board is saved in this browser for now. It goes to your account when that is possible.')).toBeInTheDocument();
  });

  it('does not ask again after Not now, nor when nobody is signed in', async () => {
    const summaries = quiet({ ownerUserId: 'device' });
    render(<Host id="b1" summaries={summaries} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await settle(600);
    expect(strip()).toBeNull();
    cleanup();
    window.localStorage.removeItem('ds.board.signals.v1');
    setBoardSessionUser(null);
    render(<Host id="b1" summaries={summaries} />);
    await settle();
    expect(strip()).toBeNull();
  });
});

/** One board on a phone and a laptop: what a person did on either stands, whatever a page does by itself, and "in your account" is only said when it is true. */
import React, { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/apiClient', () => import('../../../services/board/testCloud'));

import type { Board, TileSummaries } from '../../../shared/board/types';
import { commitOps } from '../../../services/board/commit';
import { setBoardSessionUser } from '../../../services/board/owner';
import { PUSH_DELAY_MS, __resetBoardSyncForTests, startBoardSync } from '../../../services/board/sync';
import { board as makeBoard, says, tile } from '../../../services/board/testBoards';
import { cloud, resetCloud, storedFor } from '../../../services/board/testCloud';
import { getDashboard, onDashboardsChanged, removeDashboard, saveBoard, updateDashboard } from '../../../services/customDashboards';
import { __resetResumeForTests } from '../../../services/resume';
import { SuggestionStrip } from './SuggestionStrip';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const at = (hour: number) => vi.setSystemTime(Date.UTC(2026, 11, 28, hour));

const Host: React.FC<{ summaries: TileSummaries }> = ({ summaries }) => {
  const [board, setBoard] = useState<Board | undefined>(() => getDashboard('b1'));
  useEffect(() => onDashboardsChanged(() => setBoard(getDashboard('b1'))), []);
  return board ? <SuggestionStrip board={board} summaries={summaries} busy={false} onApply={(s, auto) => void commitOps('b1', s.ops, { by: 'suggestion', auto })} onHighlight={() => undefined} /> : null;
};

/** A trip that "Do it for me" has something to rearrange on. */
const trip = () =>
  makeBoard(
    [tile('get_news', { query: 'Lisbon' }, { id: 'n', label: 'News' }), tile('exchange_rate', { base: 'USD' }, { id: 'x', label: 'Rates' }), tile('get_weather', { location: 'Lisbon' }, { id: 'w', label: 'Weather' }), tile('get_flight_status', { flightNumber: 'TP202' }, { id: 'f', label: 'TP 202' })],
    { ownerUserId: A, tidy: 'auto', purpose: { kind: 'trip', subject: 'Lisbon', start: '2026-12-30', end: '2027-01-04', source: 'you' } }
  );
const tripSays: TileSummaries = { n: says('Trams return'), x: says('1 USD is 0.92 EUR'), w: says('17°, clear', { subject: 'Lisbon' }), f: says('On time') };

const disks: Record<string, Record<string, string>> = {};
let current = 'laptop';
/** The same page on another device: its own storage, the same account. */
const swap = (name: string) => {
  cleanup();
  disks[current] = { ...window.localStorage } as Record<string, string>;
  __resetBoardSyncForTests();
  setBoardSessionUser(null);
  window.localStorage.clear();
  window.sessionStorage.clear();
  for (const [k, v] of Object.entries(disks[name] ?? {})) window.localStorage.setItem(k, v);
  current = name;
  setBoardSessionUser(A);
};
const on = async (name: string) => {
  swap(name);
  await startBoardSync(A);
};
const strip = () => within(screen.getByRole('region', { name: 'Suggestions' }));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const settled = () => pass(PUSH_DELAY_MS + 50);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 12) });
  resetCloud();
  for (const k of Object.keys(disks)) delete disks[k];
  current = 'laptop';
  window.localStorage.clear();
  window.sessionStorage.clear();
  setBoardSessionUser(null);
});
afterEach(() => {
  cleanup();
  __resetBoardSyncForTests();
  __resetResumeForTests();
  vi.useRealTimers();
});

describe('a board that tidies itself', () => {
  /** Hours later the laptop shows its older copy. When slow, the account answers only after the board has been on screen a while. */
  const openLaptop = async (slow: boolean) => {
    at(18);
    swap('laptop');
    let open: () => void = () => undefined;
    if (slow) cloud.gate = new Promise((r) => void (open = r));
    const reading = startBoardSync(A);
    if (!slow) await act(async () => void (await reading));
    render(<Host summaries={tripSays} />);
    await pass(1500);
    const early = getDashboard('b1')?.tiles.map((t) => t.id);
    open();
    cloud.gate = null;
    await act(async () => void (await reading));
    await settled();
    return early;
  };
  const look = () => {
    const b = getDashboard('b1');
    const [w, x] = ['w', 'x'].map((id) => b?.tiles.find((t) => t.id === id));
    return b && { name: b.name, size: w?.size, rates: x?.args };
  };

  it.each([[false], [true]])('leaves what was changed on the phone as it is (slow server: %s)', async (slow) => {
    await on('laptop');
    saveBoard(trip());
    await settled();
    await on('phone');
    at(13);
    updateDashboard('b1', { name: 'Lisbon with Ana' });
    expect(commitOps('b1', [{ op: 'size', tileId: 'w', size: 'l' }, { op: 'move', tileId: 'x', toIndex: 0 }, { op: 'update', tileId: 'x', args: { base: 'GBP' } }], { by: 'you' }).ok).toBe(true);
    const phone = look();
    expect(phone).toEqual({ name: 'Lisbon with Ana', size: 'l', rates: { base: 'GBP' } });
    await settled();

    const early = await openLaptop(slow);
    // While the account has not answered, the older copy is only looked at.
    if (slow) expect(early).toEqual(['n', 'x', 'w', 'f']);
    expect(look()).toEqual(phone);
    await on('phone');
    expect(look()).toEqual(phone);
  });

  it.each([[false], [true]])('does not bring back a board that was deleted on the phone (slow server: %s)', async (slow) => {
    await on('laptop');
    saveBoard(trip());
    await settled();
    await on('phone');
    removeDashboard('b1');
    await settled();
    await openLaptop(slow);
    expect(getDashboard('b1')).toBeUndefined();
    await on('phone');
    expect(getDashboard('b1')).toBeUndefined();
  });

  it('still tidies when the account does not answer, and that does not count as an edit', async () => {
    await on('laptop');
    saveBoard(trip());
    const { editedAt } = getDashboard('b1')!;
    cloud.disabled = true;
    await openLaptop(false);
    expect(getDashboard('b1')!.tiles.slice(0, 2).map((t) => t.id)).toEqual(['f', 'w']);
    expect(getDashboard('b1')!.editedAt).toBe(editedAt);
    expect(strip().getByText(/^Tidied for you\./)).toBeInTheDocument();
  });
});

describe('Keep it', () => {
  const here = async () => {
    await on('laptop');
    saveBoard(makeBoard([tile('get_weather', { location: 'Porto' }, { id: 'w', label: 'Weather' })], { ownerUserId: 'device' }));
    render(<Host summaries={{ w: says('17°, clear') }} />);
    await settled();
  };
  const keep = () => fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
  const browserOnly = 'This board is saved in this browser for now. It goes to your account when that is possible.';

  it('says the board is in the account once it is, and not before', async () => {
    await here();
    let open: () => void = () => undefined;
    cloud.gate = new Promise((r) => void (open = r));
    keep();
    await pass(20_000);
    expect(strip().getByText('Saving this board to your account.')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('in your account now');
    open();
    cloud.gate = null;
    await pass(50);
    expect(strip().getByText('This board is in your account now.')).toBeInTheDocument();
    expect(storedFor(A)).toHaveLength(1);
  });

  it('says it is in this browser while the account cannot store boards', async () => {
    cloud.disabled = true;
    await here();
    keep();
    await pass(50);
    expect(strip().getByText(browserOnly)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('in your account now');
    expect(getDashboard('b1')).toBeTruthy();
    expect(storedFor(A)).toHaveLength(0);
  });

  it('says the same when the save fails, and the board goes there with the next change', async () => {
    await here();
    cloud.fail = { status: 500 };
    keep();
    await pass(120_000);
    expect(storedFor(A)).toHaveLength(0);
    expect(document.body.textContent).not.toContain('in your account now');
    cloud.fail = null;
    act(() => updateDashboard('b1', { name: 'Porto' }));
    await settled();
    expect(storedFor(A)).toHaveLength(1);
  });
});

/**
 * Dashboards keep the backend sleepable (CLAUDE.md): no tile reads on a timer. A board left open for hours in a
 * visible tab reads nothing after its first view; each tile reads when it first comes on screen, on Refresh, and on a
 * return (focus, visibility) once its data is older than its tool's cadence (a price: one minute), only while on screen.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installInViewObserver } from '../ds/ds.testkit';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn(), sendChatMessage: vi.fn() }));
vi.mock('../../services/chatApi', () => api);
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'member-1' } }) }));
vi.mock('../../services/chatStorage', () => ({ listChatSessions: async () => [], getChatMemory: () => ({}) }));
vi.mock('../../services/smartPicks', () => ({ deriveSmartPicks: () => [], tileKey: () => 'key' }));
vi.mock('./artifacts/ChatArtifacts', () => ({
  renderArtifactNode: (a: { data: { symbol: string; price: number } }) => (
    <div data-testid={`card-${a.data.symbol}`}>price {a.data.price}</div>
  )
}));

import { createDashboard } from '../../services/customDashboards';
import { clearTileCache } from '../../services/board/tileCache';
import { tileStore } from './board/tileStore';
import { DashboardsView } from './DashboardsView';

const NOW = Date.parse('2026-11-26T12:00:00Z');
let price = 1;
const calls = () => api.refreshArtifact.mock.calls.map((c) => (c[1] as { symbol: string }).symbol);
const focus = async () => {
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
};
const flush = () => act(async () => {});
const board = (symbols: string[]) =>
  createDashboard(
    'Desk',
    undefined,
    symbols.map((symbol) => ({ tool: 'get_stock', args: { symbol }, label: symbol, density: 'detailed' as const, size: 'l' as const }))
  );

const nativeScroll = Element.prototype.scrollIntoView;
beforeEach(() => {
  // jsdom has no scrollIntoView (a tile that was just added is brought into view).
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  void clearTileCache();
  tileStore.reset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  price = 1;
  api.refreshArtifact.mockReset().mockImplementation(async (_tool: string, args: { symbol: string }) => ({
    artifacts: [{ type: 'stock_quote', data: { symbol: args.symbol, price } }],
    asOf: new Date(Date.now()).toISOString()
  }));
});
afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = nativeScroll;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('DashboardsView: sleepable tiles', () => {
  it('reads each tile once on first view, then nothing for hours in a visible tab', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    board(['AAA', 'BBB']);
    render(<DashboardsView />);
    await flush();
    expect(calls().sort()).toEqual(['AAA', 'BBB']);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    });
    expect(api.refreshArtifact).toHaveBeenCalledTimes(2);
  });

  it('a return reads again only once a tile is older than its cadence (a price: one minute)', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    board(['AAA']);
    render(<DashboardsView />);
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + 59_000);
    await focus();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    price = 2;
    vi.setSystemTime(NOW + 60_000);
    await focus();
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('card-AAA')).toHaveTextContent('price 2');
  });

  it('only tiles on screen read: one scrolled away waits until it comes into view', async () => {
    const io = installInViewObserver();
    board(['AAA', 'BBB']);
    render(<DashboardsView />);
    await flush();
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    const tiles = screen.getAllByRole('article');
    act(() => io.report(tiles[0], true));
    act(() => io.report(tiles[1], false));
    await flush();
    expect(calls()).toEqual(['AAA']);
    vi.setSystemTime(NOW + 10 * 60_000);
    await focus();
    await flush();
    // AAA is on screen and stale; BBB is still off screen and asks for nothing.
    expect(calls()).toEqual(['AAA', 'AAA']);
    act(() => io.report(tiles[1], true));
    await flush();
    expect(calls()).toEqual(['AAA', 'AAA', 'BBB']);
  });

  it('Refresh in the tile menu reads at once, and a failed read keeps the last data', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    board(['AAA']);
    render(<DashboardsView />);
    await flush();
    api.refreshArtifact.mockRejectedValueOnce(new Error('upstream down'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Options for AAA' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }));
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('card-AAA')).toHaveTextContent('price 1');
    expect(screen.getByText(/Couldn’t refresh/)).toBeInTheDocument();
  });
});

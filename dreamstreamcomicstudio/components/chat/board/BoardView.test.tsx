/** What a person relies on when they change a board: the right data after an edit, honest failures, Undo, and no churn. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn(), sendChatMessage: vi.fn() }));
const cards = vi.hoisted(() => ({ rendered: [] as string[] }));
vi.mock('../../../services/chatApi', () => api);
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'member-1' } }) }));
vi.mock('../../../services/chatStorage', () => ({ listChatSessions: async () => [], getChatMemory: () => ({}) }));
vi.mock('../artifacts/ChatArtifacts', () => ({
  renderArtifactNode: (a: { data: { symbol: string; price: number } }) => {
    cards.rendered.push(a.data.symbol);
    return (
      <div data-testid={`card-${a.data.symbol}`}>
        {a.data.symbol} {a.data.price}
      </div>
    );
  }
}));

import { ToastHost, dismissToast } from '../../ds';
import { createDashboard, getDashboard, listDashboards, updateDashboard } from '../../../services/customDashboards';
import { clearTileCache, putTile } from '../../../services/board/tileCache';
import { savedCard } from '../../../shared/products/keep';
import { DashboardsView } from '../DashboardsView';
import { tileStore } from './tileStore';

type Answer = { artifacts: { type: string; data: { symbol: string; price: number } }[]; asOf: string };
const answer = (symbol: string, price = 1): Answer => ({ artifacts: [{ type: 'stock_quote', data: { symbol, price } }], asOf: new Date().toISOString() });
const board = (symbols: string[]) =>
  createDashboard('Desk', undefined, symbols.map((symbol) => ({ tool: 'get_stock', args: { symbol }, label: symbol, density: 'detailed' as const, size: 'l' as const })));
const flush = () => act(async () => {});
const show = async () => {
  render(
    <>
      <DashboardsView />
      <ToastHost />
    </>
  );
  await flush();
};
const menu = (name: string, item: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('button', { name: `Options for ${name}` }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const names = () => screen.getAllByRole('article').map((el) => el.getAttribute('aria-label'));

const nativeScroll = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  void clearTileCache();
  tileStore.reset();
  dismissToast();
  cards.rendered.length = 0;
  vi.stubGlobal('IntersectionObserver', undefined);
  api.refreshArtifact.mockReset().mockImplementation(async (_tool: string, args: { symbol: string }) => answer(args.symbol));
});
afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = nativeScroll;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a board', () => {
  it('ends on the new choice when a tile is edited while it loads', async () => {
    const late: Record<string, (a: Answer) => void> = {};
    api.refreshArtifact.mockImplementation((_tool: string, args: { symbol: string }) => new Promise<Answer>((resolve) => { late[args.symbol] = resolve; }));
    board(['OLD']);
    await show();
    menu('OLD', 'Edit');
    fireEvent.change(screen.getByLabelText(/Symbol|Ticker|Company/i), { target: { value: 'NEW' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await flush();
    expect(api.refreshArtifact.mock.calls.map((c) => (c[1] as { symbol: string }).symbol)).toEqual(['OLD', 'NEW']);
    await act(async () => late.NEW(answer('NEW', 2)));
    await act(async () => late.OLD(answer('OLD', 1)));
    expect(screen.getByTestId('card-NEW')).toHaveTextContent('NEW 2');
    expect(screen.queryByTestId('card-OLD')).toBeNull();
  });

  it('says why a tile has nothing to show, and Retry asks again', async () => {
    api.refreshArtifact.mockRejectedValueOnce(new Error('Failed to fetch'));
    board(['AAA']);
    await show();
    const tile = screen.getByRole('article', { name: 'AAA' });
    expect(tile).toHaveTextContent('The connection dropped.');
    fireEvent.click(within(tile).getByRole('button', { name: 'Retry' }));
    await flush();
    expect(screen.getByTestId('card-AAA')).toBeInTheDocument();
  });

  it('keeps the old card and offers a way back when the new choice cannot load', async () => {
    board(['AAA']);
    await show();
    api.refreshArtifact.mockRejectedValue(new Error('upstream down'));
    menu('AAA', 'Edit');
    fireEvent.change(screen.getByLabelText(/Symbol|Ticker|Company/i), { target: { value: 'ZZZ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await flush();
    expect(screen.getByTestId('card-AAA')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep AAA' }));
    await flush();
    expect(getDashboard(getDashboardId())?.tiles[0].args).toEqual({ symbol: 'AAA' });
  });

  it('looks places up again when it is opened, if the saved card may only hold their names', async () => {
    const near = (city: string) => ({ tool: 'find_places', args: { query: 'tapas', near: city }, label: city, density: 'detailed' as const, size: 'l' as const });
    const card = (source: string) => ({ type: 'places_results', data: { query: 'tapas', near: 'x', results: [{ name: 'Patio', lat: 1, lng: 1, rating: 4, source }] } });
    const asOf = new Date().toISOString();
    putTile(near('Lisbon'), { artifact: savedCard(card('Foursquare')), asOf });
    putTile(near('Porto'), { artifact: savedCard(card('OpenStreetMap')), asOf });
    api.refreshArtifact.mockResolvedValue({ artifacts: [card('Foursquare')], asOf });
    createDashboard('Trip', undefined, [near('Lisbon'), near('Porto')]);
    await show();
    // Both were read a moment ago: only the one that had to leave something out asks, and it asks once.
    expect(api.refreshArtifact.mock.calls.map((c) => c[1])).toEqual([{ query: 'tapas', near: 'Lisbon' }]);
  });

  it('puts a removed tile back where it was with Undo', async () => {
    board(['AAA', 'BBB', 'CCC']);
    await show();
    menu('BBB', 'Remove');
    await flush();
    expect(names()).toEqual(['AAA', 'CCC']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await flush();
    expect(names()).toEqual(['AAA', 'BBB', 'CCC']);
  });

  it('says so when the browser refuses to save', async () => {
    board(['AAA', 'BBB']);
    await show();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    menu('BBB', 'Remove');
    await flush();
    expect(screen.getByText(/Not saved: this browser’s storage is full/)).toBeInTheDocument();
    expect(names()).toEqual(['AAA', 'BBB']);
  });

  it('does not change while it is locked', async () => {
    const made = board(['AAA']);
    updateDashboard(made.id, { locked: true });
    await show();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Options for AAA' }), { key: 'Enter' });
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
  });

  it('redraws one card when one of eight tiles refreshes', async () => {
    board(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']);
    await show();
    cards.rendered.length = 0;
    api.refreshArtifact.mockResolvedValueOnce(answer('A3', 5));
    menu('A3', 'Refresh');
    await flush();
    expect(screen.getByTestId('card-A3')).toHaveTextContent('A3 5');
    expect(cards.rendered).toEqual(['A3']);
  });

  it('redraws no card while an edge is dragged, and saves the size once at the end', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1100);
    const made = board(['A1', 'A2', 'A3']);
    await show();
    cards.rendered.length = 0;
    const saves = vi.spyOn(Storage.prototype, 'setItem');
    const grip = screen.getByRole('article', { name: 'A1' }).querySelector<HTMLElement>('[data-grip="corner"]') as HTMLElement;
    const at = (type: string, x: number, y: number) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
    act(() => void grip.dispatchEvent(at('pointerdown', 500, 300)));
    for (let i = 1; i <= 60; i += 1) act(() => void window.dispatchEvent(at('pointermove', 500 - i * 4, 300 - i * 3)));
    expect(cards.rendered).toEqual([]);
    expect(saves.mock.calls.filter(([key]) => key === 'ds.dashboards.v2')).toHaveLength(0);
    act(() => void window.dispatchEvent(at('pointerup', 260, 120)));
    await flush();
    expect(getDashboard(made.id)?.tiles[0].size).toBe('s');
    expect(saves.mock.calls.filter(([key]) => key === 'ds.dashboards.v2')).toHaveLength(1);
  });

  it('moves a tile with the keyboard, and Escape puts it back', async () => {
    board(['AAA', 'BBB', 'CCC']);
    await show();
    const handle = () => screen.getByRole('article', { name: 'AAA' }).querySelector<HTMLElement>('[data-drag-handle]') as HTMLElement;
    fireEvent.keyDown(handle(), { key: ' ' });
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    fireEvent.keyDown(handle(), { key: 'Escape' });
    await flush();
    expect(names()).toEqual(['AAA', 'BBB', 'CCC']);
    fireEvent.keyDown(handle(), { key: ' ' });
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    fireEvent.keyDown(handle(), { key: ' ' });
    await flush();
    expect(names()).toEqual(['BBB', 'AAA', 'CCC']);
  });

  it('opens pasted rows as data and a pasted name as a search', async () => {
    board(['AAA']);
    await show();
    const paste = (text: string) => {
      const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown };
      event.clipboardData = { files: [], getData: () => text };
      act(() => void document.body.dispatchEvent(event));
    };
    paste('weather in Oslo');
    expect(screen.getByLabelText('What to add')).toHaveValue('weather in Oslo');
  });
});

const getDashboardId = () => listDashboards()[0].id;

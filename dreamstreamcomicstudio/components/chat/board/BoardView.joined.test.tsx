/** The living board with its real parts: the bar, the brief, the strip, the import sheet and the person's own tiles, with only the network stubbed. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn(), sendChatMessage: vi.fn() }));
const mail = vi.hoisted(() => ({ fetchConnections: vi.fn(), connectGoogleServices: vi.fn(), fetchEmails: vi.fn() }));
vi.mock('../../../services/chatApi', () => api);
vi.mock('../../../services/connectorsApi', () => ({ fetchConnections: mail.fetchConnections, connectGoogleServices: mail.connectGoogleServices }));
vi.mock('../../../services/emailApi', () => ({ fetchEmails: mail.fetchEmails }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'member-1' } }) }));
vi.mock('../../../services/chatStorage', () => ({ listChatSessions: async () => [], getChatMemory: () => ({}) }));

import type { NewTile } from '../../../shared/board/types';
import { personalTile } from '../../../shared/board/tileKinds';
import { reportAccountCopy } from '../../../services/board/accountCopy';
import { boardHistory } from '../../../services/board/commit';
import { setBoardSessionUser } from '../../../services/board/owner';
import { createDataset, listDatasets, removeDataset, resetDatasetsForTests } from '../../../services/board/datasets';
import { signalsFor } from '../../../services/board/signals';
import { createDashboard, getDashboard, updateDashboard } from '../../../services/customDashboards';
import { clearTileCache } from '../../../services/board/tileCache';
import { dayOf } from '../../../shared/board/data/dates';
import { ToastHost, dismissToast } from '../../ds';
import { DashboardsView } from '../DashboardsView';
import { BOARD_BAR_ROOM } from './agent/BoardAgentBar';
import { sampleData, sampleMails } from './boardSamples';
import { resetMailForTests } from './data/MailTile';
import { tileStore } from './tileStore';

const wait = { timeout: 8000 };
const data = sampleData(new Date());
let id = '';
const show = async (tiles: NewTile[], more?: Parameters<typeof createDashboard>[3], name = 'Desk') => {
  id = createDashboard(name, undefined, tiles, more).id;
  render(
    <>
      <DashboardsView />
      <ToastHost />
    </>
  );
  await act(async () => {});
};
const tiles = () => getDashboard(id)?.tiles ?? [];
const slot = (tileId: string) => document.querySelector<HTMLElement>(`[data-tile-id="${tileId}"]`)!;
const stock = (symbol: string): NewTile => ({ tool: 'get_stock', args: { symbol }, label: symbol, density: 'compact', size: 's' });
const menu = (name: string, item: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};

const nativeScroll = Element.prototype.scrollIntoView;
const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockReset();
  Element.prototype.scrollIntoView = function (this: Element, how?: unknown) { scrolled(this, how); };
  window.localStorage.clear();
  void clearTileCache();
  resetDatasetsForTests();
  resetMailForTests();
  tileStore.reset();
  dismissToast();
  vi.stubGlobal('IntersectionObserver', undefined);
  mail.fetchConnections.mockReset().mockResolvedValue([]);
  mail.fetchEmails.mockReset();
  api.refreshArtifact.mockReset().mockImplementation(async (_tool: string, args: { symbol?: string }) => ({ artifacts: [{ type: 'stock_quote', data: { symbol: args.symbol ?? 'X', price: 100, changePct: 1 } }], asOf: new Date().toISOString() }));
});
afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = nativeScroll;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a living board', { timeout: 20_000 }, () => {
  it('has the bar inside the page that scrolls, with room kept for it, and every tile can be pointed at', async () => {
    await show([stock('AAA')]);
    const bar = screen.getByRole('textbox', { name: 'Change this board, or ask about it' });
    const page = bar.closest(`.${BOARD_BAR_ROOM.split(' ')[0].replace(/[[\]().+,]/g, (c) => `\\${c}`)}`);
    expect(page).not.toBeNull();
    expect(page).toContainElement(slot(tiles()[0].id));
  });

  it('counts opening and refreshing a tile, and a failure that is the tile’s own', async () => {
    await show([stock('AAA')]);
    const [tile] = tiles();
    menu('Options for AAA', 'Open');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    api.refreshArtifact.mockRejectedValue(new Error('upstream down'));
    menu('Options for AAA', 'Refresh');
    await act(async () => {});
    const noted = signalsFor(id).tiles[tile.id];
    expect(noted.opens).toHaveLength(1);
    expect(noted.refreshes).toHaveLength(1);
    expect(noted.failures).toHaveLength(1);
  });

  it('does not hold being offline against a tile', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    api.refreshArtifact.mockRejectedValue(new Error('Failed to fetch'));
    await show([stock('AAA')]);
    await waitFor(() => expect(screen.getByText(/You are offline$/)).toBeInTheDocument());
    expect(signalsFor(id).tiles[tiles()[0].id]?.failures ?? []).toHaveLength(0);
  });

  it('shows the person’s own rows in one card, and the brief talks about them', async () => {
    createDataset('ledger', { data: data.ledger });
    createDataset('study', { data: data.study });
    await show([personalTile('my_money', 'month'), personalTile('my_study', 'deadlines')], { purpose: { kind: 'day', source: 'you' } });
    const money = screen.getByRole('article', { name: 'Spending this month' });
    await within(money).findByRole('button', { name: 'Earlier month' }, wait);
    // One card, one name: the tile's own head has moved into the board's header.
    expect(within(money).getAllByRole('heading')).toHaveLength(1);
    expect(money.querySelectorAll('section[data-personal-tile]')).toHaveLength(0);
    const brief = await waitFor(() => {
      const el = document.querySelector('[data-slot="board-brief"] p');
      expect(el).not.toBeNull();
      return el!;
    }, wait);
    expect(brief.textContent).toMatch(/Lab report|exam|insurance|Rent|spent/i);
  });

  it('gives the handle’s room to a tile’s own buttons on the smallest phones, and the keyboard still finds the handle', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 359px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    await show([personalTile('my_money', 'month'), stock('AAA')]);
    expect(screen.getByRole('button', { name: 'Move Spending this month' })).toHaveClass('sr-only', 'focus-visible:not-sr-only');
    expect(screen.getByRole('button', { name: 'Move AAA' })).not.toHaveClass('sr-only');
  });

  it('lets the page scroll on when the pointer is over a tile with a list in it', async () => {
    createDataset('ledger', { data: data.ledger });
    await show([personalTile('my_money', 'upcoming'), stock('AAA')]);
    await within(screen.getByRole('article', { name: 'Upcoming bills' })).findByText('Rent', {}, wait);
    for (const tile of tiles()) expect(slot(tile.id).querySelector('[class*="overscroll-contain"]')).toBeNull();
  });

  it('talks about mail that needs an answer while the mail tile is on the board, and keeps none of it', async () => {
    const sample = sampleMails(new Date());
    mail.fetchConnections.mockResolvedValue([{ id: 'g1', connectorId: 'gmail', status: 'connected', accountIdentifier: sample.me[0] }]);
    mail.fetchEmails.mockResolvedValue({ emails: sample.mails });
    await show([personalTile('important_mail')], { purpose: { kind: 'inbox', source: 'you' } });
    await waitFor(() => expect(document.querySelector('[data-slot="board-brief"]')?.textContent).toMatch(/emails? needs? you/), wait);
    const kept = JSON.stringify({ ...window.localStorage });
    for (const m of sample.mails) expect(kept).not.toContain(m.subject);
  });

  it('writes down what a new tile was asked with, once', async () => {
    const start = `${dayOf(new Date()).slice(0, 4)}-12-30`;
    await show(
      [personalTile('my_pad', 'note', { args: { text: 'buy milk' } }), personalTile('my_trip', 'today', { args: { destination: 'Lisbon' } }), personalTile('my_trip', 'packing', { args: { destination: 'Lisbon' } })],
      { purpose: { kind: 'trip', subject: 'Lisbon', start, end: start, source: 'you' } }
    );
    await waitFor(() => expect(tiles().every((t) => !Object.keys(t.args).length)).toBe(true));
    expect(await screen.findByDisplayValue('buy milk', {}, wait)).toBeInTheDocument();
    expect(listDatasets('pad')[0].data.notes).toHaveLength(1);
    expect(listDatasets('trip').map((d) => [d.data.destination, d.data.start])).toEqual([['Lisbon', start]]);
    expect(boardHistory(id)).toHaveLength(0);
  });

  describe('a board that was saved on another day or device', () => {
    const me = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    /** As the browser holds it when the page opens: nobody has changed it here yet. */
    const open = async (more: object = {}) => {
      id = `saved-${Math.random()}`;
      const board = { id, name: 'Desk', createdAt: '2026-01-01T00:00:00.000Z', editedAt: '2026-01-02T00:00:00.000Z', rev: 2, ownerUserId: me, tiles: [{ id: `t-${id}`, ...personalTile('my_pad', 'note', { args: { text: 'buy milk' } }) }], ...more };
      window.localStorage.setItem('ds.dashboards.v2', JSON.stringify({ boards: [board] }));
      setBoardSessionUser(me);
      render(<DashboardsView />);
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    };
    afterEach(() => {
      cleanup();
      setBoardSessionUser(null);
      reportAccountCopy(null);
    });

    it('is written down only after the account was heard, and that is not an edit', async () => {
      await open();
      expect(tiles()[0].args).toEqual({ text: 'buy milk' });
      act(() => reportAccountCopy(me));
      await waitFor(() => expect(tiles()[0].args).toEqual({}));
      expect(listDatasets('pad')[0].data.notes).toHaveLength(1);
      expect(getDashboard(id)).toMatchObject({ rev: 3, editedAt: '2026-01-02T00:00:00.000Z' });
    });

    it('stays exactly as it is while it is locked', async () => {
      reportAccountCopy(me);
      await open({ locked: true });
      expect(getDashboard(id)).toMatchObject({ rev: 2, tiles: [{ args: { text: 'buy milk' } }] });
    });
  });

  const say = async (text: string) => {
    const bar = screen.getByRole('textbox', { name: /^(?:Change this board|What do you want)/ });
    fireEvent.change(bar, { target: { value: text } });
    await act(async () => {
      fireEvent.submit((bar as HTMLInputElement).form!);
    });
  };

  it('opens the tile’s own field with the words the bar could not read', async () => {
    createDataset('holdings', { data: data.holdings });
    await show([{ ...personalTile('my_holdings', 'summary'), size: 'l' }]);
    await say('add NVDA to my holdings');
    const field = await screen.findByRole('textbox', { name: 'Add a holding' }, wait);
    expect(slot(tiles()[0].id)).toContainElement(field);
    expect(field).toHaveValue('NVDA');
    expect(field).toHaveFocus();
    // In the middle of the screen, where the bar's message does not cover it.
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith(field, expect.objectContaining({ block: 'center' })));
    fireEvent.change(field, { target: { value: '2 NVDA at 900' } });
    fireEvent.submit((field as HTMLInputElement).form!);
    expect(listDatasets('holdings')[0].data.lots.some((l) => l.symbol === 'NVDA' && l.shares === 2 && l.costPerShare === 900)).toBe(true);
  });

  it('leaves the reason to the bar when the field covers the tile’s header, until Enter is pressed too early', async () => {
    createDataset('holdings', { data: data.holdings });
    await show([{ ...personalTile('my_holdings', 'summary'), size: 'm' }]);
    await say('add NVDA to my holdings');
    const field = await screen.findByRole('textbox', { name: 'Add a holding' }, wait);
    const hint = () => within(slot(tiles()[0].id)).queryByRole('alert');
    expect(screen.getByText(/is not added yet\. Give the shares and the symbol/)).toBeInTheDocument();
    expect(hint()).toBeNull();
    fireEvent.submit((field as HTMLInputElement).form!);
    expect(hint()).toHaveTextContent('Give the shares and the symbol');
  });

  it('opens a tile that is too small for a field', async () => {
    createDataset('holdings', { data: data.holdings });
    await show([{ ...personalTile('my_holdings', 'summary'), size: 's' }]);
    await say('add NVDA to my holdings');
    const field = await screen.findByRole('textbox', { name: 'Add a holding' }, wait);
    expect(screen.getByRole('dialog')).toContainElement(field);
    expect(field).toHaveValue('NVDA');
  });

  it('turns a note that is already open to the one just written', async () => {
    createDataset('pad', { data: { ...data.pad, notes: [{ id: 'n1', text: 'an older note' }] } });
    await show([{ ...personalTile('my_pad', 'note'), size: 'l' }]);
    expect(await screen.findByDisplayValue('an older note', {}, wait)).toBeInTheDocument();
    await say('add a note: the plumber comes at 9');
    expect(await screen.findByDisplayValue('the plumber comes at 9', {}, wait)).toBeInTheDocument();
    expect(tiles()).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByDisplayValue('the plumber comes at 9')).toBeNull());
    expect(await screen.findByDisplayValue('an older note', {}, wait)).toBeInTheDocument();
  });

  it('marks the money tiles of the other boards too, and takes the mark off with the last row', async () => {
    const other = createDashboard('Other', undefined, [personalTile('my_money', 'upcoming')]).id;
    const { id: ledger } = createDataset('ledger', { data: data.ledger }).dataset;
    await show([personalTile('my_money', 'month')]);
    const marks = () => [tiles()[0].hasRows, getDashboard(other)!.tiles[0].hasRows];
    await waitFor(() => expect(marks()).toEqual([true, true]));
    act(() => void removeDataset(ledger));
    await waitFor(() => expect(marks()).toEqual([undefined, undefined]));
  });

  it('marks a locked board too, and that is the only thing it changes there', async () => {
    const locked = createDashboard('Locked', undefined, [personalTile('my_money', 'upcoming')]).id;
    updateDashboard(locked, { locked: true });
    const before = getDashboard(locked)!;
    createDataset('ledger', { data: data.ledger });
    await show([personalTile('my_money', 'month')]);
    await waitFor(() => expect(getDashboard(locked)!.tiles[0].hasRows).toBe(true));
    const { hasRows: _mark, ...tile } = getDashboard(locked)!.tiles[0];
    expect(getDashboard(locked)).toMatchObject({ locked: true, editedAt: before.editedAt });
    expect(tile).toEqual(before.tiles[0]);
  });

  it('lets one of the person’s own tiles show something else', async () => {
    await show([personalTile('my_money', 'month')]);
    menu('Options for Spending this month', 'Edit');
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'upcoming' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(tiles()[0]).toMatchObject({ view: 'upcoming', label: 'Upcoming bills' });
  });

  it('has the choice of how much it may tidy itself in the board menu', async () => {
    await show([stock('AAA')]);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Board options' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: /Tidy this board/ }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Do it for me/ }));
    expect(getDashboard(id)?.tidy).toBe('auto');
  });
});

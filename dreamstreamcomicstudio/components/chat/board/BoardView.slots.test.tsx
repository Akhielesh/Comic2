/** The parts other files fill in (suggestions, plain words, import) reach the board: applied, read again, undoable. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardAgentBarProps, ImportSheetProps, SuggestionStripProps } from './slots';

interface Parts {
  strip: SuggestionStripProps;
  bar: BoardAgentBarProps;
  sheet: ImportSheetProps;
}

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn(), sendChatMessage: vi.fn() }));
const slots = vi.hoisted(() => ({}) as Parts);
vi.mock('../../../services/chatApi', () => api);
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'member-1' } }) }));
vi.mock('../../../services/chatStorage', () => ({ listChatSessions: async () => [], getChatMemory: () => ({}) }));
vi.mock('./SuggestionStrip', () => ({ SuggestionStrip: (p: SuggestionStripProps) => { slots.strip = p; return null; } }));
vi.mock('./agent/BoardAgentBar', () => ({ BOARD_BAR_ROOM: '', BoardAgentBar: (p: BoardAgentBarProps) => { slots.bar = p; return null; } }));
vi.mock('./import/ImportSheet', () => ({ ImportSheet: (p: ImportSheetProps) => { slots.sheet = p; return null; } }));

import { boardHistory, commitOps, undoChange } from '../../../services/board/commit';
import { personalTile } from '../../../shared/board/tileKinds';
import { createDashboard, getDashboard } from '../../../services/customDashboards';
import { clearTileCache } from '../../../services/board/tileCache';
import { ToastHost, dismissToast } from '../../ds';
import { DashboardsView } from '../DashboardsView';
import { tileStore } from './tileStore';

const flush = () => act(async () => {});
let id = '';
const tiles = () => getDashboard(id)?.tiles ?? [];

const nativeScroll = Element.prototype.scrollIntoView;
beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  void clearTileCache();
  tileStore.reset();
  dismissToast();
  vi.stubGlobal('IntersectionObserver', undefined);
  api.refreshArtifact.mockReset().mockImplementation(async (_tool: string, args: { symbol: string }) => ({ artifacts: [{ type: 'stock_quote', data: { symbol: args.symbol, price: 1 } }], asOf: new Date().toISOString() }));
  id = createDashboard('Desk', undefined, [{ tool: 'get_stock', args: { symbol: 'AAA' }, label: 'AAA', density: 'compact' }]).id;
  render(
    <>
      <DashboardsView />
      <ToastHost />
    </>
  );
  await flush();
});
afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = nativeScroll;
  vi.unstubAllGlobals();
});

describe('the parts of a board', () => {
  it('tells every part about every tile', () => {
    expect(Object.keys(slots.strip.summaries)).toEqual([tiles()[0].id]);
    expect(Object.keys(slots.bar.summaries)).toEqual([tiles()[0].id]);
  });

  it('applies a suggestion in its own name and leaves the receipt to the strip', async () => {
    const add = { tool: 'get_weather', args: { location: 'Oslo' }, label: 'Oslo weather', density: 'compact' as const };
    act(() => slots.strip.onApply({ id: 's1', rule: 'r', subject: 'x', title: 'Add Oslo weather', reason: 'You leave on Friday', ops: [{ op: 'add', tile: add }], score: 1, when: 'now' }));
    await flush();
    expect(tiles().map((t) => [t.label, t.by])).toEqual([['AAA', undefined], ['Oslo weather', 'suggestion']]);
    expect(boardHistory(id)[0]).toMatchObject({ by: 'suggestion' });
    // The strip says what happened and holds the Undo; a second one from the board would say it twice.
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByRole('article', { name: 'Oslo weather' }).closest('[data-lit]')).not.toBeNull();
    act(() => void undoChange(id));
    expect(tiles()).toHaveLength(1);
  });

  it('reads and outlines the tiles a command changed, and leaves the receipt to the bar', async () => {
    api.refreshArtifact.mockClear();
    const [tile] = tiles();
    const result = commitOps(id, [{ op: 'update', tileId: tile.id, args: { symbol: 'BBB' }, label: 'BBB' }], { by: 'ai' });
    await act(async () => slots.bar.onResult({ kind: 'applied', receipt: 'Changed AAA to BBB', entryId: result.entry?.id, changedTileIds: [tile.id], touchedTileIds: [tile.id] }));
    expect(api.refreshArtifact.mock.calls.map((c) => (c[1] as { symbol: string }).symbol)).toEqual(['BBB']);
    expect(document.querySelector(`[data-tile-id="${tile.id}"]`)).toHaveAttribute('data-lit');
    expect(screen.queryByText('Changed AAA to BBB')).toBeNull();
  });

  it('shows where a tile was resized without reading it again', async () => {
    api.refreshArtifact.mockClear();
    const [tile] = tiles();
    const result = commitOps(id, [{ op: 'size', tileId: tile.id, size: 'l' }], { by: 'you' });
    expect(result).toMatchObject({ changedTileIds: [], touchedTileIds: [tile.id] });
    await act(async () => slots.bar.onResult({ kind: 'applied', receipt: 'Resized AAA', entryId: result.entry?.id, changedTileIds: result.changedTileIds, touchedTileIds: result.touchedTileIds }));
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    expect(document.querySelector(`[data-tile-id="${tile.id}"]`)).toHaveAttribute('data-lit');
  });

  it('outlines the tiles an answer is about', () => {
    const [tile] = tiles();
    const el = document.querySelector(`[data-tile-id="${tile.id}"]`)!;
    expect(el).not.toHaveAttribute('data-lit');
    act(() => slots.bar.onResult({ kind: 'answer', text: 'AAA is at 1', tileIds: [tile.id] }));
    expect(el).toHaveAttribute('data-lit');
  });

  it('goes to a board the bar just made', async () => {
    const made = createDashboard('Trip to Oslo', undefined, [{ tool: 'get_stock', args: { symbol: 'CCC' }, label: 'CCC', density: 'compact' }]).id;
    act(() => slots.bar.onResult({ kind: 'created', receipt: 'Made Trip to Oslo', boardId: made }));
    await flush();
    expect(screen.getByRole('heading', { level: 1, name: 'Trip to Oslo' })).toBeInTheDocument();
  });

  it('shows imported data on every tile that waits for it, or on a new one', async () => {
    act(() => slots.sheet.onDone('data-1', 'ledger'));
    expect(tiles()[1]).toMatchObject({ tool: 'my_money', view: 'month', datasetId: 'data-1' });
    commitOps(id, [{ op: 'add', tile: personalTile('my_trip', 'today') }, { op: 'add', tile: personalTile('my_trip', 'packing') }], { by: 'you' });
    await flush();
    act(() => slots.sheet.onDone('data-2', 'trip'));
    expect(tiles()).toHaveLength(4);
    expect(tiles().slice(2).map((t) => t.datasetId)).toEqual(['data-2', 'data-2']);
  });

  it('opens the import sheet for a table dropped on the board', () => {
    const table = 'Date,Amount\n2026-11-01,12.40\n2026-11-02,8.00';
    const board = screen.getByRole('article', { name: 'AAA' });
    fireEvent.drop(board, { dataTransfer: { types: ['text/plain'], files: [], getData: () => table } });
    expect(slots.sheet).toMatchObject({ open: true, initialText: table });
  });

  it('leaves a drop alone while something is open over the board', () => {
    const board = screen.getByRole('article', { name: 'AAA' });
    const first = 'Date,Amount\n2026-11-01,12.40\n2026-11-02,8.00';
    const drop = (text: string) => ({ dataTransfer: { types: ['text/plain'], files: [], getData: () => text, dropEffect: 'copy' } });
    fireEvent.drop(board, drop(first));
    // The sheet is drawn inside the board, so a drop on it reaches the board's own handlers too.
    fireEvent.dragOver(board, drop('a\nb'));
    expect(screen.queryByText(/Drop/)).toBeNull();
    fireEvent.drop(board, drop('a\nb'));
    expect(slots.sheet).toMatchObject({ open: true, initialText: first });
  });
});

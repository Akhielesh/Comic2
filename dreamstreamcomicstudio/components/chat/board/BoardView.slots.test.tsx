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
vi.mock('./agent/BoardAgentBar', () => ({ BoardAgentBar: (p: BoardAgentBarProps) => { slots.bar = p; return null; } }));
vi.mock('./import/ImportSheet', () => ({ ImportSheet: (p: ImportSheetProps) => { slots.sheet = p; return null; } }));

import { commitOps } from '../../../services/board/commit';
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

  it('applies a suggestion, marks who made it, and takes it back with Undo', async () => {
    const add = { tool: 'get_weather', args: { location: 'Oslo' }, label: 'Oslo weather', density: 'compact' as const };
    act(() => slots.strip.onApply({ id: 's1', rule: 'r', subject: 'x', title: 'Add Oslo weather', reason: 'You leave on Friday', ops: [{ op: 'add', tile: add }], score: 1, when: 'now' }));
    await flush();
    expect(tiles().map((t) => [t.label, t.by])).toEqual([['AAA', undefined], ['Oslo weather', 'suggestion']]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(tiles()).toHaveLength(1);
  });

  it('reads the tiles a command changed and says what it did', async () => {
    api.refreshArtifact.mockClear();
    const [tile] = tiles();
    const result = commitOps(id, [{ op: 'update', tileId: tile.id, args: { symbol: 'BBB' }, label: 'BBB' }], { by: 'ai' });
    await act(async () => slots.bar.onResult({ kind: 'applied', receipt: 'Changed AAA to BBB', entryId: result.entry?.id, changedTileIds: [tile.id] }));
    expect(api.refreshArtifact.mock.calls.map((c) => (c[1] as { symbol: string }).symbol)).toEqual(['BBB']);
    expect(screen.getByText('Changed AAA to BBB')).toBeInTheDocument();
  });

  it('puts imported data on the tile that waits for it, or on a new one', async () => {
    act(() => slots.sheet.onDone('data-1', 'ledger'));
    expect(tiles()[1]).toMatchObject({ tool: 'my_money', datasetId: 'data-1' });
    commitOps(id, [{ op: 'add', tile: { tool: 'my_trip', args: {}, label: 'Trip', density: 'detailed' } }], { by: 'you' });
    await flush();
    act(() => slots.sheet.onDone('data-2', 'trip'));
    expect(tiles()).toHaveLength(3);
    expect(tiles()[2]).toMatchObject({ tool: 'my_trip', datasetId: 'data-2' });
  });

  it('opens the import sheet for a table dropped on the board', () => {
    const table = 'Date,Amount\n2026-11-01,12.40\n2026-11-02,8.00';
    const board = screen.getByRole('article', { name: 'AAA' });
    fireEvent.drop(board, { dataTransfer: { types: ['text/plain'], files: [], getData: () => table } });
    expect(slots.sheet).toMatchObject({ open: true, initialText: table });
  });
});

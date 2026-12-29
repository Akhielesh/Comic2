// @vitest-environment jsdom
// A board change asked for in chat happens once, says what it did, and can be undone.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardUpdate } from '../../../../shared/board/plan';
import type { ChatArtifactState } from '../../../../services/chatStorage';
import { createDashboard, getDashboard } from '../../../../services/customDashboards';
import { ArtifactTurnsContext, ChatArtifacts } from '../../artifacts/ChatArtifacts';
import { boardsArrived, resetArrivedForTests } from '../../../../services/board/arrived';
import { LiveBoardCard } from '../../artifacts/LiveBoardCard';
import { BoardUpdateCard } from './BoardUpdateCard';

const make = (name: string) =>
  createDashboard(name, '⚡', [
    { id: `${name}-aapl`, tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact' },
    { id: `${name}-gold`, tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', density: 'compact' }
  ]);
const update: BoardUpdate = { id: 'u1', board: 'Desk', changes: [{ do: 'remove', tile: 'gold' }] };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetArrivedForTests();
});
afterEach(cleanup);

describe('BoardUpdateCard', () => {
  it('makes the change once, however often the message is shown again', () => {
    const b = make('Desk');
    render(<BoardUpdateCard update={update} arrived />);
    expect(screen.getByRole('status').textContent).toContain('Removed Gold.');
    expect(getDashboard(b.id)!.tiles).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    cleanup();
    render(<BoardUpdateCard update={update} />);
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
    expect(screen.getByText('Change undone')).toBeTruthy();
  });

  it('asks which board when it cannot tell, and changes only that one', () => {
    const a = make('Desk');
    const b = make('Work');
    localStorage.removeItem('ds.dashboards.active.v1');
    render(<BoardUpdateCard update={{ id: 'u2', changes: [{ do: 'remove', tile: 'gold' }] }} arrived />);
    expect(getDashboard(a.id)!.tiles).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Work' }));
    expect(getDashboard(b.id)!.tiles).toHaveLength(1);
    expect(getDashboard(a.id)!.tiles).toHaveLength(2);
  });

  it('is what a live board message with a change in it shows, and the gallery copy touches nothing', async () => {
    const b = make('Desk');
    render(<LiveBoardCard data={{ key: 'k', name: 'Desk', tiles: [], update }} preview />);
    expect(await screen.findByText('Board changed')).toBeTruthy();
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
  });

  /** A chat turn holding the change, as Chat draws it. */
  const chat = (state?: Record<string, ChatArtifactState>, busy = false) => {
    const artifacts = [{ type: 'live_board', data: { key: 'k', name: 'Desk', tiles: [], update } }];
    const settle = vi.fn();
    const view = (b: boolean) => (
      <ArtifactTurnsContext.Provider value={{ turnFor: () => ({ sessionId: 's', turnId: 't', passed: false, busy: b, variant: 0, artifactState: state, settle }) }}>
        <ChatArtifacts artifacts={artifacts} />
      </ArtifactTurnsContext.Provider>
    );
    const { rerender } = render(view(busy));
    return { settle, artifacts, finish: () => rerender(view(false)) };
  };

  it('changes nothing when a saved chat is opened, and does it when asked', async () => {
    const b = make('Desk');
    const { settle } = chat();
    expect(await screen.findByText('Remove gold.')).toBeTruthy();
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
    expect(settle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Do it here' }));
    expect(getDashboard(b.id)!.tiles).toHaveLength(1);
    expect(settle).toHaveBeenCalledWith('0:0', expect.objectContaining({ status: 'done', result: { board: { status: 'applied', boardId: b.id, receipt: 'Removed Gold' } } }));
  });

  it('makes the change as the answer comes in, and keeps the outcome on the turn once the answer is whole', async () => {
    const b = make('Desk');
    boardsArrived([{ type: 'live_board', data: { key: 'k', name: 'Desk', tiles: [], update } }]);
    const { settle, finish } = chat(undefined, true);
    expect(await screen.findByText('Removed Gold.')).toBeTruthy();
    expect(getDashboard(b.id)!.tiles).toHaveLength(1);
    expect(settle).not.toHaveBeenCalled();
    finish();
    expect(settle).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(settle).toHaveBeenLastCalledWith('0:0', expect.objectContaining({ result: { board: expect.objectContaining({ status: 'undone' }) } }));
  });

  it('tells what was done on another device, and offers nothing to do again', async () => {
    const b = make('Desk');
    const { settle } = chat({ '0:0': { status: 'done', at: 1, result: { board: { status: 'applied', boardId: b.id, receipt: 'Removed Silver' } } } });
    expect(await screen.findByText('Removed Silver.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Do it here' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
    expect(settle).not.toHaveBeenCalled();
  });
});

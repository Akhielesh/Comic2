// @vitest-environment jsdom
// A board change asked for in chat happens once, says what it did, and can be undone.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BoardUpdate } from '../../../../shared/board/plan';
import { createDashboard, getDashboard } from '../../../../services/customDashboards';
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
});
afterEach(cleanup);

describe('BoardUpdateCard', () => {
  it('makes the change once, however often the message is shown again', () => {
    const b = make('Desk');
    render(<BoardUpdateCard update={update} />);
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
    render(<BoardUpdateCard update={{ id: 'u2', changes: [{ do: 'remove', tile: 'gold' }] }} />);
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
});

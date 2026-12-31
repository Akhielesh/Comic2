/** A card in the chat asked for a board, and the address still names the one that was open before. */
import React, { StrictMode, Suspense } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
const shown = vi.hoisted(() => ({ ids: [] as (string | undefined)[], part: null as Promise<void> | null }));
// A part of the board that is still on its way: React throws the first try away, with all it had read, and starts over.
vi.mock('./board/BoardView', async () => {
  const react = await import('react');
  return { BoardView: ({ board }: { board: { id: string } | null }) => {
    if (shown.part) react.use(shown.part);
    shown.ids.push(board?.id);
    return <p>{board?.id}</p>;
  } };
});

import { createDashboard, requestOpenDashboard } from '../../services/customDashboards';
import { DashboardsView } from './DashboardsView';

beforeEach(() => {
  window.localStorage.clear();
  shown.ids = [];
  shown.part = null;
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const View = () => <StrictMode><Suspense fallback={null}><DashboardsView /></Suspense></StrictMode>;

it('opens the board that was asked for, also when React has to build the view twice, and only that once', async () => {
  const [asked, before] = [createDashboard('Lisbon', undefined, []), createDashboard('Desk', undefined, [])];
  window.history.replaceState(null, '', `/?board=${before.id}`);
  requestOpenDashboard(asked.id);
  shown.part = new Promise((done) => setTimeout(done, 5));
  const first = await act(async () => render(<View />));
  await act(async () => shown.part!);
  expect(first.container.textContent).toBe(asked.id);
  expect(new Set(shown.ids)).toEqual(new Set([asked.id]));
  first.unmount();
  // The next visit goes by the address again.
  window.history.replaceState(null, '', `/?board=${before.id}`);
  const again = await act(async () => render(<View />));
  expect(again.container.textContent).toBe(before.id);
});

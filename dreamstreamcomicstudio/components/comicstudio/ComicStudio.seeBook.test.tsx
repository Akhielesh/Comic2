// "See your book" on the Pages tab, with the real board: it brings the chat on screen with the Book card in focus. The chip
// in the chat does the same for its own pane; on the board the chat may be out of sight.
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEmptyDoc, type ComicDoc } from '../../shared/comic/doc';
import { makeFakeStudio, resetUsageStatus, showDollarPrices } from './conversation/testing/fixtures';
import { ComicStudioShell } from './ComicStudio';
import { resetBackStack } from './mobile/backStack';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';

const doc = (): ComicDoc => {
  const d = createEmptyDoc('c1', 'Night ferry', 1);
  d.brief.premise = 'A ferry after midnight.';
  d.style = { ...d.style, status: 'drafted', spec: 'Ink', chosen: true };
  d.workPlan = { id: 'wp', kind: 'book', status: 'proposed', createdAt: 1, steps: [{ id: 'a', kind: 'pages', label: 'Draw 4 pages', usd: 0.32, count: 4, status: 'todo' }] };
  d.conversation = [
    { id: 'm1', role: 'user', text: 'A ferry comic', at: 1 },
    { id: 'm2', role: 'assistant', text: 'Here is your book.', at: 2, cards: [{ type: 'work_plan', id: 'cb', planId: 'wp', kind: 'book', steps: d.workPlan.steps }] }
  ];
  return d;
};
const pane = (id: 'chat' | 'board') => document.querySelector(`[data-pane="${id}"]`) as HTMLElement;

beforeEach(() => {
  window.localStorage.clear();
  resetBackStack();
  showDollarPrices();
});
afterEach(() => resetUsageStatus());

it('on a phone the board gives way to the chat, with the Book card in focus; nothing is spent', async () => {
  const studio = makeFakeStudio({ doc: doc(), tab: 'pages' });
  render(
    <FormFactorProvider value={formFactorFor({ w: 390, h: 844, coarse: true })}>
      <ComicStudioShell studio={studio} onBack={vi.fn()} />
    </FormFactorProvider>
  );
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));
  const tap = await waitFor(() => within(pane('board')).getByRole('button', { name: 'See your book' }), { timeout: 15_000 });
  fireEvent.click(tap);
  await waitFor(() => expect(pane('chat')).not.toHaveAttribute('inert'));
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-approval-open'));
  expect(studio.act).not.toHaveBeenCalled();
  expect(studio.send).not.toHaveBeenCalled();
}, 30_000);

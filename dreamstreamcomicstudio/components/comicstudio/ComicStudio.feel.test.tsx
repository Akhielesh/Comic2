// fn-feel in the studio shell (docs/features/comic-studio-motion.md § Studio feel): the needs-you moment plays only when an
// approval opens while you are in the comic (the tick, and the phone Chat tab's amber dot pops), never when a comic opens
// with one already waiting or on a comic switch; and the Board tab's count of pages drawn counts up through CountUp,
// plain under Save-Data. Synthetic comics only; the vibration API is stubbed.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ComicStudioController } from './useStudio';
import type { ComicDoc, Gate } from '../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, type FakeStudio } from './conversation/testing/fixtures';

vi.mock('./board/BoardPane', () => ({
  BoardPane: ({ studio }: { studio: ComicStudioController }) => <div data-testid="board">Board · {studio.tab}</div>
}));
vi.mock('../studio/kit/useMediaQuery', () => ({ useIsWide: () => false, useMediaQuery: () => false }));
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));

import { ComicStudioShell } from './ComicStudio';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import { __resetFeel, TICK_MS } from './mobile/feedback';

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const realConnection = Object.getOwnPropertyDescriptor(navigator, 'connection');
const GATE: Gate = {
  id: 'g1',
  action: { type: 'render_cover' },
  title: 'Draw the cover',
  summary: '',
  estimateUsd: 0.07,
  imageCount: 1,
  model: 'm',
  createdAt: 1,
  status: 'open',
  reason: 'policy'
};

const withGate = (doc: ComicDoc, open: boolean): ComicDoc => ({ ...doc, gate: open ? GATE : null });

let vibrate: ReturnType<typeof vi.fn>;
const ui = (studio: FakeStudio) => (
  <FormFactorProvider value={PHONE}>
    <ComicStudioShell studio={studio} onBack={vi.fn()} />
  </FormFactorProvider>
);
const nav = () => screen.getByRole('navigation', { name: 'Studio views' });
const chatDot = () => within(nav()).getByRole('button', { name: /^Chat/ }).querySelector<HTMLElement>('[data-nav-dot]');

beforeEach(() => {
  __resetFeel();
  showDollarPrices();
  window.localStorage.clear();
  resetBackStack();
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  if (realConnection) Object.defineProperty(navigator, 'connection', realConnection);
  else delete (navigator as unknown as { connection?: unknown }).connection;
});

describe('needs-you: an approval opening while you work', () => {
  it('closed → open in the same comic: one tick and the Chat tab’s amber dot pops', () => {
    const doc = makeSampleDoc();
    const { rerender } = render(ui(makeFakeStudio({ doc: withGate(doc, false) })));
    expect(vibrate).not.toHaveBeenCalled();
    rerender(ui(makeFakeStudio({ doc: withGate(doc, true) })));
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenLastCalledWith(TICK_MS);
    const dot = chatDot()!;
    expect(dot.dataset.navDot).toBe('amber');
    expect(dot.classList.contains('ds-pop')).toBe(true);
    // Its pop ends on its own; a re-render while it waits plays nothing more.
    dot.dispatchEvent(new Event('animationend'));
    rerender(ui(makeFakeStudio({ doc: withGate(doc, true) })));
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(chatDot()!.classList.contains('ds-pop')).toBe(false);
  });

  it('a comic that opens with an approval already waiting: the dot is there, still, and nothing buzzes', () => {
    render(ui(makeFakeStudio({ doc: withGate(makeSampleDoc(), true) })));
    expect(chatDot()!.dataset.navDot).toBe('amber');
    expect(chatDot()!.classList.contains('ds-pop')).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('switching to another comic whose approval is waiting is not a moment', () => {
    const first = makeSampleDoc();
    const { rerender } = render(ui(makeFakeStudio({ doc: withGate(first, false) })));
    rerender(ui(makeFakeStudio({ doc: { ...withGate(makeSampleDoc(), true), id: `${first.id}-other` } })));
    expect(vibrate).not.toHaveBeenCalled();
    expect(chatDot()!.classList.contains('ds-pop')).toBe(false);
  });
});

describe('the Board tab’s pages-drawn count', () => {
  const drawing = (): ComicDoc => {
    const doc = makeSampleDoc();
    return { ...doc, pages: doc.pages.map((p, i) => ({ ...p, render: { ...p.render, status: i === 0 ? ('ready' as const) : ('rendering' as const) } })) };
  };

  it('counts through CountUp (change mode) while its spoken name stays words', () => {
    render(ui(makeFakeStudio({ doc: drawing() })));
    const board = within(nav()).getByRole('button', { name: /^Board, / });
    expect(board.querySelector('[data-slot="count-up"]')).not.toBeNull();
  });

  it('under Save-Data it is the plain number', () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    render(ui(makeFakeStudio({ doc: drawing() })));
    const board = within(nav()).getByRole('button', { name: /^Board, / });
    expect(board.querySelector('[data-slot="count-up"]')).toBeNull();
  });
});

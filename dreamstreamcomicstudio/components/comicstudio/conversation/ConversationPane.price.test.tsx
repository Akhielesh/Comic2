// The arrow when a price waits under the view (docs/features/comic-studio-v4.md § One calm reply): "See the price" brings
// the Approve itself into view and moves the focus to its card, never to the button. jsdom has no layout, so a small one
// is laid out here: an older answer, then the words and the card of the newest one, with its Approve near the card's end.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComicDoc, Gate, Msg, WorkStep } from '../../../shared/comic/doc';
import type { ComicStudioController } from '../useStudio';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { ConversationPane } from './ConversationPane';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';

/** Where things stand in the list, in px from its top. */
const BEFORE = 1000;
const WORDS = 120;
const APPROVE_FROM_END = 100;
const APPROVE = '[data-book-approve], [id*="gate-approve-"]';
const CARD = '[data-approval-open]';
let view = 500;
let cardHeight = 700;
let scrolledTo: HTMLElement[] = [];

const scroller = (): HTMLElement => screen.getByRole('log', { name: 'Messages' }).parentElement as HTMLElement;
const isScroller = (el: Element): boolean => el.firstElementChild?.getAttribute('role') === 'log';
const has = (what: string) => !!document.querySelector(what);
const full = () => BEFORE + (document.querySelector('[data-reply="a2"]') ? WORDS + (has(CARD) ? cardHeight : 0) + 24 : 0);
const boxOf = (el: Element): [top: number, height: number] | null => {
  if (el.matches(APPROVE)) return [BEFORE + WORDS + cardHeight - APPROVE_FROM_END, 44];
  if (el.matches(CARD)) return [BEFORE + WORDS, cardHeight];
  if ((el as HTMLElement).dataset?.reply === 'a2') return [BEFORE, full() - BEFORE];
  return null;
};
const scrollTo = (top: number) => {
  const el = scroller();
  el.scrollTop = Math.max(0, Math.min(top, full() - view));
  fireEvent.scroll(el);
};

beforeEach(() => {
  showDollarPrices();
  scrolledTo = [];
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? view : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? full() : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const at = isScroller(this) ? ([0, view] as const) : boxOf(this);
    const top = at ? at[0] - (isScroller(this) ? 0 : scroller().scrollTop) : 0;
    const height = at?.[1] ?? 0;
    return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = function (this: HTMLElement) {
    scrolledTo.push(this);
    const at = boxOf(this)!;
    scrollTo(at[0] + at[1] / 2 - view / 2);
  };
  const styleOf = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => (isScroller(el) ? ({ overflowY: 'auto' } as CSSStyleDeclaration) : styleOf(el)));
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
  resetUsageStatus();
});

const before: Msg[] = [
  { id: 'u1', role: 'user', text: 'A ferry comic', at: 1 },
  { id: 'a1', role: 'assistant', text: 'A ferry after midnight.', at: 2 },
  { id: 'u2', role: 'user', text: 'Make it', at: 3 }
];
const steps: WorkStep[] = [{ id: 'a', kind: 'pages', label: 'Draw 3 pages', usd: 0.32, count: 3, status: 'todo' }];
const base = (): ComicDoc => {
  const d = makeSampleDoc({ conversation: before });
  d.style.options = d.style.options.map((o) => ({ ...o, render: { status: 'ready', history: [] } }));
  return d;
};
const withBook = (): ComicDoc => ({
  ...base(),
  workPlan: { id: 'wp', kind: 'book', status: 'proposed', createdAt: 1, steps },
  conversation: [...before, { id: 'a2', role: 'assistant', text: 'Here is your book.', at: 4, cards: [{ type: 'work_plan', id: 'cb', planId: 'wp', kind: 'book', steps }] }]
});
const gate: Gate = { id: 'g1', action: { type: 'render_cover' }, title: 'Draw the cover?', summary: 'One picture.', estimateUsd: 0.07, imageCount: 1, model: '', createdAt: 1, status: 'open', reason: 'policy' };
const withApproval = (): ComicDoc => ({
  ...base(),
  gate,
  conversation: [...before, { id: 'a2', role: 'assistant', text: 'The cover is next.', at: 4, cards: [{ type: 'gate', id: 'cg', gateId: 'g1' }] }]
});

const pane = (doc: ComicDoc, w: number, extra: Partial<ComicStudioController> = {}) => {
  const studio = makeFakeStudio({ doc, ...extra });
  return {
    studio,
    node: (
      <FormFactorProvider value={formFactorFor({ w, h: 844, coarse: true })}>
        <ConversationPane studio={studio} />
      </FormFactorProvider>
    )
  };
};
const arrow = () => screen.queryByRole('button', { name: /See the price|Jump to latest/ });
const approve = () => document.querySelector<HTMLElement>(APPROVE)!;
const inView = (el: HTMLElement) => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= view;

describe.each([
  [320, 300],
  [390, 520]
])('at %i px, with the price below the view', (width, height) => {
  beforeEach(() => {
    view = height;
    cardHeight = 700;
  });

  it.each([
    ['the Book card', withBook],
    ['an approval', withApproval]
  ])('%s: "See the price" stops with the Approve in view and the focus on the card', async (_name, make) => {
    const { rerender } = render(pane(base(), width).node);
    const { node, studio } = pane(make(), width);
    rerender(node);
    await waitFor(() => expect(approve()).not.toBeNull());
    // The new answer is read from its first line, so its price is further down.
    scrollTo(BEFORE);
    expect(inView(approve())).toBe(false);
    expect(arrow()).toHaveAccessibleName('See the price');
    expect(arrow()).toHaveTextContent('See the price');
    expect(arrow()!.querySelector('svg')).not.toBeNull();
    // Room for the words and a finger, with no width of its own to overflow a small phone.
    expect(arrow()!.className).toContain('coarse:h-11');
    expect(arrow()!.className).not.toMatch(/(^| )(coarse:)?w-/);
    fireEvent.click(arrow()!);
    expect(scrolledTo).toEqual([approve()]);
    expect(inView(approve())).toBe(true);
    expect(document.activeElement).toBe(document.querySelector(CARD));
    // It was brought into view, never pressed; and the arrow has no price to point to any more.
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'See the price' })).toBeNull();
  });
});

describe('what the arrow says', () => {
  beforeEach(() => {
    view = 520;
    cardHeight = 300;
  });

  it('a card that fits the view is shown whole', async () => {
    render(pane(withBook(), 390).node);
    await waitFor(() => expect(approve()).not.toBeNull());
    scrollTo(200);
    fireEvent.click(screen.getByRole('button', { name: 'See the price' }));
    expect(scrolledTo).toEqual([document.querySelector(CARD)]);
    expect(inView(approve())).toBe(true);
  });

  it('something new comes first; then the price; with the price in view, a plain arrow or none', async () => {
    const { rerender } = render(pane(base(), 390).node);
    scrollTo(0);
    expect(arrow()).toHaveAccessibleName('Jump to latest');
    rerender(pane(withBook(), 390).node);
    await waitFor(() => expect(approve()).not.toBeNull());
    expect(arrow()).toHaveAccessibleName('New answer. Jump to latest');
    // Read, and back up: nothing is new, and the price still waits.
    scrollTo(full());
    expect(arrow()).toBeNull();
    scrollTo(0);
    expect(arrow()).toHaveAccessibleName('See the price');
  });

  it('answered while the person reads above: the arrow has no price to show', async () => {
    const doc = withBook();
    const { rerender } = render(pane(doc, 390).node);
    await waitFor(() => expect(approve()).not.toBeNull());
    scrollTo(0);
    expect(arrow()).toHaveAccessibleName('See the price');
    rerender(pane({ ...doc, workPlan: { ...doc.workPlan!, status: 'declined' } }, 390).node);
    expect(arrow()).toHaveAccessibleName('Jump to latest');
  });
});

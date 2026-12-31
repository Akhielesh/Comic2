// Where the chat stands as answers arrive (docs/features/comic-studio-v4.md § One calm reply): a tall new answer is read
// from its first line, a tap that starts paid work follows the chat again, and the arrow says what arrived meanwhile.
// jsdom has no layout, so a small one is laid out here: every row has a height, the list scrolls over them.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComicDoc, Msg, NextStep } from '../../../shared/comic/doc';
import type { ComicStudioController } from '../useStudio';
import { ConversationPane } from './ConversationPane';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';

const VIEW = 500;
/** Heights of the messages, by id; the view's own height (0: a pane kept hidden). */
let heights: Record<string, number> = {};
let view = VIEW;
let resized: (() => void)[] = [];

const scroller = (): HTMLElement => screen.getByRole('log', { name: 'Messages', hidden: true }).parentElement as HTMLElement;
const isScroller = (el: Element): boolean => el.firstElementChild?.getAttribute('role') === 'log';
const order = (el: Element): string[] => [...el.querySelectorAll('[data-reply]')].map((r) => (r as HTMLElement).dataset.reply!);
/** User bubbles count nothing here; replies stand under each other after a 200 px opening. */
const topOf = (el: Element, id: string): number => 200 + order(el).slice(0, order(el).indexOf(id)).reduce((n, x) => n + (heights[x] ?? 100), 0);
const full = (el: Element): number => 200 + order(el).reduce((n, x) => n + (heights[x] ?? 100), 0);

const realObserver = globalThis.ResizeObserver;
beforeEach(() => {
  showDollarPrices();
  heights = {};
  view = VIEW;
  resized = [];
  globalThis.ResizeObserver = class {
    constructor(cb: () => void) {
      resized.push(cb);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? view : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? full(this) : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const id = this.dataset.reply;
    const s = id ? scroller() : null;
    const top = s && id ? topOf(s, id) - s.scrollTop : 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.ResizeObserver = realObserver;
  resetUsageStatus();
});

const u = (id: string, text = 'And then?'): Msg => ({ id, role: 'user', text, at: 1 });
const a = (id: string, text = 'The lamp goes out.', extra: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text, at: 1, ...extra });
const doc = (conversation: Msg[], over: Partial<ComicDoc> = {}): ComicDoc => makeSampleDoc({ conversation, ...over });
const pane = (over: Partial<ComicStudioController>) => <ConversationPane studio={makeFakeStudio(over)} />;
const grow = () => act(() => resized.forEach((fire) => fire()));
const scrollTo = (top: number) => {
  const el = scroller();
  el.scrollTop = top;
  fireEvent.scroll(el);
};
const atLatest = () => scroller().scrollTop >= full(scroller()) - view;
const arrow = () => screen.queryByRole('button', { name: /Jump to latest/ });

describe('landing on the first line of a tall answer', () => {
  it('a new answer taller than the view stops at its first line, and the arrow leads on', () => {
    const start = [u('u1'), a('a1'), u('u2')];
    const { rerender } = render(pane({ doc: doc(start) }));
    heights = { a2: 1200 };
    rerender(pane({ doc: doc([...start, a('a2')]) }));
    expect(scroller().scrollTop).toBe(300 - 32); // 200 + a1's 100, with the air above it
    expect(arrow()).toHaveAccessibleName('Jump to latest'); // the person is looking at it: nothing to announce
    // Our own scroll there does not count as the person being at the latest: more of it landing moves nothing.
    fireEvent.scroll(scroller());
    heights = { a2: 1500 };
    grow();
    expect(scroller().scrollTop).toBe(268);
    // The arrow goes to the end, and the chat follows again.
    fireEvent.click(arrow()!);
    expect(atLatest()).toBe(true);
    grow();
    expect(atLatest()).toBe(true);
  });

  it('while it streams the chat follows it until its first line reaches the top, then holds there', () => {
    const start = [u('u1')];
    const { rerender } = render(pane({ doc: doc(start), messageBusy: true, drafts: { a1: 'Once' } }));
    heights = { a1: 250 };
    rerender(pane({ doc: doc(start), messageBusy: true, drafts: { a1: 'Once upon' } }));
    expect(atLatest()).toBe(true);
    heights = { a1: 700 };
    rerender(pane({ doc: doc(start), messageBusy: true, drafts: { a1: 'Once upon a time there' } }));
    expect(scroller().scrollTop).toBe(168);
    heights = { a1: 900 };
    rerender(pane({ doc: doc([...start, a('a1', 'Once upon a time there was a lamp.')]) }));
    expect(scroller().scrollTop).toBe(168);
  });

  it('a short answer keeps the chat at the latest', () => {
    const start = [u('u1'), a('a1'), u('u2')];
    const { rerender } = render(pane({ doc: doc(start) }));
    rerender(pane({ doc: doc([...start, a('a2')]) }));
    expect(atLatest()).toBe(true);
    expect(arrow()).toBeNull();
  });

  it('opening a saved comic starts at the latest, however tall its last answer is', () => {
    heights = { a1: 2000 };
    render(pane({ doc: doc([u('u1'), a('a1')]) }));
    expect(atLatest()).toBe(true);
    grow();
    expect(atLatest()).toBe(true);
  });

  it('an answer that came while the phone showed the board lands at its first line when the chat is back', () => {
    const start = [u('u1'), a('a1')];
    const { rerender } = render(pane({ doc: doc(start) }));
    view = 0;
    heights = { a2: 1200 };
    rerender(pane({ doc: doc([...start, a('a2')]) }));
    view = VIEW;
    grow();
    expect(scroller().scrollTop).toBe(268);
  });

  it('sending a message leaves the held answer for the latest', () => {
    const start = [u('u1')];
    const { rerender } = render(pane({ doc: doc(start) }));
    heights = { a1: 1200 };
    const now = doc([...start, a('a1')]);
    rerender(pane({ doc: now }));
    expect(scroller().scrollTop).toBe(168);
    rerender(pane({ doc: now, pendingMessage: { id: 'p1', text: 'Make it rain', at: 2, status: 'sending', attachments: [] } as never }));
    grow();
    expect(atLatest()).toBe(true);
  });
});

describe('a tap that starts paid work follows the chat again', () => {
  const cover: NextStep = { label: 'Make the cover', action: { type: 'render_cover', quotedUsd: 0.07 } as never, usd: 0.07 };
  const read: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
  const reading = (step: NextStep) => {
    heights = { a1: 900, a2: 300 };
    const act_ = vi.fn(async () => undefined);
    const runNextStep = vi.fn(async () => undefined);
    render(pane({ doc: doc([u('u1'), a('a1'), a('a2', 'Your pages are drawn.', { nextSteps: [step] })]), act: act_ as never, runNextStep: runNextStep as never }));
    scrollTo(100);
    grow();
    expect(scroller().scrollTop).toBe(100);
    return { runNextStep };
  };

  it('a priced chip', async () => {
    const { runNextStep } = reading(cover);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Make the cover/ })));
    expect(runNextStep).toHaveBeenCalledTimes(1);
    grow();
    expect(atLatest()).toBe(true);
  });

  it('a chip that only shows something leaves the person where they are', async () => {
    const { runNextStep } = reading(read);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Read it/ })));
    expect(runNextStep).toHaveBeenCalledTimes(1);
    grow();
    expect(scroller().scrollTop).toBe(100);
  });
});

describe('the arrow says what arrived while the person read further up', () => {
  const T0 = 1000;
  const book = (states: ('drawn' | 'drawing' | 'failed')[], conversation: (cards: Msg['cards']) => Msg[]): ComicDoc => {
    const base = makeSampleDoc();
    const pages = states.map((s, i) => ({
      ...base.pages[0],
      id: `pg_${i + 1}`,
      n: i + 1,
      render: (s === 'drawn'
        ? { status: 'ready', history: [], updatedAt: T0, asset: { bucket: 'comic', path: `p${i}.png`, w: 8, h: 10, at: T0 + 1 } }
        : { status: s === 'drawing' ? 'rendering' : 'failed', history: [], updatedAt: T0, ...(s === 'failed' ? { error: { code: 'timeout', message: 'x' } } : {}) }) as never
    }));
    const cards: Msg['cards'] = [{ type: 'renders', id: 'run_1', label: 'Drawing pages', since: T0, targets: pages.map((p) => ({ kind: 'page' as const, id: p.id })) }];
    return { ...base, pages, conversation: conversation(cards) };
  };
  const chat = (text: string) => (cards: Msg['cards']) => [u('u1'), a('a0'), a('a1', text, { cards })];
  const readAbove = () => {
    heights = { a0: 900 };
    grow();
    scrollTo(50);
  };

  it('"Your pages are ready" when the run ends in its own message, and the tap goes there', () => {
    const { rerender } = render(pane({ doc: book(['drawing', 'drawing'], chat('Drawing your 2 pages.')) }));
    readAbove();
    expect(arrow()).toHaveAccessibleName('Jump to latest');
    rerender(pane({ doc: book(['drawn', 'drawing'], chat('Drawing your 2 pages.')) }));
    expect(arrow()).toHaveAccessibleName('Jump to latest'); // not for each page
    rerender(pane({ doc: book(['drawn', 'drawn'], chat('Your 2 pages are drawn.')) }));
    expect(scroller().scrollTop).toBe(50); // never pulled down
    expect(arrow()).toHaveAccessibleName('Your pages are ready. Jump to latest');
    expect(arrow()).toHaveTextContent('Your pages are ready');
    fireEvent.click(arrow()!);
    expect(atLatest()).toBe(true);
    expect(arrow()).toBeNull();
  });

  it('a result taller than the view opens at its first line', () => {
    const { rerender } = render(pane({ doc: book(['drawing', 'drawing'], chat('Drawing your 2 pages.')) }));
    readAbove();
    heights = { a0: 900, a1: 800 };
    rerender(pane({ doc: book(['drawn', 'drawn'], chat('Your 2 pages are drawn.')) }));
    fireEvent.click(arrow()!);
    expect(scroller().scrollTop).toBe(1100 - 32);
  });

  it('a run that was already drawing when the comic opened: its result lands at its first line too', () => {
    heights = { a0: 100, a1: 100 };
    const { rerender } = render(pane({ doc: book(['drawing', 'drawing'], chat('Drawing your 2 pages.')) }));
    expect(atLatest()).toBe(true);
    heights = { a0: 100, a1: 900 };
    rerender(pane({ doc: book(['drawn', 'drawn'], chat('Your 2 pages are drawn.')) }));
    expect(scroller().scrollTop).toBe(300 - 32);
    // The person is looking at it: the arrow has no news.
    expect(arrow()).toHaveAccessibleName('Jump to latest');
  });

  it('nothing drawn: "See what happened"', () => {
    const { rerender } = render(pane({ doc: book(['drawing', 'drawing'], chat('Drawing your 2 pages.')) }));
    readAbove();
    rerender(pane({ doc: book(['failed', 'failed'], chat('The pages could not be drawn.')) }));
    expect(arrow()).toHaveAccessibleName('See what happened. Jump to latest');
  });

  it('a new answer says so; the start of a run says nothing; back at the latest the arrow is gone', () => {
    const start = [u('u1'), a('a0')];
    heights = { a0: 900 };
    const { rerender } = render(pane({ doc: doc(start) }));
    scrollTo(50);
    rerender(pane({ doc: book(['drawing', 'drawing'], (cards) => [...start, a('a1', 'Drawing your 2 pages.', { cards })]) }));
    expect(arrow()).toHaveAccessibleName('Jump to latest');
    rerender(pane({ doc: doc([...start, a('a1'), a('a2', 'The storm is louder now.')]) }));
    expect(arrow()).toHaveAccessibleName('New answer. Jump to latest');
    scrollTo(full(scroller()) - view);
    expect(arrow()).toBeNull();
    // Reading above once more, with nothing new since: a plain arrow.
    scrollTo(50);
    expect(arrow()).toHaveAccessibleName('Jump to latest');
  });
});

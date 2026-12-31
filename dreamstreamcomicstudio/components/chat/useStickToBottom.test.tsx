// @vitest-environment jsdom
// Following the answer, in the order a browser does things: a change can move the scroller, and its scroll event comes
// only with the next frame, by when more may have changed. jsdom has no layout, so the heights here are the test's own.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useStickToBottom } from './useStickToBottom';

const PANE = 500;
let height = 0;

const Thread: React.FC<{ text: string }> = ({ text }) => {
  const { scrollerRef, contentRef, atBottom } = useStickToBottom('a', text);
  const sized = (el: HTMLDivElement | null) => {
    if (el && !Object.getOwnPropertyDescriptor(el, 'scrollHeight')) {
      let top = 0;
      Object.defineProperty(el, 'clientHeight', { get: () => PANE });
      Object.defineProperty(el, 'scrollHeight', { get: () => height });
      // As a browser: never further down than the content goes.
      Object.defineProperty(el, 'scrollTop', { get: () => (top = Math.min(top, height - PANE)), set: (v: number) => { top = Math.max(0, v); } });
    }
    (scrollerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
  };
  return (
    <div><div><div ref={sized} data-testid="pane"><div ref={contentRef}>{text}</div></div></div><p>{atBottom ? 'following' : 'let go'}</p></div>
  );
};

/** New words and the height they leave. The scroll event is the test's to send, as the browser's comes a frame later. */
const change = async (view: ReturnType<typeof render>, text: string, h: number) => {
  height = h;
  await act(async () => { view.rerender(<Thread text={text} />); });
};

// Each test starts as a first visit: the place a chat was left at is kept for the tab.
afterEach(() => { cleanup(); window.sessionStorage.clear(); });

describe('following the answer', () => {
  it('holds on when the end of an answer first shortens the thread, then adds to it', async () => {
    height = 2_000;
    const view = render(<Thread text="writing" />);
    const pane = screen.getByTestId('pane');
    expect(pane.scrollTop).toBe(1_500);
    await change(view, 'line above closes', 1_970);
    await change(view, 'note and buttons', 2_080);
    act(() => { fireEvent.scroll(pane); });
    expect(screen.getByText('following')).toBeTruthy();
  });

  it('lets go when the person scrolls up, also while the thread grows', async () => {
    height = 2_000;
    const view = render(<Thread text="writing" />);
    const pane = screen.getByTestId('pane');
    pane.scrollTop = 1_440;
    act(() => { fireEvent.scroll(pane); });
    expect(screen.getByText('let go')).toBeTruthy();
    await change(view, 'more', 2_200);
    expect(pane.scrollTop).toBe(1_440);
    expect(screen.getByText('let go')).toBeTruthy();
  });

  it('stays where a card begins when the person opens it, and follows on when words are added after it', async () => {
    const grown: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { grown.push(fn); } observe() {} disconnect() {} });
    height = 2_000;
    render(<Thread text="done" />);
    const pane = screen.getByTestId('pane');
    const card = document.createElement('section');
    card.setAttribute('data-widget-frame', '');
    let tall = 300;
    card.getBoundingClientRect = () => ({ height: tall }) as DOMRect;
    pane.firstElementChild!.append(card);
    // Pressed, and nothing about it changes: the next words are followed as before.
    fireEvent.click(card);
    height = 2_100;
    act(() => grown.forEach((fn) => fn()));
    expect(pane.scrollTop).toBe(1_600);
    // Pressed, and it opens: the thread stays.
    fireEvent.click(card);
    tall = 1_500;
    height = 3_300;
    act(() => grown.forEach((fn) => fn()));
    expect(pane.scrollTop).toBe(1_600);
    expect(screen.getByText('let go')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('a press opens a card at once or not at all, and only a card that passes the end lets go', () => {
    const grown: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { grown.push(fn); } observe() {} disconnect() {} });
    const now = vi.spyOn(Date, 'now');
    height = PANE; // everything fits
    render(<Thread text="done" />);
    const pane = screen.getByTestId('pane');
    const card = document.createElement('section');
    card.setAttribute('data-widget-frame', '');
    let tall = 100;
    card.getBoundingClientRect = () => ({ height: tall }) as DOMRect;
    pane.firstElementChild!.append(card);
    const grow = (cardTo: number, to: number) => { tall = cardTo; height = to; act(() => grown.forEach((fn) => fn())); };
    fireEvent.click(card);
    grow(190, PANE);
    expect(screen.getByText('following')).toBeTruthy();
    // It opens little by little, past the end.
    fireEvent.click(card);
    grow(210, PANE + 20);
    grow(230, PANE + 40);
    expect(screen.getByText('let go')).toBeTruthy();
    pane.scrollTop = 40;
    act(() => { fireEvent.scroll(pane); });
    expect(screen.getByText('following')).toBeTruthy();
    // Pressed, nothing opened; it grows by itself much later (a refresh, a late picture).
    fireEvent.click(card);
    now.mockReturnValue(Date.now() + 5_000);
    grow(330, PANE + 140);
    expect(pane.scrollTop).toBe(140);
    expect(screen.getByText('following')).toBeTruthy();
    now.mockRestore();
    vi.unstubAllGlobals();
  });

  it('takes hold again when the card is closed and nothing is left below, but not under a person who scrolled up', () => {
    const grown: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { grown.push(fn); } observe() {} disconnect() {} });
    const resize = (to: number) => { height = to; act(() => grown.forEach((fn) => fn())); };
    height = 2_000;
    render(<Thread text="done" />);
    const pane = screen.getByTestId('pane');
    const card = document.createElement('section');
    card.setAttribute('data-widget-frame', '');
    let tall = 60;
    card.getBoundingClientRect = () => ({ height: tall }) as DOMRect;
    pane.firstElementChild!.append(card);
    fireEvent.click(card);
    tall = 900;
    resize(2_840);
    expect(screen.getByText('let go')).toBeTruthy();
    // Closed again: the scroller has not moved, so no scroll event comes.
    fireEvent.click(card);
    tall = 60;
    resize(2_000);
    expect(screen.getByText('following')).toBeTruthy();
    resize(2_200);
    expect(pane.scrollTop).toBe(1_700);
    // Read a little further up: more words do not pull the thread back, however near its end it is.
    pane.scrollTop = 1_690;
    act(() => { fireEvent.scroll(pane); });
    resize(2_205);
    expect(pane.scrollTop).toBe(1_690);
    expect(screen.getByText('let go')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  // The browser half was seen in Chromium: a line above the view closed, and the thread moved up by its height.
  it('has the browser keep its own hands off the scroller only while following', () => {
    height = 2_000;
    render(<Thread text="writing" />);
    const pane = screen.getByTestId('pane');
    expect(pane.style.getPropertyValue('overflow-anchor')).toBe('none');
    pane.scrollTop = 900;
    act(() => { fireEvent.scroll(pane); });
    expect(pane.style.getPropertyValue('overflow-anchor')).toBe('auto');
  });
});

describe('an answer longer than the pane', () => {
  const PANE_TOP = 50;
  let grown: Array<() => void> = [];
  let rows: { id: string | null; at: number }[] = [];

  /** Rows at their own places, as a browser reports them: relative to the window, moved by the scrolling. */
  const Answer: React.FC<{ writing: string | null; news?: string }> = ({ writing, news = '' }) => {
    const { scrollerRef, contentRef, atBottom, missed, pin, jump } = useStickToBottom('a', news, writing);
    const pane = (el: HTMLDivElement | null) => {
      if (el && !Object.getOwnPropertyDescriptor(el, 'scrollHeight')) {
        let top = 0;
        Object.defineProperty(el, 'clientHeight', { get: () => PANE });
        Object.defineProperty(el, 'scrollHeight', { get: () => height });
        Object.defineProperty(el, 'scrollTop', { get: () => (top = Math.min(top, Math.max(0, height - PANE))), set: (v: number) => { top = Math.max(0, v); } });
        el.getBoundingClientRect = () => ({ top: PANE_TOP }) as DOMRect;
      }
      (scrollerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
    };
    const row = (at: number) => (el: HTMLDivElement | null) => {
      if (el) el.getBoundingClientRect = () => ({ top: PANE_TOP + at - scrollerRef.current!.scrollTop }) as DOMRect;
    };
    return (
      <div>
        <div><div ref={pane} data-testid="pane"><div ref={contentRef}>
          {rows.map((r, i) => <div key={i} ref={row(r.at)} {...(r.id ? { 'data-turn-id': r.id } : {})} />)}
        </div></div></div>
        <p>{atBottom ? 'at the end' : missed ? 'new below' : 'more below'}</p>
        <button onClick={() => pin()}>send</button>
        <button onClick={jump}>jump</button>
      </div>
    );
  };
  const grow = (to: number) => { height = to; act(() => grown.forEach((fn) => fn())); };
  const scrolled = (pane: HTMLElement, to?: number) => { if (to !== undefined) pane.scrollTop = to; act(() => { fireEvent.scroll(pane); }); };
  const start = (question: number, answer: number, between?: number) => {
    height = question;
    rows = [];
    const view = render(<Answer writing={null} />);
    rows = [{ id: 'q', at: question }, ...(between === undefined ? [] : [{ id: null, at: between }]), { id: 'x', at: answer }];
    height = answer + 40;
    view.rerender(<Answer writing="x" />);
    return { view, pane: screen.getByTestId('pane') };
  };
  const observed = () => vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { grown.push(fn); } observe() {} disconnect() {} });
  afterEach(() => { grown = []; vi.unstubAllGlobals(); });

  it('is followed until its question reaches the top, then stands still while the rest is written', () => {
    observed();
    const { view, pane } = start(2_000, 2_080);
    grow(2_300);
    expect(pane.scrollTop).toBe(1_800);
    expect(screen.getByText('at the end')).toBeTruthy();
    grow(3_000);
    expect(pane.scrollTop).toBe(1_984);
    expect(screen.getByText('more below')).toBeTruthy();
    scrolled(pane);
    grow(5_000);
    expect(pane.scrollTop).toBe(1_984);
    // The end of the answer, and what comes with it, changes nothing; and it is no news to somebody reading it.
    act(() => { view.rerender(<Answer writing={null} news="ended" />); });
    grow(5_200);
    expect(pane.scrollTop).toBe(1_984);
    expect(screen.getByText('more below')).toBeTruthy();
  });

  it('starts at the answer when its question is long, and keeps the numbers to call in view', () => {
    observed();
    const long = start(2_000, 2_400);
    grow(4_000);
    expect(long.pane.scrollTop).toBe(2_384);
    cleanup();
    window.sessionStorage.clear();
    grown = [];
    const danger = start(2_000, 2_500, 2_190);
    grow(4_000);
    expect(danger.pane.scrollTop).toBe(2_174);
  });

  it('follows the last words once the person goes to the end, and lets go when they scroll', () => {
    observed();
    const { pane } = start(2_000, 2_080);
    grow(3_000);
    fireEvent.click(screen.getByRole('button', { name: 'jump' }));
    pane.scrollTop = 2_500;
    scrolled(pane);
    grow(3_400);
    expect(pane.scrollTop).toBe(2_900);
    scrolled(pane, 2_600);
    grow(4_000);
    expect(pane.scrollTop).toBe(2_600);
    expect(screen.getByText('more below')).toBeTruthy();
  });

  it('reading on from the beginning is left alone, and by hand to the end follows again', () => {
    observed();
    const { pane } = start(2_000, 2_080);
    grow(3_000);
    scrolled(pane, 2_200);
    grow(3_600);
    expect(pane.scrollTop).toBe(2_200);
    scrolled(pane, 3_100);
    grow(4_000);
    expect(pane.scrollTop).toBe(3_500);
  });

  it('the next question goes to the end again', () => {
    observed();
    const { view, pane } = start(2_000, 2_080);
    grow(4_000);
    act(() => { view.rerender(<Answer writing={null} news="ended" />); });
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    expect(pane.scrollTop).toBe(3_500);
  });

  it('is kept in view when a button on a card asked for it, though that card then says so in a line', () => {
    observed();
    height = 2_000;
    rows = [];
    const view = render(<Answer writing={null} />);
    const pane = screen.getByTestId('pane');
    const card = document.createElement('section');
    card.setAttribute('data-widget-frame', '');
    let tall = 300;
    card.getBoundingClientRect = () => ({ height: tall }) as DOMRect;
    pane.firstElementChild!.append(card);
    // The card's button sends the question (pin), and its status line comes with the question and the answer's start.
    card.addEventListener('click', () => screen.getByRole('button', { name: 'send' }).click());
    fireEvent.click(card);
    tall = 332;
    rows = [{ id: 'q', at: 2_032 }, { id: 'x', at: 2_110 }];
    height = 2_150;
    view.rerender(<Answer writing="x" />);
    grow(2_150);
    grow(2_300);
    expect(pane.scrollTop).toBe(1_800);
    grow(4_000);
    expect(pane.scrollTop).toBe(2_016);
  });

  it('is still followed when a card asks for something more meanwhile', () => {
    observed();
    const { pane } = start(2_000, 2_080);
    const card = document.createElement('section');
    card.setAttribute('data-widget-frame', '');
    let tall = 300;
    card.getBoundingClientRect = () => ({ height: tall }) as DOMRect;
    pane.firstElementChild!.append(card);
    // The question waits in the message box until this answer is done.
    card.addEventListener('click', () => window.dispatchEvent(new CustomEvent('dreamstream:send', { detail: { text: 'Hotels too' } })));
    fireEvent.click(card);
    tall = 332;
    grow(2_300);
    expect(pane.scrollTop).toBe(1_800);
  });

  it('is come back to at its first line, when it grew past the pane without a scroll', () => {
    observed();
    const { view, pane } = start(2_000, 2_080);
    grow(2_490);
    scrolled(pane);
    // The last scroll event found the end near. The rest is written below, and nothing scrolls any more.
    grow(2_800);
    grow(3_600);
    expect(pane.scrollTop).toBe(1_984);
    view.unmount();
    render(<Answer writing={null} news="ended" />);
    expect(screen.getByTestId('pane').scrollTop).toBe(1_984);
  });

  it('a chat opened again in the middle of an answer goes to where it was left', () => {
    observed();
    height = 5_000;
    rows = [{ id: 'q', at: 2_000 }, { id: 'x', at: 2_080 }];
    window.sessionStorage.setItem('ds.chat.scroll.v1', JSON.stringify({ a: 'bottom' }));
    render(<Answer writing="x" />);
    expect(screen.getByTestId('pane').scrollTop).toBe(4_500);
  });
});

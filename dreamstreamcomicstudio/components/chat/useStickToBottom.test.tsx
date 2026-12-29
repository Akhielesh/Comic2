// @vitest-environment jsdom
// Following the answer, in the order a browser does things: a change can move the scroller, and its scroll event comes
// only with the next frame, by when more may have changed. jsdom has no layout, so the heights here are the test's own.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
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

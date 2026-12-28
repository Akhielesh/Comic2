// The thread follows the answer however large a step it grows by, lets go the moment the person scrolls up, and says
// when something new arrived while they were reading further up. jsdom has no layout: the scroller's heights are set
// here and the observers are called by hand.
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStickToBottom, type StickToBottom } from './useStickToBottom';

const box = { scroll: 1000, client: 500 };
const tops = new WeakMap<Element, number>();
const max = () => Math.max(0, box.scroll - box.client);
const observers: Array<() => void> = [];
const restore: Array<() => void> = [];
const define = (key: 'scrollHeight' | 'clientHeight' | 'scrollTop', d: PropertyDescriptor) => {
  const old = Object.getOwnPropertyDescriptor(Element.prototype, key);
  Object.defineProperty(Element.prototype, key, { configurable: true, ...d });
  restore.push(() => (old ? Object.defineProperty(Element.prototype, key, old) : delete (Element.prototype as unknown as Record<string, unknown>)[key]));
};

beforeEach(() => {
  window.sessionStorage.clear();
  box.scroll = 1000;
  observers.length = 0;
  define('scrollHeight', { get: () => box.scroll });
  define('clientHeight', { get: () => box.client });
  define('scrollTop', {
    get(this: Element) { return Math.min(tops.get(this) ?? 0, max()); },
    set(this: Element, v: number) { tops.set(this, Math.max(0, Math.min(v, max()))); }
  });
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: () => void) { observers.push(cb); }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  restore.splice(0).forEach((f) => f());
  vi.unstubAllGlobals();
});

let stick: StickToBottom;
const Thread: React.FC<{ news: string }> = ({ news }) => {
  stick = useStickToBottom('A', news);
  return <div ref={stick.scrollerRef} data-testid="s"><div ref={stick.contentRef} /></div>;
};
const mount = () => {
  const view = render(<Thread news="1" />);
  return { ...view, el: view.getByTestId('s') };
};
const grow = (by: number) => {
  box.scroll += by;
  act(() => observers.forEach((f) => f()));
};
const scrollTo = (el: HTMLElement, top: number) => {
  el.scrollTop = top;
  act(() => { fireEvent.scroll(el); });
};

describe('useStickToBottom', () => {
  it('follows growth of any size in one step', () => {
    const { el } = mount();
    expect(el.scrollTop).toBe(500);
    grow(40);
    expect(el.scrollTop).toBe(540);
    grow(2400);
    expect(el.scrollTop).toBe(2940);
    expect(stick.atBottom).toBe(true);
  });

  it('a scroll event that arrives after more growth is not the person leaving', () => {
    const { el } = mount();
    box.scroll += 700; // grew between our own move and its scroll event
    act(() => { fireEvent.scroll(el); });
    grow(0);
    expect(el.scrollTop).toBe(1200);
    expect(stick.atBottom).toBe(true);
  });

  it('lets go on the smallest scroll up, stays let go while the answer grows, and takes hold again at the end', () => {
    const { el } = mount();
    scrollTo(el, 492);
    expect(stick.atBottom).toBe(false);
    grow(300);
    expect(el.scrollTop).toBe(492);
    scrollTo(el, 790); // within reach of the end (800)
    expect(stick.atBottom).toBe(true);
    grow(100);
    expect(el.scrollTop).toBe(900);
  });

  it('content that gets shorter does not let go', () => {
    const { el } = mount();
    box.scroll = 800;
    act(() => { fireEvent.scroll(el); });
    expect(stick.atBottom).toBe(true);
  });

  it('says something new arrived only to someone reading further up, until they come back', () => {
    const { el, rerender } = mount();
    rerender(<Thread news="2" />);
    expect(stick.missed).toBe(false);
    scrollTo(el, 100);
    rerender(<Thread news="3" />);
    expect(stick.missed).toBe(true);
    act(() => stick.pin());
    expect(stick.missed).toBe(false);
    expect(el.scrollTop).toBe(500);
  });

  it('jump is instant under reduced motion and smooth otherwise', () => {
    const { el } = mount();
    const smooth = vi.fn();
    el.scrollTo = smooth as unknown as typeof el.scrollTo;
    scrollTo(el, 0);
    act(() => stick.jump());
    expect(smooth).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    scrollTo(el, 0);
    act(() => stick.jump());
    expect(smooth).toHaveBeenCalledTimes(1);
    expect(el.scrollTop).toBe(500);
  });
});

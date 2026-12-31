/**
 * HoverPanel: shows on rest, on keyboard focus and on the first tap; one at a time; the pointer can cross into it; Esc,
 * a press elsewhere and focus moving on close it; focus is never taken or trapped; and closed it adds nothing.
 */
import React from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoverPanel, HOVER_PANEL_GRACE_MS, HOVER_PANEL_NEXT_MS, HOVER_PANEL_OPEN_MS, type HoverPanelProps } from './HoverPanel';
import { openOverlayLayers } from './overlayLayer';

beforeEach(() => {
  vi.useFakeTimers();
  // Far from the last test's panel: "only just closed" is about the clock.
  vi.setSystemTime(Date.now() + 60_000);
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const Source: React.FC<{ name: string; kind?: HoverPanelProps['kind']; onFollow?: (e: React.MouseEvent) => void }> = ({ name, kind, onFollow }) => (
  <HoverPanel
    label={`Source: ${name}`}
    kind={kind}
    panel={(s) => (
      <div>
        <p id={s.wordsId}>What {name} says.</p>
        <button type="button">Read {name}</button>
        <button type="button" onClick={s.close}>Done with {name}</button>
      </div>
    )}
  >
    {(trigger) => (kind === 'button'
      ? <button type="button" {...trigger}>{name}</button>
      : <a href="#there" {...trigger} onClick={(e) => { trigger.onClick(e); onFollow?.(e); }}>{name}</a>)}
  </HoverPanel>
);

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
/** jsdom has no movement on a pointer event: a real one says how far it went. */
const move = (el: Element, init: Record<string, unknown> = {}) => {
  const event = createEvent.pointerMove(el, { pointerType: 'mouse', bubbles: true });
  for (const [key, value] of Object.entries({ pointerType: 'mouse', movementX: 3, movementY: 0, buttons: 0, clientX: 5, clientY: 5, ...init })) Object.defineProperty(event, key, { value });
  fireEvent(el, event);
};
const pointer = (el: Element, type: 'pointerDown' | 'pointerOut' | 'pointerOver', init: Record<string, unknown> = {}) => {
  const event = createEvent[type](el, { bubbles: true, ...(init.relatedTarget ? { relatedTarget: init.relatedTarget as Element } : {}) });
  for (const [key, value] of Object.entries({ pointerType: 'mouse', buttons: 0, clientX: 5, clientY: 5, ...init })) Object.defineProperty(event, key, { value });
  fireEvent(el, event);
};
const leave = (el: Element, to: Element = document.body) => pointer(el, 'pointerOut', { relatedTarget: to });
const tap = (el: Element) => {
  pointer(el, 'pointerDown', { pointerType: 'touch' });
  const click = createEvent.click(el, { bubbles: true, cancelable: true, detail: 1 });
  fireEvent(el, click);
  return click;
};
const link = (name: string) => screen.getByRole('link', { name });
const panel = (name: string) => screen.queryByRole('dialog', { name: `Source: ${name}` });
const rest = (name: string) => {
  move(link(name));
  wait(HOVER_PANEL_OPEN_MS);
};

describe('HoverPanel with a mouse', () => {
  it('adds nothing to the page until the pointer has rested on it', () => {
    render(<Source name="Andina" />);
    const before = document.body.innerHTML;
    move(link('Andina'));
    wait(HOVER_PANEL_OPEN_MS - 10);
    expect(document.body.innerHTML).toBe(before);
    expect(openOverlayLayers()).toBe(0);
    wait(10);
    expect(panel('Andina')).toHaveTextContent('What Andina says.');
    expect(link('Andina')).toHaveAccessibleDescription('What Andina says.');
  });

  it('passing over it shows nothing', () => {
    render(<Source name="Andina" />);
    move(link('Andina'));
    wait(100);
    leave(link('Andina'));
    wait(1_000);
    expect(panel('Andina')).toBeNull();
  });

  it('a link that scrolled in under a still pointer, and a selection drawn over it, show nothing', () => {
    render(<Source name="Andina" />);
    move(link('Andina'), { movementX: 0, movementY: 0 });
    move(link('Andina'), { movementX: 0, movementY: 0 });
    move(link('Andina'), { buttons: 1 });
    wait(1_000);
    expect(panel('Andina')).toBeNull();
  });

  it('the pointer can cross into the panel, and leaving both closes it', () => {
    render(<Source name="Andina" />);
    rest('Andina');
    leave(link('Andina'));
    wait(HOVER_PANEL_GRACE_MS - 20);
    pointer(panel('Andina')!, 'pointerOver', { relatedTarget: document.body });
    wait(2_000);
    expect(panel('Andina')).not.toBeNull();
    leave(panel('Andina')!);
    wait(HOVER_PANEL_GRACE_MS);
    expect(panel('Andina')).toBeNull();
    expect(openOverlayLayers()).toBe(0);
  });

  it('goes when its link scrolls out of sight', () => {
    let report: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(fn: typeof report) { report = fn; }
      observe() {}
      disconnect() {}
    });
    render(<Source name="Andina" />);
    rest('Andina');
    act(() => report([{ isIntersecting: true }]));
    expect(panel('Andina')).not.toBeNull();
    act(() => report([{ isIntersecting: false }]));
    expect(panel('Andina')).toBeNull();
  });

  it('one at a time, and the next one comes sooner', () => {
    render(<><Source name="Andina" /><Source name="PeruRail" /></>);
    rest('Andina');
    leave(link('Andina'), link('PeruRail'));
    move(link('PeruRail'));
    wait(HOVER_PANEL_NEXT_MS);
    expect(panel('PeruRail')).not.toBeNull();
    expect(panel('Andina')).toBeNull();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('a click follows the link and the panel goes', () => {
    const onFollow = vi.fn((e: React.MouseEvent) => expect(e.defaultPrevented).toBe(false));
    render(<Source name="Andina" onFollow={onFollow} />);
    rest('Andina');
    fireEvent.click(link('Andina'), { detail: 1 });
    expect(onFollow).toHaveBeenCalledTimes(1);
    move(link('Andina'));
    wait(1_000);
    expect(panel('Andina')).toBeNull();
  });
});

describe('HoverPanel with the keyboard', () => {
  // jsdom does not know how focus came: here it came from the keyboard.
  beforeEach(() => {
    const { matches } = Element.prototype;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? this === document.activeElement : matches.call(this, selector);
    });
  });
  const focus = (name: string) => {
    act(() => link(name).focus());
    wait(HOVER_PANEL_OPEN_MS);
  };

  it('focus shows it and stays on the link; Esc closes it for good until the link is entered again', () => {
    render(<><Source name="Andina" /><button type="button">After</button></>);
    focus('Andina');
    expect(panel('Andina')).not.toBeNull();
    expect(link('Andina')).toHaveFocus();
    fireEvent.keyDown(link('Andina'), { key: 'Escape' });
    expect(panel('Andina')).toBeNull();
    expect(link('Andina')).toHaveFocus();
    wait(1_000);
    expect(panel('Andina')).toBeNull();
    act(() => screen.getByRole('button', { name: 'After' }).focus());
    wait(1_000);
    focus('Andina');
    expect(panel('Andina')).not.toBeNull();
  });

  it('focus moving on closes it', () => {
    render(<><Source name="Andina" /><button type="button">After</button></>);
    focus('Andina');
    // Between two places focus is nowhere: closing then would pull it back to the link, and Tab could never leave.
    act(() => { fireEvent.blur(link('Andina')); });
    expect(panel('Andina')).not.toBeNull();
    const after = screen.getByRole('button', { name: 'After' });
    act(() => after.focus());
    wait(0);
    expect(panel('Andina')).toBeNull();
    expect(after).toHaveFocus();
  });

  it('Down goes in, Tab past the last control goes back to where the reader was, Esc too', () => {
    render(<Source name="Andina" />);
    focus('Andina');
    fireEvent.keyDown(link('Andina'), { key: 'ArrowDown' });
    const read = within(panel('Andina')!).getByRole('button', { name: 'Read Andina' });
    const done = within(panel('Andina')!).getByRole('button', { name: 'Done with Andina' });
    expect(read).toHaveFocus();
    expect(fireEvent.keyDown(read, { key: 'Tab' })).toBe(true);
    act(() => done.focus());
    // Not prevented: the browser goes on from the link to what follows it.
    expect(fireEvent.keyDown(done, { key: 'Tab' })).toBe(true);
    expect(link('Andina')).toHaveFocus();
    act(() => read.focus());
    fireEvent.keyDown(read, { key: 'Escape' });
    expect(panel('Andina')).toBeNull();
    expect(link('Andina')).toHaveFocus();
  });

  it('Enter on a button trigger opens it with focus inside; closing from inside gives focus back', () => {
    render(<Source name="3 sources" kind="button" />);
    const mark = screen.getByRole('button', { name: '3 sources' });
    expect(mark).toHaveAttribute('aria-expanded', 'false');
    act(() => mark.focus());
    fireEvent.click(mark, { detail: 0 });
    wait(0);
    expect(within(panel('3 sources')!).getByRole('button', { name: 'Read 3 sources' })).toHaveFocus();
    expect(mark).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(panel('3 sources')!).getByRole('button', { name: 'Done with 3 sources' }));
    expect(panel('3 sources')).toBeNull();
    expect(mark).toHaveFocus();
  });
});

describe('HoverPanel on touch', () => {
  it('the first tap shows it, the second follows the link', () => {
    render(<Source name="Andina" />);
    move(link('Andina'), { pointerType: 'touch' });
    wait(1_000);
    expect(panel('Andina')).toBeNull();
    expect(tap(link('Andina')).defaultPrevented).toBe(true);
    expect(panel('Andina')).not.toBeNull();
    wait(5_000);
    expect(panel('Andina')).not.toBeNull();
    expect(tap(link('Andina')).defaultPrevented).toBe(false);
    expect(panel('Andina')).toBeNull();
  });

  it('a tap elsewhere closes it', () => {
    render(<><Source name="Andina" /><p>Elsewhere</p></>);
    tap(link('Andina'));
    wait(10);
    tap(screen.getByText('Elsewhere'));
    expect(panel('Andina')).toBeNull();
  });

  it('a button trigger opens and closes with a press', () => {
    render(<Source name="3 sources" kind="button" />);
    const mark = screen.getByRole('button', { name: '3 sources' });
    tap(mark);
    expect(panel('3 sources')).not.toBeNull();
    tap(mark);
    expect(panel('3 sources')).toBeNull();
  });
});

describe('HoverPanel in a card', () => {
  it('a press or a key in the panel is not a press or a key on the card it was written in', () => {
    const onClick = vi.fn();
    const onKeyDown = vi.fn();
    render(<div onClick={onClick} onKeyDown={onKeyDown}><Source name="Andina" /></div>);
    rest('Andina');
    const read = within(panel('Andina')!).getByRole('button', { name: 'Read Andina' });
    fireEvent.click(read);
    fireEvent.keyDown(read, { key: 'ArrowRight' });
    expect(onClick).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it('leaving the page closes it and stops its clock', () => {
    const { unmount } = render(<Source name="Andina" />);
    rest('Andina');
    unmount();
    expect(openOverlayLayers()).toBe(0);
    // Radix hands focus back on the next tick; after that nothing is left.
    wait(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

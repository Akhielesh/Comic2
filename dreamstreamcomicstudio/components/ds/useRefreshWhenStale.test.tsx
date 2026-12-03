/**
 * useRefreshWhenStale: a widget reads fresh data when someone comes back to it, never on a clock (CLAUDE.md "Keep it
 * sleepable"). Hours of fake time pass with no read; a return (focus, visibility, scrolling into view) reads only when
 * the data is older than its cadence, the tab is visible and the element is on screen.
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installInViewObserver } from './ds.testkit';
import { isStale, lastReadAt, useRefreshWhenStale } from './useRefreshWhenStale';
import { useInViewPause } from './useInViewPause';

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (next: DocumentVisibilityState) => {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};
const focus = () =>
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });

const Probe: React.FC<{ lastAt: number | string | null; refresh: () => void; enabled?: boolean; stale?: number }> = ({
  lastAt,
  refresh,
  enabled,
  stale = 60_000
}) => {
  const ref = React.useRef<HTMLDivElement>(null);
  useRefreshWhenStale(ref, { lastAt, staleAfterMs: stale, refresh, enabled });
  return <div ref={ref} data-testid="probe" />;
};

beforeEach(() => {
  visibility = 'visible';
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-11-26T12:00:00Z'));
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('isStale and lastReadAt', () => {
  it('reads ms and ISO times, and treats nothing (or garbage) as never read', () => {
    expect(lastReadAt(5)).toBe(5);
    expect(lastReadAt('2026-11-26T12:00:00Z')).toBe(Date.parse('2026-11-26T12:00:00Z'));
    for (const none of [null, undefined, '', 'not a time']) expect(lastReadAt(none)).toBeNull();
    expect(isStale(null, 1000)).toBe(true);
    expect(isStale(Date.now() - 999, 1000)).toBe(false);
    expect(isStale(Date.now() - 1000, 1000)).toBe(true);
  });
});

describe('useRefreshWhenStale without an IntersectionObserver (counts as on screen)', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));

  it('reads once on mount when nothing is loaded, then never on a clock', async () => {
    const refresh = vi.fn();
    render(<Probe lastAt={null} refresh={refresh} />);
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a loaded view waits for a return, and a return reads only once the data is older than its cadence', () => {
    const refresh = vi.fn();
    const read = Date.now();
    const { rerender } = render(<Probe lastAt={read} refresh={refresh} />);
    expect(refresh).not.toHaveBeenCalled();
    focus();
    setVisibility('visible');
    expect(refresh).not.toHaveBeenCalled();
    vi.setSystemTime(read + 60_000);
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
    // The read landed: fresh data, so the next return reads nothing until it is old again.
    rerender(<Probe lastAt={read + 60_000} refresh={refresh} />);
    setVisibility('visible');
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.setSystemTime(read + 120_000);
    focus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('a read that fails (the data stays as old) waits a full cadence before a return tries again', () => {
    const refresh = vi.fn();
    const read = Date.now() - 10 * 60_000;
    render(<Probe lastAt={read} refresh={refresh} />);
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
    // The source is down: lastAt never moves. Tab switches and focus within the cadence ask nothing more.
    for (let i = 0; i < 5; i += 1) {
      vi.setSystemTime(Date.now() + 10_000);
      setVisibility('hidden');
      setVisibility('visible');
      focus();
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 10_000);
    focus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('a first load that fails waits a cadence too, and data that goes back to none reads at once', () => {
    const refresh = vi.fn();
    const { rerender } = render(<Probe lastAt={null} refresh={refresh} />);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 30_000);
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
    // A read lands, then the view resets (a new account): nothing loaded, so it reads straight away.
    rerender(<Probe lastAt={Date.now()} refresh={refresh} />);
    rerender(<Probe lastAt={null} refresh={refresh} />);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('a hidden tab and a disabled hook read nothing', () => {
    const refresh = vi.fn();
    const { rerender } = render(<Probe lastAt={null} refresh={refresh} enabled={false} />);
    focus();
    expect(refresh).not.toHaveBeenCalled();
    visibility = 'hidden';
    rerender(<Probe lastAt={null} refresh={refresh} enabled />);
    setVisibility('hidden');
    expect(refresh).not.toHaveBeenCalled();
    setVisibility('visible');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('calls the latest refresh it was given', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Probe lastAt={Date.now()} refresh={first} />);
    rerender(<Probe lastAt={Date.now() - 120_000} refresh={second} />);
    focus();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('useRefreshWhenStale with the shared IntersectionObserver', () => {
  it('reads on first view, not before, and only while on screen', () => {
    const io = installInViewObserver();
    const refresh = vi.fn();
    const { getByTestId } = render(<Probe lastAt={null} refresh={refresh} />);
    const el = getByTestId('probe');
    // Not measured yet: not known to be on screen.
    expect(refresh).not.toHaveBeenCalled();
    act(() => io.report(el, false));
    focus();
    expect(refresh).not.toHaveBeenCalled();
    act(() => io.report(el, true));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a stale card scrolled back into view reads again; a fresh one does not', () => {
    const io = installInViewObserver();
    const refresh = vi.fn();
    const { getByTestId } = render(<Probe lastAt={Date.now()} refresh={refresh} />);
    const el = getByTestId('probe');
    act(() => io.report(el, true));
    expect(refresh).not.toHaveBeenCalled();
    act(() => io.report(el, false));
    vi.setSystemTime(Date.now() + 5 * 60_000);
    // Off screen: a return to the tab reads nothing.
    focus();
    expect(refresh).not.toHaveBeenCalled();
    act(() => io.report(el, true));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a tab coming back counts only for a card that is on screen', () => {
    const io = installInViewObserver();
    const refresh = vi.fn();
    const { getByTestId } = render(<Probe lastAt={Date.now() - 5 * 60_000} refresh={refresh} />);
    const el = getByTestId('probe');
    setVisibility('hidden');
    act(() => io.report(el, true));
    expect(refresh).not.toHaveBeenCalled();
    setVisibility('visible');
    // Both the observer's "back on screen" and the page's visibility arrive: one read, not two.
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('a hook that joins an element already reported on screen hears that it is on screen', () => {
    const io = installInViewObserver();
    const refresh = vi.fn();
    const Watcher: React.FC<{ target: React.RefObject<HTMLDivElement | null> }> = ({ target }) => {
      useRefreshWhenStale(target, { lastAt: Date.now() - 10 * 60_000, staleAfterMs: 60_000, refresh });
      return null;
    };
    // A live dot observes the element first; the refreshing hook mounts on the same element later.
    const Shared: React.FC<{ watch: boolean }> = ({ watch }) => {
      const ref = React.useRef<HTMLDivElement>(null);
      useInViewPause(ref);
      return <div ref={ref} data-testid="shared">{watch && <Watcher target={ref} />}</div>;
    };
    const { getByTestId, rerender } = render(<Shared watch={false} />);
    act(() => io.report(getByTestId('shared'), true));
    rerender(<Shared watch />);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 60_000);
    focus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

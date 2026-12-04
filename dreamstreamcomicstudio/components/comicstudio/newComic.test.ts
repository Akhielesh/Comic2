// "Make another" (ClientAction new_comic): the studio asks the mounted shell, which starts a new comic with its own
// New comic link; with no shell (or no link) the request stays unhandled and the studio says where to go instead.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MAKE_ANOTHER } from '../../shared/comic/chipPolicy';
import { NEW_COMIC_EVENT, requestNewComic, useNewComicRequests } from './newComic';

describe('new_comic requests', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is the client action the "Make another" chip carries', () => {
    expect(MAKE_ANOTHER.client).toEqual({ type: 'new_comic' });
    expect(MAKE_ANOTHER.action).toBeUndefined();
  });

  it('nobody listening: unhandled', () => {
    expect(requestNewComic()).toBe(false);
  });

  it('the shell starts a new comic and says it handled it', () => {
    const start = vi.fn();
    const { unmount } = renderHook(() => useNewComicRequests(start));
    expect(requestNewComic()).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    unmount();
    // Unmounted: the listener is gone.
    expect(requestNewComic()).toBe(false);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('a shell with no New comic link leaves it unhandled', () => {
    const { unmount } = renderHook(() => useNewComicRequests(undefined));
    expect(requestNewComic()).toBe(false);
    unmount();
  });

  it('uses the latest link without re-subscribing', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = renderHook(({ start }) => useNewComicRequests(start), { initialProps: { start: first } });
    rerender({ start: second });
    expect(requestNewComic()).toBe(true);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(add.mock.calls.filter(([type]) => type === NEW_COMIC_EVENT)).toHaveLength(1);
    unmount();
  });
});

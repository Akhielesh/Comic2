import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFETCH_SETTLE_MS, prefetchIdle, prefetchProps, prefetchView, registerView } from './viewPrefetch';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'connection');
});

describe('a view fetched before it is asked for', () => {
  it('once, however many links the pointer crosses; a failed fetch is tried again', async () => {
    const loader = vi.fn(() => Promise.resolve({}));
    registerView('settings', loader);
    prefetchProps('settings').onPointerEnter?.();
    prefetchProps('settings').onFocus?.();
    await prefetchView('settings');
    expect(loader).toHaveBeenCalledTimes(1);

    const flaky = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    registerView('gallery', flaky);
    await prefetchView('gallery');
    await prefetchView('gallery');
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it('waits for the page on screen before fetching the next one', async () => {
    let arrive: (module: object) => void = () => undefined;
    registerView('images', () => new Promise((resolve) => { arrive = resolve; }));
    const dashboard = vi.fn(() => Promise.resolve({}));
    registerView('dashboard', dashboard);
    prefetchIdle('images', true);
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    expect(dashboard).not.toHaveBeenCalled();
    arrive({});
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    expect(dashboard).toHaveBeenCalledTimes(1);
  });

  it('somebody who is signed out most likely wants the sign-in page next', async () => {
    const [signIn, comics] = [vi.fn(() => Promise.resolve({})), vi.fn(() => Promise.resolve({}))];
    registerView('auth', signIn);
    registerView('dashboard', comics);
    prefetchIdle('home', false);
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(comics).not.toHaveBeenCalled();
  });

  it('the likely next one after the page settles, never on a slow or metered connection', async () => {
    const studio = vi.fn(() => Promise.resolve({}));
    registerView('comicstudio', studio);
    prefetchIdle('dashboard', true)();
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    expect(studio).not.toHaveBeenCalled(); // left the page first

    Object.defineProperty(navigator, 'connection', { configurable: true, value: { effectiveType: '3g' } });
    prefetchIdle('dashboard', true);
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
    prefetchIdle('dashboard', true);
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    expect(studio).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'connection', { configurable: true, value: { effectiveType: '4g' } });
    prefetchIdle('dashboard', true);
    await vi.advanceTimersByTimeAsync(PREFETCH_SETTLE_MS * 3);
    expect(studio).toHaveBeenCalledTimes(1);
  });
});

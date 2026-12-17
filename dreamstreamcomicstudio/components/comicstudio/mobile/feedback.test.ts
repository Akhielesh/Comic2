// @vitest-environment jsdom
// Studio feel (fn-feel; components/comicstudio/mobile/feedback.ts): one grammar for the moments, and every off state.
// Synthetic only: the vibration API and the media queries are stubbed per test.
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetFeel,
  claimOnce,
  feel,
  hapticsAllowed,
  MOMENTS,
  momentClass,
  motionAllowed,
  READY_GAP_MS,
  READY_PATTERN,
  saveDataOn,
  TICK_MS,
  useMomentOnce,
  type Moment
} from './feedback';
import { HAPTICS_KEY } from './touch/pointerPolicy';
import { DEVELOP, LIFTED, REFUSE, SETTLE } from '../../chat/studioDesign';

const realConnection = Object.getOwnPropertyDescriptor(navigator, 'connection');
let vibrate: ReturnType<typeof vi.fn>;

const setReduced = (reduce: boolean) => {
  (window as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
    onchange: null
  });
};
const setSaveData = (on: boolean) => Object.defineProperty(navigator, 'connection', { value: { saveData: on }, configurable: true });

beforeEach(() => {
  __resetFeel();
  localStorage.clear();
  setReduced(false);
  setSaveData(false);
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
});

afterEach(() => {
  delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  if (realConnection) Object.defineProperty(navigator, 'connection', realConnection);
  else delete (navigator as unknown as { connection?: unknown }).connection;
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  vi.useRealTimers();
});

describe('the grammar', () => {
  it('names seven moments, each a ds motion recipe and an 8 ms tick, ready the one 10-30-10', () => {
    expect(Object.keys(MOMENTS).sort()).toEqual(['commit', 'lift', 'needs-you', 'ready', 'refuse', 'snap', 'undo']);
    expect(MOMENTS.lift.motion).toBe(LIFTED);
    for (const m of ['snap', 'commit', 'undo'] as const) expect(MOMENTS[m].motion).toBe(SETTLE);
    expect(MOMENTS.ready.motion).toBe(DEVELOP);
    expect(MOMENTS.refuse.motion).toBe(REFUSE);
    expect(MOMENTS['needs-you'].motion).toBe('ds-pop');
    expect(MOMENTS.ready.vibrate).toEqual([10, 30, 10]);
    for (const m of Object.keys(MOMENTS) as Moment[]) if (m !== 'ready') expect(MOMENTS[m].vibrate, m).toBe(TICK_MS);
  });

  it('a moment vibrates its pattern when everything allows it', () => {
    expect(feel('lift')).toEqual({ vibrated: true, moved: false });
    expect(vibrate).toHaveBeenLastCalledWith(8);
    feel('ready');
    expect(vibrate).toHaveBeenLastCalledWith([...READY_PATTERN]);
  });
});

describe('off states', () => {
  it('reduced motion: no vibration and no motion', () => {
    setReduced(true);
    const el = document.createElement('div');
    expect(motionAllowed()).toBe(false);
    expect(hapticsAllowed()).toBe(false);
    expect(feel('commit', el)).toEqual({ vibrated: false, moved: false });
    expect(vibrate).not.toHaveBeenCalled();
    expect(el.className).toBe('');
  });

  it('Save-Data: no vibration, no motion, and no class to render', () => {
    setSaveData(true);
    const el = document.createElement('div');
    expect(saveDataOn()).toBe(true);
    expect(feel('snap', el)).toEqual({ vibrated: false, moved: false });
    expect(vibrate).not.toHaveBeenCalled();
    expect(momentClass('ready')).toBe('');
    // A held lift still shows what the finger carries (reduced motion keeps its shadow and drops the growth).
    expect(momentClass('lift')).toBe(LIFTED);
  });

  it('Haptics off: no vibration, but the moment still shows on screen (how iPhones read it)', () => {
    localStorage.setItem(HAPTICS_KEY, 'off');
    const el = document.createElement('div');
    expect(hapticsAllowed()).toBe(false);
    expect(feel('commit', el)).toEqual({ vibrated: false, moved: true });
    expect(vibrate).not.toHaveBeenCalled();
    expect(el.classList.contains(SETTLE)).toBe(true);
    expect(momentClass('lift')).toBe(LIFTED);
  });

  it('no vibration API (iOS): silent, never throws; a browser that blocks it is silent too', () => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    expect(feel('lift').vibrated).toBe(false);
    Object.defineProperty(navigator, 'vibrate', {
      value: () => {
        throw new Error('blocked');
      },
      configurable: true
    });
    expect(feel('lift').vibrated).toBe(false);
  });
});

describe('on screen', () => {
  it('replays the one-shot class and takes it off when its animation ends', () => {
    const el = document.createElement('div');
    feel('refuse', el);
    expect(el.classList.contains(REFUSE)).toBe(true);
    el.dispatchEvent(new Event('animationend'));
    expect(el.classList.contains(REFUSE)).toBe(false);
    // An animation ending on a child does not take the parent's class off.
    feel('undo', el);
    const child = document.createElement('span');
    el.appendChild(child);
    child.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(el.classList.contains(SETTLE)).toBe(true);
  });

  it('a lift never adds a class: the held state is the surface’s own LIFTED', () => {
    const el = document.createElement('div');
    expect(feel('lift', el).moved).toBe(false);
    expect(el.className).toBe('');
  });
});

describe('ready, played once', () => {
  it('a batch of pages landing together buzzes once', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    feel('ready');
    feel('ready');
    vi.setSystemTime(10_000 + READY_GAP_MS - 1);
    feel('ready');
    expect(vibrate).toHaveBeenCalledTimes(1);
    vi.setSystemTime(10_000 + READY_GAP_MS);
    feel('ready');
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it('claimOnce: a key plays once in a visit', () => {
    expect(claimOnce('ready:take-1')).toBe(true);
    expect(claimOnce('ready:take-1')).toBe(false);
    expect(claimOnce('ready:take-2')).toBe(true);
  });

  it('useMomentOnce: the first mount gets the class and the vibration; a remount stays still', () => {
    const first = renderHook(() => useMomentOnce('ready', 'u/proj/pages/p1-v2.png'));
    expect(first.result.current).toBe(DEVELOP);
    expect(vibrate).toHaveBeenCalledTimes(1);
    first.unmount();
    const again = renderHook(() => useMomentOnce('ready', 'u/proj/pages/p1-v2.png'));
    expect(again.result.current).toBeUndefined();
    expect(renderHook(() => useMomentOnce('ready', null)).result.current).toBeUndefined();
  });
});

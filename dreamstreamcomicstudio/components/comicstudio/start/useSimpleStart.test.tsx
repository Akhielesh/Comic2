// Which start New comic opens on (KID-4, docs/features/simple-creation.md § Make my comic): the account's own choice
// wins; with none, a young creator starts simple; with the simple voices off (or an older server) there is no Simple
// start at all. The caps are read once, only while New comic shows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { loadComicVoicePrefs } from '../../../services/comicVoicePrefs';

const fetchCaps = vi.fn<(id: string) => Promise<StudioCaps | null>>();
vi.mock('../studioApi', () => ({ fetchCaps: (id: string) => fetchCaps(id) }));

import { simpleStartOn, useSimpleStart } from './useSimpleStart';

const SIMPLE: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const YOUNG: StudioCaps = { ...SIMPLE, youngCreator: true };

beforeEach(() => localStorage.clear());
afterEach(() => fetchCaps.mockReset());

describe('simpleStartOn', () => {
  it('the choice wins; with none, a young creator starts simple and a grown-up starts Full', () => {
    expect(simpleStartOn(YOUNG, {})).toBe(true);
    expect(simpleStartOn(SIMPLE, {})).toBe(false);
    expect(simpleStartOn(SIMPLE, { startSimple: true })).toBe(true);
    expect(simpleStartOn(YOUNG, { startSimple: false })).toBe(false);
  });

  it('no Simple start where the simple voices are off, or before the caps are known', () => {
    expect(simpleStartOn({ ...YOUNG, simple: false }, { startSimple: true })).toBe(false);
    expect(simpleStartOn(DEFAULT_CAPS, { startSimple: true })).toBe(false);
    expect(simpleStartOn(null, { startSimple: true })).toBe(false);
  });
});

describe('useSimpleStart', () => {
  it('reads the caps only while New comic shows, and once', async () => {
    fetchCaps.mockResolvedValue(YOUNG);
    const { result, rerender } = renderHook(({ on }) => useSimpleStart('acct-1', on), { initialProps: { on: false } });
    expect(fetchCaps).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ available: false, on: false });
    rerender({ on: true });
    await waitFor(() => expect(result.current).toMatchObject({ available: true, on: true, young: true }));
    rerender({ on: true });
    expect(fetchCaps).toHaveBeenCalledExactlyOnceWith('acct-1');
  });

  it('Simple | Full writes the one stored choice', async () => {
    fetchCaps.mockResolvedValue(SIMPLE);
    const { result } = renderHook(() => useSimpleStart('acct-1', true));
    await waitFor(() => expect(result.current.available).toBe(true));
    expect(result.current.on).toBe(false);
    act(() => result.current.setOn(true));
    expect(result.current.on).toBe(true);
    expect(loadComicVoicePrefs('acct-1')).toEqual({ startSimple: true });
  });

  it('no account or no caps: the Full start, and no switch', async () => {
    fetchCaps.mockResolvedValue(null);
    const { result } = renderHook(() => useSimpleStart('acct-1', true));
    await waitFor(() => expect(fetchCaps).toHaveBeenCalled());
    expect(result.current).toMatchObject({ available: false, on: false });
    const signedOut = renderHook(() => useSimpleStart(undefined, true));
    expect(signedOut.result.current).toMatchObject({ available: false, on: false });
    expect(fetchCaps).toHaveBeenCalledTimes(1);
  });
});

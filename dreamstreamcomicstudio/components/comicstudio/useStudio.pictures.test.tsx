// How the studio gets the links of a comic's pictures: a screen of them is one request, a request that fails is made
// again quietly, coming back starts with the links that still work, and Try again asks for a file that was given up on.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ComicDoc } from '../../shared/comic/doc';
import { makeSampleDoc } from './conversation/testing/fixtures';

const api = vi.hoisted(() => ({ loadStudioProject: vi.fn(), streamStudio: vi.fn(), signStudioUrls: vi.fn(), cancelStudio: vi.fn() }));
vi.mock('./studioApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('./studioApi')>()), ...api }));
vi.mock('../../contexts/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../contexts/AuthContext')>()),
  useAuth: () => ({ user: { id: 'acct_pics' }, loading: false })
}));

import { useStudio } from './useStudio';
import { __resetResumeForTests } from '../../services/resume';
import { forgetLinks, usePictureLinks } from './live/pictureLinks';

const PICS = Array.from({ length: 10 }, (_, i) => `u/x/p/pic-${i + 1}.webp`);
const doc = (): ComicDoc => makeSampleDoc();
const signed = (paths: string[], token = 'a') => Object.fromEntries(paths.map((p) => [p, `https://cdn.test/${p}?token=${token}`]));

/** The studio, and what the frames on screen ask it (live/pictureLinks.ts). */
const open = async () => {
  const hook = renderHook(() => ({ studio: useStudio('proj_1'), links: usePictureLinks() }));
  for (let i = 0; i < 20 && !hook.result.current.studio.doc; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  return hook;
};
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  __resetResumeForTests();
  forgetLinks('acct_pics', 'proj_1');
  api.loadStudioProject.mockReset().mockResolvedValue({ doc: doc(), urls: {} });
  api.signStudioUrls.mockReset().mockImplementation(async (_id: string, paths: string[]) => signed(paths));
  api.cancelStudio.mockReset().mockResolvedValue(undefined);
  api.streamStudio.mockReset().mockResolvedValue(undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('links for pictures', () => {
  it('a screen of pictures is one request, a moment after they are asked for', async () => {
    const { result, unmount } = await open();
    act(() => PICS.forEach((p) => void result.current.studio.urlFor(p)));
    expect(api.signStudioUrls).not.toHaveBeenCalled();
    await wait(40);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    expect([...api.signStudioUrls.mock.calls[0][1]].sort()).toEqual([...PICS].sort());
    for (const p of PICS) expect(result.current.studio.urlFor(p)).toBe(`https://cdn.test/${p}?token=a`);
    // Another tab showing the same pictures asks for nothing.
    act(() => result.current.studio.setTab('media'));
    act(() => PICS.forEach((p) => void result.current.studio.urlFor(p)));
    await wait(1_000);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('a request that fails is made again by itself; the third failure is the last, and Try again starts over', async () => {
    api.signStudioUrls.mockRejectedValue(new Error('The studio server is starting up.'));
    const { result, unmount } = await open();
    act(() => void result.current.studio.urlFor(PICS[0]));
    await wait(40);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    // Nothing renders in between: without the retry the frame would wait for ever.
    await wait(2_100);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(2);
    expect(result.current.links!.trouble(PICS[0])).toBeUndefined();
    await wait(8_100);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(3);
    expect(result.current.links!.trouble(PICS[0])).toBe('gave_up');
    await wait(120_000);
    act(() => void result.current.studio.urlFor(PICS[0]));
    await wait(1_000);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(3);
    // The person asks: it is tried again at once, and works.
    api.signStudioUrls.mockImplementation(async (_id: string, paths: string[]) => signed(paths));
    act(() => result.current.links!.retry([PICS[0]]));
    await wait(40);
    expect(result.current.links!.trouble(PICS[0])).toBeUndefined();
    expect(result.current.studio.urlFor(PICS[0])).toBe(`https://cdn.test/${PICS[0]}?token=a`);
    unmount();
  });

  it('coming back to a comic starts with the links that still work, before anything is read or signed again', async () => {
    const first = await open();
    act(() => PICS.forEach((p) => void first.result.current.studio.urlFor(p)));
    await wait(40);
    first.unmount();
    api.signStudioUrls.mockClear();
    // The read never answers here: what shows is what this page already had.
    api.loadStudioProject.mockReturnValue(new Promise(() => undefined));
    const back = renderHook(() => useStudio('proj_1'));
    await wait(1);
    expect(back.result.current.doc).not.toBeNull();
    for (const p of PICS) expect(back.result.current.urlFor(p)).toBe(`https://cdn.test/${p}?token=a`);
    await wait(1_000);
    expect(api.signStudioUrls).not.toHaveBeenCalled();
    back.unmount();
  });
});

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBoardData } from '../../shared/trip/types';

const post = vi.hoisted(() => vi.fn());
vi.mock('../apiClient', () => ({ post }));
import { lentLegs } from '../../shared/trip/lent';
import { keepWhole, resetLentFactsForTests, useLentAsk, useLentFacts, useLentLanding, useLentOnScreen } from './lentFacts';

const when = { start: '2027-05-10', nights: 4 };
const make = (lent: boolean, runId = 'r1'): TripBoardData =>
  ({
    v: 1, tripId: 't', runId, brief: { title: 'T', stops: [], interests: ['food'], mustDo: [], avoid: [], assumed: [] }, sources: [{ key: 'g', credit: 'Google Maps' }],
    legs: [{ key: 'ground-a-b', options: [{ key: 'o', mode: 'train', name: 'Line', src: ['g'], pros: [], cons: [], links: [], ...(lent ? { lent: 'away' } : { minutes: 90 }) }] }]
  }) as unknown as TripBoardData;
const first = (b: TripBoardData | null) => b!.legs[0].options[0];
/** A board as a page draws it: opened or not, with these journeys on screen (all of them, unless it is said). */
const useBoard = (board: TripBoardData, opened: boolean, onScreen: readonly string[] = board.legs.map((l) => l.key), at = when): TripBoardData => {
  const shown = useLentFacts(board, at, opened);
  useLentOnScreen(shown, at, onScreen.filter((k) => lentLegs(shown).includes(k)).map((key) => ({ key })));
  return shown;
};

beforeEach(() => {
  post.mockReset().mockResolvedValue({ legs: [{ key: 'ground-a-b', ways: [{ mode: 'train', name: 'Line', minutes: 95, basis: 'live' }] }] });
});
afterEach(resetLentFactsForTests);

describe('figures a saved board does not hold', () => {
  it('asks once when the board is opened, says so meanwhile, and shows the answer', async () => {
    const board = make(true);
    const { result, rerender, unmount } = renderHook(() => useBoard(board, true));
    expect(first(result.current).lent).toBe('asking');
    await waitFor(() => expect(first(result.current).minutes).toBe(95));
    rerender();
    unmount();
    renderHook(() => useBoard(board, true));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/api/chat/trip-ways');
    expect(post.mock.calls[0][1]).toMatchObject({ legs: ['ground-a-b'], trip: { tripId: 't', when } });
  });

  it('asks nothing for a small tile, for a board without such figures, or while the tab is out of sight', async () => {
    const [small, own, away] = [make(true), make(false, 'r2'), make(true, 'r3')];
    renderHook(() => useBoard(small, false));
    renderHook(() => useBoard(own, true));
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderHook(() => useBoard(away, true));
    expect(post).not.toHaveBeenCalled();
    hidden.mockReturnValue('visible');
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(post).toHaveBeenCalledTimes(1);
    hidden.mockRestore();
  });

  it('shows what arrived while this page is open without asking', () => {
    const whole = make(false);
    keepWhole(whole);
    const kept = make(true);
    const { result } = renderHook(() => useBoard(kept, true));
    expect(result.current).toBe(whole);
    expect(post).not.toHaveBeenCalled();
  });

  it('says that nothing is kept when the service does not answer, and does not ask again while the board stays open', async () => {
    post.mockRejectedValue(new Error('no'));
    const board = make(true);
    const { result, rerender } = renderHook(() => useBoard(board, true));
    await waitFor(() => expect(first(result.current).lent).toBe('away'));
    rerender();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('asks again after a failure when the board is opened again, and never takes a failure for an empty answer', async () => {
    post.mockRejectedValueOnce(new Error('offline'));
    const board = make(true);
    const one = renderHook(() => useBoard(board, true));
    await waitFor(() => expect(first(one.result.current).lent).toBe('away'));
    one.unmount();
    const two = renderHook(() => useBoard(board, true));
    await waitFor(() => expect(first(two.result.current).minutes).toBe(95));
    two.unmount();
    renderHook(() => useBoard(board, true));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('gives a press after a failure, and none once there is an answer', async () => {
    post.mockRejectedValueOnce(new Error('offline'));
    const board = make(true);
    const { result } = renderHook(() => ({ shown: useBoard(board, true), again: useLentAsk(board, when) }));
    await waitFor(() => expect(result.current.again?.failed).toBe(true));
    await act(async () => { result.current.again!.ask(); result.current.again!.ask(); });
    await waitFor(() => expect(first(result.current.shown).minutes).toBe(95));
    expect(result.current.again).toBeNull();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('lets a card that was only scrolled to ask by a press, not by itself', async () => {
    const board = make(true);
    const { result } = renderHook(() => ({ shown: useBoard(board, false), again: useLentAsk(board, { ...when, lands: 1 }) }));
    expect(post).not.toHaveBeenCalled();
    expect(result.current.again).toMatchObject({ failed: false });
    await act(async () => result.current.again!.ask());
    await waitFor(() => expect(first(result.current.shown).minutes).toBe(95));
    expect(post.mock.calls[0][1].trip.when).toEqual(when);
  });
});

describe('a board with many journeys', () => {
  const KEYS = ['ground-a-b', 'ground-b-c', 'ground-c-d', 'ground-d-e', 'ground-e-f'];
  const long = (): TripBoardData => {
    const b = make(true);
    return { ...b, legs: KEYS.map((key) => ({ ...b.legs[0], key })) } as TripBoardData;
  };
  const askedFor = () => post.mock.calls.map((c) => c[1].legs);
  const answer = () => post.mockImplementation(async (_url: string, body: { legs: string[] }) => ({ legs: body.legs.map((key) => ({ key, ways: [{ mode: 'train', name: 'Line', minutes: 95, basis: 'live' }] })) }));

  it('asks one question for the journey on screen when it is opened, not one for each', async () => {
    answer();
    const board = long();
    const { result } = renderHook(() => useBoard(board, true, [KEYS[0]]));
    await waitFor(() => expect(first(result.current).minutes).toBe(95));
    expect(askedFor()).toEqual([[KEYS[0]]]);
    // Nobody has looked at the others: they are not kept, and nothing says that they are being looked up.
    expect(result.current.legs.slice(1).map((l) => l.options[0].lent)).toEqual(['away', 'away', 'away', 'away']);
  });

  it('asks for the next one when it comes on screen, and never twice in a visit', async () => {
    answer();
    const board = long();
    const { result, rerender, unmount } = renderHook(({ on }) => useBoard(board, true, on), { initialProps: { on: [KEYS[0]] } });
    await waitFor(() => expect(first(result.current).minutes).toBe(95));
    rerender({ on: [KEYS[1]] });
    await waitFor(() => expect(result.current.legs[1].options[0].minutes).toBe(95));
    rerender({ on: [KEYS[0]] });
    unmount();
    renderHook(() => useBoard(board, true, [KEYS[0], KEYS[1]]));
    expect(askedFor()).toEqual([[KEYS[0]], [KEYS[1]]]);
  });

  it('puts what comes on screen meanwhile into the next question, a few at a time', async () => {
    const answers: (() => void)[] = [];
    post.mockImplementation((_url: string, body: { legs: string[] }) => new Promise((done) => answers.push(() => done({ legs: body.legs.map((key) => ({ key, ways: [] })) }))));
    const board = long();
    const { rerender } = renderHook(({ on }) => useBoard(board, true, on), { initialProps: { on: KEYS.slice(0, 1) } });
    rerender({ on: KEYS.slice(1, 3) });
    rerender({ on: KEYS.slice(3) });
    expect(askedFor()).toEqual([[KEYS[0]]]);
    await act(async () => answers[0]());
    expect(askedFor()).toEqual([[KEYS[0]], KEYS.slice(1, 4)]);
    await act(async () => answers[1]());
    expect(askedFor()).toEqual([[KEYS[0]], KEYS.slice(1, 4), [KEYS[4]]]);
  });

  it('asks for one journey by a press, and leaves the others', async () => {
    answer();
    const board = long();
    const { result } = renderHook(() => ({ shown: useLentFacts(board, when, false), again: useLentAsk(board, when, { key: KEYS[2] }) }));
    await act(async () => result.current.again!.ask());
    await waitFor(() => expect(result.current.shown.legs[2].options[0].minutes).toBe(95));
    expect(askedFor()).toEqual([[KEYS[2]]]);
  });
});

describe('the hour they land', () => {
  const at = '2027-05-10T23:40';
  const ask = { key: 'ground-a-b', at, figures: false as const };

  it('is asked for on a board that has its other figures too, once for each hour, and only while it is open', async () => {
    post.mockResolvedValue({ legs: [{ key: 'ground-a-b', at, hour: 'read', ways: [] }] });
    const board = make(false);
    const use = (opened: boolean, hour: string) => {
      const shown = useLentFacts(board, when, opened);
      useLentOnScreen(shown, when, [{ ...ask, at: hour }]);
      return useLentLanding(shown, 'ground-a-b', hour);
    };
    const { result, rerender } = renderHook(({ opened, hour }) => use(opened, hour), { initialProps: { opened: false, hour: at } });
    expect(post).not.toHaveBeenCalled();
    rerender({ opened: true, hour: at });
    await waitFor(() => expect(result.current).toMatchObject({ state: 'done', leg: { hour: 'read' } }));
    expect(post.mock.calls[0][1].legs).toEqual([ask]);
    rerender({ opened: true, hour: '2027-05-11T07:15' });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    rerender({ opened: true, hour: at });
    expect(result.current).toMatchObject({ state: 'done' });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('leaves the figures of the board alone when nobody can look', async () => {
    post.mockRejectedValue(new Error('no'));
    const board = make(false);
    const { result } = renderHook(() => {
      const shown = useLentFacts(board, when, true);
      useLentOnScreen(shown, when, [ask]);
      return { shown, said: useLentLanding(shown, 'ground-a-b', at) };
    });
    await waitFor(() => expect(result.current.said?.state).toBe('failed'));
    expect(result.current.shown).toBe(board);
  });
});

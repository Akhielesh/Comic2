// @vitest-environment node
// The kept answer of a streamed turn (ai/turnLog.ts): what a page that comes back is sent, for how long, and to whom.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetTurnRunsForTests,
  drainTurns,
  findTurnRun,
  KEEP_FINISHED_MS,
  MAX_PER_PERSON,
  MAX_RUNNING_CHARS,
  MAX_UNWATCHED_MS,
  openTurnRun,
  stopTurnRun,
  turnRunOf,
  turnStarted
} from './turnLog.js';

const id = (n: number | string) => `test-run-id-${String(n).padStart(6, '0')}`;
const open = (n: number | string, person = 'person-a') => {
  const controller = new AbortController();
  return { controller, run: openTurnRun(person, id(n), controller)! };
};
const sink = () => {
  const closed: (() => void)[] = [];
  const res = {
    text: '',
    writableEnded: false,
    destroyed: false,
    write(chunk: string) {
      res.text += chunk;
      return true;
    },
    end() {
      res.writableEnded = true;
    },
    on: (_e: string, fn: () => void) => closed.push(fn),
    drop() {
      res.destroyed = true;
      closed.forEach((fn) => fn());
    }
  };
  return res;
};
const names = (text: string) => [...text.matchAll(/^event: (.+)$/gm)].map((m) => m[1]);

beforeEach(() => {
  vi.useFakeTimers();
  __resetTurnRunsForTests();
});
afterEach(() => vi.useRealTimers());

describe('what is kept', () => {
  it('the turn as it stands: words in one piece, the last status, one entry per card', () => {
    const { run } = open(1);
    run.record('meta', { model: 'm' });
    run.record('status', { phase: 'asking' });
    run.record('delta', { content: 'Let me look' });
    run.record('agent_step', { phase: 'start', tool: 'get_weather' });
    run.record('reset', {});
    run.record('artifact', { key: '1:0:0', artifact: { type: 'weather', data: { v: 1 } } });
    run.record('artifact', { key: '1:0:0', artifact: { type: 'weather', data: { v: 2 } } });
    run.record('status', { phase: 'writing' });
    run.record('delta', { content: 'It is ' });
    run.record('delta', { content: 'dry.' });
    const text = run.snapshot();
    expect(names(text)).toEqual(['resumed', 'meta', 'agent_step', 'artifact', 'status', 'delta']);
    expect(text).toContain('"content":"It is dry."');
    expect(text).toContain('"v":2');
    expect(text).not.toContain('Let me look');
    expect(text).toContain('"phase":"writing"');
  });

  it('once finished, the final answer stands for the words and cards, however large it is', () => {
    const { run } = open(2);
    const big = 'x'.repeat(MAX_RUNNING_CHARS + 10);
    run.record('meta', {});
    run.record('artifact', { key: 'a', artifact: { type: 'image', data: big } });
    expect(run.snapshot()).not.toContain('event: artifact');
    run.record('delta', { content: 'Words' });
    run.record('final', { text: 'Words', artifacts: [{ type: 'image', data: big }] });
    run.finish();
    const text = findTurnRun('person-a', id(2))!.snapshot();
    expect(names(text)).toEqual(['resumed', 'meta', 'final']);
    expect(text).toContain(big);
  });

  it('whoever joins gets the rest live, and is let go at the end', () => {
    const { run } = open(3);
    run.record('delta', { content: 'One ' });
    const page = sink();
    run.follow(page as never);
    run.record('delta', { content: 'two' });
    run.record('final', { text: 'One two' });
    run.finish();
    expect(names(page.text)).toEqual(['resumed', 'delta', 'delta', 'final']);
    expect(page.writableEnded).toBe(true);
  });
});

describe('who and how long', () => {
  it('only its own person finds it, and only by a proper id', () => {
    open(4);
    expect(findTurnRun('person-a', id(4))).toBeTruthy();
    expect(findTurnRun('person-b', id(4))).toBeUndefined();
    expect(findTurnRun(undefined, id(4))).toBeUndefined();
    expect(openTurnRun(undefined, id(4), new AbortController())).toBeNull();
    expect(openTurnRun('person-a', 'short', new AbortController())).toBeNull();
    expect(stopTurnRun('person-b', id(4))).toBe(false);
    expect(findTurnRun('person-a', id(4))).toBeTruthy();
  });

  it('a finished answer is forgotten after a while; one that said nothing at once', () => {
    const { run } = open(5);
    run.record('final', { text: 'Done' });
    run.finish();
    vi.advanceTimersByTime(KEEP_FINISHED_MS - 1000);
    expect(findTurnRun('person-a', id(5))).toBeTruthy();
    vi.advanceTimersByTime(2000);
    expect(findTurnRun('person-a', id(5))).toBeUndefined();
    const silent = open(6);
    silent.run.finish();
    expect(findTurnRun('person-a', id(6))).toBeUndefined();
  });

  it('keeps the newest few per person', () => {
    for (let i = 0; i <= MAX_PER_PERSON; i += 1) {
      const { run } = open(`p${i}`);
      run.record('final', { text: String(i) });
      run.finish();
      vi.advanceTimersByTime(10);
    }
    expect(findTurnRun('person-a', id('p0'))).toBeUndefined();
    expect(findTurnRun('person-a', id('p1'))).toBeTruthy();
    expect(findTurnRun('person-a', id(`p${MAX_PER_PERSON}`))).toBeTruthy();
  });

  it('a run nobody is connected to ends by itself; one somebody came back to does not', () => {
    const left = open(7);
    left.run.left();
    vi.advanceTimersByTime(MAX_UNWATCHED_MS + 1);
    expect(left.controller.signal.aborted).toBe(true);

    const watched = open(8);
    watched.run.left();
    const page = sink();
    watched.run.follow(page as never);
    vi.advanceTimersByTime(MAX_UNWATCHED_MS + 1);
    expect(watched.controller.signal.aborted).toBe(false);
    page.drop();
    vi.advanceTimersByTime(MAX_UNWATCHED_MS + 1);
    expect(watched.controller.signal.aborted).toBe(true);
  });

  it('a Stop that comes first ends the run when it arrives, once', () => {
    stopTurnRun('person-a', id(9));
    expect(open(9).controller.signal.aborted).toBe(true);
    const later = open(9);
    expect(later.controller.signal.aborted).toBe(false);
    expect(turnRunOf(later.controller.signal)).toBe(later.run);
  });
});

describe('a restart', () => {
  it('waits for turns to finish, then stops the rest and waits for them to settle', async () => {
    const [quick, slow] = [new AbortController(), new AbortController()];
    const quickOver = turnStarted(quick);
    const slowOver = turnStarted(slow);
    let drained = false;
    void drainTurns(10_000).then(() => (drained = true));
    await vi.advanceTimersByTimeAsync(3_000);
    quickOver();
    await vi.advanceTimersByTimeAsync(6_000);
    expect([quick.signal.aborted, slow.signal.aborted, drained]).toEqual([false, false, false]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(slow.signal.aborted).toBe(true);
    expect(drained).toBe(false); // stopped, and still writing down what it cost
    // One that was let in at the last moment is stopped as well.
    const last = new AbortController();
    const lastOver = turnStarted(last);
    slowOver();
    await vi.advanceTimersByTimeAsync(0);
    expect(last.signal.aborted).toBe(true);
    lastOver();
    await vi.advanceTimersByTimeAsync(0);
    expect(drained).toBe(true);
  });

  it('with nothing running there is nothing to wait for', async () => {
    await drainTurns(10_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

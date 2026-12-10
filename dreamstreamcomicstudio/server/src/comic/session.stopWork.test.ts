// @vitest-environment node
// Delete my account stops the account's running studio work the way Stop does, and only that account's.
import { afterEach, describe, expect, it } from 'vitest';
import { fakeDocStore, plannedDoc } from './orchestrator.fakes.js';
import { __resetSessionsForTests, getStudioSession, stopStudioWorkFor } from './session.js';

afterEach(() => __resetSessionsForTests());

describe('stopStudioWorkFor', () => {
  it('aborts a running comic of that account, leaves idle ones and other accounts alone', async () => {
    const docs = fakeDocStore();
    const open = async (id: string, userId: string) => {
      docs.docs.set(id, { userId, doc: plannedDoc(id) });
      return getStudioSession(id, userId, docs, { saveDebounceMs: 5 });
    };
    const running = await open('proj-run', 'owner-a');
    const quiet = await open('proj-idle', 'owner-a');
    const other = await open('proj-other', 'owner-b');

    let release!: () => void;
    const work = running.runExclusive(() => new Promise<void>((resolve) => { release = resolve; }));
    let releaseOther!: () => void;
    const otherWork = other.runExclusive(() => new Promise<void>((resolve) => { releaseOther = resolve; }));
    await new Promise((r) => setImmediate(r));

    expect(stopStudioWorkFor('owner-a')).toBe(1);
    expect(running.abort.signal.aborted).toBe(true);
    // An idle comic keeps a clean controller, so its next run (after Keep my account) is not stopped by this one.
    expect(quiet.abort.signal.aborted).toBe(false);
    expect(other.abort.signal.aborted).toBe(false);
    release();
    releaseOther();
    await work;
    await otherWork;
    expect(stopStudioWorkFor('nobody')).toBe(0);
  });
});

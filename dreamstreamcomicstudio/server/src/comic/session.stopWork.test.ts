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

  it('also stops a plan an earlier request started, while a newer turn holds the current controller', async () => {
    const docs = fakeDocStore();
    docs.docs.set('proj-plan', { userId: 'owner-a', doc: plannedDoc('proj-plan') });
    const session = await getStudioSession('proj-plan', 'owner-a', docs, { saveDebounceMs: 5 });
    // As routes/comic.ts does: the approved plan runs under controller A (it captured the signal when it started) …
    const planSignal = session.abort.signal;
    const releasePlan = session.retain('job');
    // … then the person sends another message: A moves to `earlier`, the new turn runs under B.
    const scope = session.stopScope;
    scope.open += 2;
    scope.earlier.add(session.abort);
    const turn = session.resetAbort();
    scope.turns.add(turn);

    expect(stopStudioWorkFor('owner-a')).toBe(1);
    expect(turn.signal.aborted).toBe(true);
    // The plan's later pages never start, so they are never charged.
    expect(planSignal.aborted).toBe(true);
    expect(session.abort.signal.aborted).toBe(true);
    expect(scope.earlier.size).toBe(0);
    releasePlan();
  });
});

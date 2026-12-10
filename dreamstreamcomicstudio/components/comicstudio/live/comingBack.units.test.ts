// Coming back (RES-1): the pure parts. What changed while away (awayLine), the comic this tab last saw
// (studioSnapshot), two tabs in step over a fake BroadcastChannel (tabSync), and the reducer's message whose stream
// dropped before its echo (awaitingSync).
import { afterEach, describe, expect, it } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { awayLine, pageRun } from './awayLine';
import { SNAPSHOT_MAX_AGE_MS, SNAPSHOT_STORAGE_KEY, forgetStudios, persistStudio, recallStudio, rememberStudio } from './studioSnapshot';
import { openTabSync, readBatch, tabSyncChannelName, type ChannelLike } from './tabSync';
import { NOT_SENT_COPY, initialStudioState, studioReducer, type StudioReducerAction, type StudioState } from '../studioReducer';

const drawn = (doc: ComicDoc, ids: string[]): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (ids.includes(p.id) ? { ...p, render: { status: 'ready' as const, history: [], asset: { path: `u/x/p/${p.id}-new.webp`, source: 'generated' as const, at: 9 } } } : p))
});

describe('awayLine: what changed while the person was away', () => {
  it('page numbers read as a person reads them', () => {
    expect(pageRun([3])).toBe('3');
    expect(pageRun([3, 4, 5])).toBe('3–5');
    expect(pageRun([5, 1, 3, 6])).toBe('1, 3 and 5–6');
  });

  it("this person's own work: pages that finished and the new messages", () => {
    const before = makeSampleDoc();
    const after: ComicDoc = {
      ...drawn(before, ['pg_2', 'pg_3']),
      rev: before.rev + 4,
      conversation: [{ id: 'a1', role: 'assistant', text: 'Pages 2 and 3 are drawn.', at: 5 }]
    };
    expect(awayLine(before, after)).toBe('While you were away: pages 2–3 finished and 1 new message');
  });

  it('someone typed or edited elsewhere: "Updated on another device"', () => {
    const before = makeSampleDoc();
    const after: ComicDoc = {
      ...before,
      rev: before.rev + 2,
      pages: before.pages.map((p) => (p.id === 'pg_2' ? { ...p, summary: 'Rewritten on the tablet' } : p)),
      conversation: [{ id: 'u9', role: 'user', text: 'Make page 2 quieter', at: 5 }]
    };
    expect(awayLine(before, after)).toBe('Updated on another device: page 2 and 1 message');
  });

  it("this tab's own message coming back is not someone else's; nothing notable is no line; an older doc is none", () => {
    const before = makeSampleDoc();
    const own: ComicDoc = { ...before, rev: before.rev + 1, conversation: [{ id: 'u1', role: 'user', text: 'Hi', at: 5 }] };
    expect(awayLine(before, own, { ownText: 'Hi' })).toBeNull();
    expect(awayLine(before, { ...before, rev: before.rev + 1 })).toBeNull();
    expect(awayLine(before, { ...drawn(before, ['pg_2']), rev: before.rev - 1 })).toBeNull();
  });
});

describe('studioSnapshot: the comic this tab last saw', () => {
  afterEach(() => forgetStudios());

  it('memory serves a remount; a hide writes this tab’s storage; a reloaded page reads it back for the same account and comic only', () => {
    const doc = makeSampleDoc();
    rememberStudio('acct:proj_1', doc, 'pages');
    expect(recallStudio('acct:proj_1', 'proj_1')?.doc).toBe(doc);
    persistStudio();
    const stored = JSON.parse(sessionStorage.getItem(SNAPSHOT_STORAGE_KEY)!);
    expect(stored).toMatchObject({ key: 'acct:proj_1', tab: 'pages' });
    // A reload: memory is empty, storage is not.
    const saved = sessionStorage.getItem(SNAPSHOT_STORAGE_KEY)!;
    forgetStudios();
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, saved);
    const back = recallStudio('acct:proj_1', 'proj_1');
    expect(back?.doc.id).toBe('proj_1');
    expect(back?.doc.rev).toBe(doc.rev);
    expect(back?.tab).toBe('pages');
    expect(recallStudio('other:proj_1', 'proj_1')).toBeNull();
    expect(recallStudio('acct:proj_2', 'proj_2')).toBeNull();
  });

  it('too old is not shown; sign-out forgets memory and storage', () => {
    const doc = makeSampleDoc();
    rememberStudio('acct:proj_1', doc);
    persistStudio();
    expect(recallStudio('acct:proj_1', 'proj_1', Date.now() + SNAPSHOT_MAX_AGE_MS + 1)).toBeNull();
    forgetStudios();
    expect(sessionStorage.getItem(SNAPSHOT_STORAGE_KEY)).toBeNull();
    expect(recallStudio('acct:proj_1', 'proj_1')).toBeNull();
  });
});

/** A fake BroadcastChannel bus: every channel of one name hears the others (never itself), at once. */
const fakeBus = () => {
  const open = new Map<string, Set<ChannelLike>>();
  const make = (name: string): ChannelLike => {
    const ch: ChannelLike = {
      onmessage: null,
      postMessage: (message) => {
        for (const other of open.get(name) ?? []) if (other !== ch) other.onmessage?.({ data: structuredClone(message) });
      },
      close: () => void open.get(name)?.delete(ch)
    };
    open.set(name, (open.get(name) ?? new Set()).add(ch));
    return ch;
  };
  return { make, open };
};

describe('tabSync: two tabs of one comic in step with no network', () => {
  it('a batch one tab posts reaches the other tab of the same comic only, checked; closed tabs hear nothing', () => {
    const bus = fakeBus();
    const heardA: number[] = [];
    const heardB: number[] = [];
    const heardOther: number[] = [];
    const a = openTabSync('acct:proj_1', { onBatch: (b) => heardA.push(b.rev) }, bus.make);
    const b = openTabSync('acct:proj_1', { onBatch: (x) => heardB.push(x.rev), onUrls: () => undefined }, bus.make);
    openTabSync('acct:proj_2', { onBatch: (x) => heardOther.push(x.rev) }, bus.make);
    a.postBatch({ rev: 7, ops: [{ op: 'brief', patch: { title: 'From tab A' } }], origin: 'user' });
    expect(heardB).toEqual([7]);
    expect(heardA).toEqual([]); // never itself
    expect(heardOther).toEqual([]);
    // Malformed batches never leave or arrive.
    a.postBatch({ rev: 0, ops: [] });
    expect(heardB).toEqual([7]);
    b.close();
    a.postBatch({ rev: 8, ops: [{ op: 'note_add', text: 'x' }] });
    expect(heardB).toEqual([7]);
    expect(bus.open.get(tabSyncChannelName('acct:proj_1'))?.size).toBe(1);
  });

  it('readBatch keeps only a well-formed batch', () => {
    expect(readBatch({ rev: 3, ops: [{ op: 'brief', patch: {} }], origin: 'director', label: ' Plan ' })).toEqual({ rev: 3, ops: [{ op: 'brief', patch: {} }], origin: 'director', label: 'Plan' });
    expect(readBatch({ rev: 3, ops: [{ nope: 1 }] })).toBeNull();
    expect(readBatch({ rev: '3', ops: [{ op: 'x' }] })).toBeNull();
    expect(readBatch({ rev: 3, ops: [{ op: 'x' }], origin: 'hacker' })).toEqual({ rev: 3, ops: [{ op: 'x' }] });
  });

  it('a missing BroadcastChannel is a quiet no-op', () => {
    const sync = openTabSync('acct:proj_1', { onBatch: () => undefined }, () => null);
    expect(() => sync.postBatch({ rev: 1, ops: [{ op: 'x' } as never] })).not.toThrow();
    sync.close();
  });
});

describe('studioReducer: a message whose stream dropped before its echo (awaitingSync)', () => {
  const run = (state: StudioState, ...actions: StudioReducerAction[]) => actions.reduce(studioReducer, state);
  const sending = () => {
    const doc = makeSampleDoc();
    return run(
      initialStudioState(),
      { type: 'load_success', doc, now: 1 },
      { type: 'stream_start', streamId: 's1', kind: 'message', now: 1 },
      { type: 'message_pending', message: { id: 'p1', text: 'Draw page 2', attachments: [], at: 1, status: 'sending', streamId: 's1' } },
      { type: 'stream_end', streamId: 's1', lost: true, now: 2 }
    );
  };

  it('a quiet drop keeps the bubble "sending" and asks for one catch-up, with no error', () => {
    const s = sending();
    expect(s.pendingMessage).toMatchObject({ status: 'sending', awaitingSync: true });
    expect(s.error).toBeNull();
    expect(s.syncDue).toBe(true);
  });

  it('the catch-up has the message: the bubble goes (the server copy shows)', () => {
    const s = sending();
    const doc = { ...s.base!, rev: s.base!.rev + 1, conversation: [{ id: 'u1', role: 'user' as const, text: 'Draw page 2', at: 2 }] };
    expect(run(s, { type: 'refresh_success', doc, now: 3 }).pendingMessage).toBeNull();
  });

  it('a turn still running may still bring it; nothing running and no message: it fails calmly with Try again', () => {
    const s = sending();
    expect(run(s, { type: 'refresh_success', doc: s.base!, now: 3, live: { turn: true, jobs: 0 } }).pendingMessage).toMatchObject({ status: 'sending', awaitingSync: true });
    const failed = run(s, { type: 'refresh_success', doc: s.base!, now: 3 }).pendingMessage;
    expect(failed).toMatchObject({ status: 'failed', error: NOT_SENT_COPY });
    expect(failed?.awaitingSync).toBeUndefined();
    expect(run(s, { type: 'refresh_error', message: 'x' }).pendingMessage).toMatchObject({ status: 'failed', error: NOT_SENT_COPY });
  });

  it('a recalled snapshot shows at once and reads as refreshing until the load answers', () => {
    const doc = makeSampleDoc();
    const shown = run(initialStudioState(), { type: 'load_snapshot', doc });
    expect(shown).toMatchObject({ loading: false, refreshing: true });
    expect(shown.doc?.id).toBe(doc.id);
    expect(run(shown, { type: 'load_success', doc: { ...doc, rev: doc.rev + 1 }, now: 2 })).toMatchObject({ refreshing: false, loading: false });
  });
});

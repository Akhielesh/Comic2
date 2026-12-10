// Coming back (RES-1): the pure parts. What changed while away (awayLine), the comic this tab last saw
// (studioSnapshot), two tabs in step over a fake BroadcastChannel (tabSync), and the reducer's message whose stream
// dropped before its echo (awaitingSync).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { awayLine, ownMessageIn, pageRun } from './awayLine';
import { SNAPSHOT_MAX_AGE_MS, __resetStudioSnapshotsForTests, forgetStudio, persistStudio, recallStudio, rememberStudio, snapshotStorageKey } from './studioSnapshot';
import { forgetOtherIdentities } from '../../../services/sessionIdentity';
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
    // The server added a note after the words: still this person's own message, not "another device".
    const noted: ComicDoc = { ...before, rev: before.rev + 1, conversation: [{ id: 'u1', role: 'user', text: 'Hi\n\n[Photos assigned: Maya]', at: 5 }] };
    expect(awayLine(before, noted, { ownText: 'Hi' })).toBeNull();
    expect(ownMessageIn(before, noted, 'Hi')?.id).toBe('u1');
    expect(awayLine(before, { ...before, rev: before.rev + 1 })).toBeNull();
    expect(awayLine(before, { ...drawn(before, ['pg_2']), rev: before.rev - 1 })).toBeNull();
  });
});

describe('studioSnapshot: the comic this tab last saw', () => {
  afterEach(() => __resetStudioSnapshotsForTests());

  it('memory serves a remount; a hide writes this tab’s storage; a reloaded page reads it back for the same account and comic only', () => {
    const doc = makeSampleDoc();
    rememberStudio('acct', 'proj_1', doc, 'pages');
    expect(recallStudio('acct', 'proj_1')?.doc).toBe(doc);
    persistStudio();
    const stored = JSON.parse(sessionStorage.getItem(snapshotStorageKey('acct'))!);
    expect(stored).toMatchObject({ projectId: 'proj_1', tab: 'pages' });
    // A reload: memory is empty, storage is not.
    const saved = sessionStorage.getItem(snapshotStorageKey('acct'))!;
    __resetStudioSnapshotsForTests();
    sessionStorage.setItem(snapshotStorageKey('acct'), saved);
    const back = recallStudio('acct', 'proj_1');
    expect(back?.doc.id).toBe('proj_1');
    expect(back?.doc.rev).toBe(doc.rev);
    expect(back?.tab).toBe('pages');
    expect(recallStudio('other', 'proj_1')).toBeNull();
    expect(recallStudio('acct', 'proj_2')).toBeNull();
  });

  it('too old is not shown; a comic that is gone is forgotten', () => {
    const doc = makeSampleDoc();
    rememberStudio('acct', 'proj_1', doc);
    persistStudio();
    expect(recallStudio('acct', 'proj_1', Date.now() + SNAPSHOT_MAX_AGE_MS + 1)).toBeNull();
    forgetStudio('acct', 'proj_1');
    expect(sessionStorage.getItem(snapshotStorageKey('acct'))).toBeNull();
    expect(recallStudio('acct', 'proj_1')).toBeNull();
  });

  it('sign-out drops it through the app’s one per-identity sweep, studio open in this page or not', () => {
    const doc = makeSampleDoc();
    rememberStudio('acct', 'proj_1', doc);
    persistStudio();
    // A page the phone discarded and reloaded into Home: the copy is in storage only.
    sessionStorage.setItem(snapshotStorageKey('acct-b'), sessionStorage.getItem(snapshotStorageKey('acct'))!);
    forgetOtherIdentities('acct-b');
    expect(sessionStorage.getItem(snapshotStorageKey('acct'))).toBeNull();
    expect(recallStudio('acct', 'proj_1')).toBeNull();
    expect(sessionStorage.getItem(snapshotStorageKey('acct-b'))).not.toBeNull();
    forgetOtherIdentities('guest');
    expect(sessionStorage.getItem(snapshotStorageKey('acct-b'))).toBeNull();
  });

  it('a hide that sends hidden, freeze and pagehide together writes the comic once', () => {
    const doc = makeSampleDoc();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    rememberStudio('acct', 'proj_1', doc, 'pages');
    persistStudio();
    persistStudio();
    rememberStudio('acct', 'proj_1', doc, 'pages'); // the same doc again (a re-render): nothing new to write
    persistStudio();
    expect(setItem.mock.calls.filter(([k]) => k === snapshotStorageKey('acct'))).toHaveLength(1);
    rememberStudio('acct', 'proj_1', { ...doc, rev: doc.rev + 1 }, 'pages');
    persistStudio();
    expect(setItem.mock.calls.filter(([k]) => k === snapshotStorageKey('acct'))).toHaveLength(2);
    setItem.mockRestore();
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
  });

  it('a read that failed says nothing about the message: it stays "sending" until a read answers, never "didn\'t reach"', () => {
    const s = sending();
    const gaveUp = run(s, { type: 'refresh_error', message: "Couldn't reach the studio just now. Your comic is as you left it." });
    expect(gaveUp.pendingMessage).toMatchObject({ status: 'sending', awaitingSync: true });
    expect(gaveUp.pendingMessage?.error).toBeUndefined();
    // The banner's Try again reads again: the server has it now.
    const doc = { ...s.base!, rev: s.base!.rev + 1, conversation: [{ id: 'u1', role: 'user' as const, text: 'Draw page 2', at: 2 }] };
    expect(run(gaveUp, { type: 'refresh_success', doc, now: 4 }).pendingMessage).toBeNull();
  });

  it('the server\'s copy with a note after the words, or hidden by the content rules, is still this bubble arriving', () => {
    const s = sending();
    const withNote = { ...s.base!, rev: s.base!.rev + 1, conversation: [{ id: 'u1', role: 'user' as const, text: 'Draw page 2\n\n[Photos assigned: Maya]', at: 2 }] };
    expect(run(s, { type: 'refresh_success', doc: withNote, now: 3 }).pendingMessage).toBeNull();
    const hidden = { ...s.base!, rev: s.base!.rev + 1, conversation: [{ id: 'u1', role: 'user' as const, text: "[Message hidden — it didn't fit DreamStream's content rules]", at: 2 }] };
    expect(run(s, { type: 'refresh_success', doc: hidden, now: 3 }).pendingMessage).toBeNull();
    // A note steered into another turn is not this message.
    const steered = { ...s.base!, rev: s.base!.rev + 1, conversation: [{ id: 'u2', role: 'user' as const, text: 'also make it rain', at: 2, steered: true as const }] };
    expect(run(s, { type: 'refresh_success', doc: steered, now: 3 }).pendingMessage).toMatchObject({ status: 'failed', error: NOT_SENT_COPY });
  });

  it('a batch that dropped a clear asks for a whole-comic read; a small "unchanged" answer never settles it, a whole read does', () => {
    const doc = makeSampleDoc();
    const pageId = doc.pages[1].id;
    const failed = { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? { ...p, render: { ...p.render, status: 'failed' as const, error: 'boom' } } : p)) };
    const loadedState = run(initialStudioState(), { type: 'load_success', doc: failed, now: 1 });
    expect(loadedState.fullRead).toBeUndefined();
    const ready = { status: 'ready' as const, asset: { path: 'u/x/p/new.webp', source: 'generated' as const, at: 2 } };
    const s = run(
      loadedState,
      { type: 'stream_start', streamId: 'a', kind: 'action', now: 1 },
      { type: 'stream_event', streamId: 'a', event: { type: 'ops', rev: failed.rev + 1, ops: [{ op: 'render', target: { kind: 'page', id: pageId }, patch: ready }], origin: 'job' }, now: 2 }
    );
    expect(s.doc?.pages[1].render.error).toBe('boom');
    expect(s).toMatchObject({ syncDue: true, fullRead: true });
    // A small read that was already out answers "unchanged": the base and the due whole read stay.
    const small = run(s, { type: 'refresh_success', doc: s.base!, now: 3, unchanged: true });
    expect(small.base).toBe(s.base);
    expect(small).toMatchObject({ syncDue: true, fullRead: true });
    // The whole comic mends it and the flag goes.
    const server = { ...s.base!, pages: s.base!.pages.map((p) => (p.id === pageId ? { ...p, render: { ...p.render, error: undefined } } : p)) };
    const whole = run(small, { type: 'refresh_success', doc: server, now: 4 });
    expect(whole.doc?.pages[1].render.error).toBeUndefined();
    expect(whole.fullRead).toBeUndefined();
    expect(whole).toMatchObject({ syncDue: false, hardRefresh: false });
    // A whole read the page hid before it answered stays due for the next read.
    expect(run(loadedState, { type: 'refresh_error', fullRead: true }).fullRead).toBe(true);
  });

  it('a first load that finds the comic gone drops the recalled copy for the fatal screen', () => {
    const shown = run(initialStudioState(), { type: 'load_snapshot', doc: makeSampleDoc() });
    const gone = run(shown, { type: 'load_error', message: 'This comic no longer exists.' });
    expect(gone).toMatchObject({ doc: null, base: null, loadError: 'This comic no longer exists.', refreshing: false });
  });

  it('a recalled snapshot shows at once and reads as refreshing until the load answers', () => {
    const doc = makeSampleDoc();
    const shown = run(initialStudioState(), { type: 'load_snapshot', doc });
    expect(shown).toMatchObject({ loading: false, refreshing: true });
    expect(shown.doc?.id).toBe(doc.id);
    expect(run(shown, { type: 'load_success', doc: { ...doc, rev: doc.rev + 1 }, now: 2 })).toMatchObject({ refreshing: false, loading: false });
  });
});

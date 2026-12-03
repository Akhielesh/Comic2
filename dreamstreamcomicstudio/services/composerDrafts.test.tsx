// Never lose a draft (G20; docs/features/composer-drafts.md): the one store every message box renders.
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COMPOSER_DRAFTS_PREFIX,
  DRAFT_LIMITS,
  __reloadComposerDraftsForTests,
  draftLostNotice,
  dropComposerDraft,
  flushComposerDrafts,
  placedPrefill,
  readComposerDraft,
  useComposerDraft,
  withPrefill,
  type DraftCodec,
  type DraftScope
} from './composerDrafts';
import { forgetOtherIdentities, IDENTITY_RECORDS } from './sessionIdentity';

interface Att {
  id: string;
  name: string;
  dataUrl: string;
  inboxPath?: string;
}

const scope = (id: string, owner = 'acct-a', surface: DraftScope['surface'] = 'chat'): DraftScope => ({ owner, surface, id });
const stored = (owner = 'acct-a') => window.sessionStorage.getItem(COMPOSER_DRAFTS_PREFIX + owner);
/** A codec like Comic Studio's: a photo in the inbox comes back by path; anything else stays on this page. */
const codec: DraftCodec<Att> = {
  toRef: (a) => ({ id: a.id, name: a.name, ...(a.inboxPath ? { inboxPath: a.inboxPath } : {}) }),
  fromRef: (r) => (r.inboxPath ? { id: r.id, name: r.name, dataUrl: '', inboxPath: r.inboxPath } : null)
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a draft outlives its box', () => {
  it('comes back when the box mounts again (switching away and back), with its attachments', () => {
    const first = renderHook(() => useComposerDraft<Att>(scope('chat-a'), codec));
    act(() => {
      first.result.current.setText('my draft for A');
      first.result.current.setAttachments([{ id: 'p1', name: 'notes.txt', dataUrl: 'data:text/plain;base64,aGk=' }]);
    });
    first.unmount();
    const again = renderHook(() => useComposerDraft<Att>(scope('chat-a'), codec));
    expect(again.result.current.draft.text).toBe('my draft for A');
    expect(again.result.current.draft.attachments.map((a) => a.id)).toEqual(['p1']);
  });

  it('keeps one draft per conversation: A → B → A', () => {
    const { result, rerender } = renderHook(({ id }) => useComposerDraft(scope(id)), { initialProps: { id: 'a' } });
    act(() => result.current.setText('for A'));
    rerender({ id: 'b' });
    expect(result.current.draft.text).toBe('');
    act(() => result.current.setText('for B'));
    rerender({ id: 'a' });
    expect(result.current.draft.text).toBe('for A');
    rerender({ id: 'b' });
    expect(result.current.draft.text).toBe('for B');
  });

  it('two boxes on one draft show the same words, and a write after the box closed still lands', () => {
    const one = renderHook(() => useComposerDraft(scope('shared')));
    const two = renderHook(() => useComposerDraft(scope('shared')));
    act(() => one.result.current.setText('typed in one'));
    expect(two.result.current.draft.text).toBe('typed in one');
    const late = one.result.current.setText;
    one.unmount();
    two.unmount();
    act(() => late('came back after the box closed'));
    expect(readComposerDraft(scope('shared')).text).toBe('came back after the box closed');
  });

  it('a box with no owner is memory only and goes with the box', async () => {
    const { result, unmount } = renderHook(() => useComposerDraft(null));
    act(() => result.current.setText('local'));
    expect(result.current.draft.text).toBe('local');
    unmount();
    await Promise.resolve();
    expect(Object.keys(window.sessionStorage).filter((k) => k.startsWith(COMPOSER_DRAFTS_PREFIX))).toEqual([]);
    const next = renderHook(() => useComposerDraft(null));
    expect(next.result.current.draft.text).toBe('');
  });

  it('renders a first draft from its first frame, after anything already there', () => {
    const plain = renderHook(() => useComposerDraft(scope('seeded'), undefined, { initialText: 'Write the lantern page' }));
    expect(plain.result.current.draft.text).toBe('Write the lantern page');
    act(() => plain.result.current.setText('Mine'));
    plain.unmount();
    const again = renderHook(() => useComposerDraft(scope('seeded'), undefined, { initialText: 'Write the lantern page' }));
    expect(again.result.current.draft.text).toBe('Mine\n\nWrite the lantern page');
  });
});

describe('this tab’s storage', () => {
  it('saves after a pause in typing, never on every keystroke', () => {
    vi.useFakeTimers();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(() => useComposerDraft(scope('typing')));
    for (const t of ['H', 'He', 'Hel', 'Hell', 'Hello']) act(() => result.current.setText(t));
    expect(setItem.mock.calls.filter(([k]) => String(k).startsWith(COMPOSER_DRAFTS_PREFIX))).toHaveLength(0);
    act(() => vi.advanceTimersByTime(DRAFT_LIMITS.saveDelayMs + 10));
    const writes = setItem.mock.calls.filter(([k]) => String(k).startsWith(COMPOSER_DRAFTS_PREFIX));
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0][1])).drafts['chat:typing'].text).toBe('Hello');
  });

  it('saves at once when the page is hidden or left', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useComposerDraft(scope('leaving')));
    act(() => result.current.setText('Before the tab hides'));
    expect(stored()).toBeNull();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    expect(JSON.parse(stored() as string).drafts['chat:leaving'].text).toBe('Before the tab hides');
    act(() => result.current.setText('Before the page goes'));
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(stored() as string).drafts['chat:leaving'].text).toBe('Before the page goes');
  });

  it('a reload brings the words back, and an inbox photo by its path, but never any bytes', () => {
    const { result, unmount } = renderHook(() => useComposerDraft<Att>(scope('comic-1', 'acct-a', 'director'), codec));
    act(() => {
      result.current.setText('Make page 2 rain');
      result.current.setAttachments([
        { id: 'ph', name: 'cat.jpg', dataUrl: 'data:image/jpeg;base64,QUJDRA==', inboxPath: 'u/x/p/comic-1/inbox/cat.webp' },
        { id: 'sc', name: 'script.txt', dataUrl: 'data:text/plain;base64,U0NSSVBUIEJZVEVT' }
      ]);
    });
    unmount();
    __reloadComposerDraftsForTests();
    const raw = stored() as string;
    expect(raw).not.toContain('base64');
    expect(raw).not.toContain('QUJDRA');
    expect(JSON.parse(raw).drafts['director:comic-1'].attachments).toEqual([
      { id: 'ph', name: 'cat.jpg', inboxPath: 'u/x/p/comic-1/inbox/cat.webp' },
      { id: 'sc', name: 'script.txt' }
    ]);
    const back = renderHook(() => useComposerDraft<Att>(scope('comic-1', 'acct-a', 'director'), codec));
    expect(back.result.current.draft.text).toBe('Make page 2 rain');
    expect(back.result.current.draft.attachments).toEqual([{ id: 'ph', name: 'cat.jpg', dataUrl: '', inboxPath: 'u/x/p/comic-1/inbox/cat.webp' }]);
    // The script's bytes never left the page: the box names it once.
    expect(back.result.current.draft.lost).toEqual([{ name: 'script.txt', why: 'reload' }]);
    expect(draftLostNotice(back.result.current.draft.lost)).toBe('“script.txt” wasn’t kept when the page reloaded. Add it again.');
    act(() => back.result.current.clearLost());
    expect(back.result.current.draft.lost).toEqual([]);
  });

  it('a draft nobody touched for seven days is gone', () => {
    const now = Date.now();
    window.sessionStorage.setItem(
      COMPOSER_DRAFTS_PREFIX + 'acct-a',
      JSON.stringify({
        v: 1,
        drafts: {
          'chat:old': { text: 'eight days old', at: now - DRAFT_LIMITS.maxAgeMs - 86_400_000 },
          'chat:fresh': { text: 'from this morning', at: now - 3_600_000 }
        }
      })
    );
    expect(readComposerDraft(scope('old')).text).toBe('');
    expect(readComposerDraft(scope('fresh')).text).toBe('from this morning');
    // And one in memory past the line, on a page left open.
    const { result } = renderHook(() => useComposerDraft(scope('kept-open')));
    act(() => result.current.setText('left open'));
    vi.spyOn(Date, 'now').mockReturnValue(now + DRAFT_LIMITS.maxAgeMs + 60_000);
    expect(readComposerDraft(scope('kept-open')).text).toBe('');
  });

  it('anything malformed in storage reads as no draft', () => {
    window.sessionStorage.setItem(COMPOSER_DRAFTS_PREFIX + 'acct-a', '{"v":1,"drafts":{"chat:x":{"text":5}}');
    expect(readComposerDraft(scope('x')).text).toBe('');
    window.sessionStorage.setItem(COMPOSER_DRAFTS_PREFIX + 'acct-b', JSON.stringify({ v: 2, drafts: { 'chat:x': { text: 'hi', at: Date.now() } } }));
    expect(readComposerDraft(scope('x', 'acct-b')).text).toBe('');
  });

  it('blocked or full storage never stops typing, and a full quota keeps the newest drafts', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const { result } = renderHook(() => useComposerDraft(scope('blocked')));
    act(() => result.current.setText('Still editable'));
    act(() => flushComposerDrafts());
    expect(result.current.draft.text).toBe('Still editable');
    blocked.mockRestore();

    // Room for one record only: the older draft leaves storage (it stays on screen), the newer one is kept.
    const older = renderHook(() => useComposerDraft(scope('older')));
    act(() => older.result.current.setText('older words'));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    const newer = renderHook(() => useComposerDraft(scope('newer')));
    act(() => newer.result.current.setText('newer words'));
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith(COMPOSER_DRAFTS_PREFIX) && JSON.parse(v).drafts && Object.keys(JSON.parse(v).drafts).length > 1) throw new Error('QuotaExceededError');
      real.call(this, k, v);
    });
    act(() => flushComposerDrafts());
    expect(Object.keys(JSON.parse(stored() as string).drafts)).toEqual(['chat:newer']);
    expect(older.result.current.draft.text).toBe('older words');
  });

  it('a deleted chat’s draft goes with it', () => {
    const { result } = renderHook(() => useComposerDraft(scope('deleted')));
    act(() => result.current.setText('about to go'));
    act(() => dropComposerDraft(scope('deleted')));
    expect(result.current.draft.text).toBe('');
    act(() => flushComposerDrafts());
    expect(stored()).toBeNull();
  });
});

describe('another account on this tab', () => {
  it('drops the old account’s drafts from memory and storage, and ignores a late write for it', () => {
    const { result } = renderHook(() => useComposerDraft(scope('private', 'acct-a')));
    act(() => result.current.setText('Private words'));
    act(() => flushComposerDrafts());
    expect(stored('acct-a')).toContain('Private words');
    const lateWrite = result.current.setText;
    act(() => forgetOtherIdentities('acct-b'));
    expect(result.current.draft.text).toBe('');
    expect(stored('acct-a')).toBeNull();
    act(() => lateWrite('A reply that came back after sign-out'));
    act(() => flushComposerDrafts());
    expect(readComposerDraft(scope('private', 'acct-a')).text).toBe('');
    expect(stored('acct-a')).toBeNull();
    // The new account writes as usual.
    const next = renderHook(() => useComposerDraft(scope('private', 'acct-b')));
    act(() => next.result.current.setText('Mine'));
    expect(next.result.current.draft.text).toBe('Mine');
  });

  it('is one of the per-identity records the sweep knows', () => {
    expect(COMPOSER_DRAFTS_PREFIX).toBe(IDENTITY_RECORDS.composerDrafts);
  });
});

describe('withPrefill: a prefill never replaces what someone wrote', () => {
  it('goes after the words on a new line, into an empty box as is', () => {
    expect(withPrefill('', 'Change page 3: ')).toBe('Change page 3: ');
    expect(withPrefill('   ', 'Change page 3: ')).toBe('Change page 3: ');
    expect(withPrefill('Make the hero taller.\n', 'Change page 3: ')).toBe('Make the hero taller.\n\nChange page 3: ');
  });
  it('replaces only a prefill nobody touched (the words before it stay), and never doubles the same one', () => {
    const alone = placedPrefill('Change page 2: ', 'Change page 2: ');
    expect(withPrefill('Change page 2: ', 'Change page 3: ', alone)).toBe('Change page 3: ');
    expect(withPrefill('Change page 2: make it rain', 'Change page 3: ', alone)).toBe('Change page 2: make it rain\n\nChange page 3: ');
    const afterNote = placedPrefill('Note\n\nChange page 2: ', 'Change page 2: ');
    expect(withPrefill('Note\n\nChange page 2: ', 'Change page 3: ', afterNote)).toBe('Note\n\nChange page 3: ');
    expect(withPrefill('Note\n\nChange the cover: ', 'Change the cover: ')).toBe('Note\n\nChange the cover: ');
    expect(placedPrefill('Note', 'Change page 2: ')).toBeNull();
  });
  it('the notice for photos that were still uploading', () => {
    expect(draftLostNotice([{ name: 'a.jpg', why: 'upload' }])).toBe('“a.jpg” was still uploading when you left. Add it again.');
    expect(draftLostNotice([{ name: 'a.jpg', why: 'upload' }, { name: 'b.jpg', why: 'upload' }])).toBe('2 photos were still uploading when you left. Add them again.');
    expect(draftLostNotice([])).toBeNull();
  });
});

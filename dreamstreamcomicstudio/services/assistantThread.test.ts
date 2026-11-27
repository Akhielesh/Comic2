import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ASSISTANT_THREAD_LIMITS,
  ASSISTANT_THREAD_PREFIX,
  assistantHistoryOf,
  assistantThreadKey,
  clearAssistantThread,
  markStopped,
  readAssistantThread,
  resetAssistantThreadsForTests,
  updateAssistantThread,
  withoutItems,
  type AssistantThreadItem
} from './assistantThread';
import { forgetOtherIdentities, IDENTITY_RECORDS } from './sessionIdentity';

afterEach(() => {
  window.sessionStorage.clear();
  resetAssistantThreadsForTests();
  vi.restoreAllMocks();
});

const q = (id: string, text: string, extra: Partial<AssistantThreadItem> = {}): AssistantThreadItem => ({ id, role: 'user', text, ...extra });
const a = (id: string, text: string, extra: Partial<AssistantThreadItem> = {}): AssistantThreadItem => ({ id, role: 'model', text, ...extra });

describe('assistantHistoryOf: what the model hears again', () => {
  it('keeps answered questions and their replies', () => {
    expect(assistantHistoryOf([q('1', 'Hi'), a('2', 'Hello'), q('3', 'How do pages work?'), a('4', 'Like this.')])).toEqual([
      { role: 'user', text: 'Hi' },
      { role: 'model', text: 'Hello' },
      { role: 'user', text: 'How do pages work?' },
      { role: 'model', text: 'Like this.' }
    ]);
  });

  it('leaves out the app’s own bubbles and the question each one answers', () => {
    const items = [
      q('1', 'First'),
      a('2', 'Answer one'),
      q('3', 'Second'),
      a('4', "You've used your DreamStream usage for now.", { local: 'limit' }),
      q('5', 'Third'),
      a('6', 'Guests can ask 5 questions an hour.', { local: 'rate' }),
      q('7', 'Fourth'),
      a('8', 'Answer four')
    ];
    expect(assistantHistoryOf(items)).toEqual([
      { role: 'user', text: 'First' },
      { role: 'model', text: 'Answer one' },
      { role: 'user', text: 'Fourth' },
      { role: 'model', text: 'Answer four' }
    ]);
  });

  it('leaves out a stopped question and a question still waiting', () => {
    expect(assistantHistoryOf([q('1', 'Stopped one', { stopped: true }), q('2', 'Hi'), a('3', 'Hello'), q('4', 'Waiting')])).toEqual([
      { role: 'user', text: 'Hi' },
      { role: 'model', text: 'Hello' }
    ]);
  });
});

describe('the thread store', () => {
  it('keys by account, guests share one key', () => {
    expect(assistantThreadKey('acct-1')).toBe('acct-1');
    expect(assistantThreadKey(null)).toBe('guest');
    expect(assistantThreadKey(undefined)).toBe('guest');
  });

  it('a reload (memory gone) reads the thread back from this tab', () => {
    updateAssistantThread('acct-1', () => ({ items: [q('1', 'Hi', { projectId: 'p1' }), a('2', 'Hello', { projectId: 'p1', saved: true })], project: { id: 'p1', name: 'Harbour' } }));
    const before = readAssistantThread('acct-1');
    resetAssistantThreadsForTests();
    const after = readAssistantThread('acct-1');
    expect(after).not.toBe(before);
    expect(after).toEqual(before);
    // The same object on every read until it changes (useSyncExternalStore).
    expect(readAssistantThread('acct-1')).toBe(after);
  });

  it('a reload while a reply was on its way: the question says Stopped (no request from the old page can answer it)', () => {
    updateAssistantThread('acct-1', () => ({ items: [q('1', 'Hi'), a('2', 'Hello'), q('3', 'Waiting'), q('4', 'Also waiting')] }));
    // On this page the question still waits for its reply.
    expect(readAssistantThread('acct-1').items[2].stopped).toBeUndefined();
    resetAssistantThreadsForTests();
    expect(readAssistantThread('acct-1').items).toEqual([q('1', 'Hi'), a('2', 'Hello'), q('3', 'Waiting', { stopped: true }), q('4', 'Also waiting', { stopped: true })]);
    // A question answered by the app's own note is answered: it stays as it was.
    updateAssistantThread('acct-2', () => ({ items: [q('5', 'Busy?'), a('6', 'Try again in a minute.', { local: 'busy', retryText: 'Busy?' })] }));
    resetAssistantThreadsForTests();
    expect(readAssistantThread('acct-2').items[0].stopped).toBeUndefined();
  });

  it('never trusts what it reads: malformed bubbles go, a broken record is empty', () => {
    window.sessionStorage.setItem(
      ASSISTANT_THREAD_PREFIX + 'acct-1',
      JSON.stringify({ v: 1, items: [q('1', 'Hi'), { id: 'x' }, { id: '2', role: 'system', text: 'no' }, a('3', 'Hello', { local: 'nope' as never, stopped: true })] })
    );
    expect(readAssistantThread('acct-1').items).toEqual([q('1', 'Hi'), a('3', 'Hello')]);
    resetAssistantThreadsForTests();
    window.sessionStorage.setItem(ASSISTANT_THREAD_PREFIX + 'acct-1', '{not json');
    expect(readAssistantThread('acct-1').items).toEqual([]);
  });

  it('keeps the newest bubbles past the cap', () => {
    const many = Array.from({ length: ASSISTANT_THREAD_LIMITS.items + 10 }, (_, i) => q(`m${i}`, `Question ${i}`));
    updateAssistantThread('acct-1', () => ({ items: many }));
    const items = readAssistantThread('acct-1').items;
    expect(items).toHaveLength(ASSISTANT_THREAD_LIMITS.items);
    expect(items[items.length - 1].id).toBe(`m${ASSISTANT_THREAD_LIMITS.items + 9}`);
  });

  it('works in memory when storage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    updateAssistantThread('acct-1', () => ({ items: [q('1', 'Hi')] }));
    expect(readAssistantThread('acct-1').items).toEqual([q('1', 'Hi')]);
  });

  it('forgets every other identity, in memory and in this tab', () => {
    updateAssistantThread('acct-1', () => ({ items: [q('1', 'Mine'), a('1a', 'Yours')] }));
    updateAssistantThread('guest', () => ({ items: [q('2', 'Guest'), a('2a', 'Hello guest')] }));
    // Another identity's record from earlier on this tab, never loaded on this page.
    window.sessionStorage.setItem(ASSISTANT_THREAD_PREFIX + 'acct-old', JSON.stringify({ v: 1, items: [q('3', 'Old')] }));
    window.sessionStorage.setItem('ds.other.v1.acct-1', 'kept');
    forgetOtherIdentities('guest');
    expect(ASSISTANT_THREAD_PREFIX).toBe(IDENTITY_RECORDS.assistantThread);
    expect(window.sessionStorage.getItem(ASSISTANT_THREAD_PREFIX + 'acct-1')).toBeNull();
    expect(window.sessionStorage.getItem(ASSISTANT_THREAD_PREFIX + 'acct-old')).toBeNull();
    expect(window.sessionStorage.getItem('ds.other.v1.acct-1')).toBe('kept');
    expect(readAssistantThread('acct-1').items).toEqual([]);
    expect(readAssistantThread('guest').items).toEqual([q('2', 'Guest'), a('2a', 'Hello guest')]);
  });

  it('clearing empties the thread and its storage', () => {
    updateAssistantThread('acct-1', () => ({ items: [q('1', 'Hi')], project: { id: 'p1', name: 'A' } }));
    clearAssistantThread('acct-1');
    expect(readAssistantThread('acct-1')).toEqual({ items: [] });
    expect(window.sessionStorage.getItem(ASSISTANT_THREAD_PREFIX + 'acct-1')).toBeNull();
  });
});

describe('pure edits', () => {
  it('markStopped marks the question in place, once', () => {
    const thread = { items: [q('1', 'Hi'), a('2', 'Hello'), q('3', 'Next')] };
    const next = markStopped(thread, '3');
    expect(next.items[2]).toEqual(q('3', 'Next', { stopped: true }));
    expect(markStopped(next, '3')).toBe(next);
    expect(markStopped(thread, 'missing')).toBe(thread);
  });

  it('withoutItems drops by id', () => {
    const thread = { items: [q('1', 'Hi'), a('2', 'Oops', { local: 'error', retryText: 'Hi' })] };
    expect(withoutItems(thread, ['1', '2']).items).toEqual([]);
    expect(withoutItems(thread, ['x'])).toBe(thread);
  });
});

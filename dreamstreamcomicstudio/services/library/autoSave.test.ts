// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryDoc, LibraryResource } from '../../shared/library/types';
import { AUTO_FILE_BYTES, AUTO_PER_ANSWER, AUTO_PER_DAY, autoSaveOn, countSaved, decideSave, savedToday, setAutoSave, type SaveContext } from './autoSave';

const MB = 1024 * 1024;
const paper: LibraryResource = { url: 'https://arxiv.org/pdf/2101.00001', pageUrl: 'https://arxiv.org/abs/2101.00001', title: 'A paper', sizeBytes: 2 * MB, licence: { basis: 'publisher-free', words: 'Free to download from arXiv' } };
const usage = { usedBytes: 0, heldBytes: 0, limitBytes: 500 * MB, maxFileBytes: 50 * MB, count: 0 };
const ctx = (over: Partial<SaveContext> = {}): SaveContext => ({ on: true, docs: [], usage, account: true, connected: false, fromAnswer: 0, today: 0, ...over });
const decide = (r: Partial<LibraryResource>, c: Partial<SaveContext> = {}) => {
  const { action, reason } = decideSave({ ...paper, ...r }, ctx(c));
  return `${action}: ${reason}`;
};

describe('what is saved by itself', () => {
  it('a small free file, while there is room', () => {
    expect(decide({})).toBe('save: fits');
    expect(decide({ sizeBytes: undefined })).toBe('save: fits');
  });
  it.each([
    ['the setting is off', {}, { on: false }, 'ask: setting-off'],
    ['it came with a connected account', {}, { connected: true }, 'ask: connected'],
    ['it is a large download', { sizeBytes: AUTO_FILE_BYTES + 1 }, {}, 'ask: large'],
    ['the answer had enough already', {}, { fromAnswer: AUTO_PER_ANSWER }, 'ask: enough-from-answer'],
    ['the day had enough already', {}, { today: AUTO_PER_DAY }, 'ask: enough-today'],
    ['it would take the last of the room', {}, { usage: { ...usage, usedBytes: 399 * MB } }, 'ask: little-room'],
    ['a save that is running takes the last of the room', { sizeBytes: undefined }, { usage: { ...usage, usedBytes: 390 * MB, heldBytes: 8 * MB } }, 'ask: little-room']
  ])('asks when %s', (_when, r, c, want) => expect(decide(r, c)).toBe(want));
  it('remembers only where it is when it is too large to keep', () => expect(decide({ sizeBytes: 51 * MB })).toBe('link: too-big'));
  it('leaves an ordinary link alone without a licence, or without an account to keep it in', () => {
    expect(decide({ licence: undefined })).toBe('leave: no-licence');
    expect(decide({}, { account: false })).toBe('leave: no-account');
  });
  it('knows what is here already, by its file or its page', () => {
    const have = (d: Partial<LibraryDoc>) => ({ docs: [{ id: 'x', ...d } as LibraryDoc] });
    expect(decide({}, have({ fileUrl: paper.url }))).toBe('have: here-already');
    expect(decide({}, have({ pageUrl: paper.pageUrl, fileUrl: 'https://elsewhere.example/x.pdf' }))).toBe('have: here-already');
    expect(decide({ pageUrl: undefined }, have({ fileUrl: 'https://elsewhere.example/x.pdf' }))).toBe('save: fits');
  });
});

describe('the setting and the count', () => {
  beforeEach(() => localStorage.clear());
  it('is on until somebody turns it off, for their account only', () => {
    expect(autoSaveOn('ann')).toBe(true);
    setAutoSave('ann', false);
    expect([autoSaveOn('ann'), autoSaveOn('ben')]).toEqual([false, true]);
    setAutoSave('ann', true);
    expect(autoSaveOn('ann')).toBe(true);
  });
  it('starts again each day', () => {
    const now = Date.UTC(2026, 5, 1, 12);
    countSaved('ann', now);
    countSaved('ann', now);
    expect(savedToday('ann', now)).toBe(2);
    expect(savedToday('ben', now)).toBe(0);
    expect(savedToday('ann', now + 24 * 3600_000)).toBe(0);
  });
});

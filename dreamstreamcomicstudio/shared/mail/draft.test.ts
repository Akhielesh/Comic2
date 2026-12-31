import { describe, expect, it } from 'vitest';
import { addressesOf, checkDraft, isAddress, wordCount, wrongWeekday } from './draft';

const now = Date.parse('2026-12-31T10:00:00Z');
const draft = (body: string, more = {}) => ({ to: 'dana@example.org', subject: 'Review', body, ...more });
const codes = (body: string, more = {}) => checkDraft(draft(body, more), now).map((n) => n.code);

describe('what is missing in a draft', () => {
  it('has nothing to say about a whole one', () => {
    expect(checkDraft(draft('Hi Dana, Thursday 14 January works for me. No attachment this time.'), now)).toEqual([]);
  });
  it('misses who, what about, and a whole address', () => {
    expect(codes('Hi', { to: '', subject: ' ' })).toEqual(['to', 'subject']);
    expect(codes('Hi', { to: 'Dana <dana@example>, lee@example.org' })).toEqual(['address']);
    expect(checkDraft({ to: '', subject: '', body: 'Yes.' }, now, { reply: true })).toEqual([]);
  });
  it('finds a gap, and where it is', () => {
    const [note] = checkDraft(draft('Dear [Name], see you soon.'), now);
    expect(note).toMatchObject({ code: 'gap', say: '“[Name]” is still to fill in.', at: [5, 11] });
  });
  it('finds a file that is named and not there, but not in the mail quoted below', () => {
    expect(checkDraft(draft('Please find Quote oak.pdf attached.'), now)[0]).toMatchObject({ say: '“Quote oak.pdf” is named, and no file goes along from here. Attach it before you send.', at: [12, 25] });
    expect(codes('الملف مرفق.')).toEqual(['file']);
    expect(codes('Das Angebot ist im Anhang.')).toEqual(['file']);
    expect(codes('Thanks.\n\n> The file is attached.')).toEqual([]);
    expect(codes('I send it without any attachment.')).toEqual([]);
  });
  it('finds a weekday that is another day', () => {
    expect(checkDraft(draft('Let us meet on Friday, 14 January.'), now, { locale: 'en-GB' })[0].say).toBe('“Friday, 14 January”: 14 January is a Thursday.');
    expect(wrongWeekday('Freitag, den 15. Januar 2027', now)).toBeNull();
    expect(wrongWeekday('Montag, 15. Januar 2027', now)?.day).toBe(5);
    expect(wrongWeekday('vendredi 15 janvier 2027', now)).toBeNull();
    expect(wrongWeekday('Tuesday, January 14th', now)?.words).toBe('Tuesday, January 14th');
  });
  it('counts words and reads addresses', () => {
    expect(wordCount('One, two three.')).toBe(3);
    expect(wordCount(' ')).toBe(0);
    expect(addressesOf('Dana <dana@example.org>; lee@example.org')).toEqual(['dana@example.org', 'lee@example.org']);
    expect(isAddress('a@b')).toBe(false);
  });
});

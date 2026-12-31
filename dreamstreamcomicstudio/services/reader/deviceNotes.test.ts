// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryHighlight } from '../../shared/library/types';
import { forgetLibraryOf, readerNotesKey } from '../library/owner';
import { changeNotes, forgetNotes, MOST_HIGHLIGHTS, notesOf } from './deviceNotes';

const stays = vi.hoisted(() => ({ mode: 'local' }));
vi.mock('../supabase', () => ({ getAuthPersistMode: () => stays.mode }));

const mark = (id: string, text = 'words'): LibraryHighlight => ({ id, at: 'p:1', text, hue: 3, asked: [], createdAt: 1, updatedAt: 1 });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stays.mode = 'local';
});
afterEach(() => void vi.restoreAllMocks());

describe('what is left in a file that is not in the library', () => {
  it('is kept by file and by person', () => {
    expect(notesOf('ann', 'f1')).toBeNull();
    expect(changeNotes('ann', 'f1', 'Tides.pdf', (n) => ({ ...n, highlights: [mark('a')] }))).toBe(true);
    expect(notesOf('ann', 'f1')).toMatchObject({ name: 'Tides.pdf', highlights: [{ id: 'a' }] });
    expect(notesOf('bob', 'f1')).toBeNull();
    expect(notesOf('ann', 'f2')).toBeNull();
    forgetNotes('ann', 'f1');
    expect(notesOf('ann', 'f1')).toBeNull();
  });

  it('forgets the files read longest ago first, and one with highlights last', () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1);
    changeNotes('ann', 'marked', 'Marked', (n) => ({ ...n, highlights: [mark('a')] }));
    for (let i = 0; i < 90; i += 1) {
      now.mockReturnValue(10 + i);
      changeNotes('ann', `f${i}`, 'File', (n) => ({ ...n, place: { at: 'p:2', percent: 5, when: 1 } }));
    }
    now.mockRestore();
    expect(notesOf('ann', 'marked')).not.toBeNull();
    expect(notesOf('ann', 'f0')).toBeNull();
    expect(notesOf('ann', 'f89')).not.toBeNull();
  });

  it('keeps a bounded number of highlights, each of a bounded length, and never lets an old one go for a new one', () => {
    const many = Array.from({ length: MOST_HIGHLIGHTS }, (_, i) => mark(`h${i}`, 'x'.repeat(5_000)));
    expect(changeNotes('ann', 'f1', 'File', (n) => ({ ...n, highlights: many }))).toBe(true);
    expect(notesOf('ann', 'f1')!.highlights[0].text).toHaveLength(2_000);
    expect(changeNotes('ann', 'f1', 'File', (n) => ({ ...n, highlights: [...n.highlights, mark('one more')] }))).toBe(false);
    expect(notesOf('ann', 'f1')!.highlights.map((h) => h.id)).toEqual(many.map((h) => h.id));
    // The place, a note and taking one out still work in a full file.
    expect(changeNotes('ann', 'f1', 'File', (n) => ({ ...n, highlights: n.highlights.slice(1) }))).toBe(true);
    expect(changeNotes('ann', 'f1', 'File', (n) => ({ ...n, highlights: [...n.highlights, mark('one more')] }))).toBe(true);
  });

  it('never lets a marked file go, however many there are', () => {
    for (let i = 0; i < 90; i += 1) expect(changeNotes('ann', `f${i}`, 'File', (n) => ({ ...n, highlights: [mark('a')] }))).toBe(true);
    for (let i = 0; i < 90; i += 1) expect(notesOf('ann', `f${i}`)?.highlights).toHaveLength(1);
  });

  it('says so when the device has no room', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(changeNotes('ann', 'f1', 'File', (n) => n)).toBe(false);
    full.mockRestore();
  });

  describe('on a full device', () => {
    /** Room for so many characters and no more, as a browser has it. */
    const roomFor = (chars: number) => {
      const set = Storage.prototype.setItem.bind(localStorage);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (value.length > chars) throw new DOMException('full', 'QuotaExceededError');
        set(key, value);
      });
    };
    const stored = () => localStorage.getItem(readerNotesKey('ann'))!.length;

    it('reading on lets places go, and never a highlight of another file', () => {
      for (let i = 0; i < 20; i += 1) changeNotes('ann', `marked${i}`, 'File', (n) => ({ ...n, highlights: [mark('a', 'x'.repeat(500))] }));
      roomFor(stored() + 10);
      expect(changeNotes('ann', 'read', 'File', (n) => ({ ...n, place: { at: 'p:2', percent: 5, when: 1 } }))).toBe(false);
      for (let i = 0; i < 20; i += 1) expect(notesOf('ann', `marked${i}`)?.highlights).toHaveLength(1);
    });

    it('a new highlight takes the room of old places, and says so when there is none left', () => {
      changeNotes('ann', 'marked', 'File', (n) => ({ ...n, highlights: [mark('a', 'x'.repeat(500))] }));
      for (let i = 0; i < 20; i += 1) changeNotes('ann', `read${i}`, 'File', (n) => ({ ...n, place: { at: 'p:2', percent: 5, when: 1 } }));
      roomFor(stored() + 10);
      expect(changeNotes('ann', 'second', 'File', (n) => ({ ...n, highlights: [mark('b', 'x'.repeat(500))] }))).toBe(true);
      expect(changeNotes('ann', 'third', 'File', (n) => ({ ...n, highlights: [mark('c', 'x'.repeat(1_900))] }))).toBe(false);
      expect(notesOf('ann', 'marked')?.highlights).toHaveLength(1);
      expect(notesOf('ann', 'second')?.highlights).toHaveLength(1);
      expect(notesOf('ann', 'third')).toBeNull();
    });
  });

  it('ends with the tab for somebody whose sign-in does', () => {
    stays.mode = 'session';
    changeNotes('ann', 'f1', 'File', (n) => ({ ...n, highlights: [mark('a')] }));
    expect(localStorage.getItem(readerNotesKey('ann'))).toBeNull();
    expect(notesOf('ann', 'f1')?.highlights).toHaveLength(1);
    void forgetLibraryOf('ann');
    expect(notesOf('ann', 'f1')).toBeNull();
  });

  it('is nothing at all when what is stored is not what was written', () => {
    localStorage.setItem(readerNotesKey('ann'), '[1,2');
    expect(notesOf('ann', 'f1')).toBeNull();
    localStorage.setItem(readerNotesKey('ann'), JSON.stringify({ f1: { name: 'x' }, f2: null }));
    expect(notesOf('ann', 'f1')).toBeNull();
    expect(changeNotes('ann', 'f1', 'File', (n) => ({ ...n, highlights: [...n.highlights, mark('a')] }))).toBe(true);
  });

  it('leaves the device with the account', () => {
    changeNotes('ann', 'f1', 'File', (n) => n);
    forgetLibraryOf('ann');
    expect(localStorage.getItem(readerNotesKey('ann'))).toBeNull();
  });
});

// What the Library's shelves say about a book: how far the reading got, what matches a search, in which order.
import { describe, expect, it } from 'vitest';
import type { LibraryDoc, LibraryHighlight } from '../../../shared/library/types';
import { coverSlot, foundHighlight, kindWords, lineOf, onShelf, progressWords, sourceWords, spokenLine } from './shelfModel';

const mark = (text: string, note?: string): LibraryHighlight => ({ id: text, at: 'c:0', text, hue: 1, note, asked: [], createdAt: 1, updatedAt: 1 });
const doc = (id: string, over: Partial<LibraryDoc> = {}): LibraryDoc => ({ id, shelf: 'book', kind: 'epub', title: id, kept: 'account', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: 1, updatedAt: 1, ...over });
const ids = (docs: LibraryDoc[]) => docs.map((d) => d.id);

describe('the shelves', () => {
  const docs = [
    doc('Tides', { author: 'M. Quill', createdAt: 3, storedBytes: 5, highlights: [mark('The moon pulls the water', 'why both sides')], tags: ['coast'] }),
    doc('The Atlas', { createdAt: 2, openedAt: 9, storedBytes: 50 }),
    doc('Notes', { shelf: 'document', createdAt: 1 })
  ];
  it('keep books and documents apart, in the order asked for', () => {
    expect(ids(onShelf(docs, { shelf: 'document' }))).toEqual(['Notes']);
    expect(ids(onShelf(docs, { shelf: 'book', sort: 'read' }))).toEqual(['The Atlas', 'Tides']);
    expect(ids(onShelf(docs, { shelf: 'book', sort: 'added' }))).toEqual(['Tides', 'The Atlas']);
    expect(ids(onShelf(docs, { shelf: 'book', sort: 'size' }))).toEqual(['The Atlas', 'Tides']);
  });
  it('a search reads titles, authors, tags, highlights and their notes, each word anywhere', () => {
    for (const q of ['quill', 'COAST', 'moon water', 'both sides', 'quill moon']) expect(ids(onShelf(docs, { query: q }))).toEqual(['Tides']);
    expect(onShelf(docs, { query: 'moon volcano' })).toEqual([]);
    expect(foundHighlight(docs[0], 'moon')?.text).toBe('The moon pulls the water');
    expect(foundHighlight(docs[0], 'quill')).toBeNull();
  });
  it('says how far the reading got, and nothing for a book not opened', () => {
    expect(progressWords(docs[0])).toBeNull();
    expect(progressWords(doc('a', { place: { at: 'x', percent: 41.6, when: 1 } }))).toBe('42% read');
    expect(progressWords(doc('a', { place: { at: 'x', percent: 99.7, when: 1 } }))).toBe('Finished');
    expect(progressWords(doc('a', { place: { at: 'x', percent: 0, when: 1 } }))).toBe('Just started');
  });
  it('a link is called a link, and says where it leads', () => {
    const link = doc('x', { kept: 'link', pageUrl: 'https://www.example.org/x' });
    expect([kindWords(link), sourceWords(link), lineOf(link)]).toEqual(['Link', 'example.org', ['Link', 'example.org']]);
    expect(spokenLine(doc('Tides', { author: 'M. Quill' }))).toBe('Tides, by M. Quill. EPUB book. Added by you');
  });
  it('a cover without a picture keeps its tint', () => {
    const slot = coverSlot(docs[0]);
    expect(slot).toBeGreaterThanOrEqual(1);
    expect(slot).toBeLessThanOrEqual(7);
    const renamed: LibraryDoc = { ...docs[0], updatedAt: 99, title: 'Another name' };
    expect(coverSlot(renamed)).toBe(slot);
  });
});

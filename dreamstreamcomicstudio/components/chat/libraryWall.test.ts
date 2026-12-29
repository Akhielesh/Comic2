// The Library's list: what goes on the wall, in what order, and what search and the tabs find.
import { describe, expect, it } from 'vitest';
import type { ChatSession } from '../../services/chatStorage';
import type { CustomDashboard } from '../../services/customDashboards';
import type { LibraryItem } from '../../services/chatLibrary';
import type { Project } from '../../types';
import { buildWall, countWall, filterWall, previewOf, textPreview } from './libraryWall';

const at = (day: number) => new Date(2026, 11, day, 12).getTime();
const sessions = [
  {
    id: 's1',
    title: 'Four days in Lisbon',
    updatedAt: at(20),
    turns: [
      { id: 't1', role: 'user', content: '', createdAt: at(20), attachments: [
        { id: 'a1', name: 'Hotel.pdf', mimeType: 'application/pdf', kind: 'document', dataUrl: 'data:application/pdf;base64,JVBERg==' },
        { id: 'a2', name: 'Notes', mimeType: 'text/plain', kind: 'text', dataUrl: 'data:text/plain;base64,aGk=' }
      ] },
      { id: 't2', role: 'assistant', content: '', createdAt: at(22), images: [{ url: 'https://pics.example/tram.jpg', title: 'Tram 28', source: 'web' }] }
    ]
  }
] as unknown as ChatSession[];
const boards = [{ id: 'b1', name: 'Morning', tiles: [{ id: 'x', label: 'Weather' }, { id: 'y', label: 'News' }], createdAt: new Date(at(1)).toISOString(), updatedAt: new Date(at(24)).toISOString(), editedAt: new Date(at(21)).toISOString() }] as unknown as CustomDashboard[];
const comics = [
  { id: 'c1', name: 'Lighthouse', createdAt: at(2), updatedAt: at(25), isPublic: false, state: { panels: [{ imageUrl: 'x' }, {}] } },
  { id: 'c2', name: '', createdAt: at(2), updatedAt: at(3), isPublic: true, state: { panels: [], coverImageUrl: 'cover.png' } }
] as unknown as Project[];

const wall = buildWall({ sessions, boards, comics });
const find = (f: Partial<Parameters<typeof filterWall>[1]>) => filterWall(wall, { tab: 'all', source: 'all', query: '', ...f }).map((e) => e.name);

describe('the Library wall', () => {
  it('is everything on the device, newest first, and a board counts from when the person last changed it', () => {
    expect(wall.map((e) => [e.kind, e.name, e.facts])).toEqual([
      ['comic', 'Lighthouse', '1 of 2 panels drawn'],
      ['image', 'Tram 28', 'From the web'],
      ['board', 'Morning', '2 widgets'],
      ['file', 'Hotel.pdf', 'Added by you'],
      ['file', 'Pasted text', 'Added by you'],
      ['comic', 'Untitled comic', 'Published']
    ]);
    expect(countWall(wall)).toEqual({ all: 6, image: 1, file: 2, board: 1, comic: 2 });
  });

  it('is empty when there is nothing', () => {
    expect(buildWall({ sessions: [] })).toEqual([]);
  });

  it('search finds a file by the chat it came from and a board by what is on it, in any word order', () => {
    expect(find({ query: 'pdf lisbon' })).toEqual(['Hotel.pdf']);
    expect(find({ query: ' WEATHER ' })).toEqual(['Morning']);
    expect(find({ query: 'zebra' })).toEqual([]);
  });

  it('the tabs and the source narrow it', () => {
    expect(find({ tab: 'comic' })).toEqual(['Lighthouse', 'Untitled comic']);
    expect(find({ source: 'sourced' })).toEqual(['Tram 28']);
    expect(find({ tab: 'file', source: 'sourced' })).toEqual([]);
  });
});

describe('showing a file', () => {
  const item = (over: Partial<LibraryItem>) => ({ kind: 'file', name: 'x', url: 'data:,', mimeType: '', ...over }) as LibraryItem;
  it('knows what it can show', () => {
    expect(previewOf(item({ kind: 'image' }))).toBe('image');
    expect(previewOf(item({ mimeType: 'application/pdf' }))).toBe('pdf');
    expect(previewOf(item({ name: 'spending.csv', mimeType: 'application/vnd.ms-excel' }))).toBe('text');
    expect(previewOf(item({ name: 'book.epub', mimeType: 'application/epub+zip' }))).toBeNull();
  });

  it('reads the words of a text file, cut cleanly, and never throws on a broken one', () => {
    const b64 = (s: string) => `data:text/plain;base64,${Buffer.from(s, 'utf8').toString('base64')}`;
    expect(textPreview(b64('caf\u00e9, 4\n'))).toBe('caf\u00e9, 4\n');
    expect(textPreview(b64('\u00e9'.repeat(50)), 9)).toMatch(/^\u00e9+$/);
    expect(textPreview('data:text/plain,a%20b')).toBe('a b');
    expect(textPreview('data:text/plain;base64,@@@')).toBe('');
  });
});

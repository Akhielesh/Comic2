// The Library's list: what goes on the wall, in what order, and what search and the tabs find.
import { describe, expect, it } from 'vitest';
import type { ChatSession } from '../../services/chatStorage';
import type { CustomDashboard } from '../../services/customDashboards';
import type { LibraryItem } from '../../services/chatLibrary';
import type { Project } from '../../types';
import type { LibraryDoc } from '../../shared/library/types';
import { buildWall, countWall, filterWall, isFileEntry, previewOf, textPreview } from './libraryWall';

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
    expect(countWall(wall)).toEqual({ all: 6, book: 0, document: 0, story: 0, image: 1, file: 2, board: 1, comic: 2 });
  });

  it('shows a file of a chat once when it was kept on a shelf, and the file of another chat still', () => {
    const doc = { id: 'd1', shelf: 'document', kind: 'pdf', title: 'Hotel', chatId: 's1', originalBytes: 4, highlights: [], tags: [], createdAt: at(23), updatedAt: at(23) } as unknown as LibraryDoc;
    const again = [...sessions, { ...sessions[0], id: 's2', turns: [{ ...sessions[0].turns[0], attachments: [{ ...sessions[0].turns[0].attachments![0], id: 'b1' }] }] }] as ChatSession[];
    expect(buildWall({ sessions: again, shelf: [doc] }).flatMap((e) => (/^Hotel/.test(e.name) ? [[e.kind, e.name, isFileEntry(e) ? e.item.sessionId : '']] : []))).toEqual([['document', 'Hotel', ''], ['file', 'Hotel.pdf', 's2']]);
  });

  it('never takes another file for the one that was kept, however alike they are', () => {
    const file = (id: string, name: string, text: string) => ({ id, name, mimeType: 'text/csv', kind: 'document', dataUrl: `data:text/csv;base64,${btoa(text)}` });
    const inChat = (...attachments: object[]) => [{ id: 's1', title: 'Costs', turns: [{ id: 't1', role: 'user', content: '', createdAt: 1, attachments }] }] as unknown as ChatSession[];
    const kept = (title: string) => [{ id: `d-${title}`, shelf: 'document', kind: 'csv', title, chatId: 's1', originalBytes: 8, highlights: [], tags: [], createdAt: 2, updatedAt: 2 }] as unknown as LibraryDoc[];
    const names = (sessions: ChatSession[], shelf: LibraryDoc[]) => buildWall({ sessions, shelf }).map((e) => e.name);
    const months = inChat(file('a1', 'January.csv', 'rent;900'), file('a2', 'February.csv', 'rent;950'));
    expect(names(months, kept('January'))).toEqual(['January', 'February.csv']);
    expect(names(months, [...kept('January'), ...kept('February')])).toEqual(['January', 'February']);
    // The same file sent twice stands there once; two versions under one name cannot be told apart, so both stay.
    expect(names(inChat(file('a1', 'January.csv', 'rent;900'), file('a2', 'January.csv', 'rent;900')), kept('January'))).toEqual(['January']);
    expect(names(inChat(file('a1', 'January.csv', 'rent;900'), file('a2', 'January.csv', 'rent;950')), kept('January'))).toEqual(['January', 'January.csv', 'January.csv']);
  });

  it('holds the news stories kept for later, with who wrote them and how far they were read', () => {
    const stories = [
      { url: 'https://port.test/ferry', title: 'The night ferry returns', source: 'Port Post', dek: 'It sails at nine.', readMinutes: 4, savedAt: new Date(at(26)).toISOString(), place: 0.4 },
      { url: 'https://port.test/tram', title: 'The tram budget', readMinutes: 3, savedAt: new Date(at(1)).toISOString() }
    ];
    const kept = buildWall({ sessions, stories });
    expect(kept[0]).toMatchObject({ kind: 'story', name: 'The night ferry returns', facts: 'Port Post · 40% read' });
    expect(kept.at(-1)).toMatchObject({ kind: 'story', facts: '3 min' });
    expect(countWall(kept).story).toBe(2);
    expect(filterWall(kept, { tab: 'story', source: 'all', query: 'nine ferry' }).map((e) => e.name)).toEqual(['The night ferry returns']);
  });

  it('holds the files a script made, each version once, and not one that stopped half way', () => {
    const file = (name: string, text: string, more = {}) => ({ name, mimeType: name.endsWith('.png') ? 'image/png' : 'text/csv', bytes: text.length, dataUri: `data:text/csv;base64,${btoa(text)}`, ...more });
    const now = [{ type: 'files', data: { files: [file('reports/costs.csv', 'a\n2\n'), file('costs.png', 'x'), file('half.csv', 'a', { partial: true })] } }, { type: 'weather', data: {} }];
    const before = [{ type: 'files', data: { files: [file('reports/costs.csv', 'a\n1\n')] } }];
    const made = [{ id: 's9', title: 'House costs', turns: [{ id: 't9', role: 'assistant', content: 'Here it is.', createdAt: at(23), artifacts: now, variants: [{ artifacts: before }, { artifacts: now }], activeVariant: 1 }] }] as unknown as ChatSession[];
    const got = buildWall({ sessions: made });
    expect(got.map((e) => [e.kind, e.name, e.facts]).sort()).toEqual([
      ['file', 'costs.csv', 'Made in a chat'],
      ['file', 'costs.csv', 'Made in a chat'],
      ['image', 'costs.png', 'Made in a chat']
    ]);
    expect(new Set(got.map((e) => e.id)).size).toBe(3);
    expect(got.map((e) => (isFileEntry(e) ? textPreview(e.item.url) : '')).sort()).toEqual(['a\n1\n', 'a\n2\n', 'x']);
    expect(filterWall(got, { tab: 'file', source: 'generated', query: 'house costs' })).toHaveLength(2);
  });

  it('says which files and pictures came out of a connected account', () => {
    const file = { name: 'inbox.csv', mimeType: 'text/csv', bytes: 1, dataUri: 'data:text/csv;base64,YQ==' };
    const from = (turn: object) => buildWall({ sessions: [{ id: 's', title: 'Mail', turns: [{ id: 't', content: '', createdAt: 1, ...turn }] }] as unknown as ChatSession[] }).filter(isFileEntry).map((e) => e.item.connected === true);
    const card = [{ type: 'files', data: { files: [file] } }];
    expect(from({ role: 'assistant', artifacts: card, images: [{ url: 'data:image/png;base64,AA', title: 'chart.png' }], connectorData: true })).toEqual([true, true]);
    expect(from({ role: 'assistant', artifacts: card, toolEvents: [{ tool: 'gmail_search' }] })).toEqual([true]);
    expect(from({ role: 'assistant', artifacts: card })).toEqual([false]);
    const mail = { id: 'a', name: 'Bill.pdf', mimeType: 'application/pdf', kind: 'document', dataUrl: 'data:application/pdf;base64,JVBERg==' };
    expect(from({ role: 'user', attachments: [{ ...mail, file: { key: '', name: 'Bill.pdf', kind: 'other', part: 'whole', connected: true } }, { ...mail, id: 'b' }] })).toEqual([true, false]);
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

  it('finds a title with accents, however it is typed', () => {
    const mixed = buildWall({
      sessions: [], comics: [{ id: 'c', name: 'Café de nuit', createdAt: 1, state: { panels: [] } }] as unknown as Project[],
      shelf: [{ id: 'b', shelf: 'book', title: 'Les Misérables', kept: 'account', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: 2, updatedAt: 2 }]
    });
    const names = (query: string) => filterWall(mixed, { tab: 'all', source: 'all', query }).map((e) => e.name);
    for (const typed of ['misérables', 'Miserables', 'MISÉRABLES']) expect(names(typed)).toEqual(['Les Misérables']);
    for (const typed of ['café', 'cafe']) expect(names(typed)).toEqual(['Café de nuit']);
  });
});

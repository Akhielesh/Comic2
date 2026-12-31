// What goes beside the messages: which pages go as pictures, which bytes go again, and how much may go at all. And where a
// file too large for its message is kept.
import { Blob as RealBlob, File as RealFile } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('Blob', RealBlob);
vi.stubGlobal('File', RealFile);
const drawn = vi.hoisted(() => [] as number[][]);
vi.mock('./pages', () => ({ drawPages: async (_f: Blob, pages: number[]) => (drawn.push(pages), pages.map((page) => ({ page, dataUrl: `data:image/jpeg;base64,${page}` }))) }));
const store = vi.hoisted(() => ({ kept: [] as string[], added: [] as unknown[], state: {} as Record<string, unknown> }));
vi.mock('../reader/fileStore', () => ({ fileStore: { keep: async (key: string) => void store.kept.push(key), get: async () => null } }));
vi.mock('../library/store', () => ({ library: { state: () => store.state, addFile: async (file: File, options: unknown) => void store.added.push(options), open: async () => new Blob(['%PDF']), ensure: async () => undefined } }));
const books = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../library/reference', async (own) => ({ ...(await own<object>()), referencesAtHand: () => books.list }));
vi.mock('../library/deviceStore', () => ({ deviceStore: { hasFile: async () => true } }));
vi.mock('../library/autoSave', () => ({ AUTO_ROOM_SHARE: 0.8, autoSaveOn: (owner: string) => owner !== 'by-hand' }));

import { readChatFiles } from '../../server/src/ai/files/chatFiles';
import { MAX_ALL_FILE_WORDS_BYTES, MAX_CHAT_FILES, MAX_FILE_SECTIONS } from '../../shared/files/chatFiles';
import type { ChatAttachment, ChatTurn } from '../chatStorage';
import { __dropAllAtHand, putAtHand } from './hand';
import { keepLargeFiles, libraryHasRoom } from './keep';
import { filesForRequest, MAX_PAGE_PICTURES, pagePictures } from './request';
import type { AttachedReading } from './types';
import { bytesOfWords } from './words';

const PDF = `data:application/pdf;base64,${Buffer.from('%PDF').toString('base64')}`;
const file = (key: string, read: Partial<AttachedReading> = {}, extra: Partial<ChatAttachment> = {}): ChatAttachment => ({
  id: `a-${key}`, name: `${key}.pdf`, mimeType: 'application/pdf', kind: 'document', dataUrl: PDF,
  file: { key, name: `${key}.pdf`, kind: 'pdf', part: 'whole', read: { state: 'read', label: 'PDF', size: 4, steps: { count: 30, one: 'page', many: 'pages' }, ...read } }, ...extra
});
const turn = (content: string, ...attachments: ChatAttachment[]): ChatTurn => ({ id: `t-${content}`, role: 'user', content, createdAt: 0, attachments });
const answer: ChatTurn = { id: 'r', role: 'assistant', content: 'Yes.', createdAt: 0 };
const scan = { state: 'wordless' as const, scanned: Array.from({ length: 30 }, (_, i) => i + 1) };

beforeEach(() => {
  __dropAllAtHand();
  books.list = [];
  drawn.length = store.kept.length = store.added.length = 0;
  store.state = { where: 'account', owner: 'me', usage: { maxFileBytes: 1000, usedBytes: 0, heldBytes: 0, limitBytes: 1000 } };
});

describe('pages as pictures', () => {
  it('the first pages of a scan, or the ones the question names', async () => {
    expect((await pagePictures([turn('What is this?', file('scan', scan))], 'What is this?'))[0].pages).toEqual([1, 2, 3, 4]);
    expect((await pagePictures([turn('x', file('scan', scan))], 'What do pages 12 to 13 say?'))[0].pages).toEqual([12, 13]);
  });
  it('the few without words in a file that has words, when it is attached; later only the ones named', async () => {
    const mixed = file('mixed', { scanned: [3, 9] });
    expect((await pagePictures([turn('Sum it up', mixed)], 'Sum it up'))[0].pages).toEqual([3, 9]);
    expect(await pagePictures([turn('Sum it up', mixed), answer, turn('And the fee?')], 'And the fee?')).toEqual([]);
    expect((await pagePictures([turn('Sum it up', mixed), answer, turn('What is on page 9?')], 'What is on page 9?'))[0].pages).toEqual([9]);
    // An illustrated book: its plates do not all ride along.
    expect(await pagePictures([turn('Sum it up', file('book', { scanned: [2, 4, 6, 8, 10, 12] }))], 'Sum it up')).toEqual([]);
  });
  it('a few at most, over all the files together', async () => {
    const all = await pagePictures([turn('Read', file('one', scan), file('two', scan))], 'Read');
    expect(all.flatMap((p) => p.pages)).toHaveLength(MAX_PAGE_PICTURES);
  });
  it('none when the file is not on this device', async () => {
    expect(await pagePictures([turn('Read', file('gone', scan, { dataUrl: '' }))], 'Read')).toEqual([]);
  });
});

describe('the request', () => {
  const read = (key: string) => putAtHand(key, { read: file(key).file!.read!, outline: [], words: { total: 1, sections: [{ label: 'Page 1', at: 'p:1', text: 'The rent is due on the first. '.repeat(40) }] } });
  it('says which files are new, sends their words, and the bytes of small earlier ones again', async () => {
    read('old');
    read('new');
    const { files, again } = await filesForRequest([turn('One', file('old')), answer, turn('Two', file('new'))], { room: 1e6, bytes: 1e6 });
    expect(files.map((f) => [f.name, f.fresh, Boolean(f.words)])).toEqual([['new.pdf', true, true], ['old.pdf', undefined, true]]);
    // The new one's bytes go the way every attachment goes.
    expect(again.map((a) => a.name)).toEqual(['old.pdf']);
  });
  it('keeps to the room there is, and to the number of files a request may have', async () => {
    read('old');
    const { files, again } = await filesForRequest([turn('One', file('old')), answer, turn('Two')], { room: 0, bytes: 0 });
    expect(files).toEqual([expect.objectContaining({ name: 'old.pdf', state: 'read' })]);
    expect(files[0].words).toBeUndefined();
    expect(again).toEqual([]);
    const many = Array.from({ length: 6 }, (_, i) => file(`m${i}`));
    const more = Array.from({ length: 6 }, (_, i) => file(`n${i}`));
    expect((await filesForRequest([turn('One', ...many), answer, turn('Two', ...more)], { room: 1e6, bytes: 0 })).files).toHaveLength(MAX_CHAT_FILES);
  });
  it('sends as much of very long files as the server takes, and says it is a part', async () => {
    // Rows that repeat pack to almost nothing, so the letters that travel do not show how much they unpack to.
    const rows = (key: string, count: number, text: string) => putAtHand(key, { read: file(key).file!.read!, outline: [], words: { total: count, sections: Array.from({ length: count }, (_, i) => ({ label: `Rows ${i}`, at: `x:Sheet!A${i}`, text })) } });
    rows('one', 700, 'rent, paid, yes\n'.repeat(600));
    rows('two', 700, 'fuel, paid, no\n'.repeat(600));
    rows('three', MAX_FILE_SECTIONS + 50, 'a');
    const { files } = await filesForRequest([turn('One', file('one'), file('two'), file('three'))], { room: 1e6, bytes: 0 });
    expect(files.reduce((n, f) => n + bytesOfWords(f.words ?? ''), 0)).toBeLessThanOrEqual(MAX_ALL_FILE_WORDS_BYTES);
    const read = await readChatFiles(files);
    if ('error' in read) throw new Error(read.error);
    expect(read.files.map((f) => [f.parts.length > 0, f.cut])).toEqual([[true, false], [true, true], [true, true]]);
  }, 60_000);
  it('says so when the words are not here', async () => {
    const { files } = await filesForRequest([turn('One', { ...file('gone', {}, { dataUrl: '' }), file: { ...file('gone').file!, read: undefined } })], { room: 1e6, bytes: 0 });
    expect(files[0]).toMatchObject({ state: 'unread', why: 'not-here' });
  });
});

describe('a book from the library', () => {
  const book = (id: string, text: object) => ({ doc: { id, title: `${id}.pdf`, kind: 'pdf', pageCount: 30 }, text: { outline: [], pageCount: 30, ...text } });
  const page = (n: number) => ({ index: n, label: `Page ${n}`, at: `p:${n}`, text: `The rent on page ${n} is due.` });
  const fromLibrary = (id: string): ChatAttachment => ({ id: `l-${id}`, name: id, mimeType: 'text/plain', kind: 'text', dataUrl: '', library: { itemId: id, title: id, part: 'whole' } }) as ChatAttachment;
  it('with a blank page is whole, and with picture pages says how many', async () => {
    books.list = [book('blank', { total: 30, sections: Array.from({ length: 30 }, (_, i) => page(i + 1)).filter((p) => p.index !== 4), wordless: 0, wordlessPages: [] }), book('plates', { total: 30, sections: Array.from({ length: 28 }, (_, i) => page(i + 3)), wordless: 2, wordlessPages: [1, 2] })];
    const { files } = await filesForRequest([turn('One', fromLibrary('blank'), fromLibrary('plates'))], { room: 1e6, bytes: 0 });
    const read = await readChatFiles(files);
    if ('error' in read) throw new Error(read.error);
    expect(read.files.map((f) => [f.name, f.state, f.cut, f.wordless])).toEqual([['blank.pdf', 'read', false, 0], ['plates.pdf', 'partly', false, 2]]);
  });
  it('that is a scan is said to be one, and its pages go as pictures', async () => {
    books.list = [book('scan', { total: 30, sections: [], wordless: 30, wordlessPages: Array.from({ length: 30 }, (_, i) => i + 1) })];
    const turns = [turn('What do pages 12 to 13 say?', fromLibrary('scan'))];
    const pictures = await pagePictures(turns, 'What do pages 12 to 13 say?');
    expect(pictures).toMatchObject([{ key: 'library:scan', pages: [12, 13] }]);
    const { files } = await filesForRequest(turns, { room: 1e6, bytes: 0, pictures });
    expect(files).toEqual([{ name: 'scan.pdf', label: 'PDF', state: 'wordless', wordless: 30, pictured: [12, 13], fresh: true, steps: { count: 30, one: 'page', many: 'pages' } }]);
  });
});

describe('a file too large for its message', () => {
  const large = file('large', {}, { dataUrl: '' });
  const blob = { size: 500 } as File;
  it('stays on this device, and in the library when there is room', async () => {
    await keepLargeFiles([large, file('small')], () => blob);
    expect(store.kept).toEqual(['large']);
    expect(store.added).toEqual([{ name: 'large.pdf', addedBy: 'upload', pageCount: 30 }]);
  });
  it('out of a connected account it is never put in the library by itself', async () => {
    await keepLargeFiles([{ ...large, file: { ...large.file!, connected: true } }], () => blob);
    expect(store.kept).toEqual(['large']);
    expect(store.added).toEqual([]);
  });
  it('there is no room when it is nearly full, when the person keeps files by hand, or without an account', () => {
    const usage = { maxFileBytes: 1000, usedBytes: 0, heldBytes: 0, limitBytes: 1000 } as Parameters<typeof libraryHasRoom>[1] extends infer S ? (S extends { usage: infer U } ? U : never) : never;
    expect(libraryHasRoom(500, { where: 'account', owner: 'me', usage })).toBe(true);
    expect(libraryHasRoom(500, { where: 'account', owner: 'me', usage: { ...usage, usedBytes: 400 } })).toBe(false);
    expect(libraryHasRoom(500, { where: 'account', owner: 'by-hand', usage })).toBe(false);
    expect(libraryHasRoom(500, { where: 'device', owner: 'me', usage } as Parameters<typeof libraryHasRoom>[1])).toBe(false);
  });
});

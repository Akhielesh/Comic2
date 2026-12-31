// Every way into the reader: where the bytes come from, what is made of them, and what the page hears about it.
import { Blob as RealBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryDoc } from '../../shared/library/types';
import { makeZip } from '../../packages/platform-read/src/zip.testkit';
import { requestOpenItem } from '../library/openItem';
import type { ChatSession } from '../chatStorage';
import { turnCarriesConnectorData } from '../../components/chat/connectorPrivacy';
import { askAttachment } from './askAbout';
import { claimLibraryItems, openBookInReader, openInReader, OPEN_FILE_EVENT, OPENING_FILE_EVENT, type FileOpening } from './openFile';
import { __resetReaderWorkers } from './readerClient';
import type { OpenFile } from './types';

const world = vi.hoisted(() => ({
  chat: undefined as unknown,
  docs: [] as unknown[],
  files: new Map<string, Blob>(),
  open: null as null | ((id: string) => Promise<Blob>),
  answer: null as null | ((body: { url: string }) => Promise<Response>),
  asked: [] as string[]
}));
vi.mock('../chatStorage', () => ({ getChatSession: async (id: string) => (id === 'chat' ? world.chat : undefined) }));
vi.mock('../emailApi', () => ({
  fetchAttachment: async (_c: string, message: string) => {
    if (message === 'offline') throw Object.assign(new (await import('../apiClient')).ApiError('no connection', 0));
    return { data: 'JVBERi0xLjcKPDw_Pj4-', size: 15 };
  }
}));
vi.mock('../library', async () => {
  const { LibraryError } = await import('../library/store');
  return {
    LibraryError,
    library: {
      ensure: async () => undefined,
      state: () => ({ ready: true, docs: world.docs }),
      get: (id: string) => (world.docs as LibraryDoc[]).find((d) => d.id === id),
      open: async (id: string) => {
        if (world.open) return world.open(id);
        return world.files.get(id);
      }
    }
  };
});
vi.mock('../apiClient', async (original) => ({
  ...(await original<typeof import('../apiClient')>()),
  postForFile: async (path: string, body: { url: string }) => {
    world.asked.push(`${path} ${body.url}`);
    if (!world.answer) throw new Error('nothing answers');
    return world.answer(body);
  }
}));

// jsdom's Blob cannot be read; Node's is the one a browser has.
globalThis.Blob = RealBlob as unknown as typeof Blob;

const dataUrl = (type: string, words: string): string => `data:${type};base64,${btoa(words)}`;
const doc = (over: Partial<LibraryDoc>): LibraryDoc => ({ id: 'd1', shelf: 'book', title: 'Tides', kind: 'pdf', kept: 'account', compression: 'none', addedBy: 'auto', highlights: [], tags: [], createdAt: 1, updatedAt: 1, ...over });
const pdf = (): Blob => new Blob(['%PDF-1.7 words']);

const opened: OpenFile[] = [];
const openings: FileOpening[] = [];
/** A reader on the page. */
const onFile = (e: Event): void => {
  e.preventDefault();
  opened.push((e as CustomEvent<OpenFile>).detail);
};
const onOpening = (e: Event): void => {
  e.preventDefault();
  openings.push((e as CustomEvent<FileOpening>).detail);
};
const last = () => {
  const s = openings[openings.length - 1].state();
  return s.at === 'failed' ? `${s.error.trouble}: ${s.error.say ?? ''}` : s.at;
};

beforeEach(() => {
  __resetReaderWorkers();
  Object.assign(world, { docs: [], open: null, answer: null, asked: [], files: new Map() });
  opened.length = 0;
  openings.length = 0;
  world.chat = {
    turns: [
      { id: 'q', role: 'user', content: '', attachments: [{ id: 'a1', name: 'plan.csv', mimeType: 'text/csv', dataUrl: dataUrl('text/csv', 'a,b\n1,2') }, { id: 'a2', name: 'Tides', mimeType: 'text/plain', dataUrl: dataUrl('text/plain', 'passages'), library: { itemId: 'd1', title: 'Tides', part: 'whole' } }, { id: 'a3', name: 'lost.pdf', mimeType: 'application/pdf', dataUrl: '' }, { id: 'a4', name: 'atlas.pdf', mimeType: 'application/pdf', dataUrl: '', file: { key: 'atlas-key', name: 'atlas.pdf', kind: 'pdf', part: 'whole', connected: true } }] },
      { id: 'r', role: 'assistant', content: '', activeVariant: 1, artifacts: [{ type: 'files', data: { files: [{ name: 'out/costs.csv', mimeType: 'text/csv', bytes: 3, dataUri: dataUrl('text/csv', 'new') }] } }], variants: [{ artifacts: [{ type: 'files', data: { files: [{ name: 'old.txt', mimeType: 'text/plain', bytes: 3, dataUri: dataUrl('text/plain', 'old') }] } }] }, { artifacts: [{ type: 'files', data: { files: [{ name: 'out/costs.csv', mimeType: 'text/csv', bytes: 3, dataUri: dataUrl('text/csv', 'new') }] } }, { type: 'resource_bundle', data: { title: 'B', files: [{ name: 'guide.md', content: '# Guide é' }] } }, { type: 'document', data: { title: 'Launch', content: 'Print the list.' } }] }] }
    ]
  } as unknown as ChatSession;
  window.addEventListener(OPEN_FILE_EVENT, onFile);
  window.addEventListener(OPENING_FILE_EVENT, onOpening);
});
afterEach(() => {
  window.removeEventListener(OPEN_FILE_EVENT, onFile);
  window.removeEventListener(OPENING_FILE_EVENT, onOpening);
  vi.restoreAllMocks();
});

describe('openInReader', () => {
  it('opens bytes at hand, and says what they are', async () => {
    expect(await openInReader({ name: 'main.py', source: { from: 'bytes' }, blob: new Blob(['print(1)']), at: 'l:3' })).toBe(true);
    expect(opened[0]).toMatchObject({ name: 'main.py', kind: 'code', language: 'python', size: 8, request: { at: 'l:3' } });
    expect(opened[0].key).toMatch(/^[0-9a-f]{64}$/);
    expect(openings[0].state()).toEqual({ at: 'opened', file: opened[0] });
  });

  it('never gives a web page an address that a browser would run', async () => {
    await openInReader({ name: 'page.html', source: { from: 'bytes' }, blob: new Blob(['<!doctype html><script>alert(1)</script>'], { type: 'text/html' }) });
    expect(opened[0]).toMatchObject({ kind: 'doc', format: 'html', mime: 'text/html' });
    expect(opened[0].blob.type).toBe('text/plain');
    await openInReader({ name: 'plan.svg', source: { from: 'bytes' }, blob: new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }) });
    expect(opened[1]).toMatchObject({ kind: 'image', mime: 'image/svg+xml' });
    expect(opened[1].blob.type).toBe('text/plain');
    await openInReader({ name: 'day.png', source: { from: 'bytes' }, blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1])]) });
    expect(opened[2].blob.type).toBe('image/png');
  });

  it('finds a file on a message, in an answer, in an older version of it, and in a bundle', async () => {
    await openInReader({ name: '', source: { from: 'attachment', chatId: 'chat', turnId: 'q', attachmentId: 'a1' } });
    await openInReader({ name: '', source: { from: 'made', chatId: 'chat', turnId: 'r', name: 'out/costs.csv' } });
    await openInReader({ name: '', source: { from: 'made', chatId: 'chat', turnId: 'r', name: 'old.txt' } });
    await openInReader({ name: '', source: { from: 'made', chatId: 'chat', turnId: 'r', name: 'guide.md' } });
    expect(opened.map((f) => [f.name, f.kind])).toEqual([['plan.csv', 'sheet'], ['costs.csv', 'sheet'], ['old.txt', 'text'], ['guide.md', 'markdown']]);
    expect(await opened[3].blob.text()).toBe('# Guide é');
    await openInReader({ name: '', source: { from: 'made', chatId: 'chat', turnId: 'r', name: 'Launch.md' } });
    expect(opened[4]).toMatchObject({ name: 'Launch.md', kind: 'markdown' });
    expect(await opened[4].blob.text()).toBe('# Launch\n\nPrint the list.');
  });

  it('keeps the mark of a connected account on a file an answer made from it, whoever asks for the file', async () => {
    const source = { from: 'made', chatId: 'chat', turnId: 'r', name: 'out/costs.csv' } as const;
    await openInReader({ name: '', source });
    expect(opened[0].request.connected).toBeUndefined();
    const [, answer] = (world.chat as ChatSession).turns;
    for (const mark of [{ connectorData: true }, { toolEvents: [{ tool: 'gmail_search', ok: true }] }]) {
      world.chat = { turns: [(world.chat as ChatSession).turns[0], { ...answer, ...mark }] } as unknown as ChatSession;
      opened.length = 0;
      await openInReader({ name: '', source });
      expect(opened[0].request.connected).toBe(true);
      // What is asked about it says so, so the message never goes to a free model.
      const said = askAttachment(opened[0], { passage: { text: 'new', from: { in: 'line', line: 1 }, label: 'Row 1' } });
      expect(said.file?.connected).toBe(true);
      expect(turnCarriesConnectorData({ role: 'user', attachments: [said] })).toBe(true);
    }
    // One version of the answer read the account: its files carry it, and so do the others under this answer.
    world.chat = { turns: [{ ...answer, variants: [{ ...answer.variants![0], connectorData: true }, answer.variants![1]] }] } as unknown as ChatSession;
    await openInReader({ name: '', source: { ...source, name: 'old.txt' } });
    expect(opened[1].request.connected).toBe(true);
  });

  it('makes the file of a deck in an answer once more, whatever the deck is called now', async () => {
    const turns = (world.chat as ChatSession).turns as unknown as { artifacts: unknown[]; variants?: unknown[] }[];
    turns[1].artifacts.push({ type: 'deck_draft', data: { draftId: 'd9', governed: true, story: { v: 1, title: 'Bikes', size: '16:9', look: 'studio', slides: [{ id: 's1', title: 'Bikes' }] } } });
    await openInReader({ name: '', source: { from: 'made', chatId: 'chat', turnId: 'r', name: 'd9/trams.pptx' } });
    expect(last()).toBe('opened');
    expect(opened[0]).toMatchObject({ name: 'trams.pptx', kind: 'slides' });
  });

  it('opens the book itself where a message carries its passages, and the passages when the book is gone', async () => {
    world.docs = [doc({ connected: true, author: 'A. Moon', pageUrl: 'https://books.example.org/tides' })];
    world.files.set('d1', pdf());
    const source = { from: 'attachment', chatId: 'chat', turnId: 'q', attachmentId: 'a2' } as const;
    await openInReader({ name: '', source });
    expect(opened[0]).toMatchObject({ kind: 'pdf', name: 'Tides.pdf', source: { from: 'library', itemId: 'd1' }, request: { connected: true, about: { title: 'Tides', author: 'A. Moon', pageUrl: 'https://books.example.org/tides' } } });
    world.docs = [];
    await openInReader({ name: '', source });
    expect(opened[1]).toMatchObject({ kind: 'text', name: 'Tides', source });
  });

  it('finds a file too large to travel with its message where it was kept: on this device, then in the library', async () => {
    const source = { from: 'attachment', chatId: 'chat', turnId: 'q', attachmentId: 'a4' } as const;
    await openInReader({ name: '', source });
    expect(last()).toBe('gone: This file was not kept with the message. Attach it again to open it.');
    world.docs = [doc({ hash: 'atlas-key' })];
    world.files.set('d1', pdf());
    await openInReader({ name: '', source });
    expect(opened[0]).toMatchObject({ kind: 'pdf', source: { from: 'library', itemId: 'd1' }, request: { connected: true } });
    world.docs = [];
    const { fileStore } = await import('./fileStore');
    await fileStore.keep('atlas-key', pdf(), { name: 'atlas.pdf' });
    await openInReader({ name: '', source });
    expect(opened[1]).toMatchObject({ kind: 'pdf', name: 'atlas.pdf', source, request: { connected: true } });
  });

  it('opens what the library asks to read, for as long as a reader is there', async () => {
    world.docs = [doc({})];
    world.files.set('d1', pdf());
    expect(requestOpenItem({ id: 'd1' })).toBe(false);
    const stop = claimLibraryItems();
    expect(requestOpenItem({ id: 'd1', highlightId: 'h1', at: 'p:3', chatId: 'c9' })).toBe(true);
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0].request).toMatchObject({ highlightId: 'h1', at: 'p:3', chatId: 'c9' });
    stop();
    expect(requestOpenItem({ id: 'd1' })).toBe(false);
  });

  it('takes a mail attachment, and keeps it private', async () => {
    await openInReader({ name: 'invoice.pdf', source: { from: 'email', connectionId: 'c', messageId: 'm', attachmentId: 'a' } });
    expect(opened[0]).toMatchObject({ kind: 'pdf', request: { connected: true } });
    await openInReader({ name: 'invoice.pdf', source: { from: 'email', connectionId: 'c', messageId: 'offline', attachmentId: 'a' } });
    expect(last()).toBe('offline: ');
  });

  it('opens what is inside a zip that is open, but not without end', async () => {
    const wrap = (name: string, data: Uint8Array): Uint8Array => makeZip([{ name, data }]);
    const file = wrap('one.zip', wrap('two.zip', wrap('three.zip', wrap('deep.txt', new TextEncoder().encode('deep')))));
    await openInReader({ name: 'zero.zip', source: { from: 'bytes' }, blob: new Blob([file as Uint8Array<ArrayBuffer>]), connected: true });
    for (const path of ['one.zip', 'two.zip', 'three.zip']) await openInReader({ name: '', source: { from: 'zip', parent: opened[opened.length - 1].key, path } });
    expect(opened.map((f) => f.name)).toEqual(['zero.zip', 'one.zip', 'two.zip']);
    expect(opened[2].request.connected).toBe(true);
    expect(last()).toMatch(/^unsupported: This file is inside a zip inside another zip/);
    await openInReader({ name: '', source: { from: 'zip', parent: 'nobody', path: 'x' } });
    expect(last()).toBe('gone: Open the zip file again, then choose the file inside it.');
  });

  it('does not ask for a password it could not use', async () => {
    const file = makeZip([{ name: 'a.txt', data: 'x', locked: true }]);
    await openInReader({ name: 'z.zip', source: { from: 'bytes' }, blob: new Blob([file as Uint8Array<ArrayBuffer>]) });
    await openInReader({ name: '', source: { from: 'zip', parent: opened[0].key, path: 'a.txt' } });
    expect(last()).toMatch(/^unsupported: The files in this zip are locked/);
  });
});

describe('a link', () => {
  const url = 'https://papers.example.org/files/sea%20level.pdf?v=2';
  const says = (status: number, code: string, message: string) => async () => {
    const { ApiError } = await import('../apiClient');
    throw Object.assign(new ApiError(message, status), { code });
  };

  it('is fetched once by our server, then opened from this device', async () => {
    world.answer = async () => new Response(pdf(), { headers: { 'Content-Type': 'application/pdf', 'Content-Length': '14' } });
    await openInReader({ name: '', source: { from: 'link', url } });
    expect(opened[0]).toMatchObject({ kind: 'pdf', name: 'sea level.pdf', source: { from: 'link', url } });
    const { fileStore } = await import('./fileStore');
    await vi.waitFor(async () => expect(await fileStore.byLink(url)).not.toBeNull());
    world.answer = null;
    await openInReader({ name: '', source: { from: 'link', url } });
    expect(opened).toHaveLength(2);
    expect(world.asked).toEqual([`/api/files/open ${url}`]);
  });

  it('opens the copy in the library first, with its highlights', async () => {
    world.docs = [doc({ fileUrl: 'https://books.example.org/tides.pdf' })];
    world.files.set('d1', pdf());
    await openInReader({ name: 'x', source: { from: 'link', url: 'https://books.example.org/tides.pdf' } });
    expect(opened[0].source).toEqual({ from: 'library', itemId: 'd1' });
    expect(world.asked).toEqual([]);
  });

  it('reads a library item that is only a link from its address', async () => {
    world.docs = [doc({ kept: 'link', fileUrl: 'https://books.example.org/only.pdf' }), doc({ id: 'd2', kept: 'link', pageUrl: 'https://books.example.org/page' })];
    world.answer = async () => new Response(pdf());
    await openInReader({ name: '', source: { from: 'library', itemId: 'd1' } });
    expect(opened[0]).toMatchObject({ name: 'Tides.pdf', source: { from: 'library', itemId: 'd1' } });
    await openInReader({ name: '', source: { from: 'library', itemId: 'd2' } });
    expect(last()).toBe('gone: Only the link to this is in your library. Open its page to read it.');
  });

  it.each([
    [401, 'AUTH_REQUIRED', 'x', 'refused: Sign in to open files from the web here.'],
    [403, 'SITE_REFUSED', 'The site does not let it be fetched.', 'refused: The site does not let it be fetched.'],
    [404, 'NOT_FOUND', 'It is not there any more.', 'gone: It is not there any more.'],
    [413, 'TOO_LARGE', 'It is over 50 MB.', 'too-large: It is over 50 MB.'],
    [415, 'NOT_A_FILE', 'This address opens a web page.', 'unsupported: This address opens a web page.'],
    [504, 'SLOW', 'The site took too long.', 'slow: The site took too long.'],
    [500, 'X', 'Boom.', 'failed: Boom.'],
    [0, '', 'no connection', 'offline: ']
  ])('says why it did not come: %i', async (status, code, message, said) => {
    world.answer = says(status, code, message);
    expect(await openInReader({ name: '', source: { from: 'link', url: `https://x.example/${status}` } })).toBe(true);
    expect(last()).toBe(said);
  });

  it('is tried again when the person asks', async () => {
    world.answer = says(504, 'SLOW', 'The site took too long.');
    await openInReader({ name: '', source: { from: 'link', url: 'https://x.example/again.pdf' } });
    world.answer = async () => new Response(pdf());
    openings[0].again();
    await vi.waitFor(() => expect(last()).toBe('opened'));
    expect(opened).toHaveLength(1);
  });

  it('that is not a web address is never asked for', async () => {
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', '//x.example/a']) {
      await openInReader({ name: '', source: { from: 'link', url: bad } });
      expect(last()).toMatch(/^unsupported/);
    }
    expect(world.asked).toEqual([]);
  });

  it('that says it is too large, or goes on too long, is stopped', async () => {
    let let_go = false;
    const endless = () => new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(8 * 1024 * 1024)), cancel: () => { let_go = true; } });
    world.answer = async () => new Response(endless(), { headers: { 'Content-Length': String(500 * 1024 * 1024) } });
    await openInReader({ name: '', source: { from: 'link', url: 'https://x.example/huge' } });
    expect(last()).toMatch(/^too-large: This file is 500 MB\. Files up to 100 MB/);
    world.answer = async () => new Response(endless());
    await openInReader({ name: '', source: { from: 'link', url: 'https://x.example/endless' } });
    expect(last()).toMatch(/^too-large/);
    expect(let_go).toBe(true);
  });
});

describe('who hears about it', () => {
  it('a second press lets the first one go, so a slow file never covers the next', async () => {
    let answer: (r: Response) => void = () => undefined;
    world.answer = () => new Promise((resolve) => { answer = resolve; });
    const slow = openInReader({ name: '', source: { from: 'link', url: 'https://x.example/slow.pdf' } });
    await openInReader({ name: 'fast.txt', source: { from: 'bytes' }, blob: new Blob(['fast']) });
    answer(new Response(pdf()));
    await slow;
    expect(opened.map((f) => f.name)).toEqual(['fast.txt']);
    expect(openings[0].state().at).toBe('stopped');
  });

  it('without a reader on the page nobody is told a story: false, and the caller offers the download', async () => {
    window.removeEventListener(OPEN_FILE_EVENT, onFile);
    window.removeEventListener(OPENING_FILE_EVENT, onOpening);
    expect(await openInReader({ name: 'a.txt', source: { from: 'bytes' }, blob: new Blob(['x']) })).toBe(false);
    expect(await openInReader({ name: 'a.txt', source: { from: 'bytes' } })).toBe(false);
  });

  it('empty, cut and booby-trapped files each say what they are', async () => {
    const say = async (blob: Blob, name = 'a.docx') => {
      await openInReader({ name, source: { from: 'bytes' }, blob });
      return last().split(':')[0];
    };
    const whole = makeZip([{ name: 'word/document.xml', data: '<x/>'.repeat(100) }]) as Uint8Array<ArrayBuffer>;
    expect(await say(new Blob([]))).toBe('empty');
    expect(await say(new Blob([whole.slice(0, 60)]))).toBe('damaged');
    expect(await say(new Blob([makeZip([{ name: 'word/document.xml', data: new Uint8Array(20 * 1024 * 1024) }]) as Uint8Array<ArrayBuffer>]))).toBe('unsafe');
    expect(await say(Object.defineProperty(new Blob(['x']), 'size', { value: 200 * 1024 * 1024 }) as Blob)).toBe('too-large');
  });

  it('a book a card offers opens here, and as its page where there is no reader', async () => {
    const tab = vi.spyOn(window, 'open').mockReturnValue(null);
    world.answer = async () => new Response(makeZip([{ name: 'mimetype', data: 'application/epub+zip', method: 0 }, { name: 'META-INF/container.xml', data: '<x/>' }]) as Uint8Array<ArrayBuffer>);
    const book = { url: 'https://www.gutenberg.org/ebooks/1.epub', title: 'Emma', author: 'Jane Austen', format: 'epub' as const, licence: { basis: 'public-domain' as const, words: 'Public domain in the USA' }, source: { name: 'Project Gutenberg', url: 'https://www.gutenberg.org/ebooks/1' } };
    openBookInReader(book);
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0]).toMatchObject({ kind: 'book', name: 'Emma.epub', request: { about: { title: 'Emma', author: 'Jane Austen', pageUrl: 'https://www.gutenberg.org/ebooks/1', licence: { basis: 'public-domain' } } } });
    expect(tab).not.toHaveBeenCalled();
    window.removeEventListener(OPENING_FILE_EVENT, onOpening);
    openBookInReader({ ...book, url: 'https://www.gutenberg.org/ebooks/2.epub' });
    expect(tab).toHaveBeenCalledWith('https://www.gutenberg.org/ebooks/1', '_blank', 'noopener,noreferrer');
  });
});

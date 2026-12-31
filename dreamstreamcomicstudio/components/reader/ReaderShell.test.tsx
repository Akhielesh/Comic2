// @vitest-environment jsdom
// The frame around every file, with a small adapter in place of a real format: what it says while a file opens and when it
// cannot, the bar, finding, marking, asking in the chat, highlights, reading aloud, the keys, and the phone's one bar.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteAsked } from '../../services/library/reference';
import { openDesk, type ReaderAsk } from '../../services/reader/askAbout';
import { changeNotes, notesOf } from '../../services/reader/deviceNotes';
import { waitingAsks } from '../../services/reader/waitingAsks';
import { ReaderError, type OpenFile, type OpenRequest, type ReaderCapabilities, type ReaderKind } from '../../services/reader/types';
import { putHotSession, retainChatView } from '../../services/chatStreams';
import { createEmptySession, type ChatTurn } from '../../services/chatStorage';
import { forgetOtherIdentities } from '../../services/sessionIdentity';
import type { LibraryDoc, LibraryHighlight } from '../../shared/library/types';
import { ToastHost } from '../ds/Toast';
import { fakeAdapter, fakeFile, newSeen, passage, type FakeDoc, type FakeSeen } from './reader.testkit';
import { ReaderShell, type ReaderShellProps } from './ReaderShell';
import { putAdapter } from './registry';

const lib = vi.hoisted(() => ({
  docs: [] as unknown[],
  where: 'device',
  watchers: new Set<() => void>(),
  save: vi.fn(),
  addFile: vi.fn(),
  setPlace: vi.fn(async () => undefined),
  putHighlight: vi.fn(async (_id: string, _mark: unknown) => undefined),
  removeHighlight: vi.fn(async () => undefined)
}));
vi.mock('../../services/library/store', () => ({
  library: {
    state: () => ({ docs: lib.docs, owner: 'guest' }),
    save: lib.save,
    addFile: lib.addFile,
    setPlace: lib.setPlace,
    putHighlight: lib.putHighlight,
    removeHighlight: lib.removeHighlight,
    flush: async () => undefined
  },
  saidWhy: (_e: unknown, say: string) => say
}));
vi.mock('../../services/library/useLibrary', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useLibrary: () => {
      const docs = useSyncExternalStore((w) => (lib.watchers.add(w), () => void lib.watchers.delete(w)), () => lib.docs);
      return { owner: 'guest', docs, where: lib.where };
    }
  };
});
vi.mock('../../services/download', () => ({ downloadBlob: vi.fn() }));
const { downloadBlob } = await import('../../services/download');

const TIDES: FakeDoc = {
  pages: [
    ['The moon pulls the water towards it.', 'The sun pulls as well, about half as strongly.'],
    ['Twice a day the water climbs the beach.', 'A harbour can be deep at noon and dry by evening.'],
    ['Captains keep a table of the hours.', 'The moon comes back in the last chapter.']
  ]
};

let undo: (() => void)[] = [];
let asked: ReaderAsk[] = [];
let seen: FakeSeen;
const place = { chatId: 'chat-1', turnId: 'turn-1', waiting: false };
const desk = { busy: false, again: vi.fn() };

const put = (kind: ReaderKind, doc: FakeDoc | (() => Promise<FakeDoc>) = TIDES, can: Partial<ReaderCapabilities> = {}) => {
  seen = newSeen();
  undo.push(putAdapter(kind, fakeAdapter(kind, doc, can, seen).adapter as never));
};
const show = (props: Partial<ReaderShellProps> = {}, file: OpenFile = fakeFile()) => {
  const all: ReaderShellProps = { file, request: file.request, cover: false, fullOn: false, canFull: true, onFull: vi.fn(), chatBeside: true, touch: false, onClose: vi.fn(), onOpenChat: vi.fn(), onOpen: vi.fn(), ...props };
  const view = render(<><ReaderShell {...all} /><ToastHost /></>);
  return { ...view, all, again: (more: Partial<ReaderShellProps>) => view.rerender(<><ReaderShell {...all} {...more} /><ToastHost /></>) };
};
const root = () => document.querySelector<HTMLElement>('[data-reader-root]')!;
/** The file is drawn, and the bar knows where in it the reader is. */
const ready = () => waitFor(() => expect(document.querySelector('[data-reader-bar] button[aria-label*="Go to a page"]')).not.toBeNull());
const key = (k: string, more: object = {}) => fireEvent.keyDown(document.activeElement && root().contains(document.activeElement) ? document.activeElement : root(), { key: k, ...more });
/** Marks words, as a person does with the mouse. */
const mark = async (words: string, page = 1, more: object = {}) => {
  await waitFor(() => expect(document.querySelector('[data-selection-menu]')).toBeNull());
  seen.picked = { ...passage(words, page), ...more };
  act(() => seen.props!.onSelect());
  return waitFor(() => {
    const menu = document.querySelector<HTMLElement>('[data-selection-menu]');
    expect(menu).not.toBeNull();
    return menu!;
  });
};
const press = (name: string | RegExp, from: HTMLElement = document.body) => fireEvent.click(within(from).getByRole('button', { name }));
const openMenu = async () => {
  const trigger = screen.getByRole('button', { name: 'More' });
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
  fireEvent.click(trigger);
  return screen.findByRole('menu');
};

beforeEach(() => {
  localStorage.clear();
  lib.docs = [];
  lib.where = 'device';
  desk.busy = false;
  asked = [];
  // As the chat does: a question that is sent is noted on its highlight; one that waits is not, yet.
  undo = [openDesk({ ask: (a) => {
    asked.push(a);
    const at = { ...place, waiting: desk.busy, turnId: `turn-${asked.length}` };
    if (!at.waiting) void noteAsked(a.attachments, at);
    return at;
  }, showTurn: () => true, again: desk.again })];
  put('pdf');
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } });
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  undo.forEach((u) => u());
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('opening a file', () => {
  it('shows the file, its name and its place, and lets go of it when it closes', async () => {
    const { unmount } = show();
    await ready();
    expect(screen.getByText('Tides.pdf')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Page 1 of 3. Go to a page' })).toBeInTheDocument();
    unmount();
    await waitFor(() => expect(seen.disposed).toBe(1));
  });

  it('asks for the password in place, and says when it was not the right one', async () => {
    let tries = 0;
    undo.push(putAdapter('pdf', { ...fakeAdapter('pdf', TIDES, {}, seen).adapter, load: async (_f: OpenFile, io: { password?: string }) => {
      tries += 1;
      if (io.password === 'open sesame') return TIDES;
      throw new ReaderError(tries === 1 ? 'password' : 'wrong-password');
    } } as never));
    show();
    expect(await screen.findByRole('heading', { name: 'This file has a password' })).toBeInTheDocument();
    const field = screen.getByLabelText('Password');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'guess' } });
    press('Open');
    expect(await screen.findByRole('heading', { name: 'That is not the password' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'open sesame' } });
    press('Open');
    await ready();
  });

  it('says what is wrong with a file in one sentence, with a way on', async () => {
    undo.push(putAdapter('pdf', { ...fakeAdapter('pdf', TIDES).adapter, load: async () => { throw new ReaderError('damaged'); } } as never));
    show();
    expect(await screen.findByRole('heading', { name: 'This file is damaged' })).toBeInTheDocument();
    press('Download');
    expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Tides.pdf');
    expect(screen.getByRole('link', { name: 'Open the web page' })).toHaveAttribute('href', 'https://example.org/tides.pdf');
  });

  it('a page that fails while it is drawn does not take the app with it', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    undo.push(putAdapter('pdf', { ...fakeAdapter('pdf', TIDES).adapter, View: () => { throw new Error('boom'); } } as never));
    show();
    expect(await screen.findByRole('heading', { name: 'This file could not be opened' })).toBeInTheDocument();
    expect(screen.queryByText(/boom/)).toBeNull();
    quiet.mockRestore();
  });
});

describe('the place in the file', () => {
  it('goes to a page that is typed, and offers the way back', async () => {
    show();
    await ready();
    key('g');
    const field = await screen.findByLabelText('Page');
    fireEvent.change(field, { target: { value: '9' } });
    expect(screen.getByRole('button', { name: 'Go' })).toBeDisabled();
    fireEvent.change(field, { target: { value: '3' } });
    press('Go');
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 3 });
    expect(await screen.findByRole('button', { name: /^Page 3 of 3/ })).toBeInTheDocument();
    press('Back to page 1');
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 1 });
  });

  it('opens where the reading stopped, says so, and can go to the start', async () => {
    const first = show();
    await ready();
    act(() => seen.handle!.goTo({ in: 'page', page: 2 }));
    first.unmount();
    expect(notesOf('guest', 'k'.repeat(64))?.place?.at).toBe('p:2');
    put('pdf');
    show();
    await ready();
    expect(await screen.findByText('You stopped at page 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Page 2 of 3/ })).toBeInTheDocument();
    press('Go to the start');
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 1 });
  });

  it('opens at the words a link or an answer pointed at, and says when they are gone', async () => {
    const file = fakeFile({}, { show: 'A harbour can be deep at noon' });
    const { again } = show({}, file);
    await ready();
    await waitFor(() => expect(seen.marks.some((m) => m.as === 'shown' && m.passage.from.in === 'page' && m.passage.from.page === 2)).toBe(true));
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 2 });
    again({ request: { ...file.request, show: 'nothing like this' } });
    expect(await screen.findByText('These words were not found in the file. It may have changed since.')).toBeInTheDocument();
  });

  it('the contents go to a part and mark the one in view', async () => {
    show();
    await ready();
    press('Contents and highlights');
    const rail = await screen.findByRole('navigation', { name: 'Contents and highlights' });
    fireEvent.click(await within(rail).findByRole('button', { name: /Part 3/ }));
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 3 });
  });
});

describe('the size of a page', () => {
  it('has two pages side by side and a turn only where the file can', async () => {
    put('pdf', TIDES, { type: false, zoom: true, across: true, turn: true });
    show();
    await ready();
    press(/^Size/);
    const panel = await screen.findByRole('dialog', { name: 'Size' });
    const two = within(panel).getByRole('button', { name: 'Two pages' });
    expect(two).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(two);
    expect(seen.across).toBe('two');
    expect(two).toHaveAttribute('aria-pressed', 'true');
    press('Turn', panel);
    expect(seen.turned).toBe(1);
  });

  it('leaves both out for a file that cannot', async () => {
    put('pdf', TIDES, { type: false, zoom: true });
    show();
    await ready();
    press(/^Size/);
    const panel = await screen.findByRole('dialog', { name: 'Size' });
    expect(within(panel).queryByRole('button', { name: 'Two pages' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Turn' })).toBeNull();
  });
});

describe('finding words', () => {
  it('counts the hits, steps through them, and leaves with Esc', async () => {
    show();
    await ready();
    key('f', { ctrlKey: true });
    const field = screen.getByLabelText('Find in this file');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'moon' } });
    expect((await screen.findAllByText('1 of 2')).length).toBeGreaterThan(0);
    expect(seen.marks.filter((m) => m.as === 'hit' || m.as === 'current-hit')).toHaveLength(2);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect((await screen.findAllByText('2 of 2')).length).toBeGreaterThan(0);
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 3 });
    fireEvent.change(field, { target: { value: 'volcano' } });
    expect((await screen.findAllByText('Nothing found')).length).toBeGreaterThan(0);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('search')).toBeNull();
    expect(seen.marks.filter((m) => m.as === 'hit')).toHaveLength(0);
    expect(root().contains(document.activeElement)).toBe(true);
  });

  it('lists every hit with the words around it', async () => {
    show();
    await ready();
    key('f', { ctrlKey: true });
    fireEvent.change(screen.getByLabelText('Find in this file'), { target: { value: 'water' } });
    await screen.findAllByText('1 of 2');
    press('All matches');
    const rail = await screen.findByRole('navigation', { name: 'Contents and highlights' });
    fireEvent.click(within(rail).getByRole('button', { name: /Page 2.*climbs the beach/ }));
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 2 });
  });
});

describe('marking words', () => {
  it('asks about them in the chat, leaves them marked, and stays where it is', async () => {
    const { all } = show();
    await ready();
    const menu = await mark('The moon pulls the water towards it.');
    press('Ask', menu);
    const box = await screen.findByRole('group', { name: 'Ask about Page 1' });
    expect(within(box).getAllByRole('button').map((b) => b.textContent).filter(Boolean)).toEqual(['Explain this', 'Put it simply', 'Is this right?']);
    press('Explain this', box);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].text).toBe('Explain this passage.');
    expect(asked[0].attachments[0]).toMatchObject({ kind: 'text', file: { part: 'quote', at: 'p:1', label: 'Page 1', show: 'The moon pulls the water towards it.' } });
    // The chat is beside it: nothing covers the page, and the mark remembers the turn.
    expect(document.querySelector('[data-answer-sheet]')).toBeNull();
    expect(all.onClose).not.toHaveBeenCalled();
    const kept = notesOf('guest', 'k'.repeat(64))!.highlights;
    expect(kept).toHaveLength(1);
    expect(kept[0].asked).toEqual([expect.objectContaining({ chatId: 'chat-1', turnId: 'turn-1' })]);
    expect(asked[0].attachments[0].file?.highlightId).toBe(kept[0].id);
    // Nothing was offered for a question: it is not a highlight somebody made.
    expect(screen.queryByText(/Keep this file/)).toBeNull();
  });

  it('takes a question of one\'s own from the keyboard', async () => {
    show();
    await ready();
    await mark('Twice a day', 2);
    key('a');
    const field = await screen.findByLabelText('Your question');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'Why twice?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(asked.map((a) => a.text)).toEqual(['Why twice?']));
  });

  it('highlights in a chosen colour, offers the library once, and takes it back', async () => {
    show();
    await ready();
    press('Choose a colour', await mark('The moon pulls'));
    press('Green');
    expect(await screen.findByText('Keep this file and your highlights in your library?')).toBeInTheDocument();
    expect(seen.marks).toEqual([expect.objectContaining({ as: 'highlight', hue: 6 })]);
    press('Not now');
    // The next one takes the colour used last, and nothing is offered again.
    await mark('Twice a day', 2);
    key('h');
    await waitFor(() => expect(seen.marks).toHaveLength(2));
    expect(seen.marks[1].hue).toBe(6);
    expect(screen.queryByText(/Keep this file/)).toBeNull();
    act(() => seen.props!.onMark(seen.marks[1].id));
    press('Remove', await screen.findByRole('group', { name: 'Highlight' }));
    expect(seen.marks).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(seen.marks).toHaveLength(2);
  });

  it('stays closed once the words are highlighted, also when a caret stood in a box before', async () => {
    const box = document.body.appendChild(document.createElement('input'));
    undo.push(() => box.remove());
    show();
    await ready();
    const menu = await mark('The moon pulls');
    // The browser tells of the caret and the words that are let go of a moment after they are.
    box.focus();
    press('Highlight', menu);
    await act(async () => void (await new Promise((r) => setTimeout(r, 120))));
    expect(document.querySelector('[data-selection-menu]')).toBeNull();
    expect(seen.marks).toHaveLength(1);
  });

  it('copies the words, and the words with where they are from', async () => {
    show();
    await ready();
    press('Copy', await mark('The moon pulls'));
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('The moon pulls');
    press('Copy with source', await mark('The moon pulls'));
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('“The moon pulls”\nTides.pdf, page 1');
  });

  it('looks a word up with the words around it, and marks nothing', async () => {
    show();
    await ready();
    press('Look up', await mark('harbour', 2, { before: 'A ', after: ' can be deep' }));
    expect(asked[0].text).toBe('What does “harbour” mean here? Keep it short.');
    expect(atob(asked[0].attachments[0].dataUrl!.split(',')[1])).toContain('A harbour can be deep');
    expect(notesOf('guest', 'k'.repeat(64))?.highlights ?? []).toEqual([]);
  });

  it('a file that cannot be highlighted offers only what it can', async () => {
    put('pdf', TIDES, { highlight: false });
    show();
    await ready();
    const menu = await mark('The moon pulls');
    expect(within(menu).queryByRole('button', { name: 'Highlight' })).toBeNull();
    expect(within(menu).getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });
});

describe('highlights', () => {
  const make = async () => {
    show();
    await ready();
    press('Highlight', await mark('Twice a day', 2));
    press('Choose a colour', await mark('The moon pulls'));
    press('Pink');
  };

  it('keeps a note, lists them in the order of the file, and filters them', async () => {
    await make();
    act(() => seen.props!.onMark(seen.marks.find((m) => m.hue === 2)!.id));
    press('Add note');
    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'For the test' } });
    press('Save note');
    key('b');
    const rail = await screen.findByRole('navigation', { name: 'Contents and highlights' });
    fireEvent.click(within(rail).getByRole('radio', { name: 'Highlights' }));
    const rows = () => within(rail).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain('The moon pulls');
    expect(rows()[0]).toContain('For the test');
    expect(rows()[0]).toContain('Pink');
    press('Copy all', rail);
    expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toBe('Tides.pdf\n\n“The moon pulls”\nPage 1\nNote: For the test\n\n“Twice a day”\nPage 2');
    const filter = within(rail).getByRole('button', { name: 'Show: All' });
    fireEvent.pointerDown(filter, { button: 0, pointerType: 'mouse' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'With a note' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('asks about all of them at once', async () => {
    await make();
    key('b');
    const rail = await screen.findByRole('navigation', { name: 'Contents and highlights' });
    fireEvent.click(within(rail).getByRole('radio', { name: 'Highlights' }));
    press('Ask about all of these', rail);
    press('Sum these up', await screen.findByRole('group', { name: 'Ask about 2 highlights' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    const words = atob(asked[0].attachments[0].dataUrl!.split(',')[1]);
    expect(words).toContain('1. The moon pulls (Page 1)');
    expect(words).toContain('2. Twice a day (Page 2)');
  });

  it('go along when the file is kept, with the place', async () => {
    const doc = { id: 'doc-1', hash: 'k'.repeat(64), highlights: [], title: 'Tides' } as unknown as LibraryDoc;
    lib.save.mockResolvedValue({ outcome: 'kept', doc });
    await make();
    press('Keep it');
    await waitFor(() => expect(lib.putHighlight).toHaveBeenCalledTimes(2));
    expect(lib.save).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://example.org/tides.pdf' }), expect.objectContaining({ addedBy: 'chat' }));
    expect(notesOf('guest', 'k'.repeat(64))).toBeNull();
    expect(await screen.findByText('Kept in your library')).toBeInTheDocument();
  });

  describe('when the file gets into the library while it is open', () => {
    /** The store as it is: what is put on an item is on it at once. */
    const shelf = (doc: Partial<LibraryDoc>) => {
      const tell = () => act(() => lib.watchers.forEach((w) => w()));
      const write = (highlights: LibraryHighlight[]) => (lib.docs = [{ ...(lib.docs[0] as LibraryDoc), highlights }]);
      lib.putHighlight.mockImplementation(async (_id, mark) => {
        write([...(lib.docs[0] as LibraryDoc).highlights.filter((h) => h.id !== (mark as LibraryHighlight).id), mark as LibraryHighlight]);
        queueMicrotask(tell);
        return undefined;
      });
      lib.docs = [{ id: 'doc-1', hash: 'k'.repeat(64), highlights: [], title: 'Tides', kept: 'device', ...doc } as unknown as LibraryDoc];
      tell();
    };

    it.each([
      ['by its bytes', {}],
      ['as a link to its address', { hash: undefined, kept: 'link', fileUrl: 'https://example.org/tides.pdf' }]
    ] as [string, Partial<LibraryDoc>][])('through another door, known %s, they go along and stay on the page', async (_how, doc) => {
      await make();
      act(() => seen.handle!.goTo({ in: 'page', page: 2 }));
      const ids = seen.marks.map((m) => m.id);
      shelf(doc);
      expect(seen.marks.map((m) => m.id).sort()).toEqual([...ids].sort());
      await waitFor(() => expect(notesOf('guest', 'k'.repeat(64))).toBeNull());
      expect(lib.putHighlight.mock.calls.map(([id, m]) => [id, (m as LibraryHighlight).id]).sort()).toEqual(ids.map((id) => ['doc-1', id]).sort());
      await waitFor(() => expect(seen.marks.map((m) => m.id).sort()).toEqual([...ids].sort()));
    });

    it('those the library does not take stay on this device, and on the page', async () => {
      await make();
      lib.docs = [{ id: 'doc-1', hash: 'k'.repeat(64), highlights: [], title: 'Tides', kept: 'device' } as unknown as LibraryDoc];
      lib.putHighlight.mockRejectedValue(new Error('full'));
      act(() => lib.watchers.forEach((w) => w()));
      await waitFor(() => expect(lib.putHighlight).toHaveBeenCalledTimes(2));
      await act(async () => undefined);
      expect(notesOf('guest', 'k'.repeat(64))!.highlights).toHaveLength(2);
      expect(seen.marks).toHaveLength(2);
      lib.putHighlight.mockReset().mockResolvedValue(undefined);
    });
  });

  it('a note is kept however its menu is closed, and only Cancel throws it away', async () => {
    await make();
    const id = seen.marks[0].id;
    const note = () => notesOf('guest', 'k'.repeat(64))!.highlights.find((h) => h.id === id)!.note;
    const write = async (text: string) => {
      act(() => seen.props!.onMark(id));
      press(/^(Add|Edit) note$/, await screen.findByRole('group', { name: 'Highlight' }));
      fireEvent.change(screen.getByLabelText('Your note'), { target: { value: text } });
    };
    await write('Ask Ann');
    fireEvent.pointerDown(document.querySelector('[data-reader-scroll]')!);
    expect(screen.queryByLabelText('Your note')).toBeNull();
    expect(note()).toBe('Ask Ann');
    await write('Ask Ben');
    fireEvent.keyDown(screen.getByLabelText('Your note'), { key: 'Escape' });
    expect(note()).toBe('Ask Ben');
    await write('Nobody');
    press('Cancel');
    press('Close', screen.getByRole('group', { name: 'Highlight' }));
    expect(note()).toBe('Ask Ben');
  });

  it('a note there is no room for is said, and is still there to save', async () => {
    await make();
    const id = seen.marks[0].id;
    act(() => seen.props!.onMark(id));
    press('Add note');
    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'For Friday' } });
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    press('Save note');
    expect(await screen.findByText('Your note was not saved')).toBeInTheDocument();
    key('Escape');
    full.mockRestore();
    act(() => seen.props!.onMark(id));
    expect(await screen.findByLabelText('Your note')).toHaveValue('For Friday');
    press('Save note');
    expect(notesOf('guest', 'k'.repeat(64))!.highlights.find((h) => h.id === id)!.note).toBe('For Friday');
  });

  it('says why one more is not taken, and what to do', async () => {
    changeNotes('guest', 'k'.repeat(64), 'Tides.pdf', (n) => ({ ...n, highlights: Array.from({ length: 300 }, (_, i): LibraryHighlight => ({ id: `h-${i}`, at: 'p:1', text: 'moon', hue: 1, asked: [], createdAt: i, updatedAt: i })) }));
    show();
    await ready();
    press('Highlight', await mark('Twice a day', 2));
    expect(await screen.findByText('Not highlighted')).toBeInTheDocument();
    expect(screen.getByText(/as many highlights as this device can hold for it\. Keep the file in your library, or remove one\./)).toBeInTheDocument();
    expect(notesOf('guest', 'k'.repeat(64))!.highlights).toHaveLength(300);
  });

  it('of a file in the library stay with it', async () => {
    const at: LibraryHighlight = { id: 'h-1', at: 'p:2', text: 'Twice a day', hue: 7, label: 'Page 2', asked: [{ chatId: 'c-9', turnId: 't-9', when: 1 }], createdAt: 1, updatedAt: 1 };
    lib.docs = [{ id: 'doc-1', hash: 'k'.repeat(64), highlights: [at], title: 'Tides', kept: 'device' } as unknown as LibraryDoc];
    const { all } = show();
    await ready();
    expect(seen.marks).toEqual([expect.objectContaining({ id: 'h-1', hue: 7, noted: true })]);
    act(() => seen.props!.onMark('h-1'));
    const menu = await screen.findByRole('group', { name: 'Highlight' });
    expect(within(menu).getByText('Asked about once')).toBeInTheDocument();
    press('See the answer', menu);
    expect(all.onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'c-9', turnId: 't-9' }));
    press('Highlight', await mark('The moon pulls'));
    expect(lib.putHighlight).toHaveBeenCalledWith('doc-1', expect.objectContaining({ text: 'The moon pulls', at: 'p:1' }));
    expect(screen.queryByText(/Keep this file/)).toBeNull();
  });
});

describe('asking about what is in view', () => {
  it('chosen in the menu, its box has the focus and not the button of the menu', async () => {
    show();
    await ready();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: /^Ask about this page/ }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    expect(screen.getByLabelText('Your question')).toHaveFocus();
  });

  it('gives the focus back to the page when its box is closed', async () => {
    show();
    await ready();
    press('Ask about this page');
    act(() => screen.getByLabelText('Your question').focus());
    const close = screen.getByRole('button', { name: 'Close' });
    act(() => close.focus());
    fireEvent.click(close);
    await waitFor(() => expect(document.querySelector('[data-reader-root]')).toHaveFocus());
  });
  it('sends the words of the page', async () => {
    show();
    await ready();
    press('Ask about this page');
    press('Quiz me on it', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].text).toBe('Quiz me on this page, one question at a time.');
    expect(asked[0].attachments[0].file).toMatchObject({ part: 'page', at: 'p:1' });
    expect(atob(asked[0].attachments[0].dataUrl!.split(',')[1])).toContain('The sun pulls as well');
  });

  it('shows the answer over the page when the chat is not beside it', async () => {
    const { all } = show({ cover: true, chatBeside: false });
    await ready();
    press('Ask about this page');
    press('Summarise this page', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    const sheet = await screen.findByRole('region', { name: 'The answer' });
    press('Open chat', sheet);
    expect(all.onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'chat-1', turnId: 'turn-1' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'The answer' })).toBeNull());
  });

  it('knows the page is out of an account when it is, as words and as a picture', async () => {
    const mail = fakeFile({}, { source: { from: 'email', connectionId: 'c', messageId: 'm', attachmentId: 'a' }, connected: true });
    const { unmount } = show({}, mail);
    await ready();
    press('Ask about this page');
    press('Summarise this page', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    unmount();
    put('pdf', { pages: [[]] });
    const { adapter } = fakeAdapter('pdf', { pages: [[]] }, {}, seen);
    const Inner = adapter.View;
    undo.push(putAdapter('pdf', { ...adapter, View: (props: React.ComponentProps<typeof Inner>) => <Inner {...props} onReady={(h) => props.onReady({ ...h, thumb: async () => undefined })} /> } as never));
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA');
    show({}, mail);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ask about this page' })).toBeInTheDocument());
    press('Ask about this page');
    press('Summarise this page', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked.map((a) => a.attachments[0].kind)).toEqual(['text', 'image']);
    for (const a of asked) expect(a.attachments[0].file).toMatchObject({ connected: true, part: 'page', at: 'p:1' });
  });

  it('asks about what is marked, from the bar as well', async () => {
    show({}, fakeFile({ kind: 'pdf' }));
    await ready();
    await mark('The moon pulls');
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: /^Ask about the marked words/ }));
    expect(await screen.findByRole('group', { name: 'Ask about Page 1' })).toHaveTextContent('The moon pulls');
    press('Explain this');
    await waitFor(() => expect(asked[0].attachments[0].file).toMatchObject({ part: 'quote' }));
  });

  it('goes to the open chat, and to the file\'s own only when none is open', async () => {
    const file = fakeFile({}, { chatId: 'chat-old' });
    const { again } = show({ cover: true, chatBeside: false, chatOpen: true }, file);
    await ready();
    const ask = async () => {
      press('Ask about this page');
      press('Quiz me on it', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    };
    await ask();
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].chatId).toBeUndefined();
    again({ chatOpen: false });
    await ask();
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1].chatId).toBe('chat-old');
  });

  it('a question that waits is noted on its highlight only when it is sent', async () => {
    desk.busy = true;
    show();
    await ready();
    press('Ask', await mark('The moon pulls'));
    press('Explain this');
    await waitFor(() => expect(asked).toHaveLength(1));
    const [kept] = notesOf('guest', 'k'.repeat(64))!.highlights;
    expect(kept.asked).toEqual([]);
    // The chat sends it: the open file knows at once.
    act(() => void noteAsked(asked[0].attachments, { chatId: 'chat-1', turnId: 'turn-1' }));
    act(() => seen.props!.onMark(kept.id));
    expect(await screen.findByText('Asked about once')).toBeInTheDocument();
  });

  describe('a question that is half written', () => {
    const write = async (text: string) => {
      press('Ask about this page');
      const field = await screen.findByLabelText('Your question');
      fireEvent.change(field, { target: { value: text } });
      return field;
    };
    afterEach(() => forgetOtherIdentities('guest'));

    it('stays open under a press on the page; an empty one goes', async () => {
      show();
      await ready();
      const page = document.querySelector('[data-reader-scroll]')!;
      press('Ask about this page');
      await screen.findByLabelText('Your question');
      fireEvent.pointerDown(page);
      expect(screen.queryByLabelText('Your question')).toBeNull();
      await write('Why does');
      fireEvent.pointerDown(page);
      expect(screen.getByLabelText('Your question')).toHaveValue('Why does');
    });

    it('is there again after Close, and after the file was closed; sent, it is gone', async () => {
      const { unmount } = show();
      await ready();
      await write('Why does');
      press('Close', screen.getByRole('group', { name: 'Ask about Page 1' }));
      press('Ask about this page');
      expect(await screen.findByLabelText('Your question')).toHaveValue('Why does');
      unmount();
      put('pdf');
      show();
      await ready();
      fireEvent.keyDown(await write('Why does it climb?'), { key: 'Enter' });
      await waitFor(() => expect(asked.map((a) => a.text)).toEqual(['Why does it climb?']));
      press('Ask about this page');
      expect(await screen.findByLabelText('Your question')).toHaveValue('');
    });

    it('is not shown to the next person on this device', async () => {
      show();
      await ready();
      await write('Private');
      forgetOtherIdentities('ann');
      press('Close', screen.getByRole('group', { name: 'Ask about Page 1' }));
      press('Ask about this page');
      expect(await screen.findByLabelText('Your question')).toHaveValue('');
    });
  });

  describe('the answer over the page', () => {
    // The chat page is there, behind the reader.
    beforeEach(() => void undo.push(retainChatView()));
    const chat = (answer: Partial<ChatTurn>) => act(async () => putHotSession(createEmptySession({ id: 'chat-1', turns: [
      { id: 'turn-1', role: 'user', content: 'Summarise this page.', createdAt: 1 },
      { id: 'answer-1', role: 'assistant', content: '', createdAt: 2, startedAt: 2, durationMs: 5, ...answer }
    ] })));
    const askHere = async (more: Partial<ReaderShellProps> = {}) => {
      const view = show({ cover: true, chatBeside: false, ...more });
      await ready();
      press('Ask about this page');
      press('Summarise this page', await screen.findByRole('group', { name: 'Ask about Page 1' }));
      await screen.findByRole('region', { name: 'The answer' });
      return view;
    };

    it('makes way for the next question, and is back when that is put away', async () => {
      await askHere();
      await chat({ content: 'It is about the moon.' });
      press('Ask about this page');
      expect(await screen.findByLabelText('Your question')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'The answer' })).toBeNull();
      press('Close', screen.getByRole('group', { name: 'Ask about Page 1' }));
      expect(screen.getByRole('region', { name: 'The answer' })).toHaveTextContent('It is about the moon.');
    });

    it('says why it did not come, as the chat does, and can be asked again', async () => {
      await askHere();
      await chat({ error: true, failure: { kind: 'timeout', modelName: 'The one' } as never });
      const sheet = screen.getByRole('region', { name: 'The answer' });
      expect(within(sheet).getByText('The one did not answer in time')).toBeInTheDocument();
      press('Retry', sheet);
      expect(desk.again).toHaveBeenCalledWith('chat-1', 'answer-1');
      await chat({ error: true, failure: { kind: 'usage-used-up' } as never });
      expect(within(sheet).getByText('You have used your allowance')).toBeInTheDocument();
    });

    it('has the numbers to call above it when the question says that somebody is in danger, before any answer and beside a failed one', async () => {
      await askHere();
      expect(screen.queryByRole('region', { name: 'Help now' })).toBeNull();
      const said = (answer: Partial<ChatTurn>) => act(async () => putHotSession(createEmptySession({ id: 'chat-1', turns: [
        { id: 'turn-1', role: 'user', content: 'I took 12 paracetamol', createdAt: 1 },
        { id: 'answer-1', role: 'assistant', content: '', createdAt: 2, startedAt: 2, ...answer }
      ] })));
      await said({});
      const sheet = screen.getByRole('region', { name: 'The answer' });
      const help = () => within(sheet).getByRole('region', { name: 'Help now' });
      expect(help()).toHaveTextContent('If someone took too much, call now');
      await said({ content: 'Please call for help.', durationMs: 5 });
      expect(help().compareDocumentPosition(within(sheet).getByText('Please call for help.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await said({ error: true, failure: { kind: 'timeout', modelName: 'The one' } as never });
      expect(help()).toBeInTheDocument();
    });

    it('has them for a question that still waits, or that went back into the message box', async () => {
      waitingAsks.begin('guest');
      undo.push(() => forgetOtherIdentities('nobody'));
      // A turn of its own: that a question went back is remembered for as long as the page is open.
      asked = [{}, {}, {}] as ReaderAsk[];
      const waits = { chatId: 'chat-1', turnId: 'turn-4', ask: { text: 'I want to end my life', attachments: [] } };
      waitingAsks.add(waits);
      await askHere();
      const sheet = screen.getByRole('region', { name: 'The answer' });
      expect(within(sheet).getByRole('region', { name: 'Help now' })).toHaveTextContent('You can talk to someone right now');
      act(() => waitingAsks.giveBack(waits));
      expect(sheet).toHaveTextContent('Your question was not sent.');
      expect(within(sheet).getByRole('region', { name: 'Help now' })).toBeInTheDocument();
    });

    it('keeps what was typed under it when it is closed, or when no chat takes it', async () => {
      await askHere();
      await chat({ content: 'It is about the moon.' });
      fireEvent.change(screen.getByLabelText('Ask more'), { target: { value: 'And the sun?' } });
      undo.push(openDesk({ ask: () => null, showTurn: () => false }));
      press('Send');
      expect(await screen.findByText('Your question was not sent')).toBeInTheDocument();
      expect(screen.getByLabelText('Ask more')).toHaveValue('And the sun?');
    });
  });

  it('sends nothing from a sample, and says so', async () => {
    show({ sample: true });
    await ready();
    press('Ask about this page');
    press('Quiz me on it');
    expect(await screen.findByText('This is a sample, so nothing was sent')).toBeInTheDocument();
    expect(asked).toHaveLength(0);
  });

  it('says so when no chat can take the question', async () => {
    undo.push(openDesk({ ask: () => null, showTurn: () => false }));
    show();
    await ready();
    press('Ask about this page');
    press('Quiz me on it');
    expect(await screen.findByText('Your question was not sent')).toBeInTheDocument();
  });
});

describe('a scan', () => {
  const scan: FakeDoc = { pages: [[], []] };
  it('says that its pages are pictures, and a page can still be asked about, as a picture', async () => {
    put('pdf', scan);
    const { adapter } = fakeAdapter('pdf', scan, {}, seen);
    const thumb = vi.fn(async (_i: number, into: HTMLCanvasElement) => void (into.height = 1600));
    const Inner = adapter.View;
    undo.push(putAdapter('pdf', { ...adapter, View: (props: React.ComponentProps<typeof Inner>) => <Inner {...props} onReady={(h) => props.onReady({ ...h, thumb })} /> } as never));
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA');
    show();
    await ready();
    expect(await screen.findByText('These pages are pictures, so there are no words to mark or find.', {}, { timeout: 4_000 })).toBeInTheDocument();
    press('Ask about this page', document.querySelector<HTMLElement>('[data-reader-note]')!);
    press('Summarise this page', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(thumb.mock.calls[0][1].width).toBe(1200);
    expect(asked[0].attachments).toEqual([expect.objectContaining({ kind: 'image', name: 'Tides.pdf, Page 1' })]);
  });

  it('without a picture of the page it says there is nothing to ask about', async () => {
    put('pdf', scan);
    show();
    await ready();
    press('Ask about this page');
    press('Summarise this page', await screen.findByRole('group', { name: 'Ask about Page 1' }));
    expect(await screen.findByText('There are no words on this page to ask about')).toBeInTheDocument();
    expect(asked).toHaveLength(0);
  });
});

describe('reading aloud', () => {
  const said: { text: string; tell: (kind: 'start' | 'end') => void }[] = [];
  beforeEach(() => {
    said.length = 0;
    class Utterance {
      onstart?: () => void;
      onend?: () => void;
      onerror?: (e: object) => void;
      constructor(public text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      getVoices: () => [{ name: 'A voice', lang: 'en-US', localService: true, default: true, voiceURI: 'v' }],
      speak: (u: Utterance) => said.push({ text: u.text, tell: (kind) => (kind === 'start' ? u.onstart?.() : u.onend?.()) }),
      cancel: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads from the page in view, marks the sentence and goes on with the next page', async () => {
    show();
    await ready();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Listen from here' }));
    await screen.findByRole('group', { name: 'Reading aloud' });
    await waitFor(() => expect(said.length).toBeGreaterThan(0));
    act(() => said[0].tell('start'));
    await waitFor(() => expect(seen.marks).toEqual([expect.objectContaining({ id: 'speaking', as: 'shown' })]));
    expect(seen.marks[0].passage.text).toContain('The moon pulls the water');
    for (let i = 0; i < said.length && !said.some((s) => s.text.includes('Twice a day')); i += 1) {
      await act(async () => {
        said[i].tell('start');
        said[i].tell('end');
        await new Promise((r) => setTimeout(r, 300));
      });
    }
    await waitFor(() => expect(said.some((s) => s.text.includes('Twice a day'))).toBe(true));
    press('Stop reading aloud');
    expect(screen.queryByRole('group', { name: 'Reading aloud' })).toBeNull();
    await waitFor(() => expect(seen.marks).toEqual([]));
  });
});

describe('the menu', () => {
  it.each([
    ['device', 'Its link is in your library', true],
    ['account', 'Keep the file too', false]
  ])('says when only the link is kept, on the %s', async (where, words, off) => {
    lib.where = where;
    lib.docs = [{ id: 'doc-1', kept: 'link', fileUrl: 'https://example.org/tides.pdf', highlights: [], title: 'Tides' } as unknown as LibraryDoc];
    show();
    await ready();
    const item = within(await openMenu()).getByRole('menuitem', { name: words });
    expect(item.getAttribute('aria-disabled')).toBe(off ? 'true' : null);
  });

  it.each([
    [{ why: 'full' }, /full/i],
    [{ why: 'too-big' }, /^This file is .* so only the link is saved/],
    [{}, 'Sign in to keep the file itself.']
  ] as [object, string | RegExp][])('keeping a file of which only the link is taken says why %#', async (out, words) => {
    lib.save.mockResolvedValue({ outcome: 'link', ...out, doc: { id: 'doc-1', kept: 'link', highlights: [], title: 'Tides' } });
    show();
    await ready();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Keep in library' }));
    await waitFor(() => expect(screen.getByText(words)).toBeInTheDocument());
    expect(screen.queryByText('Kept in your library')).toBeNull();
  });

  it('beside the chat with hardly any room, Close is there and the size is in the menu', async () => {
    put('pdf', TIDES, { type: false, zoom: true });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    show();
    await ready();
    const bar = document.querySelector<HTMLElement>('[data-reader-bar]')!;
    expect(within(bar).getByRole('button', { name: 'Close the reader' })).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: 'Full screen' })).toBeNull();
    expect(within(bar).queryByRole('button', { name: /^Size/ })).toBeNull();
    const menu = await openMenu();
    expect(within(menu).getByRole('menuitem', { name: /Full screen/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Larger' })).toBeInTheDocument();
  });

  it('has the rest, and only what this file can do', async () => {
    put('pdf', TIDES, { print: true, thumbs: false, night: true });
    show();
    await ready();
    const menu = await openMenu();
    const names = within(menu).getAllByRole('menuitem').map((m) => m.textContent);
    expect(names).toEqual(expect.arrayContaining(['Contents', 'Highlights', 'Only the words', 'Keep in library', 'Download', 'Print', 'Open the web page', 'Details']));
    expect(names).not.toContain('All pages');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Night page' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Download' }));
    expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Tides.pdf');
  });

  it('shows where a link goes before it is followed, and never opens a strange one', async () => {
    show();
    await ready();
    press('A link in the file');
    const dialog = await screen.findByRole('dialog', { name: 'Open example.org?' });
    expect(within(dialog).getByRole('link', { name: 'Open in a new tab' })).toHaveAttribute('href', 'https://example.org/more');
    expect(within(dialog).getByRole('link', { name: 'Open in a new tab' })).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    act(() => seen.props!.onLink({ url: 'javascript:alert(1)' }));
    expect(await screen.findByRole('dialog', { name: 'This link was not opened' })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByRole('link')).toBeNull();
  });
});

describe('the keys', () => {
  it('Esc closes the innermost open thing first', async () => {
    const escapeRef = { current: () => false };
    show({ escapeRef });
    await ready();
    await mark('The moon pulls');
    key('a');
    await screen.findByLabelText('Your question');
    act(() => void escapeRef.current());
    expect(screen.queryByLabelText('Your question')).toBeNull();
    expect(document.querySelector('[data-selection-menu]')).not.toBeNull();
    act(() => void escapeRef.current());
    expect(document.querySelector('[data-selection-menu]')).toBeNull();
    let more = true;
    act(() => void (more = escapeRef.current()));
    expect(more).toBe(false);
  });

  it('change the size, step a page, and open the list of keys', async () => {
    const { all } = show();
    await ready();
    const size = seen.props!.type.size;
    key('+');
    await waitFor(() => expect(seen.props!.type.size).toBe(size + 1));
    key('0');
    await waitFor(() => expect(seen.props!.type.size).toBe(size));
    key('ArrowRight');
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 2 });
    key('End');
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 3 });
    key('Home');
    expect(seen.went.at(-1)).toEqual({ in: 'page', page: 1 });
    key('f');
    expect(all.onFull).toHaveBeenCalledTimes(1);
    key('?');
    expect(await screen.findByRole('dialog', { name: 'Keys' })).toBeInTheDocument();
  });

  it('are not taken from a field, nor from the rest of the page while the chat is beside it', async () => {
    const { all } = show();
    await ready();
    const box = document.createElement('textarea');
    document.body.append(box);
    box.focus();
    fireEvent.keyDown(box, { key: 'f' });
    fireEvent.keyDown(document.body, { key: 'f' });
    expect(all.onFull).not.toHaveBeenCalled();
    box.remove();
    key('f', { ctrlKey: true });
    fireEvent.keyDown(screen.getByLabelText('Find in this file'), { key: 'h' });
    fireEvent.keyDown(screen.getByLabelText('Find in this file'), { key: 'f' });
    expect(all.onFull).not.toHaveBeenCalled();
  });

  it('go on working after a button that was pressed is gone', async () => {
    show();
    await ready();
    press('Highlight', await mark('The moon pulls'));
    act(() => seen.props!.onMark(seen.marks[0].id));
    press('Add note');
    const save = screen.getByRole('button', { name: 'Save note' });
    act(() => save.focus());
    fireEvent.click(save);
    expect(document.querySelector('[data-mark-menu]')).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.querySelector('[data-mark-menu]')).toBeNull();
  });
});

describe('on a phone', () => {
  const narrow = () => vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
  const chrome = () => document.querySelector<HTMLElement>('[data-reader-chrome]')!;
  const scrollTo = (top: number) => {
    const el = document.querySelector<HTMLElement>('[data-reader-scroll]')!;
    el.scrollTop = top;
    fireEvent.scroll(el);
  };

  it('has one bar that goes away while reading and comes back on scrolling up or a tap', async () => {
    narrow();
    show({ cover: true, chatBeside: false, touch: true });
    await ready();
    expect(chrome()).not.toHaveAttribute('inert');
    // Being taken to a place that was asked for is not reading on: the name of the file and the way out stay.
    scrollTo(10);
    scrollTo(200);
    expect(chrome()).not.toHaveAttribute('inert');
    fireEvent.touchStart(document.querySelector('[data-reader-scroll]')!);
    scrollTo(300);
    expect(chrome()).toHaveAttribute('inert');
    expect(document.querySelector('[data-progress]')).not.toBeNull();
    scrollTo(100);
    expect(chrome()).not.toHaveAttribute('inert');
    scrollTo(400);
    expect(chrome()).toHaveAttribute('inert');
    fireEvent.click(document.querySelector('[data-page="1"] p')!);
    expect(chrome()).not.toHaveAttribute('inert');
  });

  it('opens the list of matches from their count, for want of a button', async () => {
    narrow();
    show({ cover: true, chatBeside: false, touch: true });
    await ready();
    press('Find');
    fireEvent.change(screen.getByLabelText('Find in this file'), { target: { value: 'water' } });
    fireEvent.click(await screen.findByRole('button', { name: '1 of 2. All matches' }));
    const sheet = await screen.findByRole('dialog', { name: 'Contents and highlights' });
    expect(within(sheet).getByRole('button', { name: /Page 2.*climbs the beach/ })).toBeInTheDocument();
  });

  it('puts the contents in a sheet and the menu of marked words in two rows', async () => {
    narrow();
    show({ cover: true, chatBeside: false, touch: true });
    await ready();
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Contents' }));
    expect(await screen.findByRole('dialog', { name: 'Contents and highlights' })).toBeInTheDocument();
  });

  it('shows only the words when asked to, until Esc or a tap', async () => {
    const escapeRef = { current: () => false };
    show({ cover: true, escapeRef });
    await ready();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Only the words' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('inert'));
    expect(screen.getByText('Press Esc to bring the bar back')).toBeInTheDocument();
    act(() => void escapeRef.current());
    await waitFor(() => expect(chrome()).not.toHaveAttribute('inert'));
  });
});

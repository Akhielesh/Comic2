// @vitest-environment jsdom
// Where the reader stands, and the files behind the one in view: beside the chat, over the app, put aside on a phone, a
// page of its own; stepping back through files; the same file asked for again; and where the focus goes.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDesk } from '../../services/reader/askAbout';
import { ReaderError, type OpenFile, type OpenRequest } from '../../services/reader/types';
import { OPEN_FILE_EVENT } from '../../services/reader/openFile';
import { OPEN_ITEM_EVENT } from '../../services/library/openItem';
import { fakeAdapter, newSeen, type FakeSeen } from './reader.testkit';
import { resetBackStack } from '../comicstudio/mobile/backStack';
import { putAdapter } from './registry';
import { readerStore } from './readerStore';
import { useReaderPane, type ReaderPaneInput } from './useReaderPane';

const files = vi.hoisted(() => ({ ready: null as unknown as (request: OpenRequest) => Promise<OpenFile>, asked: [] as OpenRequest[] }));
vi.mock('../../services/reader/source', () => ({ readyFile: (request: OpenRequest) => (files.asked.push(request), files.ready(request)) }));
vi.mock('../../services/library/useLibrary', () => ({ useLibrary: () => ({ owner: 'guest', docs: [] }) }));
vi.mock('../../services/library/store', () => ({ library: { state: () => ({ docs: [], owner: 'guest' }), flush: async () => undefined }, saidWhy: () => '' }));
const { openInReader } = await import('../../services/reader/openFile');

const link = (name: string, more: Partial<OpenRequest> = {}): OpenRequest => ({ name: `${name}.pdf`, source: { from: 'link', url: `https://example.org/${name}.pdf` }, ...more });
const made = (request: OpenRequest): OpenFile => ({ key: `key-of-${request.source.from === 'link' ? request.source.url : request.name}`, name: request.name, mime: 'application/pdf', size: 1, blob: new Blob(['x']), kind: 'pdf', format: 'pdf', source: request.source, request });

let seen: FakeSeen;
let undo: (() => void)[] = [];
const shown = vi.fn();
const opened = vi.fn();
const Page: React.FC<Partial<ReaderPaneInput>> = (props) => {
  const pane = useReaderPane({ wide: true, inChat: true, elsewhere: false, touch: false, taken: false, onOpened: opened, onShowChat: shown, ...props });
  return (
    <div>
      <button>open it</button>
      <textarea aria-label="Message" />
      {pane.strip}
      <p>{pane.beside ? 'beside' : pane.cover ? 'cover' : 'nowhere'}</p>
      {pane.node}
    </div>
  );
};
const open = async (request: OpenRequest) => {
  await act(async () => void (await openInReader(request)));
};
const drawn = () => waitFor(() => expect(document.querySelector('[data-reader-bar] button[aria-label*="Go to a page"]')).not.toBeNull(), { timeout: 20_000 });
const where = () => document.querySelector<HTMLElement>('[data-reader-window]')?.dataset.readerWindow;

beforeEach(() => {
  localStorage.clear();
  files.asked.length = 0;
  files.ready = async (request) => made(request);
  seen = newSeen();
  undo = [putAdapter('pdf', fakeAdapter('pdf', { pages: [['One.'], ['Two.']] }, {}, seen).adapter as never)];
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  undo.forEach((u) => u());
  readerStore.close();
  vi.clearAllMocks();
});

describe('where it stands', () => {
  it('opens beside the chat on a wide screen, and the chat keeps its place', async () => {
    render(<Page />);
    await open(link('tides'));
    await drawn();
    expect(where()).toBe('beside');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('goes to full screen and back without loading the file again', async () => {
    render(<Page />);
    await open(link('tides'));
    await drawn();
    const view = document.querySelector('[data-reader-scroll]');
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    expect(where()).toBe('cover');
    expect(screen.getByRole('dialog', { name: 'Reader' })).toBeInTheDocument();
    expect(document.querySelector('[data-reader-scroll]')).toBe(view);
    // Esc leaves full screen first, and only the reader's own button closes it.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(where()).toBe('beside');
    expect(document.querySelector('[data-reader-scroll]')).toBe(view);
    expect(seen.passwords).toHaveLength(1);
  });

  it('covers a phone, steps aside for the chat, and comes back to the same page', async () => {
    render(<Page wide={false} touch />);
    await open(link('tides'));
    await drawn();
    expect(where()).toBe('cover');
    const view = document.querySelector('[data-reader-scroll]');
    act(() => readerStore.putAside(true));
    expect(where()).toBe('away');
    expect(document.querySelector('[data-reader-window]')).toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Back to tides.pdf' }));
    expect(where()).toBe('cover');
    expect(document.querySelector('[data-reader-scroll]')).toBe(view);
    act(() => readerStore.putAside(true));
    fireEvent.click(screen.getByRole('button', { name: 'Close the file' }));
    expect(where()).toBeUndefined();
  });

  it('is a page of its own outside a chat, until the chat is asked for', async () => {
    const view = render(<Page inChat={false} elsewhere />);
    await open(link('tides'));
    await drawn();
    expect(where()).toBe('cover');
    fireEvent.click(screen.getByRole('button', { name: 'Close the reader' }));
    expect(where()).toBeUndefined();
    await open(link('tides'));
    await drawn();
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.pointerDown(more, { button: 0, pointerType: 'mouse' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open chat' }));
    expect(shown).toHaveBeenCalled();
    view.rerender(<Page />);
    expect(where()).toBe('beside');
  });

  it('a file opened from another page is seen there, also while one is open beside the chat', async () => {
    const view = render(<Page />);
    await open(link('tides'));
    await drawn();
    expect(where()).toBe('beside');
    // The Library is on the screen now; the file waits behind it until another one is opened there.
    view.rerender(<Page inChat={false} elsewhere />);
    expect(where()).toBe('away');
    await open(link('two'));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Reader' })).toBeInTheDocument());
    expect(where()).toBe('cover');
    // Back in the chat, the next file opened there stands beside it again only when the reader was closed.
    fireEvent.click(screen.getByRole('button', { name: 'Close the reader' }));
    view.rerender(<Page />);
    await open(link('tides'));
    await drawn();
    expect(where()).toBe('beside');
  });

  it('a file let go over it does not take the app away', async () => {
    render(<Page inChat={false} elsewhere />);
    await open(link('tides'));
    await drawn();
    for (const type of ['dragover', 'drop']) {
      const drop = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'], dropEffect: 'copy' } });
      screen.getByRole('dialog', { name: 'Reader' }).dispatchEvent(drop);
      expect(drop.defaultPrevented).toBe(true);
    }
  });

  it('waits behind a map that stands beside the chat', async () => {
    const view = render(<Page />);
    await open(link('tides'));
    await drawn();
    view.rerender(<Page taken />);
    expect(where()).toBe('away');
    view.rerender(<Page />);
    expect(where()).toBe('beside');
  });
});

describe('several files', () => {
  it('Back goes through them in turn, and out of the last', async () => {
    render(<Page />);
    await open(link('one'));
    await drawn();
    expect(screen.queryByRole('button', { name: 'Back to the file before' })).toBeNull();
    await open(link('two'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reader: two.pdf' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Back to the file before' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reader: one.pdf' })).toBeInTheDocument());
    act(() => readerStore.back());
    expect(where()).toBeUndefined();
  });

  it('the same file at another place goes there in the same reader', async () => {
    render(<Page />);
    await open(link('tides'));
    await drawn();
    const view = document.querySelector('[data-reader-scroll]');
    await open(link('tides', { at: 'p:2' }));
    await waitFor(() => expect(seen.went.at(-1)).toEqual({ in: 'page', page: 2 }));
    expect(document.querySelector('[data-reader-scroll]')).toBe(view);
    expect(readerStore.now().trail).toHaveLength(1);
  });

  it('keeps no more than a few behind it', async () => {
    render(<Page />);
    for (let i = 0; i < 9; i += 1) await open(link(`f${i}`));
    expect(readerStore.now().trail).toHaveLength(6);
    expect(readerStore.now().trail.at(-1)?.request.name).toBe('f8.pdf');
  });

  it('one let go before it was there leaves nothing behind', async () => {
    let arrive: (f: OpenFile) => void = () => undefined;
    files.ready = (request) => (request.name === 'slow.pdf' ? new Promise((r) => (arrive = r)) : Promise.resolve(made(request)));
    render(<Page />);
    act(() => void openInReader(link('slow')));
    await screen.findByText('slow.pdf');
    await open(link('two'));
    await drawn();
    await act(async () => arrive(made(link('slow'))));
    expect(readerStore.now().trail.map((o) => o.request.name)).toEqual(['two.pdf']);
  });
});

describe('a file that does not come', () => {
  it('says so in place, and can be tried again', async () => {
    let tries = 0;
    files.ready = async (request) => {
      tries += 1;
      if (tries === 1) throw new ReaderError('offline');
      return made(request);
    };
    render(<Page />);
    await open(link('tides'));
    // Nobody is told they are offline while the browser says they are not.
    expect(await screen.findByRole('heading', { name: 'The connection did not work' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await drawn();
  });
});

describe('how files get here', () => {
  it('an item of the library has its name over the page while it is still coming', async () => {
    files.ready = () => new Promise(() => undefined);
    render(<Page />);
    await act(async () => void window.dispatchEvent(new CustomEvent(OPEN_ITEM_EVENT, { detail: { id: 'doc-7', title: 'The Quiet Tide' }, cancelable: true })));
    expect(await screen.findByText('The Quiet Tide')).toBeInTheDocument();
  });
  it('a file handed over ready, and an item of the library, open too', async () => {
    render(<Page />);
    const file = made(link('ready'));
    const event = new CustomEvent(OPEN_FILE_EVENT, { detail: file, cancelable: true });
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    await screen.findByRole('region', { name: 'Reader: ready.pdf' });
    await act(async () => void window.dispatchEvent(new CustomEvent(OPEN_ITEM_EVENT, { detail: { id: 'doc-7', at: 'p:2' }, cancelable: true })));
    expect(files.asked.at(-1)).toMatchObject({ source: { from: 'library', itemId: 'doc-7' }, at: 'p:2' });
  });

  it('nothing is taken once the page is gone', async () => {
    const { unmount } = render(<Page />);
    unmount();
    const event = new CustomEvent(OPEN_FILE_EVENT, { detail: made(link('late')), cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('the focus', () => {
  it('comes in with the file and goes back to what opened it', async () => {
    render(<Page />);
    const button = screen.getByRole('button', { name: 'open it' });
    button.focus();
    await open(link('tides'));
    await drawn();
    expect(document.querySelector('[data-reader-window]')!.contains(document.activeElement)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close the reader' }));
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('is not taken out of a message that is being written', async () => {
    render(<Page />);
    screen.getByLabelText('Message').focus();
    await open(link('tides'));
    await drawn();
    expect(document.activeElement).toBe(screen.getByLabelText('Message'));
    // Nor are its keys.
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'f' });
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'g' });
    expect(where()).toBe('beside');
    expect(screen.queryByLabelText('Page')).toBeNull();
  });
});

describe('the phone\'s Back', () => {
  afterEach(() => resetBackStack());
  // The step back lands a moment later, however busy the machine is: wait for the step itself. One that lands after its
  // test would put away the file of the next one.
  const back = () => act(async () => {
    const landed = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    window.history.back();
    await landed;
    await new Promise((r) => setTimeout(r, 0));
  });
  it('puts away a question, then the answer, then the file, and the question is still there', async () => {
    undo.push(openDesk({ ask: () => ({ chatId: 'c', turnId: 't', waiting: false }), showTurn: () => true }));
    render(<Page wide={false} touch />);
    await open(link('tides'));
    await drawn();
    const ask = async () => {
      const more = screen.getByRole('button', { name: 'More' });
      fireEvent.pointerDown(more, { button: 0, pointerType: 'mouse' });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Ask about this page' }));
      return screen.findByLabelText('Your question');
    };
    await ask();
    fireEvent.click(screen.getByRole('button', { name: 'Summarise this page' }));
    await screen.findByRole('region', { name: 'The answer' });
    fireEvent.change(await ask(), { target: { value: 'Why does' } });
    await back();
    expect(screen.queryByLabelText('Your question')).toBeNull();
    expect(screen.getByRole('region', { name: 'The answer' })).toBeInTheDocument();
    await back();
    expect(screen.queryByRole('region', { name: 'The answer' })).toBeNull();
    expect(where()).toBe('cover');
    expect(await ask()).toHaveValue('Why does');
    await back();
    await back();
    expect(where()).toBeUndefined();
  });
});

describe('a question from the reader', () => {
  it('opens the chat at the answer on a phone, with the way back', async () => {
    const showTurn = vi.fn(() => true);
    undo.push(openDesk({ ask: () => ({ chatId: 'c', turnId: 't', waiting: false }), showTurn }));
    render(<Page wide={false} touch />);
    await open(link('tides'));
    await drawn();
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.pointerDown(more, { button: 0, pointerType: 'mouse' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Ask about this page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Summarise this page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open chat' }));
    expect(showTurn).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'c', turnId: 't' }));
    expect(where()).toBe('away');
    expect(screen.getByRole('button', { name: 'Back to tides.pdf' })).toBeInTheDocument();
  });

  it('goes to the chat that is open over the file, and with none open to the one it came from', async () => {
    const ask = vi.fn(() => ({ chatId: 'c', turnId: 't', waiting: false }));
    undo.push(openDesk({ ask, showTurn: () => true }));
    const summarise = async () => {
      const more = screen.getByRole('button', { name: 'More' });
      fireEvent.pointerDown(more, { button: 0, pointerType: 'mouse' });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Ask about this page' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Summarise this page' }));
    };
    const view = render(<Page wide={false} touch />);
    await open(link('tides', { chatId: 'first' }));
    await drawn();
    await summarise();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(ask).toHaveBeenLastCalledWith(expect.not.objectContaining({ chatId: expect.anything() }));
    view.rerender(<Page wide={false} touch inChat={false} elsewhere />);
    await summarise();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ chatId: 'first' }));
  });
});

// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatTurn } from '../../services/chatStorage';
import { announce } from '../ds/announce';
import { AskAgain, JustWritten } from './answerContext';
import { CodeBlock } from './CodeBlock';
import { ChatMarkdown } from './ChatMarkdown';
import { SAMPLE_GAME } from './gallery/sampleGame';
import { SAMPLE_PAGE } from './gallery/samplePage';
import { pictureAddress } from '../../shared/pagePictures';
import { downloadTextFile } from '../../services/chatUtils';
import { ChatPictures, createPictureStore } from './chatPictures';
import { withPageLibraries } from './pageLibraries';
import { WebsiteCard } from './WebsiteCard';
import { PREVIEW_ALLOW, PREVIEW_SANDBOX, TRIAL_ALLOW, TRIAL_SANDBOX, pageFileName, previewDoc } from './websitePreview';

vi.mock('../ds/announce', () => ({ announce: vi.fn() }));
vi.mock('./pageLibraries', () => ({ usesPageLibrary: (html: string) => html.includes("from 'three'"), withPageLibraries: vi.fn() }));
vi.mock('../../services/chatUtils', async (real) => ({ ...(await real<typeof import('../../services/chatUtils')>()), downloadTextFile: vi.fn() }));

const game = (n: number) => SAMPLE_GAME.replace('Lantern River</title>', `Lantern River ${n}</title>`);
const frame = () => document.querySelector('iframe') as HTMLIFrameElement;
/** What the frame on the page signs its messages with. */
const wordOf = () => /<script data-word="([^"]+)"/.exec(frame().srcdoc)![1];
const say = (m: unknown, word: unknown = wordOf()) =>
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: { dreamstreamPage: m, word } })); });
const show = (html: string, { fresh = false, ask = { busy: false } as { busy: boolean } | null } = {}) =>
  render(<AskAgain.Provider value={ask}><JustWritten.Provider value={fresh}><WebsiteCard code={html} /></JustWritten.Provider></AskAgain.Provider>);

beforeEach(() => {
  // jsdom has no layout: the frame waits for a width.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the preview', () => {
  it('runs in a sandbox of its own origin, with nothing to call out to', () => {
    show(SAMPLE_PAGE);
    expect(frame().getAttribute('sandbox')).toBe(PREVIEW_SANDBOX);
    expect(frame().getAttribute('allow')).toBe(PREVIEW_ALLOW);
    for (const sandbox of [PREVIEW_SANDBOX, TRIAL_SANDBOX]) expect(sandbox).not.toContain('allow-same-origin');
    const [before] = previewDoc(SAMPLE_PAGE).split('\n');
    expect(before).toMatch(/^<!doctype html><base href="about:srcdoc"><meta http-equiv="Content-Security-Policy" content="default-src 'none'/);
    // The code and the data the page carries itself, and nothing from outside.
    const rule = (name: string) => new RegExp(`${name} ([^;"]*)`).exec(before)?.[1];
    expect(rule('connect-src')).toBe('data: blob:');
    expect(rule('script-src')).toBe("'unsafe-inline' 'unsafe-eval' data: blob:");
    expect(rule('form-action')).toBe("'none'");
    expect(rule('frame-src')).toBe("'none'");
  });
  it('makes no sound before the person presses something in it; a trial, where nobody can, is told apart', () => {
    expect(PREVIEW_ALLOW).not.toContain('autoplay');
    show(game(20), { fresh: true });
    expect(frame().getAttribute('allow')).toBe(TRIAL_ALLOW);
    expect(TRIAL_ALLOW).toContain('autoplay');
    say({ kind: 'tried', trial: { buttons: 1, keys: false, errors: [] } });
    expect(frame().getAttribute('allow')).toBe(PREVIEW_ALLOW);
  });
  it('keeps the page while the chat is out of sight, and never says that it left', () => {
    vi.useFakeTimers();
    let measure = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(hear: () => void) { measure = hear; }
      observe() {}
      disconnect() {}
    });
    show(game(28));
    const mine = frame();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(0);
    act(() => measure());
    expect(frame()).toBe(mine);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
    act(() => measure());
    expect(frame()).toBe(mine);
    expect(frame().style.transform).toBe(`scale(${390 / 1280})`);
  });
  it('names the file after the page', () => {
    expect(pageFileName('<title>Bluebird Bakery | Austin</title>')).toBe('bluebird-bakery-austin.html');
    expect(pageFileName('<p>x</p>')).toBe('web-page.html');
  });
});

describe('trying a new page out', () => {
  it('is done once, then the person gets a fresh copy', () => {
    const first = show(game(1), { fresh: true });
    expect(screen.getByRole('status').textContent).toBe('Trying it out');
    const tried = frame();
    say({ kind: 'tried', trial: { buttons: 1, keys: true, errors: [] } });
    expect(screen.getByRole('status').textContent).toBe('It opens, 1 button and the keys tried, no errors.');
    expect(frame()).not.toBe(tried);
    first.unmount();
    show(game(1), { fresh: true });
    expect(screen.queryByText('Trying it out')).toBeNull();
  });

  it('a page from an older chat is left alone', () => {
    show(game(2));
    expect(screen.queryByText('Trying it out')).toBeNull();
    expect(screen.getByText('Say what to change and it is rebuilt here.')).toBeTruthy();
  });

  it('only the frame itself is listened to: what does not carry its word is not heard', () => {
    show(game(3), { fresh: true });
    for (const word of ['', 'x', null, 4]) say({ kind: 'tried', trial: { buttons: 1, keys: true, errors: [] } }, word);
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: 'x', source: frame().contentWindow })); });
    expect(screen.getByRole('status').textContent).toBe('Trying it out');
  });

  it('a page that goes silent is stuck; one that never spoke is not accused', () => {
    vi.useFakeTimers();
    const stuck = show(game(4), { fresh: true });
    say({ kind: 'alive' });
    act(() => { vi.advanceTimersByTime(6_000); });
    expect(screen.getByText('Trying it out')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(4_000); });
    expect(screen.getByText(/may be stuck/)).toBeTruthy();
    stuck.unmount();
    show(game(5), { fresh: true });
    act(() => { vi.advanceTimersByTime(32_000); });
    expect(screen.getByText('Say what to change and it is rebuilt here.')).toBeTruthy();
  });

  it('waits while the page is off the screen, and leaves one that went elsewhere alone', () => {
    vi.useFakeTimers();
    show(game(10), { fresh: true });
    for (let i = 0; i < 40; i += 1) {
      say({ kind: 'alive', on: false });
      act(() => { vi.advanceTimersByTime(1_000); });
    }
    expect(screen.getByText('Trying it out')).toBeTruthy();
    say({ kind: 'left' });
    expect(screen.getByText('Say what to change and it is rebuilt here.')).toBeTruthy();
  });

  it('what the preview does not allow is said, and nothing is offered for it', () => {
    show(game(11), { fresh: true });
    say({ kind: 'refused' });
    say({ kind: 'tried', trial: { buttons: 1, keys: false, errors: [], refused: true } });
    expect(screen.getByRole('status').textContent).toBe('Part of it needs more than this preview allows. Try that part in the downloaded file.');
    expect(screen.queryByRole('button', { name: 'Fix it' })).toBeNull();
  });

  it('is left at once when the person opens the page or its code', () => {
    show(game(6), { fresh: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Code' }));
    expect(screen.queryByText('Trying it out')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Desktop' }));
    expect(screen.queryByText('Trying it out')).toBeNull();
  });
});

describe('a page that breaks', () => {
  const sent = vi.fn();
  const hear = (e: Event) => sent((e as CustomEvent<{ text: string }>).detail.text);
  beforeEach(() => { sent.mockClear(); window.addEventListener('dreamstream:send', hear); });
  afterEach(() => window.removeEventListener('dreamstream:send', hear));

  it('says so, also while the person uses it, and offers to have it fixed', () => {
    show(game(7));
    say({ kind: 'error', error: { said: 'ReferenceError: boat is not defined', line: 40 } });
    expect(screen.getByRole('status').textContent).toContain('something in it breaks');
    expect(sent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fix it' }));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0]).toContain('ReferenceError: boat is not defined (line 40');
  });

  it('offers nothing in an older answer, and waits while one is being written', () => {
    const older = show(game(8), { ask: null });
    say({ kind: 'error', error: { said: 'x is null' } });
    expect(screen.queryByRole('button', { name: 'Fix it' })).toBeNull();
    older.unmount();
    show(game(8), { ask: { busy: true } });
    expect((screen.getByRole('button', { name: 'Fix it' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('a page that goes to another site', () => {
  const REFUSED = 'Part of it needs more than this preview allows. Try that part in the downloaded file.';
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const leaves = (hand: boolean) => { say({ kind: 'alive' }); say({ kind: 'gone', hand }); wait(600); };
  beforeEach(() => { vi.useFakeTimers(); });

  it('by itself: it comes back once, then rests until the person opens it', () => {
    show(game(21));
    const first = frame();
    leaves(false);
    expect(frame()).not.toBe(first);
    expect(screen.getByText(REFUSED)).toBeTruthy();
    leaves(false);
    expect(frame()).toBeNull();
    expect(screen.getByText('This page sends itself to another site.')).toBeTruthy();
    wait(60_000);
    expect(frame()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open it again' }));
    expect(frame()).toBeTruthy();
    leaves(false);
    expect(screen.getByText('This page sends itself to another site.')).toBeTruthy();
  });

  it('at the press of a button: it comes back each time', () => {
    show(game(22));
    for (let i = 0; i < 4; i += 1) {
      const before = frame();
      leaves(true);
      expect(frame()).toBeTruthy();
      expect(frame()).not.toBe(before);
    }
    expect(screen.getByText(REFUSED)).toBeTruthy();
  });

  it('only a page that greets again with its word has started over; the site it went to cannot say so', () => {
    show(game(23));
    const first = frame();
    say({ kind: 'alive' });
    say({ kind: 'gone', hand: false });
    say({ kind: 'alive' });
    wait(600);
    expect(frame()).toBe(first);
    say({ kind: 'gone', hand: false });
    say({ kind: 'alive' }, 'x');
    wait(600);
    expect(frame()).not.toBe(first);
  });

  it('a frame that was replaced does not count against the next one', () => {
    show(game(24), { fresh: true });
    const old = wordOf();
    say({ kind: 'tried', trial: { buttons: 1, keys: false, errors: [] } });
    const mine = frame();
    expect(wordOf()).not.toBe(old);
    say({ kind: 'gone', hand: false }, old);
    wait(600);
    expect(frame()).toBe(mine);
    expect(screen.getByRole('status').textContent).toContain('It opens');
  });
});

describe('a long chat', () => {
  type Watch = { hear: IntersectionObserverCallback; margin?: string; on: boolean };
  let watches: Watch[] = [];
  beforeEach(() => {
    watches = [];
    vi.stubGlobal('IntersectionObserver', class {
      watch: Watch;
      constructor(hear: IntersectionObserverCallback, init?: IntersectionObserverInit) { this.watch = { hear, margin: init?.rootMargin, on: true }; watches.push(this.watch); }
      observe() {}
      disconnect() { this.watch.on = false; }
    });
  });
  const watching = () => watches.filter((w) => w.on);
  const see = (here: boolean) => act(() => { watching().forEach((w) => w.hear([{ isIntersecting: here }] as IntersectionObserverEntry[], null as unknown as IntersectionObserver)); });

  it('starts a page when it is scrolled to, and lets an older version go again far from the screen', () => {
    show(game(25), { ask: null });
    expect(frame()).toBeNull();
    expect(watching().map((w) => w.margin)).toEqual(['300px']);
    see(true);
    expect(frame()).toBeTruthy();
    expect(watching().map((w) => w.margin)).toEqual(['2000px']);
    see(false);
    expect(frame()).toBeNull();
    see(true);
    expect(frame()).toBeTruthy();
  });

  it('looks past the edge of the box the chat scrolls in, and of the window behind it', () => {
    const asked: IntersectionObserverInit[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(_: IntersectionObserverCallback, init: IntersectionObserverInit) { asked.push(init); }
      observe() {}
      disconnect() {}
    });
    show(game(27));
    expect(asked).toEqual([{ rootMargin: '300px', scrollMargin: '300px' }]);
  });

  it('keeps the newest page running wherever the person looks, until a newer answer follows', () => {
    const card = (ask: { busy: boolean } | null) => <AskAgain.Provider value={ask}><WebsiteCard code={game(26)} /></AskAgain.Provider>;
    const { rerender } = render(card({ busy: false }));
    see(true);
    const mine = frame();
    expect(watching()).toEqual([]);
    rerender(card({ busy: true }));
    expect(frame()).toBe(mine);
    rerender(card(null));
    expect(frame()).toBe(mine);
    see(false);
    expect(frame()).toBeNull();
  });
});

describe('at full size', () => {
  const open = (html: string) => {
    show(html);
    fireEvent.click(screen.getByRole('button', { name: /^(Play|Open full size)$/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  };
  it('Escape in the page closes it and gives the focus back', async () => {
    open(SAMPLE_PAGE);
    say({ kind: 'escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open full size' })));
  });
  it('a page that uses Escape itself keeps the key', () => {
    open(SAMPLE_PAGE.replace('</body>', "<script>addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.close(); })</script></body>"));
    say({ kind: 'escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
  it('Tab past the end of the page reaches the controls, and back again', () => {
    open(SAMPLE_PAGE);
    const end = screen.getByRole('dialog').querySelector('span[tabindex="0"]') as HTMLElement;
    const first = screen.getByRole('radio', { name: 'Desktop' });
    frame().focus();
    fireEvent.focus(end, { relatedTarget: frame() });
    expect(document.activeElement).toBe(first);
    fireEvent.focus(end, { relatedTarget: first });
    expect(document.activeElement).toBe(frame());
  });
});

describe('what a page brings in', () => {
  const picture = 'data:image/png;base64,iVBORw0KGgo=';
  const album = SAMPLE_PAGE.replace('</main>', `<img src="${pictureAddress(picture)}" alt="A loaf"></main>`);
  const scene = (n: number) => `<!doctype html>\n<html><head><title>Island ${n}</title></head><body><script type="module">import * as THREE from 'three'</script></body></html>`;
  const bring = vi.mocked(withPageLibraries);
  const save = vi.mocked(downloadTextFile);
  beforeEach(() => { bring.mockReset(); save.mockReset(); });

  it('a picture of the chat is in the preview and the file; the code keeps its short address', async () => {
    const chat = createPictureStore();
    chat.hold([{ id: 't', attachments: [{ id: 'a', name: 'loaf.png', mimeType: 'image/png', dataUrl: picture }] } as unknown as ChatTurn]);
    render(<ChatPictures.Provider value={chat}><WebsiteCard code={album} /></ChatPictures.Provider>);
    expect(frame().srcdoc).toContain(`<img src="${picture}" alt="A loaf">`);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1]).toBe(album.replace(pictureAddress(picture), picture));
    fireEvent.click(screen.getByRole('radio', { name: 'Code' }));
    expect(screen.getByRole('group', { name: 'Page code' }).textContent).toBe(album);
  });

  it('while the answer is written, the page waits for a picture that comes with its end', () => {
    const chat = createPictureStore();
    const card = (arriving: boolean) => <ChatPictures.Provider value={chat}><WebsiteCard code={album} streaming={arriving} /></ChatPictures.Provider>;
    const { rerender } = render(card(true));
    expect(screen.getByText('Getting the page ready')).toBeTruthy();
    expect(frame()).toBeNull();
    chat.hold([{ id: 't', images: [{ url: picture, prompt: 'a loaf' }] } as unknown as ChatTurn]);
    act(() => chat.tell());
    expect(frame().srcdoc).toContain(picture);
    rerender(card(false));
    expect(frame().srcdoc).toContain(picture);
  });

  it('waits also while the sentences after the page are written, and opens once', () => {
    const chat = createPictureStore();
    const text = `Here.\n\n\`\`\`html\n${album.replace('Bluebird Bakery</title>', 'Bluebird Bakery 2</title>')}\n\`\`\`\n\nReplace the hours with yours.`;
    const answer = (to: number, streaming: boolean) => <ChatPictures.Provider value={chat}><ChatMarkdown text={text.slice(0, to)} streaming={streaming} /></ChatPictures.Provider>;
    const { rerender } = render(answer(1_200, true));
    rerender(answer(text.length - 10, true));
    expect(screen.getByText(/Replace the hours/)).toBeTruthy();
    expect(screen.getByText('Getting the page ready')).toBeTruthy();
    expect(frame()).toBeNull();
    // A file saved now would have a grey box in the picture's place.
    const download = () => screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement;
    expect(download().disabled).toBe(true);
    chat.hold([{ id: 't', images: [{ url: picture, prompt: 'a loaf' }] } as unknown as ChatTurn]);
    rerender(answer(text.length, false));
    expect(frame().srcdoc).toContain(picture);
    expect(download().disabled).toBe(false);
  });

  it('copying the short code says what is only in the file', async () => {
    const writeText = vi.fn(async (_: string) => {});
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const copy = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Cop/ })); });
    vi.mocked(announce).mockClear();
    const plain = show(SAMPLE_PAGE);
    await copy();
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
    plain.unmount();
    const pictures = show(album);
    await copy();
    expect(writeText).toHaveBeenLastCalledWith(album);
    expect(announce).toHaveBeenLastCalledWith('Copied. Its pictures are only in the downloaded file.');
    expect(screen.getByText('Copied. Its pictures are only in the downloaded file.')).toBeTruthy();
    pictures.unmount();
    bring.mockResolvedValue('<p>x</p>');
    show(scene(3));
    await copy();
    expect(screen.getByText('Copied. Its 3D code is only in the downloaded file.')).toBeTruthy();
  });

  it('a picture that is gone does not hold the page back', () => {
    show(album);
    expect(frame().srcdoc).toContain('alt="A loaf"');
    expect(frame().srcdoc).not.toContain('picture:');
  });

  it('a page that uses the 3D library runs, and is saved, with the library in it', async () => {
    let arrive = (_: string) => {};
    bring.mockImplementation(() => new Promise((resolve) => { arrive = resolve; }));
    show(scene(1), { fresh: true });
    expect(screen.getByText('Getting the page ready')).toBeTruthy();
    expect(screen.queryByText('Trying it out')).toBeNull();
    await act(async () => arrive('<p>with the library</p>'));
    expect(frame().srcdoc).toContain('<p>with the library</p>');
    expect(screen.getByText('Trying it out')).toBeTruthy();
    bring.mockResolvedValue('<p>with the library</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('island-1.html', '<p>with the library</p>', 'text/html'));
  });

  it('a library that does not load can be asked for again, and no broken file is saved', async () => {
    bring.mockRejectedValue(new Error('offline'));
    show(scene(2), { fresh: true });
    expect(await screen.findByText('The code this page uses did not load. Check your connection.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fix it' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2));
    expect(save).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(expect.stringContaining('did not load'));
    bring.mockResolvedValue('<p>with the library</p>');
    fireEvent.click(screen.getAllByRole('button', { name: 'Try again' })[1]);
    await waitFor(() => expect(frame()?.srcdoc).toContain('<p>with the library</p>'));
  });
});

describe('a block of an answer', () => {
  it('a page is shown as the page, other code as code', () => {
    render(<CodeBlock code={SAMPLE_PAGE} lang="html" />);
    expect(screen.getByText('Bluebird Bakery')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open full size' })).toBeTruthy();
  });
  it('a game is offered to play', () => {
    render(<CodeBlock code={SAMPLE_GAME} lang="html" />);
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });
  it('while it is written it says how far it is; cut off, it says that', () => {
    const cut = `\`\`\`html\n${SAMPLE_PAGE.slice(0, 1200)}`;
    const { rerender } = render(<ChatMarkdown text={cut} streaming />);
    expect(screen.getByRole('status').textContent).toBe('Building Bluebird Bakery');
    expect(frame()).toBeNull();
    rerender(<ChatMarkdown text={cut} streaming={false} />);
    expect(screen.getByText('This page stopped before its end. Ask to finish it.')).toBeTruthy();
    expect(screen.queryByText('Trying it out')).toBeNull();
  });
  it('a page watched while it was written is tried out', () => {
    const text = `Here.\n\n\`\`\`html\n${game(9)}\n\`\`\`\n`;
    const { rerender } = render(<ChatMarkdown text={text.slice(0, 900)} streaming />);
    rerender(<ChatMarkdown text={text} streaming={false} />);
    expect(screen.getByText('Trying it out')).toBeTruthy();
  });
  it('a change is on its way until the whole answer is there', () => {
    render(<ChatMarkdown text={'```html-edit\n<<<<<<< SEARCH\na\n=======\nb\n>>>>>>> REPLACE\n```\n\nThe header is now'} streaming />);
    expect(screen.getByRole('status').textContent).toBe('Updating the page');
    expect(screen.queryByText(/was not finished/)).toBeNull();
  });
  it('a change that never reached the page says so', () => {
    render(<ChatMarkdown text={'```html-edit\n<<<<<<< SEARCH\na\n=======\nb\n>>>>>>> REPLACE\n```'} />);
    expect(screen.getByText(/was not finished, so the page is as it was/)).toBeTruthy();
  });
});

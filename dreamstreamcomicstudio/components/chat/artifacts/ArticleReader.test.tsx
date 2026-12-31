// The reading room, through the dialog it opens in: a page that is open reads here with everything around it, and a page
// that is closed says so once and offers the same story from publishers that are open.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem } from '../../../apiTypes';
import type { OpenCoverage, ReadArticleResult } from '../../../shared/article';

const net = vi.hoisted(() => ({ pages: {} as Record<string, unknown>, asked: [] as string[], coverage: [] as unknown[], looked: [] as unknown[] }));
vi.mock('../../../services/chatApi', () => ({
  peekArticle: () => undefined,
  readArticle: (url: string) => {
    net.asked.push(url);
    return Promise.resolve(net.pages[url] ?? { url, host: '', blocks: [], ok: false, access: 'unreachable' });
  },
  findOpenCoverage: (story: unknown) => {
    net.looked.push(story);
    return Promise.resolve(net.coverage);
  }
}));

import { savedStory, keepPlace, saveStory } from '../../../services/savedStories';
import { takeChatSeeds } from '../../../services/chatStorage';
import { ArticleReader } from './ArticleReader';

const FERRY: NewsItem = { title: 'The night ferry returns', url: 'https://port.test/ferry', source: 'Port Post', sourceDomain: 'port.test', publishedAt: '2026-12-01T08:00:00Z', snippet: 'After ten years it sails again.' };
const TRAM: NewsItem = { title: 'Tram budget agreed', url: 'https://city.test/tram', source: 'City Ledger' };
const PAGE: ReadArticleResult = {
  url: FERRY.url,
  host: 'port.test',
  ok: true,
  access: 'open',
  title: 'The night ferry returns',
  dek: 'It sails at nine, all year.',
  byline: 'By Ana Costa',
  siteName: 'Port Post',
  section: 'Travel',
  publishedAt: '2026-12-01T08:00:00Z',
  readMinutes: 4,
  lang: 'en',
  lead: { src: 'https://port.test/quay.jpg', alt: 'The quay', caption: 'The ferry at the quay', credit: 'Leo Marsh' },
  blocks: [
    { type: 'p', text: 'The ferry sails every night at nine.', spans: [{ text: 'The ferry sails ' }, { text: 'every night', href: 'https://port.test/times' }, { text: ' at nine.' }] },
    { type: 'h', text: 'Who pays', level: 2 },
    { type: 'quote', text: 'Nobody thought the ferry would be back.', cite: 'Harbour master' },
    { type: 'list', text: 'Cabins\nA café', items: [{ text: 'Cabins' }, { text: 'A café' }] },
    { type: 'table', text: 'Day Leaves', head: ['Day', 'Leaves'], rows: [['Monday', '21:00']], caption: 'Winter times' }
  ]
};
const LOCKED: ReadArticleResult = { url: FERRY.url, host: 'port.test', siteName: 'Port Post', ok: false, access: 'subscribers', blocks: [{ type: 'p', text: 'The first paragraph is free.' }] };
const OPEN: OpenCoverage[] = [
  { title: 'Night boat is back after a decade', url: 'https://open.test/boat', source: 'Open Wire', sourceDomain: 'open.test', differs: 'Has a table of fares.', readMinutes: 3, ready: true } as OpenCoverage,
  { title: 'Harbour cheers first sailing', url: 'https://free.test/sail', source: 'Free Press', sourceDomain: 'free.test', ready: true } as OpenCoverage
];

const show = async (props: Partial<React.ComponentProps<typeof ArticleReader>> = {}) => {
  const onClose = vi.fn();
  const onAsk = vi.fn();
  render(<ArticleReader item={FERRY} onClose={onClose} onAsk={onAsk} {...props} />);
  await act(async () => { await Promise.resolve(); });
  return { onClose, onAsk, room: screen.getByRole('dialog') };
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** Marks the words of one block the way a drag does. */
const mark = async (block: number) => {
  const el = document.querySelector(`[data-block="${block}"]`)!;
  window.getSelection()!.selectAllChildren(el);
  await act(async () => {
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise((r) => requestAnimationFrame(r));
  });
};

beforeEach(() => {
  window.localStorage.clear();
  net.pages = { [FERRY.url]: PAGE };
  net.asked = [];
  net.coverage = [];
  net.looked = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('an article that is open to read', () => {
  it('is a whole page: who, when, how long, picture, headings, links, quotes, lists and tables', async () => {
    const { room } = await show();
    const page = within(room);
    expect(room).toHaveAccessibleName('The night ferry returns');
    expect(page.getByText('It sails at nine, all year.')).toBeInTheDocument();
    expect(page.getByText('By Ana Costa')).toBeInTheDocument();
    expect(page.getByText('4 min read')).toBeInTheDocument();
    expect(page.getByAltText('The quay')).toHaveAttribute('src', 'https://port.test/quay.jpg');
    expect(page.getByText(/Leo Marsh/)).toBeInTheDocument();
    expect(page.getByRole('heading', { name: 'Who pays' })).toBeInTheDocument();
    expect(page.getByRole('link', { name: /every night/ })).toHaveAttribute('href', 'https://port.test/times');
    expect(page.getByText('Nobody thought the ferry would be back.').closest('blockquote')).not.toBeNull();
    expect(within(page.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
    expect(page.getByRole('columnheader', { name: 'Leaves' })).toBeInTheDocument();
    expect(net.looked).toEqual([]);
  });

  it('always shows the way to the original', async () => {
    await show();
    const links = screen.getAllByRole('link').filter((a) => a.getAttribute('href') === FERRY.url);
    expect(links[0]).toHaveTextContent('Port Post');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(links.at(-1)).toHaveTextContent('Read the original');
  });

  it('finds words, counts them, goes round, and Esc closes the find before the article', async () => {
    const { onClose } = await show();
    fireEvent.click(button('Find in this article'));
    const field = screen.getByRole('searchbox', { name: 'Find in this article' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'FERRY' } });
    expect(document.querySelectorAll('mark')).toHaveLength(2);
    expect(screen.getAllByText('1 of 2').length).toBeGreaterThan(0);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getAllByText('2 of 2').length).toBeGreaterThan(0);
    fireEvent.click(button('Next match'));
    expect(screen.getAllByText('1 of 2').length).toBeGreaterThan(0);
    fireEvent.change(field, { target: { value: 'zebra' } });
    expect(screen.getAllByText('Not found').length).toBeGreaterThan(0);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.keyDown(document.activeElement ?? field, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps how the page looks: size, letters and paper', async () => {
    await show();
    fireEvent.click(button('Text and page'));
    fireEvent.click(await screen.findByRole('button', { name: 'Larger text' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Sans' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Paper' }));
    const room = document.querySelector<HTMLElement>('[data-reader-tone]')!;
    expect(room.dataset.readerTone).toBe('paper');
    expect(room.style.getPropertyValue('--ds-canvas')).toBe('var(--ds-reader-paper-back)');
    expect(JSON.parse(window.localStorage.getItem('ds.newsReader.v1')!)).toMatchObject({ face: 'sans', tone: 'paper' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the usual' }));
    expect(room.dataset.readerTone).toBe('app');
  });

  it('copies marked words with their source, and asks the chat about them', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', Object.assign(Object.create(window.navigator), { clipboard: { writeText: async (t: string) => void written.push(t) } }));
    const { onAsk, onClose } = await show();
    await mark(0);
    const bar = screen.getByRole('toolbar', { name: 'The words you marked' });
    await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Copy' })); });
    expect(written).toEqual(['“The ferry sails every night at nine.”\nThe night ferry returns, Port Post\nhttps://port.test/ferry']);
    await mark(0);
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Ask' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAsk.mock.calls[0][0]).toContain('> The ferry sails every night at nine.');
    expect(onAsk.mock.calls[0][0]).toContain(FERRY.url);
  });

  it('a question goes to the message box, unsent, when nobody else takes it', async () => {
    const drafts: string[] = [];
    const take = (e: Event) => drafts.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:compose', take);
    render(<div data-composer-row="" />);
    await show({ onAsk: undefined });
    fireEvent.click(button('Ask about this article'));
    window.removeEventListener('dreamstream:compose', take);
    const words = 'About “The night ferry returns” (Port Post): https://port.test/ferry\n\n';
    expect(drafts).toEqual([words]);
    cleanup();
    await show({ onAsk: undefined });
    fireEvent.click(button('Ask about this article'));
    expect(drafts).toHaveLength(1);
    expect(takeChatSeeds()).toEqual([words]);
  });

  it('is saved for later with its picture and first lines, and taken out again', async () => {
    await show();
    fireEvent.click(button('Save for later'));
    expect(savedStory(FERRY.url)).toMatchObject({ title: 'The night ferry returns', source: 'Port Post', image: 'https://port.test/quay.jpg', readMinutes: 4 });
    fireEvent.click(button('Saved. Take it out of your library'));
    expect(savedStory(FERRY.url)).toBeUndefined();
  });

  it('a saved story keeps its place when the reader is closed', async () => {
    saveStory({ url: FERRY.url, title: FERRY.title });
    keepPlace(FERRY.url, 0.5);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(2000);
    await show();
    const page = screen.getByRole('region', { name: 'Article: The night ferry returns' });
    expect(page.scrollTop).toBe(1000);
    page.scrollTop = 1600;
    fireEvent.scroll(page);
    expect(document.querySelector<HTMLElement>('[data-progress]')!.style.transform).toBe('scaleX(0.8)');
    cleanup();
    expect(savedStory(FERRY.url)?.place).toBe(0.8);
    vi.restoreAllMocks();
  });

  it('offers the next story, and Back returns to this one', async () => {
    net.pages[TRAM.url] = { url: TRAM.url, host: 'city.test', ok: true, blocks: [{ type: 'p', text: 'The council said yes.' }] };
    await show({ stories: [FERRY, TRAM] });
    fireEvent.click(button('Find in this article'));
    await act(async () => { fireEvent.click(button(/Next story/)); });
    expect(screen.getByText('The council said yes.')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Next story/ })).toBeNull();
    await act(async () => { fireEvent.click(button('Back to the story before')); });
    expect(screen.getByText('It sails at nine, all year.')).toBeInTheDocument();
  });
});

describe('an article that is closed', () => {
  it('for subscribers: says so once, links the original, and opens the same story from an open publisher', async () => {
    net.pages = { [FERRY.url]: LOCKED, [OPEN[0].url]: { url: OPEN[0].url, host: 'open.test', ok: true, blocks: [{ type: 'p', text: 'The boat left on time.' }] } };
    net.coverage = OPEN;
    const { room } = await show();
    expect(within(room).getByText('Port Post keeps this story for its subscribers.')).toBeInTheDocument();
    expect(within(room).getByRole('link', { name: 'Open at Port Post (for subscribers)' })).toHaveAttribute('href', FERRY.url);
    expect(within(room).getByText('The first paragraph is free.')).toBeInTheDocument();
    expect(net.looked).toEqual([expect.objectContaining({ url: FERRY.url, title: FERRY.title })]);
    expect(within(room).getByText('Has a table of fares.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Find in this article' })).toBeNull();
    await act(async () => { fireEvent.click(button(/Night boat is back after a decade/)); });
    expect(screen.getByText('The boat left on time.')).toBeInTheDocument();
    expect(button('Back to the story before')).toBeInTheDocument();
  });

  it('says so when no open version was found, and never calls a piece from the news list open', async () => {
    net.pages = { [FERRY.url]: LOCKED };
    await show();
    expect(screen.getByText(/^No open version of this story turned up\./)).toBeInTheDocument();
    cleanup();
    await show({ item: { ...FERRY, related: [{ title: 'Another telling', url: 'https://wire.test/1', source: 'Wire' }] } });
    expect(screen.getByRole('region', { name: 'How others tell it' })).toHaveTextContent('Another telling');
    expect(screen.queryByText('The same story, open to read')).toBeNull();
  });

  it('a site that did not answer can be asked again', async () => {
    net.pages = {};
    await show();
    expect(screen.getByText('Port Post did not answer.')).toBeInTheDocument();
    net.pages = { [FERRY.url]: PAGE };
    await act(async () => { fireEvent.click(button('Try again')); });
    await waitFor(() => expect(screen.getByText('It sails at nine, all year.')).toBeInTheDocument());
    expect(net.asked).toEqual([FERRY.url, FERRY.url]);
  });

  it.each([
    ['account', 'Port Post asks for an account to read this story.'],
    ['refused', 'Port Post does not let other apps show its stories.'],
    ['gone', 'This page is no longer there.']
  ] as const)('%s is said in plain words', async (access, words) => {
    net.pages = { [FERRY.url]: { ...LOCKED, access, blocks: [] } };
    await show();
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(net.looked).toHaveLength(1);
  });

  it('an address that is not safe is never linked or looked up', async () => {
    net.pages = { [FERRY.url]: { ...LOCKED, access: 'unsafe', blocks: [] } };
    await show();
    expect(screen.getByText('This address cannot be opened here.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Open at/ })).toBeNull();
    expect(net.looked).toEqual([]);
  });
});

// A link that shows the words it stands on, and the marks after a fact: one source is its site's name, several are one
// mark that lists each with its words, and the page can be read here with focus given back afterwards.
import React from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const unfurlLink = vi.hoisted(() => vi.fn());
vi.mock('../../services/chatApi', () => ({ unfurlLink, readArticle: vi.fn() }));
vi.mock('./artifacts/ArticleReader', () => ({
  ArticleReader: ({ item, onClose }: { item: { title: string; url: string; source?: string }; onClose(): void }) => (
    <div role="dialog" aria-label={`Reader: ${item.title}`} data-url={item.url} data-site={item.source}><button type="button" onClick={onClose}>Close reader</button></div>
  )
}));

import { SourceLink, SourceMarks, type LinkSource } from './SourceLink';
import { HOVER_PANEL_OPEN_MS } from '../ds/HoverPanel';

const TRAIN: LinkSource & { key: string } = { key: 't', url: 'https://www.rail.example/voyager', title: 'The Voyager', snippet: 'The journey takes 1 hour 30 minutes. Book early.', readAt: '2026-12-01T10:00:00Z' };
const PARK: LinkSource & { key: string } = { key: 'p', url: 'https://park.example/fees', title: 'Fees', snippet: 'Circuit 2 costs 152 soles.', credit: 'Park office, CC BY 4.0' };
const SOURCES = [TRAIN, PARK];

const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const hover = async (el: Element) => {
  const event = createEvent.pointerMove(el, { bubbles: true });
  for (const [key, value] of Object.entries({ pointerType: 'mouse', movementX: 3, movementY: 0, buttons: 0 })) Object.defineProperty(event, key, { value });
  fireEvent(el, event);
  await wait(HOVER_PANEL_OPEN_MS);
  return screen.getByRole('dialog');
};
/** The reader is loaded when it is asked for: let its import and its render land. */
const reader = async (name: RegExp) => {
  await act(async () => { await vi.dynamicImportSettled(); });
  await wait(0);
  return screen.getByRole('dialog', { name });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 60_000);
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  unfurlLink.mockReset().mockResolvedValue({ url: '', description: 'All about trains.' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SourceLink', () => {
  it('is an ordinary link, and its panel says what the page says', async () => {
    render(<p>It takes <SourceLink source={TRAIN}>1 hour 30 minutes</SourceLink> by train.</p>);
    const link = screen.getByRole('link', { name: '1 hour 30 minutes' });
    expect(link).toHaveAttribute('href', TRAIN.url);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('dialog')).toBeNull();
    const panel = await hover(link);
    expect(panel.querySelector('mark')).toHaveTextContent('takes 1 hour 30 minutes');
    expect(unfurlLink).not.toHaveBeenCalled();
  });

  it('marks what the caller says the fact is, not the words around the link', async () => {
    render(<p>By train. <SourceLink source={PARK} fact="152 soles for circuit 2">the fees</SourceLink></p>);
    expect((await hover(screen.getByRole('link', { name: 'the fees' }))).querySelector('mark')).toHaveTextContent('152 soles');
  });

  it('an address that is not a web page is only its words', () => {
    render(<SourceLink source={{ url: 'javascript:alert(1)' }}>a page</SourceLink>);
    expect(screen.getByText('a page')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('Read here opens the page in the reader, and closing it gives focus back to the link', async () => {
    render(<SourceLink source={TRAIN}>the timetable</SourceLink>);
    const link = screen.getByRole('link', { name: 'the timetable' });
    fireEvent.click(within(await hover(link)).getByRole('button', { name: 'Read here' }));
    const open = await reader(/Reader: The Voyager/);
    expect(open).toHaveAttribute('data-url', TRAIN.url);
    expect(open).toHaveAttribute('data-site', 'rail.example');
    fireEvent.click(within(open).getByRole('button', { name: 'Close reader' }));
    expect(screen.queryByRole('dialog', { name: /Reader/ })).toBeNull();
    expect(link).toHaveFocus();
  });
});

describe('SourceMarks', () => {
  it('one source is its site, as a link', () => {
    render(<p data-fact="">152 soles <SourceMarks src={['p']} sources={SOURCES} /></p>);
    expect(screen.getByRole('link', { name: 'park.example' })).toHaveAttribute('href', PARK.url);
  });

  it('several are one mark that lists each with its own words, date and credit', async () => {
    render(<p>1 hour 30 minutes <SourceMarks src={['t', 'p']} sources={SOURCES} /></p>);
    const mark = screen.getByRole('button', { name: '2 sources: rail.example, park.example' });
    const panel = await hover(mark);
    const items = within(panel).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('mark')).toHaveTextContent('1 hour 30 minutes');
    expect(items[0]).toHaveTextContent(/Checked /);
    expect(items[1]).toHaveTextContent('Circuit 2 costs 152 soles.');
    expect(items[1]).toHaveTextContent('Park office, CC BY 4.0');
    expect(within(items[1]).getByRole('link', { name: /Open site/ })).toHaveAttribute('href', PARK.url);
    fireEvent.click(within(items[1]).getByRole('button', { name: /Read here/ }));
    expect(await reader(/Reader: Fees/)).toHaveAttribute('data-url', PARK.url);
  });

  it('two addresses of one page are one source', () => {
    render(<SourceMarks src={['t', 't2']} sources={[...SOURCES, { ...TRAIN, key: 't2', url: 'https://rail.example/voyager/?utm_source=x' }]} />);
    expect(screen.getByRole('link', { name: 'rail.example' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('nothing known, or an address that is no web page, draws nothing', () => {
    const { container } = render(<SourceMarks src={['gone', 'bad']} sources={[...SOURCES, { key: 'bad', url: 'data:text/html,x' }]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

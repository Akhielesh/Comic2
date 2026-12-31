// The sources under an answer: one line with the count and the names, a list with the pages the answer used apart from
// the ones only found, and older answers whose sources carry no words.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatCitation } from '../../apiTypes';

const unfurlLink = vi.hoisted(() => vi.fn());
vi.mock('../../services/chatApi', () => ({ unfurlLink, readArticle: vi.fn() }));
vi.mock('./artifacts/ArticleReader', () => ({
  ArticleReader: ({ item, onClose }: { item: { title: string }; onClose(): void }) => <div role="dialog" aria-label={`Reader: ${item.title}`}><button type="button" onClick={onClose}>Close reader</button></div>
}));

import { SourcesRow } from './SourcesRow';

const RAIL: ChatCitation = { url: 'https://www.rail.example/voyager', title: 'The Voyager', snippet: 'Trains run all year.', publishedAt: '2025-11-03', n: 2 };
const PARK: ChatCitation = { url: 'https://park.example/fees', title: 'Fees', snippet: 'Circuit 2 costs 152 soles.', n: 1 };
const LINKED: ChatCitation = { url: 'https://news.example/trail', title: 'Trail reopens', site: 'The Valley Post' };
const FOUND: ChatCitation = { url: 'https://forum.example/t/1', title: 'Is the bus worth it?' };

const open = () => fireEvent.click(screen.getByRole('button', { name: /sources/ }));

beforeEach(() => vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  unfurlLink.mockReset();
});

describe('the sources of an answer', () => {
  it('is nothing without sources', () => {
    const { container } = render(<><SourcesRow /><SourcesRow citations={[]} /></>);
    expect(container).toBeEmptyDOMElement();
  });

  it('says how many and who in one line, and opens on a press', () => {
    render(<SourcesRow citations={[RAIL, PARK, FOUND]} />);
    const line = screen.getByRole('button', { name: /3 sources/ });
    expect(line).toHaveTextContent('park.example, rail.example, forum.example');
    expect(line).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(line);
    expect(line).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the pages the answer used apart from the ones only found, in the order of their numbers', () => {
    render(<SourcesRow answer="It is [open again](https://news.example/trail?utm_source=x)." citations={[FOUND, LINKED, RAIL, PARK]} />);
    open();
    const titles = (name: string) => within(screen.getByRole('region', { name })).getAllByRole('link').map((a) => a.textContent?.replace(' (opens in a new tab)', ''));
    expect(titles('In the answer')).toEqual(['Fees', 'The Voyager', 'Trail reopens']);
    expect(titles('Also found')).toEqual(['Is the bus worth it?']);
  });

  it('shows who, when, the title and the first words of each, and asks no page for them', () => {
    render(<SourcesRow citations={[RAIL, PARK]} />);
    open();
    const rail = screen.getByRole('link', { name: /The Voyager/ }).closest('li')!;
    expect(rail).toHaveTextContent(/rail\.example · Nov 3/);
    expect(rail).toHaveTextContent('Trains run all year.');
    expect(within(rail).getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.pointerMove(rail);
    expect(unfurlLink).not.toHaveBeenCalled();
  });

  it('opens a page in the reader and gives focus back when it closes', async () => {
    render(<SourcesRow citations={[RAIL, PARK]} />);
    open();
    const read = screen.getByRole('button', { name: 'Read here: Fees' });
    fireEvent.click(read);
    const reader = await screen.findByRole('dialog', { name: 'Reader: Fees' });
    fireEvent.click(within(reader).getByRole('button', { name: 'Close reader' }));
    expect(read).toHaveFocus();
  });

  it('one source is a sentence, not a list to open', () => {
    render(<SourcesRow citations={[PARK]} />);
    expect(screen.getByText(/^Source:/)).toHaveTextContent('Source: Fees, park.example');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('older sources without words, or even a title, still read as who and where', () => {
    render(<SourcesRow citations={[{ url: 'https://old.example/a' }, { url: 'https://older.example/b', title: 'A page' }]} />);
    open();
    expect(screen.getByRole('link', { name: /^old\.example/ })).toHaveAttribute('href', 'https://old.example/a');
    expect(screen.getByRole('link', { name: /^A page/ })).toBeInTheDocument();
  });

  it('a long list shows the first few and the rest on a press', () => {
    const many = Array.from({ length: 12 }, (_, i): ChatCitation => ({ url: `https://s${i}.example/a`, title: `Page ${i}` }));
    render(<SourcesRow citations={many} />);
    open();
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    act(() => screen.getByRole('button', { name: 'Show all 12' }).click());
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
  });
});

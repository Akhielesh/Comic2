// The news card: a front page when it is whole, three real headlines when it is a glance, and the reading room behind
// every headline.
import React from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem, NewsResultsArtifact } from '../../../apiTypes';

const readArticle = vi.hoisted(() => vi.fn());
const glanceArticle = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ readArticle, glanceArticle, peekArticle: () => undefined, findOpenCoverage: async () => [] }));

import { HOVER_PANEL_OPEN_MS } from '../../ds/HoverPanel';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { CardFrameProvider } from './kit/flow';
import { NewsDigest } from './NewsDigest';

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const FERRY: NewsItem = {
  title: 'The night ferry returns',
  url: 'https://port.test/ferry',
  source: 'Port Post',
  publishedAt: ago(2),
  snippet: 'After ten years it sails again.',
  image: 'https://port.test/quay.jpg',
  outlets: 7,
  related: [
    { title: 'Night boat is back after a decade', url: 'https://open.test/boat', source: 'Open Wire', publishedAt: ago(1) },
    { title: 'Harbour cheers first sailing', url: 'https://free.test/sail', source: 'Free Press', publishedAt: ago(3), paywall: true }
  ]
};
const others: NewsItem[] = Array.from({ length: 10 }, (_, i) => ({ title: `Story number ${i + 2}`, url: `https://s.test/${i + 2}`, source: `Outlet ${i + 2}`, publishedAt: ago(i + 3), ...(i === 0 ? { snippet: 'Its first lines.', related: [{ title: 'Another view of story two', url: 'https://t.test/2', source: 'Second Sight' }] } : {}) }));
const DATA: NewsResultsArtifact = { query: '', topic: 'top', items: [FERRY, ...others], credit: { label: 'Google News', url: 'https://news.google.com/' }, asOf: ago(0) };

const show = (data: NewsResultsArtifact = DATA, { compact = false, live, showAll }: { compact?: boolean; live?: Partial<LiveDataApi>; showAll?: () => void } = {}) => {
  let card = <DensityProvider value={compact ? 'compact' : 'detailed'}><NewsDigest data={data} /></DensityProvider>;
  if (showAll) card = <CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, showAll }}>{card}</CardFrameProvider>;
  if (live) card = <LiveDataContext.Provider value={{ canRefresh: true, refreshing: false, refresh: async () => {}, ...live }}>{card}</LiveDataContext.Provider>;
  return render(card);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  glanceArticle.mockReset();
  readArticle.mockReset().mockResolvedValue({ url: '', host: '', blocks: [{ type: 'p', text: 'The page itself.' }], ok: true });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the front page', () => {
  it('leads with a picture, the first lines and how the other outlets put it', () => {
    const { container } = show();
    expect(screen.getByText('Top stories')).toBeInTheDocument();
    expect(container.querySelector('.news-lead img')).toHaveAttribute('src', FERRY.image);
    expect(screen.getByText('After ten years it sails again.')).toBeInTheDocument();
    const outlets = screen.getByRole('region', { name: 'How others put it' });
    expect(within(outlets).getByText('7 outlets on this story')).toBeInTheDocument();
    expect(within(outlets).getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('Night boat is back'), expect.stringContaining('For subscribers')]);
    expect(readArticle).not.toHaveBeenCalled();
  });

  it('opens what belongs to a story in place, and the rest of the list on request', () => {
    show();
    expect(screen.queryByText('Another view of story two')).toBeNull();
    fireEvent.click(button('2 outlets on this'));
    expect(screen.getByText('Another view of story two')).toBeInTheDocument();
    expect(screen.queryByText('Story number 11')).toBeNull();
    fireEvent.click(button('Show 4 more'));
    expect(screen.getByText('Story number 11')).toBeInTheDocument();
  });

  it('a headline opens its story in the reading room, with the next one at its end', async () => {
    show();
    await act(async () => { fireEvent.click(button('Story number 2')); });
    const room = screen.getByRole('dialog', { name: 'Story number 2' });
    expect(within(room).getByText('The page itself.')).toBeInTheDocument();
    expect(within(room).getByRole('button', { name: /Next story/ })).toHaveTextContent('Story number 3');
  });

  it('resting on a headline, or reaching it with the keyboard, shows its first lines and asks nobody', async () => {
    vi.useFakeTimers();
    show();
    const headline = button('Story number 2');
    const move = createEvent.pointerMove(headline, { bubbles: true });
    for (const [key, value] of Object.entries({ pointerType: 'mouse', movementX: 3, movementY: 0, buttons: 0 })) Object.defineProperty(move, key, { value });
    fireEvent(headline, move);
    await act(async () => { await vi.advanceTimersByTimeAsync(HOVER_PANEL_OPEN_MS); });
    const preview = screen.getByRole('dialog', { name: 'First lines: Story number 2' });
    expect(within(preview).getByText('Its first lines.')).toBeInTheDocument();
    expect(within(preview).getByText('Another view of story two')).toBeInTheDocument();
    expect(readArticle).not.toHaveBeenCalled();
  });

  it('a list from earlier says so and can be asked for again', () => {
    const refresh = vi.fn(async () => {});
    show({ ...DATA, stale: true, asOf: new Date(new Date().setHours(9, 5)).toISOString() }, { live: { refresh } });
    expect(screen.getByRole('status')).toHaveTextContent(/The news sources did not answer\. This is the list as of 0?9:05/);
    fireEvent.click(button('Try again'));
    expect(refresh).toHaveBeenCalledWith();
  });

  it('names the service that answered, with its link', () => {
    show({ ...DATA, credit: { label: 'GDELT Project', url: 'https://www.gdeltproject.org/' } });
    expect(screen.getByRole('link', { name: 'GDELT Project' })).toHaveAttribute('href', 'https://www.gdeltproject.org/');
  });

  it('another section is asked for in place, without the old search words', () => {
    const refresh = vi.fn(async () => {});
    show(DATA, { live: { refresh } });
    fireEvent.click(screen.getByRole('radio', { name: /Science/ }));
    expect(refresh).toHaveBeenCalledWith({ topic: 'science', query: undefined });
    cleanup();
    show();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('a lead without a picture or first lines gets them from its own page, once it is on screen', async () => {
    let seen: ((e: Array<{ isIntersecting: boolean }>) => void) | undefined;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: typeof seen) { seen = cb; }
      observe() {}
      disconnect() {}
    });
    glanceArticle.mockResolvedValue({ url: FERRY.url, host: 'port.test', ok: true, lead: { src: 'https://port.test/lead.jpg' }, blocks: [{ type: 'p', text: 'The ferry left the quay at nine sharp with every cabin taken.' }] });
    const { container } = show({ ...DATA, items: [{ ...FERRY, image: undefined, snippet: undefined }, ...others] });
    expect(glanceArticle).not.toHaveBeenCalled();
    await act(async () => seen!([{ isIntersecting: true }]));
    expect(glanceArticle).toHaveBeenCalledExactlyOnceWith(FERRY.url);
    expect(container.querySelector('.news-lead img')).toHaveAttribute('src', 'https://port.test/lead.jpg');
    expect(screen.getByText('The ferry left the quay at nine sharp with every cabin taken.')).toBeInTheDocument();
  });

  it('a picture that does not load leaves no hole', () => {
    const { container } = show();
    fireEvent.error(container.querySelector('.news-lead img')!);
    expect(container.querySelector('.news-lead')).not.toHaveAttribute('data-picture');
    expect(container.querySelector('.news-lead img')).toBeNull();
  });

  it('an empty list says what to do next', () => {
    show({ ...DATA, items: [] }, { live: {} });
    expect(screen.getByText('No stories here right now. Try another section.')).toBeInTheDocument();
  });
});

describe('the glance', () => {
  it('is three whole headlines with who and when, and the way to the rest', () => {
    const showAll = vi.fn();
    show(DATA, { compact: true, showAll });
    const rows = screen.getAllByRole('listitem').filter((li) => li.classList.contains('news-story'));
    expect(rows.map((li) => within(li).getAllByRole('button')[0].textContent)).toEqual(['The night ferry returns', 'Story number 2', 'Story number 3']);
    expect(rows[0]).toHaveTextContent('Port Post');
    expect(rows[0]).toHaveTextContent('2h ago');
    expect(rows[0]).toHaveTextContent('7 outlets');
    fireEvent.click(button('8 more stories'));
    expect(showAll).toHaveBeenCalledTimes(1);
  });

  it('opens a story too', async () => {
    show(DATA, { compact: true });
    await act(async () => { fireEvent.click(button('Story number 3')); });
    expect(screen.getByRole('dialog', { name: 'Story number 3' })).toBeInTheDocument();
  });
});

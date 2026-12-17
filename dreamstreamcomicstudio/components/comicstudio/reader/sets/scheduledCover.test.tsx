// PUB-5 "Out on Friday", the reader's side: the Coming soon page (when, in the reader's zone; a calendar file made on the
// device; one timer that only changes words and never asks the server), a series page with an issue still to come
// ("Arrives …", never where Start leads; hidden when the series says so), the End card's next issue that is not out
// yet, and the next-issue hook. Synthetic comics, fixed clocks.
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../../../../shared/comic/doc';
import { makeSampleDoc } from '../../conversation/testing/fixtures';
import { EndCard } from '../../immersive/EndCard';
import { MAX_TIMER_MS, ScheduledCover, useReleased } from './ScheduledCover';
import { SeriesPage } from './SeriesPage';
import { useNextIssue } from './seriesReader';

const NOW = Date.UTC(2026, 11, 11, 10, 0);
const DAY = 86_400_000;
const SERIES = 'SeriesSlug0000001';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the Coming soon page', () => {
  it('says when in the reader’s zone, offers the calendar, Follow and Share, and flips to Read now at the time without a request', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const onReadNow = vi.fn();
    render(
      <ScheduledCover
        slug="AbCdEfGhIjKlMnOpQ"
        title="Moon Pirates #3"
        description="The far side."
        releaseAt={NOW + 2 * 3_600_000}
        issueOf={{ slug: SERIES, title: 'Moon Pirates', n: 3 }}
        onReadNow={onReadNow}
        tz="America/New_York"
      />
    );
    expect(screen.getByText('Out Friday 11 December, 7:00 am')).toBeInTheDocument();
    expect(screen.getByText(/Coming soon · Issue 3 of Moon Pirates/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add to calendar/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Follow the series/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Read now/ })).toBeNull();
    act(() => vi.advanceTimersByTime(2 * 3_600_000 + 1));
    fireEvent.click(screen.getByRole('button', { name: /Read now/ }));
    expect(onReadNow).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a release past the longest browser timer waits in steps (one timer at a time) and still flips', () => {
    const at = NOW + 40 * DAY;
    const { result } = renderHook(() => useReleased(at));
    expect(result.current).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(MAX_TIMER_MS));
    expect(result.current).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(at - NOW - MAX_TIMER_MS + 1));
    expect(result.current).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps its "in N hours" words current, stops while hidden, and catches up at once on return (never a request)', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const at = NOW + 5 * 3_600_000;
    const setVisibility = (state: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
    };
    try {
      render(<ScheduledCover slug="AbCdEfGhIjKlMnOpQ" title="Moon Pirates #3" releaseAt={at} onReadNow={() => undefined} tz="Europe/London" />);
      expect(screen.getByText('in 5 hours · your time')).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(3 * 3_600_000));
      expect(screen.getByText('in 2 hours · your time')).toBeInTheDocument();
      // The phone sleeps: no timer runs while hidden, and the clock passes the time meanwhile.
      setVisibility('hidden');
      expect(vi.getTimerCount()).toBe(0);
      vi.setSystemTime(at + 3_600_000);
      setVisibility('visible');
      expect(screen.getByRole('button', { name: /Read now/ })).toBeInTheDocument();
      expect(vi.getTimerCount()).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      delete (document as unknown as { visibilityState?: string }).visibilityState;
    }
  });

  it('the calendar file is made on the device (a Blob download), never fetched', () => {
    const created: Blob[] = [];
    const createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:ics'));
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<ScheduledCover slug="AbCdEfGhIjKlMnOpQ" title="Moon Pirates #3" releaseAt={NOW + DAY} onReadNow={() => undefined} tz="Europe/London" />);
    fireEvent.click(screen.getByRole('button', { name: /Add to calendar/ }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(created[0].type).toBe('text/calendar;charset=utf-8');
  });
});

const seriesDoc = (showUpcoming?: false) =>
  ({
    ...createEmptyDoc('pub-set', 'Moon Pirates', 1),
    series: {
      kind: 'series',
      count: 3,
      ...(showUpcoming === false ? { showUpcoming: false } : {}),
      members: [
        { slug: 'IssueOneSlug00001', n: 1, title: 'Lift off', pageCount: 6 },
        { slug: 'IssueTwoSlug00002', n: 2, title: 'Dark side', pageCount: 6, releaseAt: NOW + 7 * DAY }
      ]
    }
  }) as unknown as ComicDoc;

describe('a series page with an issue still to come', () => {
  it('lists it as arriving on its day, starts with the issue that is out, and hides it when the series says so', () => {
    render(<SeriesPage doc={seriesDoc()} urls={null} slug={SERIES} embed />);
    expect(screen.getByText('Arrives Fri 18 Dec')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Start with Issue 1/ })).toHaveAttribute('href', '/c/IssueOneSlug00001');
    expect(screen.getByText(/Series · 1 issue/)).toBeInTheDocument();
    cleanup();
    render(<SeriesPage doc={seriesDoc(false)} urls={null} slug={SERIES} embed />);
    expect(screen.queryByText(/Arrives/)).toBeNull();
    expect(screen.queryByText('Dark side')).toBeNull();
  });
});

describe('the next issue, not out yet', () => {
  it('the hook marks it with its time and the series page; the End card says when, offers the calendar, and leads to the series', async () => {
    const issue = { ...createEmptyDoc('pub-1', 'One', 1), issueOf: { slug: SERIES, title: 'Moon Pirates', n: 1, count: 2 } } as ComicDoc;
    const load = vi.fn(async () => ({ doc: seriesDoc(), urls: {} }) as never);
    const { result } = renderHook(() => useNextIssue(issue, true, load as never));
    await act(async () => undefined);
    expect(result.current).toMatchObject({ href: '/c/IssueTwoSlug00002', label: 'Issue 2', availableAt: NOW + 7 * DAY, seriesHref: `/c/${SERIES}` });

    render(
      <EndCard doc={makeSampleDoc()} endCard={{ nextIssue: result.current! }} active={false} chapters={[]} onReadAgain={() => undefined} dense={false} />
    );
    const primary = document.querySelector('[data-primary]')!;
    expect(primary).toHaveTextContent('See the series');
    expect(primary).toHaveAttribute('href', `/c/${SERIES}`);
    expect(screen.getByText(/Issue 2 · Out Fri 18 Dec/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add to calendar/ })).toBeInTheDocument();
  });

  it('once it is out the End card is the usual "Next"', () => {
    render(
      <EndCard
        doc={makeSampleDoc()}
        endCard={{ nextIssue: { href: '/c/IssueTwoSlug00002', label: 'Issue 2', title: 'Dark side', availableAt: NOW - 1, seriesHref: `/c/${SERIES}` } }}
        active={false}
        chapters={[]}
        onReadAgain={() => undefined}
        dense={false}
      />
    );
    expect(document.querySelector('[data-primary]')).toHaveAttribute('href', '/c/IssueTwoSlug00002');
    expect(screen.queryByRole('button', { name: /Add to calendar/ })).toBeNull();
  });
});

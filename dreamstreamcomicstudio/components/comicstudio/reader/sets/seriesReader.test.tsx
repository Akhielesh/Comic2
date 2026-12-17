// The reader's side of a series (PUB-2): "Next: Issue 3" is read once the reader nears the end, and read again next time
// when that read was cut short (turned back, offline); the public series page keeps the public pages' way home, the
// Library and Report. Synthetic slugs and docs only.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { createEmptyDoc, type ComicDoc } from '../../../../shared/comic/doc';
import { useNextIssue } from './seriesReader';
import { SeriesPage } from './SeriesPage';

afterEach(cleanup);

const SERIES = 'SeriesSlug0000001';
const issue = { ...createEmptyDoc('pub-2', 'Two', 1), issueOf: { slug: SERIES, title: 'Moon Pirates', n: 2, count: 3 } } as ComicDoc;
const payload = {
  doc: { series: { kind: 'series', members: [{ slug: 'IssueThree0000003', n: 3, title: 'The far side', pageCount: 6 }] } },
  urls: {}
};

describe('useNextIssue', () => {
  it('reads the series page once near the end; a read cut short is tried again on the next approach', async () => {
    const calls: AbortSignal[] = [];
    let fail = true;
    const load = vi.fn(async (_slug: string, opts: { signal?: AbortSignal }) => {
      calls.push(opts.signal!);
      if (fail) throw new Error('offline');
      return payload as never;
    });
    const { result, rerender } = renderHook(({ near }) => useNextIssue(issue, near, load as never), { initialProps: { near: false } });
    expect(load).not.toHaveBeenCalled();
    rerender({ near: true });
    await act(async () => undefined);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current).toBeUndefined();
    // Turned back and came to the end again: read again (no timer anywhere).
    fail = false;
    rerender({ near: false });
    rerender({ near: true });
    await act(async () => undefined);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ href: '/c/IssueThree0000003', label: 'Issue 3', title: 'The far side' });
    // Once read, never again.
    rerender({ near: false });
    rerender({ near: true });
    await act(async () => undefined);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('an aborted read (the reader turned back while it loaded) does not count as read', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    const load = vi.fn(
      (_slug: string, opts: { signal?: AbortSignal }) =>
        new Promise((res, rej) => {
          resolve = res;
          opts.signal?.addEventListener('abort', () => rej(new Error('aborted')));
        })
    );
    const { result, rerender } = renderHook(({ near }) => useNextIssue(issue, near, load as never), { initialProps: { near: true } });
    rerender({ near: false });
    await act(async () => undefined);
    rerender({ near: true });
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => resolve(payload));
    expect(result.current?.label).toBe('Issue 3');
  });
});

describe('SeriesPage chrome', () => {
  const series = { ...createEmptyDoc('pub-set', 'Moon Pirates', 1), series: { kind: 'series', count: 0, members: [] } } as unknown as ComicDoc;
  it('has a way home, the Library and Report; an embed shows none of them', () => {
    const { unmount } = render(<SeriesPage doc={series} urls={null} slug={SERIES} canReport />);
    const header = screen.getByTestId('series-page-header');
    expect(header.querySelector('a[href="/"]')).not.toBeNull();
    expect(header.querySelector('a[href="/?view=gallery"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Report this series' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Made with Comic Studio' })).toBeInTheDocument();
    unmount();
    render(<SeriesPage doc={series} urls={null} slug={SERIES} embed canReport />);
    expect(screen.queryByTestId('series-page-header')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Report this series' })).toBeNull();
  });
});

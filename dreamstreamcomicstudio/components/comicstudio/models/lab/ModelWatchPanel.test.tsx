// Admin · New and retiring image models: what is known, what a person must check, and no button that turns anything on.
import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelWatch } from '../../../../shared/comic/modelCatalog';

const fetchWatch = vi.fn<() => Promise<ModelWatch>>();
vi.mock('./labApi', async (orig) => ({ ...(await orig<typeof import('./labApi')>()), fetchModelWatch: () => fetchWatch() }));
const { ModelWatchPanel } = await import('./ModelWatchPanel');
const { asModelWatch } = await import('./labApi');

const WATCH: ModelWatch = {
  models: [
    { id: 'google/gemini-2.5-flash-image', name: 'Nano Banana', status: 'retiring', known: ['Google shuts it down on March 15, 2027.', 'Only comics already drawn with it'], check: ['Replacement: Nano Banana 3'] },
    { id: 'maker/new-image', name: 'Maker: New Image', status: 'new', listedOn: '2026-12-20', known: ['Sizes 1K, 2K'], check: ['Price for each size', 'One test page'] }
  ],
  alsoListed: ['Maker: Old'],
  read: true,
  fetchedAt: '2026-12-28T10:00:00Z',
  stale: false,
  datesCheckedOn: '2026-12-28'
};
const show = async (version = 1) => {
  const view = render(<ModelWatchPanel version={version} />);
  await act(async () => undefined);
  return view;
};
beforeEach(() => fetchWatch.mockReset().mockResolvedValue(WATCH));

describe('ModelWatchPanel', () => {
  it('lists New and Retiring with what is known, what to check and when each source was read', async () => {
    const { container } = await show();
    const rows = within(screen.getByRole('list', { name: 'New and retiring image models' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Retiring');
    expect(rows[0]).toHaveTextContent('Google shuts it down on March 15, 2027 · Only comics already drawn with it');
    expect(rows[1]).toHaveTextContent('Newsince December 20, 2026');
    expect(rows[1]).toHaveTextContent('To check: Price for each size · One test page');
    expect(container).toHaveTextContent('OpenRouter’s list read December 28, 2026.');
    expect(container.querySelector('button, input, a')).toBeNull();
    expect(container.textContent).not.toContain('$');
  });

  it('asks once, again only on Refresh, and never on a timer', async () => {
    vi.useFakeTimers();
    try {
      const view = render(<ModelWatchPanel version={1} />);
      await act(async () => void vi.advanceTimersByTime(24 * 3_600_000));
      expect(fetchWatch).toHaveBeenCalledTimes(1);
      view.rerender(<ModelWatchPanel version={2} />);
      await act(async () => undefined);
      expect(fetchWatch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when the list could not be read or loaded', async () => {
    fetchWatch.mockResolvedValueOnce({ ...WATCH, read: false, alsoListed: [] });
    const first = await show();
    expect(first.container).toHaveTextContent('OpenRouter’s list could not be read, so new models may be missing.');
    first.unmount();
    fetchWatch.mockRejectedValueOnce(new Error('offline'));
    const second = await show();
    expect(second.container.querySelector('[aria-live="polite"]')).toHaveTextContent('The list could not be loaded. Refresh to try again.');
  });

  it('a malformed answer is refused, and a malformed row is dropped', () => {
    expect(asModelWatch({ models: [] })).toBeUndefined();
    expect(asModelWatch({ ...WATCH, models: [...WATCH.models, { id: 'x', name: 'x', status: 'enabled' }, 7] })?.models).toHaveLength(2);
  });
});

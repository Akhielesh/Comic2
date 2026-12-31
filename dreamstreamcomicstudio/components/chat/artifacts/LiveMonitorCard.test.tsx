/**
 * The /loop live monitor keeps the backend sleepable (CLAUDE.md): it never calls /api on a timer. Hours of fake time
 * on a visible tab read nothing; it reads on Refresh, and on a return (focus, visibility, scrolling into view) once its
 * snapshot is older than the cadence, only while it is on screen. A failed read keeps the last snapshot and says so.
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact, LiveMonitorArtifact } from '../../../apiTypes';
import { installInViewObserver } from '../../ds/ds.testkit';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn() }));
vi.mock('../../../services/chatApi', () => api);

import { LiveMonitorCard, cadenceLabel, watchedName } from './LiveMonitorCard';
import { DensityProvider } from './kit';

const NOW = Date.parse('2026-11-26T12:00:00Z');
const quote = (price: number): ChatArtifact => ({ type: 'stock_quote', data: { symbol: 'TEST', price } });
const monitor = (over: Partial<LiveMonitorArtifact> = {}): LiveMonitorArtifact => ({
  label: 'TEST monitor',
  tool: 'get_stock',
  args: { symbol: 'TEST' },
  intervalSec: 300,
  artifact: quote(1),
  asOf: new Date(NOW).toISOString(),
  ...over
});
const embedded = (a: ChatArtifact) => <div data-testid="embedded">price {String((a.data as { price: number }).price)}</div>;

let visibility: DocumentVisibilityState = 'visible';
const focus = async () => {
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
};
const flush = () => act(async () => {});

beforeEach(() => {
  visibility = 'visible';
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  api.refreshArtifact.mockReset().mockImplementation(async () => ({ artifacts: [quote(2)], asOf: new Date(Date.now()).toISOString() }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('LiveMonitorCard: sleepable', () => {
  it('a visible monitor left open for hours calls nothing on a clock', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<LiveMonitorCard data={monitor()} renderEmbedded={embedded} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    });
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    // The label still keeps up (the only clock is visual).
    expect(screen.getByText('Updated 6h ago')).toBeInTheDocument();
  });

  it('shows "Updated … · Refresh", and Refresh reads once and shows the new snapshot', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<LiveMonitorCard data={monitor()} renderEmbedded={embedded} />);
    expect(screen.getByText('Updated just now')).toBeInTheDocument();
    expect(screen.getByText(/Refreshes when you come back to it after 5 min/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh TEST monitor' }));
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    expect(api.refreshArtifact).toHaveBeenCalledWith('get_stock', { symbol: 'TEST' });
    expect(screen.getByTestId('embedded')).toHaveTextContent('price 2');
  });

  it('a return reads only once the snapshot is older than the cadence', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<LiveMonitorCard data={monitor()} renderEmbedded={embedded} />);
    vi.setSystemTime(NOW + 4 * 60_000);
    await focus();
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    vi.setSystemTime(NOW + 5 * 60_000);
    await focus();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    // Fresh again: the next return reads nothing.
    await focus();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
  });

  it('an old monitor reads when it first comes on screen, and never while off screen', async () => {
    const io = installInViewObserver();
    render(<LiveMonitorCard data={monitor({ asOf: new Date(NOW - 24 * 60 * 60_000).toISOString() })} renderEmbedded={embedded} />);
    const card = screen.getByTestId('live-monitor');
    await focus();
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    act(() => io.report(card, false));
    await focus();
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    act(() => io.report(card, true));
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
  });

  it('a failed read keeps the last snapshot, says how old it is and offers Try again', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    api.refreshArtifact.mockRejectedValueOnce(new Error('upstream down'));
    render(<LiveMonitorCard data={monitor()} renderEmbedded={embedded} />);
    vi.setSystemTime(NOW + 40 * 60_000);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh TEST monitor' }));
    await flush();
    expect(screen.getByTestId('embedded')).toHaveTextContent('price 1');
    // The age is on screen, not only in a title a phone cannot reach, and the screen reader hears it once.
    expect(screen.getByText('Couldn’t refresh · from 40m ago')).toBeInTheDocument();
    expect(screen.getByText('Couldn’t refresh. Showing the snapshot read 40m ago.')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(screen.getByText('Couldn’t refresh · from 45m ago')).toBeInTheDocument();
    expect(screen.getByText('Couldn’t refresh. Showing the snapshot read 40m ago.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again: TEST monitor' }));
    await flush();
    expect(screen.getByTestId('embedded')).toHaveTextContent('price 2');
    expect(screen.getByText('Updated just now')).toBeInTheDocument();
  });

  it('a compact monitor keeps the age beside a failed read', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    api.refreshArtifact.mockRejectedValueOnce(new Error('upstream down'));
    render(
      <DensityProvider value="compact">
        <LiveMonitorCard data={monitor()} renderEmbedded={embedded} />
      </DensityProvider>
    );
    vi.setSystemTime(NOW + 40 * 60_000);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh TEST monitor' }));
    await flush();
    expect(screen.getByText('Couldn’t refresh · 40m ago')).toBeInTheDocument();
  });

  it('a failed first snapshot says so, not that an old one is showing', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    api.refreshArtifact.mockRejectedValueOnce(new Error('upstream down'));
    const { container } = render(<LiveMonitorCard data={monitor({ artifact: undefined, asOf: undefined })} renderEmbedded={embedded} />);
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    await flush();
    expect(screen.getByText('There was no answer yet.')).toBeInTheDocument();
    expect(screen.getByText('Nothing came back yet. Try again, or come back to it later.')).toBeInTheDocument();
    // Nothing is on its way any more, and it does not look as if it were.
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again: TEST monitor' }));
    await flush();
    expect(api.refreshArtifact).toHaveBeenLastCalledWith('get_stock', { symbol: 'TEST' }, { asked: true });
    expect(screen.getByTestId('embedded')).toBeInTheDocument();
  });

  it('a monitor whose source keeps failing asks again only once per cadence, however often you come back', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    api.refreshArtifact.mockRejectedValue(new Error('upstream down'));
    render(<LiveMonitorCard data={monitor({ asOf: new Date(NOW - 10 * 60_000).toISOString() })} renderEmbedded={embedded} />);
    await focus();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i += 1) {
      vi.setSystemTime(Date.now() + 60_000);
      await focus();
    }
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 60_000);
    await focus();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(2);
    // Try again is never held back.
    fireEvent.click(screen.getByRole('button', { name: 'Try again: TEST monitor' }));
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(3);
  });

  it('with no snapshot it loads once on screen; the Gallery demo (refreshOnReturn off) reads only on Refresh', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const { unmount } = render(<LiveMonitorCard data={monitor({ artifact: undefined, asOf: undefined })} renderEmbedded={embedded} />);
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    unmount();
    api.refreshArtifact.mockClear();
    render(<LiveMonitorCard data={monitor({ asOf: '2026-06-10T14:30:00Z' })} renderEmbedded={embedded} refreshOnReturn={false} />);
    await focus();
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    expect(screen.getByText(/Refreshes when you tap Refresh/)).toBeInTheDocument();
  });

  it('Refresh is the ds Button: a keyboard user keeps focus on it while it reads', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    let finish: (value: { artifacts: ChatArtifact[]; asOf: string }) => void = () => {};
    api.refreshArtifact.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<LiveMonitorCard data={monitor()} renderEmbedded={embedded} />);
    const button = screen.getByRole('button', { name: 'Refresh TEST monitor' });
    expect(button).toHaveAttribute('data-slot', 'button');
    button.focus();
    fireEvent.click(button);
    await flush();
    expect(screen.getByText('Updating…')).toBeInTheDocument();
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(button);
    // A second press while it reads is ignored.
    fireEvent.click(button);
    await flush();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ artifacts: [quote(3)], asOf: new Date(Date.now()).toISOString() }); });
    expect(screen.getByTestId('embedded')).toHaveTextContent('price 3');
    expect(document.activeElement).toBe(button);
  });

  it('has a name in plain words when it was given none', () => {
    expect(watchedName('get_weather', { location: 'Bergen, Norway' })).toBe('Weather: Bergen, Norway');
    expect(watchedName('get_stock', {})).toBe('Stock price');
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<LiveMonitorCard data={monitor({ label: undefined })} renderEmbedded={embedded} />);
    expect(screen.getByRole('button', { name: 'Refresh Stock price: TEST' })).toBeInTheDocument();
  });

  it('marks what holds the card inside, so a board takes its frame off within the frame of the tile', () => {
    render(<LiveMonitorCard data={monitor()} renderEmbedded={(a) => <div data-surface="">{embedded(a)}</div>} />);
    const holder = screen.getByTestId('embedded').closest('[data-surface]')!.parentElement!;
    expect(holder).toHaveAttribute('data-holds-card');
    // The rule that takes it off is in the style sheet of the tile and goes by this name.
    expect(readFileSync('components/chat/board/boardTile.css', 'utf8')).toContain('.board-bare-card [data-holds-card] > [data-surface]');
  });

  it('cadence words', () => {
    expect([30, 90, 300, 3600].map(cadenceLabel)).toEqual(['30 sec', '90 sec', '5 min', '1 hr']);
  });
});

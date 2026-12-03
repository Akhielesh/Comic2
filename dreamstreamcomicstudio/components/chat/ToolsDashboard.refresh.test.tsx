/**
 * Settings → Tools keeps the backend sleepable (CLAUDE.md): provider usage loads on mount, on Refresh, and when the
 * admin comes back (focus, visibility) to a reading older than 30 s — never on a clock, so an open settings tab asks for
 * nothing. A failed read keeps the last good reading and says so.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../hooks/useIsAdmin', () => ({ useIsAdmin: () => true }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'operator-1' } }) }));
vi.mock('../../services/accountProviderUsage', () => ({ ownerBearer: async () => 'Bearer operator-test' }));

import { ToolsDashboard } from './ToolsDashboard';

const NOW = Date.parse('2026-11-26T12:00:00Z');
const row = (todayCalls: number) => ({
  provider: 'synthetic-source', todayCalls, todayErrors: 0, blockedToday: 0, lastMinute: 0, perMin: 60, perDay: 1000,
  dayUsedPct: 1, health: 'ok'
});
let fetchMock: ReturnType<typeof vi.fn>;
const usageReads = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/usage/providers')).length;
const flush = () => act(async () => {});
const focus = async () => {
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal('IntersectionObserver', undefined);
  let calls = 0;
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ providers: [row(++calls * 10)] }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('ToolsDashboard: provider usage without a timer', () => {
  it('loads once on mount and then nothing for hours while the dashboard stays open', async () => {
    render(<ToolsDashboard />);
    await flush();
    expect(usageReads()).toBe(1);
    expect(screen.getByText(/10 \/ 1,000 today/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    });
    expect(usageReads()).toBe(1);
    expect(screen.getByText('Updated 6h ago')).toBeInTheDocument();
  });

  it('a return reads again only once the reading is older than 30 s; Refresh reads at once', async () => {
    render(<ToolsDashboard />);
    await flush();
    vi.setSystemTime(NOW + 20_000);
    await focus();
    expect(usageReads()).toBe(1);
    vi.setSystemTime(NOW + 30_000);
    await focus();
    await flush();
    expect(usageReads()).toBe(2);
    expect(screen.getByText(/20 \/ 1,000 today/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh provider usage' }));
    await flush();
    expect(usageReads()).toBe(3);
  });

  it('a failed read keeps the last good reading and says so', async () => {
    render(<ToolsDashboard />);
    await flush();
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
    vi.setSystemTime(NOW + 2 * 60_000);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh provider usage' }));
    await flush();
    expect(screen.getByText(/10 \/ 1,000 today/)).toBeInTheDocument();
    expect(screen.getByText('Couldn’t refresh · showing the reading from 2m ago')).not.toHaveAttribute('role');
    // The live region was there from the start; only its words change, so a screen reader speaks them.
    expect(screen.getByTestId('usage-announcer')).toHaveTextContent(
      'Couldn’t refresh provider usage. Showing the reading from 2m ago.'
    );
    // The label keeps ageing; the announcement keeps the words it was given, so it is not spoken again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3 * 60_000);
    });
    expect(screen.getByText('Couldn’t refresh · showing the reading from 5m ago')).toBeInTheDocument();
    expect(screen.getByTestId('usage-announcer')).toHaveTextContent(
      'Couldn’t refresh provider usage. Showing the reading from 2m ago.'
    );
  });

  it('a read that keeps failing is asked again on a return only once the 30 s window has passed', async () => {
    render(<ToolsDashboard />);
    await flush();
    fetchMock.mockImplementation(async () => new Response('{}', { status: 503 }));
    vi.setSystemTime(NOW + 2 * 60_000);
    await focus();
    await flush();
    expect(usageReads()).toBe(2);
    vi.setSystemTime(NOW + 2 * 60_000 + 20_000);
    await focus();
    await flush();
    expect(usageReads()).toBe(2);
    vi.setSystemTime(NOW + 2 * 60_000 + 30_000);
    await focus();
    await flush();
    expect(usageReads()).toBe(3);
  });

  it('a failed first read (a backend still starting) says so and offers Refresh', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('{"error":"backend_starting"}', { status: 503 }));
    render(<ToolsDashboard />);
    // Mounted empty before the read, so the failure is a change a screen reader announces.
    expect(screen.getByTestId('usage-announcer')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByTestId('usage-announcer')).toBeEmptyDOMElement();
    await flush();
    expect(usageReads()).toBe(1);
    expect(screen.getByTestId('usage-announcer')).toHaveTextContent(/^Couldn’t load provider usage\./);
    expect(screen.getByText(/Couldn’t load provider usage\. The backend/, { selector: 'p:not([data-testid])' })).not.toHaveAttribute('role');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh provider usage' }));
    await flush();
    expect(usageReads()).toBe(2);
    expect(screen.getByText(/10 \/ 1,000 today/)).toBeInTheDocument();
    expect(screen.queryByText(/Couldn’t load provider usage/)).not.toBeInTheDocument();
    expect(screen.getByTestId('usage-announcer')).toBeEmptyDOMElement();
  });
});

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fetchAccountAccess, type AccountAccess } from '@/services/studioAccessApi';

const access: AccountAccess = {
  account: { id: 'u1', email: 'a@x.dev', name: 'Alice', username: 'alice_1', since: null, plan: 'pro', admin: false },
  confined: true,
  studios: [
    { id: 'comic_studio', label: 'Comic Studio', tagline: 'Write, draw and publish comics with AI', status: 'locked', detail: 'Not part of your account yet', href: '/?view=dashboard', action: { label: 'Ask an admin for access', href: 'mailto:x' } },
    { id: 'stream_studio', label: 'Stream Studio', tagline: 'Go live from your browser', status: 'open', detail: 'Unlocked', href: '/live' },
    { id: 'baby_monitor', label: 'Baby monitor & family calls', tagline: 'A private nursery camera', status: 'open', detail: '2 nurseries', href: '/live#/monitor' },
  ],
};

const listeners = vi.hoisted(() => new Set<() => void>());
vi.mock('@/services/studioAccessApi', () => ({
  fetchAccountAccess: vi.fn(async () => access),
  onAccountAccessChange: (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));
vi.mock('../account', () => ({ useAccount: () => ({ status: 'member', userId: 'u1' }) }));

import { StudiosCard } from './StudiosCard';

describe('StudiosCard', () => {
  it('shows each studio with what you have there, and the one step for the locked ones', async () => {
    render(<StudiosCard />);
    await waitFor(() => expect(screen.getByText('Your studios')).toBeTruthy());
    expect(screen.getByText(/pro plan/)).toBeTruthy();
    expect(screen.getByText('2 nurseries')).toBeTruthy();
    expect(screen.getAllByText('Yours')).toHaveLength(2);
    expect(screen.getByText('Locked')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask an admin for access' })).toBeTruthy();
    expect(screen.getByText('An admin set which studios this account can use.')).toBeTruthy();
  });

  it('a studio wears its own mark; the baby monitor, no studio, has a line icon in a tile', async () => {
    const { container } = render(<StudiosCard />);
    await waitFor(() => expect(screen.getByText('Your studios')).toBeTruthy());
    const rows = [...container.querySelectorAll('.studio-row')];
    expect(rows.map((r) => r.querySelector('svg')?.getAttribute('data-mark') ?? null)).toEqual(['comic', 'stream', null]);
    expect(rows.map((r) => !!r.querySelector('.studio-ic'))).toEqual([false, false, true]);
  });

  it('re-reads after the account changes (e.g. a rename in Settings)', async () => {
    render(<StudiosCard />);
    await waitFor(() => expect(screen.getByText('Your studios')).toBeTruthy());
    const before = vi.mocked(fetchAccountAccess).mock.calls.length;
    act(() => listeners.forEach((l) => l()));
    await waitFor(() => expect(vi.mocked(fetchAccountAccess).mock.calls.length).toBe(before + 1));
    expect(screen.getByText('Your studios')).toBeTruthy();
  });
});

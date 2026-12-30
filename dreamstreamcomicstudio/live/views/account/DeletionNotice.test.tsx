// Stream Studio's notice for an account in its 30 days before deletion. Synthetic data only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const account = vi.hoisted(() => ({ value: { status: 'member', userId: 'u1' } as { status: string; userId?: string } }));
vi.mock('../../account', () => ({ useAccount: () => account.value }));
const api = vi.hoisted(() => ({ status: vi.fn(), keep: vi.fn() }));
vi.mock('@/services/accountDeletion', () => ({ fetchDeletionStatus: api.status, keepAccount: api.keep }));

import { DeletionNotice } from './DeletionNotice';

const SCHEDULED = { available: true, state: 'scheduled', requestedAt: '2026-12-10T12:00:00.000Z', purgeAfter: '2027-01-09T12:00:00.000Z' };
const push = vi.fn();

beforeEach(() => {
  account.value = { status: 'member', userId: 'u1' };
  api.status.mockReset();
  api.keep.mockReset();
  push.mockReset();
});
afterEach(cleanup);

describe('DeletionNotice', () => {
  it('shows nothing for an account that is not being deleted, and asks nothing for somebody signed out', async () => {
    api.status.mockResolvedValue({ available: true, state: 'none' });
    const { container, unmount } = render(<DeletionNotice push={push} />);
    await waitFor(() => expect(api.status).toHaveBeenCalledWith('u1', { fresh: true }));
    expect(container).toBeEmptyDOMElement();
    unmount();
    api.status.mockClear();
    account.value = { status: 'signed_out' };
    render(<DeletionNotice push={push} />);
    expect(api.status).not.toHaveBeenCalled();
  });

  it('names the day and keeps the account on request', async () => {
    api.status.mockResolvedValue(SCHEDULED);
    api.keep.mockResolvedValue({ available: true, state: 'none', planEnding: true });
    render(<DeletionNotice push={push} />);
    expect(await screen.findByRole('region', { name: 'Your account is set to be deleted on January 9, 2027' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    });
    expect(api.keep).toHaveBeenCalledWith('u1');
    expect(screen.queryByRole('region')).toBeNull();
    expect(push.mock.calls[0][0]).toMatch(/Your plan is still set to end/);
  });

  it('a failed Keep says so and leaves the choice; one that comes too late says that', async () => {
    api.status.mockResolvedValue(SCHEDULED);
    api.keep.mockRejectedValueOnce(new Error('offline'));
    render(<DeletionNotice push={push} />);
    const keep = await screen.findByRole('button', { name: 'Keep my account' });
    await act(async () => {
      fireEvent.click(keep);
    });
    expect(screen.getByRole('alert').textContent).toMatch(/still set to be deleted/);
    api.keep.mockRejectedValueOnce(Object.assign(new Error('late'), { status: 409 }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    });
    expect(await screen.findByRole('region', { name: 'Your account is being deleted' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keep my account' })).toBeNull();
  });

  it('a failed read is tried again at the next return to the tab, and an answered one is not', async () => {
    api.status.mockResolvedValueOnce(null);
    const { container } = render(<DeletionNotice push={push} />);
    await waitFor(() => expect(api.status).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
    api.status.mockResolvedValue(SCHEDULED);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await screen.findByRole('region')).toBeTruthy();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(api.status).toHaveBeenCalledTimes(2);
  });
});

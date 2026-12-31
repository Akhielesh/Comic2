// @vitest-environment jsdom
// Settings › Delete my account and the welcome-back screen (docs/features/account-deletion.md). Synthetic data only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ user: { id: 'acct-1', email: 'ada@example.test' } as { id: string; email: string } | null, signOutAll: vi.fn() }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: auth.user, signOutAll: auth.signOutAll }) }));

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/apiClient')>()),
  get: api.get,
  post: api.post
}));

import { ApiError } from '../../services/apiClient';
import { __resetDeletionStatusForTests, fetchDeletionStatus } from '../../services/accountDeletion';
import { DeleteAccountDialog, DeleteAccountRow } from './DeleteAccount';
import AccountDeletionGate from './AccountDeletionGate';
import { APP_SIGNED_OUT_KEY, signedOutInApp } from '../../services/appHost';

const SCHEDULED = { available: true, state: 'scheduled', requestedAt: '2026-12-10T12:00:00.000Z', purgeAfter: '2027-01-09T12:00:00.000Z' };

beforeEach(() => {
  __resetDeletionStatusForTests();
  window.localStorage.removeItem(APP_SIGNED_OUT_KEY);
  auth.user = { id: 'acct-1', email: 'ada@example.test' };
  auth.signOutAll.mockReset().mockResolvedValue(undefined);
  api.get.mockReset();
  api.post.mockReset();
});
afterEach(cleanup);

describe('Delete my account row', () => {
  it('is hidden until the server can delete accounts', async () => {
    api.get.mockResolvedValue({ available: false, state: 'none' });
    const { container } = render(<DeleteAccountRow />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/account/deletion', { expectedAccountId: 'acct-1' }));
    expect(container).toBeEmptyDOMElement();
  });

  it('is hidden when the status cannot be read (no error banner)', async () => {
    api.get.mockRejectedValue(new Error('offline'));
    const { container } = render(<DeleteAccountRow />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a quiet row that opens the sheet', async () => {
    api.get.mockImplementation(async (path: string) => (path.startsWith('/api/comic/caps') ? { caps: {} } : { available: true, state: 'none' }));
    render(<DeleteAccountRow />);
    const open = await screen.findByRole('button', { name: /Delete my account/ });
    fireEvent.click(open);
    expect(await screen.findByRole('dialog', { name: 'Delete your account?' })).toBeTruthy();
  });
});

describe('the sheet', () => {
  const DETAILS = { available: true, state: 'none', details: { paidPlan: true, nurseries: 0 } };
  const openSheet = async (props: Partial<React.ComponentProps<typeof DeleteAccountDialog>> = {}) => {
    api.get.mockResolvedValue(DETAILS);
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();
    render(<DeleteAccountDialog open onOpenChange={onOpenChange} onDeleted={onDeleted} young={false} {...props} />);
    await screen.findByLabelText('Type DELETE to confirm');
    return { onOpenChange, onDeleted };
  };

  it('says it is checking, with no Delete to press, until it knows whose words to use and what this account loses', async () => {
    let caps: (value: unknown) => void = () => undefined;
    let details: (value: unknown) => void = () => undefined;
    api.get.mockImplementation((path: string) => new Promise((resolve) => (path.startsWith('/api/comic/caps') ? (caps = resolve) : (details = resolve))));
    render(<DeleteAccountDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    expect(screen.getByRole('status').textContent).toBe('Checking what this would change for you…');
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await act(async () => details({ ...DETAILS, details: { paidPlan: false, nurseries: 0, classicPublic: 1 } }));
    // The details are here, the words are not chosen yet: a young creator never reads the other ones first.
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
    expect(dialog.textContent).not.toMatch(/removes everything/);
    await act(async () => caps({ caps: { youngCreator: true } }));
    expect(screen.getByText('Ask a grown-up before you do this.')).toBeTruthy();
    expect(screen.getByText(/Your old comic that anyone could read stays private/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeTruthy();
  });

  it.each(['/api/account/deletion', '/api/comic/caps'])('offers Try again, never Delete, when %s can’t be read', async (failing) => {
    let down = true;
    api.get.mockImplementation(async (path: string) => {
      if (down && path.startsWith(failing)) throw new ApiError('Unavailable', 503);
      return path.startsWith('/api/comic/caps') ? { caps: {} } : DETAILS;
    });
    const onOpenChange = vi.fn();
    render(<DeleteAccountDialog open onOpenChange={onOpenChange} />);
    const again = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('status').textContent).toMatch(/couldn’t check what this would change for you/);
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
    expect(screen.queryByLabelText('Type DELETE to confirm')).toBeNull();
    down = false;
    fireEvent.click(again);
    expect(await screen.findByRole('button', { name: 'Delete my account' })).toBeTruthy();
    expect(screen.getByText(/stops renewing today/)).toBeTruthy();
  });

  it('an account without Comic Studio can still delete itself', async () => {
    api.get.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/comic/caps')) throw new ApiError('Not part of your account', 403);
      return DETAILS;
    });
    render(<DeleteAccountDialog open onOpenChange={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Delete my account' })).toBeTruthy();
    expect(screen.queryByText(/Ask a grown-up/)).toBeNull();
  });

  it('starts at the title, not in the field that asks for the word', async () => {
    await openSheet();
    expect(document.activeElement).not.toBe(screen.getByLabelText('Type DELETE to confirm'));
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('tells the truth before asking, with no money in it', async () => {
    await openSheet();
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    expect(dialog.textContent).toMatch(/Every comic, drawing, photo and upload/);
    expect(dialog.textContent).toMatch(/signed out everywhere/);
    expect(dialog.textContent).toMatch(/in every studio/);
    expect(dialog.textContent).toMatch(/To cancel, sign back in within 30 days and choose Keep my account/);
    expect(dialog.textContent).toMatch(/what the law or payments require/);
    expect(await screen.findByText(/stops renewing today/)).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/\$|cents/);
  });

  it('says first when classic comics will stay private even if the account is kept', async () => {
    api.get.mockResolvedValue({ available: true, state: 'none', details: { paidPlan: false, nurseries: 0, classicPublic: 1 } });
    render(<DeleteAccountDialog open onOpenChange={vi.fn()} young={false} />);
    expect(await screen.findByText(/Your classic comic that anyone with the link can read becomes private for good/)).toBeTruthy();
    expect(screen.getByText(/safety records that no longer name you/)).toBeTruthy();
  });

  it('young creators are asked to fetch a grown-up first', async () => {
    await openSheet({ young: true });
    const dialog = await screen.findByRole('dialog', { name: /Delete your account/ });
    expect(await screen.findByText('Ask a grown-up before you do this.')).toBeTruthy();
    expect(screen.getByText(/All your comics, drawings and photos/)).toBeTruthy();
    // The first thing read, and the first thing a screen reader says with the title: the dialog's description.
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toBe('Ask a grown-up before you do this.');
    const text = dialog.textContent ?? '';
    expect(text.indexOf('Ask a grown-up')).toBeGreaterThan(-1);
    expect(text.indexOf('Ask a grown-up')).toBeLessThan(text.indexOf('You’ll be signed out'));
  });

  it('everyone else hears what happens at once with the title', async () => {
    await openSheet();
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toMatch(/signed out everywhere/);
    expect(dialog.textContent).not.toMatch(/Ask a grown-up/);
  });

  it('takes the word typed in full width (an IME in full-width mode) and sends it as typed', async () => {
    await openSheet();
    const button = await screen.findByRole('button', { name: 'Delete my account' });
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'ＤＥＬＥＴＥ' } });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    api.post.mockResolvedValue(SCHEDULED);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(api.post).toHaveBeenCalledWith('/api/account/deletion', { confirm: 'ＤＥＬＥＴＥ' }, { expectedAccountId: 'acct-1' });
  });

  it('needs the typed word, then deletes, signs out everywhere and hands back', async () => {
    const { onOpenChange, onDeleted } = await openSheet();
    const button = await screen.findByRole('button', { name: 'Delete my account' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'delet' } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'delete' } });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    api.post.mockResolvedValue(SCHEDULED);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(api.post).toHaveBeenCalledWith('/api/account/deletion', { confirm: 'delete' }, { expectedAccountId: 'acct-1' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(auth.signOutAll).toHaveBeenCalledTimes(1);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it('takes what this browser holds of the account, and says first that it cannot come back', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    auth.user = { id, email: 'ada@example.test' };
    window.localStorage.setItem(`dreamstream_chat_memory:${id}`, 'mine');
    window.localStorage.setItem('ds.theme.v1', 'dark');
    openSheet();
    expect((await screen.findByText(/saved only in this browser go now and can’t come back, even if you keep your account/)).closest('[role="dialog"]')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'delete' } });
    api.post.mockResolvedValue(SCHEDULED);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    });
    await waitFor(() => expect(window.localStorage.getItem(`dreamstream_chat_memory:${id}`)).toBeNull());
    await waitFor(() => expect(window.localStorage.getItem('ds.eraseAccount.v1')).toBeNull());
    expect(window.localStorage.getItem('ds.theme.v1')).toBe('dark');
  });

  it('says plainly when the account was not deleted, and stays open', async () => {
    const { onDeleted } = await openSheet();
    fireEvent.change(await screen.findByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } });
    const failure = new ApiError('Your account wasn’t deleted: we couldn’t reach it. Try again shortly.', 503);
    failure.code = 'UNAVAILABLE';
    api.post.mockRejectedValue(failure);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    });
    expect((await screen.findByRole('alert')).textContent).toMatch(/wasn’t deleted/);
    expect(auth.signOutAll).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('welcome back during the 30 days', () => {
  it('shows nothing for an account that is not being deleted', async () => {
    api.get.mockResolvedValue({ available: true, state: 'none' });
    const { container } = render(<AccountDeletionGate />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('names the date and keeps the account on request', async () => {
    api.get.mockResolvedValue(SCHEDULED);
    api.post.mockResolvedValue({ available: true, state: 'none' });
    const onKept = vi.fn();
    render(<AccountDeletionGate onKept={onKept} />);
    expect(await screen.findByRole('dialog', { name: 'Your account is set to be deleted on January 9, 2027' })).toBeTruthy();
    // Esc does not dismiss the choice.
    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    });
    expect(api.post).toHaveBeenCalledWith('/api/account/deletion/cancel', {}, { expectedAccountId: 'acct-1' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(auth.signOutAll).not.toHaveBeenCalled();
    // The comics on screen were read while they were hidden: the app reads them again.
    expect(onKept).toHaveBeenCalledTimes(1);
  });

  it('reads the status fresh at each sign-in: an account deleted elsewhere while this page had it cached still gets the choice', async () => {
    // This page read 'none' earlier (before the account was deleted in another tab, the iOS app or another device) …
    api.get.mockResolvedValueOnce({ available: true, state: 'none' });
    expect(await fetchDeletionStatus('acct-1')).toEqual({ available: true, state: 'none' });
    // … and the person signs back in here: App mounts the gate afresh, and the server now says scheduled.
    api.get.mockResolvedValue(SCHEDULED);
    render(<AccountDeletionGate />);
    expect(await screen.findByRole('dialog', { name: 'Your account is set to be deleted on January 9, 2027' })).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('a failed read is still owed: the choice appears at the next return to the tab, never on a timer', async () => {
    // A sleeping backend, a 429 or a dropped connection at sign-in: nothing shows, and no banner …
    api.get.mockRejectedValueOnce(new ApiError('Too many requests', 429));
    const { container } = render(<AccountDeletionGate view="dashboard" />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).toBeNull();
    // … and the person comes back to the tab (or the app): the read runs again and the choice is there.
    api.get.mockResolvedValue(SCHEDULED);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await screen.findByRole('dialog', { name: 'Your account is set to be deleted on January 9, 2027' })).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
    // Answered: later returns, focus and moves read nothing more.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('a failed read is tried again on focus, on the connection coming back, and on a move to another view', async () => {
    api.get.mockRejectedValue(new Error('offline'));
    const { rerender } = render(<AccountDeletionGate view="dashboard" />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(3));
    // The person moves on in the app (Settings, the studio): the read runs again and this time it answers.
    api.get.mockResolvedValue(SCHEDULED);
    rerender(<AccountDeletionGate view="settings" />);
    expect(await screen.findByRole('dialog', { name: 'Your account is set to be deleted on January 9, 2027' })).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(4);
    // The same view again changes nothing.
    rerender(<AccountDeletionGate view="settings" />);
    expect(api.get).toHaveBeenCalledTimes(4);
  });

  it('one read at a time: a return while the first read is still out does not send a second', async () => {
    let answer: (value: unknown) => void = () => undefined;
    api.get.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(<AccountDeletionGate view="dashboard" />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(api.get).toHaveBeenCalledTimes(1);
    await act(async () => answer(SCHEDULED));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('says when a classic comic stays private after Keep my account', async () => {
    render(<AccountDeletionGate initialStatus={{ ...SCHEDULED, keptPrivate: 1 } as never} />);
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Your classic comic that anyone with the link could read stays private/);
  });

  it('continues deleting by signing out again, and clears this browser again', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    auth.user = { id, email: 'ada@example.test' };
    window.localStorage.setItem(`dreamstream_chat_memory:${id}`, 'mine');
    render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
    expect(screen.getByRole('dialog').textContent).toMatch(/clears what is saved only in this browser/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue deleting' }));
    });
    expect(auth.signOutAll).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
    await waitFor(() => expect(window.localStorage.getItem(`dreamstream_chat_memory:${id}`)).toBeNull());
    // Outside the iOS app nothing else is written.
    expect(signedOutInApp()).toBe(false);
  });

  it('inside the iOS app, Continue deleting keeps the web view signed out instead of asking the app to sign back in', async () => {
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage: vi.fn() } } };
    try {
      render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue deleting' }));
      });
      expect(auth.signOutAll).toHaveBeenCalledTimes(1);
      expect(signedOutInApp()).toBe(true);
    } finally {
      delete (window as unknown as { webkit?: unknown }).webkit;
    }
  });

  it('inside an app that owns the account, Continue deleting opens its Account sheet instead; if it cannot, it signs out here', async () => {
    const { resetAppBridgeForTests, startAppBridge } = await import('../../services/appBridge');
    const install = (account: string) => {
      const sent: string[] = [];
      const postMessage = (m: { id: string; type: string }) => {
        sent.push(m.type);
        if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 2, actions: ['app.context', 'nav.account'] });
        if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', embedded: true });
        return Promise.resolve({ v: 1, id: m.id, status: account });
      };
      (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
      return sent;
    };
    try {
      resetAppBridgeForTests();
      let sent = install('success');
      await act(async () => {
        await startAppBridge();
      });
      const first = render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue deleting' }));
      });
      expect(sent.filter((t) => t === 'nav.account')).toHaveLength(1);
      expect(auth.signOutAll).not.toHaveBeenCalled();
      // The choice stays on screen until the app's sheet has done its work; Keep my account still works here.
      expect(screen.getByRole('button', { name: 'Keep my account' })).toBeEnabled();
      first.unmount();

      resetAppBridgeForTests();
      sent = install('unavailable');
      await act(async () => {
        await startAppBridge();
      });
      render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue deleting' }));
      });
      expect(sent.filter((t) => t === 'nav.account')).toHaveLength(1);
      expect(auth.signOutAll).toHaveBeenCalledTimes(1);
      expect(signedOutInApp()).toBe(true);
    } finally {
      delete (window as unknown as { webkit?: unknown }).webkit;
      resetAppBridgeForTests();
    }
  });

  it('while the app’s Account sheet opens the button says so, never "Signing out…" (nothing signs out)', async () => {
    const { resetAppBridgeForTests, startAppBridge } = await import('../../services/appBridge');
    let answer: (status: string) => void = () => undefined;
    const postMessage = (m: { id: string; type: string }) => {
      if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 2, actions: ['app.context', 'nav.account'] });
      if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', embedded: true });
      return new Promise((resolve) => (answer = (status) => resolve({ v: 1, id: m.id, status })));
    };
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
    try {
      resetAppBridgeForTests();
      await act(async () => {
        await startAppBridge();
      });
      render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue deleting' }));
      });
      expect(screen.getByRole('button', { name: 'Opening your account…' })).toBeDisabled();
      expect(screen.queryByText('Signing out…')).toBeNull();
      await act(async () => {
        answer('success');
      });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Continue deleting' })).toBeEnabled());
      expect(auth.signOutAll).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { webkit?: unknown }).webkit;
      resetAppBridgeForTests();
    }
  });

  it('says when it is too late, and only offers Sign out', async () => {
    api.post.mockRejectedValue(Object.assign(new ApiError('already being deleted', 409), { code: 'PURGING' }));
    render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    });
    expect(await screen.findByRole('dialog', { name: 'Your account is being deleted' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keep my account' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('a failed Keep says so and leaves the choice', async () => {
    api.post.mockRejectedValue(new Error('offline'));
    render(<AccountDeletionGate initialStatus={SCHEDULED as never} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    });
    expect((await screen.findByRole('alert')).textContent).toMatch(/still set to be deleted/);
    expect(screen.getByRole('button', { name: 'Keep my account' })).toBeTruthy();
  });
});

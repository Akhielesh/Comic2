// @vitest-environment jsdom
// Connecting Google Drive from Stream Studio: the consent window comes back with a grant, and this page finishes the
// sign-in with the secret it made for the attempt, also when the window looked closed or the page was reloaded meanwhile.
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./account', () => ({
  accessToken: vi.fn(async () => 'session-token'),
  getAccount: vi.fn(() => ({ status: 'member', userId: 'account-1' })),
}));

import { keepSecret, keptSecrets, newSignInSecret, signInChallenge } from '@/services/signInSecret';
import { getAccount } from './account';
import { connectDrive, getDriveStatus, resetDriveStatus, resumeConsents, useDriveStatus } from './driveUpload';

const GRANT = 'g'.repeat(43);
const CONSENT = 'https://accounts.google.com/o/oauth2/v2/auth';
const makePopup = () => ({ location: { href: '' }, close: vi.fn(), closed: false });
let popup: ReturnType<typeof makePopup>;
let linked: boolean;
let sent: { path: string; body: Record<string, string> | undefined }[];
/** What the server answers to the request that finishes the sign-in. */
let finish: () => { status: number; body: unknown };
let holdStatus: Promise<void> | null;
/** When the server gives Google's address. */
let holdConnect: Promise<void> | null;

const answer = (data: unknown, source: unknown = popup, origin = '') =>
  window.dispatchEvent(new MessageEvent('message', { data, source: source as Window, origin }));
/** The window stands at Google. */
const started = async () => {
  const done = connectDrive({ popup: popup as unknown as Window });
  done.catch(() => undefined);
  await vi.waitFor(() => expect(popup.location.href).toBe(CONSENT));
  return { done };
};

beforeEach(() => {
  sessionStorage.clear();
  resetDriveStatus();
  popup = makePopup();
  linked = false;
  sent = [];
  holdStatus = null;
  holdConnect = null;
  finish = () => ((linked = true), { status: 200, body: { ok: true, connected: ['google_drive_save'] } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url, 'https://x.example').pathname;
    sent.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (path.endsWith('/google_drive_save/connect')) await holdConnect;
    if (path.endsWith('/google_drive_save/connect')) return Response.json({ ok: true, mode: 'redirect', authorizationUrl: CONSENT });
    if (path.endsWith('/oauth/complete')) {
      const { status, body } = finish();
      return Response.json(body, { status });
    }
    const connected = linked;
    await holdStatus;
    return Response.json({ configured: true, connected, expired: false });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const completions = () => sent.filter(({ path }) => path === '/api/connectors/oauth/complete');

describe('connectDrive', () => {
  it('finishes the sign-in with the secret whose challenge the server was given', async () => {
    const { done } = await started();
    answer({ type: 'connector-oauth-result', grant: GRANT }, window, window.location.origin); // not the window it opened
    expect(completions()).toEqual([]);
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await expect(done).resolves.toMatchObject({ connected: true });
    expect(popup.close).toHaveBeenCalled();
    const [{ body }] = completions();
    expect(body!.grant).toBe(GRANT);
    expect(await signInChallenge(body!.secret)).toBe(sent.find(({ path }) => path.endsWith('/connect'))!.body!.browserChallenge);
  });

  it('does not take the word of a check that left before the connection was made', async () => {
    const { done } = await started();
    let release!: () => void;
    holdStatus = new Promise((resolve) => (release = resolve));
    const early = getDriveStatus({ force: true });
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await vi.waitFor(() => expect(linked).toBe(true));
    release();
    expect((await early).connected).toBe(false);
    await expect(done).resolves.toMatchObject({ connected: true });
  });

  it('asks for the status when the answer was lost on its way back', async () => {
    finish = () => ((linked = true), { status: 502, body: null });
    const { done } = await started();
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await expect(done).resolves.toMatchObject({ connected: true });
  });

  it.each([
    [{ status: 200, body: { ok: false, connected: [], error: 'missing_permissions' } }, 'reconnect'],
    [{ status: 410, body: { error: { code: 'invalid_or_expired_state' } } }, 'server'],
  ])('says why it is not connected: %o', async (reply, code) => {
    finish = () => reply;
    const { done } = await started();
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await expect(done).rejects.toMatchObject({ code });
  });

  it('takes the server’s word that Drive is connected, also when the check of the account cannot tell', async () => {
    const { done } = await started();
    vi.mocked(getAccount).mockReturnValueOnce({ status: 'loading' });
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await expect(done).resolves.toEqual({ signedIn: true, available: true, connected: true, expired: false });
    // The next one to ask gets the rest from the server.
    const asked = sent.length;
    await expect(getDriveStatus()).resolves.toMatchObject({ connected: true });
    expect(sent.slice(asked).map(({ path }) => path)).toEqual(['/api/connectors/drive/status']);
  });

  it('notices a window that is closed before the server has given the address, and keeps nothing', async () => {
    let give!: () => void;
    holdConnect = new Promise((resolve) => (give = resolve));
    const done = connectDrive({ popup: popup as unknown as Window });
    done.catch(() => undefined);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await expect(done).rejects.toMatchObject({ code: 'consent_closed' });
    give();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(popup.location.href).toBe('');
    expect(keptSecrets()).toEqual([]);
  });

  it('says why an answer that comes late did not connect Drive', async () => {
    const say = vi.fn();
    resumeConsents(say);
    const { done } = await started();
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await expect(done).rejects.toMatchObject({ code: 'consent_closed' });
    finish = () => ({ status: 200, body: { ok: false, connected: [], error: 'missing_permissions' } });
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await vi.waitFor(() => expect(say).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'reconnect' })));
  });

  it('finishes a sign-in for other Google services that the app started in this tab, and calls it no failure of Drive', async () => {
    const say = vi.fn();
    resumeConsents(say);
    const { done } = await started();
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await expect(done).rejects.toMatchObject({ code: 'consent_closed' });
    const told: { type: string; words?: unknown }[] = [];
    const tabs = new BroadcastChannel('ds.connector-sign-in');
    tabs.onmessage = (e: MessageEvent) => void told.push(e.data);
    finish = () => ({ status: 200, body: { ok: true, connected: ['gmail', 'google_calendar'], error: 'missing_permissions' } });
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await vi.waitFor(() => expect(told.find(({ type }) => type === 'ended')?.words).toEqual({ connected: true, title: 'Google connected' }));
    tabs.close();
    expect(completions()).toHaveLength(1);
    expect(keptSecrets()).toEqual([]);
    expect(say).not.toHaveBeenCalled();
  });

  it('when a copy of this tab finished it and Drive is not connected, says that the other tab knows why', async () => {
    // The Web Locks of a browser in which the copy came first.
    const request = async (_name: string, ...rest: unknown[]) => (rest.at(-1) as (lock: unknown) => unknown)(rest.length > 1 ? null : {});
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    const { done } = await started();
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await expect(done).rejects.toThrow('Another tab has finished this sign-in and says how it went.');
    expect(completions()).toEqual([]);
  });

  it('finishes nothing after a refusal or a closed window', async () => {
    const declined = await started();
    answer({ type: 'connector-oauth-result', error: 'access_denied' });
    await expect(declined.done).rejects.toMatchObject({ code: 'consent_declined' });
    popup = makePopup();
    const closed = await started();
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await expect(closed.done).rejects.toMatchObject({ code: 'consent_closed' });
    expect(completions()).toEqual([]);
  });

  it('finishes with an answer that comes after the window looked closed, and the shared status says so', async () => {
    const { done } = await started();
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await expect(done).rejects.toMatchObject({ code: 'consent_closed' });
    const { result } = renderHook(() => useDriveStatus('account-1'));
    await waitFor(() => expect(result.current?.connected).toBe(false));
    const tabs = new BroadcastChannel('ds.connector-sign-in');
    tabs.postMessage({ type: 'connector-oauth-result', grant: GRANT, attempt: sent.find(({ path }) => path.endsWith('/connect'))!.body!.browserChallenge });
    await waitFor(() => expect(result.current?.connected).toBe(true));
    expect(completions()).toHaveLength(1);
    expect(keptSecrets()).toEqual([]);
    tabs.close();
  });

  it('is over when it is stopped: an answer after that finishes nothing', async () => {
    const stop = new AbortController();
    const done = connectDrive({ popup: popup as unknown as Window, signal: stop.signal });
    done.catch(() => undefined);
    await vi.waitFor(() => expect(keptSecrets()).toHaveLength(1));
    stop.abort();
    await expect(done).rejects.toMatchObject({ code: 'aborted' });
    expect(keptSecrets()).toEqual([]);
    answer({ type: 'connector-oauth-result', grant: GRANT });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(completions()).toEqual([]);
  });
});

// Last, as it loads the modules anew: the ones above were loaded once, with the page.
describe('after a reload', () => {
  it('finishes what this tab had started, once something shows the status', async () => {
    const secret = newSignInSecret();
    keepSecret({ secret, provider: 'google', at: Date.now() });
    vi.resetModules();
    const fresh = await import('./driveUpload');
    const { result } = renderHook(() => fresh.useDriveStatus('account-1'));
    await waitFor(() => expect(result.current?.connected).toBe(false));
    answer({ type: 'connector-oauth-result', grant: GRANT, attempt: await signInChallenge(secret) }, { close: vi.fn() });
    await waitFor(() => expect(result.current?.connected).toBe(true));
    expect(completions().map(({ body }) => body)).toEqual([{ grant: GRANT, secret }]);
  });

  it('says why when the answer its window brings does not connect Drive', async () => {
    const secret = newSignInSecret();
    keepSecret({ secret, provider: 'google', at: Date.now() });
    vi.resetModules();
    const fresh = await import('./driveUpload');
    const say = vi.fn();
    fresh.resumeConsents(say);
    // Also while the code that takes the answer is on its way.
    answer({ type: 'connector-oauth-result', error: 'access_denied', attempt: await signInChallenge(secret) }, { close: vi.fn() });
    await vi.waitFor(() => expect(say).toHaveBeenCalledOnce());
    expect(fresh.driveErrorMessage(say.mock.calls[0][0])).toBe('Google Drive wasn’t connected — permission was declined.');
    expect(completions()).toEqual([]);
  });
});

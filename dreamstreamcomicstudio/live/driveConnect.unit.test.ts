// @vitest-environment jsdom
// Connecting Google Drive from Stream Studio: the consent window comes back with a grant, and this page finishes the
// sign-in with the secret it made for the attempt.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./account', () => ({
  accessToken: vi.fn(async () => 'session-token'),
  getAccount: vi.fn(() => ({ status: 'member', userId: 'account-1' })),
}));

import { signInChallenge } from '@/services/signInSecret';
import { connectDrive, getDriveStatus, resetDriveStatus } from './driveUpload';

const GRANT = 'g'.repeat(43);
const CONSENT = 'https://accounts.google.com/o/oauth2/v2/auth';
const makePopup = () => ({ location: { href: '' }, close: vi.fn(), closed: false });
let popup: ReturnType<typeof makePopup>;
let linked: boolean;
let sent: { path: string; body: Record<string, string> | undefined }[];
/** What the server answers to the request that finishes the sign-in. */
let finish: () => { status: number; body: unknown };
let holdStatus: Promise<void> | null;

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
  resetDriveStatus();
  popup = makePopup();
  linked = false;
  sent = [];
  holdStatus = null;
  finish = () => ((linked = true), { status: 200, body: { ok: true, connected: ['google_drive_save'] } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url, 'https://x.example').pathname;
    sent.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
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
afterEach(() => vi.unstubAllGlobals());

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
});

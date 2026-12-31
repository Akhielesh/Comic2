// The sign-in window: it opens in the click, only that window can finish the attempt and only with this attempt's secret, a
// closed window is noticed when the person comes back (never by polling), and a wrong address is refused. And the way back
// without a window: this page finishes what this tab started.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ completeSignIn: vi.fn() }));
vi.mock('./connectorsApi', () => api);

import { CLOSED_GRACE_MS, NO_ANSWER, finishSignInReturn, onSignInReturned, openSignIn, relaySignInReturn, signInProblem, takeSignInReturn } from './connectorSignIn';
import { signInChallenge } from './signInSecret';

const GRANT = 'g'.repeat(43);
const granted = { type: 'connector-oauth-result', grant: GRANT };

const fakePopup = () => ({ document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false });
type FakePopup = ReturnType<typeof fakePopup>;
const answer = (popup: unknown, data: unknown) => window.dispatchEvent(new MessageEvent('message', { data, source: popup as Window }));

let popup: FakePopup;
beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  api.completeSignIn.mockReset().mockResolvedValue({ ok: true, connected: ['github'] });
  popup = fakePopup();
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('openSignIn', () => {
  it('reserves the window at once, then sends it to the provider', () => {
    const attempt = openSignIn('github');
    expect(window.open).toHaveBeenCalledOnce();
    expect(popup.document.body.textContent).toBe('Opening GitHub…');
    expect(popup.location.href).toBe('');
    attempt.go('https://github.com/login/oauth/authorize?state=s');
    expect(popup.location.href).toBe('https://github.com/login/oauth/authorize?state=s');
    attempt.cancel();
  });

  it.each(['https://github.com.example.test/login', 'https://accounts.google.com/o/oauth2', 'javascript:alert(1)', 'not an address'])('refuses %s for GitHub', async (url) => {
    const attempt = openSignIn('github');
    expect(() => attempt.go(url)).toThrow('Could not open the GitHub sign-in page.');
    expect(popup.location.href).toBe('');
    expect(popup.close).toHaveBeenCalledOnce();
    await expect(attempt.result).resolves.toEqual({ kind: 'cancelled' });
  });

  it('hears only its own window, and closes it', async () => {
    const attempt = openSignIn('github');
    answer(window, granted);
    answer(popup, { type: 'something-else', grant: GRANT });
    expect(popup.close).not.toHaveBeenCalled();
    answer(popup, granted);
    answer(popup, granted);
    await expect(attempt.result).resolves.toEqual({ kind: 'answered', connected: 'github' });
    expect(popup.close).toHaveBeenCalledOnce();
    expect(api.completeSignIn).toHaveBeenCalledOnce();
  });

  it('finishes with a secret of its own, which only its challenge was told of and which is kept nowhere', async () => {
    const [one, two] = [openSignIn('github'), openSignIn('github')];
    const challenge = await one.challenge();
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await two.challenge()).not.toBe(challenge);
    two.cancel();
    answer(popup, granted);
    await one.result;
    const [grant, secret] = api.completeSignIn.mock.calls[0];
    expect(grant).toBe(GRANT);
    expect(await signInChallenge(secret)).toBe(challenge);
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain(secret);
  });

  it('tells what was linked together with what was not, and when the server did not say', async () => {
    const end = async (reply: () => Promise<unknown>) => {
      api.completeSignIn.mockImplementation(reply);
      const attempt = openSignIn('google');
      answer(popup, granted);
      return attempt.result;
    };
    expect(await end(async () => ({ ok: true, connected: ['gmail', 'google_drive'], error: 'missing_permissions' }))).toEqual({ kind: 'answered', connected: 'gmail,google_drive', error: 'missing_permissions' });
    expect(await end(async () => ({ ok: false, connected: [], error: 'callback_failed' }))).toEqual({ kind: 'answered', error: 'callback_failed' });
    expect(await end(async () => Promise.reject(Object.assign(new Error('x'), { status: 410, code: 'invalid_or_expired_state' })))).toEqual({ kind: 'answered', error: 'invalid_or_expired_state' });
    expect(await end(async () => Promise.reject(Object.assign(new Error('x'), { status: 502 })))).toEqual({ kind: 'answered', error: NO_ANSWER });
    expect(await end(async () => Promise.reject(new TypeError('offline')))).toEqual({ kind: 'answered', error: NO_ANSWER });
  });

  it('passes on an error, and never the words of a code nobody knows', async () => {
    const attempt = openSignIn('github');
    answer(popup, { type: 'connector-oauth-result', error: 'access_denied' });
    await expect(attempt.result).resolves.toEqual({ kind: 'answered', error: 'access_denied' });
    expect(api.completeSignIn).not.toHaveBeenCalled();
    expect(signInProblem('access_denied', 'github')).toBe('you cancelled the consent screen');
    expect(signInProblem('missing_permissions', 'google')).toContain('Google didn’t grant');
    expect(signInProblem('missing_permissions')).toContain('The service didn’t grant');
    expect(signInProblem('call_this_number_now', 'github')).toBe('GitHub did not finish the sign-in — please try again');
  });

  it('notices a closed window when the person comes back, after a moment for a late answer', async () => {
    const attempt = openSignIn('github');
    const ended = vi.fn();
    void attempt.result.then(ended);
    window.dispatchEvent(new Event('focus')); // still open: nothing happens
    await vi.advanceTimersByTimeAsync(CLOSED_GRACE_MS);
    expect(ended).not.toHaveBeenCalled();

    popup.closed = true;
    await vi.advanceTimersByTimeAsync(60_000); // nobody came back: not polled
    expect(ended).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(CLOSED_GRACE_MS);
    expect(ended).toHaveBeenCalledWith({ kind: 'closed' });
  });

  it('lets a late answer win over the closed window', async () => {
    const attempt = openSignIn('github');
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    answer(popup, granted);
    await vi.advanceTimersByTimeAsync(CLOSED_GRACE_MS);
    await expect(attempt.result).resolves.toEqual({ kind: 'answered', connected: 'github' });
  });

  it('gives up in the end, sooner for Google than for GitHub', async () => {
    const google = openSignIn('google');
    const github = openSignIn('github');
    const [g, h] = [vi.fn(), vi.fn()];
    void google.result.then(g);
    void github.result.then(h);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(g).toHaveBeenCalledWith({ kind: 'timed_out' });
    expect(h).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(7 * 60_000);
    expect(h).toHaveBeenCalledWith({ kind: 'timed_out' });
  });

  it('says when the browser refused the window, and then takes this page to the provider', async () => {
    vi.mocked(window.open).mockReturnValue(null);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const attempt = openSignIn('github');
    expect(attempt.blocked).toBe(true);
    expect(sessionStorage).toHaveLength(0); // the secret waits in this tab only when this page really leaves
    attempt.go('https://github.com/login/oauth/authorize');
    expect(sessionStorage).toHaveLength(1);
    expect(assign).toHaveBeenCalledWith('https://github.com/login/oauth/authorize');
    await expect(attempt.result).resolves.toEqual({ kind: 'cancelled' });
    vi.unstubAllGlobals();
    openSignIn('github').cancel();
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('coming back in the page itself', () => {
  /** This tab went to GitHub because the window was blocked. Returns the challenge the server was given. */
  const leave = async () => {
    vi.mocked(window.open).mockReturnValue(null);
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
    const attempt = openSignIn('github');
    const challenge = await attempt.challenge();
    attempt.go('https://github.com/login/oauth/authorize');
    vi.unstubAllGlobals();
    return challenge;
  };
  const opener = (value: unknown) => vi.stubGlobal('opener', value);
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('takes the answer out of the address at once, and nothing else', () => {
    window.history.replaceState({ depth: 2 }, '', `/?view=chat#connector_grant=${GRANT}`);
    expect(takeSignInReturn()).toEqual({ grant: GRANT });
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/?view=chat');
    expect(window.history.state).toEqual({ depth: 2 });
    expect(takeSignInReturn()).toBeNull();
    window.history.replaceState(null, '', '/?view=chat#connector_error=access_denied');
    expect(takeSignInReturn()).toEqual({ error: 'access_denied' });
    window.history.replaceState(null, '', '/#elsewhere');
    expect(takeSignInReturn()).toBeNull();
    expect(window.location.hash).toBe('#elsewhere');
  });

  it('finishes what this tab started, once, and tells the page', async () => {
    const challenge = await leave();
    const heard = vi.fn();
    const stop = onSignInReturned(heard);
    expect(await finishSignInReturn({ grant: GRANT }, true)).toEqual({ connected: true, title: 'GitHub connected', message: undefined });
    expect(await signInChallenge(api.completeSignIn.mock.calls[0][1])).toBe(challenge);
    expect(heard).toHaveBeenCalledOnce();
    expect(sessionStorage).toHaveLength(0);
    expect(await finishSignInReturn({ grant: GRANT }, true)).toMatchObject({ connected: false });
    expect(api.completeSignIn).toHaveBeenCalledOnce();
    stop();
  });

  it('sends the person back to where they started when this tab cannot finish it', async () => {
    expect(await finishSignInReturn({ grant: GRANT }, true)).toEqual({ connected: false, title: 'Nothing was connected', message: 'This tab did not start the sign-in. Connect again from where you started.' });
    await leave();
    expect(await finishSignInReturn({ grant: GRANT }, false)).toMatchObject({ connected: false, message: expect.stringContaining('Sign in') });
    await leave();
    expect(await finishSignInReturn({ error: 'access_denied' }, true)).toEqual({ connected: false, title: 'Nothing was connected', message: 'You cancelled the consent screen.' });
    expect(api.completeSignIn).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it('as the sign-in window hands the answer to the page that opened it, at our addresses only', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    opener(null);
    expect(relaySignInReturn({ grant: GRANT }, ['https://a.example'])).toBe(false);
    const postMessage = vi.fn();
    opener({ postMessage });
    expect(relaySignInReturn({ grant: GRANT }, ['https://a.example', 'https://b.example'])).toBe(true);
    expect(postMessage.mock.calls).toEqual([[granted, 'https://a.example'], [granted, 'https://b.example']]);
    expect(close).toHaveBeenCalledOnce();
    // A tab that some other page opened, and that went to the provider itself.
    await leave();
    expect(relaySignInReturn({ grant: GRANT }, ['https://a.example'])).toBe(false);
    expect(close).toHaveBeenCalledOnce();
  });
});

// The sign-in window: it opens in the click, only an answer to this attempt can finish it and only with this attempt's secret,
// a closed window is noticed when the person comes back (never by polling), and a wrong address is refused. And the answers no
// page waits for: the tab went to the provider itself, was reloaded, or is the sign-in window and has to find that tab.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ completeSignIn: vi.fn(), fetchConnections: vi.fn() }));
vi.mock('./connectorsApi', () => api);

import { ANSWER_MS, CLOSED_GRACE_MS, NO_ANSWER, finishSignInReturn, onSignInReturned, openSignIn, receiveSignIns, signInProblem, takeSignInReturn, type SignInWords } from './connectorSignIn';
import { watchSignIns } from './signInReturns';
import { keepSecret, keptSecrets, newSignInSecret, signInChallenge } from './signInSecret';

const GRANT = 'g'.repeat(43);
const granted = { type: 'connector-oauth-result', grant: GRANT };

const fakePopup = () => ({ document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false });
type FakePopup = ReturnType<typeof fakePopup>;
const answer = (popup: unknown, data: unknown) => window.dispatchEvent(new MessageEvent('message', { data, source: popup as Window }));

/** What every tab of this address hears about sign-ins. */
let tabs: BroadcastChannel;
let told: { type: string; attempt?: string; words?: SignInWords; grant?: string }[];
const heard = (type: string, attempt: string) => vi.waitFor(() => expect(told.find((one) => one.type === type && one.attempt === attempt)).toBeTruthy());

let popup: FakePopup;
beforeEach(() => {
  tabs = new BroadcastChannel('ds.connector-sign-in');
  told = [];
  tabs.onmessage = (e: MessageEvent) => void told.push(e.data);
  vi.useFakeTimers();
  sessionStorage.clear();
  api.completeSignIn.mockReset().mockResolvedValue({ ok: true, connected: ['github'] });
  api.fetchConnections.mockReset().mockResolvedValue([]);
  popup = fakePopup();
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
});
afterEach(() => {
  tabs.close();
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

  it('finishes with a secret of its own, which only its challenge was told of and which is kept nowhere after it', async () => {
    const [one, two] = [openSignIn('github'), openSignIn('github')];
    const { browserChallenge: challenge, ...rest } = await one.start();
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(rest).toEqual({});
    expect((await two.start()).browserChallenge).not.toBe(challenge);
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

  it('leaves the window alone when it gives up: what the person finishes in it is for the app', async () => {
    const finish = vi.fn();
    const stop = watchSignIns([], finish, vi.fn());
    const attempt = openSignIn('google');
    attempt.go('https://accounts.google.com/o/oauth2');
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    await expect(attempt.result).resolves.toEqual({ kind: 'timed_out' });
    expect(popup.close).not.toHaveBeenCalled();
    expect(keptSecrets()).toHaveLength(1);
    answer(popup, granted);
    expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT, mine: keptSecrets()[0] });
    expect(popup.close).toHaveBeenCalledOnce();
    stop();
  });

  it('leaves the window alone when its place goes away while it is at the provider, and closes one that never got there', async () => {
    const finish = vi.fn();
    const stop = watchSignIns([], finish, vi.fn());
    const early = openSignIn('google');
    early.leave();
    await expect(early.result).resolves.toEqual({ kind: 'cancelled' });
    expect(popup.close).toHaveBeenCalledOnce();
    popup = fakePopup();
    vi.mocked(window.open).mockReturnValue(popup as unknown as Window);
    const attempt = openSignIn('google');
    attempt.go('https://accounts.google.com/o/oauth2');
    attempt.leave();
    await expect(attempt.result).resolves.toEqual({ kind: 'cancelled' });
    expect(popup.close).not.toHaveBeenCalled();
    answer(popup, granted);
    expect(finish).toHaveBeenCalledOnce();
    stop();
  });

  it('says when the browser refused the window, and then takes this page to the provider', async () => {
    vi.mocked(window.open).mockReturnValue(null);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const attempt = openSignIn('github');
    expect(attempt.blocked).toBe(true);
    expect(await attempt.start()).toEqual({ browserChallenge: expect.any(String), wholePage: true });
    expect(sessionStorage).toHaveLength(0); // the secret waits in this tab only when this page really leaves
    attempt.go('https://github.com/login/oauth/authorize');
    expect(sessionStorage).toHaveLength(1);
    expect(assign).toHaveBeenCalledWith('https://github.com/login/oauth/authorize');
    await expect(attempt.result).resolves.toEqual({ kind: 'cancelled' });
    vi.unstubAllGlobals();
    openSignIn('github').cancel();
    expect(sessionStorage).toHaveLength(0);
  });

  it('keeps the secret in this tab while the window is at the provider, and never hands the window a copy', async () => {
    const attempt = openSignIn('github');
    attempt.go('https://github.com/login/oauth/authorize');
    const [{ secret }] = keptSecrets();
    expect(await signInChallenge(secret)).toBe((await attempt.start()).browserChallenge);
    // A new window starts with a copy of this tab's storage.
    vi.mocked(window.open).mockImplementation(() => (expect(sessionStorage).toHaveLength(0), popup as unknown as Window));
    openSignIn('google').cancel();
    expect(window.open).toHaveBeenCalledTimes(2);
    expect(keptSecrets().map((one) => one.secret)).toEqual([secret]);
    answer(popup, granted);
    await attempt.result;
    expect(sessionStorage).toHaveLength(0);
    openSignIn('google').go('https://accounts.google.com/o/oauth2');
    expect(keptSecrets()).toHaveLength(1);
  });

  it('forgets the secret when it is cancelled', () => {
    const attempt = openSignIn('github');
    attempt.go('https://github.com/login/oauth/authorize');
    attempt.cancel();
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('an answer that does not come from the window itself', () => {
  beforeEach(() => vi.useRealTimers());
  const goTo = async () => {
    const attempt = openSignIn('github');
    const { browserChallenge } = await attempt.start();
    attempt.go('https://github.com/login/oauth/authorize');
    const ended = vi.fn();
    void attempt.result.then(ended);
    return { attempt, name: browserChallenge, ended };
  };
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));

  it('is taken in the name of the attempt, and the other window is told that it was and how it went', async () => {
    const { attempt, name } = await goTo();
    tabs.postMessage({ ...granted, attempt: name });
    await expect(attempt.result).resolves.toEqual({ kind: 'answered', connected: 'github' });
    await heard('taken', name);
    await heard('ended', name);
    expect(told.at(-1)).toEqual({ type: 'ended', attempt: name, words: { connected: true, title: 'GitHub connected', message: undefined } });
    // A window that could not close asks again, and nothing is sent twice.
    told.length = 0;
    tabs.postMessage({ ...granted, attempt: name });
    await heard('ended', name);
    expect(api.completeSignIn).toHaveBeenCalledOnce();
  });

  it('leaves the attempt alone when it belongs to another one or does not say to which', async () => {
    const { attempt, name, ended } = await goTo();
    const other = await signInChallenge(newSignInSecret());
    for (const data of [{ ...granted, attempt: other }, granted, { type: granted.type, error: 'access_denied' }, { type: granted.type, error: 'access_denied', attempt: other }]) {
      tabs.postMessage(data);
      answer(window, data);
    }
    await quiet();
    expect(ended).not.toHaveBeenCalled();
    expect(api.completeSignIn).not.toHaveBeenCalled();
    expect(told).toEqual([]);
    tabs.postMessage({ ...granted, attempt: name });
    await expect(attempt.result).resolves.toMatchObject({ connected: 'github' });
  });

  it('is finished after the window looked closed, and the lists hear of it', async () => {
    const { attempt, name } = await goTo();
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await expect(attempt.result).resolves.toEqual({ kind: 'closed' });
    attempt.cancel(); // what a caller does in the end: too late to stop anything
    const linked = vi.fn();
    const stop = onSignInReturned(linked);
    tabs.postMessage({ ...granted, attempt: name });
    await vi.waitFor(() => expect(linked).toHaveBeenCalledOnce());
    expect(api.completeSignIn).toHaveBeenCalledOnce();
    expect(sessionStorage).toHaveLength(0);
    stop();
  });

  it('is not finished after the person stopped waiting', async () => {
    const { attempt, name } = await goTo();
    attempt.cancel();
    tabs.postMessage({ ...granted, attempt: name });
    await quiet();
    expect(api.completeSignIn).not.toHaveBeenCalled();
    expect(told).toEqual([]);
  });
});

describe('a tab that was copied', () => {
  /** Two tabs with the same attempt hear the same answer. */
  const twice = () => {
    const mine = { secret: newSignInSecret(), provider: 'github' as const, at: Date.now() };
    return Promise.all([finishSignInReturn({ grant: GRANT, mine }, true), finishSignInReturn({ grant: GRANT, mine }, true)]);
  };
  const linked = { id: 'a', connectorId: 'github', status: 'connected', authType: 'user_oauth' };
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.unstubAllGlobals());

  it('finishes in one of the two, which says so; the other one only reads its lists again, after that', async () => {
    /** The Web Locks of the browser, as far as they are used here: who holds which, and until when. */
    const held = new Map<string, Promise<unknown>>();
    const request = async (name: string, ...rest: unknown[]) => {
      const then = rest.at(-1) as (lock: unknown) => unknown;
      if (held.has(name) && rest.length > 1) return then(null);
      while (held.has(name)) await held.get(name);
      const work = Promise.resolve(then({ name }));
      held.set(name, work);
      return work.finally(() => held.delete(name));
    };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    const returned = vi.fn();
    const stop = onSignInReturned(returned);
    const ended = await twice();
    expect(ended.filter(Boolean)).toEqual([{ connected: true, title: 'GitHub connected', message: undefined }]);
    expect(api.completeSignIn).toHaveBeenCalledOnce();
    expect(returned).toHaveBeenCalledTimes(2);
    // Every page of this address can read the names of the locks.
    expect([...held.keys()].join()).toContain('ds.connector-sign-in');
    expect([...held.keys()].join()).not.toContain(api.completeSignIn.mock.calls[0][1]);
    stop();
  });

  it('in a browser without locks, looks at what is connected before it says that nothing was', async () => {
    const expired = Object.assign(new Error('x'), { status: 410, code: 'invalid_or_expired_state' });
    api.completeSignIn.mockResolvedValueOnce({ ok: true, connected: ['github'] }).mockRejectedValue(expired);
    api.fetchConnections.mockResolvedValue([linked, { ...linked, id: 'b', connectorId: 'gmail' }]);
    expect((await twice()).map((words) => words?.title)).toEqual(['GitHub connected', 'GitHub connected']);
    for (const none of [[], [{ ...linked, status: 'expired' }], [{ ...linked, connectorId: 'gmail' }]]) {
      api.fetchConnections.mockResolvedValue(none);
      expect((await twice()).map((words) => words?.title)).toEqual(['Nothing was connected', 'Nothing was connected']);
    }
  });
});

describe('coming back in the page itself', () => {
  /** This tab went to GitHub because the window was blocked. Returns the challenge the server was given. */
  const leave = async () => {
    vi.mocked(window.open).mockReturnValue(null);
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
    const attempt = openSignIn('github');
    const { browserChallenge: challenge } = await attempt.start();
    attempt.go('https://github.com/login/oauth/authorize');
    vi.unstubAllGlobals();
    return challenge;
  };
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
    window.history.replaceState(null, '', `/#connector_grant=${GRANT}&connector_attempt=${'a'.repeat(43)}`);
    expect(takeSignInReturn()).toEqual({ grant: GRANT, attempt: 'a'.repeat(43) });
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
    expect(heard).toHaveBeenCalledExactlyOnceWith({ provider: 'github', linked: true });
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
    const heard = vi.fn();
    const stop = onSignInReturned(heard);
    expect(await finishSignInReturn({ error: 'access_denied' }, true)).toEqual({ connected: false, title: 'Nothing was connected', message: 'You cancelled the consent screen.' });
    // A page that said "you can still finish" hears that it is over.
    expect(heard).toHaveBeenCalledExactlyOnceWith({ provider: 'github', linked: false });
    stop();
    expect(api.completeSignIn).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('receiveSignIns', () => {
  let stop: () => void;
  let finish: ReturnType<typeof vi.fn>;
  let say: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.spyOn>;
  const receive = (origins = ['https://a.example']) => {
    stop = receiveSignIns(origins, finish as never, say as never);
  };
  /** This page has just loaded, and before that its tab started an attempt. */
  const kept = async (over = {}) => {
    const one = { secret: newSignInSecret(), provider: 'github' as const, at: Date.now(), ...over };
    keepSecret(one);
    return { one, name: await signInChallenge(one.secret) };
  };
  const address = (fragment: string) => window.history.replaceState(null, '', `/?view=chat#${fragment}`);
  beforeEach(() => {
    vi.useRealTimers();
    [finish, say] = [vi.fn(), vi.fn()];
    stop = () => undefined;
    close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
  });
  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it.each(['its window', 'another tab'])('after a reload, takes the answer from %s once, and only in the name of its attempt', async (from) => {
    const { one, name } = await kept();
    receive();
    await vi.waitFor(() => expect(told).toContainEqual({ type: 'waiting' }));
    const source = { close: vi.fn() };
    const bring = (data: object) => (from === 'its window' ? answer(source, data) : tabs.postMessage(data));
    bring({ type: granted.type, error: 'access_denied' });
    bring(granted);
    bring({ ...granted, attempt: await signInChallenge(newSignInSecret()) });
    bring({ ...granted, attempt: name });
    bring({ ...granted, attempt: name });
    await heard('taken', name);
    expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT, attempt: name, mine: one });
    expect(source.close).toHaveBeenCalledTimes(from === 'its window' ? 1 : 0);
    expect(await finishSignInReturn(finish.mock.calls[0][0], true)).toMatchObject({ connected: true, title: 'GitHub connected' });
    expect(api.completeSignIn).toHaveBeenCalledExactlyOnceWith(GRANT, one.secret);
    expect(sessionStorage).toHaveLength(0);
    await heard('ended', name);
  });

  it('a tab that went to the provider itself finishes there, whoever opened it', async () => {
    const postMessage = vi.fn();
    vi.stubGlobal('opener', { postMessage });
    const { one, name } = await kept({ whole: true });
    address(`connector_grant=${GRANT}&connector_attempt=${name}`);
    receive();
    await vi.waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT, attempt: name, mine: one }));
    // Also when the provider's answer came too late for the server to know the attempt.
    stop();
    address('connector_error=invalid_or_expired_state');
    receive();
    await vi.waitFor(() => expect(finish).toHaveBeenLastCalledWith({ error: 'invalid_or_expired_state', mine: one }));
    expect(postMessage).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(told).toEqual([]);
  });

  it('as the sign-in window, offers the answer at our own addresses only, and closes when a tab has taken it', async () => {
    const postMessage = vi.fn();
    vi.stubGlobal('opener', { postMessage });
    const name = await signInChallenge(newSignInSecret());
    address(`connector_grant=${GRANT}&connector_attempt=${name}`);
    // React's strict mode sets the app up twice.
    receive(['https://a.example', 'https://b.example']);
    stop();
    receive(['https://a.example', 'https://b.example']);
    const message = { ...granted, attempt: name };
    await vi.waitFor(() => expect(told).toEqual([message]));
    expect(postMessage.mock.calls).toEqual([[message, 'https://a.example'], [message, 'https://b.example']]);
    expect(window.location.hash).toBe('');
    tabs.postMessage({ type: 'taken', attempt: await signInChallenge(newSignInSecret()) });
    tabs.postMessage({ type: 'taken', attempt: name });
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    // Still open: the browser did not let it close.
    const words = { connected: true, title: 'GitHub connected' };
    tabs.postMessage({ type: 'ended', attempt: name, words });
    await vi.waitFor(() => expect(say).toHaveBeenCalledExactlyOnceWith(words));
    expect(finish).not.toHaveBeenCalled();
  });

  it('when no tab takes it, says so after a moment, still offers it to one that comes back, and stays open then', async () => {
    const name = await signInChallenge(newSignInSecret());
    address(`connector_grant=${GRANT}&connector_attempt=${name}`);
    receive();
    await vi.waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT, attempt: name }), { timeout: ANSWER_MS + 1000 });
    expect(await finishSignInReturn(finish.mock.calls[0][0], true)).toEqual({ connected: false, title: 'Nothing was connected', message: 'This tab did not start the sign-in. Connect again from where you started.' });
    expect(close).not.toHaveBeenCalled();
    told.length = 0;
    tabs.postMessage({ type: 'waiting' });
    await vi.waitFor(() => expect(told).toEqual([{ ...granted, attempt: name }]));
    tabs.postMessage({ type: 'taken', attempt: name });
    // The person may be working in this window by now: it says how the sign-in ended and is left alone.
    const words = { connected: true, title: 'GitHub connected' };
    tabs.postMessage({ type: 'ended', attempt: name, words });
    await vi.waitFor(() => expect(say).toHaveBeenCalledExactlyOnceWith(words));
    expect(close).not.toHaveBeenCalled();
  });

  it('forgets the secrets of attempts that have run out as soon as a page loads', async () => {
    const old = { secret: newSignInSecret(), provider: 'github', at: Date.now() - 26 * 60_000 };
    const { one } = await kept();
    sessionStorage.setItem('ds.connectorSignIn', JSON.stringify([old, one]));
    receive();
    expect(JSON.parse(sessionStorage.getItem('ds.connectorSignIn') || '[]')).toEqual([one]);
  });
});

// The little that every page has of account sign-ins: it loads the sign-in code only when there is something for it to do,
// loses no answer while that is on its way, and says so when it does not come.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ loaded: vi.fn(), completeSignIn: vi.fn() }));
// Only the sign-in code asks for this one.
vi.mock('./connectorsApi', () => (api.loaded(), { completeSignIn: api.completeSignIn, fetchConnections: vi.fn() }));

import { broughtBack, broughtIsKnown, finishReturn, passOn, watchSignIns } from './signInReturns';
import { keepSecret, newSignInSecret, signInChallenge } from './signInSecret';

const GRANT = 'g'.repeat(43);
const ORIGINS = ['https://a.example'];
const [finish, say] = [vi.fn(), vi.fn()];
let stop = () => undefined as void;
beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/?view=chat');
  finish.mockReset();
});
afterEach(() => {
  stop();
  broughtIsKnown();
  vi.doUnmock('./connectorSignIn');
});

describe('watchSignIns', () => {
  it('loads nothing when no sign-in is under way, and still passes on an answer that comes late', async () => {
    stop = watchSignIns(ORIGINS, finish, say);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.loaded).not.toHaveBeenCalled();
    expect(passOn({ grant: GRANT })).toBe(true);
    expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT });
    stop();
    expect(passOn({ grant: GRANT })).toBe(false);
  });

  it('when the code does not come, asks once more and then hands the answer on, to say that nothing was connected', async () => {
    const asked = vi.fn();
    vi.doMock('./connectorSignIn', () => {
      asked();
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    window.history.replaceState(null, '', `/?view=chat#connector_grant=${GRANT}`);
    stop = watchSignIns(ORIGINS, finish, say);
    await vi.waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT }), { timeout: 4000 });
    expect(asked).toHaveBeenCalledTimes(2);
    await expect(finishReturn({ grant: GRANT }, true)).resolves.toEqual({
      connected: false,
      title: 'Nothing was connected',
      message: 'A part of DreamStream did not load. Connect again in a moment.'
    });
  });

  it('takes the answer out of the address before anything is loaded, and keeps it when the app is set up twice', async () => {
    window.history.replaceState(null, '', `/?view=chat#connector_grant=${GRANT}`);
    stop = watchSignIns(ORIGINS, finish, say);
    expect(window.location.hash).toBe('');
    stop();
    stop = watchSignIns(ORIGINS, finish, say);
    expect(broughtBack()).toEqual({ grant: GRANT });
    await vi.dynamicImportSettled();
  });

  /** The page loads itself again: everything it held in memory is gone. */
  const reload = () => (vi.resetModules(), import('./signInReturns'));
  /** This tab went to GitHub itself and came back with the answer, but the code did not come before the page loaded itself again. */
  const backTooEarly = async () => {
    const asked = vi.fn();
    vi.doMock('./connectorSignIn', () => (asked(), new Promise(() => undefined)));
    keepSecret({ secret: newSignInSecret(), provider: 'github', at: Date.now(), whole: true });
    window.history.replaceState(null, '', `/?view=chat#connector_grant=${GRANT}`);
    const before = await reload();
    before.watchSignIns(ORIGINS, finish, say);
    expect(window.location.hash).toBe('');
    await vi.waitFor(() => expect(asked).toHaveBeenCalled()); // the old page has the stand-in, so it can go
    vi.doUnmock('./connectorSignIn');
    return reload();
  };

  it('keeps the answer over a reload of the page until it is finished, once', async () => {
    api.completeSignIn.mockReset().mockResolvedValue({ ok: true, connected: ['github'] });
    const page = await backTooEarly();
    stop = page.watchSignIns(ORIGINS, finish, say);
    await vi.waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT, mine: expect.objectContaining({ whole: true }) }));
    stop();
    // Also when it goes once more before the person is known.
    const again = await reload();
    stop = again.watchSignIns(ORIGINS, finish, say);
    await vi.waitFor(() => expect(finish).toHaveBeenCalledTimes(2));
    expect(window.location.hash).toBe('');
    let kept: number | undefined;
    api.completeSignIn.mockImplementation(async () => ((kept = sessionStorage.length), { ok: true, connected: ['github'] }));
    await expect(again.finishReturn(finish.mock.calls[1][0], true)).resolves.toMatchObject({ connected: true, title: 'GitHub connected' });
    expect(kept).toBe(0); // nothing is left to send twice from the moment it is sent
    stop();
    const after = await reload();
    expect(after.broughtBack()).toBeNull();
    stop = after.watchSignIns(ORIGINS, finish, say);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(finish).toHaveBeenCalledTimes(2);
    expect(api.completeSignIn).toHaveBeenCalledOnce();
  });

  it('keeps an answer no longer than the server does', async () => {
    const page = await backTooEarly();
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 5 * 60_000);
    expect(page.broughtBack()).toBeNull();
    clock.mockReturnValue(now);
    expect(page.broughtBack()).toBeNull();
    clock.mockRestore();
  });

  it('loses no answer that comes while the code is on its way', async () => {
    const mine = { secret: newSignInSecret(), provider: 'github' as const, at: Date.now() };
    keepSecret(mine);
    const attempt = await signInChallenge(mine.secret);
    stop = watchSignIns(ORIGINS, finish, say);
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', grant: GRANT, attempt } }));
    await vi.waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith({ grant: GRANT, attempt, mine }));
  });
});

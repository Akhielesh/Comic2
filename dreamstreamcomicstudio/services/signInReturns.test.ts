// The little that every page has of account sign-ins: it loads the sign-in code only when there is something for it to do,
// loses no answer while that is on its way, and says so when it does not come.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ loaded: vi.fn() }));
// Only the sign-in code asks for this one.
vi.mock('./connectorsApi', () => (api.loaded(), { completeSignIn: vi.fn(), fetchConnections: vi.fn() }));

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

  it('takes the answer out of the address before anything is loaded, and keeps it when the app is set up twice', () => {
    window.history.replaceState(null, '', `/?view=chat#connector_grant=${GRANT}`);
    stop = watchSignIns(ORIGINS, finish, say);
    expect(window.location.hash).toBe('');
    stop();
    stop = watchSignIns(ORIGINS, finish, say);
    expect(broughtBack()).toEqual({ grant: GRANT });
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

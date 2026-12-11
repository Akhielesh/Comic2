// @vitest-environment jsdom
// Sign in with Apple's first-load checks (services/appleSignInStatus.ts): the status probe, and the cheap "may be
// coming back" test that decides whether the sign-in card loads Apple's flow at all. It must never say no when
// pendingAppleSignIn would say yes, so a return is never missed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./clientConfig', () => ({ buildApiUrl: (p: string) => p }));
vi.mock('./supabase', () => ({ supabase: { auth: { verifyOtp: vi.fn() } } }));
vi.mock('./memberReferrals', () => ({ getSignupReferralCode: () => null }));
import { APPLE_ATTEMPT_KEY, appleSignInAvailable, appleSignInMayBeReturning } from './appleSignInStatus';
import { pendingAppleSignIn } from './appleSignIn';

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, '', '/?view=auth');
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('Apple sign-in first-load checks', () => {
  it('says no on an ordinary visit, and pendingAppleSignIn agrees', () => {
    expect(appleSignInMayBeReturning()).toBe(false);
    expect(pendingAppleSignIn()).toBeNull();
    window.history.replaceState({}, '', '/?view=auth#google_finish=' + 'g'.repeat(43));
    expect(appleSignInMayBeReturning()).toBe(false);
    expect(pendingAppleSignIn()).toBeNull();
  });

  it("says yes when Apple's return is in the address, finished or not", () => {
    window.history.replaceState({}, '', '/?view=auth#apple_finish=' + 'g'.repeat(43));
    expect(appleSignInMayBeReturning()).toBe(true);
    window.history.replaceState({}, '', '/?view=auth#apple_error=cancelled');
    expect(appleSignInMayBeReturning()).toBe(true);
    window.history.replaceState({}, '', '/?view=auth#apple_finish');
    expect(appleSignInMayBeReturning()).toBe(true);
  });

  it('says yes when the tab kept an attempt (a reload on the profile step)', () => {
    sessionStorage.setItem(APPLE_ATTEMPT_KEY, '{}');
    expect(appleSignInMayBeReturning()).toBe(true);
  });

  it('asks the backend whether Apple is configured, and treats any failure as no', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ enabled: true }))
      .mockResolvedValueOnce(Response.json({ enabled: false }))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetcher);
    const signal = new AbortController().signal;
    expect(await appleSignInAvailable(signal)).toBe(true);
    expect(await appleSignInAvailable(signal)).toBe(false);
    expect(await appleSignInAvailable(signal)).toBe(false);
    expect(fetcher.mock.calls[0][0]).toBe('/api/auth/apple/status');
  });
});

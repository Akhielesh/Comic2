// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const verifyOtp = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { auth: { verifyOtp } } }));
vi.mock('./clientConfig', () => ({ buildApiUrl: (p: string) => p }));
vi.mock('./memberReferrals', () => ({ getSignupReferralCode: () => 'a'.repeat(32) }));
import { appleSignInAvailable, cancelAppleSignIn, completeAppleSignIn, pendingAppleSignIn, startAppleSignIn } from './appleSignIn';
import { pendingGoogleSignIn } from './googleSignIn';

beforeEach(() => {
  sessionStorage.clear();
  verifyOtp.mockReset().mockResolvedValue({ error: null });
  vi.stubGlobal('crypto', webcrypto);
  window.history.replaceState({}, '', '/?view=auth');
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function startThenReturn(fetcher: ReturnType<typeof vi.fn>) {
  fetcher.mockResolvedValueOnce(Response.json({ authorizationUrl: 'https://appleid.apple.com/auth/authorize?state=test' }));
  await startAppleSignIn('voice', 'captcha');
  expect(fetcher.mock.calls[0][0]).toBe('/api/auth/apple/start');
  const req = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(req).toMatchObject({ captchaToken: 'captcha', browserChallenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
  expect(req).not.toHaveProperty('browserSecret');
  window.history.replaceState({}, '', '/?view=auth#apple_finish=' + 'g'.repeat(43));
  expect(pendingAppleSignIn()).toBe('ready');
  expect(location.hash).toBe('');
}

describe('Apple login', () => {
  it('registers a new relay-address account after the profile and returns to the original voice workspace', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await startThenReturn(fetcher);
    fetcher.mockResolvedValueOnce(Response.json({ needsProfile: true, firstName: 'Ada', lastName: 'Lovelace', email: 'x1y2@privaterelay.appleid.com', privateEmail: true }));
    expect(await completeAppleSignIn()).toEqual({ needsProfile: true, firstName: 'Ada', lastName: 'Lovelace', email: 'x1y2@privaterelay.appleid.com', privateEmail: true });
    const profile = { firstName: 'Ada', lastName: 'Lovelace', username: 'ada', dob: '2000-01-01', acceptedTerms: true };
    fetcher.mockResolvedValueOnce(Response.json({ message: 'Choose another username.', grant: 'r'.repeat(43) }, { status: 422 }));
    await expect(completeAppleSignIn(profile)).rejects.toThrow('Choose another username');
    fetcher.mockResolvedValueOnce(Response.json({ tokenHash: 'one-time-hash' }));
    expect(await completeAppleSignIn({ ...profile, username: 'ada2' })).toEqual({ needsProfile: false, destination: '/?view=chat&voice=1' });
    expect(fetcher.mock.calls.at(-1)![0]).toBe('/api/auth/apple/complete');
    expect(JSON.parse(fetcher.mock.calls.at(-1)![1].body)).toMatchObject({ grant: 'r'.repeat(43), profile: { lastName: 'Lovelace', referralCode: 'a'.repeat(32) } });
    expect(verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'one-time-hash' });
    await expect(completeAppleSignIn()).rejects.toThrow(/expired/);
  });
  it('carries the conflict code and forgets the attempt on a refusal', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await startThenReturn(fetcher);
    fetcher.mockResolvedValueOnce(Response.json({ code: 'email-conflict', message: 'This email already has an account.' }, { status: 409 }));
    await expect(completeAppleSignIn()).rejects.toMatchObject({ code: 'email-conflict' });
    await expect(completeAppleSignIn()).rejects.toThrow(/expired/);
  });
  it('rejects a return pasted into an unrelated tab without making a request, and a cancel', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    window.history.replaceState({}, '', '/?view=auth#apple_finish=' + 'g'.repeat(43));
    expect(pendingAppleSignIn()).toBe('error');
    expect(location.hash).toBe('');
    await expect(completeAppleSignIn()).rejects.toThrow(/expired/);
    window.history.replaceState({}, '', '/?view=auth#apple_error=1');
    expect(pendingAppleSignIn()).toBe('error');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("never answers Google's return, and Google never answers Apple's", async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await startThenReturn(fetcher);
    window.history.replaceState({}, '', '/?view=auth#google_finish=' + 'g'.repeat(43));
    expect(pendingAppleSignIn()).toBe('ready');
    expect(location.hash).toBe('#google_finish=' + 'g'.repeat(43));
    cancelAppleSignIn();
    window.history.replaceState({}, '', '/?view=auth#apple_finish=' + 'g'.repeat(43));
    expect(pendingGoogleSignIn()).toBe(null);
    expect(location.hash).toBe('#apple_finish=' + 'g'.repeat(43));
  });
  it('refuses to send the tab anywhere but Apple', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ authorizationUrl: 'https://example.test/auth/authorize' }));
    vi.stubGlobal('fetch', fetcher);
    await expect(startAppleSignIn()).rejects.toThrow('Apple sign-in could not start.');
    window.history.replaceState({}, '', '/?view=auth#apple_finish=' + 'g'.repeat(43));
    expect(pendingAppleSignIn()).toBe('error');
  });
  it('only offers Apple when the backend reports the owner keys and tables', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ enabled: false, native: true }))
      .mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce(Response.json({ enabled: true }));
    vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    expect(await appleSignInAvailable(signal)).toBe(false);
    expect(await appleSignInAvailable(signal)).toBe(false);
    expect(await appleSignInAvailable(signal)).toBe(true);
    expect(fetch).toHaveBeenCalledWith('/api/auth/apple/status', expect.objectContaining({ cache: 'no-store' }));
  });
});

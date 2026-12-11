// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({
  ready: vi.fn(), start: vi.fn(), read: vi.fn(), save: vi.fn(), web: vi.fn(), native: vi.fn(), resolve: vi.fn(), issue: vi.fn(), captcha: vi.fn(),
  captchaOn: vi.fn(),
}));
vi.mock('../services/appleLoginFlow.js', async original => ({
  ...await original<typeof import('../services/appleLoginFlow.js')>(), appleLoginReadiness: f.ready, appleAuthorization: f.start,
  readAppleFlow: f.read, saveAppleFlow: f.save, exchangeAppleWeb: f.web, exchangeAppleNative: f.native,
}));
vi.mock('../services/appleLoginAccounts.js', async original => ({
  ...await original<typeof import('../services/appleLoginAccounts.js')>(), resolveAppleAccount: f.resolve, issueAppleSession: f.issue,
}));
vi.mock('../services/turnstile.js', () => ({ turnstileConfigured: () => f.captchaOn(), verifyTurnstile: (token: string) => f.captcha(token) }));
import { appleLoginRouter, finishAppleAuthorization } from './appleLogin.js';
import { AppleLoginAccountError } from '../services/appleLoginAccounts.js';
import { AppleVerificationError } from '../services/appleIdentity.js';
import { browserChallenge } from '../services/googleLoginFlow.js';

const origin = 'https://comics.dreamstreamstudio.ai';
const browserSecret = 'b'.repeat(43);
const grant = 'g'.repeat(43);
const nonce = 'n'.repeat(43);
const identity = { sub: '001234.apple-sub', email: 'x1y2@privaterelay.appleid.com', firstName: 'Ada', lastName: 'Lovelace', privateEmail: true };
const stored = { data: { origin, identity, authoritativeEmail: true, client: 'web', refreshToken: 'refresh-1' }, challenge: 'fixture', expiresAt: '2099-01-01T00:00:00Z' };
const native = { origin: 'app', identity, authoritativeEmail: true, client: 'app', refreshToken: 'refresh-2' };
let server: Server, base: string;
beforeAll(async () => {
  const app = express();
  app.post('/callback', express.urlencoded({ extended: false }), finishAppleAuthorization);
  app.use(express.json()); app.use('/apple', appleLoginRouter);
  await new Promise<void>(done => { server = app.listen(0, '127.0.0.1', done); });
  base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
});
afterAll(() => new Promise<void>(done => server.close(() => done())));
beforeEach(() => {
  vi.resetAllMocks(); f.ready.mockResolvedValue({ web: true, native: true }); f.captcha.mockResolvedValue(true); f.captchaOn.mockReturnValue(true);
  f.read.mockResolvedValue(stored); f.resolve.mockResolvedValue('needs-profile');
  f.issue.mockResolvedValue({ tokenHash: 'hash' });
});
const post = (route: string, body: unknown, appOrigin: string | null = origin) => fetch(base + '/apple/' + route, {
  method: 'POST', headers: { ...(appOrigin ? { origin: appOrigin } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const profile = { username: 'ada_l', firstName: 'Ada', dob: '2000-01-01', acceptedTerms: true };

describe('Apple sign-in status', () => {
  it('stays hidden until configured, and reports the web button and the app exchange apart', async () => {
    f.ready.mockResolvedValueOnce({ web: false, native: false }).mockResolvedValueOnce({ web: false, native: true }).mockRejectedValueOnce(new Error('db'));
    expect(await (await fetch(base + '/apple/status')).json()).toEqual({ enabled: false, native: false });
    const res = await fetch(base + '/apple/status');
    expect(await res.json()).toEqual({ enabled: false, native: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await (await fetch(base + '/apple/status')).json()).toEqual({ enabled: false, native: false });
  });
});

describe('the web flow', () => {
  it('starts only from an allowlisted app origin, with the bot check and an opaque browser challenge', async () => {
    const body = { browserChallenge: browserSecret, captchaToken: 'solved' };
    expect((await post('start', body, 'https://example.test')).status).toBe(400);
    expect((await post('start', { browserChallenge: browserSecret })).status).toBe(400);
    expect((await post('start', { ...body, browserChallenge: 'short' })).status).toBe(400);
    f.captcha.mockResolvedValueOnce(false);
    expect(await (await post('start', body)).json()).toEqual({ message: 'Complete the verification challenge and try again.' });
    f.ready.mockResolvedValueOnce({ web: false, native: true });
    expect((await post('start', body)).status).toBe(503);
    f.start.mockResolvedValue('https://appleid.apple.com/auth/authorize?state=x');
    expect(await (await post('start', body)).json()).toEqual({ authorizationUrl: 'https://appleid.apple.com/auth/authorize?state=x' });
    expect(f.start).toHaveBeenCalledExactlyOnceWith(origin, browserSecret);
    expect(f.captcha).toHaveBeenLastCalledWith('solved');
  });
  it('skips the bot check only where Turnstile is not configured, exactly as Google does', async () => {
    f.captchaOn.mockReturnValue(false);
    f.start.mockResolvedValue('https://appleid.apple.com/auth/authorize?state=x');
    expect((await post('start', { browserChallenge: browserSecret })).status).toBe(200);
    expect(f.captcha).not.toHaveBeenCalled();
  });
  it("takes Apple's form post once and returns only an opaque grant in the fragment", async () => {
    f.read.mockResolvedValueOnce({ data: { origin, nonce: 'attempt' }, challenge: 'fixture' }).mockResolvedValueOnce(null);
    f.web.mockResolvedValue(stored.data); f.save.mockResolvedValue(grant);
    const form = new URLSearchParams({ state: browserSecret, code: 'fixture-code', user: '{"name":{"firstName":"Ada"}}' });
    const res = await fetch(base + '/callback', { method: 'POST', body: form, redirect: 'manual', headers: { origin: 'https://appleid.apple.com' } });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(origin + '/?view=auth#apple_finish=' + grant);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(f.read).toHaveBeenCalledWith('authorize', browserSecret, true);
    expect(f.web).toHaveBeenCalledWith('fixture-code', { origin, nonce: 'attempt' }, '{"name":{"firstName":"Ada"}}');
    expect(f.save).toHaveBeenCalledWith('complete', stored.data, 'fixture');
    expect((await fetch(base + '/callback', { method: 'POST', body: form, redirect: 'manual' })).status).toBe(400);
    expect(f.web).toHaveBeenCalledOnce();
  });
  it('sends a cancel or a failed check back to the form as apple_error', async () => {
    f.read.mockResolvedValue({ data: { origin, nonce: 'attempt' }, challenge: 'fixture' });
    const cancel = await fetch(base + '/callback', { method: 'POST', body: new URLSearchParams({ state: browserSecret, error: 'user_cancelled_authorize' }), redirect: 'manual' });
    expect(cancel.headers.get('location')).toBe(origin + '/?view=auth#apple_error=1');
    f.web.mockRejectedValueOnce(new AppleVerificationError('bad'));
    const bad = await fetch(base + '/callback', { method: 'POST', body: new URLSearchParams({ state: browserSecret, code: 'c' }), redirect: 'manual' });
    expect(bad.headers.get('location')).toBe(origin + '/?view=auth#apple_error=1');
    expect(f.save).not.toHaveBeenCalled();
  });
  it('requires same-origin browser proof and a profile before issuing a first session', async () => {
    const body = { browserSecret, grant };
    f.read.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...stored, data: { ...stored.data, origin: 'https://example.test' } });
    expect((await post('complete', body)).status).toBe(410);
    expect((await post('complete', body)).status).toBe(410);
    expect((await post('complete', body, null)).status).toBe(400);
    expect(await (await post('complete', body)).json()).toEqual({ needsProfile: true, firstName: 'Ada', lastName: 'Lovelace', email: identity.email, privateEmail: true });
    expect(f.read).toHaveBeenLastCalledWith('complete', grant, false, browserChallenge(browserSecret));
    expect(f.issue).not.toHaveBeenCalled();
    f.read.mockResolvedValueOnce(stored).mockResolvedValueOnce(null);
    expect((await post('complete', { ...body, profile })).status).toBe(410);
    expect(f.issue).not.toHaveBeenCalled();
  });
  it('creates the account with the profile, the comic studio as source and the token to keep', async () => {
    expect(await (await post('complete', { browserSecret, grant, profile })).json()).toEqual({ tokenHash: 'hash' });
    expect(f.issue).toHaveBeenCalledWith(identity, { ...profile, signupSource: 'comic_studio' }, { client: 'web', refreshToken: 'refresh-1' });
  });
  it('refuses automatic email linking and addresses Apple does not vouch for', async () => {
    f.resolve.mockResolvedValueOnce('email-conflict');
    const conflict = await post('complete', { browserSecret, grant });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe('email-conflict');
    f.read.mockResolvedValue({ ...stored, data: { ...stored.data, authoritativeEmail: false } });
    expect(await (await post('complete', { browserSecret, grant, profile })).json()).toEqual({ message: 'Please use email signup so we can verify this address directly.' });
    expect(f.issue).not.toHaveBeenCalled();
  });
  it('lets validation errors be corrected and signs an existing bound member in without changing their profile', async () => {
    f.issue.mockRejectedValueOnce(new AppleLoginAccountError('invalid-profile', 'Check your date of birth.'));
    f.save.mockResolvedValueOnce('replacement');
    const first = await post('complete', { browserSecret, grant, profile: {} });
    expect(first.status).toBe(422); expect((await first.json()).grant).toBe('replacement');
    expect(f.save).toHaveBeenCalledWith('complete', stored.data, browserChallenge(browserSecret), stored.expiresAt);
    f.resolve.mockResolvedValueOnce('bound');
    expect(await (await post('complete', { browserSecret, grant, profile: { username: 'ignored' } })).json()).toEqual({ tokenHash: 'hash' });
    expect(f.issue).toHaveBeenLastCalledWith(identity, undefined, { client: 'web', refreshToken: 'refresh-1' });
  });
  it('never redeems a native grant from a web page', async () => {
    f.read.mockResolvedValue({ ...stored, data: native });
    expect((await post('complete', { browserSecret, grant, profile })).status).toBe(410);
    expect(f.issue).not.toHaveBeenCalled();
  });
});

describe("the iOS app's exchange", () => {
  const body = { identityToken: 'identity', authorizationCode: 'code', nonce, givenName: 'Ada', familyName: 'Lovelace' };
  it('signs a returning person straight in with the same one-time session the web gets', async () => {
    f.native.mockResolvedValue(native); f.resolve.mockResolvedValue('bound');
    expect(await (await post('native', body, null)).json()).toEqual({ tokenHash: 'hash' });
    expect(f.native).toHaveBeenCalledWith(body);
    expect(f.issue).toHaveBeenCalledWith(identity, undefined, { client: 'app', refreshToken: 'refresh-2' });
  });
  it('asks a new person for the profile with a grant bound to the nonce, then finishes it', async () => {
    f.native.mockResolvedValue(native); f.save.mockResolvedValue(grant);
    expect(await (await post('native', body, null)).json()).toEqual({ needsProfile: true, firstName: 'Ada', lastName: 'Lovelace', email: identity.email, privateEmail: true, grant });
    expect(f.save).toHaveBeenCalledWith('complete', native, browserChallenge(nonce));
    expect(f.issue).not.toHaveBeenCalled();
    f.read.mockResolvedValue({ ...stored, data: native });
    // The iOS contract's profile (docs/ios/README.md § 2) carries the invite link's referral code, as the web's does.
    const appProfile = { ...profile, lastName: 'Lovelace', referralCode: 'a'.repeat(32) };
    expect(await (await post('native/complete', { grant, nonce, profile: appProfile }, null)).json()).toEqual({ tokenHash: 'hash' });
    expect(f.read).toHaveBeenCalledWith('complete', grant, true, browserChallenge(nonce));
    expect(f.issue).toHaveBeenCalledWith(identity, { ...appProfile, signupSource: undefined }, { client: 'app', refreshToken: 'refresh-2' });
  });
  it('never finishes a web grant from the app', async () => {
    expect((await post('native/complete', { grant, nonce, profile }, null)).status).toBe(410);
    expect(f.issue).not.toHaveBeenCalled();
  });
  it('refuses bad input, a failed Apple check, conflicts and addresses Apple does not vouch for', async () => {
    expect((await post('native', { ...body, nonce: 'short' }, null)).status).toBe(400);
    expect((await post('native', { ...body, identityToken: undefined }, null)).status).toBe(400);
    expect(f.native).not.toHaveBeenCalled();
    f.native.mockRejectedValueOnce(new AppleVerificationError('bad'));
    expect(await (await post('native', body, null)).json()).toEqual({ message: 'Apple sign-in could not be verified. Try again.' });
    f.native.mockRejectedValueOnce(new Error('Apple down'));
    expect((await post('native', body, null)).status).toBe(503);
    f.native.mockResolvedValue(native); f.resolve.mockResolvedValueOnce('email-conflict');
    expect((await post('native', body, null)).status).toBe(409);
    f.native.mockResolvedValue({ ...native, authoritativeEmail: false });
    expect(await (await post('native', body, null)).json()).toEqual({ message: 'Please use email signup so we can verify this address directly.' });
    expect(f.save).not.toHaveBeenCalled();
    f.ready.mockResolvedValueOnce({ web: true, native: false });
    expect((await post('native', body, null)).status).toBe(503);
    expect(f.issue).not.toHaveBeenCalled();
  });
  it('the profile step answers 410 once its grant has expired or been used, and 409 identity-mismatch as /native does (the iOS contract)', async () => {
    f.read.mockResolvedValueOnce(null);
    const gone = await post('native/complete', { grant, nonce, profile }, null);
    expect(gone.status).toBe(410);
    expect(await gone.json()).toEqual({ message: 'This sign-in has expired. Continue with Apple again.' });
    f.read.mockResolvedValue({ ...stored, data: native });
    f.issue.mockRejectedValueOnce(new AppleLoginAccountError('identity-mismatch', 'Please sign in with the email address currently associated with your DreamStream account.'));
    const mismatch = await post('native/complete', { grant, nonce, profile }, null);
    expect(mismatch.status).toBe(409);
    expect((await mismatch.json()).code).toBe('identity-mismatch');
  });
  it('turns an account refusal into its code', async () => {
    f.native.mockResolvedValue(native); f.resolve.mockResolvedValue('bound');
    f.issue.mockRejectedValueOnce(new AppleLoginAccountError('identity-mismatch', 'Use your existing two-step sign-in to access this account.'));
    const res = await post('native', body, null);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: 'identity-mismatch', message: 'Use your existing two-step sign-in to access this account.' });
  });
});

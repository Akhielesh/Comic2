// @vitest-environment node
// Google sign-in for the iOS app (docs/features/google-sign-in.md#the-ios-app): the real routes and the real flow store
// (googleLoginFlow.ts: state rows, challenge binding, expiry, the authorize request) over an in-memory
// google_login_flows table with a pass-through cipher. Google's token exchange, the readiness probe, the account
// service and Turnstile are stood in for; the real limiter runs on its in-memory store. The web's own route tests
// (googleLogin.test.ts) are unchanged.
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, string>;
const f = vi.hoisted(() => ({
  rows: [] as Array<Record<string, string>>, lookup: vi.fn(),
  available: vi.fn(), exchange: vi.fn(), resolve: vi.fn(), issue: vi.fn(), captcha: vi.fn(), captchaOn: vi.fn(),
}));
vi.mock('../config.js', async original => ({
  ...await original<typeof import('../config.js')>(), GOOGLE_OAUTH_CLIENT_ID: 'fixture-client',
  GOOGLE_OAUTH_CLIENT_SECRET: 'fixture-secret', GOOGLE_OAUTH_REDIRECT_URL: 'https://dreamstreamstudio.ai/api/connectors/oauth/callback',
}));
vi.mock('../lib/secureStore.js', () => ({
  isSecureStoreAvailable: () => true, encryptSecret: (value: string) => ({ ciphertext: value, iv: 'iv' }), decryptSecret: (value: string) => value,
}));
vi.mock('../services/supabase.js', () => {
  // The query shapes saveGoogleFlow and readGoogleFlow use, filters applied in place as PostgREST's builder does.
  const query = (consume: boolean) => {
    const tests: Array<(row: Row) => boolean> = [];
    const q = {
      eq: (column: string, value: string) => { tests.push(row => row[column] === value); return q; },
      gt: (column: string, value: string) => { tests.push(row => row[column] > value); return q; },
      maybeSingle: async () => {
        const hits = f.rows.filter(row => tests.every(test => test(row)));
        if (hits.length > 1) return { data: null, error: { message: 'more than one row' } };
        if (hits[0] && consume) f.rows.splice(f.rows.indexOf(hits[0]), 1);
        return { data: hits[0] ?? null, error: null };
      },
    };
    return q;
  };
  const flows = {
    insert: async (row: Row) => { f.rows.push({ ...row }); return { error: null }; },
    select: () => query(false),
    delete: () => ({
      select: () => query(true),
      lt: async (column: string, value: string) => {
        for (const row of [...f.rows]) if (row[column] < value) f.rows.splice(f.rows.indexOf(row), 1);
        return { error: null };
      },
    }),
  };
  return { getSupabaseAdmin: () => ({
    from: (table: string) => { if (table !== 'google_login_flows') throw new Error('unexpected table ' + table); return flows; },
    rpc: (name: string, args: unknown) => ({ single: async () => f.lookup(name, args) }),
  }) };
});
vi.mock('../services/googleLoginFlow.js', async original => ({
  ...await original<typeof import('../services/googleLoginFlow.js')>(), loginAvailable: f.available, exchangeGoogleIdentity: f.exchange,
}));
vi.mock('../services/googleLoginAccounts.js', async original => ({
  ...await original<typeof import('../services/googleLoginAccounts.js')>(), resolveGoogleAccount: f.resolve, issueGoogleSession: f.issue,
}));
vi.mock('../services/turnstile.js', () => ({ turnstileConfigured: () => f.captchaOn(), verifyTurnstile: (token: string) => f.captcha(token) }));
// The limiter's own in-memory store, whatever REDIS_URL says where the suite runs.
vi.mock('../middleware/rateLimitStore.js', async original => {
  const actual = await original<typeof import('../middleware/rateLimitStore.js')>();
  const store = new actual.InMemoryRateLimitStore();
  return { ...actual, getRateLimitStore: () => store };
});
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRateLimit } from '../middleware/rateLimit.js';
import { finishGoogleAuthorization, googleLoginRouter } from './googleLogin.js';
import { browserChallenge } from '../services/googleLoginFlow.js';
import { GoogleLoginAccountError } from '../services/googleLoginAccounts.js';

const webOrigin = 'https://comics.dreamstreamstudio.ai';
const appReturn = 'ai.dreamstreamstudio.comicstudio:/auth/google';
const identity = { sub: 'google-sub-1', email: 'creator@gmail.com', firstName: 'Ada' };
const profile = { username: 'ada_l', firstName: 'Ada', dob: '2000-01-01', acceptedTerms: true };
const expiredWords = 'This sign-in has expired. Continue with Google again.';
const secret = () => randomBytes(32).toString('base64url');
const decoded = (row: Row) => JSON.parse(row.ciphertext) as Record<string, unknown>;

let server: Server, base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json()); app.use('/google', googleLoginRouter); app.get('/callback', finishGoogleAuthorization);
  await new Promise<void>(done => { server = app.listen(0, '127.0.0.1', done); });
  base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
});
afterAll(() => new Promise<void>(done => server.close(() => done())));
beforeEach(() => {
  vi.resetAllMocks(); f.rows.length = 0;
  f.available.mockResolvedValue(true); f.captchaOn.mockReturnValue(true); f.captcha.mockResolvedValue(true);
  // Google's verified identity for whichever attempt the state row describes, carrying that attempt's origin.
  f.exchange.mockImplementation(async (_code: string, state: { origin: string }) => ({ origin: state.origin, identity, authoritativeEmail: true }));
  f.resolve.mockResolvedValue('needs-profile'); f.issue.mockResolvedValue({ tokenHash: 'hash' });
});
afterEach(() => { vi.useRealTimers(); });

const post = (route: string, body: unknown, origin: string | null = null) => fetch(base + '/google/' + route, {
  method: 'POST', headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const callback = (query: Record<string, string>) => fetch(base + '/callback?' + new URLSearchParams(query), { redirect: 'manual' });
async function startApp(appSecret: string) {
  const res = await post('native/start', { appChallenge: browserChallenge(appSecret), captchaToken: 'solved' });
  expect(res.status).toBe(200);
  return new URL((await res.json()).authorizationUrl as string);
}
/** The app's whole trip: start, Google's page, the callback. Returns the grant from the return URL's fragment. */
async function grantFor(appSecret: string) {
  const state = (await startApp(appSecret)).searchParams.get('state')!;
  const back = await callback({ state, code: 'fixture-code' });
  return new URLSearchParams(new URL(back.headers.get('location')!).hash.slice(1)).get('google_finish')!;
}
async function webGrantFor(browserSecret: string) {
  const res = await post('start', { browserChallenge: browserChallenge(browserSecret), captchaToken: 'solved' }, webOrigin);
  const state = new URL((await res.json()).authorizationUrl).searchParams.get('state')!;
  const back = await callback({ state, code: 'fixture-code' });
  expect(back.headers.get('location')).toMatch(new RegExp('^' + webOrigin.replace(/\./g, '\\.') + '/\\?view=auth#google_finish='));
  return new URLSearchParams(new URL(back.headers.get('location')!).hash.slice(1)).get('google_finish')!;
}

describe('Google sign-in status', () => {
  it('reports the app flow beside the web button, from the same readiness, and hides both when it fails', async () => {
    const res = await fetch(base + '/google/status');
    expect(await res.json()).toEqual({ enabled: true, native: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
    f.available.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('db'));
    expect(await (await fetch(base + '/google/status')).json()).toEqual({ enabled: false, native: false });
    expect(await (await fetch(base + '/google/status')).json()).toEqual({ enabled: false, native: false });
  });
});

describe('the app starts', () => {
  it("answers without an Origin with the web's authorize request, bound to the app and its challenge", async () => {
    const appSecret = secret();
    const res = await post('native/start', { appChallenge: browserChallenge(appSecret), captchaToken: 'solved' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const url = new URL((await res.json()).authorizationUrl);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const params = Object.fromEntries(url.searchParams);
    expect(params).toEqual({
      client_id: 'fixture-client', redirect_uri: 'https://dreamstreamstudio.ai/api/connectors/oauth/callback',
      response_type: 'code', scope: 'openid email profile', state: expect.stringMatching(/^login\.[A-Za-z0-9_-]{43}$/),
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      code_challenge_method: 'S256', prompt: 'select_account', access_type: 'online', include_granted_scopes: 'false',
    });
    expect(f.captcha).toHaveBeenCalledWith('solved');
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ stage: 'authorize', browser_challenge: browserChallenge(appSecret) });
    const stored = decoded(f.rows[0]);
    expect(stored).toEqual({ origin: 'app', nonce: params.nonce, verifier: expect.any(String) });
    expect(createHash('sha256').update(stored.verifier as string).digest('base64url')).toBe(params.code_challenge);
    // Exactly the web's request: the same parameters, only the attempt's own values differ.
    const web = await post('start', { browserChallenge: browserChallenge(secret()), captchaToken: 'solved' }, webOrigin);
    const webParams = new URL((await web.json()).authorizationUrl).searchParams;
    expect([...webParams.keys()]).toEqual(Object.keys(params));
    for (const key of ['client_id', 'redirect_uri', 'response_type', 'scope', 'code_challenge_method', 'prompt', 'access_type', 'include_granted_scopes']) {
      expect(webParams.get(key)).toBe(params[key]);
    }
  });
  it('refuses a malformed challenge before anything else', async () => {
    for (const appChallenge of [undefined, 'short', 'x'.repeat(42) + '=', 'x'.repeat(44)]) {
      expect((await post('native/start', { appChallenge, captchaToken: 'solved' })).status).toBe(400);
    }
    expect((await post('native/start', { browserChallenge: browserChallenge(secret()), captchaToken: 'solved' })).status).toBe(400);
    expect(f.captcha).not.toHaveBeenCalled();
    expect(f.rows).toEqual([]);
  });
  it('keeps the verification challenge wherever Turnstile is configured, exactly as the web does', async () => {
    const appChallenge = browserChallenge(secret());
    const missing = await post('native/start', { appChallenge });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ message: 'Complete the verification challenge and try again.' });
    f.captcha.mockResolvedValueOnce(false);
    expect(await (await post('native/start', { appChallenge, captchaToken: 'refused' })).json()).toEqual({ message: 'Complete the verification challenge and try again.' });
    expect(f.rows).toEqual([]);
    f.captchaOn.mockReturnValue(false); f.captcha.mockClear();
    expect((await post('native/start', { appChallenge })).status).toBe(200);
    expect(f.captcha).not.toHaveBeenCalled();
  });
  it('answers 503 while Google sign-in is not available, or the state cannot be saved', async () => {
    f.available.mockResolvedValueOnce(false);
    expect((await post('native/start', { appChallenge: browserChallenge(secret()), captchaToken: 'solved' })).status).toBe(503);
    expect(f.captcha).not.toHaveBeenCalled();
    f.available.mockRejectedValueOnce(new Error('db'));
    expect((await post('native/start', { appChallenge: browserChallenge(secret()), captchaToken: 'solved' })).status).toBe(503);
  });
});

describe('Google sends the sheet back to the app', () => {
  it("redirects to the app's fixed return URL with only a one-time grant, whatever else the request carries", async () => {
    const appSecret = secret();
    const authorize = await startApp(appSecret);
    const state = authorize.searchParams.get('state')!;
    const back = await callback({ state, code: 'fixture-code', redirect_uri: 'https://example.test/', origin: 'https://example.test' });
    expect(back.status).toBe(303);
    expect(back.headers.get('location')).toMatch(/^ai\.dreamstreamstudio\.comicstudio:\/auth\/google#google_finish=[A-Za-z0-9_-]{43}$/);
    expect(back.headers.get('cache-control')).toBe('no-store');
    expect(back.headers.get('referrer-policy')).toBe('no-referrer');
    expect(f.exchange).toHaveBeenCalledExactlyOnceWith('fixture-code', { origin: 'app', nonce: authorize.searchParams.get('nonce'), verifier: expect.any(String) });
    // The grant is the only thing that leaves; the completion row is bound to the app's challenge.
    expect(f.rows).toEqual([expect.objectContaining({ stage: 'complete', browser_challenge: browserChallenge(appSecret) })]);
    expect(decoded(f.rows[0])).toEqual({ origin: 'app', identity, authoritativeEmail: true });
    // The state works once.
    expect((await callback({ state, code: 'fixture-code' })).status).toBe(400);
    expect(f.exchange).toHaveBeenCalledOnce();
  });
  it('sends a cancel or a failed Google check back to the app as google_error', async () => {
    const cancelled = await callback({ state: (await startApp(secret())).searchParams.get('state')!, error: 'access_denied' });
    expect(cancelled.headers.get('location')).toBe(appReturn + '#google_error=1');
    expect(f.exchange).not.toHaveBeenCalled();
    f.exchange.mockRejectedValueOnce(new Error('Google identity could not be verified.'));
    const failed = await callback({ state: (await startApp(secret())).searchParams.get('state')!, code: 'fixture-code' });
    expect(failed.headers.get('location')).toBe(appReturn + '#google_error=1');
    expect(f.rows.filter(row => row.stage === 'complete')).toEqual([]);
  });
});

describe('the app finishes', () => {
  it('signs a returning person in once, with the same one-time session the web gets', async () => {
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    f.resolve.mockResolvedValue('bound');
    const res = await post('native/complete', { grant, appSecret });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ tokenHash: 'hash' });
    expect(f.issue).toHaveBeenCalledExactlyOnceWith(identity, undefined);
    const again = await post('native/complete', { grant, appSecret });
    expect(again.status).toBe(410);
    expect(await again.json()).toEqual({ message: expiredWords });
    expect(f.issue).toHaveBeenCalledOnce();
  });
  it("asks a new person for the web's profile, then makes the account as Apple's app path does (no sign-up source)", async () => {
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    expect(await (await post('native/complete', { grant, appSecret })).json()).toEqual({ needsProfile: true, firstName: 'Ada', email: identity.email });
    expect(f.issue).not.toHaveBeenCalled();
    const appProfile = { ...profile, referralCode: 'a'.repeat(32) };
    expect(await (await post('native/complete', { grant, appSecret, profile: appProfile })).json()).toEqual({ tokenHash: 'hash' });
    expect(f.issue).toHaveBeenCalledExactlyOnceWith(identity, { ...appProfile, signupSource: undefined });
    expect(f.rows).toEqual([]);
  });
  it('is useless without the secret behind the challenge: a wrong secret is 410 and does not burn the grant', async () => {
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    const wrong = await post('native/complete', { grant, appSecret: secret(), profile });
    expect(wrong.status).toBe(410);
    expect(await wrong.json()).toEqual({ message: expiredWords });
    expect(f.issue).not.toHaveBeenCalled();
    expect(await (await post('native/complete', { grant, appSecret, profile })).json()).toEqual({ tokenHash: 'hash' });
  });
  it("gives Google ten minutes from the start, then the grant ten minutes from Google's answer", async () => {
    const appSecret = secret(), slowSecret = secret();
    const startedAt = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(startedAt);
    const state = (await startApp(appSecret)).searchParams.get('state')!;
    const slowState = (await startApp(slowSecret)).searchParams.get('state')!;
    // Nine minutes in Google's sheet: the start's state still holds, and the grant gets its own ten minutes.
    vi.setSystemTime(startedAt + 9 * 60_000);
    const back = await callback({ state, code: 'fixture-code' });
    const grant = new URLSearchParams(new URL(back.headers.get('location')!).hash.slice(1)).get('google_finish')!;
    expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Past ten minutes from the start, Google's answer no longer finds its state.
    vi.setSystemTime(startedAt + 10 * 60_000 + 1);
    expect((await callback({ state: slowState, code: 'fixture-code' })).status).toBe(400);
    // Eighteen minutes after the start, nine after Google's answer: still redeemable.
    vi.setSystemTime(startedAt + 18 * 60_000);
    expect(await (await post('native/complete', { grant, appSecret })).json()).toEqual({ needsProfile: true, firstName: 'Ada', email: identity.email });
    // Just past ten minutes after Google's answer: gone.
    vi.setSystemTime(startedAt + 19 * 60_000 + 1);
    const late = await post('native/complete', { grant, appSecret, profile });
    expect(late.status).toBe(410);
    expect(await late.json()).toEqual({ message: expiredWords });
    expect(f.issue).not.toHaveBeenCalled();
  });
  it('refuses a malformed grant or secret', async () => {
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    for (const body of [{ grant: 'short', appSecret }, { grant, appSecret: undefined }, { grant, browserSecret: appSecret }, { grant, appSecret: appSecret + '=' }]) {
      const res = await post('native/complete', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ message: 'Google sign-in could not finish. Start again or continue with email.' });
    }
    expect(f.resolve).not.toHaveBeenCalled();
  });
  it("keeps the web's account rules: no linking by email, and new accounts only from addresses Google vouches for", async () => {
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    f.resolve.mockResolvedValueOnce('email-conflict');
    const conflict = await post('native/complete', { grant, appSecret, profile });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ code: 'email-conflict', message: 'This email already has an account. Use your existing sign-in method.' });
    f.exchange.mockImplementationOnce(async (_code: string, state: { origin: string }) => ({ origin: state.origin, identity, authoritativeEmail: false }));
    const outsider = secret();
    const outsiderGrant = await grantFor(outsider);
    const refused = await post('native/complete', { grant: outsiderGrant, appSecret: outsider, profile });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ message: 'Please use email signup so we can verify this address directly.' });
    expect(f.issue).not.toHaveBeenCalled();
  });
  it("answers the web's 409 identity-mismatch, and a grant spent on it cannot be used again", async () => {
    const mismatch = new GoogleLoginAccountError('identity-mismatch', 'Use your existing two-step sign-in to access this account.');
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    f.resolve.mockRejectedValueOnce(mismatch);
    const beforeSession = await post('native/complete', { grant, appSecret });
    expect(beforeSession.status).toBe(409);
    expect(await beforeSession.json()).toEqual({ code: 'identity-mismatch', message: mismatch.message });
    // Refused before the session step: the grant is still this attempt's until it expires, as on the web.
    f.resolve.mockResolvedValue('bound');
    f.issue.mockRejectedValueOnce(mismatch);
    const atSession = await post('native/complete', { grant, appSecret });
    expect(atSession.status).toBe(409);
    expect(await atSession.json()).toEqual({ code: 'identity-mismatch', message: mismatch.message });
    // Refused at the session step: the grant was already spent.
    expect((await post('native/complete', { grant, appSecret })).status).toBe(410);
    expect(f.issue).toHaveBeenCalledOnce();
    expect(f.rows).toEqual([]);
  });
  it('lets a rejected profile be corrected with a fresh grant bound to the same secret', async () => {
    const appSecret = secret();
    const grant = await grantFor(appSecret);
    f.issue.mockRejectedValueOnce(new GoogleLoginAccountError('username-taken', 'That username is taken. Choose another.'));
    const taken = await post('native/complete', { grant, appSecret, profile });
    expect(taken.status).toBe(422);
    const { code, grant: replacement } = await taken.json();
    expect(code).toBe('username-taken');
    expect(replacement).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await post('native/complete', { grant, appSecret, profile })).status).toBe(410);
    expect((await post('native/complete', { grant: replacement, appSecret: secret(), profile })).status).toBe(410);
    expect(await (await post('native/complete', { grant: replacement, appSecret, profile: { ...profile, username: 'ada_l2' } })).json()).toEqual({ tokenHash: 'hash' });
  });
  it("validates a new account's profile exactly as the web does", async () => {
    const actual = await vi.importActual<typeof import('../services/googleLoginAccounts.js')>('../services/googleLoginAccounts.js');
    f.resolve.mockImplementation(actual.resolveGoogleAccount);
    f.issue.mockImplementation(actual.issueGoogleSession);
    f.lookup.mockResolvedValue({ data: { bound_id: null, login_email: null, email_in_use: false }, error: null });
    const answers = async (finish: (grant: string, key: string, body: object) => Promise<Response>, grantOf: (key: string) => Promise<string>, body: object) => {
      const key = secret();
      const res = await finish(await grantOf(key), key, body);
      const json = await res.json();
      return { status: res.status, code: json.code, message: json.message };
    };
    for (const bad of [{ ...profile, username: 'x' }, { ...profile, firstName: ' ' }, { ...profile, dob: '' }, { ...profile, acceptedTerms: false }, {}]) {
      const app = await answers((grant, appSecret, p) => post('native/complete', { grant, appSecret, profile: p }), grantFor, bad);
      const web = await answers((grant, browserSecret, p) => post('complete', { grant, browserSecret, profile: p }, webOrigin), webGrantFor, bad);
      expect(app).toEqual(web);
      expect(app).toMatchObject({ status: 422, code: 'invalid-profile' });
    }
  });
  it('never redeems a web grant in the app, nor an app grant on the web', async () => {
    const key = secret();
    const appGrant = await grantFor(key);
    const onTheWeb = await post('complete', { grant: appGrant, browserSecret: key, profile }, webOrigin);
    expect(onTheWeb.status).toBe(410);
    const webGrant = await webGrantFor(key);
    expect((await post('native/complete', { grant: webGrant, appSecret: key, profile })).status).toBe(410);
    expect(f.issue).not.toHaveBeenCalled();
    // Both are still there for their own side.
    expect(await (await post('native/complete', { grant: appGrant, appSecret: key, profile })).json()).toEqual({ tokenHash: 'hash' });
    expect(await (await post('complete', { grant: webGrant, browserSecret: key, profile }, webOrigin)).json()).toEqual({ tokenHash: 'hash' });
    expect(f.issue).toHaveBeenLastCalledWith(identity, { ...profile, signupSource: 'comic_studio' });
  });
});

describe('the limit', () => {
  const mount = "app.use('/api/auth/google', createRateLimit({ scope: 'google-login', windowMs: 600_000, maxRequests: 60 }), googleLoginRouter);";
  it('mounts every Google sign-in route, the app\'s included, once behind the google-login limit', () => {
    const src = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');
    expect([...src.matchAll(/^.*'\/api\/auth\/google[/'].*$/gm)].map(line => line[0])).toEqual([mount]);
  });
  it("answers 429 on the app's start and finish once an address has used the web's allowance, which both share", async () => {
    const limited = express();
    limited.use(express.json());
    limited.use('/api/auth/google', createRateLimit({ scope: 'google-login', windowMs: 600_000, maxRequests: 60 }), googleLoginRouter);
    const limitedServer = await new Promise<Server>(done => { const s = limited.listen(0, '127.0.0.1', () => done(s)); });
    try {
      const at = 'http://127.0.0.1:' + (limitedServer.address() as { port: number }).port + '/api/auth/google/';
      const send = (route: string, body: unknown, origin?: string) => fetch(at + route, {
        method: 'POST', headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const appChallenge = browserChallenge(secret());
      expect((await send('start', { browserChallenge: appChallenge, captchaToken: 'solved' }, webOrigin)).status).toBe(200);
      for (let i = 0; i < 58; i += 1) expect((await send('native/complete', { grant: 'short', appSecret: 'short' })).status).toBe(400);
      expect((await send('native/start', { appChallenge, captchaToken: 'solved' })).status).toBe(200);
      const rows = f.rows.length;
      f.captcha.mockClear();
      const over = await send('native/start', { appChallenge, captchaToken: 'solved' });
      expect(over.status).toBe(429);
      expect(over.headers.get('retry-after')).toMatch(/^\d+$/);
      expect((await over.json()).error).toMatchObject({ code: 'RATE_LIMITED' });
      expect(f.captcha).not.toHaveBeenCalled();
      expect((await send('native/complete', { grant: 'x'.repeat(43), appSecret: 'x'.repeat(43) })).status).toBe(429);
      expect((await send('start', { browserChallenge: appChallenge, captchaToken: 'solved' }, webOrigin)).status).toBe(429);
      expect((await fetch(at + 'status')).status).toBe(429);
      expect(f.rows).toHaveLength(rows);
    } finally {
      await new Promise<void>(done => limitedServer.close(() => done()));
    }
  });
});

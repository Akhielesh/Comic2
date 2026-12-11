// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ exchange: vi.fn(), verify: vi.fn(), configured: vi.fn(), insert: vi.fn(), head: vi.fn(), rpc: vi.fn(), store: vi.fn() }));
vi.mock('../config.js', async original => ({
  ...await original<typeof import('../config.js')>(),
  APPLE_SERVICES_ID: 'ai.example.signin', APPLE_BUNDLE_ID: 'ai.example.app',
  APPLE_LOGIN_REDIRECT_URL: 'https://dreamstreamstudio.ai/api/auth/apple/callback',
}));
vi.mock('./appleIdentity.js', async original => ({
  ...await original<typeof import('./appleIdentity.js')>(), exchangeAppleCode: h.exchange, verifyAppleIdToken: h.verify, appleConfigured: h.configured,
}));
vi.mock('../lib/secureStore.js', () => ({
  isSecureStoreAvailable: () => h.store(), encryptSecret: (value: string) => ({ ciphertext: value, iv: 'iv' }), decryptSecret: (value: string) => value,
}));
vi.mock('./supabase.js', () => ({ getSupabaseAdmin: () => ({
  from: () => ({ insert: h.insert, select: () => ({ limit: h.head }), delete: () => ({ lt: async () => ({ error: null }) }) }),
  rpc: h.rpc,
}) }));
import { AppleVerificationError, appleNonceHash } from './appleIdentity.js';
import { APP_FLOW_ORIGIN, appleAuthorization, appleLoginReadiness, exchangeAppleNative, exchangeAppleWeb, namesFromAppleForm } from './appleLoginFlow.js';

const claims = { sub: '001234.apple-sub', email: 'x1y2@privaterelay.appleid.com', privateEmail: true };
const nonce = 'n'.repeat(43);
beforeEach(() => {
  vi.resetAllMocks();
  h.configured.mockReturnValue(true); h.store.mockReturnValue(true);
  h.head.mockResolvedValue({ error: null }); h.rpc.mockResolvedValue({ error: null }); h.insert.mockResolvedValue({ error: null });
  h.exchange.mockResolvedValue({ idToken: 'redeemed-token', refreshToken: 'refresh-1' });
  h.verify.mockResolvedValue(claims);
});

describe('Apple sign-in readiness', () => {
  it('is hidden until the keys, the secure store and the SQL are all there, and reports each way in', async () => {
    expect(await appleLoginReadiness()).toEqual({ web: true, native: true });
    // Only indexed reads on the hot path: never lookup_apple_login, whose email check reads every auth user.
    expect(h.rpc.mock.calls).toEqual([['apple_login_tokens', { p_user: '00000000-0000-0000-0000-000000000000' }]]);
    h.configured.mockImplementation((client: string) => client === 'web');
    expect(await appleLoginReadiness()).toEqual({ web: true, native: false });
    h.configured.mockReturnValue(true);
    h.rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } });
    expect(await appleLoginReadiness()).toEqual({ web: false, native: false });
    h.head.mockResolvedValueOnce({ error: { code: '42P01' } });
    expect(await appleLoginReadiness()).toEqual({ web: false, native: false });
    h.store.mockReturnValue(false);
    expect(await appleLoginReadiness()).toEqual({ web: false, native: false });
    h.configured.mockReturnValue(false); h.store.mockReturnValue(true);
    h.rpc.mockClear();
    expect(await appleLoginReadiness()).toEqual({ web: false, native: false });
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe('the web authorization', () => {
  it("asks Apple for name and email by form_post with this attempt's state and nonce", async () => {
    const url = new URL(await appleAuthorization('https://comics.dreamstreamstudio.ai', 'c'.repeat(43)));
    expect(url.origin + url.pathname).toBe('https://appleid.apple.com/auth/authorize');
    expect(url.search).toContain('scope=name%20email');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'ai.example.signin', redirect_uri: 'https://dreamstreamstudio.ai/api/auth/apple/callback', response_type: 'code',
      response_mode: 'form_post', state: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    const row = h.insert.mock.calls[0][0];
    expect(row).toMatchObject({ stage: 'authorize', browser_challenge: 'c'.repeat(43) });
    expect(JSON.parse(row.ciphertext)).toEqual({ origin: 'https://comics.dreamstreamstudio.ai', nonce: url.searchParams.get('nonce') });
  });
  it("redeems the code with the return URL, checks this attempt's nonce and keeps Apple's first-time name", async () => {
    const done = await exchangeAppleWeb('code-1', { origin: 'https://dreamstreamstudio.ai', nonce: 'attempt' },
      JSON.stringify({ name: { firstName: ' Ada ', lastName: 'Lovelace' }, email: 'ignored@example.test' }));
    expect(h.exchange).toHaveBeenCalledWith('web', 'code-1', 'https://dreamstreamstudio.ai/api/auth/apple/callback');
    expect(h.verify).toHaveBeenCalledWith('redeemed-token', { audience: 'ai.example.signin', nonce: 'attempt' });
    expect(done).toEqual({
      origin: 'https://dreamstreamstudio.ai', client: 'web', refreshToken: 'refresh-1', authoritativeEmail: true,
      identity: { ...claims, firstName: 'Ada', lastName: 'Lovelace' },
    });
  });
  it('reads only a well-formed name from the user field', () => {
    expect(namesFromAppleForm(undefined)).toEqual({});
    expect(namesFromAppleForm('{not json')).toEqual({});
    expect(namesFromAppleForm(JSON.stringify({ name: { firstName: 7 } }))).toEqual({});
    expect(namesFromAppleForm('x'.repeat(3000))).toEqual({});
    expect(namesFromAppleForm(JSON.stringify({ name: { lastName: 'Kim' } }))).toEqual({ lastName: 'Kim' });
  });
  it('marks an address Apple does not host as not authoritative', async () => {
    h.verify.mockResolvedValueOnce({ ...claims, email: 'ada@gmail.com', privateEmail: false });
    expect((await exchangeAppleWeb('code', { origin: 'https://dreamstreamstudio.ai', nonce: 'n' }, undefined)).authoritativeEmail).toBe(false);
  });
});

describe("the iOS app's exchange", () => {
  const input = { identityToken: 'identity-token', authorizationCode: 'code-1', nonce, givenName: 'Ada', familyName: 'Lovelace' };
  it("checks the identity token for the bundle ID and SHA-256 of the nonce, then redeems the code once for the same person", async () => {
    const done = await exchangeAppleNative(input);
    expect(h.verify).toHaveBeenNthCalledWith(1, 'identity-token', { audience: 'ai.example.app', nonce: appleNonceHash(nonce) });
    expect(h.exchange).toHaveBeenCalledWith('app', 'code-1');
    expect(h.verify).toHaveBeenNthCalledWith(2, 'redeemed-token', { audience: 'ai.example.app', subjectOnly: true });
    expect(done).toEqual({ origin: APP_FLOW_ORIGIN, client: 'app', refreshToken: 'refresh-1', authoritativeEmail: true,
      identity: { ...claims, firstName: 'Ada', lastName: 'Lovelace' } });
  });
  it('refuses a bad nonce or code before asking Apple, and a code redeemed for someone else', async () => {
    for (const bad of [{ nonce: 'short' }, { nonce: undefined }, { authorizationCode: '' }, { authorizationCode: 7 }]) {
      await expect(exchangeAppleNative({ ...input, ...bad })).rejects.toBeInstanceOf(AppleVerificationError);
    }
    expect(h.verify).not.toHaveBeenCalled();
    h.verify.mockResolvedValueOnce(claims).mockResolvedValueOnce({ ...claims, sub: 'someone-else' });
    await expect(exchangeAppleNative(input)).rejects.toBeInstanceOf(AppleVerificationError);
  });
});

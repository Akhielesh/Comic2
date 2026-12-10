// @vitest-environment node
import { createSign, generateKeyPairSync, verify, type KeyObject } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const cfg = vi.hoisted(() => ({ team: 'TEAM123456', services: 'ai.example.signin', bundle: 'ai.example.app', key: 'KEY1234567', pem: '' }));
cfg.pem = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
vi.mock('../config.js', async original => ({
  ...await original<typeof import('../config.js')>(),
  get APPLE_TEAM_ID() { return cfg.team; }, get APPLE_SERVICES_ID() { return cfg.services; },
  get APPLE_BUNDLE_ID() { return cfg.bundle; }, get APPLE_KEY_ID() { return cfg.key; }, get APPLE_PRIVATE_KEY() { return cfg.pem; },
}));
import { AppleVerificationError, appleClientSecret, appleConfigured, appleEmailAuthoritative, appleNonceHash, exchangeAppleCode,
  forgetAppleKeys, revokeAppleToken, verifyAppleIdToken } from './appleIdentity.js';

const signer = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = (key: KeyObject, kid: string) => ({ ...key.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' });
const now = () => Math.floor(Date.now() / 1000);
const claims = (patch: Record<string, unknown> = {}) => ({
  iss: 'https://appleid.apple.com', aud: cfg.services, sub: '001234.abcdef', nonce: 'attempt-nonce', iat: now() - 5, exp: now() + 600,
  email: 'X1Y2@privaterelay.appleid.com', email_verified: 'true', is_private_email: 'true', ...patch,
});
function idToken(payload: Record<string, unknown>, opts: { kid?: string; key?: KeyObject; alg?: string; tamper?: boolean } = {}) {
  const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const content = part({ kid: opts.kid ?? 'apple-1', alg: opts.alg ?? 'RS256' }) + '.' + part(payload);
  const signature = createSign('RSA-SHA256').update(content).sign(opts.key ?? signer.privateKey).toString('base64url');
  return content + '.' + (opts.tamper ? signature.slice(0, -4) + 'AAAA' : signature);
}
let fetcher: ReturnType<typeof vi.fn>;
let published: unknown[];
beforeEach(() => {
  forgetAppleKeys();
  cfg.team = 'TEAM123456'; cfg.services = 'ai.example.signin'; cfg.bundle = 'ai.example.app'; cfg.key = 'KEY1234567';
  cfg.pem = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  published = [jwk(signer.publicKey, 'apple-1')];
  fetcher = vi.fn(async (url: string) => {
    if (url === 'https://appleid.apple.com/auth/keys') return Response.json({ keys: published });
    return Response.json({ id_token: 'issued', refresh_token: 'refresh-1' });
  });
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Apple ID token verification', () => {
  it('accepts a token Apple signed for this client and attempt, and reads the relay address', async () => {
    await expect(verifyAppleIdToken(idToken(claims()), { audience: cfg.services, nonce: 'attempt-nonce' }))
      .resolves.toEqual({ sub: '001234.abcdef', email: 'x1y2@privaterelay.appleid.com', privateEmail: true });
    expect(fetcher).toHaveBeenCalledWith('https://appleid.apple.com/auth/keys', expect.objectContaining({ redirect: 'error' }));
  });
  it.each([
    ['the wrong audience', { aud: 'ai.example.other' }],
    ['an expired token', { exp: now() - 1 }],
    ['the wrong nonce', { nonce: 'replayed' }],
    ['no nonce', { nonce: undefined }],
    ['the wrong issuer', { iss: 'https://accounts.google.com' }],
    ['an unverified email', { email_verified: 'false' }],
    ['no email', { email: undefined }],
    ['no subject', { sub: '' }],
    ['a token issued in the future', { iat: now() + 3600 }],
  ])('refuses %s', async (_label, patch) => {
    await expect(verifyAppleIdToken(idToken(claims(patch)), { audience: cfg.services, nonce: 'attempt-nonce' })).rejects.toBeInstanceOf(AppleVerificationError);
  });
  it('refuses a tampered signature, another key, an unsigned algorithm and garbage', async () => {
    const expected = { audience: cfg.services, nonce: 'attempt-nonce' };
    await expect(verifyAppleIdToken(idToken(claims(), { tamper: true }), expected)).rejects.toBeInstanceOf(AppleVerificationError);
    await expect(verifyAppleIdToken(idToken(claims(), { key: stranger.privateKey }), expected)).rejects.toBeInstanceOf(AppleVerificationError);
    await expect(verifyAppleIdToken(idToken(claims(), { alg: 'none' }), expected)).rejects.toBeInstanceOf(AppleVerificationError);
    for (const bad of ['', 'a.b', 'not.a.token', 42, null]) await expect(verifyAppleIdToken(bad, expected)).rejects.toBeInstanceOf(AppleVerificationError);
  });
  it('refuses an unknown key, asking Apple again at most once a minute for a rotated one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const expected = { audience: cfg.services, nonce: 'attempt-nonce' };
    const rotated = idToken(claims(), { kid: 'apple-2', key: stranger.privateKey });
    await expect(verifyAppleIdToken(rotated, expected)).rejects.toBeInstanceOf(AppleVerificationError);
    await expect(verifyAppleIdToken(rotated, expected)).rejects.toBeInstanceOf(AppleVerificationError);
    expect(fetcher).toHaveBeenCalledTimes(1);
    published = [jwk(signer.publicKey, 'apple-1'), jwk(stranger.publicKey, 'apple-2')];
    vi.setSystemTime(Date.now() + 61_000);
    await expect(verifyAppleIdToken(idToken(claims(), { kid: 'apple-2', key: stranger.privateKey }), expected)).resolves.toMatchObject({ sub: '001234.abcdef' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('checks only the person on a second token that names them, still with signature, issuer, audience and expiry', async () => {
    const noEmail = claims({ email: undefined, email_verified: undefined, nonce: undefined });
    await expect(verifyAppleIdToken(idToken(noEmail), { audience: cfg.services, subjectOnly: true })).resolves.toEqual({ sub: '001234.abcdef', email: '', privateEmail: false });
    await expect(verifyAppleIdToken(idToken(noEmail), { audience: cfg.services })).rejects.toBeInstanceOf(AppleVerificationError);
    await expect(verifyAppleIdToken(idToken({ ...noEmail, aud: 'other' }), { audience: cfg.services, subjectOnly: true })).rejects.toBeInstanceOf(AppleVerificationError);
    await expect(verifyAppleIdToken(idToken({ ...noEmail, exp: now() - 1 }), { audience: cfg.services, subjectOnly: true })).rejects.toBeInstanceOf(AppleVerificationError);
    await expect(verifyAppleIdToken(idToken(noEmail, { tamper: true }), { audience: cfg.services, subjectOnly: true })).rejects.toBeInstanceOf(AppleVerificationError);
  });
  it('checks the native nonce as SHA-256 hex and takes Apple-hosted addresses as authoritative', async () => {
    expect(appleNonceHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(['x@privaterelay.appleid.com', 'x@icloud.com', 'x@ME.com', 'x@mac.com'].map(appleEmailAuthoritative)).toEqual([true, true, true, true]);
    expect(['x@gmail.com', 'x@icloud.com.example.test', 'x@example.test'].map(appleEmailAuthoritative)).toEqual([false, false, false]);
  });
});

describe('the owner keys and Apple endpoints', () => {
  it('signs a short-lived ES256 client secret for each client with the owner key', () => {
    const [head, body, signature] = appleClientSecret('app').split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'ES256', kid: cfg.key, typ: 'JWT' });
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    expect(payload).toMatchObject({ iss: cfg.team, aud: 'https://appleid.apple.com', sub: cfg.bundle });
    expect(payload.exp - payload.iat).toBeLessThanOrEqual(300);
    expect(verify('sha256', Buffer.from(head + '.' + body), { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(appleClientSecret('web').split('.')[1], 'base64url').toString()).sub).toBe(cfg.services);
  });
  it('is configured only with every name and an Apple-shaped key, read from one line or many', () => {
    expect([appleConfigured('web'), appleConfigured('app')]).toEqual([true, true]);
    cfg.bundle = '';
    expect([appleConfigured('web'), appleConfigured('app')]).toEqual([true, false]);
    cfg.pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(appleConfigured('web')).toBe(false);
    cfg.pem = 'not a key';
    expect(appleConfigured('web')).toBe(false);
    cfg.pem = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().split('\n').filter(line => line && !line.startsWith('-----')).join('');
    expect(appleConfigured('web')).toBe(true);
    cfg.team = '';
    expect(appleConfigured('web')).toBe(false);
    expect(() => appleClientSecret('web')).toThrow();
  });
  it('redeems a code once with the client secret, and tells a refused code from an outage', async () => {
    await expect(exchangeAppleCode('web', 'code-1', 'https://dreamstreamstudio.ai/api/auth/apple/callback')).resolves.toEqual({ idToken: 'issued', refreshToken: 'refresh-1' });
    const [url, init] = fetcher.mock.calls.at(-1)!;
    const sent = init.body as URLSearchParams;
    expect(url).toBe('https://appleid.apple.com/auth/token');
    expect(Object.fromEntries(sent)).toMatchObject({ client_id: cfg.services, code: 'code-1', grant_type: 'authorization_code', redirect_uri: 'https://dreamstreamstudio.ai/api/auth/apple/callback' });
    expect(sent.get('client_secret')?.split('.')).toHaveLength(3);
    await exchangeAppleCode('app', 'code-2');
    expect((fetcher.mock.calls.at(-1)![1].body as URLSearchParams).has('redirect_uri')).toBe(false);
    fetcher.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
    await expect(exchangeAppleCode('app', 'used')).rejects.toBeInstanceOf(AppleVerificationError);
    fetcher.mockResolvedValueOnce(new Response('down', { status: 503 }));
    await expect(exchangeAppleCode('app', 'code-3')).rejects.not.toBeInstanceOf(AppleVerificationError);
  });
  it('revokes a refresh token for its own client', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 200 }));
    await expect(revokeAppleToken('app', 'refresh-1')).resolves.toBe(true);
    const [url, init] = fetcher.mock.calls.at(-1)!;
    expect(url).toBe('https://appleid.apple.com/auth/revoke');
    expect(Object.fromEntries(init.body as URLSearchParams)).toMatchObject({ client_id: cfg.bundle, token: 'refresh-1', token_type_hint: 'refresh_token' });
    fetcher.mockResolvedValueOnce(new Response(null, { status: 400 }));
    await expect(revokeAppleToken('web', 'refresh-1')).resolves.toBe(false);
  });
});

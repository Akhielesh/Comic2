// Sign in with Apple, the parts that talk to Apple (docs/features/sign-in-with-apple.md): the client secret JWT,
// Apple's published keys, the ID token check, the code exchange and revocation. node:crypto only — no JWT library
// (docs/features/crypto-hygiene.md). Nothing here runs on a timer: the key cache is refreshed by the request that
// finds it stale.
import { createHash, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { APPLE_BUNDLE_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, APPLE_SERVICES_ID, APPLE_TEAM_ID } from '../config.js';

export const APPLE_ISSUER = 'https://appleid.apple.com';
export const APPLE_AUTHORIZE_URL = 'https://appleid.apple.com/auth/authorize';
const TOKEN_URL = 'https://appleid.apple.com/auth/token';
const KEYS_URL = 'https://appleid.apple.com/auth/keys';
const REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
const KEYS_TTL_MS = 60 * 60_000;
const KEYS_REFETCH_GAP_MS = 60_000;
/** Addresses Apple itself hosts: the Hide My Email relay and iCloud's own domains. */
const APPLE_MAIL_DOMAINS = ['privaterelay.appleid.com', 'icloud.com', 'me.com', 'mac.com'];

/** 'web' signs in through the Services ID; 'app' is the iOS app, whose client is its bundle ID. */
export type AppleClient = 'web' | 'app';
export const appleClientId = (client: AppleClient): string => (client === 'web' ? APPLE_SERVICES_ID : APPLE_BUNDLE_ID);

/** Apple refused the token or code (bad, expired, replayed): the person tries again. Anything else is an outage. */
export class AppleVerificationError extends Error {}
const refused = () => new AppleVerificationError('Apple sign-in could not be verified.');

let signing: { source: string; key: KeyObject | null } | null = null;
function signingKey(): KeyObject | null {
  if (!APPLE_PRIVATE_KEY) return null;
  if (signing?.source === APPLE_PRIVATE_KEY) return signing.key;
  let key: KeyObject | null = null;
  try {
    const pem = APPLE_PRIVATE_KEY.includes('-----BEGIN') ? APPLE_PRIVATE_KEY
      : `-----BEGIN PRIVATE KEY-----\n${APPLE_PRIVATE_KEY}\n-----END PRIVATE KEY-----`;
    const parsed = createPrivateKey(pem);
    // Apple's keys are P-256 (ES256). Anything else would sign secrets Apple refuses.
    key = parsed.asymmetricKeyType === 'ec' && parsed.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? parsed : null;
  } catch { key = null; }
  signing = { source: APPLE_PRIVATE_KEY, key };
  return key;
}

/** True when the owner's Apple keys are present and the private key reads as Apple's kind of key. */
export const appleConfigured = (client: AppleClient): boolean =>
  Boolean(APPLE_TEAM_ID && APPLE_KEY_ID && appleClientId(client) && signingKey());

const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/** The client secret Apple asks for: a short-lived ES256 JWT signed with the owner's key, one per client. */
export function appleClientSecret(client: AppleClient, now = Date.now()): string {
  const key = signingKey();
  const subject = appleClientId(client);
  if (!key || !APPLE_TEAM_ID || !APPLE_KEY_ID || !subject) throw new Error('Sign in with Apple is not configured.');
  const issuedAt = Math.floor(now / 1000);
  const content = b64url(JSON.stringify({ alg: 'ES256', kid: APPLE_KEY_ID, typ: 'JWT' })) + '.'
    + b64url(JSON.stringify({ iss: APPLE_TEAM_ID, iat: issuedAt, exp: issuedAt + 300, aud: APPLE_ISSUER, sub: subject }));
  return content + '.' + b64url(sign('sha256', Buffer.from(content), { key, dsaEncoding: 'ieee-p1363' }));
}

let published: { at: number; byKid: Map<string, KeyObject> } | null = null;
let lastFetchAt = 0;
async function loadKeys(now: number) {
  lastFetchAt = now;
  const response = await fetch(KEYS_URL, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error('Apple keys unavailable.');
  const body = await response.json() as { keys?: Array<Record<string, unknown>> };
  const byKid = new Map<string, KeyObject>();
  for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
    if (jwk?.kty !== 'RSA' || typeof jwk.kid !== 'string' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') continue;
    if ((jwk.alg && jwk.alg !== 'RS256') || (jwk.use && jwk.use !== 'sig')) continue;
    try { byKid.set(jwk.kid, createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' })); } catch { /* skip a malformed key */ }
  }
  published = { at: now, byKid };
}
async function publicKeyFor(kid: string): Promise<KeyObject | null> {
  const now = Date.now();
  if (!published || now - published.at > KEYS_TTL_MS) await loadKeys(now);
  let key = published?.byKid.get(kid) ?? null;
  // Apple rotates keys: one fresh read for an unknown kid, at most once a minute.
  if (!key && now - lastFetchAt >= KEYS_REFETCH_GAP_MS) {
    await loadKeys(now);
    key = published?.byKid.get(kid) ?? null;
  }
  return key;
}
/** Tests only: forget the cached keys. */
export function forgetAppleKeys() { published = null; lastFetchAt = 0; }

export interface AppleIdClaims { sub: string; email: string; privateEmail: boolean }
const decode = (part: string): Record<string, unknown> => {
  const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw refused();
  return value as Record<string, unknown>;
};
const isTrue = (value: unknown) => value === true || value === 'true';

/**
 * Verify an Apple ID token: Apple's signature (RS256, by key id), issuer, audience (the Services ID on the web, the
 * bundle ID in the app), expiry, a sane issue time, the subject, the nonce when one was sent, and a verified email.
 * `subjectOnly` is for a second token that only has to name the same person (the native code's): its email, if
 * any, is not read.
 */
export async function verifyAppleIdToken(token: unknown, expected: { audience: string; nonce?: string; subjectOnly?: boolean }): Promise<AppleIdClaims> {
  if (typeof token !== 'string' || !token || token.length > 8192 || !expected.audience) throw refused();
  const parts = token.split('.');
  if (parts.length !== 3) throw refused();
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try { header = decode(parts[0]); claims = decode(parts[1]); } catch { throw refused(); }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) throw refused();
  const key = await publicKeyFor(header.kid);
  if (!key) throw refused();
  if (!verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'))) throw refused();
  const now = Math.floor(Date.now() / 1000);
  const { sub, email } = claims;
  if (claims.iss !== APPLE_ISSUER || claims.aud !== expected.audience ||
      typeof claims.exp !== 'number' || claims.exp <= now || (typeof claims.iat === 'number' && claims.iat > now + 300) ||
      typeof sub !== 'string' || !sub || sub.length > 255 ||
      (expected.nonce !== undefined && claims.nonce !== expected.nonce)) {
    throw refused();
  }
  if (expected.subjectOnly) return { sub, email: '', privateEmail: false };
  if (!isTrue(claims.email_verified) || typeof email !== 'string' || !email.trim() || email.length > 320) throw refused();
  return { sub, email: email.trim().toLowerCase(), privateEmail: isTrue(claims.is_private_email) };
}

/** The native nonce rule: the app sends Apple the SHA-256 (hex) of a secret it shows us only afterwards. */
export const appleNonceHash = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** New accounts only from addresses Apple itself vouches for, as Google's rule takes Gmail and Workspace only. */
export const appleEmailAuthoritative = (email: string): boolean =>
  APPLE_MAIL_DOMAINS.includes(email.slice(email.lastIndexOf('@') + 1).toLowerCase());

export interface AppleTokens { idToken: string; refreshToken: string | null }
/** Redeem an authorization code (once: Apple refuses a code twice). The web passes its registered return URL. */
export async function exchangeAppleCode(client: AppleClient, code: string, redirectUri?: string): Promise<AppleTokens> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ client_id: appleClientId(client), client_secret: appleClientSecret(client), code,
      grant_type: 'authorization_code', ...(redirectUri ? { redirect_uri: redirectUri } : {}) }),
  });
  if (response.status === 400) throw refused();
  if (!response.ok) throw new Error('Apple could not complete authorization.');
  const body = await response.json() as { id_token?: unknown; refresh_token?: unknown };
  if (typeof body.id_token !== 'string' || !body.id_token) throw new Error('Apple did not return identity.');
  const refreshToken = typeof body.refresh_token === 'string' && body.refresh_token && body.refresh_token.length <= 4096 ? body.refresh_token : null;
  return { idToken: body.id_token, refreshToken };
}

/** Revoke a refresh token (the person's Apple authorization for this client). True when Apple accepted it. */
export async function revokeAppleToken(client: AppleClient, refreshToken: string): Promise<boolean> {
  const response = await fetch(REVOKE_URL, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ client_id: appleClientId(client), client_secret: appleClientSecret(client),
      token: refreshToken, token_type_hint: 'refresh_token' }),
  });
  return response.ok;
}

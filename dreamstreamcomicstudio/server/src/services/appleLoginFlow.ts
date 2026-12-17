// Sign in with Apple's short-lived state and the two ways in (docs/features/sign-in-with-apple.md): the web's
// authorization code flow (form_post to our callback) and the iOS app's identity token exchange. The state store is
// googleLoginFlow.ts's, on its own table, so a Google grant is never an Apple one.
// TWIN: saveAppleFlow and readAppleFlow are saveGoogleFlow and readGoogleFlow (googleLoginFlow.ts) on another table. A
// fix to either pair belongs in both, until one provider-parameterized store replaces them (an owner-approved change,
// since it edits Google's sign-in files).
import { createHash, randomBytes } from 'node:crypto';
import { APPLE_BUNDLE_ID, APPLE_LOGIN_REDIRECT_URL, APPLE_SERVICES_ID } from '../config.js';
import { decryptSecret, encryptSecret, isSecureStoreAvailable } from '../lib/secureStore.js';
import { getSupabaseAdmin } from './supabase.js';
import { APP_FLOW_ORIGIN, validGoogleFlowToken } from './googleLoginFlow.js';
import { APPLE_AUTHORIZE_URL, AppleVerificationError, appleConfigured, appleEmailAuthoritative, appleNonceHash,
  exchangeAppleCode, verifyAppleIdToken, type AppleClient } from './appleIdentity.js';
import { cleanName, type AppleLoginIdentity } from './appleLoginAccounts.js';

const TABLE = 'apple_login_flows';
const LIFETIME = 10 * 60_000;
const randomToken = () => randomBytes(32).toString('base64url');
/** The origin a native (iOS app) completion is bound to: Google's marker (one for both providers, on two tables). */
export { APP_FLOW_ORIGIN };
/** Flow tokens, browser secrets and the app's nonce: 32 random bytes, base64url (43 characters). */
export const validAppleFlowToken = validGoogleFlowToken;
interface AuthorizeData { origin: string; nonce: string }
export interface AppleCompletion { identity: AppleLoginIdentity; authoritativeEmail: boolean; origin: string; client: AppleClient; refreshToken: string | null }
interface Stages { authorize: AuthorizeData; complete: AppleCompletion }

/** A user id no account has: the readiness probe's primary-key read of apple_login_private.tokens finds nothing. */
const NO_USER = '00000000-0000-0000-0000-000000000000';

/**
 * Hidden until configured: each way in only with the owner's keys, the secure store and the SQL applied. It runs on
 * every sign-in card (`/status`) and every start, so it only touches indexes: a head read of the flows table and
 * apple_login_tokens for no user (a primary-key read). apple_login.sql is one transaction, so that function answering
 * means lookup_apple_login and the rest are there too. (lookup_apple_login itself would read every auth user for its
 * email check.)
 */
export async function appleLoginReadiness(): Promise<{ web: boolean; native: boolean }> {
  const web = appleConfigured('web') && APPLE_LOGIN_REDIRECT_URL.startsWith('https://');
  const native = appleConfigured('app');
  if ((!web && !native) || !isSecureStoreAvailable()) return { web: false, native: false };
  const db = getSupabaseAdmin();
  const [flows, tokens] = await Promise.all([
    db.from(TABLE).select('id_hash', { head: true }).limit(1),
    db.rpc('apple_login_tokens', { p_user: NO_USER }),
  ]);
  const ready = !flows.error && !tokens.error;
  return { web: ready && web, native: ready && native };
}

export async function saveAppleFlow<K extends keyof Stages>(stage: K, data: Stages[K], challenge: string, previousExpiry?: string): Promise<string> {
  const expiry = Math.min(Date.now() + LIFETIME, previousExpiry ? Date.parse(previousExpiry) : Infinity);
  if (!(expiry > Date.now())) throw new Error('Apple sign-in state expired.');
  const token = randomToken();
  const id = createHash('sha256').update(token).digest('hex');
  const encrypted = encryptSecret(JSON.stringify(data));
  if (!encrypted) throw new Error('Apple login storage is unavailable.');
  const db = getSupabaseAdmin();
  const { error } = await db.from(TABLE).insert({
    stage, id_hash: id, browser_challenge: challenge, ...encrypted, expires_at: new Date(expiry).toISOString(),
  });
  if (error) throw new Error('Could not save sign-in state.');
  // Every new attempt also retires abandoned ones. Expired rows cannot be redeemed.
  await db.from(TABLE).delete().lt('expires_at', new Date().toISOString());
  return token;
}

export async function readAppleFlow<K extends keyof Stages>(stage: K, token: string, consume: boolean, challenge?: string): Promise<{ data: Stages[K]; challenge: string; expiresAt: string } | null> {
  if (!validAppleFlowToken(token)) return null;
  const table = getSupabaseAdmin().from(TABLE);
  const columns = 'ciphertext,iv,browser_challenge,expires_at';
  const query = consume ? table.delete().select(columns) : table.select(columns);
  const filter = query.eq('id_hash', createHash('sha256').update(token).digest('hex')).eq('stage', stage).gt('expires_at', new Date().toISOString());
  if (challenge) filter.eq('browser_challenge', challenge);
  const { data, error } = await filter.maybeSingle();
  if (error) throw new Error('Could not read sign-in state.');
  if (!data) return null;
  const decoded = decryptSecret(data.ciphertext, data.iv);
  if (!decoded) throw new Error('Could not read sign-in state.');
  return { data: JSON.parse(decoded) as Stages[K], challenge: data.browser_challenge, expiresAt: data.expires_at };
}

/** Apple's authorize URL. Name and email need form_post; the scope is spelled with %20, as Apple documents it. */
export async function appleAuthorization(origin: string, challenge: string): Promise<string> {
  const nonce = randomToken();
  const state = await saveAppleFlow('authorize', { origin, nonce }, challenge);
  const query: Record<string, string> = {
    client_id: APPLE_SERVICES_ID, redirect_uri: APPLE_LOGIN_REDIRECT_URL, response_type: 'code',
    response_mode: 'form_post', scope: 'name email', state, nonce,
  };
  return APPLE_AUTHORIZE_URL + '?' + Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

/** The first-authorization `user` field Apple posts with the code: only its name is read, and only as a hint. */
export function namesFromAppleForm(user: unknown): { firstName?: string; lastName?: string } {
  if (typeof user !== 'string' || !user || user.length > 2048) return {};
  try {
    const name = (JSON.parse(user) as { name?: { firstName?: unknown; lastName?: unknown } })?.name;
    const firstName = cleanName(name?.firstName);
    const lastName = cleanName(name?.lastName);
    return { ...(firstName ? { firstName } : {}), ...(lastName ? { lastName } : {}) };
  } catch { return {}; }
}

function completion(claims: { sub: string; email: string; privateEmail: boolean }, names: { firstName?: string; lastName?: string },
  origin: string, client: AppleClient, refreshToken: string | null): AppleCompletion {
  return {
    origin, client, refreshToken,
    identity: { sub: claims.sub, email: claims.email, privateEmail: claims.privateEmail, ...names },
    authoritativeEmail: appleEmailAuthoritative(claims.email),
  };
}

/** The web callback: redeem the code with the Services ID and check the ID token against this attempt's nonce. */
export async function exchangeAppleWeb(code: string, state: AuthorizeData, user: unknown): Promise<AppleCompletion> {
  const tokens = await exchangeAppleCode('web', code, APPLE_LOGIN_REDIRECT_URL);
  const claims = await verifyAppleIdToken(tokens.idToken, { audience: APPLE_SERVICES_ID, nonce: state.nonce });
  return completion(claims, namesFromAppleForm(user), state.origin, 'web', tokens.refreshToken);
}

export interface NativeAppleSignIn { identityToken: unknown; authorizationCode: unknown; nonce: unknown; givenName?: unknown; familyName?: unknown }
/**
 * The iOS app's exchange. The identity token must be for the bundle ID and carry SHA-256(nonce); the authorization
 * code is then redeemed with Apple, which accepts a code once, so a replayed request fails, and which returns the
 * refresh token kept for revocation. Its ID token must name the same person.
 */
export async function exchangeAppleNative(input: NativeAppleSignIn): Promise<AppleCompletion> {
  const { identityToken, authorizationCode, nonce } = input;
  if (!validAppleFlowToken(nonce) || typeof authorizationCode !== 'string' || !authorizationCode || authorizationCode.length > 4096) {
    throw new AppleVerificationError('Apple sign-in could not be verified.');
  }
  const claims = await verifyAppleIdToken(identityToken, { audience: APPLE_BUNDLE_ID, nonce: appleNonceHash(nonce) });
  const tokens = await exchangeAppleCode('app', authorizationCode);
  const redeemed = await verifyAppleIdToken(tokens.idToken, { audience: APPLE_BUNDLE_ID, subjectOnly: true });
  if (redeemed.sub !== claims.sub) throw new AppleVerificationError('Apple sign-in could not be verified.');
  const firstName = cleanName(input.givenName);
  const lastName = cleanName(input.familyName);
  return completion(claims, { ...(firstName ? { firstName } : {}), ...(lastName ? { lastName } : {}) }, APP_FLOW_ORIGIN, 'app', tokens.refreshToken);
}

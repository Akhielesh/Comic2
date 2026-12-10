// Sign in with Apple accounts: the same rules as googleLoginAccounts.ts, never weaker. An Apple subject signs in only
// to the account it created; an address already in use is a conflict (no linking by email); a new account needs
// the same profile; an account with two-step sign-in is refused; the session is the same one-time magic-link hash.
// TWIN: lookup, validatedProfile and issueAppleSession are googleLoginAccounts.ts's with Apple's subject key and lookup
// function. A new session check (ban, confirmation, two-step, assurance level, the creation race) added to either
// file belongs in both.
import { lookupHandles } from './usernames.js';
import { getSupabaseAdmin } from './supabase.js';
import { dobProblem, USERNAME_REGEX } from './signupValidation.js';
import { decryptSecret, encryptSecret } from '../lib/secureStore.js';
import { appleConfigured, revokeAppleToken, type AppleClient } from './appleIdentity.js';

/** Only claims verified from an Apple ID token; the names are Apple's first-sign-in hint and only fill a profile. */
export interface AppleLoginIdentity { sub: string; email: string; firstName?: string; lastName?: string; privateEmail?: boolean }
export interface AppleLoginProfile {
  username: string; firstName: string; lastName?: string; dob: string; acceptedTerms: boolean;
  referralCode?: string; signupSource?: 'comic_studio';
}
/** The refresh token from this sign-in, kept (encrypted) so a deleted account's Apple authorization can be revoked. */
export interface AppleGrantToken { client: AppleClient; refreshToken: string | null }
type Failure = 'needs-profile' | 'email-conflict' | 'invalid-profile' | 'unavailable' | 'username-taken' | 'identity-mismatch';

export class AppleLoginAccountError extends Error {
  constructor(readonly code: Failure, message: string) { super(message); }
}

type Account = { bound_id: string | null; login_email: string | null; email_in_use: boolean };
const unavailable = () => new AppleLoginAccountError('unavailable', 'Apple sign-in is temporarily unavailable. Try again or use email.');
const conflict = () => new AppleLoginAccountError('email-conflict', 'This address already has a DreamStream account. Use your existing sign-in method.');
const mismatch = () => new AppleLoginAccountError('identity-mismatch', 'Please sign in with the email address currently associated with your DreamStream account.');

async function lookup(identity: AppleLoginIdentity): Promise<Account> {
  if (!identity || typeof identity.sub !== 'string' || !identity.sub || identity.sub.length > 255 ||
    typeof identity.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email) || identity.email.length > 320) throw mismatch();
  const { data, error } = await getSupabaseAdmin().rpc('lookup_apple_login', { p_subject: identity.sub, p_email: identity.email }).single();
  if (error || !data) throw unavailable();
  const row = data as Account;
  if (row.bound_id && row.login_email?.toLowerCase() !== identity.email.toLowerCase()) throw mismatch();
  return row;
}

export async function resolveAppleAccount(identity: AppleLoginIdentity): Promise<'bound' | 'needs-profile' | 'email-conflict'> {
  const account = await lookup(identity);
  return account.bound_id ? 'bound' : account.email_in_use ? 'email-conflict' : 'needs-profile';
}

/** One line of a name: no control characters, single spaces, at most 100 characters (the profile's limit). */
export function cleanName(value: unknown): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).trim();
}

function validatedProfile(profile?: AppleLoginProfile) {
  if (!profile) throw new AppleLoginAccountError('needs-profile', 'Finish your profile to create your account.');
  const username = typeof profile.username === 'string' ? profile.username.trim() : '';
  const firstName = typeof profile.firstName === 'string' ? profile.firstName.trim() : '';
  const lastName = cleanName(profile.lastName);
  const dob = typeof profile.dob === 'string' ? profile.dob : '';
  const error = !USERNAME_REGEX.test(username) ? 'Choose a username of 3–20 letters, numbers, or underscores.'
    : !firstName || firstName.length > 100 ? 'Enter a first name of up to 100 characters.'
    : dobProblem(dob) ?? (profile.acceptedTerms !== true ? 'Accept the terms to create your account.' : null);
  if (error) throw new AppleLoginAccountError('invalid-profile', error);
  return { username, first_name: firstName, ...(lastName ? { last_name: lastName } : {}), dob, terms_accepted: true, marketing_consent: false, email_pref_marketing: false };
}

/** Keep the newest refresh token for this client. Best effort: a failure never blocks the sign-in it came with. */
async function keepRefreshToken(userId: string, subject: string, token?: AppleGrantToken) {
  if (!token?.refreshToken) return;
  try {
    const sealed = encryptSecret(token.refreshToken);
    if (!sealed) throw new Error('secure store unavailable');
    const { data, error } = await getSupabaseAdmin().rpc('save_apple_login_token', {
      p_user: userId, p_subject: subject, p_client: token.client, p_ciphertext: sealed.ciphertext, p_iv: sealed.iv,
    });
    if (error || data !== true) throw new Error('not saved');
  } catch {
    // No ids, addresses or tokens in logs. An older token for the account, if any, still revokes its authorization.
    console.warn('[apple-login] the Apple refresh token was not kept');
  }
}

export async function issueAppleSession(identity: AppleLoginIdentity, profile?: AppleLoginProfile, token?: AppleGrantToken): Promise<{ tokenHash: string }> {
  const admin = getSupabaseAdmin();
  let account = await lookup(identity);
  if (!account.bound_id) {
    if (account.email_in_use) throw conflict();
    const metadata = validatedProfile(profile);
    const referralCode = profile?.referralCode;
    const result = await admin.auth.admin.createUser({
      email: identity.email, email_confirm: true, user_metadata: { ...metadata, ...(profile?.signupSource === 'comic_studio' ? { signup_source: 'comic_studio' } : {}) },
      app_metadata: { dreamstream_apple_sub: identity.sub,
        ...(typeof referralCode === 'string' && /^[0-9a-f]{32}$/.test(referralCode) ? { dreamstream_referral_code: referralCode } : {}) }
    });
    // A retry may race the first insert. Its subject binding, never its email alone, determines ownership.
    account = await lookup(identity);
    if (!account.bound_id) {
      if (account.email_in_use) throw conflict();
      if (result.error) {
        const handles = await lookupHandles(admin, [metadata.username]);
        if (handles.has(metadata.username.toLowerCase())) throw new AppleLoginAccountError('username-taken', 'That username is taken. Choose another.');
      }
      throw unavailable();
    }
    if (result.data.user && result.data.user.id !== account.bound_id) throw mismatch();
  }
  const { data: verified, error: userError } = await admin.auth.admin.getUserById(account.bound_id);
  const user = verified?.user;
  if (userError || !user || !user.email_confirmed_at || user.app_metadata?.dreamstream_apple_sub !== identity.sub ||
    user.email?.toLowerCase() !== identity.email.toLowerCase() || (user.banned_until && Date.parse(user.banned_until) > Date.now())) throw mismatch();
  // Neither Apple route can complete a factor challenge. Do not issue an AAL1 session for an enrolled account.
  const factors = await admin.auth.admin.mfa.listFactors({ userId: user.id });
  if (factors.error || !Array.isArray(factors.data?.factors)) throw unavailable();
  if (factors.data.factors.some(factor => factor.status === 'verified')) {
    throw new AppleLoginAccountError('identity-mismatch', 'Use your existing two-step sign-in to access this account.');
  }
  await keepRefreshToken(user.id, identity.sub, token);
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email! });
  if (error || !data.properties?.hashed_token) throw unavailable();
  if (data.user?.id !== account.bound_id || data.user.app_metadata?.dreamstream_apple_sub !== identity.sub) throw mismatch();
  return { tokenHash: data.properties.hashed_token };
}

/**
 * What revoking an account's Sign in with Apple authorization came to. Only 'failed' asks for another pass; every
 * other outcome lets the account-deletion purge carry on and delete the account.
 * - 'revoked': every kept token was revoked.
 * - 'none': nothing to revoke (never signed in with Apple, or the Apple SQL was never applied).
 * - 'unrevocable': a kept token can never be revoked from here, whatever a later pass does: the owner removed the
 *   Apple keys, the secure store's key changed so the token no longer opens, or the row names an unknown client.
 * - 'failed': Apple, the network or the database failed for now: try again on the purge's next pass.
 */
export type AppleRevocation = 'revoked' | 'none' | 'unrevocable' | 'failed';

/**
 * Revoke an account's Sign in with Apple authorization, as Apple requires when an account is deleted. For the
 * account-deletion purge: call it BEFORE deleting the auth user (the token rows go with the user), retry the pass
 * only on 'failed', and delete the account on any other outcome (AppleRevocation). Idempotent: Apple accepts a
 * token revoked twice. A passing failure on one token wins over a permanent one on another, so the next pass still
 * revokes what it can.
 */
export async function revokeAppleSignIn(userId: string): Promise<AppleRevocation> {
  const { data, error } = await getSupabaseAdmin().rpc('apple_login_tokens', { p_user: userId });
  if (error) return (error as { code?: string }).code === 'PGRST202' ? 'none' : 'failed';
  const rows = (Array.isArray(data) ? data : []) as Array<{ client: string; ciphertext: string; iv: string }>;
  if (!rows.length) return 'none';
  let failed = false;
  let unrevocable = 0;
  for (const row of rows) {
    const client: AppleClient | null = row.client === 'web' || row.client === 'app' ? row.client : null;
    const refreshToken = client ? decryptSecret(row.ciphertext, row.iv) : null;
    if (!client || !refreshToken || !appleConfigured(client)) { unrevocable += 1; continue; }
    try { if (!await revokeAppleToken(client, refreshToken)) failed = true; } catch { failed = true; }
  }
  if (failed) return 'failed';
  if (!unrevocable) return 'revoked';
  // A count only: no ids, addresses or tokens in logs.
  console.warn(`[apple-login] ${unrevocable} Apple authorization(s) could not be revoked: the Apple keys or the secure store's key changed, or the client is unknown`);
  return 'unrevocable';
}

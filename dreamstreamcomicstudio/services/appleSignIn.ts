// Continue with Apple on the web (docs/features/sign-in-with-apple.md): googleSignIn.ts's flow for Apple. The tab keeps
// a secret; the backend gets only its hash, Apple posts back to the backend, and the tab finishes with a one-time
// grant from the URL fragment, so only the tab that started can finish. The session is the same magic-link hash.
// TWIN: googleSignIn.ts with Apple's storage key and paths; a fix to the attempt or its finish belongs in both.
import { AUTH_WORKSPACE_PATHS, authWorkspace, type AuthWorkspace } from '../shared/authWorkspace';
import { FRAMED_LINK_MESSAGE, inFrame } from './authLink';
import { buildApiUrl } from './clientConfig';
import { getSignupReferralCode } from './memberReferrals';
import { supabase } from './supabase';

const KEY = 'ds.appleSignIn.attempt';
interface Attempt { secret: string; at: number; workspace?: AuthWorkspace; referralCode?: string; grant?: string }
export interface AppleProfile { username: string; firstName: string; lastName?: string; dob: string; acceptedTerms: boolean }
/** What the profile step shows: Apple's first-time name (if any) and the address, which may be a Hide My Email relay. */
export interface AppleProfilePrompt { firstName: string; lastName: string; email: string; privateEmail: boolean }
export type AppleCompletion = ({ needsProfile: true } & AppleProfilePrompt) | { needsProfile: false; destination: string | null };
const expired = 'This Apple sign-in has expired. Continue with Apple again.';
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const validToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

function read(): Attempt | null {
  try {
    const attempt = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (validToken(attempt?.secret) && Date.now() >= attempt.at && Date.now() - attempt.at < 25 * 60_000) return attempt;
  } catch { /* Missing or blocked tab storage. */ }
  return null;
}
export function cancelAppleSignIn() {
  try { sessionStorage.removeItem(KEY); } catch { /* Already unavailable. */ }
}
function save(attempt: Attempt) {
  try { sessionStorage.setItem(KEY, JSON.stringify(attempt)); }
  catch { throw new Error('Allow this site to use tab storage to sign in with Apple, or choose email.'); }
}
async function post(path: string, body: unknown) {
  const response = await fetch(buildApiUrl('/api/auth/apple/' + path), {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(20_000),
  });
  return { response, data: await response.json() };
}

/** True only when the backend has the owner's Apple keys and the sign-in tables (the button is hidden otherwise). */
export async function appleSignInAvailable(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(buildApiUrl('/api/auth/apple/status'), { signal, cache: 'no-store', redirect: 'error' });
    return response.ok && (await response.json()).enabled === true;
  } catch { return false; }
}

export async function startAppleSignIn(workspace?: AuthWorkspace, captchaToken?: string): Promise<void> {
  if (inFrame()) throw new Error(FRAMED_LINK_MESSAGE);
  const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const referralCode = getSignupReferralCode() ?? undefined;
  save({ secret, workspace, referralCode, at: Date.now() });
  try {
    const { response, data } = await post('start', { browserChallenge: base64url(new Uint8Array(hash)), captchaToken });
    if (!response.ok) throw new Error(data.message || 'Apple sign-in could not start.');
    const url = new URL(data.authorizationUrl);
    if (url.origin !== 'https://appleid.apple.com' || url.pathname !== '/auth/authorize') throw new Error('Apple sign-in could not start.');
    window.location.assign(url.href);
  } catch (err) { cancelAppleSignIn(); throw err; }
}

/** Only the same tab can finish. Remove the opaque return handle from the location immediately. */
export function pendingAppleSignIn(): 'ready' | 'error' | null {
  const url = new URL(window.location.href);
  // AuthPage mounts during App's view restoration, before ?view=auth is re-synced.
  if (url.pathname !== '/') return null;
  const params = new URLSearchParams(url.hash.slice(1));
  if (!params.has('apple_finish') && !params.has('apple_error')) return read()?.grant ? 'ready' : null;
  url.hash = '';
  window.history.replaceState({}, '', url);
  const attempt = read();
  const grant = params.get('apple_finish');
  if (!attempt || !validToken(grant)) { cancelAppleSignIn(); return 'error'; }
  save({ ...attempt, grant });
  return 'ready';
}

export async function completeAppleSignIn(profile?: AppleProfile): Promise<AppleCompletion> {
  if (inFrame()) throw new Error(FRAMED_LINK_MESSAGE);
  const attempt = read();
  if (!attempt?.grant) throw new Error(expired);
  const { response, data } = await post('complete', {
    browserSecret: attempt.secret, grant: attempt.grant,
    ...(profile ? { profile: { ...profile, referralCode: attempt.referralCode } } : {}),
  });
  if (!response.ok) {
    if (validToken(data.grant)) save({ ...attempt, grant: data.grant });
    else if (response.status < 500) cancelAppleSignIn();
    throw Object.assign(new Error(data.message || 'Apple sign-in could not finish.'), { code: data.code });
  }
  if (data.needsProfile === true) {
    return { needsProfile: true, email: data.email, firstName: data.firstName || '', lastName: data.lastName || '', privateEmail: data.privateEmail === true };
  }
  if (typeof data.tokenHash !== 'string' || !data.tokenHash) throw new Error(expired);
  cancelAppleSignIn();
  const { error } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: data.tokenHash });
  if (error) throw new Error('We could not finish signing in. Continue with Apple again.');
  const workspace = authWorkspace(attempt.workspace);
  return { needsProfile: false, destination: workspace ? AUTH_WORKSPACE_PATHS[workspace] : null };
}

// Sign in with Apple (docs/features/sign-in-with-apple.md): googleLogin.ts's routes for Apple, plus the iOS app's
// identity token exchange. Hidden until configured; mounted at /api/auth/apple with Google's rate limit, and the
// form_post callback mounted before CORS (server/src/index.ts).
// TWIN: /start, complete() and finishAppleAuthorization's grant rules are googleLogin.ts's start(), complete() and
// finishGoogleAuthorization (whose start() and complete() also serve the iOS app's Google flow); a change to their
// origin, challenge, captcha or grant rules belongs in both.
import { COMICS_ORIGIN } from '../../../services/productHost.js';
import { Router, type Request, type Response } from 'express';
import { LINK_ORIGIN_ALLOWLIST } from '../services/authEmailLinks.js';
import { turnstileConfigured, verifyTurnstile } from '../services/turnstile.js';
import { browserChallenge } from '../services/googleLoginFlow.js';
import { AppleVerificationError } from '../services/appleIdentity.js';
import { AppleLoginAccountError, issueAppleSession, resolveAppleAccount, type AppleLoginProfile } from '../services/appleLoginAccounts.js';
import { APP_FLOW_ORIGIN, appleAuthorization, appleLoginReadiness, exchangeAppleNative, exchangeAppleWeb, readAppleFlow,
  saveAppleFlow, validAppleFlowToken } from '../services/appleLoginFlow.js';

export const appleLoginRouter = Router();
const retry = 'Apple sign-in could not finish. Start again or continue with email.';
const expired = 'This sign-in has expired. Continue with Apple again.';
const unverified = 'Apple sign-in could not be verified. Try again.';
const notAuthoritative = 'Please use email signup so we can verify this address directly.';
const failed = (res: Response, status: number, message = retry) => res.status(status).json({ message });
appleLoginRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

/** `enabled`: the web button. `native`: the iOS app's exchange. Each true only with the owner's keys and the SQL. */
appleLoginRouter.get('/status', async (_req, res) => {
  try {
    const ready = await appleLoginReadiness();
    res.json({ enabled: ready.web, native: ready.native });
  } catch { res.json({ enabled: false, native: false }); }
});

appleLoginRouter.post('/start', async (req, res) => {
  try {
    const origin = req.get('origin') || '';
    if (!LINK_ORIGIN_ALLOWLIST.includes(origin) || !validAppleFlowToken(req.body?.browserChallenge)) return failed(res, 400);
    if (!(await appleLoginReadiness()).web) return failed(res, 503);
    const token = typeof req.body?.captchaToken === 'string' ? req.body.captchaToken : '';
    if (turnstileConfigured() && (!token || !await verifyTurnstile(token, req.ip))) return failed(res, 400, 'Complete the verification challenge and try again.');
    return res.json({ authorizationUrl: await appleAuthorization(origin, req.body.browserChallenge) });
  } catch { return failed(res, 503); }
});

/**
 * Apple's return URL. Apple's page POSTs the form here (response_mode=form_post) from https://appleid.apple.com:
 * the one-time state row is the only credential. Only an opaque grant leaves, in the fragment, to the origin that
 * started the attempt; a cancel or any failure lands as `apple_error=1`.
 */
export async function finishAppleAuthorization(req: Request, res: Response) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  try {
    const form = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const state = await readAppleFlow('authorize', typeof form.state === 'string' ? form.state : '', true);
    if (!state || !LINK_ORIGIN_ALLOWLIST.includes(state.data.origin)) return res.status(400).type('text').send(retry);
    const destination = new URL('/?view=auth', state.data.origin);
    try {
      const code = form.code;
      if (typeof code !== 'string' || !code || code.length > 4096 || form.error) throw new Error('Cancelled');
      const completion = await exchangeAppleWeb(code, state.data, form.user);
      const grant = await saveAppleFlow('complete', completion, state.challenge);
      destination.hash = new URLSearchParams({ apple_finish: grant }).toString();
    } catch { destination.hash = 'apple_error=1'; }
    return res.redirect(303, destination.href);
  } catch { return res.status(503).type('text').send(retry); }
}

/** Google's /complete, for both ways in: the web passes its exact Origin, the app the native marker. */
async function complete(res: Response, input: { grant: unknown; secret: unknown; profile: unknown; origin: string }) {
  const { grant, secret, origin } = input;
  if (!validAppleFlowToken(grant) || !validAppleFlowToken(secret)) return failed(res, 400);
  const profile = input.profile && typeof input.profile === 'object' ? input.profile as AppleLoginProfile : undefined;
  const challenge = browserChallenge(secret);
  try {
    const found = await readAppleFlow('complete', grant, false, challenge);
    if (!found || found.data.origin !== origin) return failed(res, 410, expired);
    const { identity, authoritativeEmail, client, refreshToken } = found.data;
    const account = await resolveAppleAccount(identity);
    if (account === 'email-conflict') return res.status(409).json({ code: 'email-conflict', message: 'This email already has an account. Use your existing sign-in method.' });
    if (account === 'needs-profile') {
      if (!authoritativeEmail) return failed(res, 400, notAuthoritative);
      if (!profile) return res.json(profilePrompt(found.data.identity));
    }
    // Atomic DELETE ... RETURNING prevents two racing submissions minting two sessions.
    if (!await readAppleFlow('complete', grant, true, challenge)) return failed(res, 410);
    try {
      const signup = account === 'needs-profile' ? { ...profile!, signupSource: origin === COMICS_ORIGIN ? 'comic_studio' as const : undefined } : undefined;
      return res.json(await issueAppleSession(identity, signup, { client, refreshToken }));
    } catch (error) {
      if (error instanceof AppleLoginAccountError && ['invalid-profile', 'username-taken'].includes(error.code)) {
        const replacement = await saveAppleFlow('complete', found.data, challenge, found.expiresAt);
        return res.status(422).json({ code: error.code, message: error.message, grant: replacement });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof AppleLoginAccountError) return res.status(error.code === 'unavailable' ? 503 : 409).json({ code: error.code, message: error.message });
    return failed(res, 503);
  }
}

const profilePrompt = (identity: { email: string; firstName?: string; lastName?: string; privateEmail?: boolean }) => ({
  needsProfile: true, firstName: identity.firstName || '', lastName: identity.lastName || '', email: identity.email,
  privateEmail: identity.privateEmail === true,
});

appleLoginRouter.post('/complete', async (req, res) => {
  const origin = req.get('origin') || '';
  if (!LINK_ORIGIN_ALLOWLIST.includes(origin)) return failed(res, 400);
  const { grant, browserSecret, profile } = req.body ?? {};
  return complete(res, { grant, secret: browserSecret, profile, origin });
});

/**
 * The iOS app: `{ identityToken, authorizationCode, nonce, givenName?, familyName? }` from the native Sign in with
 * Apple sheet, where the request's nonce was SHA-256(nonce) in hex. A returning person gets the web's session
 * (`{ tokenHash }`); a new one gets the profile prompt with a grant for `/native/complete`, bound to the same nonce.
 */
appleLoginRouter.post('/native', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (!validAppleFlowToken(body.nonce) || typeof body.identityToken !== 'string' || typeof body.authorizationCode !== 'string') return failed(res, 400, unverified);
  try {
    if (!(await appleLoginReadiness()).native) return failed(res, 503);
    let found;
    try {
      found = await exchangeAppleNative({ identityToken: body.identityToken, authorizationCode: body.authorizationCode,
        nonce: body.nonce, givenName: body.givenName, familyName: body.familyName });
    } catch (error) {
      return error instanceof AppleVerificationError ? failed(res, 400, unverified) : failed(res, 503);
    }
    const account = await resolveAppleAccount(found.identity);
    if (account === 'email-conflict') return res.status(409).json({ code: 'email-conflict', message: 'This email already has an account. Use your existing sign-in method.' });
    if (account === 'bound') return res.json(await issueAppleSession(found.identity, undefined, { client: found.client, refreshToken: found.refreshToken }));
    if (!found.authoritativeEmail) return failed(res, 400, notAuthoritative);
    const grant = await saveAppleFlow('complete', found, browserChallenge(body.nonce));
    return res.json({ ...profilePrompt(found.identity), grant });
  } catch (error) {
    if (error instanceof AppleLoginAccountError) return res.status(error.code === 'unavailable' ? 503 : 409).json({ code: error.code, message: error.message });
    return failed(res, 503);
  }
});

appleLoginRouter.post('/native/complete', async (req, res) => {
  const { grant, nonce, profile } = req.body ?? {};
  return complete(res, { grant, secret: nonce, profile, origin: APP_FLOW_ORIGIN });
});

// Google sign-in (docs/features/google-sign-in.md): the web's routes, and the iOS app's browser-sheet flow (owner
// decision 31) on the same state store, checks and account rules. The app's attempt is bound to APP_FLOW_ORIGIN and
// its secret, and Google's callback sends it back to the app's fixed return URL.
// TWIN: appleLogin.ts mirrors start() in its /start handler, and complete() and the callback's grant rules in its own
// complete() and finishAppleAuthorization; a change to their origin, challenge, captcha or grant rules belongs in both.
import { COMICS_ORIGIN } from '../../../services/productHost.js';
import { Router, type Request, type Response } from 'express';
import { LINK_ORIGIN_ALLOWLIST } from '../services/authEmailLinks.js';
import { turnstileConfigured, verifyTurnstile } from '../services/turnstile.js';
import { GoogleLoginAccountError, issueGoogleSession, resolveGoogleAccount, type GoogleLoginProfile } from '../services/googleLoginAccounts.js';
import { APP_FLOW_ORIGIN, GOOGLE_APP_RETURN_URL, browserChallenge, exchangeGoogleIdentity, googleAuthorization, loginAvailable,
  readGoogleFlow, saveGoogleFlow, validGoogleFlowToken } from '../services/googleLoginFlow.js';

export const googleLoginRouter = Router();
const retry = 'Google sign-in could not finish. Start again or continue with email.';
const failed = (res: Response, status: number, message = retry) => res.status(status).json({ message });
googleLoginRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

/**
 * `enabled`: the web button. `native`: the iOS app's button. The app's flow needs nothing the web's does not (the same
 * OAuth client and registered callback; its return URL is a constant), so both follow the one readiness check.
 */
googleLoginRouter.get('/status', async (_req, res) => {
  try {
    const ready = await loginAvailable();
    res.json({ enabled: ready, native: ready });
  } catch { res.json({ enabled: false, native: false }); }
});

/** Both ways in: the web passes its allowlisted Origin, the app the native marker. Same challenge and captcha rules. */
async function start(req: Request, res: Response, origin: string, challenge: unknown) {
  try {
    if (!validGoogleFlowToken(challenge)) return failed(res, 400);
    if (!await loginAvailable()) return failed(res, 503);
    const token = typeof req.body?.captchaToken === 'string' ? req.body.captchaToken : '';
    if (turnstileConfigured() && (!token || !await verifyTurnstile(token, req.ip))) return failed(res, 400, 'Complete the verification challenge and try again.');
    return res.json({ authorizationUrl: await googleAuthorization(origin, challenge) });
  } catch { return failed(res, 503); }
}

googleLoginRouter.post('/start', async (req, res) => {
  const origin = req.get('origin') || '';
  if (!LINK_ORIGIN_ALLOWLIST.includes(origin)) return failed(res, 400);
  return start(req, res, origin, req.body?.browserChallenge);
});

/**
 * The iOS app: `{ appChallenge, captchaToken }`, where appChallenge = base64url(SHA-256(appSecret)) and appSecret stays
 * in the app for this attempt. No Origin (a native request sends none). The answer's authorizationUrl opens in
 * ASWebAuthenticationSession.
 */
googleLoginRouter.post('/native/start', async (req, res) => start(req, res, APP_FLOW_ORIGIN, req.body?.appChallenge));

/** Where an attempt goes back to: the app's fixed return URL, or the allowlisted web origin that started it. */
function googleReturnAddress(origin: string): URL | null {
  if (origin === APP_FLOW_ORIGIN) return new URL(GOOGLE_APP_RETURN_URL);
  return LINK_ORIGIN_ALLOWLIST.includes(origin) ? new URL('/?view=auth', origin) : null;
}

/** Reuse the Google Console-registered URI. Connector consent uses separate unprefixed state. */
export async function finishGoogleAuthorization(req: Request, res: Response) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  try {
    const state = await readGoogleFlow('authorize', String(req.query.state || '').slice('login.'.length), true);
    const destination = state ? googleReturnAddress(state.data.origin) : null;
    if (!state || !destination) return res.status(400).type('text').send(retry);
    try {
      const code = req.query.code;
      if (typeof code !== 'string' || !code || code.length > 4096 || req.query.error) throw new Error('Cancelled');
      const identity = await exchangeGoogleIdentity(code, state.data);
      const grant = await saveGoogleFlow('complete', identity, state.challenge);
      destination.hash = new URLSearchParams({ google_finish: grant }).toString();
    } catch { destination.hash = 'google_error=1'; }
    return res.redirect(303, destination.href);
  } catch { return res.status(503).type('text').send(retry); }
}

/** The web's /complete, for both ways in: the web passes its exact Origin, the app the native marker. */
async function complete(res: Response, input: { grant: unknown; secret: unknown; profile?: GoogleLoginProfile; origin: string }) {
  const { grant, secret, profile, origin } = input;
  if (!validGoogleFlowToken(grant) || !validGoogleFlowToken(secret)) return failed(res, 400);
  const challenge = browserChallenge(secret);
  try {
    const found = await readGoogleFlow('complete', grant, false, challenge);
    if (!found || found.data.origin !== origin) return failed(res, 410, 'This sign-in has expired. Continue with Google again.');
    const { identity, authoritativeEmail } = found.data;
    const account = await resolveGoogleAccount(identity);
    if (account === 'email-conflict') return res.status(409).json({ code: 'email-conflict', message: 'This email already has an account. Use your existing sign-in method.' });
    if (account === 'needs-profile') {
      if (!authoritativeEmail) return failed(res, 400, 'Please use email signup so we can verify this address directly.');
      if (!profile) return res.json({ needsProfile: true, firstName: identity.firstName || '', email: identity.email });
    }
    // Atomic DELETE ... RETURNING prevents two racing submissions minting two sessions.
    if (!await readGoogleFlow('complete', grant, true, challenge)) return failed(res, 410);
    try {
      return res.json(await issueGoogleSession(identity, account === 'needs-profile' ? { ...profile!, signupSource: origin === COMICS_ORIGIN ? 'comic_studio' as const : undefined } : undefined));
    } catch (error) {
      if (error instanceof GoogleLoginAccountError && ['invalid-profile','username-taken'].includes(error.code)) {
        const replacement = await saveGoogleFlow('complete', found.data, challenge, found.expiresAt);
        return res.status(422).json({ code: error.code, message: error.message, grant: replacement });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof GoogleLoginAccountError) return res.status(error.code === 'unavailable' ? 503 : 409).json({ code: error.code, message: error.message });
    return failed(res, 503);
  }
}

googleLoginRouter.post('/complete', async (req, res) => {
  const origin = req.get('origin') || '';
  if (!LINK_ORIGIN_ALLOWLIST.includes(origin)) return failed(res, 400);
  const { grant, browserSecret, profile } = req.body ?? {};
  return complete(res, { grant, secret: browserSecret, profile, origin });
});

/** The iOS app: `{ grant, appSecret, profile? }`, the grant from the return URL's fragment and this attempt's secret. */
googleLoginRouter.post('/native/complete', async (req, res) => {
  const { grant, appSecret, profile } = req.body ?? {};
  return complete(res, { grant, secret: appSecret, profile, origin: APP_FLOW_ORIGIN });
});

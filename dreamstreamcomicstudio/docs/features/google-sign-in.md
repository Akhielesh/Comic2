# Google sign-in

Continue with Google signs people in and up on the web, and, since owner decision 31 (2026-12-11), in the iOS app
through the system's browser sheet. Both ways in use one state store, one set of Google checks and one set of account
rules; email sign-in, sessions, sign-up rules, referrals and invites are the same for everyone. Sign in with Apple
([sign-in-with-apple.md](sign-in-with-apple.md)) is built on the same pattern.

## What people see

- **On the web**, Continue with Google sits on the sign-in and sign-up card (`components/AuthPage.tsx`) only while
  `GET /api/auth/google/status` says `enabled`. Pressing it asks for the verification challenge first when Turnstile is
  on, then goes to Google's account chooser (every time: `prompt=select_account`).
- **In the iOS app**, the native sign-in screen offers Continue with Google while the same status says `native`. It
  opens Google's own page in the system's secure browser sheet, which shares Safari's sign-in, so a person already
  signed in to Google only picks the account. Google's answer comes back to the app. Inside the app's embedded web view
  Google stays hidden (Google refuses to sign in there; IOS-1's `app.context`).
- **A returning person** (their Google account already made a DreamStream account) is signed in.
- **A new person** finishes their signup: first name (Google's, filled in), username, date of birth and the terms
  (`components/GoogleAccountProfile.tsx` on the web, the app's own form with the same fields and rules).
- **An address that already has an account** (made with email or Apple) is not linked: "This email already has an
  account. Use your existing sign-in method."
- **An address Google does not vouch for** (neither Gmail nor a Google Workspace domain) cannot make a new account:
  "Please use email signup so we can verify this address directly."
- **An account with two-step sign-in** is not signed in through Google ("Use your existing two-step sign-in to access
  this account.").
- **A cancel at Google or an expired attempt** lands back on sign-in with "Google sign-in was cancelled or expired. Try
  again or use email."

Young creators and people on DreamStream's allowance are handled after sign-in exactly as for any other account.

## How it works

`server/src/routes/googleLogin.ts` (routes), `server/src/services/googleLoginFlow.ts` (state, authorize request, token
exchange and ID-token checks), `server/src/services/googleLoginAccounts.ts` (accounts and the session); the web's client
half is `services/googleSignIn.ts`.

1. **Start.** The client makes a secret for this attempt and sends only its SHA-256 (base64url) with the Turnstile
   token. The web posts `{ browserChallenge, captchaToken }` to `POST /api/auth/google/start`, and its Origin must be
   one of the exact sign-in origins (`LINK_ORIGIN_ALLOWLIST`); the app posts `{ appChallenge, captchaToken }` to
   `POST /api/auth/google/native/start` with no Origin. One `start()` serves both: the same challenge format, the same
   verification rule, the same answers. The backend saves an encrypted `authorize` row in `google_login_flows`
   (the web's origin or the app marker `APP_FLOW_ORIGIN`, a nonce and a PKCE verifier; 10 minutes) and returns Google's
   authorize URL: `openid email profile`, `state=login.<token>`, the nonce, the S256 code challenge,
   `prompt=select_account`, `access_type=online`.
2. **Google's callback.** Google returns to the registered `GOOGLE_OAUTH_REDIRECT_URL`
   (`/api/connectors/oauth/callback`), which hands `login.` states to `finishGoogleAuthorization`. It consumes the state
   row, redeems the code with the verifier and checks the ID token (Google's signature, issuer, audience, authorized
   party, nonce, subject, `email_verified`, expiry), then saves an encrypted `complete` row bound to the same challenge.
   The browser is sent (303, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`) to the place the attempt began:
   `<origin>/?view=auth#google_finish=<grant>` on the web, `ai.dreamstreamstudio.comicstudio:/auth/google#google_finish=<grant>`
   for the app (a constant, the app's bundle ID). A cancel or any failure sends `#google_error=1` instead. Only the
   opaque one-time grant leaves, in the fragment; no request field can change where it goes.
3. **Complete.** The client posts the grant with its secret: the web to `POST /api/auth/google/complete` (exact Origin,
   `browserSecret`), the app to `POST /api/auth/google/native/complete` (`appSecret`). One `complete()` serves both: a
   grant opens only with the secret behind its challenge and only on the side that started it (a web grant never
   finishes in the app, nor the other way). A bound subject gets `{ tokenHash }`; a new person gets the profile prompt,
   then posts again with the profile; a rejected username or profile returns a fresh grant (422) on the same secret.
   The grant is consumed atomically (`DELETE … RETURNING`) before the session is made, so two racing posts never make
   two sessions.
4. **The session** is a one-time magic-link hash (`generateLink(magiclink).hashed_token`), redeemed with
   `supabase.auth.verifyOtp` on the web and the Supabase Swift SDK's `verifyOTP(tokenHash:type: .magiclink)` in the app.

**Accounts** (`googleLoginAccounts.ts`): a new account is created with `app_metadata.dreamstream_google_sub` (and the
referral code, if any) and the profile's fields; a database trigger binds the subject to the account in the same insert
(`server/sql/google_login_accounts.sql`); the account is
checked again (subject, address, confirmed, not banned, no two-step) before every session. A web sign-up from the comics
site records `signup_source: comic_studio`; the app records none, as Apple's app path does.

`googleLogin.ts` and `appleLogin.ts` name each other at the top (TWIN): a change to the origin, challenge, captcha or
grant rules of one belongs in the other.

## The iOS app

The contract is in [docs/ios/README.md](../ios/README.md) § 2. In short:

1. Make `appSecret` (32 random bytes, base64url without padding: 43 characters) and keep it in memory for this attempt
   only; `appChallenge = base64url(SHA-256(appSecret))`, also 43 characters.
2. Get a fresh token from the verification page (`turnstile-native.html?action=native_signin`, § 3.2) and
   `POST /api/auth/google/native/start` with `{ appChallenge, captchaToken }`. Answers: `{ authorizationUrl }`; `400`
   (a malformed challenge, or the verification failed: get a fresh token); `503` (unavailable); `429` (the limit,
   below).
3. Open `authorizationUrl` in `ASWebAuthenticationSession` with `callbackURLScheme` `ai.dreamstreamstudio.comicstudio`
   and `prefersEphemeralWebBrowserSession = false`.
4. The session completes with `ai.dreamstreamstudio.comicstudio:/auth/google#google_finish=<grant>` or
   `…#google_error=1`. Read it only from this session's completion handler: a grant is useless without this attempt's
   `appSecret`. Closing the sheet is a quiet return.
5. `POST /api/auth/google/native/complete` with `{ grant, appSecret }`, then, for a new person, again with
   `profile: { username, firstName, dob, acceptedTerms: true, referralCode? }`. Answers are the web's: `{ tokenHash }`;
   `{ needsProfile: true, firstName, email }`; `422 { code: 'invalid-profile' | 'username-taken', message, grant }`
   (correct the profile and post the new grant with the same secret); `409 email-conflict`; `409 identity-mismatch`;
   `410` (expired 10 minutes after the sheet came back, already used, or not this attempt's secret: start again);
   `400` (malformed, or an address Google does not vouch for); `503`; `429` (the limit, below).

The app's routes stand on the same verification challenge and the same limit as the web's (the `google-login` limit:
60 requests per 10 minutes per address, as for Apple). Over the limit, any of them, `status` included, answers `429`
with `Retry-After` (seconds) and the limiter's own body, `{ error: { message, code: 'RATE_LIMITED' } }`, rather than
the routes' `{ code?, message }`: the app says there were too many tries and starts again after that wait. Nothing
new is configured for the app: it uses the web's Google OAuth client and its registered callback, so `native` is true
exactly when `enabled` is.

## Setup for the owner

Google sign-in is on when `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and `GOOGLE_OAUTH_REDIRECT_URL` are
set, the secure store is available and `google_login_accounts.sql` and `google_login_flows.sql` are applied
([docs/production/supabase-auth-checklist.md](../production/supabase-auth-checklist.md)). The app needs nothing more: its
return URL is never registered with Google, because Google only ever returns to the backend.
`GET https://dreamstreamstudio.ai/api/auth/google/status` answers `{"enabled":true,"native":true}` when both are on.

## Data and privacy

- `public.google_login_flows`: the short-lived encrypted state (10 minutes; expired rows are removed by the next
  attempt), for both ways in. Service role only. No new table or column for the app: the row's encrypted origin
  carries the app marker.
- Logs carry no ids, addresses, names, grants, secrets or tokens.

## Tests

`server/src/routes/googleLogin.test.ts` (the web routes, unchanged), `server/src/routes/googleLogin.native.test.ts` (the
app's flow through the real routes and state store: status, start without an Origin, the verification rule, the
authorize request matching the web's, the fixed return URL, a grant that needs its own secret, works once and expires,
the account rules and their 409s, profile answers identical to the web's, web and app grants never crossing, and the
`google-login` limit's mount and 429 on the app's routes),
`server/src/services/googleLoginFlow.test.ts` (the ID-token checks), `server/src/services/googleLoginAccounts.test.ts`.

## Left out

- A last name for Google accounts: the web's Google profile has none, and adding one would change its account rules.
- Linking an existing email or Apple account to Google.

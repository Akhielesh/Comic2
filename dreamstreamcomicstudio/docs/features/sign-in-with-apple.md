# Sign in with Apple

Apple joins email and Google as a way to sign in and sign up, on the web and in the iOS app (owner decision 28,
2026-12-10). It mirrors Google sign-in: the same verification challenge, the same new-account rules, the same
session and landing. Email sign-in, Google sign-in, sessions, sign-up rules, captcha, referrals and invites are
unchanged. It stays hidden until the owner sets the Apple keys below and applies the SQL.

## What people see

- **Continue with Apple** sits above Continue with Google on the sign-in and sign-up card (`components/AuthPage.tsx`,
  `components/AppleSignInButton.tsx`), full width and as tall as Google's (44 px on touch), with Apple's logo and
  wording. It uses the styles Apple's guidelines allow: on a light page "white with outline" (the Button `outline`
  variant, the same look as Google's, an ink mark and label), so "Enter Studio" stays the card's one primary; on a
  dark page "white", the only style Apple allows there (the ink fill with the canvas for the mark and label), a
  named exception to "one primary per view" (`docs/design/clean-and-smooth.md` §6). "Or continue with email" follows
  the provider buttons. The button exists only when `GET /api/auth/apple/status` says `enabled`.
- Pressing it asks for the verification challenge first when Turnstile is on (as Google does), then goes to Apple.
  "Connecting to Apple…" shows meanwhile, and Google's button and the email form wait.
- **A returning person** (their Apple account already made a DreamStream account) is signed in and lands where Google
  lands: the page they came from (Chat, voice, Images) or the studio.
- **A new person** sees "Finish your Apple signup": first name (Apple's, filled in), last name (optional, Apple's),
  username, date of birth and the terms, exactly the fields and rules of email and Google sign-up. Apple sends the
  name only on the very first sign-in; it fills the form and becomes the account's name (`first_name` / `last_name`,
  which the existing sign-up trigger copies into the display name).
- **Hide My Email**: the account's address is the relay address (`…@privaterelay.appleid.com`), and the profile step
  says so in one line: "Apple is hiding your email. We will write to you through Apple's private address, …". Our
  mail reaches it once the owner registers the sending domain with Apple (setup step 6).
- **An address that already has an account** (made with email or Google) is not linked: "This email already has an
  account. Use your existing sign-in method." with a **Sign in with my existing account** button. This is Google's
  rule; nothing links by email alone.
- **An address Apple does not host.** When the person shares their own address (say a Gmail one) instead of hiding
  it, a new account is refused with "Please use email signup so we can verify this address directly." This is
  Google's rule, never weaker: a new account comes only from an address the provider itself vouches for. Apple
  vouches for its relay and its own domains (`privaterelay.appleid.com`, `icloud.com`, `me.com`, `mac.com`).
- **An account with two-step sign-in** is not signed in through Apple ("Use your existing two-step sign-in to access
  this account."), as with Google.
- **A cancel or an expired attempt** lands back on the card with "Apple sign-in was cancelled or expired. Try again
  or use email."

Young creators and people on DreamStream's allowance are handled after sign-in exactly as for any other account:
their date of birth and account settings decide it, not how they signed in.

## How it works (web)

`server/src/routes/appleLogin.ts`, `server/src/services/appleLoginFlow.ts`, `appleLoginAccounts.ts`, `appleIdentity.ts`;
the client half is `services/appleSignIn.ts`. Each step is Google's (`googleLogin.ts`, `googleSignIn.ts`), which is
unchanged.

The site's first load carries only two cheap checks (`services/appleSignInStatus.ts`): the status probe, and whether an
Apple sign-in may be coming back to this tab (Apple's `apple_finish` or `apple_error` in the address, or an attempt the
tab kept). The button and the flow (`components/AppleSignInKit.ts`) load after first paint, only when the probe says
Apple is configured or a return may be waiting, so visitors pay nothing for Apple while it stays unconfigured.

The profile step a new account fills in after Google or Apple (`components/GoogleAccountProfile.tsx`, with the terms
preview) loads the same way: as a provider sign-in gets under way, not with the site. It is a plain import, never
`lazyImportWithRetry`, whose one-time reload would drop the step: a failed load says "The sign-up form didn’t load",
with Try again and Use another sign-in method, while the provider's answer waits in the tab. The sign-in link landing
page (`components/AuthCallbackPage.tsx`) stays in the first load, exactly as before: a lazy chunk that failed would
reload the tab while the link's one-time code was still being used.

1. The tab makes a secret, keeps it in sessionStorage and sends only its SHA-256 (`browserChallenge`) with the
   Turnstile token to `POST /api/auth/apple/start`. The Origin must be one of the exact sign-in origins
   (`LINK_ORIGIN_ALLOWLIST`). The backend saves an encrypted `authorize` row (origin, nonce; 10 minutes) and returns
   Apple's authorize URL: Services ID, `response_type=code`, `response_mode=form_post`, `scope=name email`, state, nonce.
2. Apple's page posts the result to `POST /api/auth/apple/callback` (the Return URL). That route is mounted before
   CORS with its own small form parser, because the post comes from `https://appleid.apple.com`, an origin CORS
   refuses; its only credential is the one-time state row, consumed on use. The code is redeemed with Apple
   (`/auth/token`, client secret below), the ID token is checked, and an encrypted `complete` row bound to the same
   challenge is saved. The browser is sent (303) to `<origin>/?view=auth#apple_finish=<grant>`; a cancel or any
   failure sends `#apple_error=1`.
3. The same tab loads the flow, takes the grant out of the address and posts it with its secret to
   `POST /api/auth/apple/complete`. A bound subject gets `{ tokenHash }`; a new person gets the profile prompt, then
   posts again with the profile; a rejected username or profile returns a fresh grant (422) so they can correct it.
   The grant is consumed atomically before the session is made, so two racing posts never make two sessions.
4. The session is the same as Google's: `generateLink(magiclink).hashed_token`, which the tab redeems with
   `supabase.auth.verifyOtp`.

**The ID token check** (`verifyAppleIdToken`, node:crypto only, no JWT library): RS256 signature against Apple's
published keys (`/auth/keys`, kept for an hour and fetched again for an unknown key id at most once a minute; no
timer), issuer `https://appleid.apple.com`, audience (the Services ID on the web, the bundle ID in the app), not
expired, not issued in the future, a subject, the nonce, and `email_verified`.

**The client secret** Apple asks for is a JWT the backend signs for each call (ES256 with the owner's key; Team ID as
issuer, the Services ID or the bundle ID as subject; five minutes).

**Accounts** (`appleLoginAccounts.ts`) follow `googleLoginAccounts.ts` line for line with Apple's subject: the account
is created with `app_metadata.dreamstream_apple_sub` (and the referral code, if any); a database trigger binds the
subject to the account in a private table in the same insert and records the referral as an Apple sign-up; the
account is checked again (subject, address, confirmed, not banned, no two-step) before the session is made.

## The iOS app

The app uses the native Sign in with Apple sheet and the same accounts. It is written into the iOS contract,
[docs/ios/README.md](../ios/README.md) § 2:

1. Before showing the sheet, make `nonce` = 32 random bytes, base64url without padding (43 characters), and set the
   request's nonce to its SHA-256 in lowercase hex. Request the `.fullName` and `.email` scopes.
2. `POST /api/auth/apple/native` with `{ identityToken, authorizationCode, nonce, givenName?, familyName? }` (the
   tokens as UTF-8 strings; the names from `fullName`, which Apple gives only the first time). No session header.
3. The backend checks the identity token (audience = `APPLE_BUNDLE_ID`, nonce = SHA-256 of `nonce`), then redeems the
   authorization code with Apple. Apple accepts a code once, so a replayed request fails, and the redeemed ID token
   must name the same person.
4. Replies: `200 { tokenHash }` (sign in: `supabase.auth.verifyOTP(tokenHash:type: .magiclink)` in the Supabase Swift
   SDK); `200 { needsProfile: true, firstName, lastName, email, privateEmail, grant }` (show the profile step, then
   `POST /api/auth/apple/native/complete` with `{ grant, nonce, profile: { username, firstName, lastName?, dob,
   acceptedTerms: true, referralCode? } }` (`referralCode`: the 32 lowercase hex characters of the member referral
   link the app was opened from, credited as on the web; anything else is ignored), which answers `{ tokenHash }`, a
   422 with a fresh `grant` to correct the profile, or an error); `409 { code: 'email-conflict' }` (the address
   already has an account: offer its sign-in); `409 { code: 'identity-mismatch' }` from `/native` or
   `/native/complete` (the account uses two-step sign-in, or its address changed since Apple was linked: show the
   message and offer the account's existing sign-in); `410` from `/native/complete` (the profile step expired or was
   used: start again at the native sheet); `400 { message }` (could not be verified, or an address Apple does not
   host); `503` (Apple or the backend is unavailable: try again from the sheet, since a code works once); `429` (the
   route's limit, below: `{ error: { message, code: 'RATE_LIMITED' } }` with `Retry-After` in seconds; try again from
   the sheet after that wait).
5. `GET /api/auth/apple/status` answers `{ enabled, native }`; the app shows its Apple button only when `native` is
   true.

The native exchange has no Turnstile step (there is no native widget). It stands on an identity token Apple signed for
our bundle ID on a signed-in Apple device, the one-time code and the route's limit (60 requests per 10 minutes per
address, the same as Google's routes).

## Revoking when an account is deleted

Apple requires an app to revoke a person's Sign in with Apple authorization when their account is deleted. Every
sign-in keeps the newest refresh token Apple returned, per client (web or app), encrypted with the backend's secure
store (`apple_login_private.tokens`). `revokeAppleSignIn(userId)` in `server/src/services/appleLoginAccounts.ts`
revokes each kept token with Apple (`/auth/revoke`) and answers one of four outcomes (`AppleRevocation`):

| Outcome | When | The purge |
| --- | --- | --- |
| `'revoked'` | every kept token was revoked | deletes the account |
| `'none'` | never signed in with Apple, or the Apple SQL was never applied | deletes the account |
| `'unrevocable'` | a kept token can never be revoked from here: the owner removed the Apple keys after people signed up, the secure store's key changed so the token no longer opens, or a row names an unknown client. A later pass would find the same, so waiting would only keep the account past its 30 days (owner decision 29). One warning with a count, no ids. | deletes the account |
| `'failed'` | Apple, the network or the database failed for now | retries the account on its next pass |

Only `'failed'` is retried. When one token fails for now and another can never be revoked, the answer is `'failed'`,
so the next pass still revokes what it can. The account-deletion purge calls it **before** it deletes the auth user,
because the token rows go with the user. Calling it twice is harmless: Apple accepts a token revoked twice.

## Setup for the owner

1. **Apple Developer → Certificates, Identifiers & Profiles → Identifiers.** Open the iOS app's App ID (its bundle ID)
   and tick **Sign in with Apple** (as a primary App ID).
2. **Identifiers → Services IDs → +.** Make a Services ID for the website (for example `ai.dreamstreamstudio.signin`),
   tick **Sign in with Apple**, press **Configure**: choose the app's App ID as the primary App ID; add the domain
   `dreamstreamstudio.ai`; add the Return URL `https://dreamstreamstudio.ai/api/auth/apple/callback`. Save.
3. **Keys → +.** Make a key with **Sign in with Apple** ticked and configured for the same primary App ID. Download the
   `.p8` file (Apple lets you download it once) and note its **Key ID**. Note the **Team ID** (Membership).
4. **Backend settings** (names only here, never the values; see `docs/infrastructure/ENV_MATRIX.md`):
   `APPLE_TEAM_ID`, `APPLE_SERVICES_ID`, `APPLE_BUNDLE_ID`, `APPLE_KEY_ID` as D1 `backend_env` rows (or `vars`), and the
   `.p8` file's text as `APPLE_PRIVATE_KEY` in D1 `backend_env` or as a Worker secret on `dreamstream-api`, never in
   `api-proxy/wrangler.jsonc`. One-line storage may write the line breaks as `\n`. `APPLE_LOGIN_REDIRECT_URL` is only
   needed if the Return URL differs from the one above. The backend reads them when it next starts.
5. **Database.** Apply `server/sql/apple_login.sql` (after `member_referrals.sql`).
6. **Hide My Email.** Apple Developer → Services → **Sign in with Apple for Email Communication**: register the domain
   `dreamstreamstudio.ai` and the addresses that write to members (`no-reply@dreamstreamstudio.ai`, and `support@dreamstreamstudio.ai` for answers).
   Apple forwards only mail that passes SPF from registered senders; without this, mail to relay addresses bounces.
7. **Check.** `GET https://dreamstreamstudio.ai/api/auth/apple/status` answers `{"enabled":true,"native":true}`. The web
   button appears with `enabled`; the app's with `native`. Without `APPLE_BUNDLE_ID` only the web is on, and without
   `APPLE_SERVICES_ID` only the app.

## Data and privacy

- `public.apple_login_flows`: the short-lived encrypted sign-in state (10 minutes; expired rows are removed by the
  next attempt). Service role only.
- `apple_login_private.subjects`: Apple's stable user id and the account it made. `apple_login_private.tokens`: the
  encrypted refresh token per client. Both go with the account. Reached only through service-role functions
  (`lookup_apple_login`, `save_apple_login_token`, `apple_login_tokens`).
- `member_referral_signups` accepts the method `apple` (with the account as its proof, like Google's).
- Logs carry no ids, addresses, names or tokens.
- Apple's name is used only to fill the profile; nothing else from Apple is stored beyond the address, the subject
  and the token.

## Tests

`server/src/services/appleIdentity.test.ts` (the token check: good, wrong audience, expired, wrong nonce, wrong issuer,
unknown or rotated key, tampered; the client secret; the code exchange; revocation), `appleLoginFlow.test.ts` (hidden
until configured, the authorize URL, the web and native exchanges), `appleLoginAccounts.test.ts` (relay address,
first-sign-in name, no linking by email, two-step accounts, referrals, the kept token, `revokeAppleSignIn`),
`server/src/routes/appleLogin.test.ts` (status, the challenge and origin rules, the form post once, complete, the
native exchange and its completion, web and app grants never crossing), `server/sql/tests/apple_login.test.sql`,
`services/appleSignIn.test.ts`, `components/AuthPage.apple.test.tsx`, and the QA scene `qa/app/scenes/auth-apple.tsx` (the
sign-in card with Apple and Google offered, for the layout smoke, overflow and declutter loops). Google's and email's
tests are untouched; `components/GoogleAccountProfile.test.tsx` is new and pins that Google's profile step reads and
sends exactly what it did before Apple came.

## Left for later

- Linking an existing email or Google account to Apple: Google does not link either; it would need the owner's
  approval as a change to sign-in.
- Apple's server-to-server notifications (consent withdrawn, relay forwarding turned off): not needed to sign in.
- One provider-parameterized flow store, account issuer and client attempt for Google and Apple. The Apple files are
  Google's with Apple's table, subject key and paths, because sharing them means editing Google's sign-in logic.
  Google's routes, services and client flow (`server/src/routes/googleLogin.ts`, its services,
  `services/googleSignIn.ts`) are unchanged; the one Google file this change touched is the profile form:
  `components/GoogleAccountProfile.tsx` is now `ProviderAccountProfile` with `provider="Google"`, with the same
  fields, words and payload (pinned by `GoogleAccountProfile.test.tsx`). Sharing the logic needs the owner's approval.
  Until then each Apple file names its Google twin at the top (TWIN), so a fix to one provider's session checks lands
  in both. (Since owner decision 31, `googleLogin.ts` also shares one `start()` and one `complete()` between the web
  and the iOS app, as `appleLogin.ts` does, and `APP_FLOW_ORIGIN` lives in `googleLoginFlow.ts`, re-exported by
  `appleLoginFlow.ts`: [google-sign-in.md](google-sign-in.md).)

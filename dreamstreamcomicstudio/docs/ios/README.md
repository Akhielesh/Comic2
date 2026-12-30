# DreamStream on iOS: the shared contract

An iOS app for DreamStream is being built alongside the web app. This file is the one source of truth both sides
build against: the web app and backend in this repository, and the iOS app. Change it by pull request. When the two
sides disagree, write both positions under "Open questions" in [COORDINATION.md](COORDINATION.md) and the owner decides.

The experience plan, [EXPERIENCE.md](EXPERIENCE.md), sets the bar every screen meets and the order of work; this file
stays the wire contract (routes, bridge messages, rules).

What to type into TestFlight and App Store Connect, field by field, is in [APP_STORE.md](APP_STORE.md).

## 1. Rules the iOS app keeps, exactly as the web app does

These are product rules, not web details. An iOS build that breaks one does not ship.

- **Money.** People on DreamStream's allowance ("governed") never see `$` or cents; they see a share of their usage,
  the way `components/comicstudio/conversation/cost.ts` (`useCostFormat`) words it. No colour on or beside a price or a
  control that spends. Paid steps wait for an explicit Approve; the one exception is a small paid step the person asked
  for directly, which states its cost and still stops at the balance check. Every spend sends the price it showed
  (`quotedUsd`); never compute a price in Swift: read it from the price sheet the server serves
  (`services/priceSheet.ts`, `shared/comic/priceBook.ts`).
- **Safety.** Public surfaces show only published PG-13 comics. Shared links are read-only (readers may download).
  Young creators keep the young voice and the PG clamp; the app never stores or asks for an age.
- **Language.** The app is English. A comic's edition changes only its lettering (balloons, captions, sound effects,
  its title); every control, sheet and message stays English. Readers can pick the language they read a comic in.
- **Table read.** A cast reading of a finished script is made only after the person sees its cost and taps Approve;
  never by default. On iOS, play it with `AVAudioSession` (`.playback`) so it continues on the lock screen with
  Now Playing controls.
- **Coming back is seamless.** Returning from the background shows exactly what was there at once, then does one quiet
  catch-up: it reattaches to running work and shows what finished while away. A waking backend, a dropped connection
  or a request cancelled in the background is never shown as an error.
- **The backend must be allowed to sleep.** Nothing calls `/api` on a timer. Live progress arrives on the comic's
  stream (below); a refresh happens on a person's action or on returning to the foreground, never on an interval.

## 2. Backend

- **Base URL:** `https://dreamstreamstudio.ai/api` (a Cloudflare Worker in front of the backend container). The
  container sleeps about 15 minutes after the last request, so the first request after a pause can take several
  seconds: retry quietly with a bounded backoff and show progress only after a short grace period.
- **Accounts:** the same Supabase project as the web app. Sign in with the Supabase Swift SDK and send
  `Authorization: Bearer <access token>` on every request; the SDK refreshes the token. No service keys or provider
  keys ever ship in the app. The backend's auth, session and sign-up code is not changed for iOS without the owner's
  explicit approval; Sign in with Apple and Google sign-in in a browser sheet (both below) are the approved changes.
- **Sign in with Apple** (owner decision 28; [the full contract](../features/sign-in-with-apple.md#the-ios-app)). Show
  the Apple button only when `GET /api/auth/apple/status` answers `native: true`. Before the native sheet, make `nonce`
  (32 random bytes, base64url without padding, 43 characters) and set the request's nonce to its SHA-256 in lowercase
  hex; ask for `.fullName` and `.email`. Then `POST /api/auth/apple/native` with
  `{ identityToken, authorizationCode, nonce, givenName?, familyName? }` (no session header). A returning person gets
  `{ tokenHash }`: finish with the Supabase Swift SDK's `verifyOTP(tokenHash:type: .magiclink)`, the same session the
  web gets. A new person gets `{ needsProfile: true, firstName, lastName, email, privateEmail, grant }`: show the
  profile step (first and last name filled from Apple, username, date of birth, terms; the young-creator and money
  rules follow from the account as everywhere), then `POST /api/auth/apple/native/complete` with
  `{ grant, nonce, profile: { username, firstName, lastName?, dob, acceptedTerms: true, referralCode? } }` for
  `{ tokenHash }` (`referralCode`: the 32 lowercase hex characters of the member referral link the app was opened
  from, credited as on the web; anything else is ignored), or a 422 with a fresh `grant` to correct the profile.
  Errors are `{ code?, message }`; branch on the status and `code`, never on the words:
  `409 email-conflict`: the address already has an account; offer its sign-in, never a link.
  `409 identity-mismatch` (from `/native` or `/native/complete`): the account uses two-step sign-in, or its address
  has changed since Apple was linked; show the message and offer the account's existing sign-in (email or Google),
  never a new account. `410` (from `/native/complete`): the profile step expired or was already used; start again at
  the native sheet. `400`: not verified, or an address Apple does not host (show the message; offer email sign-up).
  `503`: Apple or the backend is unavailable. `429`: too many tries, the sign-in limit described for Google below.
  Apple's authorization code works once, so every retry starts again at the native sheet, never by resending the same
  request.
- **Google sign-in** (owner decision 31, 2026-12-11; [the full contract](../features/google-sign-in.md#the-ios-app)).
  Show Continue with Google on the native sign-in screen only when `GET /api/auth/google/status` answers `native: true`
  (`enabled` is the web's button; Google stays hidden in the embedded web view, § 3.2). Every attempt:
  1. Make `appSecret` (32 random bytes, base64url without padding, 43 characters) and keep it in memory for this
     attempt only. `appChallenge` = base64url(SHA-256(`appSecret`)), 43 characters, the web's `browserChallenge` rule.
  2. Get a fresh verification token from `turnstile-native.html?action=native_signin` (§ 3.2), then
     `POST /api/auth/google/native/start` with `{ appChallenge, captchaToken }` (no session header, no `Origin`). The
     answer is `{ authorizationUrl }`; `400` is a malformed challenge or a failed verification (get a fresh token);
     `503` is unavailable; `429` is the sign-in limit (after step 5).
  3. Open `authorizationUrl` in `ASWebAuthenticationSession` with `callbackURLScheme`
     `ai.dreamstreamstudio.comicstudio` (the app's bundle ID; the server's return URL is a constant, nothing in a request
     changes it) and `prefersEphemeralWebBrowserSession = false`, so a person already signed in to Google in Safari
     only picks the account.
  4. Google returns to the backend's existing callback, which sends the sheet to exactly
     `ai.dreamstreamstudio.comicstudio:/auth/google#google_finish=<grant>` (an opaque 43-character one-time grant, never
     a token, address or name), or `…#google_error=1` (cancelled at Google, or not verified: say "Google sign-in was
     cancelled or expired. Try again or use email."). Closing the sheet (`canceledLogin`) is a quiet return. Read the
     grant only from this session's completion handler; it is useless without this attempt's `appSecret`.
  5. `POST /api/auth/google/native/complete` with `{ grant, appSecret }` (no `Origin`). The answers are the web's and
     Apple's: `{ tokenHash }` (finish with `verifyOTP(tokenHash:type: .magiclink)`, as for Apple);
     `{ needsProfile: true, firstName, email }` (a new person: show the profile step with the first name filled from
     Google, username, date of birth and terms, and no last name, as on the web's Google form; then post again with the
     same `grant` and `appSecret` and `profile: { username, firstName, dob, acceptedTerms: true, referralCode? }`, where
     `referralCode` is as for Apple); `422 { code: 'invalid-profile' | 'username-taken', message, grant }` (correct the
     profile and post the new `grant` with the same `appSecret`); `409 email-conflict` (offer the existing sign-in,
     never a link); `409 identity-mismatch` (two-step sign-in, or the address changed: show the message and offer the
     existing sign-in); `410` (expired 10 minutes after the sheet came back, already used, or not this attempt's secret:
     start again at step 1); `400` (malformed, or an address Google does not vouch for: show the message and offer
     email sign-up); `503`; `429` (the limit below). Branch on the status and `code`, never on the words.

  Each provider's routes, `status` included, have one limit, the web's: 60 requests per 10 minutes per network
  address. Over it, a route answers `429` with `Retry-After` (seconds) and a different body,
  `{ error: { message, code: 'RATE_LIMITED' } }`, whose words are not for people. Say there were too many tries and
  start again from the beginning once `Retry-After` has passed (by then a grant, or Apple's code, may have expired);
  a `429` from `status` means the button stays hidden for now.
- **Delete my account** (owner decision 29; [docs/features/account-deletion.md](../features/account-deletion.md)). The
  app uses the web's three routes and the web's words (`shared/accountDeletion.ts`: `deletionCopy`,
  `welcomeBackCopy`, `deletionDateLabel`, the UTC day, so the app and the email name the same date):
  - `GET /api/account/deletion` → `{ available, state: 'none' | 'scheduled' | 'purging', requestedAt?, purgeAfter?,
    keptPrivate? }` (`?details=1` adds `{ paidPlan, nurseries, classicPublic }` for the sheet's extra lines;
    `keptPrivate`, scheduled only, feeds `welcomeBackCopy`). The web shows its Settings row only while `available` is true
    (false until the server's SQL is applied); the app's row is always there for somebody signed in, and says "Deleting an
    account isn't available yet." with a way to support until then.
  - `POST /api/account/deletion` with `{ "confirm": "DELETE" }`, sent only after the person typed DELETE (any case,
    and any width: the server folds a full-width ＤＥＬＥＴＥ from a Japanese, Chinese or Korean keyboard) on the sheet. The answer is the status (`scheduled`). The server has already revoked every session, the app's
    included: sign out locally and return to the signed-out start. 400 `CONFIRM_REQUIRED`, 503 `NOT_AVAILABLE`.
  - After every sign-in, read the status fresh (never a copy kept from before the sign-in: the account may have been
    deleted on the web meanwhile) before showing anything else. While `state` is `scheduled`, show
    "Your account is set to be deleted on <date>" with **Keep my account** (`POST /api/account/deletion/cancel`; the
    answer is `{ state: 'none', planEnded? }`: the comics, share links and Library listings are back, and
    `keepAccountCopy` words the confirmation, including a plan that ended meanwhile) and **Continue deleting** (sign
    out, nothing else). Signing in alone changes nothing: only Keep my account cancels. It cannot be dismissed.
    `purging` (or 409 `PURGING` from the cancel) offers Sign out only.
  - Read the status on sign-in and when Settings opens, never on a timer. A failed read shows nothing, but the
    sign-in read is still owed: read again when the app returns to the foreground and on the next screen change until
    an answer arrives, so a person who signs in during the 30 days always reaches the choice. The read is limited only
    by the account group's limit; the stricter deletion limit (20 in 10 minutes) holds back the two POSTs alone.
- **Where the routes are defined:** `server/src/index.ts` mounts every route group; the comic studio lives in
  `server/src/routes/comic.ts` (projects, the per-comic stream `POST /api/comic/projects/:id/stream` that carries
  messages and actions and streams the Director's work back, references and uploads), with `comicLibrary.ts`,
  `comicPublication.ts`, `comicReading.ts` (§ 2.1), `comicSafety.ts` (§ 2.2), `comicI18n.ts` and `comicHistory.ts` beside it.
  Read-only share links resolve through `/api/shares/token`. Published comics are served to everyone by the `comics-edge` Worker and `api-proxy/src/publicComic.ts`.
  There is no OpenAPI description yet; the route files and their tests (`*.routes.test.ts`) are the contract.
- **Catching up on return.** When restoring a cached project for the signed-in account, send its revision once in `GET /api/comic/projects/:id?since=<rev>`. An exact match returns HTTP 200 with `{unchanged: true, rev, caps, live}`. Keep the cached document and apply the returned `caps` and `live`, which can change independently. Any different revision, including a lower server revision after a restart, returns the full project. Use the existing foreground reattachment in § 3.1 when work is live. [Route in #341](https://github.com/Akhielesh/Comic2/blob/e3e262460471b466e0ed4ea4dbbad437d6ab7dd2/dreamstreamcomicstudio/server/src/routes/comic.ts#L1455-L1471)
- **Cast recordings in a public comic.** The #341 public snapshot can include `doc.castAudio.editions[edition][lineKey] = {path, ms}`. Resolve `path` through the response’s top-level `urls` map. Use a clip for the selected edition and line. If it is absent or fails to load, read that line with the device voice in its language. Older publications can omit `castAudio` entirely. Recordings become available when the owner enables **Readers hear the cast** and publishes or updates the comic with eligible recordings. The public audio storage migration must be in place for clips to be copied. [Public payload fixture](https://github.com/Akhielesh/Comic2/blob/e3e262460471b466e0ed4ea4dbbad437d6ab7dd2/dreamstreamcomicstudio/api-proxy/src/publicComic.test.ts#L130-L145) · [Publication and playback rules](../features/table-read.md#readers-hear-the-cast-shared-and-public-readers)
- **Comic documents:** the shapes are in `shared/comic/doc.ts` and its neighbours. Treat unknown fields as opaque and
  send back what you received: the web app adds fields often, and older comics lack newer ones.
- **Signing the web Studio in (`comics` hand-off):** `POST /api/auth/handoff` with the native bearer token, no `Origin`
  header, and `{"to":"comics","path":"<Studio path>","sn":"<the Studio's nonce>"}` answers `{ok:true,url}` with
  `https://comics.dreamstreamstudio.ai/auth/callback?token_hash=…&type=magiclink&next=<path>&sn=<nonce>`. The origin is a
  constant and the destination works whatever the Stream host switch says. `path` is one of `/`,
  `/?view=dashboard`, `/?view=gallery`, `/?view=settings` or `/?view=studio&id=<uuid>` (empty means `/`); anything else
  answers 400 `invalid_path`. It is the caller's own account only, 10 a minute per account, `no-store`, and the token
  and URL are never logged. Errors: 401 `not_signed_in`, 400 `no_email` / `invalid_input` / `invalid_path`, 403
  `forbidden_origin` (a browser Origin that is not ours), 409 `account_mismatch`, 429 (rate limit), 502
  `handoff_failed` and 503 `unavailable` when the link cannot be made. Treat every error as "show the Studio's own
  sign-in". The route is `server/src/routes/authHandoff.ts`; the path allowlist is `shared/comicsHandoff.ts`.

### 2.1 The owner's reading (IOS-3)

`GET /api/comic/projects/:id/reading` answers with a person's own comic, published or not, in the public snapshot's
shape, with links that open its pictures for a few minutes. It is what the native reader opens for `reader.open` (§ 3.4)
and from My comics (EXPERIENCE.md § 5.10). It only reads: opening a comic here saves nothing, draws nothing and spends
nothing. Code: `server/src/routes/comicReading.ts` and `server/src/comic/publication/ownReading.ts`; their tests hold
this section.

- **Who.** The native bearer token, and the comic's owner alone. A malformed id, an unknown comic, a deleted one and
  somebody else's all get the same `404`. An id in capitals is the same comic; `comic.id` has it in lower case. A
  restricted account reads; a suspended one gets `403`.
- **Asking.** `?audio=<language>` (at most 20 characters) also gives the links of that edition's recordings. A language
  the comic has no recordings in is no error: there are no audio links. There is no other parameter and no links-only
  mode. Asking again is how links are renewed, only ever because a person did something, never on a timer.

```jsonc
{
  "v": 1,                       // the form of this answer; within 1, fields are only added
  "version": "9f2c41d07be3a6f0", // changes exactly when `comic` or `doc` does (never with the links, `audio` or a save)
  "comic": {
    "id": "<project id>", "title": "…", "description": "…",  // the logline, or ""
    "aspect": "2:3",
    "pageCount": 12, "drawnPages": 4,  // planned pages; pages with a picture to show now
    "languages": ["en", "hi"],         // the comic's own first, then every edition, drafts included
    "defaultLang": "en",
    "webOnly": false
  },
  "doc": { },          // the public snapshot's shape
  "urls": { "pub/own…/page-<hash>-w1080.webp": "https://…/storage/v1/object/sign/…?token=…" },
  "linksLastSec": 150, // every link still opens for at least this long
  "reports": true      // the server takes a report about a picture of this comic (§ 2.2); absent on one that does not
}
```

- **`doc`** is what a publication's `doc` is, with these differences:
  - Every page with a picture is in it, also while it is redrawn or after a redraw failed (it shows the picture it has).
    A page never drawn is not. `n` is the studio's page number, so gaps are normal (1, 2, 5); `format.pageCount` counts
    the pages in the answer. With nothing drawn, `pages` is `[]` and there may still be a cover.
  - A page whose picture cannot be shown keeps its place with `render: {"status": "none", "history": [], "withheld":
    "safety"}` and nothing else: no words, translations or recordings. A withheld cover loses only its picture.
  - `castAudio` lists the current recordings of every edition, whatever `audio` asked for.
  - There are no Extras, creator's notes, link card, publication id, times or revision. A handmade book has the family's
    own cover.
- **`urls`** opens every picture `doc` names: the cover and the pages (the original, and the 480 and 1080 copies in
  `variants`), the pictures of panel frames and overlays, and Meet the cast's sheets. A name is only a key into `urls`,
  never an address, and it changes exactly when the picture does. A name without a link could not be signed this time:
  only that picture fails. A sticker (`src.lib`) is a file of the site and has no link.
- **Meet the cast.** A publication holds a cut copy of each figure; here the name opens the whole sheet, and the asset's
  `w` and `h` are the sheet's. Take the figure from those two numbers with the web's rule (`castPlateMembers` and
  `castCropBox`, `shared/comic/finish.ts`), which uses a publication's cut copy whole. One rule then draws both.
- **A frame's own picture** (`frame.src`) comes with the part of it that shows (`src.box`), already cropped to the frame,
  zoomed and moved, so its size is not needed; there is no `fit` beside it. A frame without `src` shows its cut of the
  page's picture, with its `fit`. In the rare answer without a `src.box`, the server did not know the picture's size.
- **A chapter** that opens on a page the answer has not, or on a withheld one, is named on the next page that is sent.
- **`webOnly`** is true when this answer cannot carry what the owner's web reader shows: more than 500 pages (it has the
  first 500), a handmade book whose reader offers **Their page** (the photographed pages are not in `doc`), or a page
  composed from its frames' own pictures without a drawing of its own (it is not in `doc`). Open the web reader then.
  Page designs, frames, overlays, motion and the cast page do not make it true: decide those from `doc`, by what the
  app's version draws.
- **A link carries the picture's private storage place.** Never write one down, log it or share it.

Every answer below has `Cache-Control: private, no-store` and `Vary: Authorization`, and the body
`{ "error": { "code", "message" } }`:

| Status | `code` | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | A series or a collection; `message` is for the person |
| 403 | `FORBIDDEN` | A suspended account |
| 404 | `NOT_FOUND` | No such comic for this person. A 404 **without** this code is a server that does not have the route yet |
| 429 | `RATE_LIMITED` | The studio's text limit; `Retry-After` in seconds |
| 500, 503 | `INTERNAL` | It could not be opened just now (503: the comics or the pictures cannot be reached). Never means the comic is gone |

`401` comes from the sign-in check as on every route, without a `code`. Decide 400, 401, 403, 429 and 5xx by the status.

### 2.2 Report this picture and Block this creator (IOS-4)

Two things a person can do about what they see. Neither costs anything, starts a drawing or changes a comic.

**Report this picture** is for a picture in the person's own comic, published or not. (A published comic of somebody
else's is reported with `POST /api/comic/public/s/:slug/report`, as on the web.)

`POST /api/comic/projects/:id/report-picture` with the native bearer token and

```jsonc
{
  "target": { "kind": "page", "id": "<the page's id in doc.pages>" },  // or { "kind": "cover" }
  "reason": "violent",  // sexual, violent, hateful, self_harm, real_person, copyright, kids_unsafe, spam, other
  "note": "…"           // optional; the first 300 characters are kept
}
```

It answers `202 {"ok": true}` once the report is with the people who review them, in the same inbox as every other
report. The same picture reported again within a day is one report and the same answer. The comic stays as it is, public
or private, and the person can go on with it. Offer the item only where the owner's reading says `reports: true`. Send it
once, on the person's tap. Code: `server/src/routes/comicSafety.ts` and `reportOwnPicture` in
`server/src/comic/safety/cases.ts`. On the web it is in the ⋯ menu of a page and of the cover in the studio, for a picture
the studio drew.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Another target, no such reason, or no picture there (any more); `message` is for the person |
| 403 | `FORBIDDEN` | A suspended account |
| 404 | `NOT_FOUND` | No such comic for this person, whoever's it is. A 404 **without** this code is a server without the route |
| 429 | `RATE_LIMIT`, `RATE_LIMITED` | 20 reports a day, or the studio's text limit |
| 503 | `NOT_AVAILABLE`, `INTERNAL` | It could not be kept, or the comic could not be opened, just now. Nothing was sent; the person can send it again |

**Block this creator** is asked of the database directly, like reading sync (`rpc/comic_reader_library`), so it never
wakes the backend: `POST <Supabase URL>/rest/v1/rpc/<function>` with the public key and the person's access token. The
SQL is `server/sql/comic_creator_blocks.sql`. **It is not applied yet**; the owner's yes comes first.

| Function | Body | Answer |
| --- | --- | --- |
| `comic_blocked_creators` | `{}` | `[{"id", "title", "slugs"}]`, newest first; `[]` when there are none |
| `comic_block_creator` | `{"p_slug": "<slug>"}` | That block, in the same form. Blocking the same creator again, from any of their comics, changes nothing and answers with the first block |
| `comic_unblock_creator` | `{"p_id": "<id>"}` | `true`, or `false` when the person has no such block |

- **`id`** (a UUID) names the block and nothing else. **`title`** is the title of the comic it was made from, as it was
  then; it can be empty. **`slugs`** are the creator's comics that are public and live now: leave them out of the
  Library, search, Discover, shelves and the End card's next story. The list changes when they publish, so read it again
  with each refresh of the Library, never on a timer. A block stays when `slugs` is empty.
- **No answer says who the creator is**: no name, no account id, and no comic that is not public.
- **What can be blocked from.** A comic that is public and live. An unlisted link, the person's own comic, a Studio
  Original and an unknown slug all get the same `400` with the code `22023`.
- **Signed out** gets a `401` with the code `42501`. **A 404** (`PGRST202`) means the SQL is not applied: offer nothing.
- **They are not told.** Between two people of whom one has blocked the other, neither gets a like notification from
  the other. The like itself stands. After an unblock, new likes are told again.
- **Deleting an account** removes the blocks it made and the blocks made of it
  ([account-deletion.md](../features/account-deletion.md)).
- The web's Library has no Block and does not read the list.

## 3. The app's shape (decided by the owner on 2026-12-10)

- **Native** (SwiftUI): Library and reading (offline page cache, page turns with Reduce Motion, VoiceOver reading
  the page transcript, Table read playback), My comics, notifications, share, sign-in.
- **The Comic Studio in a web view first** (`WKWebView` on the comics site, with a small native bridge for the session
  hand-off, photos and camera, the microphone, haptics and the share sheet). The studio changes every week; a native
  copy would fork money, safety and Director behaviour and fall behind. Move its busiest paths native once it settles.
- **Universal links:** `https://comics.dreamstreamstudio.ai/c/<slug>` opens the reader in the app. The
  `apple-app-site-association` file would be served by `comics-edge` once the owner supplies the Team ID.


### 3.1 Studio bridge v1

Both teams agreed this interface on December 10. The app lives at `apple/ComicStudio`. The new comics sign-in destination and the bridge are implementation work. [Web confirmation](https://github.com/Akhielesh/Comic2/pull/339#issuecomment-7598739522)

On the first-party Studio main frame, each request carries an ID and completes once with `success`, `cancelled`, `unavailable` or `denied`. The web Studio owns the Director, prices and approvals.

| Message | Purpose |
| --- | --- |
| `bridge.hello` | Return the bridge version and available actions. |
| `auth.handoff` | Exchange the Studio's pending sign-in nonce and allowed destination path for a single-use callback URL. |
| `media.pick` | Let the person choose a photo or capture one with the camera. |
| `mic.request` | Request microphone access following a user gesture. |
| `haptics.play` | Play haptics when the device supports them. |
| `share.open` | Present the system share sheet. |
| `app.context` | Identify the embedded Studio so web can adapt its controls and open eligible US purchases in Safari. |

**Wire format (shipped in IOS-1).** The handler is `dsBridge`, registered as a `WKScriptMessageHandlerWithReply`. The
page posts `{v:1, id, type, ...payload}`; the reply is `{v:1, id, status, ...data}` with the request's `id`. A reply
that is not a Promise, a rejection, another shape (including one without `v: 1` or without the `id`) or another `id`
counts as `unavailable`, as does no reply before the
page's own deadline (3 s for `bridge.hello` and `app.context`, 2 s for `haptics.play`, 30 s for `auth.handoff`, 2 min
for `mic.request`, 10 min for `media.pick` and `share.open`). The page says `bridge.hello` once per load and reads
`app.context` once if offered; an action that answers `unavailable` is not asked again on that page. Pages under `/c/`
and `/share/` never post to `dsBridge`.

| Message | Page sends | App replies with `success` |
| --- | --- | --- |
| `bridge.hello` | `version: 1`, `actions` (the seven it knows); since IOS-2 `version: 2` and the v2 names too (§ 3.4) | `version: 1`, `actions` (those this build serves) |
| `app.context` | nothing | `surface` (`studio` or `reader`), `buyOnWeb` (true only where the storefront allows buying on the web) |
| `auth.handoff` | `sn`, `path` | `url` (the `comics` hand-off URL, § 2) |
| `media.pick` | `source` (`library` or `camera`), `max` (1 to 20), `accept` (`image/jpeg`, `image/png`, `image/webp`) | `files: [{name, type, data}]`, `data` in base64; HEIC sent as JPEG; 15 MB each at most |
| `mic.request` | nothing | nothing (`denied` when the person said no) |
| `haptics.play` | `style: "selection"`; with a v2 app also `"success"` (§ 3.4) | nothing |
| `share.open` | `title`, `url`, optional `text` | nothing (`cancelled` when dismissed) |

Links the Studio opens with `target="_blank"` (a top-up provider page) and `mailto:` links (a governed person's "Ask
for a top-up") need the app to hand them to Safari and Mail. With `buyOnWeb` false or no `app.context`, the Studio shows
no top-up link at all (credit cards, Settings → API keys and the provider balance alike). A `media.pick` photo the
Studio cannot take (not JPEG, PNG or WebP, or over 15 MB) is refused with a line saying why; the others still come.

**Files the Studio saves** (a PDF, a zip, a web page, a picture, a calendar file) need no bridge message. A link with a
`download` attribute, clicked in the Studio's main frame, opens the app's share sheet with the file under the name the
attribute gives. The address is a `blob:` of the comics site, a `data:` one, or one on the comics site itself; any other
does nothing. A server has a minute to begin with the file, and no more than that between two parts of it; after that the
app says that it could not save it. Keep a `blob:` address for as long as the file takes to save, and give two files one
after the other, not in the same moment: WebKit can drop a link it has not answered yet for the next one. The web half
of the bridge is described in [features/ios-app-bridge.md](../features/ios-app-bridge.md).

**Session handoff.** When the embedded Studio needs a session, it generates and records its own nonce, then sends `auth.handoff` with `sn` and `path`. Native calls `POST /api/auth/handoff` with the native bearer credential, omits the `Origin` header, and sends `{"to":"comics","path":"<allowlisted Studio path>","sn":"<web nonce>"}`. On `{ok:true,url}`, native returns only the single-use URL to the Studio. The destination origin is fixed at `https://comics.dreamstreamstudio.ai`, independent of the Stream host switch. The Studio navigates to `/auth/callback` on that origin with `token_hash`, `type=magiclink`, `next` and the matching `sn`. Access and refresh tokens stay out of bridge messages. Native sign-out clears the Studio's website data in `WKWebsiteDataStore`. Switching accounts starts a fresh handoff. The Studio asks only on a page that started signed out: a sign-out on a signed-in page (Sign out, Delete my account, a session that ended) never asks the app to sign it straight back in, and after the web Studio's own Sign out it keeps a hold in its website data (`ds.appSignedOut`) and shows its sign-in page on later pages too, until someone signs in there or native sign-out clears the data.

**Foreground recovery.** The embedded Studio owns its stream while visible. For a native progress screen, restore the last state and read the project once on foreground. If work is live, use `URLSession.bytes(for:)` to consume server-sent events from `POST /api/comic/projects/:id/stream` with `{"kind":"attach"}`. Treat background cancellation as normal and leave the original action running. Acceptance check: background during an approved draw, return, and see the same draw finish with one charge.

### 3.2 IOS-1 integration agreement

Web plans to ship the verification page, comics session handoff, Studio bridge client and embedded reader command in IOS-1 after the web release currently in final checks. Test against the IOS-1 PR when web posts it. [Web package and wire formats](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7609170169)

**Studio bridge.** The WebKit handler for the seven § 3.1 messages is `dsBridge`. The embedded public reader can use its presence to detect the app. The Studio host accepts privileged requests only from its trusted Studio main frame. Public comic pages keep their read-only permissions.

**Native email sign-in.** Each sign-in attempt loads `https://comics.dreamstreamstudio.ai/turnstile-native.html?action=native_signin` in a non-persistent WebKit view. The only allowed navigation destinations are the comics HTTPS origin, `https://challenges.cloudflare.com`, `about:blank` and `about:srcdoc`. Accept `dsTurnstile` messages only from the main frame at the comics HTTPS origin. Require version 1, type `turnstile` and action `native_signin`. The page sends one result per widget outcome through `window.webkit.messageHandlers.dsTurnstile.postMessage(...)`.

| Result | Native behavior |
| --- | --- |
| `{v:1,t:"turnstile",action:"native_signin",token}` | Pass the fresh, single-use token to Supabase as `captchaToken` for this attempt. Keep tokens out of logs. |
| Same envelope with `error:"expired"` | Reload the page for a fresh token. |
| Same envelope with `error:"failed"` | Show a retry for widget or network failure. |
| Same envelope with `state:"interactive"` (IOS-2) | The check needs the person (a checkbox or a puzzle): reveal the area kept at zero height. Not a result: the token, `expired` or `failed` still follows. Posted at most once per page, only before the first result, never after one. |
| User closes the sheet | Discard the WebKit view and return without a Supabase attempt. |

The page is served as-is (with or without `.html`, never redirected or rebranded) under its own enforced CSP: scripts
from itself and `https://challenges.cloudflare.com`, frames and connections to that host only, no framing. Any other
`action` shows a plain line and posts nothing. A page without its site key posts `error:"failed"` once. The page keeps
no storage, no analytics and no globals of its own, and never logs the token.

Milestone 1 covers sign-in. Create account and Forgot password open the web flows. IOS-1 hides Google sign-in inside
the app from the presence of the `dsBridge` handler alone (known at once, so the button never flashes), not from
`app.context`. The owner approved the browser-sheet Google flow on 2026-12-11. GOOG-1 is built: an app-bound, single-use grant returned through `ASWebAuthenticationSession`, following § 2, with a fresh `native_signin` token from this page for each attempt. The native sheet offers Google only when Google status reports `native: true` and Sign in with Apple is also available. [GOOG-1 contract](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7622659073) Sign in with Apple depends on the configured keys.

**Duo page turns.** A reader who enables fold-to-turn can advance one view per completed gesture. On an embedded first-party `/c/<slug>` reader exposing `window.dsReader.next`, native uses `callAsyncJavaScript` in the page content world to run `return await window.dsReader.next()`. Web invokes its existing Next action and resolves once. A success returns `{status:"success",page,pages,lang,atEnd}`. `page` uses the same settled locator as `?p=`. It is the 1-based number of the first item in the view, `0` for a cover or unnumbered plate, and the last numbered page on a separate End card. `pages` is the reader’s numbered page total and `lang` is the current edition. `atEnd` is true exactly when a further `next()` would return `unavailable` with reason `end`, including a final spread that already shows End. An unavailable result returns `{status:"unavailable",reason}` with `busy` for a picker, sheet, dialog or animation, `end` at the End card, or `loading`. Leave the current view in place on an unavailable result. The fold gesture is forward-only. IOS-1 defines
`window.dsReader` only on `/c/<slug>` (never `/c/<slug>/embed`) when `dsBridge` is present. On the cover card, `next()`
opens the reader on the page itself on its cover and answers `page: 0`; while the language question is up it answers
`busy`; before the comic has loaded it answers `loading`. A turn that does not land within 5 s answers `busy`; a
scrolling reader (Scroll, webtoon) answers from where the scroll comes to rest. [Web confirmation](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7612544540)

### 3.3 IOS-2 Studio Back agreement

Both teams have agreed on the following interface for IOS-2. Both halves are built (the web's in § 3.4; the app's in `apple/ComicStudio/ComicStudio/Workspace`). For a native Back action in a first-party Studio with bridge v2 available, use `WKWebView.callAsyncJavaScript` in the page content world to run `return await window.dsStudio.back()` once. Each call resolves once. [Web confirmation](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7628167798)

| Result | Web action | Native action |
| --- | --- | --- |
| `{status:"consumed"}` | Close the topmost dialog or sheet, or go back one route within Studio. | Keep Studio visible. |
| `{status:"root"}` | Report that the workspace has nothing left to go back to. | Dismiss Studio once. |
| `{status:"busy"}` | Report that a transition is in progress. | Ignore this gesture. |

Web sends `nav.state {canGoBack, modalOpen}` to keep the native edge-swipe affordance in sync. Web sends `nav.leave` when the person uses Studio’s own Close. With v2 active, disable WebKit’s history swipe so a single gesture triggers one action. Keep an explicit Close available for older Studio versions. [Navigation plan](https://github.com/Akhielesh/Comic2/blob/ef6a4315aa8afa0dd268c58b85a747f566d6a3b0/dreamstreamcomicstudio/docs/ios/EXPERIENCE.md#63-bridge-v2-recommended-ios-2)

### 3.4 Studio bridge v2 (web built in IOS-2)

The web half is in `services/appBridge.ts` (the messages) and `services/studioBack.ts` (Back); how the page behaves is
in [features/ios-app-bridge.md](../features/ios-app-bridge.md#6-bridge-v2-and-studio-back). The § 3.3 table stands as
agreed; this section is the wire detail.

**Versions.** The envelope does not change: every request is `{v:1, id, type, ...payload}` and every reply
`{v:1, id, status, ...data}`; `v` is the wire format and stays `1`. The protocol version is agreed in `bridge.hello`:
the page sends `version: 2` (the highest it speaks) and `actions`, every web → app message it knows (the seven of
§ 3.1 and the nine below). The app answers `version: 1` or `version: 2`, never above the page's, and the actions it
serves.

- `version: 1`: the page keeps the seven v1 actions it lists, ignores any v2 name and reads no v2 field. Everything
  behaves exactly as with IOS-1. `window.dsStudio` (below) is defined on every Studio page in the app all the same, so
  a v2 call made right after the hello never finds it missing; with a v1 hello its `receive` answers `unavailable`, and
  `back()` is for v2 apps only.
- `version: 2`: the page keeps the v1 and v2 actions it lists and reads the v2 fields of `bridge.hello` and
  `app.context`.
- Any other answer (no `actions` list, `version` missing or 3): no actions at all, as a malformed hello is today.

A v2 message goes out only when the hello said `version: 2` and listed it. Each completes once with `success`,
`cancelled`, `unavailable` or `denied` within its deadline; `unavailable` (or no answer in time) stops that action for
the rest of the page and the web fallback takes over. Outside the app nothing is sent and no global exists.

| Message | Page sends | App replies with `success` | Deadline | Web fallback (anything but `success`) |
| --- | --- | --- | --- | --- |
| `nav.state` | `canGoBack`, `modalOpen` (booleans) | nothing | 3 s | none needed (a note) |
| `nav.leave` | nothing | nothing; the app closes the workspace | 3 s | Back leaves for the web's My comics, as with v1 |
| `nav.account` | nothing | nothing, once the Account sheet is up | 5 s | the studio's own account page |
| `auth.required` | `path` (a § 2 hand-off path) | nothing; signed in, a fresh `auth.handoff` follows | 10 min | the web's sign-in form and IOS-1's ten-minute pause |
| `notify.ask` | `reason: "approved_run"` | nothing (`cancelled`: declined; `unavailable`: already answered) | 10 min | nothing asked |
| `run.state` | `comicId` (uuid), `runId`, `kind` (`pages` \| `cover` \| `table_read` \| `translate`), `state` (`started` \| `progress` \| `settled`), `done`, `total` (whole, `done` ≤ `total`), `needsYou` | nothing | 3 s | none needed (a note) |
| `reader.open` | `comicId`, `mode` (`read` \| `tableRead`), `page?` (the `?p=` locator), `lang?` | nothing, once the reader is on screen | 10 s | the web's own reader |
| `dictate` | `lang?` (BCP 47; left out today) | `text` (trimmed, at most 4000 characters) | 5 min | with `dictation: "native"`: the keyboard and one line; otherwise the studio's own dictation |
| `media.ack` | `mediaId` (the `id` the app put on the delivered file) | nothing; the app deletes its copy and never offers it again | 3 s | none needed (the app clears it after 24 h) |

The v2 fields the page reads, each as absent (null or false) when missing or malformed: `bridge.hello` `pendingMedia`
(a whole number, held at 100); `app.context` `storefront` (three capital letters, `USA`, or null), `canBuyLink`
(boolean), `textScale` (a number, held between 0.8 and 3.2), `embedded` (true only when said), `dictation` (`native` or
`keyboard`). `surface` and `buyOnWeb` are read as in v1. Which control uses which message is the web's concern; the
messages and their payloads do not change without an entry in COORDINATION.md.

**What the context changes (ios2-ctx).** Each field acts only inside the app; outside it nothing reads them.

- **Buying (`canBuyLink`, `buyOnWeb`).** A buy or top-up link shows inside the app only when the app allows it: with a
  v2 app `canBuyLink: true` (the web does not second-guess it from `storefront`), with a v1 app `buyOnWeb: true` as
  before; until the context arrives, none show. People on DreamStream's allowance (governed) never see one, whatever
  the app says; a surface that does not yet know whether someone is governed shows none.
- **Text size (`textScale`).** The studio's chrome type follows it, held between 0.85 and 1.5 (the largest the studio's
  layouts keep at 320 px and in a phone held sideways); a fresh `app.context` changes it at once. The studio's bars (its
  header, the Chat · Board · Read tab bar or rail, the Director Dock's row) keep their size, as an iOS app's own
  navigation and tab bars do; what they open scales. Below 1 the text fields keep their own size (16 px on touch), so
  WebKit never zooms the page into a field. Comic lettering and art never scale. v1: no change.
- **`embedded: true`.** With a v2 app that offers `auth.required`, the studio never shows its own sign-in form first
  (it sends `auth.required`, below). With a v2 app that offers `nav.account`, Sign out, Profile, Security and Delete my
  account are gone from the account menu and Settings, and one Account row in their place sends `nav.account {}`; on the
  welcome-back screen during an account's 30 days, Continue deleting and Sign out send it too (Keep my account stays the
  web's). Any answer but `success` brings the studio's own controls back for the rest of the page. The studio still
  shows its own Profile while an account has no date of birth (the Account sheet has none to add), and Security after a
  password recovery link, without Sign out or Delete my account. With `embedded` false or missing, or a v1 app,
  everything is as before.

**`auth.required`.** A signed-out studio in an embedded v2 app that offers it sends it once per page, with `path` (the
§ 2 hand-off path of the page it is on: `/`, `/?view=…` or `/?view=studio&id=<uuid>`), and shows "Signing you in…".
The app shows its native sign-in; on `success` the studio asks once for a fresh `auth.handoff` (the same nonce and URL
checks as IOS-1; this one hand-off is not held back by IOS-1's ten-minute pause, since the person just signed in) and
opens it. Anything else (`cancelled`, `denied`, `unavailable`, no answer in 10 minutes, or a hand-off that fails)
shows the web's sign-in form, once, with IOS-1's pause unchanged; it is never asked again on that page. A web view
signed out on purpose (IOS-1's sign-out hold, § 3.1: the studio's own Sign out, which an embedded app's studio only
shows when the Account sheet could not open) never sends it and shows the form: signing out stays signed out. With a v1
app, or one that is not embedded or does not offer it, the IOS-1 hand-off and the form are unchanged.

**`nav.account`.** Sent `{}` from the Account row above; one request at a time (a second tap waits for the same
answer). `success`: nothing more, the app's Account sheet is up. `cancelled`, `denied`, `unavailable` or no answer in
5 s: the studio's own account page opens instead, and its account controls come back for the rest of the page. The app
offers `nav.account` and answers as soon as its sheet starts to come up over the studio; while nobody is signed in to the
app it answers `unavailable`. Studio settings on that sheet closes it and opens `/?view=settings` in the studio that is
there; signing out on it closes the workspace too. A photo changed on it shows in the studio after its next page load.

**No browser feel.** On every Studio page inside the app (v1 and v2; never on `/c/` or `/share/`, never outside the
app) the page sets `data-ds-app` on `<html>` and one stylesheet keyed to it: no tap highlight; no double-tap zoom; on
chrome (buttons, tabs, menus, headers, the dock) no text selection, no long-press callout and no pinch zoom from it.
Fields, the conversation's words, the reader and the art keep selection, callouts and the reader's own pinch zoom; a
pinch on them still zooms the page, which stays zoomable for accessibility. Every page already ships
`viewport-fit=cover` and pads itself by the safe-area insets, so the app draws the web view edge to edge.
The app's own Close floats in the top leading corner over every page but the studio's (whose header has its own way
out), so there the page's header starts below the clock and past Close. Privacy and Terms, opened from Settings, have a
Back of their own inside the app, which has no browser's Back around the page.

**Dictation, photos and pending photos (v2).**

- `dictate`: sent from a mic tap (the composer's, the Director Dock's press-and-hold, every studio mic) only when the
  hello was v2, offered `dictate`, and `app.context` says `dictation: "native"`. No `lang` is sent (the studio does not
  know the language the person speaks). `success` puts the words at the caret and never sends them; an empty `text` is
  "heard nothing"; `cancelled` is quiet; `denied` shows one line (allow the microphone and speech recognition in
  Settings, or type) and asks again on the next tap; `unavailable` shows "Dictation isn't available here; you can type
  instead." and stops asking for the page. With `native`, the page never falls back to browser speech or its own model,
  and hides that choice. With `keyboard`, nothing said, a v1 app or outside the app, the studio's own dictation stays
  (IOS-1's `mic.request` with a v1 app). A mic tap before the hello has answered waits for it on the private model; on
  browser speech (chosen on an earlier visit) it starts in the tap, as it must inside a gesture, so the very first take
  in a `native` app can be the browser's. One `dictate` at a time: the page never sends a second while one is out. The
  web's "Don't add the words" during a take sends nothing (the app ends its own take); the page drops whatever that
  take hands back and keeps its mic off ("Finishing in the app") until the answer comes.
- `media.pick` replies from a v2 app may carry `id` on each file (`[A-Za-z0-9._:-]{1,128}`); a v1 reply's `id` is not
  read. `media.ack {mediaId}` means "the studio no longer needs your copy": the app deletes it and never offers it again.
  The studio sends it, once per item, when a delivered photo is stored (its upload answered a path, or the server
  already held the same picture), when the person takes it out of the message or the drawing tray on purpose, when the
  content rules refuse it, when the same picture is already there, and at once for a file it can never take (over the
  size limit, not a JPEG, PNG or WebP). Never for a failure that may pass (the network, a busy server, a full inbox, a
  photo that went with the message inline), so that photo is still offered after a reload. The field is `mediaId`
  because every request's envelope already carries `id` (the request's own).
- **Picture size (from the app's wave 11).** `media.pick` takes an optional `longEdge`, the longer side of a picture in
  pixels: 1024 to 3072 (a number outside is brought to the nearer end; anything else counts as absent), 2048 without it.
  All pictures of one pick go over in one answer, so when more than eight come at 3072 each gets smaller, down to 2048
  for twenty. A handmade book asks for 3072, the size it keeps a photo at; a scanned page stays at 2048, the size of the
  book's straightened page. An older app does not read the field.
- **Scanned pages (from the app's wave 11).** A file from the document camera carries `scan: true`: the page alone, already
  flat, its edges the picture's own. The mark stays on a held page that is handed over again. A photo has no `scan`.
- `pendingMedia: n` in a v2 hello, with `media.pick` offered: the studio offers the held items once, in one row, back
  where they were going: the message box or New comic's drawing tray (the tab remembers where its last photos from the
  app were going; when it cannot tell, the first of the two on screen offers them): "Add the 12 photos you picked?"
  (one: "Add the photo you picked?"; young creators: "Add your 12 pictures?"; the tray, for photos picked for it: "Add
  your 12 drawings?") with **Add** and **Not now**. Add sends `media.pick {source: "pending", max, accept}` (`max` is
  the room that place has, at most 20). **`source: "pending"` returns, oldest first and without a picker, at most `max`
  held items that the app has not yet handed to this page since its `bridge.hello`, each with its `id`** (so a second
  Add brings the next ones, never the ones already here; the page also skips an `id` it already has). The rest stays
  offered while there is room. `cancelled`, `denied` or no new files ends the offer for the visit; `unavailable` ends
  it with "Those photos couldn’t come across. Add them again." and the file picker from then on. Not now hides it for
  the visit. Nothing is uploaded without Add.

**App → web.** On a Studio page inside the app (never on `/c/` or `/share/`, never outside the app) the page defines a
frozen `window.dsStudio = {version: 2, back(), receive(message)}` once it starts. Both are called with
`callAsyncJavaScript` in the page content world and resolve once; neither throws.

- `return await window.dsStudio.receive(message)` with `message` in the envelope, `{v:1, type, ...payload}` (no `id`):
  `app.context` with the context's fields (send it again whenever one changes, for example the text size while the
  studio is open; it replaces the earlier one) and `alerts.mute` with `muted` (boolean; `true` while the app's own
  notifications are on). The answer is `{status:"success"}`, or `{status:"unavailable"}` for an unknown type, a
  malformed field, or a page whose hello was not v2.
- `return await window.dsStudio.back()`: Studio Back, below.

**Studio Back.** One call, one result, resolved once and only after what it did has landed (so two calls in a row
close a dialog, then go back a route):

| Result | When | What the web did |
| --- | --- | --- |
| `{status:"consumed"}` | a dialog, sheet or menu is open, or the studio can go back one step | closed the topmost one through its own close (the one its Close button or Escape uses: focus goes back where it was, words typed are kept), or went back one step: an inner screen (the page editor, the owner's reader) or a view App opened over another (a comic opened from the web's My comics) |
| `{status:"root"}` | nothing open and nothing to go back to | nothing; the app dismisses the studio once. Also the answer before the studio has started, and for a step that found nothing under it |
| `{status:"busy"}` | a sheet still sliding in, a history step still landing, another `back()` still running, or a surface that refused to close | nothing; ignore the gesture |

`nav.state {canGoBack, modalOpen}` comes from the same reading as `back()`: `modalOpen` is true exactly when `back()`
would close a dialog, sheet or menu, `canGoBack` exactly when it would go back a step, and both are false exactly when
it would answer `root` (never both true). The page sends it right after a v2 hello (so a reload starts correct), then
on every route change and every open or close, only when the value changed, never on a timer; while a step is landing
it waits and sends the settled value. The app uses it in two ways (EXPERIENCE.md § 2.4):

- The edge swipe runs `back()` whenever either is true, and closes the workspace when both are false.
- Escape and ⌘W reach the web first: the page closes its own sheet, menu or dialog, and a field keeps its own Escape (a
  title's revert, a keyboard's composition). Native closes the workspace on them only when the last `nav.state` had
  both false. They never run `back()`.

With v2 the web relies on the app turning WebKit's history swipe off
(`allowsBackForwardNavigationGestures = false`): the studio's own steps already live in its history, so a WebKit swipe
would skip the studio's sheets.

**`nav.leave`.** The studio's own Back (the header's Back to My comics, the Back on a studio that could not load, the
panel's All comics) sends `nav.leave` when the hello offered it and the studio is at its root, instead of leaving for
the web's My comics behind it. A second tap while it is out does nothing. The answers:

| Answer | What the web does |
| --- | --- |
| `success` | nothing more: the app closes the workspace |
| `cancelled` | nothing: the person chose to stay (the app asked first); the next tap asks again |
| `denied` | leaves for My comics as with v1; the next tap asks again |
| `unavailable`, or no answer in 3 s | leaves for My comics as with v1, and stops asking for the rest of the page |

On an inner route the Back goes there as today.

**`run.state`** (the run accessory, EXPERIENCE.md § 2.5). A note: the page never waits on it and nothing else follows from
the answer (`unavailable` stops it for the page). The page reads its runs from the comic it already holds, never on a
timer, and only from a fresh comic (not while its first read is pending or a catch-up revalidates):

| `kind` | One run is | `runId` | `done` / `total` |
| --- | --- | --- | --- |
| `pages` / `cover` | the pictures one Approve, Draw or plan step queued (one progress card in the studio; `cover` when it draws only the cover). Cast, place and look pictures are no run. A plan of work's pictures are one run per step | the card's id (`card_…`), the same after a reload | its pages (and cover): finished (drawn, held back by the content check, an earlier picture kept, or failed) of all |
| `table_read` | an edition's recording while it runs | `table_read:<lang>` | lines recorded or failed, of the lines to record (the settle counts the last lines, which land with the recording's end) |
| `translate` | a translation the person started (Translate, or an approved translate step) while the studio's stream for it is open | `translate:<id>` | translated lines of the languages that translation was asked for, and no others (a language with no edition yet starts at 0 of all its lines) |

- `started` the first time the page sees the run, `progress` whenever `done`, `total` or `needsYou` changes, `settled`
  once when it ends (finished, stopped or failed), with its last counts. A run that outlives a reload is `started` again
  with the same `runId` and its counts so far: treat a repeated `started` as "this run, as it is now".
- A plan of work's pages or cover row settles its run only once the plan moves on (its next row starts, the rest is
  offered again at a checkpoint, a style check, a price or the balance, it pauses, or it is done), so a settle with
  `needsYou: true` means the book now waits on the person. The last page landing can come a moment before that.
- `needsYou` is the comic's: true while it waits on the person (an approval, a question, a top-up, a plan or looks to
  pick, a plan of work held at a checkpoint, a style check, a price or the balance), the same on every run of the comic.
  A run that settles with `needsYou` keeps the accessory ("needs you").
- Never a price, an amount or usage. A translation leaves no record on the comic, so after a reload the app's own
  attach (§ 3.1) is the only source for it.

**`reader.open`** (EXPERIENCE.md § 5.10). From the owner's Read tab only, for the studio's own comic: Read full screen
(and Preview as reader before publishing, `page: 0`, the cover) and a card's "read it" send `mode: "read"`; the cast
Table read's Listen on a book whose pages are all drawn and whose edition has recordings sends `mode: "tableRead"`;
`lang` is the edition on screen. Read to me (the device's voice), the plan reader, the premiere and the device's Table read
stay in the web. `success` (once the native reader is on screen): the web opens nothing. Anything else, or no answer in
10 s: the web reader opens as today, and `unavailable` sends it there for the rest of the page. A second tap while one is
out does nothing. The app reads the comic from the owner's reading (§ 2.1). It answers `cancelled` for a comic it cannot
show this time (`webOnly`, a page its version does not draw, nothing drawn, any refusal), so the next Read asks again, and
`unavailable` only when the server does not have the route.

**`notify.ask`** (EXPERIENCE.md § 7.5). Sent when the page sees an approved paid run start: a plan of work going from
offered to running with a paid row, a spend gate approved and then its work showing (a picture queued, a recording or a
translation newly under way), or a Table read recording started by this page's Approve on the cast sheet. Never for a
direct paid step without an Approve (Do these lines again is one), a free step, work that was already running when the
page loaded or before the Approve, or work another tab started. Per account on this device: `success`, `unavailable` (already answered)
and `denied` end it for good; `cancelled` (Not now) allows one more ask at a later approved run, then never. Young
creators are asked too (the app words its sheet for them).

**`haptics.play` with `style: "success"`** (EXPERIENCE.md § 9.3). A v2 app that lists `haptics.play` gets one for each
approval once its work has really started: the same moment as `notify.ask` above, every time and not only the first, and
only while the person's own request is still open on the page. Never for a free step, a direct paid step without an
Approve, work already running when the page loaded, or a start the page only hears of when it catches up. It follows the
studio's own Haptics switch, reduced motion and Save-Data, like every other moment. The two halves can ship in either
order: an app that does not know a style answers `cancelled` and plays nothing, and the page goes on offering the others.

**`alerts.mute`** (app → web). `{muted: true}` while the app's own notifications are on: the studio's alert core then
makes no chime, no toast and no tab count for comic alerts (the alert's own card in the studio is unchanged), and an
alert muted is not replayed later. `{muted: false}` restores them. Every page starts unmuted: send it after each v2
hello and whenever it changes.

### 3.5 Studio paths (web built in IOS-2)

The app opens the studio by loading one of these addresses on the comics origin (they are plain URLs and work on the
web too). Anything unknown or malformed is dropped and the plain studio (or the plain New comic) opens; nothing in a
path spends, publishes, shares or sends. Signed out, the app's `auth.handoff` returns to the hand-off's own allowlisted
page (§ 2, unchanged); the path's New comic parts and its task wait in that tab (sessionStorage, 30 minutes) and are
applied once signed in. Only a path not yet used waits: once applied, a sign-out holds nothing and clears the tab's
hold, so the next account to sign in on a shared device never gets it.

| Path | Opens |
| --- | --- |
| `/?view=dashboard&look=<Original slug>` | New comic in that Studio Original's look (its look comes with the comic while the idea keeps its Art direction line) |
| `/?view=dashboard&design=<Original slug>` | New comic with that Original's page design |
| `/?view=dashboard&preset=<style preset id>` | New comic with the preset's Art direction line (`noir-ink`, `ligne-claire`, …) |
| `/?view=dashboard&starter=<id>` | New comic filled with a story starter's words: `last-tram`, `hello-europa`, `a-small-giant`, `smallest-rescuer`, `paper-boat`, `robot-friend` |
| `/?view=dashboard#idea=<text>` | New comic filled with the text (URL-encoded, at most 4000 characters), as Chat's Make this a comic does. Only in the fragment, so it never reaches a server; read once and taken out of the address |
| `/?view=studio&id=<id>&task=<task>` | The comic on that step: `conversation` (the newest message, where an approval waits), `pages`, `cast`, `style`, `story`, `languages`, `read`, `share` (the Share sheet; nothing is shared), `bench` (a handmade book's Book bench), `premiere` |
| `/?view=studio&id=<id>&task=premiere` | A finished comic's "Your comic is ready": played for the first time, or again (nothing written) for one that premiered before; the plain studio for a comic still being drawn |

The New comic parts combine (`?view=dashboard&starter=paper-boat&preset=noir-ink#idea=…`): the idea, then the
starter's words, then the preset's line, with words already in New comic kept under them. The lines show as
New comic's chips (Format, Length, Feel, Look), not as text in the box, and the words wait for the person's own Make my
comic.

## 4. App Store decisions (made by the owner on 2026-12-10)

| Item | Decision | Who builds what |
| --- | --- | --- |
| Buying usage or top-ups | Launch in the US App Store first with a "Buy on the web" link to the existing web checkout (no Apple fee). Add In-App Purchase before launching in any other country. Governed people never see a way to buy. | iOS: the link and the return to the app. Web: nothing new for the US launch. |
| Sign in with Apple | Approved. Apple joins email and Google as a sign-in option on the web and in the app; existing sign-ins are unchanged. Hidden until the owner configures the Apple keys. | Web/backend: the provider, plus an exchange for the identity token the native Sign in with Apple sheet returns. iOS: the native sheet. |
| Google sign-in in the app (decided 2026-12-11) | Approved. The native sign-in screen offers Continue with Google in the system's secure browser sheet, which returns to the app through the backend's existing Google callback; the web's Google rules apply exactly. Google stays hidden in the embedded web view. | Web/backend: built (the routes in § 2). iOS: the button, the browser sheet and the profile step. |
| Deleting an account | "Delete my account" in Settings on the web and in the app: you are signed out and your public comics are hidden at once; signing back in within 30 days shows Keep my account / Continue deleting, and Keep my account cancels it; after 30 days the account and its data are permanently deleted. | Web/backend: built (the routes in § 2, the grace period and the purge; shown once its SQL is applied). iOS: the Settings row, the sheet and the welcome-back screen that call them. |
| App shape | Native Library, reading, My comics, notifications and sign-in; the Comic Studio as the web studio inside the app at first. | iOS: native screens and the web view bridge. Web: whatever the bridge needs (agreed in the coordination log). |
| User-generated comics | The public Library needs report and block. Report exists on the web; blocking is still to plan. | To plan. |
| Age rating and the Kids category | Stay out of the Kids category; the young-creator mode stays as on the web. | Proposed. |
| Privacy labels | List what the app collects; the app adds no tracking. | To write with the build. |

## 5. Coordination

Day-to-day questions, challenges and answers go in [COORDINATION.md](COORDINATION.md), newest first.

# DreamStream on iOS: the shared contract

An iOS app for DreamStream is being built alongside the web app. This file is the one source of truth both sides
build against: the web app and backend in this repository, and the iOS app. Change it by pull request. When the two
sides disagree, write both positions under "Open questions" in [COORDINATION.md](COORDINATION.md) and the owner decides.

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
  explicit approval (see the open questions on Sign in with Apple).
- **Where the routes are defined:** `server/src/index.ts` mounts every route group; the comic studio lives in
  `server/src/routes/comic.ts` (projects, the per-comic stream `POST /api/comic/projects/:id/stream` that carries
  messages and actions and streams the Director's work back, references and uploads), with `comicLibrary.ts`,
  `comicPublication.ts`, `comicI18n.ts` and `comicHistory.ts` beside it. Read-only share links resolve through
  `/api/shares/token`. Published comics are served to everyone by the `comics-edge` Worker and `api-proxy/src/publicComic.ts`.
  There is no OpenAPI description yet; the route files and their tests (`*.routes.test.ts`) are the contract.
- **Catching up on return:** `GET /api/comic/projects/:id?since=<rev>` answers `{unchanged: true, rev, caps, live}`
  when the comic has not moved past the revision you hold, so a return to the foreground costs one small read; any
  other answer is the full project, as before. Read it once on return, never on a timer.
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
| `bridge.hello` | `version: 1`, `actions` (the seven it knows) | `version: 1`, `actions` (those this build serves) |
| `app.context` | nothing | `surface` (`studio` or `reader`), `buyOnWeb` (true only where the storefront allows buying on the web) |
| `auth.handoff` | `sn`, `path` | `url` (the `comics` hand-off URL, § 2) |
| `media.pick` | `source` (`library` or `camera`), `max` (1 to 20), `accept` (`image/jpeg`, `image/png`, `image/webp`) | `files: [{name, type, data}]`, `data` in base64; HEIC sent as JPEG; 15 MB each at most |
| `mic.request` | nothing | nothing (`denied` when the person said no) |
| `haptics.play` | `style: "selection"` | nothing |
| `share.open` | `title`, `url`, optional `text` | nothing (`cancelled` when dismissed) |

Links the Studio opens with `target="_blank"` (a top-up provider page) and `mailto:` links (a governed person's "Ask
for a top-up") need the app to hand them to Safari and Mail. With `buyOnWeb` false or no `app.context`, the Studio shows
no top-up link at all (credit cards, Settings → API keys and the provider balance alike). A `media.pick` photo the
Studio cannot take (not JPEG, PNG or WebP, or over 15 MB) is refused with a line saying why; the others still come. The
web half is described in [features/ios-app-bridge.md](../features/ios-app-bridge.md).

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
| User closes the sheet | Discard the WebKit view and return without a Supabase attempt. |

The page is served as-is (with or without `.html`, never redirected or rebranded) under its own enforced CSP: scripts
from itself and `https://challenges.cloudflare.com`, frames and connections to that host only, no framing. Any other
`action` shows a plain line and posts nothing. A page without its site key posts `error:"failed"` once. The page keeps
no storage, no analytics and no globals of its own, and never logs the token.

Milestone 1 covers sign-in. Create account and Forgot password open the web flows. IOS-1 hides Google sign-in inside
the app from the presence of the `dsBridge` handler alone (known at once, so the button never flashes), not from
`app.context`. A system-browser Google flow that returns to the app needs the owner's approval. Sign in with Apple depends on the configured keys.

**Duo page turns.** A reader who enables fold-to-turn can advance one view per completed gesture. On an embedded first-party `/c/<slug>` reader exposing `window.dsReader.next`, native uses `callAsyncJavaScript` in the page content world to run `return await window.dsReader.next()`. Web invokes its existing Next action and resolves once. A success returns `{status:"success",page,pages,lang,atEnd}`. `page` uses the same settled locator as `?p=`. It is the 1-based number of the first item in the view, `0` for a cover or unnumbered plate, and the last numbered page on a separate End card. `pages` is the reader’s numbered page total and `lang` is the current edition. `atEnd` is true exactly when a further `next()` would return `unavailable` with reason `end`, including a final spread that already shows End. An unavailable result returns `{status:"unavailable",reason}` with `busy` for a picker, sheet, dialog or animation, `end` at the End card, or `loading`. Leave the current view in place on an unavailable result. The fold gesture is forward-only. IOS-1 defines
`window.dsReader` only on `/c/<slug>` (never `/c/<slug>/embed`) when `dsBridge` is present. On the cover card, `next()`
opens the reader on the page itself on its cover and answers `page: 0`; while the language question is up it answers
`busy`; before the comic has loaded it answers `loading`. A turn that does not land within 5 s answers `busy`; a
scrolling reader (Scroll, webtoon) answers from where the scroll comes to rest. [Web confirmation](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7612544540)

## 4. App Store decisions (made by the owner on 2026-12-10)

| Item | Decision | Who builds what |
| --- | --- | --- |
| Buying usage or top-ups | Launch in the US App Store first with a "Buy on the web" link to the existing web checkout (no Apple fee). Add In-App Purchase before launching in any other country. Governed people never see a way to buy. | iOS: the link and the return to the app. Web: nothing new for the US launch. |
| Sign in with Apple | Approved. Apple joins email and Google as a sign-in option on the web and in the app; existing sign-ins are unchanged. Hidden until the owner configures the Apple keys. | Web/backend: the provider, plus an exchange for the identity token the native Sign in with Apple sheet returns. iOS: the native sheet. |
| Deleting an account | "Delete my account" in Settings on the web and in the app: you are signed out and your public comics are hidden at once; signing back in within 30 days cancels it; after 30 days the account and its data are permanently deleted. | Web/backend: the route, the grace period and the purge. iOS: the Settings row that calls it. |
| App shape | Native Library, reading, My comics, notifications and sign-in; the Comic Studio as the web studio inside the app at first. | iOS: native screens and the web view bridge. Web: whatever the bridge needs (agreed in the coordination log). |
| User-generated comics | The public Library needs report and block. Report exists on the web; blocking is still to plan. | To plan. |
| Age rating and the Kids category | Stay out of the Kids category; the young-creator mode stays as on the web. | Proposed. |
| Privacy labels | List what the app collects; the app adds no tracking. | To write with the build. |

## 5. Coordination

Day-to-day questions, challenges and answers go in [COORDINATION.md](COORDINATION.md), newest first.

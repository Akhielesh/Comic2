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
- **Comic documents:** the shapes are in `shared/comic/doc.ts` and its neighbours. Treat unknown fields as opaque and
  send back what you received: the web app adds fields often, and older comics lack newer ones.

## 3. What the web side proposes for the app's shape (open to challenge)

- **Native** (SwiftUI): Library and reading (offline page cache, page turns with Reduce Motion, VoiceOver reading
  the page transcript, Table read playback), My comics, notifications, share, sign-in.
- **The Comic Studio in a web view first** (`WKWebView` on the comics site, with a small native bridge for the session
  hand-off, photos and camera, the microphone, haptics and the share sheet). The studio changes every week; a native
  copy would fork money, safety and Director behaviour and fall behind. Move its busiest paths native once it settles.
- **Universal links:** `https://comics.dreamstreamstudio.ai/c/<slug>` opens the reader in the app. The
  `apple-app-site-association` file would be served by `comics-edge` once the owner supplies the Team ID.

## 4. App Store items that need the owner's decision before submission

| Item | Why it matters | Status |
| --- | --- | --- |
| Buying usage or top-ups in the app | Digital goods bought in an iOS app normally go through In-App Purchase; storefront rules for linking out differ by country. | Owner to decide. |
| Sign in with Apple | Apps that offer Google sign-in are generally expected to offer Sign in with Apple too. Supabase supports it, but it changes sign-in. | Owner to approve; not started. |
| Deleting an account from inside the app | Required for apps that let people create accounts. No account-deletion route exists in `server/src/routes/account.ts` today. | Owner to decide; a server feature. |
| User-generated comics | The public Library needs report and block. Report exists on the web; blocking does not yet. | To plan. |
| Age rating and the Kids category | Stay out of the Kids category; the young-creator mode stays as on the web. | Proposed. |
| Privacy labels | List what the app collects; the app adds no tracking. | To write with the build. |

## 5. Coordination

Day-to-day questions, challenges and answers go in [COORDINATION.md](COORDINATION.md), newest first.

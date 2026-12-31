# The web Studio inside the iOS app (IOS-1, IOS-2)

The DreamStream iOS app runs the Comic Studio and, for some books, the public reader in a `WKWebView` on
`https://comics.dreamstreamstudio.ai` (owner decision 30). This doc is the web half: what the page does differently
inside the app, how it talks to the app, and what never changes. The shared contract both teams build against is
[docs/ios/README.md](../ios/README.md) § 2 and § 3.1-3.4; questions and checks go in
[docs/ios/COORDINATION.md](../ios/COORDINATION.md).

## 1. Knowing it is inside the app

`services/appHost.ts` (a few hundred bytes, the only part in a page's first load) reads
`window.webkit.messageHandlers.dsBridge`. Its presence is the one signal: nothing is written to `window`, no listener
is added and nothing is asked. Outside the app every function there answers "no" at once. Everything else is in
`services/appBridge.ts`, loaded only where it is needed (`loadAppBridge()`, or the lazy Studio chunks that use it).

What changes inside the app, with nothing asked of it:

- **No Google button.** The sign-in page never offers Continue with Google and never asks whether it is available
  (Google refuses to sign in inside embedded web views). Email and password stay. A system-browser Google flow that
  returns to the app is an open owner question.
- **No "get the app" chrome.** The Studio's Install the app row and the readers' one-time iPhone note
  ("Share → Add to Home Screen …") are hidden.
- **The look follows the device until somebody chooses one.** With no saved choice (`ds.theme.v1` empty or unknown, and
  no Paper material) the studio reads as System inside the app and as Light in a browser. `public/theme-boot.js` (before
  first paint) and `services/theme.ts` (after it, and when the device changes) decide by the same handler, and write
  nothing. Preferences shows System as chosen. A saved Light, Dark, Paper or System stays.
- **Settings speak of the app.** "…for Comic Studio in this app." (`thisPlace()` in `services/appHost.ts`), no Tester
  access card, and API & Models, with the person's own keys, is the last section. The browser keeps its own order.
- **The public reader's page-turn command** (§ 4) is defined on `/c/<slug>`.

## 2. Studio bridge v1

The app registers `dsBridge` as a `WKScriptMessageHandlerWithReply`. The page posts
`{v:1, id, type, ...payload}` and `postMessage` answers with a Promise of `{v:1, id, status, ...data}`.

- Every request carries a fresh `id` and resolves **exactly once** with `success`, `cancelled`, `unavailable` or
  `denied`. A reply that is not a Promise, a rejection, a reply of another shape (one without `v: 1` or without the
  request's `id` included) or for another `id`, and a request the app never answers are all `unavailable`.
- The deadline is a **local timer started by that request and cleared by its answer** (`BRIDGE_TIMEOUT_MS`):
  3 s for `bridge.hello` and `app.context`, 2 s for `haptics.play`, 30 s for `auth.handoff` (the backend may be waking),
  2 min for `mic.request`, 10 min for `media.pick` and `share.open` (a person is choosing). Nothing calls `/api` on a
  timer.
- **Hello once per page.** `bridge.hello` (`{version:2, actions:[…]}` sent, the highest the page speaks; a v1 app's
  `{version:1, actions:[…]}` back, § 6 for v2) says
  which of the seven actions this app build serves; unknown names are ignored. Then `app.context` once, when offered.
  A control decides in its own tap, from what hello said (`bridgeOffers(action)`), whether to use the app; an action
  that answers `unavailable` is dropped for the rest of the visit, so the next tap goes straight to the web way.
- **Public pages never ask.** On `/c/…` and `/share/…` the client sends nothing at all, so shared and public pages keep
  their read-only permissions whatever the app answers. The reader uses only the handler's presence (§ 4).
- React reads the bridge through `useAppBridge()` (`useSyncExternalStore`): outside the app a constant and no
  subscription; inside, it says hello on first use and re-renders once the app has answered.

| Action | Page sends | App answers (`success`) | Web side |
| --- | --- | --- | --- |
| `bridge.hello` | `version` (2), `actions` | `version: 1` (or 2, § 6), `actions` | Once per page (App starts it in the app). |
| `app.context` | nothing | `surface` (`studio` \| `reader`), `buyOnWeb` (boolean) | Once per page. `buyOnWeb` true only where the storefront allows buying on the web (the US, owner decision 27). |
| `auth.handoff` | `sn` (the Studio's own nonce), `path` (allowlisted Studio path) | `url` (the one-time link) | § 3. |
| `media.pick` | `source` (`library` \| `camera`), `max` (1-20), `accept` (`image/jpeg`, `image/png`, `image/webp`) | `files: [{name, type, data}]`, `data` base64 | JPEG, PNG or WebP only (send HEIC as JPEG), 15 MB each decoded, never more than `max`; anything else is refused before it is decoded, and the person is told (below). |
| `mic.request` | nothing | (granted) | `denied` stops dictation with "To talk, turn on the microphone for DreamStream in Settings, then try again." |
| `haptics.play` | `style` (`selection`; `success` for an approval that started, § 7) | nothing | Fire and forget. |
| `share.open` | `title`, `url`, `text?` | nothing | `cancelled` / `denied` is a quiet no; `unavailable` uses the web's share or copy. |

### Where the Studio uses it

- **Photos and the camera.** The composer's Photo library and Take a photo rows (and the "Use a look from…" sheet's
  Files row), the drawing tray's Add my drawings and Take a photo buttons, and every photo button of the handmade book's
  bench ask the app (`pickImagesFromApp`), each for no more photos than it can take now: the room left in the message
  (a full one says so and opens nothing), the tray or the book, and one for a missing page, a retake or a drawing to
  snap (`handmade/bookPhotos.ts`). An app that offers Scan pages for a camera request with room for more than one photo
  therefore offers it on Take photos. The bench's requests also say the size a book keeps its originals at
  (`longEdge: 3072`, v2 only), the same as for a photo picked in the browser. The photos it returns go through exactly the same checks and preparation as picked files. A photo the Studio cannot take
  (over 15 MB, or not a JPEG, PNG or WebP it can read) is never dropped in silence: the composer's notice line, the
  tray's line and the bench's line say so ("That photo is over 15 MB — choose a smaller one.", "That photo couldn’t be opened — choose a JPG,
  PNG or WebP.", or "N photos couldn’t come along — …" for several; `pickRefusedLine`), and the others still come.
  Cancelling adds nothing and opens nothing. When the app cannot, today's file picker opens (a web view may need a
  second tap for it, because the first tap's user activation was spent on the app). Other file inputs (the references
  drawer, page objects, Choose a folder) keep the web view's own picker.
- **The microphone.** On-device (Whisper) dictation asks the app after the model is ready and before the browser opens
  the microphone (`requestMicFromApp`). `granted`, or an app that cannot ask, goes on to the browser's own request as
  before. Browser dictation (Web Speech) must start inside the tap and is not gated.
- **Haptics.** `feel()` in `components/comicstudio/mobile/feedback.ts` (fn-feel's one grammar of moments: lift, snap,
  commit, undo, ready, needs-you and refuse, on balloons, the book timeline, long-press, the handmade order strip, undo
  and approvals; `comic-studio-motion.md`) plays the app's selection tick inside the app and vibrates on Android
  elsewhere. Reduced motion, Save-Data or Haptics off stays silent everywhere.
- **Share.** `useShareCapabilities().share` opens the app's share sheet first in the Studio, then Web Share, then copy.
- **Top-up links.** One rule, `buyLinksAllowed(bridge, { governed })` (`useBuyLinks(governed)`), for every top-up
  link: on the web they show as before; inside the app only when the app allows buying (a v2 app's `canBuyLink: true`,
  which the web does not second-guess from `storefront`; a v1 app's `buyOnWeb: true`), and until `app.context` answers,
  none show. Governed people (DreamStream's allowance) never see one inside the app, whatever the app says: the credit
  card reads it from its own cost context, and Settings' and the usage panels' surfaces from the last allowance status
  (`useGovernedViewer`, which counts "not known yet" as governed). That covers a credit card's own-key "Top up" links,
  Settings → API keys' "Add funds" pill on each provider and "Add funds" under the OpenRouter balance, and a
  dashboard-only provider's "Open provider dashboard" link, which goes to the provider's billing page where buying is
  allowed and to its own key console otherwise. They are `target="_blank"` links, which the app opens in Safari.
  Governed people never had a buy link on the web either; their "Ask for a top-up" is a `mailto:` link, which the app
  hands to Mail (a web view does not open one by itself).

## 3. Signing the Studio in

A signed-out Studio inside the app does not show the landing. `App.tsx` (comics host, signed out, in the app, not on
`/auth/callback`, `/c/…` or `/share/…`) shows "Signing you in…" and calls `signInFromApp()`:

1. At most once per page and once per ten minutes in this tab (a `sessionStorage` stamp; a tab that cannot keep the
   stamp is never signed in automatically, so a failure can never loop).
2. It records its own sign-in nonce with `services/pendingSignIn.ts` (`markSignInStarted('handoff')`, the same record
   every emailed link uses) and sends `auth.handoff` with `sn` and the page it is on (`comicsHandoffPathFor`: `/`,
   `/?view=dashboard|gallery|settings` or `/?view=studio&id=<uuid>`, else `/`).
3. The app calls `POST /api/auth/handoff` with its bearer token, no `Origin` header, and
   `{"to":"comics","path","sn"}`; the backend answers `{ok:true,url}` with
   `https://comics.dreamstreamstudio.ai/auth/callback?token_hash=…&type=magiclink&next=<path>&sn=<nonce>`.
4. The Studio opens the URL only if it is exactly that: this origin (which must be the comics origin), `/auth/callback`,
   no user, password or fragment, `type=magiclink`, a `token_hash` and the nonce it just recorded. The callback then
   signs in as for any one-time link (no sign-in code changed).

Anything else (the app does not offer the action, says no, times out, or returns another URL) leaves the normal
sign-in page, never the landing. Access and refresh tokens never cross the bridge.

**An app that signs people in itself** (bridge v2 with `embedded: true` and `auth.required` offered;
`components/auth/AppSignInGate.tsx`, lazy, only inside the app). The signed-out studio never shows its own form
first: it shows "Signing you in…" and `requireSignInFromApp()` sends `auth.required {path}` once per page (the same
hand-off path as above). On `success` the app has signed the person in natively; the studio then asks for one fresh
`auth.handoff` exactly as above (nonce, URL checks), which IOS-1's ten-minute pause does not block, because the person
has just signed in on purpose. Any other answer, a hand-off that fails, or a v1 app, an app that is not embedded or does
not offer it: the web's sign-in form, once, with the IOS-1 pause unchanged. A web view under the sign-out hold (below)
shows the form at once and never asks: an embedded app's studio only offers its own Sign out when the app's Account
sheet could not open, and signing out stays signed out. Whether the form shows at once (`signInFormNow`: the hold, or
a bridge that has answered and will not ask) is decided before the gate's lazy code loads, so a v1 app and a sign-out
never see "Signing you in…", not even for a frame. The sign-in logic itself (the callback, the session) is
untouched.

**Signing out stays signed out.** Only a page that started signed out asks. Once someone is signed in on a page, a
signed-out Studio there is their own doing (Sign out, Delete my account, a session that ended), and the page never asks
the app to sign it straight back in. Sign out and Delete my account in the web Studio (`handleSignedOut`), and Continue
deleting on the welcome-back screen during an account's 30 days (`AccountDeletionGate`), also leave a hold in this web
view's storage (`ds.appSignedOut`, `services/appHost.ts`) and shows the sign-in page: later pages in the web view do not
ask either, until someone signs in there again (which lifts it). The app's own sign-out or account switch clears the
web view's data (README § 3.1), and with it the hold, so the next account is signed in by a fresh hand-off.

The backend half (`server/src/routes/authHandoff.ts`, `shared/comicsHandoff.ts`): `to: "comics"` works whatever the
Stream host switch says (`live` and `main` are unchanged), its origin is the `COMICS_ORIGIN` constant, its path a
strict allowlist (a bad one answers 400 `invalid_path`), and it keeps every existing guardrail: the caller's own account
only, the trusted-caller rule, 10 a minute per account, `no-store`, and no token or URL in the logs.

## 4. The verification page for native email sign-in

`public/turnstile-native.html` + `public/turnstile-native.js`, served as-is at
`https://comics.dreamstreamstudio.ai/turnstile-native.html?action=native_signin` (also without `.html`; never redirected
or rebranded by the comics edge). Its site key is the public `VITE_TURNSTILE_SITE_KEY`, written into a meta tag at
build time (`services/turnstileNative.ts`, the Vite plugin in `vite.config.ts`).

- Only `?action=native_signin`: any other page says "This page opens from the DreamStream app", loads nothing and posts
  nothing.
- It posts to `window.webkit.messageHandlers.dsTurnstile` exactly once per widget outcome:
  `{v:1,t:"turnstile",action:"native_signin",token}`, then `{…, error:"expired"}` only after a token, or
  `{…, error:"failed"}` (widget error, script load failure, or no site key). After `expired` or `failed` it is silent.
- Before any result, when the check needs the person (Turnstile's `before-interactive-callback`), it also posts
  `{v:1,t:"turnstile",action:"native_signin",state:"interactive"}` at most once, so the app can show the area it keeps
  at zero height. It is never a result and never follows one.
- No globals of its own, no storage, no analytics, no console output, never the token anywhere but the one post.
- Headers (`functions/_middleware.ts`): its own enforced CSP (`default-src 'none'`; scripts from itself and
  `https://challenges.cloudflare.com`, frames and connections to that host only; inline styles; no base, form or
  framing), `X-Frame-Options: DENY`, no referrer, `noindex`, `no-cache`.

## 5. Fold to turn: `window.dsReader.next()`

`components/comicstudio/reader/readerCommand.ts`. Defined only on `/c/<slug>` (never the embed) inside the app; outside
it `window.dsReader` is undefined. The app runs `return await window.dsReader.next()` (`callAsyncJavaScript`).

- It runs the reader's own Next (the action a swipe, a key or the arrow runs) on the reader on screen: the cover card
  (Next opens the reader here on its cover, as Read here does), the inline reader, or the full-screen reader over it.
- It resolves once. `{status:"success", page, pages, lang, atEnd}` when the reader settles on the next view: `page` is
  the settled `?p=` locator (1-based first item of the view; 0 for the cover or an unnumbered plate such as Meet the
  cast; the last page number on the separate End card), `pages` the numbered page total, `lang` the edition on screen,
  `atEnd` true exactly when a further call would answer `end` (including a final spread that already shows End).
- `{status:"unavailable", reason}` leaves the view where it is: `busy` while a picker, sheet, menu or dialog is open, a
  turn is animating, the language question is up, or another `next()` is still running; `end` on the last view;
  `loading` while there is nothing to turn yet.
- A turn that never lands answers `busy` after 5 s; a scrolling reader (Scroll, webtoon) answers from where the scroll
  comes to rest. The only timer is that call's own.

## 6. Bridge v2 and Studio Back

The page speaks bridge v2 and still works with a v1 app (README § 3.4). It says hello with `version: 2` and every
action it knows; what the app answers decides everything after:

| The app | What the page does |
| --- | --- |
| Not there (a browser) | Nothing new: no hello, no `window.dsStudio`, no listener, Back is the browser's. |
| v1 (`version: 1`) | Exactly IOS-1: the seven v1 actions only, no v2 field read, no `nav.state`, the studio's Back leaves for My comics. `window.dsStudio` exists but its `receive` answers `unavailable` (a v1 app never calls it). |
| v2 (`version: 2`) | The v2 actions it lists, the v2 hello and context fields (`pendingMedia`, `storefront`, `canBuyLink`, `textScale`, `embedded`, `dictation`, typed and clamped), `window.dsStudio.receive` for a fresh context and `alerts.mute`, `nav.state` kept in sync, and the studio's Back at its root sends `nav.leave`. |

Every v2 message is declared once in `services/appBridge.ts`, with its payload builder (which refuses or clamps a
malformed one), its deadline and, for `dictate`, its reply parser. `bridgeOffers(action)` stays the one gate. Which
controls send `nav.account`, `auth.required`, `notify.ask`, `run.state`, `reader.open`, `dictate` and `media.ack`, and
what `textScale`, `embedded`, `canBuyLink`, `pendingMedia` and `alerts.mute` change, is described with those controls.

**Studio Back** (`window.dsStudio.back()`, `services/studioBack.ts`). The studio's open surfaces report to one list,
`components/ds/dismissStack.ts`: the ds overlays (Dialog, AlertDialog, Menu, Popover; a Tooltip never) through their
overlay layer, the modal sheets (BottomSheet, SideSheet, PopSheet, and with them the Director Dock's ask sheet, the
Panel sheet, the picture pickers, the ⋯ menu) through `useSheetBehaviour`, and every back stack layer through
`useBackLayer` (the share and publish sheet, the review screen, the owner's reader, the page editor). The studio's own
modals that were on none of them (the versions dialog, the pose sheet, the sketch pad, the pin card) now use
`useBackLayer`, which also gives them the phone's own Back. The reader's pop-ups over the reader (its settings sheet,
keyboard shortcuts, language list, ⋯ menu and "Their page") report with `useDismissable`, which adds no history entry,
so a Back closes them before the reader; so does every mic's settings menu (private model or browser dictation), which
closes before the sheet it sits in (the Director Dock's ask sheet, say), with focus back on its caret. A ds overlay
always counts as the topmost, as it is drawn. A sheet that cannot be dismissed (`BottomSheet dismissible={false}`)
stays open on any Back.

One Back reads the studio as it is:

1. `busy` while a step is landing (the back stack's own history pop, App's traversal), another Back is running, or the
   topmost sheet's panel is still running a finite animation (sliding in, snapping to a detent); an endless spinner
   inside does not count.
2. The topmost surface closes through its own close, the one its Close button or Escape uses: a dialog's
   `onEscapeKeyDown` runs first, focus goes back to what opened it, the pin card keeps its words. `consumed` once it
   has gone and its history step has landed; `busy` when it refused (a sheet that cannot be dismissed).
3. A modal built on none of the primitives (`[aria-modal="true"]`) gets the Escape key it already answers.
4. An entry App pushed over another view (`dsNav.below`, a comic opened from the web's My comics) goes back one step;
   App's popstate routing shows the view under it. An entry that turns out to have nothing under it answers `root`
   and never claims a step again.
5. Otherwise `root`, also before App has registered (nothing mounted). The web does nothing else.

Back never types an Escape into a focused field: with the composer focused and the keyboard up, the words stay and the
answer is that of the state under it. `nav.state` is the same reading (`modalOpen` for 2 and 3, `canGoBack` for an
inner screen and 4, both false for 5), sent right after a v2 hello and then whenever it changes (a surface opening or
closing, a popstate, App's view changing), de-duplicated, never on a timer; while a step lands it is read once more
after the settle time. The app's swipe runs `back()` when either flag is true; Escape and ⌘W reach the page first (a
field keeps its own Escape) and close the workspace only when both are false (README § 3.4).

The studio's own Back (`leaveComicStudio` in App through `leaveStudio`: the header's Back, the error screen's Back, the
panel's All comics) sends `nav.leave` with a v2 app at the studio's root. `success`: the app closes the workspace.
`cancelled` (the person chose to stay): nothing happens. `denied`: it leaves for My comics this time. `unavailable` or
no answer in 3 s: it leaves for My comics and stops asking. With a v1 app, outside the app or on an inner route it does
what it always did, in the tap.

### The context fields: text size, no browser feel, account

- **Text size** (`services/appChrome.ts`, loaded with the bridge). `textScale` from a v2 app is held between
  `STUDIO_TYPE_MIN` 0.85 and `STUDIO_TYPE_MAX` 1.5 and set as `--ds-type-scale` on `<html>`; a fresh `app.context`
  changes it at once (with transitions held off for that moment, `data-ds-type-scaling`, so no control animates its
  words to the new size), the same size again does nothing, and 1 (or none) takes it away. The first time it is not 1,
  each of the page's stylesheets with an absolute `font-size` or `line-height` (px, rem, pt, a `--ds-text-*` token) gets
  one restated copy in a `<style>` right after it: every rule of that sheet that declares either property, same
  selector, same media, same order, the absolute values as `calc(<value> * var(--ds-type-scale, 1))` and the rest
  (em, %, unitless line heights, keywords) as they are. The copy mirrors its sheet for both properties, so the cascade
  is the source's: a later `leading-relaxed` still beats an earlier `text-sm` line height, at any size and after the
  size goes back to 1. Sheets that land later (a lazy screen's CSS) are restated when they arrive; inline sizes (comic
  lettering, the art) never change. The bars keep their size, as an iOS app's own bars do: the studio
  header (`[data-header]`), the tab bar and rail (`[data-tabbar]`, `[data-rail]`) and the Director Dock's row
  (`[data-director-dock]`) put the scale back to 1, and what they open scales. Below 1 the fields (inputs, text areas,
  selects, editable text) keep their own size too (`data-ds-type-smaller` on `<html>`): under 16 px WebKit zooms the
  page into a field when it gets focus, and the composer and the ds fields are 16 px on touch for exactly that reason.
  1.5 is the largest the studio's layouts
  keep at 320, 375 and 430 px and in a phone held sideways (852 × 393): at 1.6 the composer leaves the conversation too
  little room sideways. Nothing here runs outside the app, so the web's first load and stylesheets are unchanged. QA:
  the `text-size` app scene and `tests/e2e/studio.textscale.spec.ts`.
- **No browser feel** (`markAppChrome`, from `startAppBridge` on every Studio page inside the app, v1 and v2; never on
  `/c/` or `/share/`, never outside the app). One attribute, `data-ds-app` on `<html>`, and one stylesheet keyed to it,
  every rule inside `:where()` so it weighs nothing and a component's own choice wins: no tap highlight; no double-tap
  zoom (`touch-action: manipulation` on the body); on chrome (buttons, tabs, menus and their items, switches, sliders,
  labels, headers, navs, footers, the Director Dock) no text selection, no long-press callout and no pinch zoom from
  there; fields keep selection, callouts and typing. The conversation's words, the reader and the art are not chrome
  and keep everything, the reader's own pinch included; the page stays zoomable for accessibility. `viewport-fit=cover`
  was already on every page (`index.html`). The app's Close (20 px in from the left safe area, 44 px wide) floats over
  every page but the studio's own, so inside the app the headers of Settings, the Library, sign-in and the legal pages
  start below the clock and 64 px in, as does the My comics, New comic and Images frame
  (`comicCreationWorkspace.css`): its lockup steps aside on a phone, and its docked panel starts below Close. Privacy and
  Terms show Back in the lockup's place (`ComicsHeader`'s `onBack`): over the entry that opened them, else to My comics.
- **The account** (`appOwnsAccount`: a v2 app, `embedded: true` and `nav.account` offered). The account menu
  (`AccountPanel`) and Settings (`AccountSettings`) drop Sign out, Profile, Security and Delete my account and show one
  Account row; the welcome-back screen's Continue deleting and Sign out (`AccountDeletionGate`) open it too (the button
  says "Opening your account…" meanwhile, since nothing signs out yet), and Keep my account stays. Account sends
  `nav.account {}` (`openAppAccount`, one request at a time). `success`: the app's Account sheet is up and nothing else
  happens. Anything else: the studio's own account page opens (Settings → Profile; the welcome-back screen signs out
  here as before), `nav.account` is given up for the page, and the web's own controls come back. Two flows the app's
  sheet cannot finish keep their Settings section for the rest of that visit to Settings: adding a date of birth (App
  opens Profile for it while the account has none; the sheet has no date of birth, and the young-creator protections
  need it) and a password recovery link (Security's new password form). Delete my account, Sign out and Security's Sign
  out everywhere stay in the app's sheet even then.

## 7. Runs, the owner's reader, the notification ask and muted alerts (v2)

Each only with a v2 app whose hello lists it; with a v1 app or in a browser nothing is sent and the studio behaves as
before. The wire detail is README § 3.4.

**Runs (`run.state`, `components/comicstudio/live/appRuns.ts`).** `useAppRuns`, called once in `useStudio`, reads the
studio's own state as it changes (no stream, no read, no timer) and tells the app about the comic's runs, so the app's
run accessory is right when the person closes the workspace:

- a picture run is one progress (`renders`) card: live while it is the newest card holding a picture still queued or
  drawing (settle.ts's rule, so a redraw never revives an older card). It counts its pages and cover with the card's own
  rule (renderOutcome `progressState`): drawn, held back, kept or failed is done; a picture put back by Stop is not. A
  plan of work's pages or cover row settles its run only once the plan moves on (next row, offered again, paused or
  done): the server lands the last page, marks the row and then decides, in separate changes, so the settle waits for
  the decision and says whether the book now needs the person;
- a Table read recording is an edition's `tableRead.run` while its lease holds. The server commits lines a few at a time
  with the counts and the last ones with the run's end, so the settle adds the recordings that end brought (the
  edition's clips, new or changed since the counts were last told);
- a translation is an open `translate` stream (the action's languages ride on its stream: `StreamInfo.languages`,
  through the live registry), or an approved translate gate's stream (the gate's languages), counting the translated
  lines of those languages only, never another edition beside them;
- `needsYou` is the comic's (`needsYouOf`, or a plan of work held for the person).

`started` once, `progress` on a change, `settled` once at the end with its last counts. The memory is per comic for the
page: leaving a comic and opening it again never starts a run twice, and a run that ended meanwhile is settled then. A
reload starts afresh, and only a fresh comic counts (not while the first read is pending behind a recalled snapshot, nor
a catch-up with no stream open), so the app hears `started` again with the real counts once the read lands.

**The notification ask (`notify.ask`).** After the person's first approved paid run in this page (a plan of work
approved, a spend gate approved and its work newly showing, a Table read recording started from the cast sheet's
Approve, the page's own `table_read` action), the studio asks the app once to offer its notifications. Never for a
direct small paid step (Do these lines again, `table_read_redo`, has no Approve), a free step, work already running at
load (a translation running when a gate is approved is not that gate's work), or work another tab started. The answer is
kept per account on this device (`localStorage` `ds.notifyAsk.<account>`, counted before it goes so a page that ends
mid-ask never asks twice): Notify me, an earlier answer or a refusal end it; Not now allows one more ask at a later
approved run (EXPERIENCE.md § 7.5).

**An approval that started (`haptics.play`, `success`).** The same rule (`approvedRunStarted`) also plays the app's
success haptic, once for each approval and only while the person's own request is still open here (`askedHere`): a start
the page finds out about on a return stays quiet. It follows `hapticsAllowed()`, the studio's own Haptics switch among
it, and has nothing to do with whether the question above may still be asked.

**The owner's reader (`reader.open`, `ReaderTab`).** Read full screen (and Preview as reader before publishing, on the
cover), a card's request to read, and the cast Table read's Listen on a drawn, recorded book open the app's native reader
for this comic and the edition on screen (it keeps reading on the lock screen). Whether to ask is decided in the tap; the
web reader opens only when the app answers anything but `success`, and from then on at once when it said `unavailable`.
Read to me, the plan reader, the premiere and the device's Table read stay the web's.

**Muted alerts (`alerts.mute`).** `window.dsStudio.receive` sets `services/alerts/appQuiet.ts`, the one holder of the
mute (the bridge state's `alertsMuted` mirrors it); the alert core
(`services/alerts/bus.ts`, the rules' `held`) then makes no chime, toast or tab count for comic alerts, keeps their keys
(so nothing replays when the mute ends) and drops ones that waited from before. Comic Studio's alert sources are not
wired yet (alerts.md), so the hold applies to every comic alert the core receives, now and once they are.

## 8. Dictation and photos with a v2 app (ios2-media)

**Dictation.** `appDictationWay()` (services/appBridge.ts, read through `hooks/appDictation.ts`) says where a take comes
from: `page` (outside the app, a v1 app, a v2 app whose context does not say `dictation: "native"`), `app` (native and
`dictate` offered) or `keyboard` (native, but `dictate` is not offered or was given up). `useDictation` runs an `app`
take for every studio mic (the composer, the Director Dock's press-and-hold through the sheet's mic, Simple start, the
Book card, the pin composer, the assistant): it sends `dictate {}` and the words come back once as a finished take
(`end: 'user'`, engine `app`), so callers put them at the caret and `voiceAutoSend` never sends them. The bar says
"Listening · on this device" with "Don't add the words"; the app owns its own controls, so Done, Escape and a hidden
page never end the take here. "Don't add the words" sends nothing to the app: the bar then says "Finishing in the app",
the mic stays off, and whatever the take hands back is dropped. One `dictate` at a time on the page (`dictateFromApp`
answers `busy` without asking while one is out, and gives nothing up), so a second mic never overlaps the app's take. `denied` shows "To talk, allow the microphone and speech recognition for
DreamStream in Settings, or type instead." and asks again next time; `unavailable` (or no answer in 5 min) shows
"Dictation isn't available here; you can type instead." and stops asking; `cancelled` is quiet; an empty answer is
"Didn't catch anything that time." With `app` or `keyboard` the settings caret (private model, browser dictation) and
Comic Studio's "Send when I tap Done" are hidden, and neither page engine ever runs. Before the hello has answered, a
tap on the private model waits for it (its audio context is still made in the tap); a tap on browser dictation starts it
inside the tap, exactly as IOS-1 did, because WebKit may refuse it after the gesture and report a blocked microphone. So
a v1 app, or a v2 app that does not say `native`, keeps today's behaviour from the first tap; in a `native` app only
that first take, chosen as browser dictation on an earlier visit, runs on it. No `lang` is sent.

**Photos the app hands over.** A v2 `media.pick` reply's `files[].id` rides on the File (`appDeliveryOf`, carried to
the drawing tray's prepared copy with `carryAppDelivery`). `ackAppMedia` sends `media.ack {mediaId}` once per id, only
when offered, whenever the studio no longer needs the app's copy: the message box when an inbox upload answers a path
(stored, or the server's exact duplicate) or reuses a copy already in the inbox, when the person takes a photo out
(Remove, or cancelling its upload), when the content rules refuse it, or when the same picture is already in the
message; Make my comic for each drawing its upload stored; the drawing tray when a drawing is removed or is already
there; the handmade bench when a photo is stored, is already in the book or is removed before it was sent (a photo of two
pages only once both are settled); and `pickImagesFromApp` at once for a file the studio can never take (too big, not a JPEG, PNG or WebP). A
failure that may pass (the network, a busy server, a full inbox, a photo that went inline) is never acknowledged, so
the app offers it again after a reload.

**Pending photos.** With a v2 hello's `pendingMedia` and `media.pick` offered, `PendingMediaRow`
(components/comicstudio/media) shows one row back where the photos were going. Each v2 pick records its
place in this tab before the app is asked (`ds.appPickPlace`: `message`, `drawings` or `book`), because iOS may end the
page behind the camera and the app starts it again when a scan outlasts the wait; a pick that takes nothing puts the
earlier place back. A page reads it once when the bridge loads
(`pendingMediaPlace`), so photos picked for a message wait for the message box and photos picked for New comic's
drawing tray wait for the tray, and photos picked for a handmade book wait for its Photos step. When the tab cannot
tell, the first of the message box and the tray to mount offers them, never the book (one at a time;
the next takes over when it goes), and the tray then says "photos", never "drawings". The words: "Add the 12 photos
you picked?" / "Add the photo you picked?", young creators "Add your 12 pictures?", the tray (photos picked for it) "Add
your 12 drawings?", with Add and Not now (44 px on touch). Add sends `media.pick {source: "pending"}` for as many as the
place has room for; the app returns only held photos it has not yet handed to this page, and the page skips any id it
already has, so a second Add after a partial take brings the next ones. They go the way picked photos go (refused ones
named); the rest stays offered while there is room. `cancelled`/`denied`/nothing new ends it, `unavailable` ends it
with "Those photos couldn’t come across. Add them again.", Not now hides it for the visit. The row says itself once
through the one polite announcer when it appears, and when it goes while one of its buttons has the focus (Not now, or
Add that brought the last ones, from a keyboard or a screen reader) the focus moves to the message box or to Add my
drawings, never the page; a tap on a phone focuses nothing, so no keyboard opens. The hello does not say what the items
are, and today they come from the photo picker and the camera, so the row says photos (drawings in the tray).

## 9. Studio paths (ios2-media)

`services/studioPaths.ts` (small, App's first load) reads the address once: `/?view=dashboard` with `preset=`,
`starter=` or `#idea=` (beside the existing `look=` and `design=`), and `/?view=studio&id=…&task=…` (the existing
tasks and `premiere`). The one-time parts leave the address at once (`withoutSeeds`). Signed out, the New comic parts
and the task wait in this tab (`ds.studioPath`, 30 minutes; a Library pick through `rememberOriginalLook`) and are
applied once signed in: the iOS hand-off returns to its own allowlisted page, unchanged. Only a path not yet used is
held: once someone has been signed in on the page, a sign-out holds nothing, clears `ds.studioPath` and the Library
pick, and forgets the path's words in memory, so the next account on a shared device never gets the last person's
idea, look or step (auth itself is unchanged). Signed in, App loads
`services/studioPathSeed.ts` (the starters' words and the presets, never in the first load), and New comic opens with
the words (`ProjectDashboard`'s `initialIdea`: the path's words first, words already there kept under them, a look's
lines then replacing theirs). A held task opens when that comic does (`requestTaskTarget`). `task=premiere` plays "Your
comic is ready" on a finished comic that never premiered (the board's premiere host), shows it again for one that
did (`open_reader {premiereAgain}`, the Read tab's Replay, nothing written), and opens the plain studio otherwise
(`premiereTaskOf`). Nothing in a path spends, publishes, shares or sends; the paths and their parameters are in README
§ 3.5.

## 10. Tests

`services/appBridge.test.ts` (inert outside the app, envelope, resolve-once, timeouts cleared, hello once, context,
public pages never asking, the hand-off's nonce, loop guard, sign-out hold and URL checks, refused photos, each action's
fallback), `App.appSignIn.test.tsx` (the real App: a signed-out page asks once; Sign out and a session that ends never
ask again), `server/src/routes/authHandoff.test.ts` and `server/src/services/authEmailLinks.test.ts` (the `comics`
destination), `shared/comicsHandoff.test.ts`, `tests/edge/turnstileNative.test.ts` (the page's posts, headers, routing
and edge branding), `components/comicstudio/reader/readerCommand.test.tsx` and the fold-to-turn block in
`PublicComicReader.test.tsx`, and the in-app cases in `AuthPage.atlas.test.tsx`, `CreditCard.test.tsx`,
`KeyBalancePanel.test.tsx`, `ProviderActivity.test.tsx`, `ApiConfiguration.validation.test.tsx`,
`StudioComposer.test.tsx`, `DrawingTray.test.tsx`, `useDictation.test.ts`, `touch.test.tsx` and
`services/fullscreen.test.ts`. The look nobody chose: `services/theme.test.ts` (theme-boot.js and theme.ts, in the app
and in a browser, for every saved choice, on a light and a dark device, one answer and nothing written). Bridge v2:
`services/appBridge.v2.test.ts` (negotiation with a v1 app, a v2 app, a
malformed hello and outside the app; the parsed fields; the payload builders; `window.dsStudio.receive`; `nav.leave`
with each kind of app and each answer, `leaveStudio`), `services/studioBack.test.tsx` (the four agreed states, dialog
then route, the composer focused, nothing mounted, a stale route, each overlay primitive, a sheet that cannot be
dismissed, the studio's named surfaces, `nav.state` to v1 and v2 apps) and `services/studioBack.surfaces.test.tsx` (the
pin card keeping its words, the pose sheet over the Panel sheet, the sketch pad over the page editor, the reader's
settings, shortcuts, language list and ⋯ menu each closing before the reader, and the mic's settings menu closing before
the Director Dock's ask sheet). The context fields: `services/appBridge.ctx.test.ts` (the
buying rule for outside, v1, v2, no context and governed people, `canBuyLink: true` included; the text size with v1,
v2, a fresh context and outside the app; no browser feel with each kind of app and on public pages; `nav.account` and
`auth.required` with every answer, the form exactly once after a failed `auth.required`), `services/appChrome.test.ts`
(the range, what is restated and where, a later relative line height still winning, late sheets, the bars, fields
below the default size, the chrome stylesheet's weight), each buy surface's own
test (`CreditCard`, `KeyBalancePanel`, `ProviderActivity`, `ApiConfiguration.validation`), `AccountPanel.test.tsx`,
`AccountSettings.appAccount.test.tsx`, `DeleteAccount.test.tsx`, `components/auth/AppSignInGate.test.tsx`, the
`auth.required` block in `App.appSignIn.test.tsx`, `tests/edge/turnstileNative.test.ts` (`state:"interactive"`) and
`tests/e2e/studio.textscale.spec.ts` (the layout at the largest size; the composer at 16 px at the smallest). Runs, the reader, the ask and the mute
(§ 7): `services/appBridge.runs.test.ts` (each message with a v2 app, a v1 app and outside the app; reader.open's
answers, its deadline and a second tap; alerts.mute reaching the alert core), `components/comicstudio/live/appRuns.test.ts`
(a picture run's started, progress and settled with needsYou and a Stop, a redraw, a reload, a cover, cast pictures left
out, a plan of work's row settling once the plan moves on, a recording whose last lines land with its end, a translation
of the languages asked for only; the ask after a plan or gate Approve and the cast sheet's recording, never for Do these
lines again, another tab or a translation already running, and its per-account memory), `appRuns.hook.test.tsx` (fresh states only; v1 and outside send nothing; one success haptic for
each approval that starts work),
`components/comicstudio/board/ReaderTab.appReader.test.tsx` (Read full screen and Listen in the app's reader, the web
reader when the app cannot, a v1 app and a browser) and the muted rows in `services/alerts/rules.test.ts`. Dictation, photos and paths (§ 8 and § 9):
`services/appBridge.media.test.ts` (where dictation comes from for each app, `dictate`'s answers, ids and `media.ack`
with v1/v2/no app, pending photos), `hooks/useDictation.app.test.ts` (the words wait and never send, the hello not yet
answered, denied, unavailable, cancelled and a late answer, Done and Escape, keyboard, v1 and `keyboard` keep the
page's engines, browser dictation started inside a tap made before the hello with a v1 app, a v2 app and a `native`
one), `components/comicstudio/media/PendingMediaRow.test.tsx` (1 and 12, young and tray words, Add, room,
Not now, one place at a time, v1 and no app, the place a pick was going, the announcement, the focus on Not now), the
ack cases in `StudioComposer.test.tsx` (stored, refused, removed; never a failure that may pass), `DrawingTray.test.tsx`
(a drawing's delivery id through Make my comic's upload, removed and duplicate drawings, the tray's words) and
`uploadDrawings.test.ts`, `components/chat/DictationButton.test.tsx` (the app's dictation: no caret, the bar, "Don't
add the words", "Finishing in the app"), the app's dictation hiding "Send when I tap Done" in `StudioComposer.test.tsx`,
`services/studioPaths.test.ts` (every path and malformed ones, the hold across sign-in, New comic's words, the premiere
task), `App.studioPath.test.tsx` (a path opened signed out applied at sign-in; a sign-out after it holds nothing for the
next account; a held step only for its own comic), `ComicStudio.taskTarget.test.tsx` and `ReaderTab.premiere.test.tsx`
(the premiere task: due, again, unfinished) and `ProjectDashboard.home.test.tsx` (a path's words with the draft and a
look).

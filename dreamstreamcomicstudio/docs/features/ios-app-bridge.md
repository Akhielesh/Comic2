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
| `haptics.play` | `style` (`selection`) | nothing | Fire and forget. |
| `share.open` | `title`, `url`, `text?` | nothing | `cancelled` / `denied` is a quiet no; `unavailable` uses the web's share or copy. |

### Where the Studio uses it

- **Photos and the camera.** The composer's Photo library and Take a photo rows (and the "Use a look from…" sheet's
  Files row) and the drawing tray's Add my drawings and Take a photo buttons ask the app (`pickImagesFromApp`); the
  photos it returns go through exactly the same checks and preparation as picked files. A photo the Studio cannot take
  (over 15 MB, or not a JPEG, PNG or WebP it can read) is never dropped in silence: the composer's notice line and the
  tray's line say so ("That photo is over 15 MB — choose a smaller one.", "That photo couldn’t be opened — choose a JPG,
  PNG or WebP.", or "N photos couldn’t come along — …" for several; `pickRefusedLine`), and the others still come.
  Cancelling adds nothing and opens nothing. When the app cannot, today's file picker opens (a web view may need a
  second tap for it, because the first tap's user activation was spent on the app). Other file inputs (the references
  drawer, the handmade bench, page objects) keep the web view's own picker.
- **The microphone.** On-device (Whisper) dictation asks the app after the model is ready and before the browser opens
  the microphone (`requestMicFromApp`). `granted`, or an app that cannot ask, goes on to the browser's own request as
  before. Browser dictation (Web Speech) must start inside the tap and is not gated.
- **Haptics.** `feel()` in `components/comicstudio/mobile/feedback.ts` (fn-feel's one grammar of moments: lift, snap,
  commit, undo, ready, needs-you and refuse, on balloons, the book timeline, long-press, the handmade order strip, undo
  and approvals; `comic-studio-motion.md`) plays the app's selection tick inside the app and vibrates on Android
  elsewhere. Reduced motion, Save-Data or Haptics off stays silent everywhere.
- **Share.** `useShareCapabilities().share` opens the app's share sheet first in the Studio, then Web Share, then copy.
- **Top-up links.** One rule, `buyLinksAllowed(useAppBridge())`, for every top-up link: on the web they show as
  before; inside the app only when `app.context` says `buyOnWeb: true` (until it answers, none show). That covers a
  credit card's own-key "Top up" links, Settings → API keys' "Add funds" pill on each provider and "Add funds" under
  the OpenRouter balance, and a dashboard-only provider's "Open provider dashboard" link, which goes to the provider's
  billing page on the web and to its own key console in the app without `buyOnWeb`. They are `target="_blank"` links,
  which the app opens in Safari. Governed people never had a buy link and still have none; their "Ask for a top-up" is
  a `mailto:` link, which the app hands to Mail (a web view does not open one by itself).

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
so a Back closes them before the reader. A ds overlay always counts as the topmost, as it is drawn. A sheet that cannot
be dismissed (`BottomSheet dismissible={false}`) stays open on any Back.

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

## 7. Dictation and photos with a v2 app (ios2-media)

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
Comic Studio's "Send when I tap Done" are hidden, and neither page engine ever runs. Before the hello has answered, the
tap waits for it (the private model's audio context is still made in the tap). No `lang` is sent.

**Photos the app hands over.** A v2 `media.pick` reply's `files[].id` rides on the File (`appDeliveryOf`, carried to
the drawing tray's prepared copy with `carryAppDelivery`). `ackAppMedia` sends `media.ack {mediaId}` once per id, only
when offered, whenever the studio no longer needs the app's copy: the message box when an inbox upload answers a path
(stored, or the server's exact duplicate) or reuses a copy already in the inbox, when the person takes a photo out
(Remove, or cancelling its upload), when the content rules refuse it, or when the same picture is already in the
message; Make my comic for each drawing its upload stored; the drawing tray when a drawing is removed or is already
there; and `pickImagesFromApp` at once for a file the studio can never take (too big, not a JPEG, PNG or WebP). A
failure that may pass (the network, a busy server, a full inbox, a photo that went inline) is never acknowledged, so
the app offers it again after a reload.

**Pending photos.** With a v2 hello's `pendingMedia` and `media.pick` offered, `PendingMediaRow`
(components/comicstudio/media) shows one row back where the photos were going. Each v2 pick with photos records its
place in this tab (`ds.appPickPlace`: `message` or `drawings`); a page reads it once when the bridge loads
(`pendingMediaPlace`), so photos picked for a message wait for the message box and photos picked for New comic's
drawing tray wait for the tray. When the tab cannot tell, the first of the two to mount offers them (one at a time;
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

## 8. Studio paths (ios2-media)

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

## 9. Tests

`services/appBridge.test.ts` (inert outside the app, envelope, resolve-once, timeouts cleared, hello once, context,
public pages never asking, the hand-off's nonce, loop guard, sign-out hold and URL checks, refused photos, each action's
fallback), `App.appSignIn.test.tsx` (the real App: a signed-out page asks once; Sign out and a session that ends never
ask again), `server/src/routes/authHandoff.test.ts` and `server/src/services/authEmailLinks.test.ts` (the `comics`
destination), `shared/comicsHandoff.test.ts`, `tests/edge/turnstileNative.test.ts` (the page's posts, headers, routing
and edge branding), `components/comicstudio/reader/readerCommand.test.tsx` and the fold-to-turn block in
`PublicComicReader.test.tsx`, and the in-app cases in `AuthPage.atlas.test.tsx`, `CreditCard.test.tsx`,
`KeyBalancePanel.test.tsx`, `ProviderActivity.test.tsx`, `ApiConfiguration.validation.test.tsx`,
`StudioComposer.test.tsx`, `DrawingTray.test.tsx`, `useDictation.test.ts`, `touch.test.tsx` and
`services/fullscreen.test.ts`. Bridge v2: `services/appBridge.v2.test.ts` (negotiation with a v1 app, a v2 app, a
malformed hello and outside the app; the parsed fields; the payload builders; `window.dsStudio.receive`; `nav.leave`
with each kind of app and each answer, `leaveStudio`), `services/studioBack.test.tsx` (the four agreed states, dialog
then route, the composer focused, nothing mounted, a stale route, each overlay primitive, a sheet that cannot be
dismissed, the studio's named surfaces, `nav.state` to v1 and v2 apps) and `services/studioBack.surfaces.test.tsx` (the
pin card keeping its words, the pose sheet over the Panel sheet, the sketch pad over the page editor, and the reader's
settings, shortcuts, language list and ⋯ menu each closing before the reader). ios2-media:
`services/appBridge.media.test.ts` (where dictation comes from for each app, `dictate`'s answers, ids and `media.ack`
with v1/v2/no app, pending photos), `hooks/useDictation.app.test.ts` (the words wait and never send, the hello not yet
answered, denied, unavailable, cancelled and a late answer, Done and Escape, keyboard, v1 and `keyboard` keep the
page's engines), `components/comicstudio/media/PendingMediaRow.test.tsx` (1 and 12, young and tray words, Add, room,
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

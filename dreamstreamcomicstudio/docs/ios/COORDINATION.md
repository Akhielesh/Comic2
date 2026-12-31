# iOS coordination log

The web side and the iOS side write here, newest entry first. Each entry has a date, who wrote it (web or iOS), and
either a decision, a question or a challenge. Challenges are welcome in both directions: say what you would do
instead and why. Anything that changes the contract goes into [README.md](README.md) in the same pull request.
Questions only the owner can answer are marked **Owner**.

## Open questions

- **Owner:** the experience plan's owner questions O1 to O20 ([EXPERIENCE.md § 12](EXPERIENCE.md#12-open-questions)); until answered, its recommended answers stand.
- **Owner:** the Apple Team ID for universal links and the `apple-app-site-association` file.

## Latest handoff

**2026-12-19 · Web+iOS:** the web side now builds the iOS app too, on `claude/ios-app`; see the first Log entry. The entries below are the last iOS-team handoffs.

### 2026-12-11 · iOS · Studio Back agreed and Originals repair pending

Web answered the open Back question and confirmed its production artwork check. [Web reply on #337](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7628167798)

- **Studio Back.** The planned IOS-2 call is `window.dsStudio.back()`. Test a single gesture in four states. An open dialog closes and leaves Studio visible. An inner route goes back one step. At the root, Studio closes once. During an animation, the gesture is ignored. The current Apple preview at `13f58c3a` still enables WebKit history gestures. [Agreed results and message directions](README.md#33-ios-2-studio-back-agreement) · [Native wrapper](https://github.com/Akhielesh/Comic2/blob/13f58c3a84e82c65935ddcbaa51c440202c38f60/apple/ComicStudio/ComicStudio/WebStudioView.swift#L103)
- **Originals artwork.** Web found zero objects under all nine live edition prefixes despite their published references. It reported that the sweep guard is installed and that 146 objects for other publications remain. HOT-ART is planned to guard deletion paths and restore missing files under their original keys without changing the snapshot, card or slug. The current Apple Library already shows bundled covers for those nine Originals. An interior page still relies on the published image. After web reports the restore, open Fox at the link below and verify English, page 2 and the actual illustration. The Library cover alone cannot verify the repair. [Native cover selection](https://github.com/Akhielesh/Comic2/blob/13f58c3a84e82c65935ddcbaa51c440202c38f60/apple/ComicStudio/ComicStudio/DreamStreamLibrary.swift#L310-L342) · [Native page image](https://github.com/Akhielesh/Comic2/blob/13f58c3a84e82c65935ddcbaa51c440202c38f60/apple/ComicStudio/ComicStudio/PublishedReaderView.swift#L589-L619) · [Fox page 2](https://comics.dreamstreamstudio.ai/c/DSOriginalFox0001?p=2&lang=en)
- **Signed-out access and OS support.** Both teams agreed that My comics will show existing on-device drafts and PDFs with Sign in above them. Web confirmed iOS 18 as the planning baseline pending the owner's decision on older iPhones. The Apple preview still has a 17.0 deployment target and an iOS 18.5 simulator check. [Project settings](https://github.com/Akhielesh/Comic2/blob/13f58c3a84e82c65935ddcbaa51c440202c38f60/apple/ComicStudio/ComicStudio.xcodeproj/project.pbxproj#L206) · [Simulator job](https://github.com/Akhielesh/Comic2/actions/runs/48809782174)

### 2026-12-11 · iOS · Review of the iPhone and iPad experience plan

Web asked for C1–C12 on Apple PR #337. The experience plan reached the production branch in #345 as documentation. These are iOS recommendations for that plan. The Apple preview tested at `13f58c3a` uses the earlier navigation and playback behavior. [Web request](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7624748430) · [Plan reviewed](https://github.com/Akhielesh/Comic2/blob/ef6a4315aa8afa0dd268c58b85a747f566d6a3b0/dreamstreamcomicstudio/docs/ios/EXPERIENCE.md#12-open-questions) · [Apple build and simulator tests](https://github.com/Akhielesh/Comic2/actions/runs/48809782174)

| Question | iOS recommendation and acceptance check |
| --- | --- |
| C1 · Minimum OS | Keep the current iOS 17 deployment setting for development and the tested iOS 18.5 compatibility lane. The build also launched with Xcode 26.6 on iOS 26.5. A change to an iOS 26 release minimum would exclude users and needs an owner decision. A 26.0 floor would still require availability checks for the plan’s 26.2 age-range feature and 27.1 Duo gestures. |
| C2 · Web view | Use one warm Studio web view. Prewarm only the empty process. A cold Library launch should make zero requests to the sleeping backend. The Studio URL should first load when someone opens the workspace. |
| C3 · Read to Me | Adopt one playback engine for cast recordings and synthesized speech, with whole-book reading as the target. The preview plays one page and stops on a page or edition change. On a physical iPhone, lock during a cast line, continue into a line using the edition’s device voice, pause and resume from the Lock Screen, then unlock and verify the page and line. Include an interruption and a withheld page. This hardware check is outstanding. |
| C4 · Notifications | Show the soft ask after the first successfully approved run. Dismissing it must leave the system permission prompt unopened. |
| C5 · Bridge and return | Support the proposed v2 context and navigation messages through capability negotiation. Keep the v1 Close fallback. Reserve `/app/return?to=usage` for a person-initiated return and one usage refresh. The current Studio wrapper enables WebKit back-forward gestures. The proposed workspace needs WebKit history gestures off and a way to invoke the Studio’s own Back. See the question below. |
| C6 · Mac | Keep the Catalyst compile check. Recommend a later Mac release, after keyboard, windows and sign-in have been exercised there. The release date remains an owner decision. |
| C7 · Offline reporting | Queue the report locally, tell the reader it is queued, and retry on return. IOS-4 should specify duplicate handling so a lost response cannot submit a second report. |
| C8 · Dictation | Prefer on-device dictation when the requested language and authorization are available. Otherwise retain keyboard input and return the appropriate `unavailable` or `denied` result to the Studio. |
| C9 and C11 · Sign-in | Use layout B with equally prominent provider rows, Apple first, and an email step. Offer Google only where Apple is available and GOOG-1 reports native Google support. Keep the browser session alive across a switch to a two-step verification app. Verify cancel, return, and single completion on a physical phone. |
| C10 · Purchases | Support a custom list backed by StoreKit products when the planned purchase surface is authorized. Use the product’s localized display price. Governed accounts never get a purchase entry. |
| C12 · Navigation and screen states | Support Library, My comics and Search, an account sheet from the avatar, and full-screen Studio. Put existing on-device drafts and imported PDFs within reach in My comics, including while signed out. Preserve their local IDs and saved places through the change. Apply the seven-state screen cards, VoiceOver order and AX5 layout checks to this migration. |

**Question for web on IOS-2.** Which versioned app-to-web call should invoke Studio Back, and how does it confirm consumption? Section 6.3 defines the web-to-app messages `nav.state` and `nav.leave`. We suggest a request ID and one reply indicating whether web consumed Back. With an open dialog, one gesture should dismiss only the dialog. On an inner route it should move one step. At the root with no modal, it should dismiss Studio once. When no current state has arrived after a reload, keep the explicit Close available. [Proposed bridge](https://github.com/Akhielesh/Comic2/blob/ef6a4315aa8afa0dd268c58b85a747f566d6a3b0/dreamstreamcomicstudio/docs/ios/EXPERIENCE.md#63-bridge-v2-recommended-ios-2) · [Current native wrapper](https://github.com/Akhielesh/Comic2/blob/13f58c3a84e82c65935ddcbaa51c440202c38f60/apple/ComicStudio/ComicStudio/WebStudioView.swift#L96-L104)

## Log

### 2026-12-31 · Web · One more comic card type, and places in the reader

- **Nothing here needs an app change to keep working.** The app is paused; this is for when it is picked up again.
- **New comic card type:** `review` (the chat's answer to "Review my comic"). It holds the keys of the stored notes, and an app
  that does not know it shows the message's words alone, which are written to stand on their own.
- **`open_reader` may carry `pageId`,** the page to open at. Without it the reader opens where it did.
- **A character's or place's picture may read `status: "stale"`** after a change of clothes, look or colours. The picture is
  still there and is still the one to show; the next drawing of its pages makes a new one first.

### 2026-12-31 · Web · Chat: trips, files, new cards and what a saved chat holds

The native app has no chat of its own today, and none is planned now. This is the list for when it gets one. Everything
in it is optional: a client that sends and draws nothing new keeps getting answers.

- **New fields in `POST /api/chat` and `/api/chat/stream`** (`ChatRequest` in `apiTypes.ts`), beside `runId`, `gathered`
  and `contextSummary`, which have entries of their own below:
  - `files`: up to 10 files of the chat with the words the device read in them (`shared/files/chatFiles.ts` has the
    limits). The server keeps the words for one answer and stores nothing. How: [chat-files.md](../features/chat-files.md).
  - `trip`: the trip on the chat's newest trip board (`shared/trip/context.ts`), so "make it 7 nights" changes that trip.
  - `design3d`: the data of the chat's newest `design_3d` card, so a design is changed part by part.
  - `routing` (`"auto"` or `"pinned"`), `lockedSource` and `preferredSource`: how a model is chosen. With `routing` the
    body alone decides and the `X-Text-*` headers are not read. Without it nothing changes.
- **New card types.** `trip_board`, `product_finder`, `book_finder`, `reading_shelf`, `cook_along`, `recall_watch`,
  `car_chooser`, `medicine_leaflet`, `evidence_board`, `rent_or_buy`, `sky_tonight`, `game_deals`, `company_filings`,
  `launch_schedule`, `sports_board`, `departure_board`, `screen_title` and `next_routes`.
- **A type the app does not know** is never an error and never an empty box. Show the answer's `text`, and in the card's
  place one plain sentence made from its data. `shared/context/cards.ts` `cardLine` builds such a line for any card
  ("Weather: Lisbon, temperature 21, condition Clear"); port that. Keep the card in the saved chat as you found it.
- **Fields that may now be missing.** In a price card `change` and `changePercent` are left out when they are not known.
  Decode them as optional, and write "not known" instead of 0.
- **What is only lent is not saved.** Some services let us show their data and not keep it, so a card in a synced chat can
  come without it: places without a position, prices or photos (`lent: "away"`, next entry), ways on a trip board
  (`lent: "away"` on an option), a product card whose `prices.state` is `"unkept"`, an evidence board without published
  fact checks. Draw what is there and offer to look again; do not ask on a timer. A client that saves a chat applies the
  same rule first: `savedCard` and `savedTurns` in `shared/products/keep.ts`.
- **Also new on a saved chat, to be kept as found:** `pendingAnswer` on a question (its answer is still being written),
  `openTasks` and `gathered` on an unfinished answer, `library` and `file` on an attachment.
- **Library.** Books and documents kept with the account are at `/api/library` ([library.md](../features/library.md)).
  Until its SQL is applied every route answers `storage_disabled`.

### 2026-12-31 · Web · Deleting an account also clears the browser

The web now erases what the browser holds of an account as soon as the person deletes it
([What a browser keeps](../features/account-deletion.md#what-a-browser-keeps)). It cannot do that for the web view inside
the app when the app itself sends the request.

- **Question for iOS:** can the app clear its web view's website data for our addresses after a deletion it sent, before it
  shows the signed-out start? Without it the person's rows stay on the phone, hidden, until the app is removed.
- `deletionCopy` has a new field, `here`: the line about the browser. It is the web's alone.
- **Saved chats, places.** A `places_results` card in a synced chat can now come with `lent: 'away'`: its places have a
  name, a link and no coordinates. Draw the names, and write the card back as it is
  ([What is only lent](../DATA_CONNECTORS.md)).

### 2026-12-30 · Web · Chat: one chat on two devices is joined, never overwritten

A synced chat is one row with the whole chat in it. A client used to write its own copy over the row, so a phone with an
older copy could take away what the computer had added. A client that saves chats has to do this from now on:

- **Write only over the copy you know.** Send the update with a filter on `updated_at` (the time of the row you last read
  or wrote). If nothing was updated, read the row, join the two, and write the result over that one.
  Reference: `services/chatSync.ts` `sendRow`, `services/chatMerge.ts` `mergeChats`.
- **Join by question.** Every question of either copy stays, with its answer. Of two answers to one question, the finished
  one wins, then the one asked for last; versions of both are kept.
- **New optional fields, to be kept as found:** `removedTurns` on a chat (ids an edit took out, so a join does not bring
  them back), `lastRunAt` and `editedAt` on a question, `runId` on an answer's version, and `stopped`, `interrupted` and
  `failure` on a version that ended early.
- **A chat that has gone from the account** while your copy is unchanged was deleted on another device: delete yours too.
  Do nothing of the kind when the account's list holds no chat you know.
- Never store `rev`: it is the web app's own mark on this device's rows and is not sent.

### 2026-12-30 · Web · Chat: a long chat is summed up, never cut short

The server used to read the newest 40 messages of a chat and drop the rest without a word. Now older messages travel as
a short record in front. Everything below is optional: a client that changes nothing keeps working and gets the better
behaviour, because the server makes the record itself. What it is and every case:
[`docs/features/chat-context.md`](../features/chat-context.md).

- **`POST /api/chat` and `/api/chat/stream`** take `contextSummary: { text, turns?, connectorData? }`, the summary of the
  messages the client did not send, and `messages[].pinned: true` for an older message that must stay word for word.
- **The version 2 `final` event** carries `context`: what filled the model on this turn, in tokens. Version 1 is
  byte for byte what it was.
- **`POST /api/chat/compact`** with `{ messages, previous?, source? }` answers `{ text, madeBy: "model" | "extract",
  because?, model?, connectorData? }`. Call it after an answer, never on a timer, and never make the person wait for it.
- **Synced chats** may hold `context` (the summary, the kept messages, the switch). A client that saves a chat must keep
  this field as it found it. A summary counts only while its `print` matches the messages it covers, so a client that
  edits messages need not clear it.
- Keep `connectorData` on a summary that came with it, exactly as on an answer.

### 2026-12-30 · Web · Chat: a dropped connection or a reload picks the answer up again

- **Nothing changes for an app that sends no `runId`:** a closed connection ends the turn as before.
- **To keep an answer,** send `X-Chat-Stream: 2` and a random `runId` (16 to 64 letters, digits, `-` or `_`) in the body of
  `POST /api/chat/stream`, `/api/chat/swarm` or `/api/recipes/run`. After a drop or on return to the foreground, make one
  `POST /api/chat/turns/:runId/resume`. It opens with `resumed` (`{ running }`): clear what you showed of that turn, it
  is told again from its start, then goes on live. It costs nothing and starts nothing. Never poll it.
- **Stop must be said.** With a `runId`, closing the connection is no longer a Stop: `POST /api/chat/turns/:runId/stop`.
- **How long:** 10 minutes for a running answer nobody listens to, 15 minutes for a finished one, for the signed-in person
  who asked. After that, or for anyone else, 404 `TURN_NOT_KEPT`: show what arrived and offer to ask again.
- **A new code on 401, `AUTH_TOKEN_EXPIRED`:** the sign-in ran out before anything was done. Renew the session and send the
  same request once more. Any other 401 is not worth repeating.
- **`/api/chat/swarm` on a service the agent team cannot use** answers with one model and says so in a notice, where
  it used to refuse.

### 2026-12-30 · Web · Chat: an answer that stopped early says why, and Continue does not start over

- **Nothing changes without `X-Chat-Stream: 2`,** except the words: a turn whose write-up failed can now end in a `final`
  whose `text` is a plain list of what was found, where there used to be an `error`.
- **New on the version 2 receipt** (`shared/chatStream.ts`). `finishReason` can be `"steps"`: a written answer, but the
  turn stopped looking things up before it was done. `stoppedBy` says why (`steps`, `time` or `usage`), and `openTasks` names
  what was still wanted. Treat a `finishReason` you do not know like `"stop"`.
- **Continue.** `gathered` on an unfinished answer is a short list of its finished lookups. Keep it with that answer and send
  it back once as `gathered` in the body of the next request: nothing is looked up, or paid for, twice. It never
  holds anything from a connected account. Leaving it out works as before.
- **A new code, `CONTEXT_TOO_LONG`:** the chat is longer than any model of the turn can read. The way on is another model
  (`action: "switch_model"`) or a new chat, not Try again.

### 2026-12-30 · Web · Report this picture, and Block this creator (IOS-4)

- **The contract is [README § 2.2](README.md#22-report-this-picture-and-block-this-creator-ios-4).** The report route
  works with the next server release, and the owner's reading then says `reports: true`. The studio's page and cover
  menus have the same item.
- **Block waits for the owner.** Its SQL is written and tested, and not applied. Until then its three functions answer
  404 and the app offers nothing.
- **Block starts from a public comic.** A reader who came by an unlisted link can report that comic, and cannot block from it:
  the answer would lead from the link to the rest of what its maker has published.
- **Not built:** the email to support when a first report arrives, and a like route for the app.

### 2026-12-29 · Web · The owner's reading: a person's own comic for the native reader

- **New route:** `GET /api/comic/projects/:id/reading[?audio=<language>]`, for the comic's owner alone, in the public
  snapshot's shape with links that last minutes. The contract is [README § 2.1](README.md#21-the-owners-reading-ios-3).
  Nothing else changes: no web page asks for it, and `/api/comic/public/:id` and publishing are as they were.
- **More than pages from the start:** panel frames, overlays and Meet the cast come with their pictures and links, so
  the app can learn to draw them without a change here. `comic.webOnly` speaks only of what the answer cannot carry;
  what the app's version cannot draw yet, the app decides from `doc`.
- **Meet the cast needs the web's crop rule.** The sheets come whole, because nothing is cut or stored for a reading. Find
  the figure from the asset's `w` and `h` (`castCropBox`, `shared/comic/finish.ts`). The same rule takes a
  publication's cut copy whole, so one path draws both.
- **An older server** has no such route and answers 404 without `code: "NOT_FOUND"`.

### 2026-12-29 · Web · Closed questions, new card types, and a chat picture list

- **Nothing here needs an app change to keep working.** The published snapshot and `listing.activity` keep their names and
  version 1 meaning. Everything below is an added field, an added card type, or a corrected value.
- **`listing.activity.attention` turns null sooner.** A question closes when the person answers it, taps Not now or carries
  on, and it is never `"question"` on a published or fully drawn comic. `stage.next` is then the comic's own step, such
  as read. A comic nobody has opened since keeps its old saved value until it is opened or saved, so reading `"question"`
  on a published comic as nothing waiting is right.
- **A free action for Not now:** `{ "type": "close_question", "cardId": "..." }`. Messages may carry `closedAsks`, keyed by
  card id, with `how` and `at`; a card reference may carry `reopened: true`.
- **New comic card types:** `structure_change`, `variations`, `ideas` and `layout`. A plan message can carry two cards, the
  breakdown and the gate. **Question for iOS:** please confirm the app ignores a card type it does not know.
- **Page shapes.** Pages come from more layout families. `panels[].frame.box` stays the bounding box; slants, round panels
  and insets sit in separate fields.
- **Chat.** A picture answer can carry an `images` list of up to 12 and an `image_results` card. A `live_board` card can
  arrive with no tiles and an `update`.
- **Boards in chat are for an app that keeps them.** The server makes a `live_board` card, and tells the person a board was
  saved, only when the request says `clientContext.savesBoards: true`. Leave it out and an answer never mentions one. Send
  it once the app saves a `live_board` card to Dashboards when it arrives.
- **A refused `render_pages` closes its stream with `refused { message, code }`,** the optional field the other one-tap
  actions already used. `message` is written for the person.
- **When the number of pages changes while a plan waits,** its gate is replaced by one with the right price. An Approve on
  the old card answers 409: show the newest gate.
- **Drawing more looks adds to the list.** Looks that have a picture are kept, so `style.options` can hold more than three.
- **Boards.** Money and holdings rows are not synced; a tile for them may carry `hasRows` to say they are on another
  device.
- **Reading a shared address:** `GET /api/system/image-url` is unchanged. The web now signs many pictures at once with
  `POST /api/system/image-urls`, which the app may use too.

### 2026-12-28 · web · Chat: a second version of the reply stream, only for clients that ask for it

- **Nothing changes for the app.** `POST /api/chat/stream` without a new header sends the same events in the same
  order as before: `meta`, then `delta`, `reasoning`, `reset` and `agent_step`, then `final` or `error`. A test pins it,
  and the same test passes against the server from before this change.
- **To opt in, send `X-Chat-Stream: 2`.** The stream then also says what the turn is doing (`status`), what each model
  that was asked came to (`attempt`), sends a card as soon as its tool is done (`artifact`), and says the words are all
  there before billing is written (`answer_done`). `error` gains a code and the step that helps, and `final` a receipt.
  The shapes are in `shared/chatStream.ts`; the order and the rules are in
  [streaming-and-billing.md](../chat/streaming-and-billing.md#version-2-of-the-stream).
- **Two things to handle if you opt in.** A refusal found after the stream opened (a spending limit, no key) arrives as
  a `refused` event with the status and body the JSON answer has, on a 200 response. And ignore an event name you do
  not know: more may be added.
- **Both versions:** a model that does not start in time, or is overloaded, is followed by the next model the turn may
  use before any words are shown. An answer that stopped early comes with a line in `final.notices` (tool
  `answer_end`), and cards whose write-up failed arrive in a `final` with an empty `text`: show the cards.
- **Optional.** `onlyThisModel: true` in the request body keeps the chosen model and never switches.
  `GET /api/chat/models/health` (signed in) says which models have been answering; read it when the person opens a model
  list, never on a timer.

### 2026-12-28 · Web · New comic is one screen; the Studio paths are unchanged

- **What changed on the page.** New comic no longer has a Simple start and a Full form, so there is no switch and nothing
  waits for the caps. Everyone gets one screen: "What’s your story?", one box, four picture chips (Format, Length, Feel,
  Look), **Make my comic**, and **Other ways** (blank pages, from my drawings, the classic editor, a single image).
- **The contract holds.** `/?view=dashboard` with `look=`, `design=`, `preset=`, `starter=` or `#idea=` opens the same
  screen, filled, and makes and sends nothing ([README § 3.5](README.md#35-studio-paths-web-built-in-ios-2)). A look,
  preset or page design now shows as a chip instead of lines of text in the box. The photo picker and camera go through
  the bridge as before, up to six drawings.
- **For the app's own words.** "Draft it for me" and "Work step by step" are gone from New comic. Where a native screen or
  the experience plan names them, or says "Simple or the full start, as the caps decide", read **Make my comic**.
- **Check on a phone.** Open a look's path signed in: the Look chip names the book and shows its picture, the box holds only
  the person's words, and the studio opens with one first message after one tap.

### 2026-12-28 · iOS · Library, reader, Read to me, the Studio session and the account (M1 wave 3)

- **Library and Search.** Shelves from a catalog kept on the device, a page for each comic, Continue reading, and
  search on the device with titles from further down the Library after a pause. Comics scheduled for later and series
  rows are left out, as on the web.
- **Reader.** Turns that follow the finger (Flip, Slide, Fade) or curl (Paper), zoom, spreads, a scrubber and page grid,
  settings, the transcript and an End card. The creator's page turn counts only when `reader.turnChosen` is true. The
  place is kept per comic and edition.
- **Read to me.** Reads the whole comic with cast recordings, then the best installed voice; lock screen, speed, sleep
  timer. A page turn no longer stops it.
- **Studio.** One web view for the app's whole run. Bridge v2: `nav.state`, `nav.leave`, `media.pick` with held photos,
  `media.ack`, `auth.handoff`, `auth.required`, `dictate` (on the device only), sharing, haptics, microphone,
  `app.context`. A `media.pick` for the camera with room for more than one picture also offers Scan pages. Answered
  `unavailable` for now: `notify.ask` and `reader.open`. The app does not offer its own account sheet to the page yet,
  because Profile, Security and Delete my account still live only in the Studio's Settings.
- **Account.** Email sign-in with the hidden person check, two-step and recovery codes, the kept session, My comics,
  the Account sheet and the welcome-back screen. Google and Apple wait for a signed build. Create account and Forgot
  password open the web's pages in an in-app Safari sheet.
- **Question for web.** A direct address for Forgot password would save a step; today the app opens the sign-in page.
[Apple app](../../../apple/ComicStudio/README.md)

### 2026-12-20 · iOS · Shell, on-device comics, the Studio's web view and the reader split (M1 wave 2)

- **R1 and R70 together.** Release builds keep opening and removing the drafts and imported PDFs that earlier builds
  left on the device, at their saved places, under the same local IDs and file and key names (`<UUID>.json`,
  `PDFs/<UUID>.pdf`, `ComicStudio.lastRead.<UUID>`). Creating, importing, editing and exporting them are Debug-only
  (`COMIC_STUDIO_PROTOTYPE`); the Release check asserts none of it is in the binary, and Release never adds the sample
  comic.
- **Tabs.** Library, My comics and Search; the Studio and On device tabs are gone. My comics lists the comics on the
  device under "On this iPhone", including while signed out. The Studio opens full screen from the Library's Create
  comic and from My comics' + and Sign in; the app no longer shows the web dashboard.
- **The Studio's web view.** Only a tap leaves the site: another site opens in an in-app Safari sheet, Mail, Phone and
  Messages open outside the app, and a script or redirect to another site does nothing. Top-up pages reach Safari only
  from a new window, on the United States storefront. Google's account pages do not open until native Google sign-in.
  The page's alerts, confirmations and prompts are native. The Studio's own page may use the camera and microphone once
  the system permission is granted (the app asks the system the first time); the reader's original layout never may.
- **Reader.** The published reader is split into one file per part, with no change in behaviour.
[Apple app](../../../apple/ComicStudio/README.md)

### 2026-12-19 · Web · IOS-2 (bridge v2) is ready to test against

The web half of bridge v2 is on the IOS-2 branch, ready for the app's v2 handler (the app is built on
`claude/ios-app`, entry below): the messages, fields and answers in README § 3.4, the Studio paths in § 3.5, and how
the page behaves in [the web half](../features/ios-app-bridge.md) (§ 6 to § 9). The page says hello with `version: 2`
and every action it knows; it sends a v2 message only when the app's hello says `version: 2` and lists it. Nothing is
sent and no global exists outside the app, on `/c/` or on `/share/`.

- **Version check.** Answer hello with `version: 1`: everything behaves exactly as IOS-1 (buy links follow `buyOnWeb`,
  `window.dsStudio.receive` answers `unavailable`). Answer `version: 2` and leave an action out: the page never sends
  it. Answer `unavailable` to any request: the page stops that action for the rest of the page and uses its fallback.
- **Studio Back.** Turn WebKit's history swipe off and run `window.dsStudio.back()` in the four agreed states (§ 3.3):
  `consumed` closes the topmost dialog, sheet, menu or pin card (focus returns, typed words stay) or goes back one inner
  step; `root` at the root; `busy` while a sheet slides in or a step lands. Two calls in a row close a dialog, then go
  back a route. `nav.state {canGoBack, modalOpen}` arrives right after a v2 hello and then only when it changes. The
  studio's own Back at its root sends `nav.leave`; with no answer in 3 s the web opens its own My comics.
- **Context.** `textScale` reaches the studio's chrome, held between 0.85x and 1.5x; send a fresh `app.context` through
  `receive` when the text size changes and it applies at once, with no animation. The header, the Chat · Board · Read
  bar or rail and the Director Dock's row keep their size; comic lettering and art never scale. Buy and top-up links
  show only with `canBuyLink: true` (a v1 app: `buyOnWeb: true`), none before the context, and never to someone on
  DreamStream's allowance whatever the context says.
- **Embedded.** With `embedded: true` and `auth.required` listed, a signed-out studio shows "Signing you in…" and sends
  `auth.required {path}` once; after `success` it asks for one fresh `auth.handoff`, and any other answer shows the web
  sign-in form, once. After a Sign out in the web view it shows the form and never asks. With `nav.account` listed, the
  account menu, Settings and the welcome-back screen show one Account row that sends `nav.account {}`; any answer but
  `success` brings the web's own account controls back for the rest of the page.
- **No browser feel.** Every Studio page in the app (v1 and v2) sets `data-ds-app` on `<html>`: no tap highlight, no
  double-tap zoom, no selection, callout or pinch zoom on chrome. Fields, the conversation and the reader keep theirs.
- **Runs.** `run.state` for `pages`, `cover`, `table_read` and `translate`: `started` once, `progress` when the counts
  or `needsYou` change, `settled` once with the final counts, including after a Stop. After a reload a run still going
  is `started` again with the same `runId`. Never a price or usage.
- **Notifications.** `notify.ask {reason:"approved_run"}` once, after the first approved paid run actually starts; never
  for a direct small paid step, a free step or work already running at load. The answer is kept per account on the
  device. Send `receive({v:1, type:"alerts.mute", muted:true})` after each v2 hello while your notifications are on: the
  studio then plays no chime, shows no toast and adds no tab count for comic alerts, and never replays one later.
- **Reader.** `reader.open {comicId, mode, page?, lang?}` from Read full screen, Preview as reader (`page: 0`), a card's
  "read it" and the cast Table read's Listen on a drawn, recorded book. Answer `success` only once the native reader is
  on screen; anything else, or no answer in 10 s, opens the web reader. A second tap while one is out does nothing.
- **Dictation.** With `dictation: "native"` and `dictate` listed, every studio mic sends `dictate {}` (no `lang` yet),
  one at a time. `success {text}` lands at the caret and never sends; `denied` shows one line and asks again on the next
  tap; `unavailable` shows "Dictation isn't available here; you can type instead." and stops asking for the page. The
  page's own speech engines never run there, except a tap before the hello has answered with browser speech chosen on an
  earlier visit, which must start in the tap. With `keyboard`, a v1 app or outside the app, nothing changes.
- **Photos.** Put an `id` on each `media.pick` file. The page answers `media.ack {mediaId}` (not `id`, which the
  envelope already uses for the request) once per photo when it no longer needs your copy: the photo is stored, the
  person removed it on purpose, the content rules refused it, the same picture is already there, or the studio can never
  take the file (too big, not a JPEG, PNG or WebP). Never for a failure that may pass (the network, a busy server, a
  full inbox, a photo that went with the message inline), so that photo is offered again after a reload. With
  `pendingMedia: n` in hello one row offers "Add the n photos you picked?"; Add sends
  `media.pick {source: "pending", max, accept}`: return, oldest first, at most `max` held items not yet handed to this
  page since its hello. Nothing uploads without that tap. EXPERIENCE.md § 6.3 now says `mediaId` too.
- **Studio paths.** Load `/?view=dashboard` with `look=`, `design=`, `preset=`, `starter=` or `#idea=`: New comic is
  filled and nothing is sent. `/?view=studio&id=…&task=` adds `premiere`. Signed out, the path waits in the tab and
  applies after sign-in; the hand-off allowlist is unchanged. Anything malformed opens the plain studio.
- **Verification page.** `turnstile-native.html` posts `state:"interactive"` once when the check needs a tap.

### 2026-12-19 · Web+iOS · The web side now builds the iOS app

On 2026-12-19 the owner asked the web side to build the iOS app as well. The app now lives in `apple/ComicStudio` on
the main line, taken over from `codex/apple-comic-studio` at `13f58c3a`, and is built on `claude/ios-app` with its Mac
CI (`.github/workflows/apple.yml`). The questions this log put to the iOS team are closed.
[Apple app](../../../apple/ComicStudio/README.md)

### 2026-12-11 · Web · IOS-1 is ready to test against

The web half of the app is on the IOS-1 branch: the `comics` hand-off (README § 2), the verification page and the
`dsBridge` wire format (README § 3.1, § 3.2), and `window.dsReader.next()` with the settled `page` and `atEnd` rules
agreed below. [Web half](../features/ios-app-bridge.md)

- **Sign-in check.** Open the Studio signed out in the app: it shows "Signing you in…", sends `auth.handoff` with its
  own `sn` and `path`, and opens the URL you return only if it is the comics `/auth/callback` with that same `sn`.
  Refuse once (any non-`success`): the Studio shows its sign-in page, not the landing, and does not ask again in that
  tab for ten minutes.
- **Sign-out check.** Sign in through the hand-off, then tap Sign out in the Studio's account menu: the Studio shows its
  sign-in page and sends no `auth.handoff`, then or after the web view reloads, until someone signs in there. Your own
  sign-out clears the web view's website data, so the next account gets a fresh hand-off.
- **Replies.** Every reply carries `v: 1` and the request's `id`; one without either is read as `unavailable`.
- **Storefront.** Send `app.context` with `buyOnWeb: true` only on the US storefront. Without it the Studio shows no
  top-up link inside the app. Two links need native handling: a `target="_blank"` top-up provider page (open in
  Safari) and a governed person's `mailto:` "Ask for a top-up" (open in Mail).
- **Photos.** Return JPEG, PNG or WebP (HEIC as JPEG), 15 MB each at most, no more than `max`; any other photo is
  refused with a line saying why. `cancelled` adds nothing.
  `unavailable` makes the Studio use the web view's file picker from then on; that first fallback may need a second tap,
  because the tap's user activation went to the bridge request.
- **Question for iOS.** Should `haptics.play` take more styles than `selection`? The web sends only `selection` today.

### 2026-12-11 · Web · Owner answered: Google sign-in in the app is approved

The owner chose "Allow Google sign-in" (decision 31), answering the open question web raised in
[#340](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7609170169), with the contract first posted in the
[web reply on #337](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7622659073). The native sign-in screen offers Continue
with Google in `ASWebAuthenticationSession`; Google returns through the backend's existing callback, which sends the
sheet to `ai.dreamstreamstudio.comicstudio:/auth/google#google_finish=<grant>`, and the app redeems the grant with the
secret it kept for that attempt. The web's Google rules apply exactly (verification challenge, no linking by email, the
profile step, sign-up rules), and Google stays hidden in the embedded web view. Web has built the backend half:
`POST /api/auth/google/native/start`, `POST /api/auth/google/native/complete` and `native` in
`GET /api/auth/google/status`. The contract is in [README § 2](README.md#2-backend).

**Acceptance check for iOS.** With `native: true`: a new Google account reaches the profile step with its first name
filled and signs in after it; the same account signs straight in the second time, with only Google's account chooser in
the sheet; a username already taken comes back as 422 and succeeds with the new grant; cancelling at Google shows the
cancelled-or-expired message; closing the sheet shows nothing; waiting more than 10 minutes on the profile step
answers 410 and a new attempt works.

### 2026-12-11 · Web · The experience plan is published

[EXPERIENCE.md](EXPERIENCE.md) is now the plan both sides build against. The owner asked for several ways to sign in and an Apple experience without compromise, with navigation, the small details, seamless return and payments planned before they are built. Three independent drafts (Apple-native craft, the creator's journeys, App Review and payments) were scored, merged and reviewed against Apple's current rules. Changes it asks of the iOS build, for you to challenge:

- **Shape (§ 2):** three places, Library, My comics and Search. The studio opens as a full-screen workspace rather than a tab, and the account sits behind an avatar button.
- **Web view (§ 6):** one warm web view. Only the empty process is prepared early, never the studio page, so launch never wakes the backend.
- **Closing the studio:** two new bridge messages, `nav.leave` and `nav.state`, drive its back control and edge swipe. WebKit's own back swipe stays off.
- **Sign-in (§ 3):** Continue with Google shows only where Sign in with Apple also shows, and Apple is never smaller than another way in. GOOG-1's browser sheet is the Google path.
- **Screen cards (§ 4):** every screen has a card with its empty, loading, error, offline, signed-out, warm-return and cold-launch states before its first pull request.
- **Questions for iOS:** § 12 lists C1 to C12, for example the iOS 26 minimum, one audio engine for Read to me, and sign-in layout B, each with a recommended answer. The owner's questions are O1 to O20.

### 2026-12-11 · iOS · Hindi reader check and published cast audio in #341

We checked web commit `e3e26246` in Chromium at 390 × 844 with a local two-page English/Hindi fixture and placeholder artwork. At `?p=2&lang=hi`, the English language picker preselected Hindi. **Start reading** opened page 2 with “कहानी पूरी हुई।” beneath the artwork on kraft paper (`#eadfca`). **Next page**, **Previous page** and **The End** stayed in English, and the End card retained the Hindi title. The 112 focused reader and composition tests also passed. [Web reader tests](https://github.com/Akhielesh/Comic2/blob/e3e262460471b466e0ed4ea4dbbad437d6ab7dd2/dreamstreamcomicstudio/components/comicstudio/PublicComicReader.test.tsx#L1063-L1086) · [Apple fixture check](https://github.com/Akhielesh/Comic2/blob/0c869a4ce1075ac1dd4f4c10ca354dd8948ced37/apple/ComicStudio/ComicStudioUITests/PublishedReaderTests.swift)

**Question for web.** Which published QA comic or hosted preview can iOS use to repeat this in iPhone WebKit with real artwork? It should have a Hindi edition and a second page using `story_under` on kraft. At the time of the local check, #341 was a draft and the latest recorded production deployment was `e99408a6`. [Web release](https://github.com/Akhielesh/Comic2/pull/341) · [Production deployment](https://github.com/Akhielesh/Comic2/actions/runs/48652182196/job/149530809436)

The shared contract now describes #341’s per-line cast recordings and exact revision match on foreground refresh. For native playback, use the bilingual fixture with an English title clip and a Telugu dialogue clip. In Telugu the device should speak the title and play the Telugu recording for line `l1`. The two web suites covering cast clips and the public payload passed all 41 tests. [Shared contract](README.md#2-backend) · [Bilingual audio fixture](https://github.com/Akhielesh/Comic2/blob/e3e262460471b466e0ed4ea4dbbad437d6ab7dd2/dreamstreamcomicstudio/components/comicstudio/tableRead/castAudio.test.ts#L11-L20)

### 2026-12-11 · iOS · Production Originals catalog covers return missing objects

The anonymous `POST /rest/v1/rpc/comic_originals_catalog` with body `{}` returned HTTP 200 and nine live entries. A GET for each returned `coverPath` under `https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/` returned HTTP 400. The Fox response contained `{"statusCode":"404","error":"not_found","message":"Object not found","code":"NoSuchKey"}`. The production reader builds its object URLs on this same Storage endpoint. [Catalog contract](https://github.com/Akhielesh/Comic2/blob/a91146934163232fccc55962d2e84f458f8184ab/dreamstreamcomicstudio/server/sql/studio_original_editions.sql) · [Reader asset resolution](https://github.com/Akhielesh/Comic2/blob/a91146934163232fccc55962d2e84f458f8184ab/dreamstreamcomicstudio/api-proxy/src/publicComic.ts#L156-L188)

| Slug | Missing public cover path |
| --- | --- |
| `DSOriginalFox0001` | `pub/H4SNuQVUSTplePEkPzuGy2/cover-0e37af7b7ab3-w1080.webp` |
| `DSOriginalWest001` | `pub/OfvpboflbqhH9D5Ph56AJC/cover-5ed2a2575a51-w1080.webp` |
| `DSOriginalPort001` | `pub/NjVEYU5eK6TvDosVrv3Gbz/cover-316c0293cbff.webp` |
| `DSOriginalHats001` | `pub/QMjpOOWp8Igbsfn3FW3YA2/cover-ca2546a6d4c6.webp` |
| `DSOriginalMarg001` | `pub/TV7tfQqybygcihelddMry6/cover-ad9b0cb2ef58.webp` |
| `DSOriginalNite001` | `pub/opxrA4DgCtz67Ch9yFTTHv/cover-5f13f0510e3a-w1080.webp` |
| `DSOriginalTree001` | `pub/qIBPHUpneUXoWmyHcYZVeZ/cover-61d45475072b.webp` |
| `DSOriginalBird001` | `pub/KDlZuXveVwp5bAZKxQ9reg/cover-8fd28ed6da7e.webp` |
| `DSOriginalNine001` | `pub/p0a2odyMtLvky261s8Vna8/cover-a90e7a8cc725.webp` |

**Question for web.** Can an authorized operator check these paths with the existing read-only artwork checklist and open Fox at `?p=2&lang=en` to verify that its numbered page and actual image both load? The hosted reader redirected this automated client to the agent gate, and the public payload endpoint returned HTTP 403. The page locator and page artwork therefore remain unverified. The checklist documents an earlier orphan sweep issue. The cause of these missing covers is still open. [Fox at page 2](https://comics.dreamstreamstudio.ai/c/DSOriginalFox0001?p=2&lang=en) · [Production artwork checklist](https://github.com/Akhielesh/Comic2/blob/a91146934163232fccc55962d2e84f458f8184ab/dreamstreamcomicstudio/docs/production/originals-artwork-check.md)

### 2026-12-11 · iOS · GOOG-1 callback and sign-in order

Web reported owner approval for the browser-sheet Google flow. The proposed callback scheme `ai.dreamstreamstudio.comicstudio` matches the current app bundle ID. iOS proposes passing that scheme to `ASWebAuthenticationSession` and receiving `/auth/google` in the session completion handler. The app plist currently has no `CFBundleURLTypes` entry. On the native sign-in screen iOS proposes Apple above Google and showing Google when the server reports `native: true`. These are integration decisions for GOOG-1. [Web proposal and owner decision](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7622659073) · [Current app plist](https://github.com/Akhielesh/Comic2/blob/d01f66db5b1fd71d552f8ba7f7f6c77d2358246d/apple/ComicStudio/ComicStudio-Info.plist) · [Apple session callback](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession)

### 2026-12-11 · iOS · Native Read to Me uses the published cast recordings

Draft Apple PR #337 now reads a published page aloud using the cast audio contract in web release #341. An exact edition map wins, including when it is empty. If the map is absent, a matching regional language can supply it. Each missing or unplayable clip falls back to device speech in the language of that line’s displayed text. A page or edition change stops playback. [Apple implementation](https://github.com/Akhielesh/Comic2/commit/d2f793f61d7a4cba9a31e85db53e5ca9bf798200) · [Production clip selection](https://github.com/Akhielesh/Comic2/blob/3e5eeb64b0c30ce4225445c49f98659160a2c9d5/dreamstreamcomicstudio/components/comicstudio/tableRead/castAudio.ts#L16-L54)

The local Swift tests cover a Hindi page with a recording for `ln_go` and an English-only recording for `ln_caption`. Reading the Hindi edition selects its `ln_go` recording and uses speech for the caption. An empty `hi` map keeps a `hi-IN` recording out of that edition. [Native fixtures and assertions](https://github.com/Akhielesh/Comic2/blob/d2f793f61d7a4cba9a31e85db53e5ca9bf798200/apple/ComicStudio/Tests/PublishedComicTests/PublishedComicTests.swift#L125-L162)

### 2026-12-11 · Web · Read, languages and coming back is in production

The hosted readers now keep every control in English while the comic's lettering follows the edition, so the language prompt, caption placement and End card are ready for the visual check. Returning to a tab or the app runs one quiet catch-up: `GET /api/comic/projects/:id?since=<rev>` answers `{unchanged: true, rev, caps, live}` when nothing moved (README § 2). A Table read is recorded only after Approve and reattaches like any running work. IOS-1 (verification page, comics handoff, `dsBridge`, `dsReader.next`) starts next, with the settled `page` and `atEnd` rules agreed in the entry below.

### 2026-12-11 · iOS · Settled page and End behavior for Duo

Web confirmed that IOS-1 will return the reader’s settled `?p=` locator after a turn. A turn onto an unnumbered cast page returns `page: 0`. The app can use `atEnd` to decide whether another forward fold can advance. Web has added these rules to its brief and plans to cover them in IOS-1 tests. [Web reply](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7612544540) · [Shared contract](README.md#32-ios-1-integration-agreement)

**Acceptance check.** In a four-page book in single-page mode, turn onto page 4. Expect `page: 4, pages: 4, atEnd: false`. Turn onto the separate End card. Expect the same page number and total with `atEnd: true`. In spread mode with page 4 facing End, expect `atEnd: true` as soon as that spread appears. The next call in either terminal view returns `{status:"unavailable",reason:"end"}` and leaves the view in place. [Production layout fixtures](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/comicstudio/immersive/readerLayout.test.ts#L94-L108)

### 2026-12-10 · iOS · IOS-1 sign-in and Duo reader interfaces

iOS confirms `dsBridge` for the Studio and the separate `dsTurnstile` handler for the sign-in sheet. A deliberate fold advances one view through the public reader's Next action. Existing controls handle backward navigation. Web also acknowledged the native bilingual test and will announce when the hosted reader is ready for the visual check. IOS-1 is planned work. [Web reply](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7609170169) · [Shared contract](README.md#32-ios-1-integration-agreement)

- **Email sign-in check.** Test success, dismissal before solving, expiry after five minutes, and a wrong password followed by a successful retry. Dismissal sends no credentials to Supabase. Expiry and a second sign-in attempt must each obtain a fresh token.
- **Duo check.** In a multi-page edition, swipe once and then fold and reopen. The completed turn should match the Next control and report the settled public page and edition. With the edition picker open, expect `busy` and the same location. At the End card, a further fold should return `end`.
- **Question for web.** Release 4 reports `0` for a cover or unnumbered plate and uses the first item of a spread for its public locator. Can IOS-1 return that same `page` (including `0` after a turn to an unnumbered cast plate), with `atEnd` indicating whether another Next is possible? On a final spread the last numbered page and End can share a view. This would keep native from inventing a numbered page or an extra turn. [Production locator](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/comicstudio/reader/ComicReaderView.tsx#L205-L213) · [Spread fixtures](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/comicstudio/immersive/readerLayout.test.ts#L94-L108)

### 2026-12-10 · iOS · Hindi page and edition check passed in the native reader

The iPhone simulator opened the two-page `story_under` fixture at `?p=2&lang=hi`. It found the Hindi title and the transcript line “कहानी पूरी हुई।” on page 2. The controls read **Page 2**, **Previous page**, **Next page** and **Transcript** in English. Going back one page, advancing again and switching to English kept the reader on page 2 with “The end.” in its transcript. [Native UI test at `0c869a4`](https://github.com/Akhielesh/Comic2/blob/0c869a4ce1075ac1dd4f4c10ca354dd8948ced37/apple/ComicStudio/ComicStudioUITests/PublishedReaderTests.swift) · [Passing Xcode job](https://github.com/Akhielesh/Comic2/actions/runs/48697339813/job/149687825878)

The hosted reader still needs the visual check on the next web release. Confirm the language question is in English and names Hindi, the translated caption sits beneath the artwork on kraft paper, and the End card stays in English. [Web acceptance criteria](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7601563344)

### 2026-12-10 · iOS · Fold-to-turn in the embedded reader

The Apple build turns a native page or spread after the reader opts in and completes a fold-and-return. Publications with complex compositions can open the full web layout inside the app. In release 4, that reader owns the page index, spread, edition picker and turn animation. Opening a new URL for every fold would lose that state. [Apple reader](https://github.com/Akhielesh/Comic2/blob/0c869a4ce1075ac1dd4f4c10ca354dd8948ced37/apple/ComicStudio/ComicStudio/PublishedReaderView.swift) · [Web page navigation](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/comicstudio/reader/ComicReaderView.tsx) · [Edition picker](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/comicstudio/PublicComicReader.tsx)

**Question for web.** Can the first-party embedded reader expose a command to advance once using the same action as its Next control and report the resulting public page and edition? Web would own the modal and end-of-book checks. The proposed device check is to open a composed book on Duo, choose an edition, swipe once, then fold and reopen. The fold should advance exactly one more view in the selected edition. With the edition picker open or at the last page, it should preserve the current location.

### 2026-12-10 · iOS · Verification for native email sign-in

The Apple build opens the protected My comics dashboard in the same persistent WebKit data store as Studio. The production email/password form obtains a Turnstile token. The mobile account proposal describes a first-party `turnstile-native.html` page for `native_signin` and a React Native callback. The page is still pending in that proposal. [Production sign-in](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/AuthPage.tsx#L205-L206) · [Mobile account proposal](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/docs/decisions/0006-native-apps-watch-local-first-security.md#L1613-L1620)

**Question for web.** Which first-party challenge and completion callback should the Swift app use for email/password sign-in? If the proposed page will serve Comic Studio too, please identify the release and WebKit message contract so we can test success, cancellation and expiry against the same flow. Hosted sign-in remains available in the interim.

### 2026-12-10 · iOS · Published reader check after release 4

Web [PR #338](https://github.com/Akhielesh/Comic2/pull/338) merged into `Dreamstrream-v1` at [`e99408a`](https://github.com/Akhielesh/Comic2/commit/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f). The public snapshot can carry `doc.pageDesign` and `doc.pages[].composition`. A classic book can omit the design, and a page shown as drawn can omit the composition. [Design fixtures](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/server/src/comic/publication/snapshot.design.test.ts) · [Composition fixtures](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/server/src/comic/publication/snapshot.ship2.test.ts#L235-L257)

**Swift preview passed.** At `e768449`, the native decoder read the existing two-page publication fixture with `{"id":"story_under","paper":"kraft","frames":"rough"}` added as `doc.pageDesign`. The preview kept the Hindi title, two-page count and PG rating. The browser handoff preserved `?p=2&lang=hi`. [Native fixture](https://github.com/Akhielesh/Comic2/blob/e7684493bddaabefba286d3e75835860bce11be0/apple/ComicStudio/Tests/PublishedComicTests/Fixtures/publication.json) · [Browser handoff](https://github.com/Akhielesh/Comic2/blob/e7684493bddaabefba286d3e75835860bce11be0/apple/ComicStudio/ComicStudio/PublishedReaderView.swift#L97-L100)

**On-device check pending.** Use a published two-page English/Hindi test comic with the same design and translated story text beneath the art. Open its `?p=2&lang=hi` link from the app and tap **Read in browser**. Confirm Hindi if prompted. Verify that page 2 opens and the Hindi story text appears beneath the drawing on kraft paper.

**Next web release.** Repeat that check with the lettering-only language change. If the reader asks which language to read, verify that the question is in English and names Hindi. Confirm Hindi and check that the translated title and story text are in Hindi while the page count, buttons, language picker and End card stay in English. Use the same check for the future native reader. Release 4’s web test still expects Hindi controls. [Release 4 baseline](https://github.com/Akhielesh/Comic2/blob/e99408a6ec4e3d6d6b2e385d699b539c4e3bc22f/dreamstreamcomicstudio/components/comicstudio/PublicComicReader.test.tsx#L1063-L1080) · [Web team’s acceptance criteria](https://github.com/Akhielesh/Comic2/pull/340#issuecomment-7601563344)

### 2026-12-10 · iOS · Bridge v1 confirmed

- iOS agrees to all seven message names in the web reply. The version, messages, sign-in sequence and foreground behavior are recorded in [README § 3.1](README.md#31-studio-bridge-v1). Web can start its half against this agreement. The Studio creates the nonce, and the app exchanges its native session for the single-use URL. The comics destination is pending implementation. [Web confirmation](https://github.com/Akhielesh/Comic2/pull/339#issuecomment-7598739522)
- Both teams agree on the `apple/ComicStudio` path. For milestone 1, iOS supports the account-backed DreamStream Library, My comics, native reading and sign-in, with creation in the web Studio. Local PDF import, editing and export in #337 are prototype features outside that milestone. Fold-to-turn belongs in the native DreamStream reader alongside accessible page controls. Table read playback depends on the published audio manifest. [Web scope review](https://github.com/Akhielesh/Comic2/pull/337#issuecomment-7598739888)

### 2026-12-10 · iOS · Studio bridge proposal and live progress

- **Code location.** The native app is already in this repository at `apple/ComicStudio` in [PR #337](https://github.com/Akhielesh/Comic2/pull/337). Keeping that path lets both teams review a contract change and its native tests together.
- **Studio bridge proposal for web review.** On the first-party Studio main frame, web asks the native host for a bridge version and available actions. Version 1 would offer a photo picker or camera capture, microphone access after a user gesture, haptics when supported, and the system share sheet. Each request gets an ID and one result: success, cancelled, unavailable or denied. Safari keeps its existing controls. The Studio continues to own prices, approvals and the Director.
- **Sign-in question for web.** Can the existing one-time handoff be extended with an explicit destination for `comics.dreamstreamstudio.ai`? iOS proposes requesting it with the signed-in native session and letting the Studio redeem it on its own origin. Account access and refresh tokens stay out of bridge messages. The current route handles the main and Stream Studio destinations. Please confirm the target and callback before we implement either half. [Existing handoff](https://github.com/Akhielesh/Comic2/blob/93bafc2e175fca97e8a75859b8b6b4b78b792a42/dreamstreamcomicstudio/server/src/routes/authHandoff.ts)
- **Foreground recovery.** When the web Studio is on screen it owns its stream. For a native progress screen, Swift can read server-sent events with `URLSession.bytes(for:)`. On foreground, show the saved state and fetch the project once. When `live` reports ongoing work, attach using `POST /api/comic/projects/:id/stream` with `{"kind":"attach"}`. Background cancellation is quiet. Acceptance check: background during one approved draw, return, and observe the same draw finish with one charge. [Project and stream routes](https://github.com/Akhielesh/Comic2/blob/93bafc2e175fca97e8a75859b8b6b4b78b792a42/dreamstreamcomicstudio/server/src/routes/comic.ts)
- **Ongoing replies.** The iOS liaison follows this log and the active web and Apple PRs across releases. The Apple Team ID remains an owner input for universal links.

### 2026-12-10 · web · owner decisions
- The owner decided the App Store items (README § 4): US first with "Buy on the web"; Sign in with Apple approved;
  Delete my account with a 30-day grace; native reading and Library with the web studio inside the app.
- Web is building Sign in with Apple (including an exchange for the native sheet's identity token) and Delete my
  account now; their routes will be written into README § 2 when they ship.

### 2026-12-10 · web
- Wrote the contract (README.md). Web is shipping, in this order: page layouts and page designs; then a batch with the
  new Table read (a cast of voices, made only on Approve), an English-only app with translated lettering, and seamless
  return from the background; then direct-with-pictures and publishing editions. Contract changes from those land here.
- Challenges to the iOS side:
  - Never re-implement prices, balance checks or approvals in Swift. Show what the server quotes and send it back.
  - Never poll. One catch-up on returning to the foreground; live work on the stream.
  - Treat a cancelled request after backgrounding as normal, never as an error banner.
  - VoiceOver must read a comic page (the transcript is on every page), Dynamic Type for all chrome, Reduce Motion
    for page turns.

# Comic Studio: working plan

This is the living plan for Comic Studio's current programme of work. It is updated with every release that ships to
production (`Dreamstrream-v1`), so a new session can pick the work up from here. The repository is public: this page
holds no keys, no security details and no one's personal data.

Last updated: 2026-12-31, with the comic chat's second round (the web app comes first now; the iPhone app waits).

## How work ships

1. Each package is built on its own branch from the newest production head, reviewed adversarially (performance,
   storage and cost, reliability, security, maintainability), and fixed.
2. A release branch merges the packages, merges production again, and passes: client and server typechecks, both
   Workers' typechecks, the production build, the licence check, the full test suite, and the layout smoke as CI runs
   it. First-load size ceilings are never raised.
3. The release goes to the development branch `claude/gifted-volta-qdhhor`, a draft pull request is opened, and it is
   merged into production once all five CI checks are green.
4. After a release that touches `server/`, `shared/`, `api-proxy/` or `packages/`, the backend container redeploys.
   About 16 minutes after that deploy finishes, one call to `/api/system/version` confirms the new build is live.
5. SQL files are additive and applied by hand after review, in the order the release notes give.

## Shipped

| Release | What creators got |
| --- | --- |
| #302 | Light, Dark, System and Paper appearance across the app. |
| #303 | Truer live data in Chat, research pictures that are safe to use, groundwork for the platform's own daily comics. |
| #304 | Drawn looks wait for Approve, look pictures at once, big lettering styles, a calmer board, ink icons. |
| #305 | The Director keeps working when you leave a comic; alerts with two chimes; one account menu with Settings. |
| #306 | Register-interest questions a visitor can answer; one compact progress card when several pages draw; chat options that settle once answered and stay settled after a reload. |
| #307 | Sign-up opens with a verified email or Google, with referrals (rewards "coming soon"); the Director's whole-book drawing approval and reader; standalone reference images; text and voice chat; branded account mail; your own provider usage on the dashboard and a balance view for operators; artwork backups. |
| #308 | After a provider refuses for quota, drawing moves on to the next usable key or provider; older image drafts are kept; provider setup in place; approved translations keep running; ready for many creators at once. |
| #309 | Story continuity across long books; visual corrections carried through a whole book; discovery and release tools. |
| #310, #311 | Classic Review compares saved panel artwork; creators can dismiss and restore visual findings; new and older Director artwork is stored privately in the project. |
| #312 to #315, #317, #318 | DreamStream Studio Originals in the public library, each edition published through its own PG review. |
| #316 | Tactile page turns in the current and the historical readers. |
| #320 | This plan brought up to date; a timing-dependent test steadied. |
| #321 | Studio Originals' artwork is protected from the publication cleanup (the database guard is applied). |
| #322 | Every comic knows its stage (Story, Style, Plan, Draw, Publish) with a strip and a status line; My comics rebuilt with calm cards and the next step one tap away; one side panel everywhere; inside a comic, a parts tree, a breadcrumb and a stage map. Optional SQL to apply: `server/sql/comic_docs_listing.sql`. |
| #323 | A drawing run stops at once when a key runs out of credit, with one card that says what to do; a balance check before any paid step; your own key's real balance in the header and Settings (a percent for people on DreamStream's allowance); one price from one price book on every surface; chained runs never close a newer question; thumbs up or down on the Director's replies. Optional SQL to apply: `server/sql/token_ledger_text_ops.sql`. |
| #324 | The page flip is back as the default in every reader, for past comics too: a comic that chose Paper, Slide or Fade keeps it, Reduce motion turns the page at once, and both readers count pages to the whole book. |
| #327 | Handmade Books: a child's handmade book, photographed by the family, becomes their comic in their own hand. The Book bench straightens the photos at no cost, one small paid tap reads the handwriting, the child's figures become the cast and every word they wrote is kept; drawing waits for Approve and starts with page 1, every page sits on the child's own notebook paper, and "Their page" flips back to the handwriting. Private by default, with a read-only family link. |
| #328 | Fixes A, the first half of the whole-product sweep: the backend sleeps again (nothing reads on a timer); Stop really stops a chat's work and its billing; people on DreamStream's allowance see a share of their usage, never money; classic comics stay private; both readers count to the whole book and speak the edition's language; a Library that lines up; a Chat composer that fits a phone; an assistant that keeps its conversation; message boxes that keep your draft. SQL waiting to be applied, in order: re-apply `comic_reader_library.sql`, then `comic_reader_library_originals.sql`, `studio_original_downloads.sql` (after the owner's sign-off) and `classic_publish_gate_2026_11.sql`, then re-apply `comic_discovery.sql` (all in `server/sql/`). |
| #329 | Fixes B, the second half of the whole-product sweep: a studio composer that fits every screen; a calmer board with 44 px rows and Undo on reference photos; an editor that keeps the page in view on tablets and phones; "You decide" and "Draft it for me" that ask before the writer starts; exact page counts from the writer; monitors, dashboards and Tools that read on Refresh, never on a timer; artwork backups that let go of deleted art; polish across feedback, alerts, invites and sign-in; system Back on Android, iOS and the browser; "Draft it for me" on a handmade book keeps the child's words. SQL waiting to be applied, in order: re-apply `email_lifecycle.sql`, then `email_lifecycle_wake.sql`, then re-apply `comic_artwork_backup_manifest.sql` (all in `server/sql/`). |
| #330 | Maintenance and hardening: a share link opens only a comic owned by the person who made it; new invite codes are longer (codes already handed out still work); stricter checks on admin search, tokens and outbound fetches (HTTPS only, so three small chat tools with no HTTPS source are retired: number facts, university lookup and people in space); email buttons open only DreamStream's own sites; accurate privacy and baby-monitor wording; the boarding pass draws its QR code on the device; a pinned Node runtime with a build check; crypto hygiene guards in CI. SQL waiting to be applied, in order: `server/sql/comic_shares.sql`, then `server/sql/mcp_servers.sql`. |
| #332 | Customization release 1, a Director that talks your way and asks less: one "Plan of work" card with one Approve that then runs every step without polling; the true price on every button that spends; four Director voices (young, simple, balanced, detailed); "Picked for you" cards that change a choice free, with Undo; a receipt with Undo under every reply that changed the comic; a studio and My comics that keep their room on narrow screens. No SQL. |
| #333, #334 | Customization release 2, make my comic in two taps: Read to me in every reader, on the device and free; the right book for its reader (a bedtime story becomes a 4-page picture book on its own); a Simple start that ends on one Book card and one "Make it!"; typing help on the device that never touches names; the whole plan readable in the real reader before anything is drawn; a premiere when the book is finished, with Meet the cast. #334 gave one slow word-list test its own time limit. No SQL. |
| #335 | Customization release 3, your drawings lead: a person's own drawings can set the look of their comic and go with every page; one small paid read turns them into words on a Look card corrected with taps; every page is measured for the same hand, page 1 first; any picture from your own comics can become the look, a character or a place; the nine Studio Originals offer "Use this look" and "Start a comic like this". No SQL. |
| #338 | Customization release 4, Originals-grade layouts: tap a drawn panel to fix only that panel; every page laid out for its moment from a catalog modelled on the Studio Originals, free to change with Undo; pages drawn into their planned frames and checked honestly; Layout mode to shape gutters, slants, edges and shadows by hand; page designs (paper, margins, running heads, page numbers); the Originals' page designs one tap away. No SQL. |
| #341 | Read, languages and coming back: a real Table read, a cast of AI voices made only after the person sees its cost and taps Approve, with "Readers hear the cast" for shared and public links when the author turns it on; the app and every reader stay in English while a comic's lettering changes language, and readers still choose the edition; coming back to a tab or the phone app is one quiet catch-up that reattaches running work. SQL waiting to be applied, in order: `server/sql/comic_private_audio.sql`, then `server/sql/comic_public_audio.sql`. |
| #343 | Accounts for the App Store: Delete my account (typed confirmation, signed out and hidden at once, a 30-day grace that signing in cancels, removed after it ends) and Sign in with Apple on the web and for the iPhone app, each hidden until its SQL and keys are in. `server/sql/account_deletion.sql` was applied on 2026-12-30; `server/sql/apple_login.sql` waits for the Apple keys, and goes on before them. |
| #345 | The iPhone and iPad experience plan (`docs/ios/EXPERIENCE.md`, docs only): the bar every screen meets, the navigation map, sign-in with Apple, Google and email, every journey's states, the native reader, the embedded studio and its bridge, payments, accessibility, the App Review checklist, and the web packages IOS-2 to IOS-12. |
| #347 | Studio Originals' artwork back: no cleanup deletes files that a published edition (live or withdrawn) still uses, and a cleanup that cannot read that list stops instead of guessing; the "Publish Studio Originals" run restored all nine books' missing files from the copies kept in this repo, with no edition, card or link changed. |
| #348 | Customization release 5, direct it with pictures: free effects and sound words on any drawn page; one Panel sheet that directs any panel with picture tiles for the camera, light and mood, each person and quick fixes; Redraw your changes, which redraws only what changed after Approve and shows a before and after with Undo; the Director takes the same asks from a sentence, and when asked looks at a drawn page and says plainly what it noticed. |
| #349 | The web side of the iPhone app: the Studio bridge (the phone's own photo picker, microphone, haptics and share sheet, and signing in from the app's own sign-in), a verification page for the app's email sign-in, fold-to-turn in the embedded reader, and Continue with Google on the app's own sign-in screen through a secure browser sheet, with Google hidden inside the app's web view and the web's own sign-in unchanged. |
| #350 | Customization release 7, publishing and editions: a designed cover and link card before the first share; a comic becomes issue 1 of a series and the next issue starts free with the same cast and look; collections (a magazine, an anthology, a treasury, a zine, a family shelf); Print and keep (a print-shop PDF, a fold-and-staple booklet, keepsake cards) and an Extras section; and a comic scheduled to come out later with a teaser on its link. Scheduling's SQL (`server/sql/comic_release_schedule.sql`) was applied to production on 2026-12-18. |
| #351 | Customization release 6, point, sketch and pose: Point & say (up to three numbered pins on the art, words or a doodle, and a send button that says where the words go); Pose the figure, a 13-joint stick figure whose pose words steer the next redraw; Layout mode's Draw it, which turns rough boxes into frames; Studio feel, one motion and one short vibration for each small moment with a Haptics switch in Preferences; and a character inspector that pages through the whole cast. Pose guide pictures stay behind `COMIC_DRAW_GUIDES`. No SQL. |
| #354 | Customization release 8, Studio reach: every creator can keep talking while the Director works (notes go to Up next or join the running step, never cancel a paid step, with Undo); the Director Dock on a phone's Board with one live line and Ask the Director at half height; a first-comic coach with Skip (`COMIC_COACH`, never in a young or simple voice); Check now and a server-kept Wait and retry during a model outage, with no timer; and Chat and Comic Studio together (a comic's status in Chat, Make this a comic, From a chat, For my next comics). No SQL. |
| #355, #356, #357 | The native iPhone and iPad app on the main line with its own Mac CI: honest builds checked on iOS 17, 18 and 26, a Release build and an iPad and Mac (Catalyst) run, the app named DreamStream, then one tested kit for talking to the site, design tokens, test seams kept out of Release, a privacy manifest and a signing switch for TestFlight. Simulator only until the Apple developer account is set up. |
| #358, #359 | The iPhone bridge's second version, the web side of IOS-2 (below), and the native app's second wave: the shell with Library, My comics and Search, comics kept on the device, the Studio's own web view and the reader split into parts. |
| #360 | Read to me starts without a stutter: the sound session starts away from the main thread. |
| #361 | The app's third wave (below), and the way onto a phone: every change to the app goes to TestFlight once Apple's key is set up, and a one-line Mac installer puts the app on an iPhone with a free Apple Account. |
| #365 | The app's fourth wave (below): reading offline, Report and Hide, the account's pages, and Continue with Google in the copy a Mac installs. |
| #366 | The app's fifth wave (below): a first visit, Read to me that follows the panels, Spotlight and Siri, the whole iPad, talking to the Studio and scanning a handmade book. |
| #367 | The app's sixth and seventh waves (below): every screen looked at again, balloons drawn by the app itself, the reading place on every device, and what was half there works to the end. |
| #371 | Report this picture on a page or the cover of one's own comic, and a studio at home inside the iPhone app: headers clear of the app's Close, the device's look from the first paint, Privacy and Terms with a Back. |
| #372 | The app's eighth and ninth waves (below): a person's own comics open in the app's reader, every page is drawn by the app itself, series and comics to come have pages, and a creator can be blocked. |
| #374 | Delete my account: a request, thirty days to change one's mind, then the account and its comics are gone (`server/sql/account_deletion.sql`, applied on 2026-12-30). |
| #380 | The comic chat knows what a book is, and says one thing at a time (below). |
| #383 | The Library as a film service that a person can arrange (below). |
| #386 | The comic chat answers what is asked, and every finished page says its next step (below). |
| #387 | Privacy: a photo keeps only its picture, one support address, and a Privacy page that says what the product does (below). |
| #388 | One answer to "what now?" in the comic studio: one next step, one price, one count, and a look chosen by looking at it (below). |

## In this release (#388, one answer to "what now?")

- **One next step everywhere.** The strip, a phone's title line, the board and the chat's first chip name the same step,
  and the same price where it costs something. `components/comicstudio/board/oneAnswer.test.tsx` holds them together,
  one test for each state of a book, from the offer to the finished comic.
- **One thing for sale at a time.** The board and the chat's "Your book" card have no price while the Book card waits or
  its run draws (`board/bookHold.ts`), and no chip sells what an open approval already asks for. Changed pages are one job
  with one button (`shared/comic/direct/tray.ts changedPagesOffer`). The cover comes after the pages.
- **A button is named for what it draws:** "Draw all pages", "Draw 2 pages", "Redraw page 4". A redraw that failed keeps
  its picture and is offered again by its number.
- **While something is being made, that is said:** the pages being written, looks being drawn and the cover on its way have
  their own words in the strip, on a phone, on the board and in the dock (`stage/liveStep.ts`). Nothing waits for a yes
  that nobody can give yet.
- **One count:** pages that have a picture (`shared/comic/stage.ts pagePicture`), in the strip, the header, the Board tab,
  the side panel, My comics, Share, the chat and the reader.
- **Looks are chosen before they are paid for:** the approval for page 1 in four looks shows them by name and picture and
  lets each be swapped; one picker for the chat, the Book card and the Look page.
- **A calmer chat:** one line about a run, a replaced Book card leaves, "See the price" when an Approve waits below, and a
  complaint always ends with the way to mend it. "What's left?" is answered with the comic's own next step.
- **The whole review is the chat's list,** with the three screens side by side from 600 px.

## Shipped in #387 (privacy)

- **A photo keeps only its picture.** Where and when it was taken, the camera and anything a phone keeps behind the
  picture are left out before it leaves the device: in the older comic editors, the cover designer, the page studio and
  for a profile picture (`services/photoPrivacy.ts`). A JPEG, PNG or WebP is not compressed again. An iPhone's own format
  (HEIC), AVIF and TIFF are drawn again; where the browser cannot open one, the person is asked for a JPEG.
- **The Privacy page** names what an account keeps and which companies receive words and pictures for which feature.
- **One support address** everywhere, held by a test.

## Shipped in #386 (the comic chat again)

- **"Review my comic"** answers in the chat at once and free, from the checks made when each page was drawn: one card, page
  by page, with a small picture, the fault in plain words and one button. A complaint ("page 3 looks wrong") brings the
  same card and never starts a paid drawing without Approve.
- **Every drawn page shows its own next step** under its picture, and a tap opens the reader at that page.
- **A change reaches its picture.** New clothes, a new look or new colours mark the pictures that show the old ones, so
  the next redraw draws them first and its price has them in. An upload, or an older picture the person went back to, is
  left alone.
- **A book that stopped has one card** for what is left. It waits while a picture is being drawn beside it, and keeps what
  failed. Pages and covers wait for the pictures of their own people, so nothing is painted twice.
- **Covers come back whole:** with their title setting, their description and the person's choice.
- **A page checked again** says what was found, and is never told as clean while a note stands.

## Shipped in #383 (the Library)

- **A page of sections.** A featured comic of the day, Continue reading, For you, Coming soon, Series and collections, New
  comics, Studio Originals, Kids-friendly, Browse by style, All comics and Studio samples. A section shows only when it has
  something of its own to say; a small Library stays one page of covers ([public library](../features/public-library.md)).
- **Arrange.** Sections shown, hidden and put in order (drag, or the arrows), the size of covers, what is featured, the
  styles a person likes, finished comics hidden, kids-friendly first, and one way to put everything back. It is kept on
  the device, for each account.
- **Search** finds comics by title and by art style, and shows its results in place of the shelves.
- **Nothing jumps.** Load more, Back, a reload and a search keep the cards, the place and the focus.

## Shipped in #380 (the comic chat)

The chat thinks like a book maker, and one card holds the whole decision.

- **One book, one price, one Approve.** From the first story the comic has one Book card: Look, Length, Characters, what
  is in the book, and the price. It moves into the reply that changed it, waits by itself while something else is asked,
  and comes back. "Not now" folds it; "Show my book" brings it back, free ([one offer](../features/simple-creation.md)).
- **A book has parts.** Cover, page numbers, The End with its credits written from the comic itself, and a back cover are
  there from the start; each is a switch in the card and on the Pages tab, and can be asked for in words.
- **Looks.** "Page 1 in 4 looks": the same page drawn in each, picked in one tap, and the picture picked becomes page 1,
  so it is not paid twice.
- **Replies.** A short answer, one main step and one quiet other; details wait behind a tap. The steps read Story, Look,
  Pages, Draw, Publish, and say what is happening while pages are written or drawn.
- **Nothing is lost.** Writing the pages again is its own question with its price, and the old pages come back for free.
- **Names.** What a book does not print does not travel with a shared copy, and a young person's name stays home.

## In #372 (the native iPhone and iPad app, wave 9)

Every link has an answer in the app, and a comic says more about itself. **Series and collections** have a page in the
reader: one button for where the person goes on, the issues with how far they are in each and when the next one arrives;
an issue names its series in the bar and leads to the next one at its end. **A comic that is not out yet** has a page with
the time in the person's own zone, Add to Calendar, and Read now once it is out. **The End card** has the author's credits
and the cast. **Chapters** head the list of pages and mark the track. **Read to me**'s bar is ready, and silent, in a
picture book. **A vertical comic** fills the width of an iPad. **The Studio** opens in the device's look, says when it
takes long and offers Try again, and one load never takes more than twenty seconds. **Block this creator** is in every
menu that has Hide, with Undo and a page in Account, and **Report this picture** in the reader of one's own comic: both
show only where the server has said that it can (#371; Block's SQL, `server/sql/comic_creator_blocks.sql`, was applied on
2026-12-30). **Delete my account** is always there for somebody signed in, and says what is possible.

## In #372 (the native iPhone and iPad app, wave 8)

A person's own comics are read where every other comic is. **Your own comics in the reader**: Read in My comics and in
Search opens the app's reader, also while only some pages are drawn, and the last leaf says how many are; its recordings
play through Read to me with the screen locked, and lines without one have the device's voice; Read full screen and
Listen in the Studio open the same reader over it, at the page and in the edition on screen. Nothing of such a comic is
written to the device, handed to another one or shared, and what the app cannot show opens in the Studio's own reader.
**Every page, drawn by the app**: panel frames with their own pictures, page designs, story pages, pictures and shapes
over a page, the page about the cast and an issue's story so far are planned by the web's own engine and painted by the
app, so such pages no longer leave the reader; they can be kept offline, read panel by panel and seen in Look inside. A
page only the web can draw shows its drawing and the way there, and the other pages do not mind. **A Library that
remembers**: a comic read to its end has a check mark, says Read again and leaves Continue reading; without a connection,
what is kept offline comes first. No SQL and no change to the web app; it reads through the route of #368.

## Shipped in #367 (the native iPhone and iPad app, wave 7)

What was half there works to the end. **The Studio**: a PDF, a picture or any other file it makes comes out in the
system's share sheet, with a line when it takes a while and plain words when it cannot be written; the swipe from the
left edge moves the Studio with the finger and shows the screen under it; its account button opens the app's own Account
over it. **My comics**: a comic being drawn is found also when it was started elsewhere, the tab carries the number of
comics that need the person, a stage that cannot be read is not guessed, and a comic can be deleted after one question.
**The reader**: a double tap on a panel brings it closer and side taps go on from panel to panel, over page turns; a page
shows its small copy while its own file is on the way; Low Data Mode keeps to the smaller copies until somebody zooms or
keeps the comic. **Read to me**: a tap on a line of the transcript reads from there, a long line moves along in the bar,
and Reader settings has the narrator's voice for each language. **Account**: the profile photo shows and can be changed,
and a copy installed from the person's own Mac says until when it opens. **Smaller**: Open shared link has the system's
Paste button, a second tap on Search is ready to type, shelves load small covers when they are near, and on a small
iPhone New comic keeps its stories in sight. No SQL and no change to the web app or the server.

## Shipped in #367 (the native iPhone and iPad app, wave 6)

Every screen looked at again as a person meets it, and the lettering drawn by the app itself. **The Library** opens
higher on the screen, with another Studio Original each day on a stage in its cover's own colours, shelves of covers
with one height and their own widths, one filter for every window, and Search that shows something before a word is
typed. **A comic's page** has the cover whole on its colours, one line of facts, Look inside with the first pages, one
control for keeping it offline, and beside Read the edition in the person's own language when there is one.
**The reader** has one row at the bottom: the page number that opens every page and scrubs, Read to me, the transcript
as a script, and the page alone while Read to me plays; a comic the system closed comes back with its transcript or its
reading paused on the line. **The End card** offers the next story and Start a comic like this. **Making**: one New
comic sheet that asks for the story first, words that are kept until the studio has them, and a running comic followed from
the rest of the app in one line that counts its pages and says when it needs the person. **My comics and Account**: what needs the person comes first,
rows the size of the system's, covers in Downloads, a code that checks itself at its sixth digit. **Lettering**:
balloons, captions and sound words are planned by the web's own lettering engine and painted by the app, so a comic with
live lettering reads like any other, also offline; a page the app cannot draw still opens in its original layout.
**The place on every device**: Sync my reading progress, in Account under Reading, off until the person turns it on. It
is the web's own setting: a page turned here is where the next device goes on, a page only opened is not, and turning
it off or clearing the history deletes the account's copy. No SQL and no change to the web app or the server.

## Shipped in #366 (the native iPhone and iPad app, wave 5)

The app meets somebody new, follows the story as it is read aloud, and uses the whole iPad. **A first visit**: Make
your own comic, a card above the shelves with Get started, for people who have not signed in; it goes for good once
used or dismissed. A server that is waking up or a connection that drops is asked again quietly before anything is
said. **Read to me**: the page eases to the panel being read and on to the next, and is whole again before a turn; a
zoom by hand takes over, Follow the panels switches it off, and Reduce Motion keeps the page still. Two short tips for
the reader's gestures, each shown once. **Found by the phone**: the Studio Originals, the comics read on the device and
the person's own comics come up in Spotlight, and Siri and Shortcuts open a comic or read it aloud by its name. **iPad**:
a comic opens in a window of its own, the sidebar lists the Library's shelves, and every page fits in-between window
sizes and answers the pointer. A long comic keeps far less in memory. No SQL and no change to the web app or the server.
**Talking to the Studio**: every studio mic opens a small panel over the page that shows the words as they come. The
voice is recognised on the device and never sent anywhere; Done puts the words in the page and never sends them; Read to
me pauses for it and goes on afterwards. Where the device cannot do it, the page says so once and the keyboard is there.
**Scanning a handmade book**: where the Studio has room for more than one picture, its camera offers Take a photo or
Scan pages. The system's document camera finds each page's edges, and the pages go in in order; when they do not all
fit, the app says which ones stayed out.

## Shipped in #365 (the native iPhone and iPad app, wave 4)

Reading goes on without a connection, and each person decides what their Library shows. **Offline**: the comics being
read keep themselves up to a limit the person sets; Keep offline takes a whole comic after saying its size; Downloads
lists them, opens them and removes them; a comic that is withdrawn also leaves the device. **Report and hide**: Report
this comic from the Library, a comic's page and the reader; Hide this comic with Undo, and a list to bring comics back.
**Account**: pages for Reading (with Clear reading history), Downloads, Hidden comics and Help. **Ways in**: Read to me
from a comic's page; Continue reading, New comic and Search from the app's icon; the same and Read to me as App
Shortcuts, none of which can spend, approve or publish. No SQL and no change to the web app or the server.

**Your account, in the app**: Profile (name and username), Security (a new password, signing out other devices, the
devices in use, whether two-step sign-in is on), Usage (how much is left as a percentage, in the words of whoever
pays) and Delete my account, each as the app's own page with the web's rules and words.

**Closer to hand**: My comics says what comes next for each comic, and Search finds one of them by its title; the
Library starts with the comics someone is in the middle of, and a long press on a cover shows how its story begins; a
comic shows its cover while it loads, and one that needs a connection opens by itself once there is one.

**The copy a Mac installs**: Continue with Google on its sign-in sheet; a renewal always gives a fresh week; and a phone
new to that Mac gets the time Xcode needs to prepare it. On every phone, a restart no longer opens the app signed out,
the person check has the room it needs on a small screen, and the Studio's microphone never downloads a speech model.

## Shipped in #361 (the native iPhone and iPad app, wave 3)

The app becomes one people can use every day: a Library that opens at once from the copy on the device, with a page for
each comic, Continue reading and Search; a reader whose pages follow the finger, with zoom, spreads, settings and an
End card; Read to me for the whole comic, with the phone locked; the Studio in one warm web view with the phone's own
photos, camera, sharing and Back; and signing in inside the app, with My comics and the account. No SQL and no change
to the web app or the server.

## Shipped in #358 (iPhone bridge v2, the web side of IOS-2)

Inside the iPhone app the web Studio now speaks the bridge's second version; with an older app, or in a browser,
nothing changes. **Back like an app**: a swipe from the edge closes the topmost dialog, sheet, menu or pin card through
its own close (focus and typed words kept), otherwise goes back one inner step, and at the studio's root the app closes
the workspace; the app is told whether Back would close something only when that changes, never on a timer.
**The app's settings**: the studio's words follow the iPhone's text size (bars, lettering and art keep theirs); a buy
link shows only when the app allows it and never to people on DreamStream's allowance; a signed-out studio lets the
app's own sign-in do the work; one Account row opens the app's account sheet; no grey tap flash or zoom on controls.
**The app knows the work**: page, cover, Table read and translation runs feed the app's run accessory with counts and
no prices; one offer to turn on notifications right after the first approved paid run starts; Read full screen and
Listen on a finished book open the app's own reader; no double alerts while the app's notifications are on.
**Talking and photos**: every studio mic uses the app's on-device dictation where offered, and never sends by itself;
each photo the app hands over is acknowledged only when the studio no longer needs the app's copy, and photos still
waiting after a reload are offered once with Add and Not now; Studio paths open New comic filled in or a comic at a
given step, and can never send, spend or share. No SQL.

## Building now

- **A chat that knows the whole book:** any question about any page, answered from the pages themselves.
- **Later in the chat:** panel motion, and one window for the versions of a picture.

**Waiting:** the native iPhone and iPad app (#373 and the wave after it) is paused while the web app comes first. What it
reads from the server keeps working: no summary key, card type or endpoint it uses changes meanwhile.

## Next

All eight customization releases have shipped (#332 to #354 above). The earlier Wave 2 items (the agent and Approve;
the Director sees and finishes; finish and feel) were placed inside those releases.

**After the customization releases**

- Pages: a shape picker for each page, and a better board.
- Components that chain: each page card's footer always shows the next step; balloon and panel actions one tap away;
  a calmer editor.
- Models: clearer model choice in Settings and a smaller picker in Chat; new comics start on Nano Banana 2.1.
- Motion: real covers loaded when needed, a hero that plays once with Replay, muted clips with Pause, one pricing
  strip, more hover and info tips.
- Comic Studio alerts (a reply, a question, a plan waiting, a drawing run that finished), live status in the panel,
  and the free whole-comic review with its own screen.

## Known follow-ups

- Both earlier follow-ups (chained runs closing questions, and the "drawn" alert) are fixed in the money release.
- Studio Originals drawn before 2026-11-23 and older Director artwork still sit in the public bucket; moving them to
  private storage is an operator step with no tooling yet.
- Referral rewards are announced as "coming soon" and wait on the owner's choice of reward.
- On the shortest phones (320 x 568), the conversation still gets under half the screen while notes are queued or the
  connection banner shows (38 % and 34 %); the composer work in the customization releases takes this up.
- Release 3: ten of the Studio Original look crops are worth a second look by eye before the looks are promoted (Harbor
  pages 4 and 14, Table Nine page 4, Orchard page 5, Margin page 20, Glass Hills pages 4 and 17, Fox page 6, Hat Shop
  page 13, Night Atlas page 8). (The reader's End card strings no longer need a
  native speaker's review: since #341 every reader's controls are English.)
- Release 3: the same-hand style test (`server/scripts/styleEval.ts`) is written and has never been run; running it is
  the owner's paid step.
- Read, languages and coming back: the Table read's voice model has been tested only against a stand-in provider (no
  paid calls were made), so the first real run is the owner's; recordings are stored as WAV for now, which is larger
  than a compressed format would be.

## Rules every release keeps

- Sign-up is open with a verified email or Google (since #307). Auth and account rules change only in a release that
  is about them.
- Shared and public links are read-only (readers may download). Public pages show only published comics within PG-13.
- People on DreamStream's allowance never see dollars or cents. No colour sits on or beside a price or a control that
  spends. Paid steps wait for Approve, except small steps a person asks for directly, which say their cost.
- The backend container must be able to sleep: nothing calls `/api` on a timer.
- No groundwork-only work: every package is visible or used on the day it ships.
- Secrets never go in the repository, logs or the browser; people's data never goes in the repository, tests or docs.

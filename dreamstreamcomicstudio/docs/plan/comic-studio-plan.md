# Comic Studio: working plan

This is the living plan for Comic Studio's current programme of work. It is updated with every release that ships to
production (`Dreamstrream-v1`), so a new session can pick the work up from here. The repository is public: this page
holds no keys, no security details and no one's personal data.

Last updated: 2026-12-17, with the Studio Originals' artwork fix, after the iPhone and iPad experience plan shipped.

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
| #343 | Accounts for the App Store: Delete my account (typed confirmation, signed out and hidden at once, a 30-day grace that signing in cancels, removed after it ends) and Sign in with Apple on the web and for the iPhone app, each hidden until its SQL and keys are in. SQL waiting to be applied, in order: `server/sql/apple_login.sql` (before the Apple keys), then `server/sql/account_deletion.sql`. |
| #345 | The iPhone and iPad experience plan (`docs/ios/EXPERIENCE.md`, docs only): the bar every screen meets, the navigation map, sign-in with Apple, Google and email, every journey's states, the native reader, the embedded studio and its bridge, payments, accessibility, the App Review checklist, and the web packages IOS-2 to IOS-12. |
| #347 | Studio Originals' artwork back: no cleanup deletes files that a published edition (live or withdrawn) still uses, and a cleanup that cannot read that list stops instead of guessing; the "Publish Studio Originals" run restored all nine books' missing files from the copies kept in this repo, with no edition, card or link changed. |
| #348 | Customization release 5, direct it with pictures: free effects and sound words on any drawn page; one Panel sheet that directs any panel with picture tiles for the camera, light and mood, each person and quick fixes; Redraw your changes, which redraws only what changed after Approve and shows a before and after with Undo; the Director takes the same asks from a sentence, and when asked looks at a drawn page and says plainly what it noticed. |
| #349 | The web side of the iPhone app: the Studio bridge (the phone's own photo picker, microphone, haptics and share sheet, and signing in from the app's own sign-in), a verification page for the app's email sign-in, fold-to-turn in the embedded reader, and Continue with Google on the app's own sign-in screen through a secure browser sheet, with Google hidden inside the app's web view and the web's own sign-in unchanged. |
| #350 | Customization release 7, publishing and editions: a designed cover and link card before the first share; a comic becomes issue 1 of a series and the next issue starts free with the same cast and look; collections (a magazine, an anthology, a treasury, a zine, a family shelf); Print and keep (a print-shop PDF, a fold-and-staple booklet, keepsake cards) and an Extras section; and a comic scheduled to come out later with a teaser on its link. Scheduling's SQL (`server/sql/comic_release_schedule.sql`) was applied to production on 2026-12-18. |
| #351 | Customization release 6, point, sketch and pose: Point & say (up to three numbered pins on the art, words or a doodle, and a send button that says where the words go); Pose the figure, a 13-joint stick figure whose pose words steer the next redraw; Layout mode's Draw it, which turns rough boxes into frames; Studio feel, one motion and one short vibration for each small moment with a Haptics switch in Preferences; and a character inspector that pages through the whole cast. Pose guide pictures stay behind `COMIC_DRAW_GUIDES`. No SQL. |

## In this release (Customization release 8: Studio reach)

The last planned release of the customization programme. **Keep talking while it works**: every creator, not only
admins, can talk while the Director works; a note goes to **Up next** (or **Add to this** joins the running step), never
cancels a paid step, waits while the device is offline, and each removal has Undo; the conflict card asks **Keep mine**
or **Use the Director's**. **The Director Dock**: on a phone's Board a 52 px dock above the tab bar shows one live line
(the chat's own live line, "Waiting for your OK" with no price or Approve, or the Director's last sentence without any
money words) and opens Ask the Director at a new half height, which every sheet now uses. **A first-comic coach**: one
plain sentence for where a first comic stands with Skip, four one-time tips that follow the account, and a Studio guide
sheet inside the comic; never in a young or simple voice (`COMIC_COACH`). **Outages without polling**: Check now on the
outage card, and Wait and retry kept by the server, tried once on the next ordinary request after one health read with
every price and approval check still in place; the app has no timer that calls the server. **Chat and Comic Studio
together**: Chat can say where a comic stands from an owner-only status, **Make this a comic** fills in New comic,
**From a chat** brings a chat into the studio, and **For my next comics** remembers a look and a format (never for young
creators). No SQL.

## Building now

- **The iPhone app's web side, IOS-2**: the bridge's second version (`dsStudio.back`, `nav.state` and `nav.leave`, so
  the app's own Back and navigation follow the studio) and a signed-out My comics that keeps local drafts.

Next for the iPhone app, from `docs/ios/EXPERIENCE.md` § 11: My comics cards and the owner's reading list (IOS-3),
Report and Block (IOS-4), App Store readiness (IOS-6) and a grown-up's permission for young creators (IOS-12), then push
notifications (IOS-5).

## Next

Releases 1 to 7 have shipped and 8 ships in this release. The earlier Wave 2 items (the
agent and Approve; the Director sees and finishes; finish and feel) are placed inside these releases.

5. **Direct it with pictures.** A Panel sheet to change a panel by pointing at it, sound words and effects by tap or by
   asking, and the Director looks at the art when asked.
6. **Point, sketch and pose.** One motion and haptics grammar, then sketching over a panel and posing figures to guide
   a redraw.
7. **Publishing and editions.** Series and collections, issue and set covers with lettered titles, magazine-style
   editions, a keepsake print edition (handmade books included), and scheduled releases.
8. **Studio reach.** Talking to the Director while it works, a Director dock in the thumb zone on phones, a first-comic
   coach, waiting out a model outage without polling, and Chat and Comic Studio as one. (Picking a running turn back up
   after a reload shipped in "Read, languages and coming back".)

**After the customization releases**

- Pages: a "Your book" plan card with a shape picker for each page, and a better board.
- Components that chain: each page card's footer always shows the next step; balloon and panel actions one tap away;
  a calmer editor.
- Models: clearer model choice in Settings and a smaller picker in Chat; new comics start on Nano Banana 2.1.
- Motion: real covers loaded when needed, a hero that plays once with Replay, muted clips with Pause, one pricing
  strip, more hover and info tips.
- Thinking: one live line while working, then two or three sentences of what was done and why, with detail on tap.
- Comic Studio alerts (a reply, a question, a plan waiting, a drawing run that finished), live status in the panel,
  and the free whole-comic review with its own screen.

## Known follow-ups

- Both earlier follow-ups (chained runs closing questions, and the "drawn" alert) are fixed in the money release.
- Studio Originals drawn before 2026-11-23 and older Director artwork still sit in the public bucket; moving them to
  private storage is an operator step with no tooling yet.
- Referral rewards are announced as "coming soon" and wait on the owner's choice of reward.
- The Pages tab's "Approve & render all" and the chat's plan card still show beside a plan of work that is waiting or
  running (since release 1); Read the plan already holds back there, and the other two follow in a reviewed change.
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

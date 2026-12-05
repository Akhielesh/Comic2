# Comic Studio: working plan

This is the living plan for Comic Studio's current programme of work. It is updated with every release that ships to
production (`Dreamstrream-v1`), so a new session can pick the work up from here. The repository is public: this page
holds no keys, no security details and no one's personal data.

Last updated: 2026-12-05, with release 1 of the customization programme: a Director that talks your way, asks less,
carries a whole plan of work after one Approve, shows the true price on every button, and leaves a receipt with an Undo
for every change.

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

## In this release (customization release 1: a Director that talks your way and asks less)

| Package | What the person sees |
| --- | --- |
| Plan of work | Work of two or more steps comes as one "Plan of work" card listing every step with "Free" or its price (a share of usage on DreamStream's allowance, never dollars), optional "Show me first" checkpoints, and one Approve. The server then runs the steps one after another without polling and never spends past the approved ceiling; a grown plan or a moved price stops the run and offers the rest on a fresh card; Stop, the budget cap or a failure pause it with Resume and End plan. On the allowance, Settings no longer offers "Never ask". |
| Honest prices | Every button that spends sends the price it shows; a stale price starts nothing and opens Approve at the true price. "Draft it for me" and "Draft page plan" say what planning uses. Provider activity and Images read only when asked. |
| The Director talks your way | Four voices (young, simple, balanced, detailed), worked out on every turn from the comic, Preferences, the account and how the person writes; a stated young age holds the turn at PG and nothing is stored as an age. Replies fold the rest behind More; next-step chips are capped by voice and never sit under an open question. "How the Director talks" in Preferences and "How I talk" in the studio menu. |
| Asks less, asks well | When it can choose sensibly, the Director picks, says so in one clause and shows a "Picked for you" card of picture tiles that change the choice free, with Undo. Real questions show what each option means, at most one "Recommended" (in words), and "You decide" except where only the creator can answer. Young and simple creators get only the must-ask questions and three short options. |
| Work receipts | Under every reply that changed the comic, one quiet row ("Changed 4 things · Details") lists each change in plain words with its own Undo and Redo, then the turn's steps. Drawings never get a money Undo; a redraw offers "Keep the previous version" free. |
| Studio and My comics | Below a 900 px split the project panel opens over the studio so the conversation keeps its room; the phone header keeps the comic's name readable and moves the wallet and Share into ⋯; Escape in the title restores the old name; My comics sizes its search and cards to the page. |

No SQL.

## Building now

**Customization release 2: make my comic in two taps** builds next, from production once release 1 merges.

## Next

The customization programme ships as eight releases, in this order, each one built from production after the one before
it merges; release 1 is in this release. Editions needs only releases 1 to 4, so it may build alongside 5 and 6. The
earlier Wave 2 items (the agent and Approve; the Director sees and finishes; finish and feel) are placed inside these
releases.

2. **Make my comic in two taps.** A young maker's comic starts from a sentence or a drawing, picks a 4, 6 or 8 page
   book, and gets a free storyboard read-through before anything is drawn. Read to me: free narration on the device in
   every reader. A premiere when a book is finished, with the next steps. Young makers share with a family link by
   default.
3. **Your drawings lead.** Uploaded drawings are read for their style, and "Exactly like mine" holds the comic to it,
   pausing after page 1 if the style missed. A drawing tray, figures from your drawings, looks from your own earlier
   comics, and Studio Original looks as a starting point.
4. **Originals-grade layouts.** Fixing one panel without redrawing the page. Page designs like the Studio Originals
   (splashes, insets, wide and tall frames), chosen per page so no two pages in a row look the same; a Picture book
   design for young makers. Existing comics keep their layout.
5. **Direct it with pictures.** A Panel sheet to change a panel by pointing at it, sound words and effects by tap or by
   asking, and the Director looks at the art when asked.
6. **Point, sketch and pose.** One motion and haptics grammar, then sketching over a panel and posing figures to guide
   a redraw.
7. **Publishing and editions.** Series and collections, issue and set covers with lettered titles, magazine-style
   editions, a keepsake print edition (handmade books included), and scheduled releases.
8. **Studio reach.** Talking to the Director while it works, picking a running turn back up after a reload or a
   crash, a Director dock in the thumb zone on phones, a first-comic coach, and Chat and Comic Studio as one.

**After the customization releases**

- Pages: a "Your book" plan card with a shape picker for each page, and a better board.
- Components that chain: each page card's footer always shows the next step; balloon and panel actions one tap away;
  a calmer editor.
- Models: clearer model choice in Settings and a smaller picker in Chat; new comics start on Nano Banana 2.1.
- Motion: real covers loaded when needed, a hero that plays once with Replay, muted clips with Pause, one pricing
  strip, more hover and info tips.
- Thinking: one live line while working, then two or three sentences of what was done and why, with detail on tap.
- Typing help: fixes after a pause, "fixed N words · Undo", free and with no AI call; on by default on desktop.
- Comic Studio alerts (a reply, a question, a plan waiting, a drawing run that finished), live status in the panel,
  and the free whole-comic review with its own screen.

## Known follow-ups

- Both earlier follow-ups (chained runs closing questions, and the "drawn" alert) are fixed in the money release.
- Studio Originals drawn before 2026-11-23 and older Director artwork still sit in the public bucket; moving them to
  private storage is an operator step with no tooling yet.
- Referral rewards are announced as "coming soon" and wait on the owner's choice of reward.
- On the shortest phones (320 x 568), the conversation still gets under half the screen while notes are queued or the
  connection banner shows (38 % and 34 %); the composer work in the customization releases takes this up.

## Rules every release keeps

- Sign-up is open with a verified email or Google (since #307). Auth and account rules change only in a release that
  is about them.
- Shared and public links are read-only (readers may download). Public pages show only published comics within PG-13.
- People on DreamStream's allowance never see dollars or cents. No colour sits on or beside a price or a control that
  spends. Paid steps wait for Approve, except small steps a person asks for directly, which say their cost.
- The backend container must be able to sleep: nothing calls `/api` on a timer.
- No groundwork-only work: every package is visible or used on the day it ships.
- Secrets never go in the repository, logs or the browser; people's data never goes in the repository, tests or docs.

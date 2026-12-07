# Comic Studio: working plan

This is the living plan for Comic Studio's current programme of work. It is updated with every release that ships to
production (`Dreamstrream-v1`), so a new session can pick the work up from here. The repository is public: this page
holds no keys, no security details and no one's personal data.

Last updated: 2026-12-07, with release 3 of the customization programme: your own drawings lead the look of your
comic, the studio learns your style once and shows what it learned, every page is checked for the same hand, pictures
you already have become looks for free, and the Studio Originals' looks can start or mix into a comic.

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

## In this release (customization release 3: your drawings lead)

| Package | What the person sees |
| --- | --- |
| Your drawings lead | A person's drawings can become the look of their comic: from the message box's offer, by saying "like my drawings", from a drawing sent with no purpose, or with "Draw like these" on the new Your drawings tile. Up to three drawings go with every page, sheet, cover and edit, on every model, and nothing replaces them unless the person asks. "Exactly like mine" or "Inspired by them", star, hide and remove are free, with Undo. Measuring the drawings is free; the extra pictures sit on the plan's existing line. A kill switch can turn it all off. |
| What I learned from your drawings | One small paid read turns the drawings into words: a row of the one Approve for a new comic, or a direct ask that states its cost; reading the same drawings again is free. The Look card shows the look's name, its colours and one row per trait, each corrected with taps, free, with Undo. Words describe the marks, never the maker. Young creators get a kids' card. New comic now holds 8 drawings (the Simple start keeps 6). |
| Same hand on every page | Each saved page is measured for free and says "Same hand" or "Drifting", with what moved. A run draws page 1 first and pauses the rest only on a measured miss in "Exactly like mine"; Keep going needs no second Approve, and nothing is redrawn on its own ("Redraw closer" states its cost). Figures in the drawings join the cast exactly as drawn, free. |
| Use what's already yours | "Use a look from…" opens the person's own comics and images: any picture becomes the look, a character or a place, free, with Undo, and the Director can find one when asked. When a rule keeps a picture out (another member's comic, a rating above this comic, a photo as a style, a web link), one sentence says why and the closest looks are offered. |
| Studio Originals as looks | Each of the nine published Studio Originals carries its real look (settings, props and textures from its own pages, never faces, figures or lettering). Signed-in readers get "Start a comic like this" and "Use this look" on the Library card and at the end of the reader; "Mix with my drawings" tags each trait with its source. Shared and public readers stay read-only. Six presets with sample art gain "Use this look" for admins first. |

No SQL.

## Building now

**Customization release 4: Originals-grade layouts** builds next, from production once release 3 merges.

## Next

The customization programme ships as eight releases, in this order, each one built from production after the one before
it merges; releases 1 and 2 have shipped and release 3 is in this release. Editions needs only releases 1 to 4, so it
may build alongside 5 and 6. The earlier Wave 2 items (the agent and Approve; the Director sees and finishes; finish and
feel) are placed inside these releases.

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
  page 13, Night Atlas page 8), and the reader's End card strings in 19 languages want a native speaker's review.
- Release 3: the same-hand style test (`server/scripts/styleEval.ts`) is written and has never been run; running it is
  the owner's paid step.

## Rules every release keeps

- Sign-up is open with a verified email or Google (since #307). Auth and account rules change only in a release that
  is about them.
- Shared and public links are read-only (readers may download). Public pages show only published comics within PG-13.
- People on DreamStream's allowance never see dollars or cents. No colour sits on or beside a price or a control that
  spends. Paid steps wait for Approve, except small steps a person asks for directly, which say their cost.
- The backend container must be able to sleep: nothing calls `/api` on a timer.
- No groundwork-only work: every package is visible or used on the day it ships.
- Secrets never go in the repository, logs or the browser; people's data never goes in the repository, tests or docs.

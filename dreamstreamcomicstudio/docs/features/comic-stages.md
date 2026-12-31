# Comic stages (Comic Studio)

**Status:** shipped. The studio shows it as a stage strip, as a stage map (from the strip, SH-C2);
the side panel's comics (`comic-navigation.md`) and My comics' cards and Continue
card (`my-comics.md`) read it from the saved summary.

**What it is for.** Every comic says where it stands, in one of five stages, how far along that stage is, and the one
next step: "Drawing · 6 of 12 pages drawn · Next: draw the rest". The studio shows it as a stage strip (under the
header from 768 px, at the top of the board on a phone); lists read it from a small summary saved with the comic, so
they never load a full comic to say it.

## 1. The stages and their order

**On the screen they read Story, Look, Pages, Draw, Publish.** Style and Plan below are the names the code and the saved
summary keep (the iPhone app reads them), never words a person sees.

**Story → Style → Plan → Draw → Publish.** The look comes before the plan because that is the real flow:

- the Director's rule is "idea → style → plan_pages → pages → cover" (`server/src/comic/director.ts`, rule 4);
- "Draft it for me" sets the look before it plans (`server/src/comic/directorDraft.ts`).

Each stage has its own done flag, and **the current stage is the first one not done**. So a hands-on comic that planned
its pages before choosing a look reads "Style", with Plan already ticked. No stage is ever claimed early.

## 2. Boundaries (`shared/comic/stage.ts`, from real doc fields)

| Stage | Done when |
| --- | --- |
| Story | a premise, logline or pasted script (trimmed), or any page exists. A title alone is not a story. |
| Style | `style.spec` is set (the test drawing itself uses: `jobs.ts` `ensureStyle`), or any page holds a picture. A name, refs or undrawn options are not a look. Drawn looks waiting to be compared (a live look choice, `attention.ts` "style", over a drafted spec: `propose_styles` after `set_style`) mean the look is being chosen again, so Style is not done until one is picked or the choice is moved past; once a page is drawn the look it was drawn in stands. |
| Plan | pages exist, every page is planned (panels, or a picture), and the plan is approved (`planStatus: 'approved'`) or drawing began. An older doc normalised to `'draft'` that already has pictures counts. |
| Draw | every page has a picture the owner can be served (below). |
| Publish | `publication.status === 'live'`. A publication paused by moderation (`'suspended'`) is not published. |

**A drawn page** uses the progress card's rule, `progressState` in `shared/comic/renderOutcome.ts`:

- a picture the content check withheld never counts;
- a reused picture counts (the owner can be served it);
- an out-of-date (stale) picture counts (it is a picture; the Pages tab still flags it);
- a redraw or edit in flight, or a redraw that failed, keeps the earlier picture on the page, so it still counts. A
  first draw in flight or a failed first draw does not.

**The count the words show** is pages with a picture (`drawn`): a changed page has a picture, so it is a drawn page. What
is left to do to those pages follows it: "· 1 changed" (`outOfDate`: the page changed after it was drawn), "· 3 redrawing"
(`redrawing`: queued or drawing over a picture the owner can be served) and "· 1 redraw failed" (`redrawFailed`: the
earlier picture still stands). "All 12 pages drawn" is said only when nothing is left to do. So a book whose twelve pages
all changed reads "Pages changed · 12 pages drawn · 12 changed", never "0 of 12 pages drawn", and one with redraws under
way reads "Drawing · 12 pages drawn · 3 redrawing · 1 redraw failed".

**One count everywhere.** The strip, the phone's header and Board tab, the board's own Pages tab, the reader ("12 pages
drawn · 1 changed") and the Share sheet ("3 pages have no picture yet.") all count the same pages, and
`ComicReaderView.drawn.test.tsx` holds the reader to the strip's number. The tabs show it only while it says something
nothing else does: pages are missing and none is being drawn (a run is counted once, beside Stop). No count ever includes a
picture the content check withheld.

## 3. Progress and the next step

| Stage | Status word | Progress | Next step (place) |
| --- | --- | --- | --- |
| Story | Story | No story yet (true whatever else is done: a look picked first, a cast) | Tell the Director your idea (composer) |
| Style | Look | Not chosen yet · N looks to compare | Choose a look · Pick a look (Look tab) |
| Plan | Pages | No pages planned yet · P of N pages planned · N pages planned | Plan the pages · Plan the rest · Review the plan (Pages tab) |
| Draw | Drawing | D of N pages drawn (· K changed · R redrawing · F redraw failed) | Watch the pages draw · Review N withheld pages · Review N failed pages · Review N failed redraws · Draw the pages · Draw the rest (Pages tab) |
| Publish, a redraw running | Drawing | N pages drawn · R redrawing (· K changed · F redraw failed) | Watch the pages draw (Pages tab) |
| Publish, pages changed | Pages changed | N pages drawn · K changed | Redraw the changed pages, or the changed page when it is one (Pages tab) |
| Publish, only the cover left | Cover left | All N pages drawn | Make the cover (Pages tab) |
| Publish | Ready to publish | All N pages drawn (or N pages drawn · F redraw failed) | Read and publish (Read tab), or Review N failed redraws after one failed (Pages tab) |
| Publish, paused | Publishing paused | N pages drawn, with what is left to do to them | See why it is paused (Share sheet, which shows the reason; sharing is off while paused) |
| (all done) | Published | as above | Read your comic (Read tab) · Publish your changes (Share sheet, like the Director's "Update the published version" chip) |

**Before publishing, what is left is said in the order it is done**: a run that is drawing, the changed pages, the cover,
and only then "Ready to publish". The changed pages come before the cover, so the book is whole before anything is made on
top of it. `pagesChanged` and `coverNext` (`shared/comic/stage.ts`) are the one test for each, and both are words and a
place only: **the stored next step stays `publish`**, so a list, an older browser and the iPhone app, which knows the keys
it was built with, read the same summary as before. The word holds even while something else waits for the person: a book
with a changed page, or with a redraw running, never says "Ready to publish". A page redrawn after publishing is not
this: that book stays "Published" and offers "Publish your changes".

**Looks waiting to be picked put the person at Look**, even over a set look or a drawn page. The stage in the view is Look,
its tick is open and its count is the looks ("Look · 2 looks to compare · Next: pick a look"), so nothing on the screen
says the look is done while the step asks for the pick. This too is read in `stageView`; the stored facts do not move.

What waits on the person comes before the stage's own step, at any stage, without moving the stage (the exceptions are a
look to pick, just above, and a look choice, which reopens Style, §2), in this order:

1. an open approval: "Check the price" (the approval card in the conversation), or the book on offer: "See your book"
   (its card; "Pick a look" while drawn looks wait to be compared, since the card waits for them too). While the pages
   are being written, in the open studio, the book on offer gives way to 2;
2. the Director planning a draft: "Follow the Director", progress "The Director is planning" (the draft's control in the
   conversation). It is never "Pick a look" then: picking a look while the writer runs changes the style the plan is
   written for, and the draft throws that plan away (`directorDraft.ts` `assertPlanUnchanged`);
3. an interrupted Director draft **with no pages yet**: "Resume the draft" (the draft's control, whose sheet offers the
   retry). Once a draft has pages (stopped during the book offer, "Your page plan changed", a restart) there is nothing
   to resume: the stage's own step leads ("Review the plan", the drawing steps, publishing). A handmade book's draft is
   its storyboard, which is made on the Book bench (Drafting mode only opens the bench for it), so the bench's own step
   leads instead ("Make the storyboard");
4. the rest of `needsYouOf` (`shared/comic/attention.ts`, the same function the summary's `attention` and the side
   panel's "Needs you" come from): a question from the Director (an open options card, a conflict, an unanswered
   "Draft the whole comic for you?" offer, a publish confirm, a model-outage choice): "Answer the Director" (the message
   box, under the question); the page plan waiting for its OK:
   "Review the plan" (Pages tab); a look to pick: "Pick a look" with drawn looks, "Choose a look" for a suggestion of
   free presets (Look tab). So the strip, "This comic" in the side panel, its Your comics row and My comics' card name
   one step: a drafted look with two looks drawn to compare reads "Look · 2 looks to compare · Next: pick a look"
   everywhere, never "Next: plan the pages" beside a panel row that says "Choose a look".

The comic's one offer (the Book card, `docs/features/simple-creation.md` § One offer) is an approval too: it reads "See
your book" right after an open price. It counts only while something is left to draw (`bookOfferStands`,
`shared/comic/finish.ts`): an offer nobody answered on a comic whose pages were all drawn another way never holds the
strip, Needs you or the finish. Between "Answer the Director" and the page plan come two more steps:
- **A drawing run stopped for credit** (`top_up`), in the stop's payer's words (`creditStepLabel`; the payer rides on the
  stage facts as `payer`, read from the live credit card): "Top up or switch key" only on an own key, "See how to keep
  drawing" on DreamStream's allowance (and in lists, which do not know a stated age), "Ask a grown-up for more" for a
  young creator in the studio (`StageOptions.young`, never stored).
- **A paused plan of work** (`resume_work_plan`): "Resume your comic", place `approval` (the paused card, with
  Resume and End plan). It is not Needs you in lists (`attention.ts`: the person paused it, or a restart did, and
  nothing is asked of them), but the studio's step goes to its card, never to a tab whose Draw would spend outside it.

While a plan of work runs with its pages still to come, the Draw step is "Watch the pages draw": the run starts them.

A redraw running or failed leads in Draw and in Publish too (after the waits): "Watch the pages draw" while any page
draws or redraws, then withheld pages, then "Review N failed pages" / "Review N failed redraws". A book never reads
"Next: read and publish" while its pages are being drawn again, nor while a page changed after it was drawn.

**A handmade book** ([`handmade-books.md`](handmade-books.md)) is made on its Book bench, so until every page is drawn
its own step (after the waits and the drawing steps above) is the bench's step, in the bench's words, and opens the
bench (place `bench`: the strip, the stage map, the side panel and My comics, whose link carries `task=bench`, all call
`openHandmadeBench()`, and the bench opens on that same step, `shared/comic/handmade/step.ts benchStepOf`):

| Bench step | Next step | Progress (Story or Style) |
| --- | --- | --- |
| Photos, none yet | Add the book's pages | No photos yet |
| Photos sent, or reading (or stopped) | Read the book | Not read yet |
| Check | Check the words | Words to check |
| Cast & look | See the cast and look | Words checked |
| Storyboard | Make the storyboard · Review the storyboard (made) | the Plan stage's own words |
| Draw | Draw page 1 first · Draw the rest (page 1 drawn) | the Draw stage's own words |

Its storyboard waiting is `needsYouOf`'s page plan (a live `handmade_plan` card, until its drawing is offered), so it
counts as Needs you everywhere and reads "Review the storyboard" on the bench, never "Review the plan" on the Pages tab
(whose "Approve and draw all" is not how a handmade book draws). Never "Tell the Director your idea": its story is the
child's own words. The chat's offer of the storyboard ("Make the storyboard from your book?") is a question only while
the storyboard can be made (`shared/comic/handmade/planBlock.ts storyboardBlock`, the rule the server's claim reads):
once the words changed after Confirm, or none are left, its card offers nothing and the bench's step leads.

"Publish your changes" follows `publicationBehind` (exported from `shared/comic/stage.ts`, and the same function the
server's "Update the published version" chip uses in `jobs.ts`): a page or the cover drawn after the last publish. In
the studio the owner's publication view (`studio.publication.behind`, which also compares lettering, text, languages
and rating) adds to it when it is loaded, so the strip never says "Read your comic" while the Share button says
"changes not published". Lists have no such view and keep the render rule. A release look changed after publishing (a
kicker, a badge or the link card's design; PUB-1, `features/publishing-releases.md`) counts through that view's content
fingerprint: the strip offers "Publish your changes", and readers see the new look after Update.

**The next step only navigates.** It carries no action, so it never starts anything that spends, and it never shows a
price. "Answer the Director" opens the message box; the question's own card, just above it, holds the choices.

## 4. The saved summary (lists without full docs)

`summarizeComicWork` (`shared/comic/workspaceActivity.ts`) runs on every save (`server/src/comic/store.ts`
`storedOwnerDoc`) and now carries `stage: StageFacts`: the current stage, the done stages, page counts (pages, planned,
drawn, current, outOfDate, drawing, withheld, failed, redrawing, redrawFailed), drawn looks, whether the publication is
paused, and the next-step key. Counts and keys only: no title, text, prompts,
prices, models or paths. It stays private: `sanitizePublicDoc` strips `workspaceActivity`, and the summary keeps
`v: 1` (the field is optional, so older readers ignore it).

- `readStageFacts(value)` validates stored JSON strictly: known stage and step keys, safe integer counts, counts within
  the page count (current, out-of-date, redrawing and redraw-failed pages within the drawn ones), the current stage
  being the first one not done, done flags the counts agree with (Draw done only when every page is drawn; a live
  publication is never paused), and a next step that fits (a wait from any stage; a stage's own step from its stage;
  "watch the pages draw" and "review failed" in Publish only with a redraw running or failed; never "publish" while
  paused; "resume the draft" only with no pages). `redrawing` and `redrawFailed` came later: a summary without them
  reads them as 0. Anything else is `null`.
- **Filled on first open.** A comic saved before stages carries a summary without one, so the lists say "Open to see".
  The first time such a comic is opened, the server's load (`server/src/comic/store.ts` `fillListing`) writes the
  summary into its stored doc once, at the revision just read (`rev` must still match, so a newer save is never
  touched) and without `updated_at` (opening a comic never moves it up the lists). Best effort and once per comic and
  revision in a process; a failure is logged and the next save fills it as before. The listing trigger copies it on.
- `stageSummaryOf(value)` gives a list its line: "Drawing · 6 of 12 pages drawn", or **"Open to see"**
  (`STAGE_UNKNOWN`) for a comic saved before stages or with an unreadable stage. Lists never guess a stage.
- `stageView(readStageFacts(saved))` equals `comicStage(doc)` for the doc it was saved from (tested), so a list and the
  studio always say the same words.
- `services/comicWorkspaceActivity.ts` keeps a stored stage only when it validates. The side panel's Your comics (which
  took in the old AI activity feed, SH-C1) shows it on every row: the five marks, and the words on "In progress" and
  Recent rows ("Drawing · 6 of 12 pages drawn"); a comic saved before stages keeps "Last reported in progress" in
  progress and "Open to see" elsewhere.

No SQL for the summary itself: it lives in the existing `comic_docs.doc` jsonb, which the side panel's Your comics reads
with the existing `activity:doc->workspaceActivity` selector. My comics, which reads every comic of the account at once, reads
the same summary from `comic_docs.listing` instead, a small copy a trigger keeps in step with `doc`
(`server/sql/comic_docs_listing.sql`, `docs/features/my-comics.md` §1), so its read never opens a doc.

## 5. The studio strip (`components/comicstudio/stage/StageStrip.tsx`)

- Mounted by `ComicStudioShell`. From 768 px (and on any split or foldable) it is a row
  under the header and its banners, before the workspace. **On a phone** it is the first thing in the board's scrolling
  panel (`BoardPane` `lead`; not in Read, where the reader owns the scroll), so it adds no fixed chrome: the
  conversation keeps its room (its activity line already reports drawing), and the row scrolls away with the work.
- **A phone's next step is under the comic's name**, in the chat as on the board: "Next: pick a look", a button of its own
  in the header's second line (`comic-studio.md` § Phone header). It adds no row, and a tap goes where the strip's own
  button goes. On the tab it names already, the tap takes the board back to its top, so it is never silent.
  The line is short enough to be read whole at 360 px (`stageMarks.tsx` `phoneStep`): a long step has shorter words
  there ("Next: your idea", "Next: redraw pages", "Next: read it"), the same step and the same place.
- **While pages draw there is nothing to do but watch**, so the word is "Drawing" and there is no next step: with the chat on
  screen the strip says only that (the run's own line, beside Stop, has the count and the time), and with the chat hidden
  it adds the count. Everywhere there is no "Next: watch the pages draw"; the compact row is one button that opens the
  Pages tab, and the phone's header says "Drawing your pages" (a tap opens the Pages tab too).
- **The word is not said twice.** From 768 px the current stage is already the heavier name in the row, so a word that is
  only that name ("Look", "Pages", "Story") is left out of the status beside it: "2 looks to compare", not "Look · 2 looks
  to compare". Words that say more ("Drawing", "Pages changed", "Cover left", "Ready to publish") stay, and the compact
  row, where the names are marks, always says its word.
- **While the pages are being written** (the studio's live word, `StageOptions.planning`) nothing waits for a yes: strip
  and header read "Writing your pages", the dock shows the live line, and an open price still comes first. While looks are
  out to compare, a book on offer waits for them, and the step is "Pick a look".
- **On a phone the Board tab** carries the count only while pages are missing and none is being drawn ("7/12"); while pages
  draw, its icon pulses instead, and a whole book shows neither.
- It is the studio's one status row. **One place to say yes:** with the chat on screen, the card in the chat holds the
  price and the Approve, and the strip only points at it: "Waiting for your yes in the chat" (an open approval or a plan
  of work; a tap brings the card into view). The board beside the chat does not repeat it either. With the chat hidden,
  an open approval stands in the strip where it is one row (from 768 px, not on a dual-screen fold), in place of the
  status and the next step (the board's own `GateBanner`, so its price, its budget warning and its double-approve guards
  are the same); on a phone's board, and in a compact strip, it is the board's own line above the pages. From 1280 px the
  Pages tab puts its tools in the strip too. The first page then starts
  at most 112 px from the top at 1440 x 900 (`tests/e2e/studio.layout.spec.ts`).
- One next step in that row. The Pages tab's draw-all stands for a step that is worked on that tab, and "Next: …" steps
  aside for it. A step worked anywhere else (the Book card, a question, a top-up) always shows, with the draw-all quiet
  beside it; while an approval or the comic's offer is open, or the Director is planning, there is no draw-all or "Approve
  plan only" in the row at all. Without the row (a phone, a tablet) the Pages tab says "Your Book card has the price.
  Approve it in the chat." in place of its draw-all, with "See your book" beside it.
- A `nav` named "Comic stages" with an ordered list of five buttons. Ink only: the current stage is the heavier ink
  (`aria-current="step"`), a done stage gets a check (its name ends ", done"), the rest are muted. No hue, spark, wash
  or price.
- Each stage opens where it is worked: Story → Story tab, Style → Look tab, Plan and Draw → Pages tab, Publish → Read
  tab (the board is revealed on phones and in Chat-only splits). The "Next: …" button opens its place: a board tab, the
  composer (focused), the Share sheet, or a step waiting in the conversation. That last one works wherever the chat
  already shows (a desktop split too): the conversation (`ConversationPane` `revealApiRef`) scrolls the newest open
  approval card into view and focuses the card itself, never its Approve, or goes to the latest message and focuses the
  draft's own control. Its description says where ("Opens the Pages tab", "Shows the approval in the conversation").
- Keyboard: native buttons in reading order; ArrowLeft, ArrowRight, Home and End move along the steps. A screen
  reader hears a polite note when the stage changes, never on each page drawn (the run's own card covers those).
- Layout, one row high:
  - from 768 px: the five named stages, then the status and the "Next: …" button, then the Stage map button (§5a);
  - below 768 px (a narrow split, the first screen of a book-posture foldable, and the phone's board): one 44 px row
    with 16 px gutters. A stage button shows the five stages as marks (a check when done, a filled ink dot for the
    current one, a ring for the rest; named "Stages: Draw, 3 of 5 done", tooltip "Stage map") and is the row's one way
    into the stages: it opens the stage map (§5a; a bottom sheet on phones), where every stage has its name, what is
    left in it and a way there. Choosing one, or Escape, closes it and returns focus to the marks. Next to it, the
    status is one button: its first line is "Drawing · 6 of 12 pages drawn", its second "Next: draw the rest" (one line,
    with no second, while pages draw). (The
    row of five named stages that the marks used to open, and the separate map button beside them, are gone: two
    controls showing the same five stages in one 44 px row was one too many.)
  - The marks are SVG drawn in the text colour (`currentColor`), never a background fill, so the current stage keeps
    its dot in forced colours (Windows high contrast).
  - Coarse pointers get 44 px targets. It hides while the on-screen keyboard is up (`html.kb-open`), like the tab bar.
    On phones the board's tabs live in a drawer, so the strip is also a quick way between Story, Style, Pages and Read.
- The side panel does not say the stage again: beside the strip its section for the comic (`panel/ComicSection.tsx`,
  `comic-navigation.md`) is Ask the Director and the comic's parts tree.
- The stage map (§5a) is one control away in both layouts: a **Stage map** button ends the one-row strip (44 px on
  touch); in the compact row the marks open it.

## 5a. The stage map (`stage/StageMap.tsx`, words in `stage/stageMapModel.ts`, SH-C2)

The five stages on one small map, from the same facts as the strip, so it never says something the strip does not.

| Part of a row | What it says |
| --- | --- |
| The mark | a check when done, a filled dot for the current stage, a ring for the rest, joined by one hairline (SVG in the text colour, so forced colours keep it) |
| The name and state | "Draw · Now": Done, Now, Next (the first stage after the current one that is not done), Later; a published comic's last stage reads "Published" |
| What is left | Story "No story yet"; Look "No look chosen yet", "3 looks to compare"; Pages "No pages planned yet", "4 pages to plan", "The plan is ready to review"; Draw "5 pages to draw · 2 drawing now · 1 withheld · 1 failed · 1 changed · 1 redrawing", "Nothing to draw yet", and when done "1 page changed", "3 redrawing · 1 redraw failed" (never "Nothing left" while a drawn page is not current); Publish says what it waits for: "Publish once the pages are drawn", "Publish once the look is picked", "Publish once the changed pages are redrawn", "The cover is left to make", then "Ready to publish", "Paused for review", "Changes not published yet", "Live · new pages not published yet"; otherwise "Nothing left" |
| The target | the current stage's next step (the label and place of "Next: …"; so is a published comic's last one: "Read your comic", "Publish your changes"); any other stage opens its tab ("Open Pages", "Open Look") |

- The ticks, the current stage and the target come from the strip's own view (`stageView`), so while looks wait to be picked
  the map has Look open and current, as the strip does.
- Ink weights only: the current stage semibold, done stages ink, the rest muted. No hue, no spark, no wash, no price,
  and every target only navigates (the strip's `onGo`): nothing on the map can start a paid step.
- **From the strip**: the "Stage map" button (from 768 px) or the five marks (below) open it as a popover anchored to
  the button, a bottom sheet titled "Stage map" on phones. Focus lands on the target of the row that leads, the comic's
  next step: the current stage's, or on a published comic (every row done) Publish's "Read your comic" / "Publish your
  changes", never Story's "Open Story". A target closes the map and goes there; Escape or a click outside closes it and
  returns focus to the button.
- **Keyboard and screen readers**: an ordered list labelled "Stage map"; the current stage's row is `aria-current="step"`.
  The targets are native buttons in reading order; Arrow Up and Down (or Left and Right), Home and End move between
  them; Enter opens one. Each target is described by its row and its place ("Draw, now. 6 pages to draw. Opens the
  Pages tab.").

## 6. Key files and tests

- `shared/comic/stage.ts`, `shared/comic/stage.test.ts`: the model, every boundary (empty, older and partial docs,
  withheld, failed, drawing, redraw in flight, reused, stale, blank pages, draft and approved plans, published,
  published and behind (render rule and the server's view), paused, published with a new page, open approval, the
  Director planning at Style, an interrupted draft with and without pages, looks to compare over a drafted look, a
  preset suggestion, a question, the plan's OK, redraws running and failed in a drawn book, a summary written before the
  redraw counts, changed pages before the cover and their place with the stored step unmoved, every page changed, a look
  waiting to be picked over a set look and over a drawn page), the summary round trip and validation.
- `server/src/comic/store.ts` `fillListing` (+ `store.test.ts`: filled once on first open at the same revision and
  `updated_at`, never over a newer save, a failed fill only logged, the memory store alike).
- `components/comicstudio/board/boardModel.ts` `pageProgress` (+ test: a withheld picture is never ready),
  `conversation/DirectorDraftControl.tsx` (+ test), `conversation/ConversationPane.tsx` (`revealApiRef`),
  `conversation/cards/GateCard.tsx` (the open card is marked and focusable), `board/BoardPane.tsx` (`lead`, + test).
- `shared/comic/workspaceActivity.ts`, `server/src/comic/store.test.ts`: the saved summary.
- `services/comicWorkspaceActivity.ts` (+ test); the side panel's Your comics reads it (`components/comicstudio/panel/`,
  `comic-navigation.md`).
- `components/comicstudio/stage/StageStrip.tsx` (+ test: names, places, keyboard, announcement, no hue, the 360 px row
  and its marks as the one way into the map (a target goes there and closes it, Escape back on the marks),
  forced-colour marks, 320 px, foldable, the server's "behind", one count with the Board badge, a run with and without the
  chat, the word said once, the Stage map button last in one row), `stage/stageMarks.tsx` (the shared mark, the five marks as one row (`StageMarks`, drawn by the
  strip, My comics' cards and the side panel) and the place words; `lowerFirst` for "Next: …" lives in `stage.ts`),
  `stage/stageMapModel.ts` (+ test: a new comic, drawing with every kind of page, a comic planned before its look,
  partial and full plans, an open approval, ready and paused, published with and without changes, live with a new page,
  changed pages, a look waiting to be picked, the strip's own next step), `stage/StageMap.tsx` (+ test: states and descriptions, keyboard, ink only, the popover's
  focus and Escape, a published comic opening on its next step, a target closes it, the phone sheet from the marks), `components/comicstudio/ComicStudio.stage.test.tsx` (the strip in the shell: the phone
  board placement, the next step under a phone's name, the approval pointed at beside the chat and standing in the strip
  without it, the draft focused on a desktop split, links in the chat that bring the board with them, the Share sheet for
  a paused publication),
  `ComicStudio.share.test.tsx` (the real `useStudio`, header Share slot and Read tab: My comics' share target, the strip's
  and the Director's `open_share` open exactly one Share sheet, on desktop and phone).

## 7. Left out on purpose

- Counting a cast as a story (the Director's suggestions treat a cast as an idea): the brief defines Story by the story
  or premise, so a cast alone keeps Story current, with the words "No story yet".
- The stage map is not in the side panel, and it has no actions of its own: it shows the way, the
  places themselves do the work.

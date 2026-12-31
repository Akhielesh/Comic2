# Comic Studio v4 — the conversational studio

**Status:** building (2026-10-21). Supersedes the wizard (`comic-studio.md`) and the
unshipped v3 agent stream (`comic-studio-v3-agent-stream.md`) as the default way to
make a comic. Legacy projects keep opening in the classic editor.

**Owner brief (verbatim intent):** the user just talks (types or speaks) like in
Gemini's image generation; the options panel pops up when it's relevant; the studio
keeps building and *sticking* the idea; the backend does the heavy lifting —
prompting, structuring, cost, context, input/output — and is model-capability aware so
new models slot in. "Not a single comic has turned out well" — quality is the bar.

---

## 1. Why the old studio failed (diagnosis, 2026-10-21)

Full evidence: the deep-map reports summarized in the PR. The ranked root causes:

1. **No page.** Every panel was a separate text-free image, center-cropped into a
   square CSS grid. Composition, gutters, lighting and identity were never shared
   across a page. Slot ratios contradicted generation ratios (up to 47% cropped).
2. **Reference overload + mislabeling.** Up to 8 *unlabeled* references per panel to a
   default model (`gemini-2.5-flash-image`) that accepts **3**. Scene cast was unioned
   into every panel → identity bleed (Arjun rendered as a second Maya).
3. **Weak, capability-blind planning.** Panel breakdowns ran on free/coding models
   (`qwen3-coder`, `nemotron:free`) at temperature 0.1 with no comics craft, 620-char
   scene clips, forced filler captions ("every panel must include dialogue").
4. **No plan review before spend; every fix wiped downstream work** (re-analysis reset
   style/cast/panels). Trial and error = full re-spend.
5. **Lettering leaked prompt text** (`ensureDialogueBlocks` captioned the image prompt)
   and bubbles were placed blind on fixed quadrants.
6. **Cost invisible and wrong** (three disagreeing estimators, unknown models priced at
   $0, BYOK spend untracked, ledger 32 events vs 1,006 artifacts).
7. **Browser-run orchestration** (close the tab = lose the run), stale/shut-down model
   ids, aspect ratio sent as prose, no QA loop.

## 2. The decisions

| Decision | Why |
|---|---|
| **The page is the unit** of planning and rendering. One image per page (panels, gutters, composition in one call). | Current models (Nano Banana 2.1 / Pro) compose full pages with 4–5 consistent characters from 14 labeled references. Removes B1/B3 failure classes outright. |
| **One structured ComicDoc**, server-authoritative, changed only by `DocOp`s (`shared/comic/`). | "Sticking the idea": every utterance lands in the doc; every render is *compiled* from it; the chat is never the source of truth. |
| **Server-side Comic Director** (tool-calling LLM) + **server job runner**. | Backend control, resumable renders, real billing, no browser orchestration. |
| **Capability registry** (`shared/comic/models.ts`) drives routing, reference caps, aspect/resolution validation, lettering choice and estimates. | New models = one registry entry. No more 9 disagreeing places. |
| **Labeled references within caps**, compiled per page from the page's actual cast. | Fixes identity bleed. |
| **Overlay lettering by default** (vector balloons placed by a vision pass), **in-art lettering on Pro**. | Exact, editable text everywhere; Pro letters beautifully when asked. |
| **Plan before pixels.** Page scripts are shown and editable before any page render. | Cuts trial-and-error spend. |
| **Gated spend with estimates** (confirm policy + budget cap), per-image billing, BYOK spend still tracked. | Trust. |
| **Edits are scoped**: "fix panel 2" = an image edit of that page with the region marked; plan edits mark pages *stale*, never auto-wipe. | Iteration without re-spending everything. |

## 3. Experience

### Layout (desktop ≥1024px)
```
┌──────────────────────────────────────────────────────────────────────────┐
│ ‹  Title (editable)        ● Standard ▾   $0.42   [Read]  [Export ▾]  ⚙  │
├───────────────────────────────┬──────────────────────────────────────────┤
│ CONVERSATION                  │ BOARD   Story · Cast · Look · Pages · Read │
│                               │                                          │
│  user / director messages     │  live, structured view of the ComicDoc   │
│  + inline cards:              │  (fills in as the director works)        │
│   options chips, style picks, │                                          │
│   plan, spend gate, renders   │                                          │
│                               │                                          │
│ [suggestion chips]            │                                          │
│ ┌───────────────────────────┐ │                                          │
│ │ Describe your comic…      │ │                                          │
│ │ [+] [🎙] [▭ 2:3·6p] [🎨 Style] [✦ Standard]           [➤]       │ │
│ └───────────────────────────┘ │                                          │
└───────────────────────────────┴──────────────────────────────────────────┘
```
Mobile: one column with a `Chat | Board` segmented switch; the composer stays docked.

### The flow (nothing is a mandatory step)
1. **Empty state**: "What's your comic about?" + starter chips, "Paste a script",
   "Add character photos". The comic's format and style are rows of the composer's + ("The composer is one row").
2. User talks. The director **immediately writes what it understood** into the doc
   (brief, cast, places, format, style direction) and replies briefly with what it
   captured + the single most useful next question, as tappable option chips.
3. **Look**: use one of the ready looks for free, or, once page 1 is written, see "Page 1 in 4 looks" and use the one
   you like: its picture becomes page 1 ("Choosing a look" below).
4. **Character pictures** are drawn for leads and supports (one picture each: turnaround and expressions). They keep a
   person the same on every page.
5. **Plan**: the director writes page scripts (layout, panels, shots, cast, dialogue)
   → `plan` card + the Pages board show them. User edits by talking ("make page 2 a
   splash", "Maya should be angrier") or by editing lines directly. **No image spend.**
6. **Render**: "Render pages" → estimate → gate (per confirm policy) → pages develop
   live on the board. Asked for the whole comic ("make it all", "draw everything", "what would it all cost"), the
   Director offers instead one **plan of work**: every step left, priced row by row, approved once, then run step by
   step (see "Plan of work" below). Page 1 establishes the look. The remaining pages draw in parallel pairs where
   the story continues in the same scene. The second page of each pair can use the first page's finished
   art. Every continuing page gets the previous page's final scripted beat, even when its art is still
   drawing. Each page gets a vision QC pass and balloon layout.
7. **Edit**: open a page → Mark up (drag a box) + instruction, or say "in page 3 panel
   2 make it night". Versions are kept; restore any time. Edit balloons by dragging.
8. **Cover**, **Read**, **Export** (print-quality PDF via print view, PNG pages ZIP, motion comic video).

### Watch the plan

Writing a whole page plan takes a minute or more. The Pages tab shows it as it happens (`board/PlanProgress.tsx`): one
row per page from the first moment, in page order. A row starts as an empty page shape, takes its one-sentence beat once
the story is paced (books over six pages are paced first), and its panel wireframe takes the empty shape's place when the
page is written. Rows never move. The line above says "Pacing the story over 12 pages", "Writing page 4 of 12", then
"Checking that every page fits its words"; the Director's activity line says the same. After ten seconds the wait is
counted, on the device's own clock.

- **Previews only.** The writer's callbacks (`writer.ts` `watch`: `onOutline`, `onPages`) become `plan_progress` events
  (`planProgress.ts`, `shared/comic/events.ts`): a page's number, one sentence, and each panel's box, shot and how much is
  said. A preview has no id and is never committed. The plan lands whole, in one `ops` event, so a plan that fails or is
  stopped leaves the comic exactly as it was and takes its previews back. A client that does not know the event ignores it.
- **Streaming** (`COMIC_PLAN_STREAM`): the writer's reply is read as it arrives, so a page shows the moment it is whole.
  Off, pages show when each of the writer's replies is in (every page at once for a short book, five at a time for a long
  one). Either way the plan itself is read from the finished reply, checked and repaired as always.
- **Joining half-way**: the server keeps the running plan's latest state beside the session (never saved); a tab that
  attaches gets every page written so far. Nothing polls.
- **Edits are kept** (`planMerge.ts`). Whatever the person changes while the plan is written stays theirs and never
  cancels it: a new look, a changed character, a new title, a page they made (it follows the plan). A character the writer
  introduced whom the person has just added by name is that character. When the *story* changed (the premise, the script,
  the brief, the page count, the format, who is in it) the plan still lands and says so: "You changed the premise while I
  was writing. Your changes are saved, and this plan doesn't use them yet. Update the plan?", with **Update the plan** at
  its price. Planning again then writes (the plan is stamped with the story it was made from).
- **Panels moved while a page is rewritten** stay where the person put them (`landRewrite`): each takes its new words there,
  so no panel is in the comic twice and none is lost. A panel merged, split or reworded meanwhile keeps what they made of
  it, a deleted one stays away, and the reply says so.
- **Planning again** over a plan shows a strip above the pages. They stay in use until the new plan is finished.
- **One plan at a time.** `StudioSession.planning` (in memory, never saved; `live.planning` for the client) is set while a
  plan is written. A second ask waits for nothing and says so; approving a drawing meanwhile is for the approval doors to
  refuse. A restart in the middle leaves the comic as it was.

### Writing again

Written pages are the person's. Nothing writes the whole book again without their tap on a button that says what goes and
what it costs.

- **One guard, in `planPages`** (`jobs.ts`; the reading is `planReplace.ts`). Whatever asks (the Director, a chip, a tool,
  a board button, an old tab), a book with written pages answers with one card and one button: "Write the pages again as 8
  pages" at its price in the person's own cost words. The button is `plan_pages {replaces, quotedUsd, of}`; `of` names the
  kept plan the button was made for, so a second tap, an old card or another tab cannot write twice. A price that has
  grown is asked again. The tap is the consent, so it works in every language.
- **What counts as the whole book** (`rewritesBook`): every written page still to draw, or more than one page and at least
  half the book. "Make page 2 calmer" and the last pages of a long book are not asked. Two halves in one reply are.
- **Not asked:** the first plan, blank pages, and a plan of work whose approval already covered the writing.
- **Pages taken meanwhile stay** (`takenSince`). Before a plan lands, a page that is being drawn or was drawn while the
  writer worked keeps its words and picture, and the reply names it.
- **The plan it replaced is kept** (`ComicDoc.keptPlan`, words only, one at a time). The reply says "This replaced your
  12-page plan. I kept it." with one quiet, free chip, **Bring back the 12-page plan** (`restore_plan`). Bringing it back
  keeps the plan it replaces in turn, so the two can be swapped. People who came only with the replaced plan go with it,
  unless somebody changed them or drew them since; a drawn page stays. The kept plan is dropped once the book is drawn.
- **The cost is said after.** A reply that wrote pages says once what the writing cost ("Writing this cost $0.21."), before
  a question it ends with, and as a share of usage for people who see that.
- Until the button is tapped no other chip shows under the question. Beside an Approve only the way back shows, with the free chips to read the pages and to ask for ideas.

### Story shapes

A gag strip, a horror story and a how-to are not paced alike. `shared/comic/storyShape.ts` holds one table: how many
panels a page takes, how often a splash comes, where a page has to pull the reader on, when the place must be shown, and
two or three lines of rhythm. The shapes are Classic, Gag strip, Slice of life, Action, Horror, Manga, Silent, How-to,
Picture book and Webtoon.

- **It follows the story by itself** (`inferStoryShape`): the format first, then the genre and tone, then a plain ask in
  the premise or notes ("without words", "how to…"). Unsure means Classic. A children's comic is never paced for dread.
- **The person can pick another**: "Paced as" on the plan card, or by saying so (`set_format{storyShape}`). Picking is free
  and changes no page. "Plan again this way" writes the pages to it, at the price on the button.
- **In the prompt** only the pacing lines change (`writer.ts` `arcRule`, `hookRules`, `panelsRule`, `splashRule`). What
  makes a page drawable (lettering budget, identity slots, one moment per panel), language, rating and safety are the same
  words for every shape. Classic is the prompt from before shapes, byte for byte (`LEGACY_PROMPT_SHA256`).
- **The checks agree**: a plan is stamped with its shape (`format.storyShape`), and `panelCountRule` and `splashIssues`
  judge it by that shape. A panel count the author fixed still wins, and the words still have to fit.
- **Length**: a page count somebody stated (the Format panel, the brief, the chat, the instructions) is exact. A stated
  range ("15-20 pages") stays one: the plan may land anywhere in it, and the middle is the number shown until then. The
  newest statement wins. One nobody
  stated is a target: a first plan may land up to a fifth either side (6 pages: 5 to 7; four or fewer: exact), and the
  message says so. The comic's page count and the price follow the real plan. Writing a plan again keeps its length.

Flag: `COMIC_STORY_SHAPES` (`off`, `admins`, `all`). Off, nothing about the ask changes and a stamped shape is dropped with
the next plan.

### One approval

A finished plan and the price of drawing it are one card with one Approve (`conversation/cards/PlanApprovalCard.tsx`).
It shows every page as a wireframe with its sentence (a tap opens the page), the price, **Approve and draw · price**,
**Change something** and **Not now**.

- `planPages` ends by quoting the book (`jobs.ts` `quotePlan` → `decideSpend` with `quoteBook`), so the card is a real
  approval in every confirm setting: **nothing is drawn, and nothing is charged for drawing, before a tap on Approve**.
  `server/src/comic/planCard.test.ts` proves it for every setting. Approve approves the plan and the drawing together.
- The Director does not draw in the turn that planned. Somebody who said to skip the review ("just draw it") gets no plan
  card, and the drawing they asked for follows their confirm setting, as before.
- A page whose words do not fit yet is on the card, marked, and not in the price.
- The card follows the pages under it. When pages are split, joined, added, taken out or put back while it waits
  (by the Director, by hand or by an Undo), `repricePlan` replaces it with one for the pages there are now, in the same
  place when it is in the newest message. The old Approve no longer draws. A page the price does not cover says so.
- The server posts the breakdown beside the gate, as the comic list and older clients read them. The studio shows the two
  as one card.
- No card: a handmade book (page 1 first), a plan of work (its own approval), a comic with something drawn, or another
  question already waiting. The Director then offers the drawing the usual way.
- Pages of an approved plan that are rewritten and now cost more to draw wait for an OK again.

### Reshape the book

"Make it a webtoon", "read it right to left", "make it longer", "cut it to 6 pages": one Director tool, `reshape_book`
(`tools/reshape.ts`), over a pure planner (`shared/comic/reshape.ts`). It is offered when the words ask for the whole
comic (`RESHAPE_HINT_RE`). **A drawn page, a page being drawn and a page worked on by hand (balloons placed, layers, a
marked spot) keep their id, panels, words and picture whatever is asked.**

- **Another format is free**, applies at once and is one Undo; no model is called. The format and the pages change in one
  op, `pages_flow` (`shared/comic/pagesFlow.ts`): every page in order with what it says about itself, the pages taken
  away, and every panel by its id. Its inverse is the same op saying what the comic was, so "undo that", the row on the
  reply's receipt and the studio's own Undo each bring back every page, panel, line and picture as it was. Words
  rewritten in the meantime stay with their panel. It is all or nothing: once a page or panel was added, or a regrouped
  page was drawn, lettered or deleted, the op changes nothing and Undo says that these pages changed since. Panels keep their ids, words and order
  and only move between pages: a scroll takes them as stacked segments of two to four, cut where scenes change; a paged
  comic takes a scroll's panels by weight, inside what its kind holds and with the words fitting where they can; a new
  reading direction turns the layouts over. The page shape and the pace follow the kind. When drawn pages would no longer
  match, the first call only says so with the price of redrawing; going ahead keeps their pictures.
- **Another length** (`COMIC_BOOK_LENGTH`: `off`, `admins`, `all`). Longer: empty pages go in after the page named (or the
  last one) and the writer is asked for those alone, with every other page as fixed context; more than five are written in
  order, each batch reading the one before. Shorter: pages that are not drawn are taken out (to Media → Deleted) and the
  ones beside them are rewritten to carry their beats; it never goes below the drawn pages and says so. Nothing lands
  unless the writer answers. The plan then waits for an OK with one price, for the pages still to draw. Written pages have
  no one-step Undo (`useUndo.ts makeUndoEntry` records none rather than half of one); a page can be deleted or restored.
- A number past the limit is said: "Comics here go up to 40 pages, so I set 40."
- `plan_pages` at another page count over drawn pages takes the same path instead of refusing. Where that writes every
  page still to draw again, it is asked first (§ Writing again).

### A book with all its parts

A comic is a book: a cover, sometimes a title page, the pages, "The End" with its credits, a back cover, and numbers on
the pages. Every part but the drawn cover is made by software and free, and every part can be switched.

- **New comics start whole.** `POST` of a new comic (`server/src/routes/comic.ts`) is the only place that sets
  `BookSettings.auto` (`BOOK_AUTO_PARTS`: title page, The End, back cover) and `pageNumbers: true`. The parts in `auto`
  follow the comic and are never stored as a result: `bookOf(doc)` gives The End and the back cover from four pages on
  (`BOOK_PARTS_MIN_PAGES`), a title page to a storybook, and none of them to a webtoon, a strip or a handmade book. A
  part the person switches leaves the list (one key, undone together with it), so their choice stays whatever changes
  later. Show the parts through `bookOf`; start a write from `storedBookOf`.
- **`auto` is also the mark of such a comic** (`readerShowsParts`), even when it is empty. An older comic, an import and
  a handmade book never get it, by any patch: they keep their pages, their numbers and their credits exactly as they
  were.
- **The words of the book** (`shared/comic/book.ts`): `creditLinesOf` is the one answer for the printed last page, the
  title page's maker line and the readers' End card. The person's own lines when they wrote any (an empty list prints
  none); else "Story by {name}", "Starring {leads}" and the month the comic was started. The name is `book.author`, at
  most 60 characters and only ever what the person typed or said for this book: never the account's name. When own
  credits exist, the name becomes their first line (`authorPatch`), or it would show nowhere. `book.closing` makes the
  last page say "To be continued".
- **No cover** (`book.cover: 'none'`): the book starts at page 1, the cover is out of every reader, file, published
  copy, price and run, and `render_cover` refuses until it is back. A cover already drawn stays in the comic and comes
  back with the switch.
- **Name and date on the cover** (`cover.byline`, at most 60): one line lettered over the picture like the kicker and
  the badge, on painted and typed titles alike (`lettering/coverTitle.ts`). It is never in a drawing prompt or in the
  cover's `specHash`, so it never makes a cover out of date. Not on a handmade cover.
- **In your book** (`simple/BookParts.tsx`): `BookPartsRow`, the parts in order in one line with Change, and
  `BookPartsPanel` with a switch or a field for each part. The Pages tab's **Book** section has the same fields
  (`board/BookFields.tsx`), and the Cover tab has the name and date. Each change is one patch with one Undo. A young
  creator's panel asks for a first name or a pen name and says that a shared link doesn't show it.
- **The Director** (`tools/bookWords.ts`, tool group `book`) looks after the parts without being asked.
  - The DOC SUMMARY always has a line, for instance "BOOK PARTS: cover not drawn; “The End” and credits on; back cover
    on; page numbers on; no maker's name yet." It and the group's rule are there even when its tools have no seat
    (`ToolGroup.always`); `more_tools {group: "book"}` brings them. The line says that a name is set, never the name.
  - A part the person switched off is "their choice" and never counts as missing.
  - **When it speaks.** The first offer's card shows the parts, so that reply does not list them. With one page left to
    draw, it offers once what is missing. With every page drawn, it leads with the ending. "Once" is worked out from the
    conversation (`bookMoment`: the person's first message since the newest page was first drawn), so it holds in every
    language, across a restart and when a page is drawn again later, with nothing stored.
  - `set_book` (free): page numbers, the maker's name (refused unless the person wrote that name in this conversation),
    The End, what it says, credits, back cover and blurb, title page, Meet the cast, no cover. `set_cover_words` (free):
    title, tagline, the line above the title, the badge, the name and date. Neither ever draws. A name nobody
    gave is never printed: the maker's name, a credit line's name ("Art by …") and the cover's name and date are refused
    unless the person wrote them here or the name is already on the book (`madeUp`); today's date is the one date the
    studio may fill in. On a cover with its title painted in, the reply says that a new title shows the next time it is drawn.
- **Tests:** `shared/comic/bookParts.test.ts`, `lettering/coverByline.test.ts`, `composition/pageNumbers.test.ts`,
  `server/src/comic/tools/bookWords.test.ts`, `publication/snapshot.book.test.ts`, `sanitize/timeline.test.ts`,
  `simple/BookParts.test.tsx`, `board/PagesTab.test.tsx`, `board/CoverTab.test.tsx`.

### Draft it for me (the Director drafts the whole comic)

The Director can plan a whole first draft: the look, the cast and every page, then one drawing estimate the creator
approves. It starts two ways, and **only an explicit tap ever starts the writer** (the planning call is paid):

- **The Drafting mode sheet** (`conversation/DirectorDraftControl.tsx`) → Draft page plan.
- **Typing "you decide" in chat** (`delegatesComic`: "U decide", "you pick", "take it from here", "make the whole comic
  for me"…). On a new comic, with the voices on, this is a Simple start and ends on the one Book card
  (docs/features/simple-creation.md § One offer; `simpleStart.ts simpleDelegationOf`). The draft offer below is what it
  brings with the voices off, and what a comic that already went this way keeps (a draft begun, stopped or handed back,
  or its offer still waiting). With no pages yet this never runs anything: the studio answers, free and with no model call, "Draft the
  whole comic for you? … Planning uses ≈2% of your usage for 6 pages (up to … if the writer has to repair the plan)."
  — priced by the server's cost formatter (governed people read a share of their usage, never $) — with a
  `draft_offer` card: **Draft the whole comic** (ink) and **Not now**. The tap sends `start_director_draft` with the
  card's idea and `offerId` through the normal stream path (screen, cooldown, restriction, the revision-guarded claim);
  the server then stamps the card `answer: 'draft'`. Not now is the free `decline_draft_offer` (stamps `not_now`). The
  card reads the live doc (planning, a plan, an open approval, a plan whose pages were all deleted or a drawing in
  progress: one plain line, no buttons) and settles like a question: answered → one line, passed unanswered → gone. An
  answered card reads its answer with no buttons even where settled cards are off (`SETTLED_CARDS`, the kill switch), so
  a declined offer, or one taken for a draft since paused, never starts the writer from earlier in the chat.
  While it is open it waits on the creator (`attention.ts needsYouOf`: the stage strip and My comics read "Answer the
  Director"). A draft started another way while it waits (the Drafting mode sheet's Draft page plan) answers it too:
  the claim stamps the open offer `draft` (`startDelegatedDraft`; its idea, unchanged, still counts as the chat's), and
  an offer never asks anything while a draft plans, is paused or has made a plan (`attention.ts draftUnderway`), so the
  stage strip ("The Director is planning", "Resume draft"), the side panel and My comics say the same thing. A **typed yes** to it ("yes please", "go ahead": `acceptsDraftOffer`) is not sent to the Director, who
  cannot start a draft: the studio answers, free, "Tap Draft the whole comic below to start…" with a fresh card. Where
  the claim would refuse a draft (`routes/comic.ts draftStartBlock`: a draft planning, an open approval, pages, a
  reviewed draft or a plan whose pages were all deleted, a drawing in progress) the reply says so in plain words and
  offers nothing. The same goes for the comic's **budget cap** (Settings): when spend so far, held spend and
  `PLAN_WRITER_PASSES` times the planning quote (the pass, its repair round and the targeted page-count repair: the
  bound the quote names and the check `planPages` makes before a draft's writer) are over it, the
  reply says "Planning this draft can use …, more than this comic's budget has left. Raise the budget in Settings, or ask
  for fewer pages, to draft it." and offers nothing; a tap on an older offer is refused the same way before the claim
  (`routes/comic.ts draftPlanQuote`), so its card stays open and no draft reads paused. With pages, "you decide" still
  offers the drawing estimate (an approval) and never re-plans. A **handmade book** (docs/features/handmade-books.md)
  is never offered a draft that writes its story: once its words are confirmed the offer is *Make the storyboard from
  your book?* with a **Make the storyboard** button, priced and capped with the storyboard's own quote
  (`quoteHandmadePlan`, the budget check `planHandmadeBook` makes); before that (or after the words changed) "you decide" gets
  `HANDMADE_DRAFT_WAIT` and no card, the claim refuses with the same words, and the Drafting mode sheet opens the Book
  bench instead of asking for an idea.

**The idea** a chat offer drafts from (`directorDraft.ts delegatedIdea`): the brief's premise and logline first, then
the story said in the last 12 user messages and this one — without the delegating sentence, greetings and thanks,
questions with no story in them ("Can you help me make a comic?", "How does this work?"), and the studio's own notes (a
long paste with its "[Pasted N words — saved as the source script…]" note, the "[Attached … saved as the source
script…]" note — the creator's words before it stay — "[Photos assigned…]", removed images, a hidden message). A story
asked of the studio is the idea: "Can you make a comic about a dragon who is afraid of fire?" reads "A comic about a
dragon who is afraid of fire." The saved script is never copied in (the writer reads it). The newest stated length
wins ("a 4 page comic … actually make it 8 pages" plans and quotes 8). Nothing to go on → a draft "from scratch" (the
Director invents; the creator still taps). **Chat is never saved as the source script**: a chat draft gives the writer
its idea as input only, and the claim records it (`directorDraft.fromChat`), so resuming it from the Drafting mode
sheet after Stop, the deadline or a restart (the same idea) stays chat-born. The studio's own directions ("An original
story…", "Adapt the saved source script.") are never saved as the script on any path. The **title** comes from the writer, and names only an untitled comic:
such a draft asks `writePagePlan({ title: true })`, which adds `title` to the whole plan's schema and task (and to a long
plan's outline: `writer.ts TITLED_PLAN_SCHEMA`, `PLAN_TITLE_TASK`). A titled comic, "Plan the pages" and every page
rewrite ask for no title and pay for none; the creator's own title stays. The idea's first words never become the title. **The look**: the last `Format:` and the
last `Art direction:` line win, so picking a second Original after a first drafts the second look.

**Hands-on**: once the creator chose Switch to hands-on, a draft needs the creator to hand it back (`confirmSwitch` on
`start_director_draft`, sent by the hands-on offer's "Switch and draft" and by the Drafting mode sheet); without it the
server refuses with 409 ("Open Drafting mode and choose Draft page plan to hand it back to the Director."). A hands-on comic with pages stays hands-on when "you decide" offers the drawing estimate.

**Restarts and deploys** (`session.ts draftAbandoned`): the claim stamps `directorDraft.ownerBoot` (a per-process boot
id), and the session that plans it holds it while it runs (`StudioSession.holdDirectorDraft`: an in-memory flag, no
timer, no save, no request). A planning draft another boot owns, or one this process owns that no session here is
running (a reload after a failed save), is interrupted at once: on load, and by the sweeper (never while a turn runs).
Take over (Switch to hands-on) succeeds whenever the draft is not running in this session: it spends nothing. **A
deploy** stops a running draft instead of draining it: on SIGTERM `drainStudioSessions` calls
`StudioSession.stopDirectorDraft` (the hold's stop, the same turn abort as the deadline) before it waits for other work,
and again each time it checks while it waits (a draft claimed by a request already in flight), so the old process saves the draft 'interrupted' (resumable) at once and writes no plan after the new process may have
interrupted it, handed the comic to the creator or started a new draft (its never-backwards save would otherwise land
over that). An image call already paid for still drains. The 15-minute lease (`DIRECTOR_DRAFT_LEASE_MS`) stays only as
the backstop for a draft claimed before owners existed. **Deadline**: 14 minutes in, the draft's turn is aborted, and the writer's signal is
`AbortSignal.any([turn, session])` (`planPages` takes `draft.signal`), so queued writer calls leave the text queue at
once instead of holding the turn lock.

### Plan of work (one Approve, then the Director carries the run)

The whole rule, the stops and the tests: `docs/features/live-agent.md` § 13.

- **One offer:** until every page is drawn the comic has one offer, its Book card, in every voice
  (`docs/features/simple-creation.md` § One offer). The rows below are what it shows while it runs, and what a finished
  comic's redraws are offered as.
- **The card:** the steps (the page plan, character pictures, pages, cover) come as one `work_plan` card.
  - Every step in order, each Free or its price. On DreamStream's allowance it reads a share of the usage, never
    dollars.
  - A "Show me first" checkpoint under each paid row after the first.
  - The total and what is left.
  - Approve, in ink, with Not now beside it.
- **The run:** after the one Approve the server runs the steps one after another, each off the previous one's
  completion (no polling). Every paid step still passes the ordinary spend checks, with the plan as its approval, and
  never beyond the approved ceiling.
- **Fresh card:** the run stops and offers the rest, priced now, when:
  - the plan grew: more to do than approved, or a character changed after their picture was drawn ("Mira looks different
    now, so a new picture of them comes first."), so the pages and the cover are never drawn from the old one and paid for
    twice;
  - a price moved by more than 15 % + $0.01;
  - the balance check fails;
  - a ticked checkpoint is reached.
- **Pause:** Stop, the budget cap, or a failed step pause it. The paused card stays live and carries Resume (what is
  left) and End plan (stops for good, keeps what it made); a restart pauses a running plan and says so.
- **Live status:** the ActivityLine reads "5 of 12 pages drawn" while pages draw, with nothing under it (the card in the
  chat has the one bar), and "Step 1 of 4 · Planning the pages…" on the other steps, with a slim bar on phones and a
  stepper on tablets and desktops. While the plan is offered, the stage strip's next step opens its card.
- **A small direct ask** ("redraw page 3") still starts at once and states its cost.
- **"Never ask":** on the allowance, Settings does not offer it (young creators included), and a stored one reads as
  "Ask for big spends only". A young creator can never turn it on, on any plan: the server refuses `confirm: 'never'`
  from an under-13 account, Settings does not offer it, and a comic that still stores it reads as "Ask for big spends
  only" wherever a spend is judged (`neverAskOffFor`, KID-4).
- **The Book card:** the whole book is one `book` plan of work, in every voice. Offered, it shows as the Book card: three
  free pickers (Look, Length, Characters), what is in the book, the total and Approve (**Make it!** in the young and
  simple voices). A free pick, or a Director turn that changes the book, re-prices
  the offered book under the same plan, so the total follows it; if the rows moved while Approve checked the balance,
  nothing starts and a fresh card is offered. When the money does not cover it, the card offers the shorter book that fits, and a young creator
  reads "Ask a grown-up for more". Running, it is the same plan of work in book words. `docs/features/simple-creation.md`
  §15.

### Make my comic (kids-make KID-4)

Two taps from an idea to a whole book being drawn (`docs/features/simple-creation.md` §15). New comic is one screen for
everyone: "What’s your story?" with one box (words, a script, the mic, up to six drawings), four picture chips (Format,
Length, Feel, Look) that fill in from the words, and six picture ideas. **Make my comic** makes the comic, uploads the
ready drawings to its inbox and opens the studio, where the first message sends itself with `hint.start: 'simple'`. That
turn sets the book up for free from the chips' lines and the words (on the receipt with its Undo) and ends on the Book
card, whose **Make it!** is the one Approve. Nothing is drawn or spent before it. Blank pages, a handmade book, the
classic editor and a single image are under **Other ways**.

### Change the structure

Say how the pages should be built and they change: "swap panels 1 and 2", "move the last panel to page 3", "add a panel
where the gull lands", "delete panel 3", "merge the first two", "split page 2", "combine pages 2 and 3", "make this one
big picture", "add a splash after page 2".

- **One tool.** `edit_structure {edits: [1 to 6]}` (`server/src/comic/tools/structure.ts`), free, over a pure planner
  (`shared/comic/structure/edit.ts`). Numbers in one call are the book as it was before the call. It uses only ops the
  comic already had, so Undo is exact. No writer runs.
- **Words are kept.** Every line, translation and balloon is still in the comic after a change, or the change is refused
  with the reason. The one exception: "delete panel 3 and its words".
- **A drawn page is never changed quietly.** Pages with no drawing change at once, with one Undo. A page with a drawing
  waits on the card: before, after, and Approve with today's price. Approve plans the edits again on the comic as it is,
  makes them, then draws; if the server says no to the drawing, the page is put back and the card says why. If no
  answer comes (the connection dropped), the change stays and the card says the drawing may still be running. Not now
  costs nothing. A page drawing now waits. The price is one quote for all the pages, the one the server gives
  (`edits.ts useEdits`): a character sheet two of them need counts once.
- **No Undo takes newer work with it.** The card, an idea and a version offer Undo only while it takes back their own
  change and nothing else (`edits.ts useMadeChange`, the receipt's own proof), and say so when it no longer does. The
  put-back after a refused drawing follows the same rule: pages the person changed meanwhile keep the change.
- **The card** (`structure_change`): both sides as small pages whose pictures keep the number they had, and travel once
  from the old place to the new (still under reduced motion). A drawn page shows its own pictures. Ink only.
- **The rest stays put.** After a panel is joined or removed, the page takes the layout where the pictures left move the
  least, and a joined picture gets the room its parts had. A page that gained a panel gets the chooser's pick.
- **Layouts by saying it.** `set_page_layout {pages, layout?, feel?, panels?}` works on every book, drawn pages through
  the same card. A layout with fewer pictures merges the lightest neighbours and keeps the words; one with more asks
  what the new picture shows. `try_variations {page, n}` puts 2 to 4 differently shaped layouts of one page on a card
  (`variations`): a tap lays an undrawn page out, free; on a drawn page it picks, then Approve shows the price.

### Which tools the Director has on a turn

At most 30 (`MAX_TOOLS_PER_TURN`), in this order (`buildTurnToolset`): the core; a group `more_tools` loaded;
`edit_structure`; the groups the words name; then the seats that follow the book, whatever the words (page layouts,
`direct_panel`, undo); then the rest by priority. What doesn't fit is named in the prompt, and `more_tools {group}`
brings it for the next round of the same turn, twice a turn at most. A group that needs a permission or a photo is not
loadable. The rating rules and the BOOK PARTS line and rule are in the prompt on every turn, seated or not (`book` is
seated last unless the words name it). `add_notes`, `remove_character`, `remove_place` and `set_line` are folded into
`update_brief`, `remove_from_book` and `dialogue_edit`: the model no longer sees them, and a call by the old name still
works. "Splash" is a page unless water, a sound, a word or a sticker is near.

### Undo by saying it

"Undo", "undo that", "go back" and "take that back" take back the Director's newest work that is still in place, from
its receipt (`shared/comic/structure/undoLast.ts`), free and with no model call. Said again, it goes one reply further.
What the person changed since is never undone with it: it says what they changed and offers "Undo the rest". Inside a
longer sentence the Director has `undo_last`. In a tab with its own edits to undo, those come first, as with ⌘Z, while
they are newer than the Director's last reply that changed something. When that reply has no Undo (it drew a page, or
wrote pages again), the answer names what it did and says why it stays; an older change is never undone in its place. A
change that adds a page has its Undo too: it takes the page out again, as long as nobody drew or wrote on it since.

### One calm reply

A reply is its words, one main card, at most one main step and one quiet other, and one quiet line (its receipt). The
person can always tell what happened, what to do next and what it costs without reading a stack of cards.

- **One table says who gets the card** (`shared/comic/replyShape.ts`, `CARD_PLACE`, typed by the card type, so a new type
  does not compile without a place). `never_hide`: a question, an approval, a run that stopped, a refused price, a safety
  notice. `main`: one view of the comic or of a result. `fold`: a view that is somewhere else already; it shows when it is
  asked for, or when it holds something the reply has nowhere else. When several want in, the order is safety, credit or
  an outage, a conflict, a question, Approve, pictures, pages, the rest. While something waits for an answer, a reply adds
  pictures and no other view.
- **The server shapes a reply once, as it is written** (`server/src/comic/replyEnd.ts`): what is left out leaves one chip
  ("What would you change?", "Read the pages", "See your book"), and its Undo stays on the receipt. A stored message is never
  rewritten. The chat only leaves out what an older reply repeats (`hidesOnScreen`): an information line the words already
  say, and a recap or ideas card beside an open question or Approve.
- **One offer.** The Book card stays where it is. A reply that changed nothing it shows carries one quiet chip, **See your
  book** (`client: show_book`), which scrolls to the card and moves focus to it; when no card is on the screen it asks the
  studio to put it back (`offer_book`, free). It leads where the book is the next step (after a look was chosen, and in
  `nextStepsFor` while the card is up); after another step it is the quiet one. A reply that asks a question carries no Book card.
- **The price is on the card, once.** Beside an Approve, a sentence of the reply that repeats its price is taken out, in
  any language (it looks for the amount). A sentence said twice is said once.
- **A question is asked once.** When the reply's words end with the card's question, the card shows its answers only.
- **A silent turn** (the model wrote no words) says what changed, from its receipt, never "Done".
- **One story per run** (`server/src/comic/runEnd.ts`). The message that said a run started becomes its result: the
  pictures on one card, what it cost in one sentence in the person's own cost words, and one next step. A reply that
  started the run becomes the result too while it is the newest message and asks nothing; otherwise the result is a new
  message and the one further up says "Drawn. The pictures are below." The steps of one approved book go on in one message.
  When the last step is done, that message starts with "Your comic is finished. It cost … in all." (`finishedStory`): what
  each step drew and cost gives way to it, and only a page worth a second look is named after it. When the person changed
  the comic while it was being drawn, it starts with "That is everything you approved. It cost … in all." instead: every
  drawing they approved is told as drawn, and none is drawn a second time under the same approval. The chips under it offer
  what is out of date now, with its price. A page or a cover held back by the safety check is never called finished.
  A run that had already failed when the reply was written is told once, in the reply.
  The line a run opens with ("I started drawing pages 1 to 6 (≈ $0.98). You can keep talking.") stays true if the studio
  restarts in the middle.
- **Pages to look at** are marked on their picture and named in one sentence, with the reason their own check gave:
  "Have a look at page 7: the boat has nobody steering it.", or "Have a look at pages 7 and 12. Page 12: who is
  speaking?" (the most serious one; when that is the first of them, the pictures below open on it with its reason right
  under it, and the words name the pages only). The reason comes from `pageReason` (`shared/comic/pageStep.ts`) through `pageFault`
  (`shared/comic/chipPolicy.ts`): a note the person set aside, a safety note, a check that read nothing and a very long
  note give none, and then the sentence says the page came out differently from the plan. Never on cards of their own. A
  run with one such page keeps that page's own card with its fixes, and the sentence leaves that fault to the card.
- **A page its check could not read** is never told as a fault (`checkReadNothing`, `shared/comic/reviewNotes.ts`): "I
  couldn't check page 2, so have a look at it yourself.", with the check again as the one paid offer. The same goes for one
  panel drawn again whose own check could not run or was cut short; what is known about the other panels is still said.
- **What a page check says** (`recheck_page`; `startRecheck` in `jobs.ts`). A paid look answers in one message: a note it
  found is said in the reply ("Have a look at page 1: the boat has nobody steering it."), unless a card of its own says it;
  "My check noted nothing to fix." only when no note of any kind stands. A look that read nothing keeps what the check
  before it noted. A picture that breaks the rules is held back, or marked as above the comic's rating, exactly as after a
  drawing, with the same priced ways on; a verdict a person or a second look gave stands.
- **Every drawn page shows its own next step** (`shared/comic/pageStep.ts`; `cards/PageStepRow.tsx`). Under a finished
  drawing one page is always picked, with one line of its own ("Page 7: the map is missing.") and one step:
  - something its check found: **Fix something** opens the fixes for that very panel. When the panel's edges are not
    measured, when the fault is about the whole page, or in a young creator's studio, it opens the page;
  - changed since it was drawn: **See what changed** opens the page;
  - could not be drawn, or held back by the safety check: **See why** opens the page. A page held back offers nothing else;
  - not drawn yet: **Open the page**;
  - nothing to look at: **Read from here** opens the reader at that page ([comic-reader.md](comic-reader.md) § Reading
    from a page).

  Beside it, quietly: **2 versions** when there are others to pick from. The pages are chosen in the row itself. The first
  page picked is the first one the run marked, else the first one worth a look, else the first. On a card with several pages a tap on a small
  picture picks it and a second tap opens it; the pictures are one group for the keyboard (one Tab stop, then the arrow
  keys, Home and End) and the line is read out politely. Characters, places and the cover drawn in the same run open on
  the first tap, as before.
- **The row of pages is the result.** When every picture of the run is there, the card has no line of its own ("8 pages
  drawn") and no View button. When something failed, was held back or was stopped, its line, its Details and View stay.
- **The line is code, and free.** It is read from the saved comic: no model, no request, no timer, nothing stored on the
  card. A note the person set aside is not a reason, and the run's mark goes once every note is set aside, unless
  the drawing still misses its layout or its shape. No button on it spends and no price stands on it: a fix or a redraw is paid inside what
  it opened, on a button with its price. The words take two lines at most and the buttons one row, and
  picking a page moves nothing around it. While a run draws the line is not there. The Panel sheet loads on the first tap;
  a fix that starts drawing goes on in its own card, so the sheet closes and the focus stays with the card it was on.
- **After the last page** the reply shows one next step (the cover, then reading it) and **Fix a page** as the quiet other.
  On a finished book where a check noted something, that seat holds **Review my comic** (free: a tap says the words). No
  recap, ideas or "While it draws" card is posted by itself.
- **A reply about a fault ends with the way to mend it** (`nextStepsFor(doc, { about })` in `jobs.ts`; `closingSteps` reads
  what a reply is about from its review card). "Page 4 looks wrong" ends with **Redraw page 4** and its price, also when no
  check noted anything; the words themselves spend nothing. One fix is offered, with **Read it** as the quiet other, never
  "Share it":
  - several pages named: the weakest of them (a low check, then a serious note, then a change since it was drawn);
  - the whole comic, or the review the person asked for: **Redraw the changed pages** when pages changed (one alone by its
    number, "Redraw page 2"; where a panel can be drawn on its own, the free **See what changed** opens the pages, which sell
    it for less), else the page with the most serious note, else only Read it;
  - the cover: **Draw the cover again** when it is out of date, else **Make another cover**. While pages have changed they
    come first, because the cover would be paid for twice;
  - a page held back because it has too many words: **Make the words fit on page 4**, free, first. A page held back by the
    safety check is not offered as a redraw;
  - no price while the Book card waits, while its book is drawn, while that page is being drawn, or beside an open approval
    that asks for that same page. An old cover nobody named is not offered in that page's place.
- **A chip that spends says its price**, under any reply: the closing chips are full steps (`closingSteps.ts` over
  `nextStepsFor`), never words alone. Their price is the server's own quote, so a price that changed since stops at
  Approve. Messages saved before this keep what they said.
- **One picture drawn again** asks one thing: **Keep it**, or **Try again** with its price (an edit offers **Go back**,
  free). Keep it is answered on this device: nothing is sent, the chat says "Kept." and the comic's own next step comes up.
  The Change card (Before / After) asks by itself, so no chips stand beside it until it is answered.
- **The person lands on the first line** of a new answer that is taller than the view, and on the end of a shorter one. A
  tap that starts paid work brings the chat along. Someone reading further up is never moved: the round arrow says what is
  new ("Your pages are ready", "See what happened", "New answer"). With nothing new and an open Approve under the view it
  says **See the price**: the tap stops with the button in view and moves the focus to the card, never to the button
  (`revealApproval.ts`).
- **The live line** above the message box says how far a run is ("5 of 12 pages drawn") with Stop beside it, and it is the
  one number while a run is drawn: the card says which pages are being drawn and has the bar, and a reply without steps
  of its own adds no chip. A run that gives the last pages of a book their first pictures counts the whole book: with page
  1 there already, pages 2 to 12 read "3 of 12 pages drawn", and so they do after a reload, a Stop or a page that failed,
  or when page 1 is drawn again with them. A redraw counts its own pages ("1 of 3 pages drawn"). The start and the end of
  a run are each read out once (`RunAnnouncer.tsx`): the start says what was started, the end "All 12 pages are drawn.";
  the count in between is not read out.
- **Listen and the thumbs** are on the newest answer. On a computer an older one brings them on hover. On touch an older
  one has them only while it is being read aloud, or once it was rated on this visit. For the young and simple voices
  every reply keeps its Listen, first under the words.
- **A price that a newer one replaced leaves the chat.** Its Book card shows nothing more; "Your book · not now", stopped
  and done keep their line.
- **Free and priced.** A free change to the comic says Free. A step that only shows something (read, share, open a tab)
  says nothing about money. A price is plain ink.
- **Held by a test**: `server/src/comic/oneReply.guard.test.ts` takes invented comics through whole turns and runs, in
  every voice, for people who see dollars and people who see a share of their usage. It fails on more than four blocks,
  two things to answer, a sentence said twice, a price in the words beside a card that shows it, a long dash, or one of
  the studio's workshop words. `tests/config/chatWords.test.ts` reads the files behind the chat for words people should
  not meet there (sheet, breakdown, locked, out of date): they read "picture", "your book", "your choice", "changed".

### A change reaches its picture

New clothes are only on the page when the character's own picture shows them: every page is drawn from it.

- **The change marks the picture** (`shared/comic/pictureFreshness.ts pictureMarks`): `jobs.ts withPictureMarks` for an
  edit on the board and for a chosen look, in the same save, and `lookPage.ts markPictures` right after a ready look or
  one from the Library. A character or a place whose picture matched the comic before the change, and does not after it, needs a new one. Marking is free and
  draws nothing. The character's page says so before the change: "the next redraw draws their picture first, then their
  pages. You see one price before anything is drawn." It says that only where it is so (`changeReachesPicture`); for a
  picture that is never marked (below) it speaks of the pages alone. Until the new one is drawn, the old picture is still
  the face beside their name in the chat.
- **The next redraw draws that picture first, then the pages, at one price.** The chip "Redraw the changed pages", the
  board and Approve all read the one quote (`plan.ts quoteRenderPages`), with the character's picture in it, and the run
  draws exactly what it named. A place's picture is not part of a page run: until it is drawn again, its pages describe the
  place in words.
- **Undo takes the mark off** in the same step, and so does typing the old words back. Nothing is owed.
- **A change made while something is being drawn** counts too. A picture that lands in the old clothes, or is put back by
  Stop, is marked when the run ends. A page drawn after the change had no right picture to follow, so it reads as changed
  with the pages from before it (`lookPage.ts drawnWithoutPicture`): the next redraw names the picture and every such page
  in one price, never a second price once the picture lands.
- **A new picture that fails once** is still the same renewal when it is tried again: a page kept from "Page 1 in 4 looks"
  stays current and is not paid for a second time.
- **An older picture the person chose on purpose is theirs.** The mark is set at the moment of a change and only on a
  picture that matched until then. A version they went back to, an upload, their own artwork and a picture from before
  the studio kept a hash are never marked, so none is ever redrawn at their cost.
- **The cover** carries no mark. It is read against the comic (`coverOutOfDate`): when it still shows the old clothes, look
  or title, the chip **Draw the cover again** offers it with its price, and the book is not called done until then. The chip
  waits until every page is drawn and current; drawn earlier, it would be paid for twice (the review lists the cover after
  the changed pages for the same reason). An earlier cover the person went back to is theirs as well: it is remembered at
  that moment (`RenderState.kept`, set by `render_use` when the cover does not show the comic as it is and a later one,
  drawn from something else, waits behind it), so a look at an older cover and Undo changes nothing, and a change made
  afterwards counts for every other cover. A new drawing clears it. Moving people between panels changes no cover: the same people in another order are
  the same cover. The board, the breakdown and the prices read the same answer (`coverMoved`).
- **A chip whose reason is gone** (Undo, or drawn another way since) leaves the reply that offered it: "Draw the cover
  again" and "Redraw the changed pages" never pay for a picture that is right (`chipPolicy.ts isDrawnSince`).
- **A page whose check noted something serious** has its own chip, **Redraw page N** with its price (or **Compare versions**
  when it has two).

### What the Director would change

The page doctor (`shared/comic/ideas/doctor.ts`) reads the pages and says what an editor would: more words than room,
no full-page picture in six pages, an ending that stops mid-scene, a climax as busy as its neighbours, the same layout
three pages running, someone who is never seen again, no quiet page in a long book, one camera distance throughout. It
is deterministic and free, and each idea it can show carries edits the planner already accepted.

- **The card** (`ideas`): up to three (a young creator: one), each with its reason, the pages before and after, Apply and
  Not now. Apply is free with Undo; on a drawn page it reads Approve and the price; an idea that needs new words is sent
  to the Director. Not now is remembered (`settings.notes`) until those pages change.
- **When**: when the person asks ("what would you change?"). A plan that just landed leaves one chip with those words, when
  there is something to say. Never by itself, never on a timer, never with a question open.
- Typing an idea's name makes the change before the Director says a word.
- The ideas are about the **plan**: the Director read the pages' plan and words, not the drawings, and is told never to say
  it looked at them (an instruction to the model; the card's own reasons come from code). What is wrong with the drawn
  pages is the review's answer (§ 6.11, In the chat).
- The Director's prompt asks for a point of view: after a plan or a big change, one sentence on what works and one
  specific alternative.

### Option panels (Gemini-style, pop above the composer)
- **Format**: kind (Comic/Manga/Webtoon/Strip/Storybook), page aspect (a storybook's include "Picture book", 3:4),
  page count (1–40), panels per page (Auto/3–6), lettering (Overlay/In-art), reading direction. The young and simple
  voices open it from "Book shape" in + as **Shape tiles**: Length (the book's three lengths, each with its reading
  minutes) and Kind (Picture book · Comic · Manga), with More options opening this full panel in place. A kids book is
  set up on its own as a turn ends (docs/features/simple-creation.md §14, The right book).
- **Style**: 24 styles (shared/comic/stylePresets.ts) with colour/medium tags; Ink + one colour and Modern mono wash
  for black and white with one accent; or "Describe your own". Library manifest: 98 core images; each style has a
  scene style.<id>, a cast bust style.<id>.cast and a swatch anchor.<id>, all 1K 4:5. Style chips use UK spelling
  (colour, watercolour); the kept v5 style names keep their original spelling. S2a lead decisions (ST-4): the chip
  labels are 'Watercolour', 'Full colour', 'Spot colour' and the owner-named 'Ink + one colour', while the v5 names
  'Storybook watercolor' and 'Cozy anime' stay as stored; the stylePresets contract changes are accepted
  (`StylePreset.tags` is required; the medium tags gain a fifth value, 'pastel'; anchors are 4:5, not 1:1, a prompt
  hash change, with no library rows in production to redraw). `COMIC_LIBRARY_PRESET_BOARD` stays a boolean, off
  (docs/infrastructure/ENV_MATRIX.md); its staged form is deferred. The looks with a real sample picture come first;
  "All looks" shows the rest. How a look is chosen: "Choosing a look" below.
- **Quality**: Draft / Standard / Pro with model nickname, per-page price, speed.
The director can also *open* a panel for the user by emitting an `options` card.
Changing a panel = a `patch` action (instant, no LLM), and the director sees it next turn.

### Choosing a look
One word for it, "look", and one verb, "use". Two ways, depending on whether there is a page to show it on.

- **Before pages are written: the free look picker** (the Style panel, the Style tab, the "Looks that fit" card, the
  Book card's Look tile). A tap uses a ready look; nothing is drawn. The quiet chip is "Pick a look".
- **Once page 1 is written and no page is drawn: "See page 1 in 4 looks"**, one quiet chip with its price
  (`jobs.ts lookStepFor`), the same offer in the Style panel and the Style tab, and the Director's `propose_styles` when
  someone asks for it in words. The reply that wrote the pages carries it beside the Book card, in the seat of **Read the
  pages** (`chipPolicy.ts`); once a look is chosen, Read the pages has its seat back, under older replies too. `shared/comic/pageLooks.ts` names the page and the four looks by one rule for all of
  them: the comic's own look first, then the looks the app has a picture of, best fit first, then the rest. Never in a handmade book, or while the person's drawings lead.
- **Before Approve** the card names the four looks with their sample pictures (`LooksInGate.tsx`). Any of them can be
  swapped, which is free and keeps the price; Approve sends the looks the card shows. The tiles stand in one row (two by
  two on a 320 px phone or with larger text), and the price is on Approve only, unless the approval is over budget. With a
  look in the person's own words among them the card names them all in its sentence instead. An offer always opens this card:
  its `quotedUsd` is 0, which no price passes.
- **What is drawn is the page itself**: the page's own prompt with each look in it, on the comic's own page model, at the
  page's size and price, with the page's checks. The option keeps `pageId` and `pageSig`.
- **The looks card** (`StyleChoiceCard.tsx`, "Page 1 in 4 looks"): two by two on a phone, four in a row on a wide card,
  at the book's shape, each under its look's name. A tap opens a picture large with previous, next and **Use this look**
  (`LookViewer.tsx`, loaded on the first tap); looking never chooses. Looks that did not come out are tried again
  together, as what they were (`lookRetries`). "See 4 other looks" shows the ones this page was not shown in yet.
- **It works the same everywhere.** On the Look tab a picture drawn for this comic opens large too, with **Use this look**
  there. In the Book card's small list a tap uses a look, with Undo. A look over the comic's rating stays behind the veil:
  it never opens large, and only the small Use this look beside it chooses it. One that failed or is still drawing has
  nothing to open or choose. With pages or the cover already drawn each place asks once (Switch to Noir ink?, Switch look,
  Keep); with nothing drawn a look applies at once, with Undo.
- **Choosing posts nothing.** The card marks the look, and one line under it says "Your book now uses Noir ink · Undo";
  another choice rewrites that line. Undo shows only while the newest thing it would take back is that choice.
- **The picture becomes page 1** in the same commit, so it is not drawn or paid again, while the page is still what the
  picture shows (`keptLook.ts pageSigOf`: its panels, who is on it, where it happens and its shape; never the look, its
  colours or the characters' pictures). When the characters' first pictures land later, the page stays current
  (`restampKeptPage`); after the choice the card says that faces may change a little once they are drawn. Characters already
  drawn in the look before get new pictures with the rest of the book, at the price shown ("A change reaches its
  picture"), and the page stays current then as well. If the page changed
  since, or the comic would draw it at another size or on another model, only the look is used and the page is drawn with
  the book.
- **With other pages drawn it asks once**: how many keep the look they were drawn in, and that nothing is drawn again
  until it is asked for. A new look takes the old one's colours and "never draw" words with it; the person's own words
  stay.
- `style.chosen` says whether the person chose (true), or looks were drawn since and wait for them (false). Comics from
  before it have neither, and there a set waits only while the comic has no look (`looksWaiting`).
- **Small samples of one moment** (three pictures of the story, 1K) are still there before the pages are written, on the
  Style tab ("Draw 3 looks") and when someone asks in words. Their card says "quick samples, pages may differ a little".

### The conversation's two widths
Words, questions and the composer sit on one centred measure of 46rem; cards made of pictures (the book, looks, cast,
pages) grow to 64rem (`conversation/measure.ts`). The list fades out at its top edge once it is scrolled and at its foot
while there is more below, so a line or a card is never cut by a hard edge, and "Jump to latest" is a round arrow in
that cleared foot, never over words. Pictures ask for a file the size they are shown, keep their space before they
load, and wait in the book's own colours (`breakdown/bookTint.ts` sets `--ds-art` on the list) instead of a grey box.

### The composer is one row (fx-composer)
The box, then one row at every width and on every device: **+**, the **mic**, then **Send** (Stop, or Stop and Queue,
while the Director works). All of them are round and the same size: 36 px, 44 on touch, 44 everywhere for the young and
simple voices. Their order is the same in every voice, and nothing opened from them covers the words in the box.
- **+ holds everything else** and always opens: Photo library, Saved images, Take a photo (touch), Script or document,
  From a chat, Research for your comic; then the comic's own options, Format ("Book shape" for the calm voices), Art
  style, Drafting, each with its current value; then Voice typing and "Send when I tap Done". Its name says so.
- **The quality chip** sits before Send from 1024 px, where the header has none ("{Tier} · {Model}" from 400 px of
  composer, the tier alone under it), and in any roomy composer below that. The calm voices have a Quality row in +.
- A panel opened from + is anchored to +, keeps its own width (`PopSheet` STRETCH_MIN_PX: a sheet takes its anchor's
  width only from a real field, never from a small button) and gives the focus back to it.
- `composerFit.ts` keeps one question, `composerRoomy`: is the composer at least 400 px wide (measured on its own root,
  never the viewport's). It decides the long placeholder and the words on the quality chip, Queue and Stop drawing.
- **Drafting** is a row of + in hands-on mode, the normal state. A slim line above the conversation appears only while
  the Director leads, is planning or is paused (`DirectorDraftControl.tsx`).
- Phones in landscape (`single-rail`) keep the box and every control on one row (height is the scarce thing there).
- Cards in the conversation size to the column as well: the "Looks that fit" tiles are two across, three once the
  card is 22rem wide, and the empty conversation's starters go two across from 22rem (CSS container queries on the
  card and on the empty state; Tailwind arbitrary `[@container(min-width:…)]` variants). Next-step chips wrap their
  price or usage badge under the label only when the two do not fit on one line, instead of breaking the label letter
  by letter; a short label keeps its badge beside it ("Read it · Free" is one line), and a pending chip's spinner stays
  beside its label (the two are one item; only the badge moves to a line of its own).
- The stream-error banner above the composer: one row on a wide column with a mouse; on a narrow column (under 480 px)
  or on touch the text takes the row and Resync goes under it (✕ stays in the corner); a resyncable error under 360 px,
  or under 480 px on touch (every phone), is one row: the message's own words, as many as two lines hold, then Resync
  and ✕. It never stands in a guess for the message: a refused save reads "Couldn't save your change. That photo is…",
  a page still drawing "Page 3 is still drawing — fit it…". When two lines cut the message its words are a disclosure
  that opens the whole message in place, and the row then lays out as the stacked banner; a message two lines hold is
  plain words with no disclosure. Opening and folding change only the clamp, never the alert's words, so a screen
  reader is not read the alert again and always has the whole message.
Checked by `composerFit.test.ts`, the composer, banner and card tests, and `tests/e2e/layout.smoke.spec.ts` `@composer`
(idle, queued, error and the Ask sheet with the `clip` and `phone-content` checks, and every row of + opening its sheet
whole, on every smoke viewport and smoke-320x568; the states still under the 45 % message-list floor are named in
`tests/e2e/allowlist.json`).

### Voice
Mic in the composer reuses `hooks/useDictation` (private on-device Whisper, or the browser's online dictation).
While you talk, the words heard so far show in the mic's bar (the newest two lines); when the take ends they land
in the box at the cursor (replacing a selection), for you to read and send. **Nothing sends by itself by
default.** Text you type during a take is kept. The first tap ever asks one short question, "How should it listen?":
"With your browser" or "On this device"; the answer is kept on this device and starts the take. After that the mic just
listens, and + › Voice typing opens the settings. "Send when I tap Done" (off by default, in +; shown only while browser
dictation is the chosen engine, the browser has it and the language is English) sends a take only when you tap
Done with browser dictation, and never a message that asks to remove something (`services/dictation/autoSend.ts`);
while it is armed, Done reads Send. A pause, the 2-minute limit, a hidden tab, Esc, a disconnected mic and a take
the browser never finished never send; the private voice model's words always wait. The mic sits at the left of
the toolbar under the text box, so its settings, bar and errors line up with its left edge, open above the whole
composer box (the text stays in view) and stay on screen (`components/chat/dictationPlacement.ts`).

## 4. Architecture

```
client (components/comicstudio)                 server (server/src/comic, routes/comic.ts)
 useStudio ── POST /stream {message|action} ──▶  StudioSession (per project, in-process)
   ▲ applyOps(ops)        SSE events  ◀────────   ├─ director.ts  (tool loop, streams text)
   │                                              ├─ tools.ts     (doc tools → DocOps)
 Board/Conversation render the doc                ├─ jobs.ts      (spend gate + render runner)
                                                  │    ├─ prompts.ts  (compile PageSpec → image job)
                                                  │    ├─ imageClient.ts (OpenRouter Images API / Gemini)
                                                  │    ├─ vision.ts   (QC + balloon layout)
                                                  │    └─ billing.ts  (per-image reserve/settle)
                                                  ├─ writer.ts    (page-script planner, strict JSON)
                                                  ├─ assets.ts    (storage save/load/sign)
                                                  └─ store.ts     (comic_docs table, rev)
```

- **Session**: one in-process `StudioSession` per project (single backend instance):
  holds the doc, serializes mutations (`commit(ops)` → `applyOps` → `rev++` → emit
  `ops` event → debounced persist ≤500 ms, forced flush at turn end). Subscribers =
  active SSE streams for that project. A stream ends when its turn and every job it
  started settle (keeps the container sleepable — no idle open streams, no polling).
  A tab with no stream of its own hears work started elsewhere through one attach stream
  (`{kind:'attach'}`), opened when `GET /projects/:id` says `live` work runs and ended by
  the server when that work settles (live-agent.md §11).
- **Interrupted jobs**: on session load, renders stuck in `queued/rendering` for >3 min
  become `failed` ("Interrupted — retry").
- **Cancel**: `POST /cancel` is scoped to what it says it stops. Each message request runs
  its turn on its own session AbortController (renders capture the controller current when
  they start). While a director turn is in flight it is "Stop the director": that turn's loop
  and the not-yet-started renders it queued stop, and renders an earlier request queued keep
  drawing. With no turn in flight it is "Stop drawing": every not-yet-started render of the
  session stops. In-flight image calls finish and are kept (paid).

### Transport & events
`POST /api/comic/projects/:id/stream`, body `StreamRequest` (`shared/comic/events.ts`).
SSE framing identical to chat (`event: <type>\ndata: <json>\n\n`, 15 s `: keep-alive`,
`X-Accel-Buffering: no`). Events: `hello, ops, delta, activity, urls, error, done`.
Client: `services/sse.ts readSSEStream` + `postStream`. 45 s idle watchdog.

### Endpoints (`server/src/routes/comic.ts`, mounted at `/api/comic` after requireAuth)
| Method | Path | Body → Response |
|---|---|---|
| POST | `/projects` | `{title?, importFromProjectId?}` → `{projectId, doc, urls}` (creates `projects` row + `comic_docs` row) |
| GET | `/projects/:id` | → `{doc, urls}` (owner only) |
| POST | `/projects/:id/stream` | `StreamRequest` → SSE |
| POST | `/projects/:id/cancel` | → `{ok}` |
| POST | `/projects/:id/urls` | `{paths}` → `{urls}` (owner; paths must belong to the doc) |
| GET | `/models` | → `{models, tiers, presets}` |
| GET | `/caps` | → `{caps}`: the signed-in person's own caps before any comic is open (New comic); `Cache-Control: private, no-store` |
| GET | `/public/:id` (mounted before requireAuth, optionalAuth) | → `{doc (sanitized: no conversation/spend/gate/memory/source), urls}` when `projects.is_public && !is_forced_private` |

### Persistence
New table `public.comic_docs(project_id uuid pk → projects.id on delete cascade,
user_id uuid, doc jsonb, rev int, created_at, updated_at)`, RLS on, owner SELECT only;
writes are server-only (service role). `server/sql/comic_docs.sql` also extends
`collect_active_image_paths()` with every `path` string in `comic_docs.doc`
(`jsonb_path_query(doc, 'lax $.**.path')`) so the 45-day asset GC never deletes a
studio asset. The `projects` row stays the listing record: the server mirrors
`name`, `updated_at`, and a minimal legacy-compatible `state` (`studioVersion: 4`,
empty legacy arrays, `coverImageId` = cover or page-1 asset, `overview` = logline). `server/sql/comic_docs_listing.sql`
adds `comic_docs.listing` (jsonb): the saved `workspaceActivity` summary and four scalars (gate, plan and draft status,
the last card's type), written by a `before insert or update` trigger from the doc being written, so My comics lists
every comic without opening (and decompressing) any doc (`docs/features/my-comics.md` §1).

**Canonical hashes (back-compat F1, v5).** Postgres `jsonb` reorders object keys on save (shorter keys first), so a
hash of `JSON.stringify` in memory order changed after a reload and drawn pages read "Out of date" for nothing. Every
hash that decides staleness or "changed since" now serialises with `stableStringify` (`shared/comic/hash.ts`: keys
sorted at every depth, array order kept): `pageSpecHash`, `sheetSpecHash`, `placeSpecHash`, `coverSpecHash`,
`planInputHashOf`, and the publication's `contentFingerprint` (`server/src/comic/publication/snapshot.ts`). The
hashed tuples themselves are unchanged.
- **Load-time legacy acceptance.** A doc stamped before F1 is repaired once per load: `session.ts recoveryOps` runs
  `legacySpecHashOps`, which tries a bounded set of likely key-order variants of each non-canonical render (and the
  plan input hash) with the pre-F1 serialisation. On a match it writes a server-only render patch with the
  canonical hash, so nothing is redrawn, re-quoted or charged; no match stays stale, honestly.
- **Publication.** `fingerprintMatches(doc, languages, stored)` accepts the canonical fingerprint or the pre-F1
  `legacyContentFingerprint`, so a link published before F1 does not show "Update the published version" after a
  reload. The next publish stores the canonical form. A legacy hash stamped in a session whose keys were later
  reordered can still read "behind" once; republishing clears it ($0, cosmetic).
- **Release order.** Ship the v5 server and client together (a cached old client computes the pre-F1 page hash
  until it reloads), and cut over only when v5 replaces production: once v5 has re-stamped a doc, older v4 code
  reading the same row would show those pages as out of date (cosmetic, $0).

### Keys, routing, billing
- Keys from `req.apiKeys.providerKeys` (`openrouter`, `gemini`), already governed by
  `X-Allowed-Sources` + account BYOK. Prefer OpenRouter (platform key in prod), else
  Gemini direct. No key → a clear notice card ("Connect a Gemini or OpenRouter key").
- **No silent cross-model fallback.** A page renders on the model its tier resolves to;
  failures retry the same model (2 attempts, backoff on 429/5xx), then mark failed.
- **Billing per call**: `billing.ts` wraps `reserveForOperation/settleReservedOperation/
  releaseReservedOperation` with a per-call request clone (`Object.create(req)`) so
  parallel images never share `req.usageReservation`. Operations:
  `comic.image.{style|sheet|page|edit|cover}`, `comic.text.{director|writer|vision}`.
  Settle with provider-reported `usage.cost` when present. Release on every failure.
  Allowance/credit denials become an error notice card, never a silent stop.
- Every paid call also appends a `SpendEntry` (byok flagged) → the header chip and
  spend breakdown are always truthful, including BYOK.

## 5. Models

Registry: `shared/comic/models.ts`. Tiers:

| Tier | Pages | Sheets | Cover | Price/page (provider) |
|---|---|---|---|---|
| Draft | Nano Banana 3 @1K | 1K | NB 3 @1K | $0.034 + thinking |
| Standard (default) | Nano Banana 3 @2K | 2K | NB 3 @2K | $0.050 + thinking |
| Pro | Nano Banana Pro @2K | 2K | Pro @2K | $0.134 |

Draft and Standard follow the default model (`COMIC_DEFAULT_IMAGE_MODEL`, Nano Banana 3); quotes allow $0.0075 an image
for its thinking. Style options are always the default model @1K. Text roles (`server/src/comic/textModels.ts`, env
overridable): director `COMIC_DIRECTOR_MODEL` = `google/gemini-3.8-flash` (fallbacks
`anthropic/claude-sonnet-5.5`, `openai/gpt-6-luna`); writer `COMIC_WRITER_MODEL` =
`anthropic/claude-sonnet-5.5` (fallbacks `google/gemini-4-argon`, `google/gemini-3.8-flash`);
vision `COMIC_VISION_MODEL` = `google/gemini-3.8-flash`. Gemini-direct equivalents
strip the `google/` prefix. **The client's `X-Text-Model` is ignored** for these roles
(it is what put planning on free/coding models before).

Reference budget per page job (from `refs` caps):
- characters ≤ `refs.characters` (NB 3 and 2.1: 4, Pro: 5) — the page's lead/support cast
  ranked by panel appearances. Extras are described in words until they have a sheet; an on-page extra (not a
  prop) with a ready sheet or photo is attached within the character slots on every page it appears on. The cast
  card says "Described in text" / "Picture ready" ("Waiting to draw" / "Drawing…" while a picture the person asked for is
  being drawn), and the
  director's summary "text only" / "sheet ready". An extra's own page says "Extras are described in words until they
  have a picture. Once drawn, it is used on every page they are on."; an extra it calls an Object (a prop) says "Extra
  objects are described in words on pages, never with a picture. Make it Support to use one."
- style: Pro → board + up to 2 user style refs as style refs; others → board as an object ref.
- objects/places ≤ remaining `refs.objects`: place sheets used on the page, then the
  previous page (continuity) last.
- total ≤ `refs.total`.

Cost & model insights (v5, `components/comicstudio/insights/`): the Pages tab lists every drawn
image as a stacked row and switches to two columns at the named `medium` screen (600 px). The
spec said 480 px; the lead accepted 600 px (2026-10-29) because arbitrary `min-[…]:` screens do
not work in this Tailwind config and the ordered screen list (`tests/config/appShell.test.ts`)
has no 480 px step. Between 480 and 599 px the rows stay stacked, which never overflows.

### 5.1 Model lock, preflight and recording (v5)

One comic, one image model. The table above is what an **unlocked** comic draws with; once it is locked, a
tier only picks the resolution on the locked model.

- **Lock.** The server locks the comic (`doc.imageModel`, `origin: 'first_render'`) in the same op batch as the
  first comic image (sheet, place, page, cover or edit; style swatches do not lock). Legacy comics get the lock
  they were drawn with (`deriveLock`, persisted with the next image commit). Every job resolves through
  `resolveImageJob(kind, tier, override, lock)` and `jobs.ts` refuses, with no provider call, any job whose model
  is not the lock (`MODEL_LOCKED`, logged as `comic_model_lock_violation`). Jobs never switch models: not on a 429,
  an outage, a safety retry or a tier change.
- **Who can change it.** Only the user, through the picker's confirm (`change_image_model` with `ack`, the redraw
  scope and the quote they saw). The server re-checks pickable, plan access, transport, fit (4:5 on GPT Image is a
  block), no active run (409 `RUN_ACTIVE`), the redraw quote (outside 15 % + $0.01 → a requote, nothing switched)
  and the budget, then writes the lock and a `changes[]` entry and posts the switch notice with "Redraw them" and
  "Switch back" chips. Before the lock, `settings.imageModelOverride` is only a preference; after it, a settings
  patch that would change the model is refused (409 `MODEL_LOCKED`). The director has no tool that changes the
  model and cannot change the tier of a locked comic; it explains options with `model_options` (real prices,
  characters held, redraw cost) and offers the picker chip (`suggest_model`).
- **When the studio picks the model.** A key that is not served the newest everyday model yet gets the one before it, for
  the qualities that draw on it (`settings.imageModelStepBack`, `shared/comic/stepBack.ts`). Pro still draws on the model
  Pro names. A model the person picks holds at every quality.
- **Preflight.** Before any spend reserves money, `preflightImageRun` (`server/src/comic/models/health.ts`)
  reads the process health port (OpenRouter's free public endpoint status, cached 3 min, plus our own outcomes).
  When the locked model is down on every route this account can use, nothing starts and nothing is charged: the
  action answers `blocked` and the conversation gets one `model_outage` card (origin `preflight`) with real
  alternatives. An upstream 429 mid-run ends with the same card and "Try again" / "See other models" chips; a model
  this comic can no longer use (access lost, retired, no transport) fails honestly with "See other models".
- **Prices.** Gates, reservations and the model change (`jobs.ts`, `actions/models.ts`) read the request's
  PriceBook (`ctx.prices`, built on the first quote and memoised per request): the live OpenRouter price, or our
  observed median when it is higher, plus QC, × the platform markup unless the user's own key pays. Chips on free
  actions wait up to 800 ms for it, else quote the registry list. `model_options` builds the same live PriceBook for
  its numbers. Gates re-quote before anything is reserved, so money stays safe.
- **Lock-aware quotes everywhere.** The shared quote helpers derive the lock from the doc themselves:
  `shared/comic/plan.ts` `quoteRenderPages`, `unitPrice` and `estimateDocJobs` price on `quoteLockOf(doc)` (the
  persisted `doc.imageModel`, else the legacy `deriveLock`), with the tier only picking the resolution, exactly as
  `jobs.ts resolveJobFor` draws. So a comic locked to Nano Banana Pro quotes Pro in the breakdown card and tool, the
  plan card, the Pages tab, the cast card, every next-step and "Try again" chip (`replies.ts estimateOf`), the $0
  intents (`intents.ts`) and the director's DOC SUMMARY, with no call-site change. A caller can pass `lock: null` to
  price a what-if on the unlocked tier model. `BookSummary.pricing.locked` is true when the comic is locked (or has
  an explicit override). Every other display quotes and names the locked model too: the board's draw and sheet
  prices and its "drawn with / will draw on" model names (`boardModel.ts`), the style panel's boards, the format
  panel's redraw quote and "≈ $X to draw all N on {model}" line (`unitPrice`, so it matches the breakdown card),
  the renders card's sheet, style and cover retries, the languages tab and the server's translated-edition overlay
  and textless-cover quotes (`i18n/index.ts`), all through `estimateDocJobs`. Reference slots follow the lock as
  well: the refs badges (`refsModel.ts`), the refs tool's sheet photos (`tools/refs.ts`), the writer's per-page
  cast limit (`writer.ts`) and the page check's estimate of an unsized page's shape (`vision.ts`) resolve the page
  or sheet model with `quoteLockOf(doc)`, as the prompt compiler does. Chip quotes outside a gate use the registry
  list; the gate's PriceBook re-quote is still the price that is reserved.
- **Recording.** Every image attempt, paid or failed, writes a SpendEntry and a fire-and-forget
  `comic_image_calls` row (route, provider, resolution, references, outcome, provider-reported cost and model
  version) and bumps `model_usage_monthly`. Recording never blocks or fails a job; until
  `server/sql/comic_image_calls_model_version.sql` is applied the row is written without `model_version`.
- **Model Lab** (Admin → Model Lab, `server/src/comic/models/lab.ts`): the owner's paid checks (D1–D4) run only on
  an explicit admin click, one provider call per click, under a hard $2 per UTC day cap reserved atomically in the
  database before the call. A call that reached the provider is also a `comic_image_calls` row.
- **Model Lab P1 · Pro pages A/B** (Ship 1, the `COMIC_LAYOUT_GUIDE` decision, PD-8): the owner's 3 golden pages
  (b4b5774f pages 2 and 4, f8312c86 page 1) are each drawn twice with everything else the same, layout guide off
  and on, and each drawing gets one page check (beats matched, panels drawn, art crossing a border). The pair is
  shown blind as A and B; the names appear after the vote, and a voted pair is final (its arms can't be drawn
  again). After the vote the owner marks, per side, whether the drawing copied the guide's lines. The beats tally
  and that guide-lines mark are the two inputs to the decision: turn `COMIC_LAYOUT_GUIDE` on only if the guide-on
  pages bind their beats better and never copy the guide's lines.
  - Off until the server switch `COMIC_LAB_AB_BUDGET_USD` is set; its value is the A/B's limit, never above the
    hard cap `LAB_AB_HARD_CAP_USD` ($1.20), shared across days and with part 2 (P2). Every run also counts against
    the $2 day cap.
  - A/B runs reserve only through `comic_model_lab_reserve_ab` (`server/sql/comic_model_lab_pro_pages.sql`, applied
    after `comic_model_lab.sql`; that file's check-id list includes P1/P2 and its `comic_model_lab_reserve` refuses
    them). The reservation leaves headroom because the quoted reference cost is approximate: it reserves against
    `limit − images × LAB_AB_REF_ALLOWANCE_USD` ($0.004 per image).
  - Before the paid call the arm asserts the comic's model lock, withholds blocked, quarantined and not-yet-checked
    uploads (`shared/comic/sendable.ts`, the same helpers as the runner), and skips the page check when the drawing
    couldn't be stored. Runs and votes reuse the lab's endpoints and vote table (pair ids `p1-…`).
- **Tests never reach the network.** `tests/setup.ts` refuses any fetch to a real host and fails the test that tried.
  Server tests that build a real context install `__setModelHealthForTests(fakeModelHealth())` and pass registry
  prices (`testContext()` in `orchestrator.fakes.ts` does both).

## 6. Prompts (the craft)

All prompts are compiled server-side from the doc (`prompts.ts`, pure, unit-tested).
Principles: positive, concrete language; one source of truth per fact (no triple
repetition); every reference image labeled by index; short negative list only where it
matters; no blanket "no text" on pages lettered in-art.

### 6.1 Reference legend (all image jobs)
OpenRouter Images API takes `input_references` in order; Gemini direct interleaves a
text part before each image. Either way the prompt carries the legend:
```
REFERENCE IMAGES (in the order attached):
Image 1 — CHARACTER SHEET: MAYA. Match her face, hairstyle, body type, outfit and colors exactly.
Image 2 — CHARACTER SHEET: ARJUN. Match his face, beard, build, outfit and colors exactly.
Image 3 — LOCATION: SPICE MARKET. Match architecture, props and palette.
Image 4 — STYLE BOARD. Match its rendering style, line quality and color treatment (not its content).
Image 5 — PREVIOUS PAGE. Keep lighting, outfits and props continuous with it (not its layout).
```

**Loading the references (fx-writer).** Before a job reads its references, the runner asks for all their storage
locations in one lookup (`AssetStore.locate`: one `comic_private_art_scopes` call for every older-art key not already
in memory). A location that can't be verified (a database error, the 5 s timeout, the "inconsistent scope" 55000), or
a download that fails or times out (a storage 5xx, the 30 s download limit), is never a missing reference: the job
stops before anything is reserved with "Couldn't load the references for this page. Nothing was spent — try again."
(the cover and other drawings say so in their own words). A panel fix's own page image is held to the same rule. A
reference that is really gone (404) is still left out and the job recompiled so the labels stay aligned. Bytes already in memory answer first
under either bucket key (a cutover copies a legacy key byte for byte), previews included (a preview made from bytes in
memory needs no location lookup, so a lookup hiccup can't fail it), and a "not migrated" answer is reused by reads
for a minute (`legacyArtLocation.ts`; writes, signing and routes always ask). A public 404 on older art drops that
answer and asks again, so art cut over within the minute is read from the private bucket.

### 6.2 Page
```
Create one finished comic book page as a single image: a {kind} page, {aspect} portrait,
{color sentence}. It must look like a professionally drawn and colored published page.

ART STYLE — apply identically in every panel:
{style.spec} {palette sentence} {linework sentence} Never: {avoid list}.

{reference legend}

CAST ON THIS PAGE — keep every identity distinct; never merge, swap or duplicate people:
- MAYA (Image 1): {look.summary}; {hair}; {outfit}; {marks}.
- ARJUN (Image 2): …
- VENDOR (no reference): {look.summary}   ← extras: described in words until they have a ready sheet

PAGE LAYOUT — {n} panels, read {left-to-right, top-to-bottom | right-to-left (manga)}:
{page.layout}
Clean white gutters between panels, crisp black panel borders, no panel overlaps unless stated.

PANELS:
Panel 1 — {size}, {shot}{, angle}. {place name}: {action}. Characters: MAYA (left), ARJUN (right). Mood: {mood}.
Panel 2 — …

LETTERING (overlay): Do not draw any text, letters, speech balloons, captions or sound
effects. Leave natural empty space near the top of each panel for balloons that will be
added later; keep faces and key action out of that space.
LETTERING (in_art): Letter the page like a professional comic: speech balloons as white
ovals with black borders and a tail pointing to the speaker; thought balloons as clouds;
captions as rectangular boxes; sound effects as bold display lettering integrated into the
art. Use a clean comic lettering font in UPPERCASE. Spell every line exactly as written:
  Panel 1 — MAYA (speech): "…"   CAPTION: "…"
No other text anywhere on the page.

Consistency: each character keeps the same face, hair, outfit and colors in every panel,
matching their reference sheet. Only the characters listed for a panel appear in it.
```

### 6.3 Character sheet (3:2 landscape)
```
Character model sheet for a comic, one image on a plain light-grey background, no text,
no labels: {NAME}. Left to right: full-body front view, full-body three-quarter view,
full-body side profile — same outfit in each. Bottom-right: three head close-ups
(neutral, smiling, angry). Even studio lighting, clean edges.
Identity: {age} {gender}, {build}. Face: {face}. Hair: {hair}. Eyes: {eyes}. Skin: {skin}.
Outfit: {outfit}. Colors: {palette}. Props: {props}. Distinguishing marks: {marks}.
Art style: {style.spec}
{legend: author's reference photos/drawings first ("match the face and features"), then style board}
```

### 6.4 A look (a small sample: 4:5, NB 2.1 @1K; a page: that page)
A look with a `pageId` is the page's own prompt (6.2) in that look, at the page's model, shape and size ("Choosing a
look"). A small sample is a single key-moment illustration of *this* story in the candidate style:
```
Style test for a comic: one striking, cover-quality illustration of this moment:
{premise/logline-derived key moment}. Feature {lead look.summary} (no specific likeness
required). Rendered in this exact style: {option.spec}. No text, no letters, no logos.
```

### 6.5 Page edit
References: Image 1 = current page (clean), Image 2 = the same page with the area to
change outlined in red (only when a region is given), then the cast sheets involved.
```
Edit Image 1, a finished comic page. Change only this: {instruction}
{region: "The area to change is outlined in red in Image 2 (in panel {n})."}
Keep everything else exactly as it is: page layout, panel borders, every other panel,
characters' identities and outfits, lettering, colors and art style. Do not add a red
outline to the result. Output the full page at the same framing.
```

### 6.5a Panel fix (dr-panelfix)
One panel drawn again in the same hand (`fix_panel`; `docs/features/pro-edit.md` § 11 Fix one panel).
`prompts.compilePanelFix` is §6.5's bounded-crop branch run as the `'panel'` job (the comic's model one resolution
step down). The runner cuts the panel's verified rectangle with a little context (`raster.cropForPanel`), so
References: Image 1 = that crop (`__panel__`, labelled PANEL TO FIX), Image 2 = the whole page for continuity only
(`__page__`, CURRENT PAGE), then the panel's cast sheets and, when the person's drawings lead, the best drawing
(`sampleSet`).
```
{fix:    "Edit Image 1, a bounded comic panel crop. Change only this: {instruction}"}
{redraw: "Draw panel {n} in Image 1, a bounded comic panel crop, again as a new take of the same moment: {instruction}"}
Only change panel {n} inside Image 1: left {l}%, top {t}%, right {r}%, bottom {b}%. Keep the surrounding
context and framing fixed. Image 2 is the full page for continuity only.
Continuity context only — previous/next panel {m}: {action}. Do not redraw this neighboring panel.
Keep everything else exactly as it is … Output only the complete Image 1 crop at the same framing; never
output the full page or add panels.
```
A chip's words are fixed per fix (`shared/comic/panelFix.ts`); "say what's wrong" sends the person's words, screened
like an edit. The result is pasted back inside the panel's cut only (`raster.pasteIntoCut`), so the gutters, the
other panels and any overlay lettering keep their pixels; the new version saves with `origin: 'edit'` and
`parentPath`, and the page check runs again for that panel only (`letterPage {panel}`: balloons untouched, no
re-panelize). A panel without verified edges is refused before any spend.

### 6.6 Cover
```
Comic book cover, {aspect} portrait, published-quality. Title lettering at the top:
"{TITLE}" in bold display lettering that fits the genre ({genre}); {tagline line}.
Hero image: {direction or key moment}, featuring {lead cast with Image refs}.
Art style: {style.spec}. Spell the title exactly; no other text except an optional small
issue number.
```

A **textless cover** (`cover.lettering === 'overlay'`, or the one-time `render_cover {textless:true}` redraw) asks for
no text at all and keeps a calm band where the typed title will sit. Its prompt never shows the model the title's
words: the key-moment fallback says "a defining moment from a {genre} story" without "called …", and a whole-word
mention of the title in the logline, premise or script excerpt becomes "this story" (`prompts.ts` `keyMoment(doc,
{ untitled })`, `withoutTitle`). The typed title (`CoverTitleLayer`) is drawn wherever the studio or a reader shows
the current cover: the board's Cover card, the page, immersive and scroll readers, and the current version in the
cover's version stack (older versions may be painted, so they stay bare), plus every export. Library, gallery and
shelf cards still show the stored art only.

### 6.7 Writer (page-script planner) — system prompt essentials
"You are a veteran comics writer and editor…" Craft rules: every page ends on a
turn-hook; establishing shot when a scene changes; vary shot types (no more than 2
same-size shots in a row); 1 splash max per 6 pages; action is *visible* (no
inner-monologue in action fields); dialogue ≤ 25 words per balloon, ≤ 3 balloons per
panel, ≤ 210 words per page; captions only when they earn their place (time/place,
voice-over) — silent panels are good; respect the 180° rule within a scene; ≤ `refs.characters`
recurring named characters per page; speakers must be in the panel's cast; panels per
page from `format.panelsPerPage` (auto: 3–6 by pacing); layout string as a row
blueprint; obey brief notes and the user's script faithfully (do not invent major plot
beats when a script is provided; adapt, compress, never contradict).
Output: strict JSON schema `{pages:[{n, summary, layout, turnHook, panels:[{n,size,shot,
angle, action, castIds, placeId, mood, lines:[{kind, speakerId, text}]}]}], newCast?:
[{name, role, tier, look:{summary,…}}]}`. Validated server-side: unknown castIds dropped
(or mapped by name), speakers forced into cast, counts clamped, ids assigned. Pages and panels follow their
declared `n` when every entry has its own (the listed order otherwise). The user message carries the whole style
(`STYLE (keep it consistent on every page): name — spec`): the name up to 80 characters and the spec whole, up to its
stored 2,000. The source keeps its own 60,000-character limit (`WRITER_SOURCE_LIMIT`); nothing else in the message
is cut to make room. The free re-plan ("Nothing changed since the plan was written", `planInputHashOf`) fingerprints
the story inputs (brief, cast, places, source, format), not the style, so a plan stamped before a look change keeps
it: a plan re-staged for a new look is asked for in words ("plan again for the new style").

**Exact page counts (fx-writer).** A whole plan has exactly `format.pageCount` pages, and nothing is padded or lost
to get there:
- `completeStructured` takes a `mustFix` check (the page count). The count leads the repair round's problem list.
  When the repaired reply is still wrong, one targeted call (marked as a repair) sends the brief, the latest reply
  and only the count back ("re-pace every beat; never repeat one to fill a page, never leave one out"). It also runs
  when the repair round's call failed (a timeout, a provider error), since nothing was repaired yet. The latest
  reply with the right count wins.
- Long plans (outline first): the outline gets the same check. `fitOutline` no longer pads with
  "(continued — let this beat breathe)" copies or folds extra beats into the last page; a wrong count is a
  `needsRepair` result and nothing is written against it. The outline is binding (each page's continuity is read by
  its number), so the written pages are never re-paced: a chunk page with no usable panels makes that chunk's reply
  unusable (its repair round asks for that page again on its own outline beat, never for the whole plan's re-pacing,
  else the chunk fails), and a book that still comes back short fails with the message below.
- A short plan (≤ 6 pages) still off after the targeted call: `enforcePageCount` splits the fullest pages or joins the
  lightest neighbours that fit in 9 panels (real panels only, with a plan note: "The writer wrote 2 pages, so the
  fullest page was split to make exactly 3."; "two neighbouring pages were joined" for one extra page). It never drops
  a page.
- If the count still can't be reached, the plan step fails and changes nothing: "The writer couldn't pace the story
  into exactly 12 pages this time, so no pages were changed. Try again, or choose a different page count." A repair
  call that was refused (no credit, the budget cap, a draft that changed or stopped) reports that refusal instead, and
  a targeted call that failed (a timeout, a provider error) reports that failure: the count was not the problem.
- Rewrites of chosen pages keep their pages by id and never need the count repair.

**Composed pages (LAY-1).** On a book with a page family (`format.layoutFamily`, set on a new comic where composed
pages are on for the person, `composedPagesOn`: admins at release; never on an import or a handmade book) the writer no longer writes a row blueprint. It names each page's moment, `beat` (open,
establish, talk, build, action, reveal, quiet, montage, turn, climax, close), and may name one `composition` from a
MENU of up to 10 ids that fit the family and the panel count; the row rules are replaced by one pacing line.
After the plan is written, the chooser (`chooseCompositions`, seeded and repeatable) picks each page's layout for its
beat under the hard rules (never overfull while a fitting layout exists, never the same page twice in a row by
`differs`, a rare layout at most once in 4 pages, a page that opens a new place starts on a full-width establishing
slot, kids in the Picture book, Quiet and Classic families at energy 3 or less), never changes a page the person
chose, a drawn page, a page drawing now or a page laid out by hand, and writes one plain why clause per page.
The chooser has no line of its own: the writer's activity line reads "Writing the page plan and its layouts" on a
composed book. Books with no family keep the legacy prompt byte for
byte. The full contract: [page-compositions.md](page-compositions.md).

### 6.8 Director — system prompt essentials
Persona: a warm, decisive comics editor + art director. Rules:
1. **Capture first.** Every concrete idea the user states goes into the doc via tools
   in the same turn (brief, notes, cast with full look fields, places, format, style).
   Never ask for something the user already said. A question changes nothing, and nobody is taken out unasked
   ([live-agent.md](live-agent.md) § What a message may change).
2. **One question at a time**, always with `ask_user` options (2–5 chips) so the user
   can tap; propose a sensible default rather than interrogate.
3. **Default forward motion**: idea → style → cast sheets → plan → render. Suggest the
   next step in `suggestions`.
4. **Plan before pixels**: never render pages without an approved plan unless the user
   explicitly asks to skip. Work of two or more steps goes through `propose_work_plan` (one card, one Approve), and
   the Director never spends beyond the approved plan. Pages already written are asked about first (§ Writing again).
5. **Money**: spend tools return gate results; when gated, tell the user the estimate in
   one line. Never claim something rendered that didn't.
6. Brief replies (≤ 80 words) unless the user asks for depth. No markdown headings.
Each turn the model receives: compact doc summary (brief, format, style, cast with ids,
places, page plan headlines + render statuses, spend, open gate), `memory` (older
conversation summary) and the last 14 messages. On a composed book the summary's `Layouts:` line names the family and
variety and says the Director lays out every page itself and never asks; `ask_user` refuses a layout question unless
the person asked to choose one, and the three free layout tools (`set_page_layout`, `shuffle_layout`,
`arrange_book`) answer layout asks in chat with a `layout_change` card and its Undo
([page-compositions.md](page-compositions.md) §7).

### 6.9 Vision QC + balloon layout (per rendered page)
Flash-class vision model, image + page spec → strict JSON:
`{panels:[{n, box:{x,y,w,h}}], issues:[...], textFound:[...], characterCountOk, balloons:
[{lineId, x, y, w, tailX, tailY}]}` — balloons placed inside their panel, near the
speaker's head, never covering faces/hands/key action, top-to-bottom in reading order.
Fallback (vision unavailable): even grid boxes from the layout + top-of-panel stacking.

**The page check, version 2 (Program 5 P5-QC, `COMIC_QC_V2`: off | admins | all; off = today's request and report).**
Read once per page check in `jobs.ts letterPage` (`p5Flags.ts`; `admins` needs the request's caps to say admin).
The same single call, with no extra image, about 100–250 more output tokens (≈ +$0.0004–0.001 a page, ≈ +$0.01 a
10-page comic; `QC_V2_TOKENS` (60) + `QC_V2_TOKENS_PER_CHARACTER` (40) per drawn character on the token cap; one
acting entry is about 30–40 tokens):
- **Marks that never collapse.** keepOut boxes, heads, panel boxes and balloons each read on their own coordinate
  scale (a reply with a 0–1000 face box and 0–1 heads no longer divides the heads by 1000), and a head under
  `MIN_HEAD_COORD` (0.005) is dropped. When the guard had to drop a head, an edit or panel fix keeps the marks of the
  version it was made from (`lastTrustedMarks`: the history entry at `render.parentPath`, only when its heads are
  real), so a balloon tail never aims at the page corner. Only what was lost is replaced (`mergeTrustedMarks`): a
  panel whose head was dropped takes the parent's heads and face boxes for that panel, a group whose scale could not
  be read takes the parent's group; good fresh marks elsewhere stay. A fresh drawing keeps only what survived.
  (Known limit: the panel an edit targeted is not recorded, so if its own head is dropped it also falls back.)
- **Acting and direction.** The script the inspector reads gains one `Direction:` line per panel (mood, angle, the
  sides the script asks for, any per-character expression and gaze). The rubric asks for expression against the
  panel's mood, eyelines, left/right against the script, landmark sides, iconography slips and inscriptions as
  issues, and two new answers: `acting` (per drawn character: expression, gaze, facing, side) and `inscriptions`
  (text plus script). The software compares the sides with the script ($0, `scriptSidesOf`: the panel direction's
  `pos`, else the action's own words about the frame — "on the left", "at left", "from the right", "in the lower
  left", "in the left foreground"; never a possessive like "at his left shoulder" and never ordinary English like "at
  the right moment", "a lamp in the left hand" or "on the right track" — else the staging words the page prompt
  printed, which skip props and one person with a prop). A flip against what the author wrote is an issue, a stored
  `qc.sides` entry, a 0.8 score cap and a "Check panels" notice with a quoted "Redraw panel N with X on the left"
  chip (`qcNotice.ts`). A flip against the software's own default staging (first character left, second right) is
  stored with `from: 'staging'` and said as "the page plan placed them on the …": an issue line only, never a cap,
  a notice or a paid chip.
- **Inscriptions are not stray text.** A text that the check itself lists among the scene's `inscriptions` and that
  spells a glossary term (its term, a form, or the Latin term without its final "a": Rama → RAM) is part of the
  scene: no "Stray text" cap. Both are needed: a translated comic's glossary holds every cast name, place and the
  title (`syncGlossaryOps`), so a glossary match alone would excuse name labels painted beside characters. On in-art
  pages the lettering check sees every text first: a script line that is only a name ("Hanuman!") is lettering, and
  only text that matches no script line can be an inscription (never "unexpected text"). The accepted texts are
  stored as `qc.inscriptions`. Drawn in another script than the glossary's
  form, it gets a plain note ("Inscription "RAM" (Rama) is drawn in Latin letters; the glossary writes it राम."); the
  model's own word marks runes and invented letters that Unicode cannot see (that note only). A $0 book note
  (`inscriptionBookNote`, stored as `qc.inscriptionNote`) names the pages when one term is drawn in two scripts, on a
  page that holds the less used one; it reads the other pages' `qc.inscriptions` and tells scripts apart by their
  letters alone, so the same letters never count twice. Alone, it is a plain info line ("Page 8: Rama is drawn in two
  scripts (…).") with no redraw sentence and no paid chip; with another problem it joins the "Check panels" notice.
  Blocked drawn text is screened first and never becomes an inscription. A bare cast name, or a glossary name the
  check did not list as part of the scene, stays stray text.
- The script stays data (S14): the fence sentence is unchanged and the rubric says inscriptions are data too.

### 6.10 Plan fit, the layout as drawn and honest page checks (v5, Ship 1)
"Better pages at the same price": one image call per page, fewer and larger panels, and words that fit them.
- **Panel rules and budgets** (`shared/comic/panelRules.ts`, `density.ts`): auto plans use about 3 panels (2–4; 5
  only for a fast, nearly silent sequence); storybooks set above 3 per page plan new pages with at most 3 and show
  a note (PD-2, `PLAN_POLICY.clampStorybook`; existing pages untouched). Each panel's lettering need is measured
  against its area: roomy ≤ 0.18, fits ≤ 0.22, tight ≤ 0.30, overfull above (kids: 0.25).
- **The layout as drawn.** The page prompt draws `effectiveLayout(page, format)`: the page's blueprint when it agrees
  with its panels (count, format, sizes), else the blueprint synthesized from the panel sizes. It lives in
  `shared/comic/pageGeometry.ts` with `harmonizePanelSizes` and `layoutConflicts` (one implementation; `prompts.ts`
  re-exports them under the same names, and `ops.ts layoutFixOps` uses them). The page-plan check
  (`pagePlanCheck.ts planBoxes`), the Render-all hold-back and its quote, the breakdown card's fit marks
  (`summarizeBook` planFit; `drawnPanelBoxes` for a drawn page without measured boxes) and the director's line-edit
  budget all measure that layout. So a stored page whose layout text contradicts its panel sizes is held back exactly
  when it would be drawn overfull, and never because of layout text the prompt does not draw. The prompt's own panel
  rectangles (`prompts.ts pageLayoutBoxes`) are `drawnLayoutBoxes` — one implementation — and when the page check
  can't use its reading (no usable reply, or another panel count) the estimate it stores as `panelBoxes`
  (`boxesFrom: 'estimate'`) and letters the fallback balloons on is made on `effectiveLayout` too (`vision.ts`).
- **The Render-all hold-back** (PD-1, `PLAN_POLICY.holdBackOverfull`; `server/src/comic/planCheckGate.ts`): applies
  only to "Render all" (`render_pages` with no explicit `pageIds` and no `force`). An overfull page that Render all
  would draw is left out of the run AND its quote; it is never refused. The notice ("Page 2 is held back: panel 3 has
  70 words in 22% of the page …") carries fix chips, free first:
  - "Use the layout that fits" — a free patch from `layoutFixOps`: the blueprint plus panel sizes that agree with
    it (a bare layout patch would be drawn as the old layout). Offered only when the page really fits once applied.
  - "Draw page N anyway (with the rest)" next to an open price for every page (an older comic's gate): that same Render all with the page added
    to `render_pages.drawOverfull`, quoted for the whole run, so it extends the open gate instead of replacing it.
  - "Draw page N anyway" after a run, or when nothing else is left to draw: that page alone (`pageIds: [id]`),
    quoted. Explicit page draws and forced new takes always pass through the gate unchanged.
  A spend retires an open `render_pages` gate only when it draws every page that gate would still draw (and its
  cover), so a single-page draw never silently drops the other pages' approval. The gate itself is stored bound to the
  pages it draws (`bindSpendAction`: held-back pages left out, no `drawOverfull`, no chip quote), and the breakdown
  posted with it is scoped to those pages, so the user sees exactly what they approve; the held-back notice beside it
  is where "Draw page N anyway (with the rest)" lives. The breakdown card shows held-back pages in red with the same
  free fixes and, outside a gate, "Draw anyway" (`summarizeBook(…, { drawOverfull })` re-quotes). The Pages header
  and the plan card quote Render all the same way (`holdBack: {}`), count what it draws ("Render 4 pages") and say which
  pages wait and why; when every page left is held back the header has no draw button or price, only that line, the
  free layout fix when one exists (`shared/comic/layoutFit.ts`, shared with the breakdown card) and "Open page N"
  (`board/HeldBackNote.tsx`; pricing.md § 2).
- **Your book in the chat** (`breakdown/BreakdownCard.tsx`). A drawn page and a drawn cover are always shown as their
  art; a page still to draw shows its planned panels as plain numbered boxes. The strip is the whole book in small; the
  chosen page stands large beside its panels in plain words (what happens, "From the waist up", who is in it, how much
  is said). Two views: **Pages** and **Cost**; no page carries a price outside Cost, and the total stays on the button
  that spends it. A stored or posted `'status'` view opens Pages.
- **Plan fit in the UI** (Ship 1 A5). A planned panel in trouble carries a mark: amber tight, red too full, in the
  readable status tones (`--ds-warning-text`, `--ds-danger-text`, `FIT_DOT_COLOR`) and in different shapes (a ring, a
  diamond with a red outline); a panel that fits carries none. The tile and its panel row say it in words
  ("Tight — …", "Too full — 34 words, fits about 32"; "Fits (12 of 18 words)" in Pro). A held-back page is a red tile, left
  out of the quote and the run. Its free fixes come first: the layout that fits (`layoutFixOps`), the page editor,
  then "Split the page…" / "Shorten it…", which only prefill the composer for the director. "Draw anyway" outside a
  gate is a toggle that adds the page to `drawOverfull` and re-quotes (`summarizeBook(…, { drawOverfull })`). Inside
  a gate's breakdown nothing spends (the gate owns approval): a held-back page there offers its free fixes only, and
  drawing it anyway is the held-back notice's chip, which extends the open Render all.
  The cost view never says "drawn and up to date" while pages are held back: "To draw now" reads "Nothing yet"
  with "N pages held back — too many words for a panel, not in this price. Fix free or draw anyway.", or adds
  "· N pages held back (not in this price)" after the quote lines. The Format panel offers Auto (what Auto plans for the kind, from `panelCountRule`
  like the hint under it: "3–4 big panels" for a comic, "2–3 large panels" for a storybook, "3–5 panels" for a
  webtoon; the beats decide within the kind's range) or a fixed 2–6, with the storybook note.
- **Notice fix chips** (`NoticeCard`, rendered through `CardRenderer` with the studio controller): free chips come
  first; a paid chip shows its quote in the user's terms (a usage share for governed users, never dollars; "on
  your key" for BYOK) and needs a positive quote, else it isn't offered. Chips are re-checked against the live doc:
  a free fix already applied reads "Done", a paid one already drawing reads "Started", and a chip with nothing
  left to do (or a free edit that would put a drawn page out of date) is hidden. So is a paid chip whose page was
  checked again after the notice was posted (`CardRenderer` passes the message time): the newer check, not the old
  notice, says what the page needs, so a new take checked clean is never offered a paid fix for the old one. A paid "draw" chip
  (`render_pages`) shows and sends the live quote of what it would draw now, not the price when the notice was
  posted, and "(with the rest)" is dropped once nothing else is left to draw with it. Every chip badge (here and in
  the breakdown) is `ui.tsx ChipBadge`: a one-word badge or amount never wraps, a longer one only between words.
- **Planning quote.** "Plan the pages" is one writer pass per page; the plan check can send it back for one repair
  round, and a page count still wrong after it gets one targeted repair (§6.7), so a whole plan is at most
  `PLAN_WRITER_PASSES` (3) passes. The chip and the director's DOC SUMMARY (when `planStatus` is `none`) say that
  honest bound: "≈ $0.09 for 6 pages (up to ≈ $0.28 if the writer has to repair the plan)" — in usage words for
  governed users. The balance check before planning and the Director draft's budget check use the same bound; a
  rewrite of chosen pages is bounded at `REVISION_WRITER_PASSES` (2). Each call is still reserved and checked.
- **The honest page-check notice** (`server/src/comic/qcNotice.ts qcNoticeFor`, called from `jobs.ts letterPage`):
  after a page is checked, the chat speaks only for a major structured problem (the drawn panel count differs from
  the plan, the planned moments look reordered or missing, a speaker who should be visible may not be drawn) or a
  score below 0.75. The words hedge ("looks like", "may not be drawn") because beat accuracy is not yet measured;
  off-panel voices are never blamed; a page the safety check withheld gets no notice (its safety card speaks).
  Fix chips are free first; paid ones carry their quote and go through the spend gate. Badges and the page's
  quality list always show everything.
- **Letter fit: the coverage cap** (Ship 1 A4, FX2/F8; `shared/comic/lettering/layout.ts`, `place.ts`). A panel's
  lettering may cover at most `PANEL_LIMITS.coverCap` (0.30) of its picture, 0.25 for children's books
  (`coverCapFor`); coverage is fill × (outline ∩ panel) ÷ panel area, with fill π/4 for elliptical outlines and 1 for
  boxy ones (`outlineFill`, which `density.ts` uses too, so the chip, the plan check and the cap agree).
  - At render time `planLettering` applies it to stored, unpinned balloons: a panel over the cap is lettered again,
    its movable balloons re-placed (partly across the panel's border when that helps). Pinned and locked balloons
    never move. Stored values never change; "Re-letter page" (free) saves the re-placement.
  - The published comic is lettered exactly as the studio letters it: the public snapshot carries what the cap
    reads, as geometry and categories only (`snapshot.ts`): the page check's face and head boxes (`keepOut`/`heads`,
    always present, empty when the check stored none), each panel's cast ids, and `brief.audience: 'children'` for a
    children's comic that is not a storybook (the owner's audience, notes and premise stay private), so the reader
    and its downloads use the same cap and letter around the same faces. A snapshot published before the faces
    were (a geometry-only check, `checkedAt` 0, no face lists: `storedFrozen`) never has its stored balloons moved
    blind: the reader draws them where they are stored, as it did before the cap, and only flags the panel `dense`.
    Republishing carries the faces and lets the cap re-place them around the faces.
  - The cap re-places only: it never shrinks text unless the owner flips `LETTER_FIT_POLICY.coverShrink` (off; a
    one-line edit), and even then never below 82% (`COVER_STEPS` 1, 0.9, 0.82), panel by panel.
  - A panel still over the cap is flagged `dense` (words, what it holds, coverage before and as drawn). Balloons
    the cap drew elsewhere are crowded with reason `'cover'`, so a first drag, nudge, "Keep here" or Lock starts
    from where the balloon is drawn (`withDrawnSpots` and `drawnSpotPatch`, in `layout.ts`; the editor's `lockOps`
    pins the drawn spot too) and never jumps back to its stored spot. The director's `arrange_balloons` uses the
    same rule: its move, nudge, resize, tail aim, fit and lock start from where the board draws the balloon (on the
    estimate measure) and pin it there.
  - No balloon is left over another balloon's text while the page has a text-free spot for it; the settle
    fallback keeps a stored balloon within its own tier and panel, never carried panels away.
  - A pinned balloon stored narrower than its longest word is drawn as wide as that word within its panel (FX6).
  - Every placement that is SAVED uses the doc's cap and fills (`placementCoverOptions`): the page check's
    balloons, its fallback and the free re-layout (`vision.ts`), Tidy and Reset position (`styleOps.ts`) and the
    director's `arrange_balloons` (`tools/lettering.ts`). The board's and lettering hooks' own unsaved placements
    stay uncapped: the render-time cap is what is drawn.
  - Two editor chips: "Too much text for panel 6" / "Too much text in N panels" selects the panel, and the
    inspector says how much it holds ("Too much text for panel N: W words cover about P% of the picture — it holds
    about M.") with the free fixes; "Fix balloon placement" (drawn pages whose check has no face data)
    offers the free placement around the art's busy areas first, then the paid face-aware re-check
    (`recheck_page`) quoted in the user's terms. A face-aware check stores its `keepOut`/`heads` even when it
    found no faces, so a page re-checked once is not offered the paid re-check again (`busyGrid.ts hasFaceData`).
  - The board's page script shows each lettered panel's "N words / fits about M", with "too full" said in words on
    an overfull panel. It is measured on the same boxes as the breakdown's marks, the Render-all gate and the
    director's line-edit budget (`pagePlanCheck fitBoxesFor`): a page Render all would draw (undrawn, failed or out
    of date) on the layout it will be drawn on, a drawn, current page on the panels it was drawn with — so a free
    "Use the layout that fits" shows in the script at once.
- **Flags, both off.** `COMIC_LAYOUT_GUIDE` attaches a text-free layout-guide image (`panelize/wireframe.ts`) as
  Image 1 on page renders; it stays unset until the owner approves the paid Model Lab A/B (PD-8). With it off, page
  references and quotes are unchanged. `COMIC_IDENTITY_NOTICES` (identity findings in the chat notice) stays unset
  until Ship 2.

### 6.11 The Director's eye and Review my comic (dr-eye)

**It looks only when asked.** The `look` tool group (`server/src/comic/tools/look.ts`, one line in `tools/index.ts`)
is offered on a turn whose words ask to see how a page looks (`shared/comic/lookGate.ts`: "look at", "take a look",
"how does … look", "does … look right?", "check / review page 3", "can you see", "any problems with …") or say
something is visibly wrong (wrong, ugly, cramped, blurry, hard to read, too dark, off-model…), AND name a page or the
cover ("page 3", "p.3", "the cover"), or the person has a page open. A change asked in look words ("make page 3 look
scarier"), a check of the words ("check the spelling on page 4", "fix the error in page 2's caption"), "change the look
of page 3" and a bare "I see" are not asks to look. A look turn seats the group first, like any group its words name.
Everything else ("add a dragon on page 2") never sees it. There is no timer and no automatic look.

- `look_at_pages {pages?, cover?}` shows the Director at most **2** drawn pages (the cover counts as one) per turn, as
  768 px previews loaded like the turn's attachments. They join the transcript as one message right after the round's
  tool results (`takeLookImages`, `director.ts`), so they ride the Director's own billed calls and their balance check.
  An undrawn, held-back or safety-blocked drawing is never sent, and a page already looked at this turn is answered
  with "already looked at this turn (answer from what you saw)". The tool's answer carries what the studio already
  knows about each page: its active page-check notes, who wears, holds and is marked with what there (the continuity
  ledger), and its phone proof.
- **The cost is stated, and it is what was sent.** The person asked directly, so the look starts at once, and the reply
  ends with one line the studio writes (never the model): "Looking at page 3 cost <1¢." on an own key or an admin view
  (a dollar amount once it passes a cent), "Looking at pages 2 and 4 used <0.1% of your usage." for people on
  DreamStream's allowance (never $ or ¢; "a tiny share of your usage" when it rounds to nothing). The pictures stay in
  the turn's transcript, so every later call of the turn carries them again: each call that really went out with them
  adds one sending (`lookCallSent`; `estimateLookUsd` prices one sending: each picture's input tokens at the Director
  model's input price, with the platform markup unless it is their own key). A turn that ends before any call carried
  them (a question asked in the same round, a failure, a Stop) sent nothing and says nothing about a cost.
- **Free fixes first.** `set_continuity {page, who, field, value}` (free, through the conflict guard, with its receipt
  and Undo) sets what someone wears, carries or is marked with from a page on, the ledger the next drawings follow
  (`shared/comic/pageCorrection.ts`, the same op as Continuity review). The rule (`LOOK_RULE`) points the Director at
  dialogue_edit / edit_panel_text for words, arrange_balloons for balloons and fit_render for a drawing that doesn't fit.
  Paid fixes stay quoted behind Approve: the group brings `fix_panel` (the layout group's tool) unless the turn names
  one panel (then the layout group offers it), and `edit_page` is core.

**NOTICED.** `shared/comic/noticed.ts` picks at most one note for the Director to mention: a live major note from
`directorNotes` (below) that was not set aside, snoozed at the same hash, muted, or brought up in the last 6 messages.
It is the very last line of the summary tail (`summarizeDocForDirector` `opts.noticed`). Never while an Approve is
open, a plan of work waits for its Approve, or the last reply holds a card that waits for an answer (KID-1's chip
policy), never on a side question, and young voices read the studio's words through `plainCopy`. The Director ends the
sentence that brings it up with the mark `[[noticed]]`; the studio takes the mark out of the stream (a tail that may
still grow into it waits for the next piece) and out of the reply, and the mark is the only thing that counts as a
mention: a reply that merely names the same page, or a short cast name inside another word, never does. A reply with
the mark records the note on the message (`msg.noticed`), so it is not brought up again for 6 messages whether or not
chips could show, and, when it asks nothing open, carries two free chips: **Not now** (quiet until what it is about
changes) and **Don't mention again**, the free `note_quiet` action (`server/src/comic/actions/noteQuiet.ts`), which
merges into `settings.notes` on the server so a late tap never undoes a newer answer. It is studio-only: never in the
reader or on public pages.

**Review my comic** (`components/comicstudio/review/`). A **Review** button in the Read tab (once something is drawn)
and a "Review my comic first (free)" link in the Library confirm open a full-screen review, with no model call:

- The real reader (`ComicReaderView`, read-only: no share, report, download or full screen, and `rememberReading`
  off, so paging or a layout pick in a frame never moves the owner's own place or layout) in a **phone** (375 × 667),
  **tablet** (820 × 1180) and **desktop** (1440 × 900) frame, each laid out at the device's size and scaled to its
  column. Side by side from 600 px wide, with the notes beside them from 1200 px and under them below that; on a phone the
  frames sit in one swipeable row with a 44 px dot per frame (the row is a labelled region that takes the keyboard
  focus itself, so arrow keys scroll it). One page stepper under the frames ("Cover", "Page 3 of
  12", Previous and Next page on all three screens) turns all three screens together. A frame drawn smaller than its
  device (all of them, but on a very wide screen) is a still picture (`inert`): its reader's own buttons shrink with it,
  below a finger's size on a touch screen and below 24 px on a desktop, so the stepper and Show me move it.
- **The list is the chat's** (`shared/comic/bookReview.ts`): the same rows in the same order and words, and the same number
  as "Review my comic" in the chat. A row about many pages opens to its pages and can be set aside in one step. Notes
  about the plan alone wait in a closed group, "Small things in the plan (N)", and are not in the number.
- **The Director's notes** (`DirectorNotesCard`, from `shared/comic/directorNotes.ts`), ranked majors first: the page
  checks (QC), the phone proof, the continuity ledger (`lintContinuity`; each issue its own note, keyed by its words
  too, so two slips of one person on one page are two notes), the cast cards (`lintLook`) and each edition's lines
  that block publishing (`translationProblems`). Each note has **Show me** (the frames open on its page, the screens it
  is about marked), a one-tap **free fix** where there is one (Re-place the balloons is the core `relayout_balloons`
  action; Renumber the panels is Layout mode's free ops; an edition opens its Languages review; a cast note's "Open
  the Cast tab"), **Fix panel N** for a page check about one panel whose edges the drawing check measured (that
  panel's Panel sheet opens under the note on its Fix tab — VIS-1's one way into a panel, with its "Changed since
  drawn" bar and Redraw panel N — each fix shows its price in ink and starts only on a tap, as on the Pages board; for a
  young creator, a simple reader and a comic for children it is **Open page N**: their Panel sheet has no fixes), **Look closer at page N** (sends that message
  to the Director: a direct ask, whose reply states its small cost) and **Set aside** / **Bring back**. A page check
  sets aside through the #311 `finding` op, tied to the drawing it checked; anything else through
  `settings.notes.dismissed` at the note's hash, so it comes back when what it is about changes. A free change the
  studio could not save says so ("That could not be done just now. Nothing changed…"), never "Set aside" or "Done",
  and focus stays where it was. Look closer and a fix that opens a tab hand over to the studio: the review closes (from
  the Library confirm, the share sheet closes with it), the chat comes forward without taking focus, and a message the
  studio could not take right now (the Director busy with Up next off or full, the comic not ready) waits in the
  message box. Focus moves to the next note after Set aside; Escape, the X and the system Back close it, and focus goes
  back to what opened it.
- **The phone proof** (`shared/comic/deviceProof.ts`, pure, from the shared lettering plan): `overflow` (words that
  don't fit even at the smallest size, or a balloon with no room in its panel), `reading_order` (the panels' numbers,
  and so their words, run in another order than where they sit; the reader walks them by where they sit, with the
  shared `readingOrder` Guided View uses, so readers meet them out of order on every screen; where frames are the
  page's truth the note carries Layout mode's free "Renumber the panels"), `small_type` (a spoken line or caption under
  the 9 px floor on a 375 × 667 phone even with Guided View framing its panel: the reader's own camera,
  `shared/comic/guidedCamera.ts`, at its follow zoom cap with its padding; sound effects are display lettering and
  never count), `sfx_contrast` (a sound effect within 3:1 of its outline, or a mid tone with no outline) and
  `wide_page` (a page wider than 1.3:1 and wider than the book's own shape, with the share of an upright phone's screen
  it really fills). A book whose own pages are landscape gets one book note instead ("This book's pages are landscape…",
  `bookShapeProof`), never one per page. A page lettered in the art gets only the layout checks.

**In the chat** (`shared/comic/bookReview.ts`, `shared/comic/reviewAsk.ts`, `server/src/comic/review.ts`,
`components/comicstudio/conversation/cards/review/`). "Review my comic", "any problems with my comic?" or "what's wrong
with my comic?" gets its answer at once and free, with no model call: "I went through your 12 pages. 3 things to look
at." and one card under it.

- **The card** (`review`) goes page by page: a small picture, the fault in plain words, one button. The button is the
  note's free fix where there is one, else "Fix panel 2" (that panel's Panel sheet on its Fix tab, where each fix shows
  its price and starts only on a tap; a young creator, a simple reader and a comic for children get "Open page 2", whose
  page has the fixes), else "Open page 4". Pages that changed since they were drawn and a cover that is
  out of date are lines too. One and the same small fault on more than three pages (the look or the clothes changed,
  letters that are small on a phone) is one line for all of them. Notes about the plan that no reader can see, and the note about a
  landscape book, stay in the whole review. **See the whole review** opens the full screen above, over the studio.
- **A line leaves by itself** once its fault is gone or was set aside. The card stores the notes' keys, never their words:
  what it says, its page numbers and its buttons are read from the comic as it is now. A page drawn again brings its new
  check's notes. A page that is being drawn, or whose new drawing failed, is said as that, never taken for fixed. When a
  free fix ran and the check still notes it, the line's button becomes "Open page 4".
- **A long book stays short:** more than six lines open as the five most serious, with "Show all 40". A card holds at most
  60; the sentence says so when there are more.
- **Nothing found** is said as what it is: "My checks found nothing to fix. They are the notes made when each page was
  drawn; I did not look at the pictures again.", with one chip, "Look closer at page 1". Drawn pages without a check of
  their own are named, and are looked at first; when no page has one, a list says so too. Notes the person set aside are
  said as set aside ("My checks noted 2 things, now set aside, and nothing else."), never as nothing found.
- **Under the card** one fix with its price, and Read it as the quiet other: "Redraw the changed pages" when pages
  changed, else "Redraw page 2" for the page with the most serious note (§ One calm reply, A reply about a fault). None
  while an offer waits or something is being drawn. Asking stays free, and so does the card.
- **Where it sits:** in the route, right before the Book card's own free answer and behind the same safety screen. It adds
  two messages and changes nothing else, so an open approval stays open and a drawing goes on. It answers with a page open
  too. A message with an attachment, or one that asks for more than the review, goes to the Director. The words it knows
  are English; any other wording goes to the Director as before.
- **A complaint** in the person's own words ("the dog changes colour from page to page", "page 3 looks wrong") goes to the Director, and the
  same card comes with the reply, about the pages they named or the page they have open (with none open, the only picture
  there is). The page doctor's ideas, the one-line NOTICED remark and a Book card offered on the side stay out of that
  reply.
  - **Held by code:** a complaint without a clear order to draw gives the turn no right to draw, so any paid step the
    Director tries waits for Approve. `drawIntentOf` (`server/src/comic/replies.ts`) reads `bookComplaint` itself, so what
    brings the card never spends ("page 1 is too dark again", "this page is a mess, make it nice"). The card is there whatever the model writes, also when the model fails, and its
    lines, page numbers and buttons come only from the stored checks. When the model writes nothing, the studio says the
    fault back itself.
  - **Instruction only:** that the Director's own sentence says the fault back, offers one fix and asks no menu question
    (rule 6 and a note on the turn). Nothing in code checks that sentence. The words of a story can read as a complaint
    ("her dog is missing"): the note tells the Director to go on with the story then; the card still comes.
- **Beside it:** the review is the main view of its reply. An open Approve comes first and pictures being drawn may join;
  every other card folds. It settles on the person's next message or a newer review ("Review · found 3 things"), not on
  what the studio posts. It shows no price, on an allowance or on an own key; the panel's fixes show theirs in the
  viewer's own terms.
- A comic saved before this card opens unchanged, and an older tab or the app leaves the card out and shows the words.

`Settings.notes` (`shared/comic/noteQuiet.ts`: `dismissed` and `snoozed` key → hash, `muted` keys; at most 120 each)
is absent on every older comic, normalized on read, sanitized in the settings patch (null clears it) and undone with
the settings op. In the gallery: "Review my comic" (the notes card, wide and at 320 px; the chat's card: short, long and
with nothing noted; and the line under a finished drawing, on a page with a fault, one that changed and one that is fine).
QA scene: `review`.

## 7. Client modules (`components/comicstudio/`)
`ComicStudio.tsx` (shell), `useStudio.ts` (state + stream), `studioApi.ts`,
`conversation/*` (pane, message, composer with voice + option panels, cards),
`board/*` (Story, Cast, Style, Pages, Read, PageEditor with Mark-up + balloon editing,
BalloonLayer), `export/*` (print view, PNG ZIP, motion comic video). Design: calm-studio glass tokens
(`components/chat/studioDesign.ts`, `--ds-*`). The comic *content* (pages, balloons)
uses comic lettering (`font-comic`); chrome never does.

**Story on wide screens.** Story is read, so its words (title, logline, premise, then the facts, notes and script) keep
a line one can read, 42rem at most, and the pages take the space beside them under their acts, each with its picture and
what happens on it. In a pane under 860 px the pages come after the words. What the comic cost is in the header, not
here. Checked in the layout smoke at 1920×1080 and 2560×1440.

**A character's and a place's own page.** Cast is a wall of pictures; a card opens the person's page in the same tab
(`board/SubjectPage.tsx`): the sheet beside the facts, versions, photos and the pages they are on. The side panel and
"Edit character" open it too (`board/openSubject.ts`), and Back returns to the card that was left.

**Assets is one wall.** Every picture at its own shape, in book order, the pictures of a row the same height and each
row ending at the wall's edge; the caption says whose picture it is. It holds this comic's own pictures only. The
layout smoke measures the rows at 390, 1024 and 1440 px.

**Cover has its own tab** (`board/CoverTab.tsx`): the cover as large as the window allows, its words, its title look and
every version beside it. While an open approval already draws the cover, this page shows no second price for it.

**Pictures and their links.** A screen of pictures asks for its links in one request, about 30 ms after they are asked
for (a comic with an open stream waits 600 ms, since the stream brings them). A request that fails is made again after 2
and 8 s, then once the person returns or taps Try again. Links that still work are kept in memory per account and comic,
so coming back starts with pictures (`live/pictureLinks.ts`); a picture on screen stays when its link runs out, and a
new link for the same file downloads nothing. Which size is asked for follows the box it is shown in.

**Continuity review: where focus goes** (`consistency/ContinuityReview.tsx`, "Continuity · Page N"). Dismissing or
restoring a review note moves it to the other list, so the pressed button goes away. While the free save runs, every
note button stays disabled; once it settles, focus lands on a stable target and the status line says what happened:
after Dismiss, the next active note's button (else the one before it), or, when none is left, the "Dismissed findings"
summary, opened; after Restore, the next dismissed note's button, or, when that list empties, the restored note's own
Dismiss button; after a save that was not confirmed, the same button where the note still is ("Dismissed findings" opens
again when that button is inside it: rolling back a Restore of the only dismissed note brings the section back closed,
and a browser focuses nothing inside a closed one). Focus only moves from
the page body or from inside the notes, never from somewhere the person went meanwhile.

**Motion comic video** (Read › Motion comic, 9:16 / 1:1 / 16:9): free, made in the browser. Panels play in the order the page reads (right to left for manga books, the same order as Guided View). Each panel holds at least its shot's minimum (establishing 3.5 s … insert 1.8 s; splash +1 s), and reading time wins when the lines need longer. Colours come from the reader-room tokens. The 'Made with DreamStream' end card can be turned off (timeline.outro). Each export logs one `motion_comic_export` telemetry event with counts and timings only.
S2a lead decisions (AV-0): the end card's brand line is paper, not the legacy terracotta (under the Atlas skin
`--ds-accent` is ink, which would not show on the dark room; terracotta can return through a theme-independent brand
token, AV-4); the shot-type holds stay (so every motion comic gets a little longer); the end card is on by default.
The PE-MOTION engine and export goldens are deferred to their master-plan owners: they compare against this exporter
(today except panel order; `buildMotionTimeline(doc, { shotHolds: false })` is that reading), and the export baseline
is taken only after AV-0.

Chat tiles (conversation/cards/renderTile.tsx tileSources) load the ≤ 480w variant through board/ImageFrame frameSources, lazily, and never show the full original while that variant is being signed. Art stored before variants loads its original (data-heavy-img). A variant the signer gave up on reads 'Preview unavailable' (via the controller's isUnsignable). Drawing tiles show elapsed time against the model's usual time on one shared 1 s clock: no fetch, paused in hidden tabs, stopped when idle or stuck. The model name is printed once per view, under the live tile. 'Taking longer than usual' starts at the board's threshold (2.5x the usual time). Past 10x a tile reads 'Still drawing' in its pill, holds still and offers a free 'Check again' (the studio refresh), with no lines under it. A queued tile adds no lines either, and a compact style tile keeps only the dot in its pill (the word is spoken). Only the page's first drawing tile pings and sweeps (one live pulse per view).

A run of images in the chat (the `renders` card, conversation/cards/RendersCard.tsx over renderProgress.ts) is ONE compact progress card, never a tile per page. While it draws: one line ("Drawing pages 4 and 5 · 12s"; how many are done stands in the live line above the message box, and only a run that line does not count says it here, "Drawing pages · 3 of 8 · pages 4 and 5 · 12s"), a thin determinate bar whose spoken value is "3 of 8 drawn", and one strip of small thumbnails (56 px tall, a single row that scrolls sideways, never wrapping) that fill in with the 480w variant as pages land; a drawn thumbnail opens its page. Placeholders are still (no shimmer, with or without reduced motion): the drawing ones carry an ink edge, the waiting ones a dashed one. The card's dot rides the shared tile clock, so it pings only when it leads (one live pulse per view, across cards and style boards); the clock keeps ticking while any target still draws normally and stops when none does. Each render reads the time once for the headline, the stuck line and Details, so a doc update between two ticks never freezes the card. Past 10x the usual time one line says "Page 4 is taking much longer than usual" with a free Check again. A failure is one quiet line in the same card ("Page 5 didn't draw · rate limited"), whose one Try again covers every failed kind with its quote beside it and works mid-run (the server queues it behind the comic's three image slots). "Details" (collapsed; the choice is kept per card for the session) lists every target with its state, its time and model while drawing, and a failure's time, reason and provider words. A run of one target has no bar and no "1 of 1": just the page and "Drawing page 3 · 12s". Once nothing is queued or drawing the card is the result: the same strip, still, or the one picture alone and larger; a tap opens the page, and a page to look at carries a mark on its picture (`attention`) until it is drawn again or changed. With every page there, the row is the result and the card says nothing more. Otherwise its own line ("6 of 8 pages drawn · 2 not drawn" with View, "3 pages not drawn" with no View when a run stopped before anything drew; "4 character pictures drawn · View" for other pictures) shows under words that don't say it. The failure line stays when something didn't draw; its Try again shows once, on the card or as the reply's chip. Only a picture this run drew and the owner can see counts as drawn: a take the content check blocked reads "1 withheld" (Details says why), and a ready page whose picture is older than the run (the card's `since`, the time the server queued the run: a stopped redraw put the earlier picture back, an earlier take was reused, a failed redraw kept the old one) reads "3 show earlier pictures"; the success check shows only when every target was drawn. Details on the finished card lists every target that wasn't drawn as asked. Everything is read from the stored doc, so a remount (the studio reloading the doc) shows the same card. QA scene: `?surface=app&scene=drawing-pages`.

## 8. Legacy & rollout
- Dashboard "New comic" creates a v4 project. Existing projects open the classic
  editor with a banner: **"Open in the new studio"** → `POST /projects {importFromProjectId}`
  copies script, title, characters (look from structured details), style prompt.
- Public reading of v4 comics: `ComicReader` delegates to the v4 reader when
  `state.studioVersion === 4` (data from `/api/comic/public/:id`).

## 9. Quality bar & verification
- Unit tests: ops/applyOps, normalizeDoc, registry resolution + estimates, prompt
  compilers (reference caps, labels, lettering modes), writer validation, gate logic,
  balloon fallback, billing wrapper, store, route auth.
- Golden script set (`server/src/comic/golden/*.json`) + `npm run comic:golden` to
  render a real 2-page comic per script on a chosen tier with a live key (manual, costs
  ≈ $0.50 on Standard). Compare tiers before changing defaults.

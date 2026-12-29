# My comics

**Status:** shipped (SH-B, on the comic stages of SH-A; ag-shell's fixes in §3, §4 and §5). The signed-in member's own
comics: the Comic Studio host's My comics (`comicWorkspace`: the frame's bar shows the page's name, and the page's own h1 is for screen readers only) and the
main dashboard both render `components/ProjectDashboard.tsx`.

**What it is for.** Every comic as a calm card that says where it stands and what to do next, with that next step one tap
away, and the comics that wait on the person first. It never loads a full comic to say any of this, and nothing on it
spends.

## 1. Where the words come from (no full doc, no request per card)

- **The list** is `loadProjectCards` (`services/db.ts`): the projects rows' card projection (title, cover id and signed
  thumbnail, the server-mirrored `studioPages` / `studioRendered`, `isPublic`, Featured, the classic editor's keys).
- **The stage and "Needs you"** come from ONE read, `loadComicStages` (`services/comicWorkspaceActivity.ts`): one
  `comic_docs` select of `project_id,listing` (`STAGE_SELECT`), the owner's rows, newest first, paged 200 at a time
  until they run out. `listing` (`server/sql/comic_docs_listing.sql`) is a small copy, kept in step with `doc` by a
  trigger on every write, of the saved summary `doc->workspaceActivity` and the gate, plan, draft and last-card scalars
  the side panel's Your comics reads for comics saved before summaries existed. **The read never touches `doc`**: any
  path into a stored doc (up to several MB) makes Postgres fetch and decompress the whole doc, once per path, and this
  read covers every comic of the account. Until the SQL file is applied the select fails with `42703` and the read falls
  back to the same values as scalar paths into `doc` (`STAGE_DOC_SELECT`); any other failure is just a failed read. Rows
  go through the side panel's own `comicActivityRow`, so a card's "Needs you" is the panel's, and a stage is kept only
  when `readStageFacts` validates it (`docs/features/comic-stages.md` §4).
- **The side panel beside the grid reads the same rows.** Its own read covers the 25 most recently saved comics; on My
  comics the frame hands it this read too (`ComicPanelLinks.stageRows`), and a comic with no activity row takes its stage
  and "Needs you" from it (`panelModel.ts`). So the comic the grid puts first because it waits on the person is in the
  panel's Needs you, however long ago it was saved.
- **A comic saved before stages** reads "Open to see" only until it is first opened: the server's load fills its saved
  summary once, at the same revision and without moving it up the list (`comic-stages.md` §4).
- **When it runs** (`components/comicstudio/home/useComicStages.ts`): when the view opens, again each time the list
  reloads (back from the studio, a new comic), after a run in this tab settles (studioStreams'
  `WORK_CHANGED_EVENT`, for this account, 700 ms after the last one, the moment the side panel's Your comics beside the
  grid reads again; a run that settles while the tab is hidden is read when it shows again), and when the tab comes back
  into view or gets focus more than 30 s after the last read (`WORK_FOCUS_REFRESH_MS`, the panel's own wait: a run
  started on the phone that settled meanwhile moves the card and the panel row together). Never on a timer, never per
  card. The last answer stays while a new one runs, and the tab remembers it per account: coming back from a comic
  paints the cards at once, in their known order, and reads again behind them (a comic with no row yet shows the
  placeholder stage line until the read lands). A read that has not answered in 12 s is aborted, and a failed read
  leaves every card working on its row counts and "Open to see". The QA scene and tests hand in rows through
  `ComicStagesSource`.
- Until a read has answered once in this tab, the grid waits up to 1.2 s for it (counted from when there are cards to
  show, even while the list itself is still reloading), showing placeholder cards of the same footprint
  (`MyComicCardPlaceholder`), so a comic that needs the person is placed first from the start instead of jumping there.

## 2. The card (`components/comicstudio/home/MyComicCard.tsx`, model in `homeModel.ts` `myComicCard`)

Each card has the cover, the title, the stage, one status line, the next step, Read once a page is drawn, and a quiet ⋯.

| Comic | Stage row | Status line | Next step | Read |
| --- | --- | --- | --- | --- |
| Studio, stage saved | five ink marks (`StageMarks`, `stage/stageMarks.tsx`, the strip's and the panel's own row) + the stage word ("Drawing", "Ready to publish", "Publishing paused", "Published") | the stage's progress · when it was last edited, in short ("6 of 12 pages drawn · 2h ago") | `Next: <step>` (the strip's words), opening where it is worked | when a page is drawn (`drawn > 0`: a withheld picture never counts) |
| Studio, a question waiting, or a page whose drawing failed | as above | as above | `Next: answer the Director` (the conversation) or `Next: review the drawing problem` (the Pages tab), unless the stage itself is waiting (an approval, the Director planning, a draft to resume) or already says it (the stage names every wait `needsYouOf` finds, "Answer the Director", "Pick a look", "Review the plan", and its failed pages and redraws, "Review 2 failed pages", "Review 1 failed redraw"). For a summary written before the redraw counts, a failed page is read from the stage's counts, in Draw or Publish only: a page with no picture whose drawing failed, or a standing picture that is neither current nor out of date while nothing draws (its redraw failed). The summary's `render_failed` alone says only that *some* render failed (a look, the cover, a cast sheet: a failed look stays failed after another is picked), so with no failed page the stage's own step stays (a published comic keeps Read; a new one keeps "Tell the Director your idea"), and the card still says Needs you | as above |
| Studio, every stage done | one check + "Published" (nothing is left to count, and it never says Needs you) | as above | none: Read is the next step (outline, the only button) | yes |
| Studio, saved before stages or unreadable | "Open to see" | the row's counts ("3 of 10 pages drawn", "All 4 pages drawn", "No pages planned yet", "Published") | what waits, if the activity data says ("Next: review the estimate"); a render that failed keeps its words but opens the comic as it was left (nothing says where it failed); else `Open` | the row's `studioRendered > 0` |
| Studio, the read not answered yet | a placeholder line of the same height | the row's counts | `Open` | the row's count |
| Classic / Page Studio | "Classic editor" / "Page Studio" | the step ("Step: Style"), drawn panels or pages, or "Building · 40% · about 2m left" (with a bar; the time only once the build has one, never "Calculating...") | `Edit` (a button: no studio URL) | a drawn panel or page |

- **Where a next step opens** (`STAGE_PLACE_DESTINATION`): Story, Style, Pages, Read → that board tab; an approval, the
  Director's draft, the composer, a question → the conversation (at its newest message, where the open approval or the
  draft's control is); "Publish your changes" and "See why it is paused" → the Share sheet. It is a link to
  `/?view=studio&id=…&task=…` (a new tab opens it there), and a plain click opens the comic here through the task target
  (`workspaceTaskTarget.ts` `requestTaskTarget`, consumed by `ComicStudioShell`, which gained the `story` tab and the
  `share` sheet). **It never carries an action**: nothing starts, nothing spends, and no price is shown. The tab it
  names is the one the board opens on: `useStudio`'s first-load tab choice (Pages for a comic with pages) never
  overwrites a tab chosen before or with the load, so "Reference art ready" opens on Cast and a cold `?task=languages`
  link on Languages (fx-sleep; `ComicStudio.taskTarget.test.tsx`).
- **The Share sheet on arrival.** The `share` target brings the board forward (on a phone the studio opens on the
  conversation) and runs `open_share`. The header's Share button answers it (`event.preventDefault()`) and opens its
  sheet: one sheet, and the board stays on its tab. Only with no Share button mounted does `useStudio` open the Read tab
  with a one-shot reader request (`ReaderRequest.share`), and the Read tab opens its own Share sheet. The same path
  serves the stage strip's "Publish your changes", the Director's "Update the published version" chip and the
  translation card's "Publish…".
- **Needs you** is the summary's `attention` (an approval, a question, a plan to review, a look to choose, an
  interrupted draft, a drawing problem): an ink chip on the cover. Classic comics never. The chip is `aria-hidden`; a
  screen reader hears "Needs you" right after the title (an `sr-only` line), so someone moving by heading hears why the
  comic is listed first.
- **Structure and keyboard.** An `<article>` named by its title; the title's `<h3>` holds the one primary control (open
  the comic as it was left). A pointer press anywhere else on the card is handed to it by ds `ComicCard`'s own
  `handCardClickToPrimary` and its `COMIC_CARD_FOCUS` outline: one rule for both cards (a click on a control of the
  card's own, a drag-to-select, or a click that bubbles through React from a portalled menu never opens either). The next step,
  Read and ⋯ are siblings, never inside a button or the heading: no nested controls. Tab order: title, ⋯, next step,
  Read. Names say which comic: "Next: draw the rest, Spice Market", "Read Spice Market", "More for Spice Market"; the
  marks read "Stage 4 of 5: Drawing"; each next step describes where it opens ("Opens the comic's Pages tab").
- **The ⋯ menu** (ds `Menu`) keeps every older action: Rename (the title becomes a field; Enter saves, Escape cancels,
  leaving it saves; focus returns to the title after the keyboard ends it), Mark / Unmark as featured (a featured comic
  shows a star by its title), Details (the info modal), Duplicate (classic comics only: a studio comic's content lives in its
  document, which a copy of the listing row would not carry, so its menu offers no Duplicate rather than a row that can
  never be chosen), Delete… → the ds `AlertDialog` ("Delete “Title”?", focus on Cancel; `window.confirm` is gone, it
  threw in embedded webviews and deleted without asking). A delete is announced.
- **The cover**: a page's own 3:4 at every width (beside the words on a phone, across the top from 640 px, so the art is
  never a slice of itself), its box sized before anything loads, the picture laid over it lazily (`RevealImage`; the
  first six cards load at once), framed from the top,
  decorative (the heading names the comic). If it fails, the next candidate is tried (cover → first drawn panel → first
  Page Studio page → first look), then a line drawing.
- **Edit times** are `homeModel.ts` in the page's language (`pageLocale`, the document's `lang`): in short on a card
  ("2h ago", model `brief`; a language whose shortest form is a bare "-2 h" uses its next one), in full on the Continue
  card ("edited 2 hours ago", model `status`).
- **No colour on a card**: ink, muted ink and the cover only. No hue, wash, spark or price on or beside the next step or
  Read, and no fill (the frame's New comic stays the view's one).

## 3. Layout

- **The page uses the window.** In the comics workspace it is up to 120 rem wide with 2 rem gutters. Grid
  (`ProjectDashboard` `MY_COMICS_GRID`): one column of row cards below 640 px (the cover in a 5 rem column, the words and
  the buttons beside it); from 640 px as many 13 rem cards as fit (`auto-fill`, so the frame's sidebar, open or collapsed,
  never squeezes a card): Read sits on the cover's corner and the next step fills the row under the words. At 360 px a
  card is 328 px inside 16 px gutters; titles clamp to two lines, and the next step's words wrap inside their button rather
  than end in an ellipsis (they say what happens next; the layout smoke's truncated-label check holds that at 0). **The
  status is never cut** (`CardStatus`): its parts ("6 of 12 pages drawn", "1 out of date", "2h ago") are inline blocks,
  so they share a line while they fit and otherwise a part moves down whole. No tooltip stands in for it (touch has none);
  the Continue card uses the same line. Every control is a 44 px target on a coarse pointer. Nothing is hover-only.
- **One tools row above the comics.** How many there are and how many wait ("6 comics · 2 need you"), a search icon that
  opens in place, the sort menu, New collection, and New comic where the side panel is a drawer. With one comic there is
  nothing to find or collect: the row is gone beside the docked side panel. From nine comics the search
  field is open and the filters sit beside it; on a phone they fold behind one Filters button. A closed filter button says
  how many are on ("More filters, 1 on"), so a short list never looks like a full one.
- **Continue** comes under it: one low strip from 640 px (cover, words, the next step and Read at the end of the row), a
  large card when it is the only comic, and gone while the person is searching or filtering. A finished, published comic is
  chosen only when nothing is unfinished (`finishedComic`), and then the card reads "Latest" with Read first and Open.
- **Coming back** (`services/scrollMemory.ts`, `services/viewFocus.ts`): the list has the search, filters and scroll it
  was left with, and the keyboard is on the card that was opened.
- **Safe areas** (a phone held sideways): in the comics workspace the frame keeps them (`comicCreationWorkspace.css`: the
  header's and the content's left and right padding, the content's bottom padding, the docked column or rail beside the
  notch, the drawer's rows past it); the main dashboard pads its own gutters by `--sa-left`, `--sa-right` and
  `--sa-bottom-eff`.
- 24 cards at first, then "Show more comics" (its name says how many more). Cards are memoised and their words cached per
  comic, so a star or a rename re-renders one card; 150 comics are tested.

## 4. Order, filters, search

- The default sort, "Needs you, then recent": comics that wait on the person first, then the most recently edited.
  Recently created, A–Z and Z–A sort exactly so. Search ("Search comics"), Featured, Recently updated (edited in the
  last 7 days), dates, status, cover and comments are kept. Every label is in sentence case (All dates, Last 7 days,
  More filters, All statuses, All steps, Has cover, Has comments, Reset filters, and the new comic form's Comic title).
- The Step filter gains the studio's stages (Story, Style, Plan, Draw, Publish, Published) from the saved summary; a
  comic without a saved stage matches none of them. The classic editor's steps stay.
- Nothing matching: an inline empty state, "No comics match", with Reset filters (no wash: it is a working view).

## 5. Continue and the empty page

- **Continue** (`ContinueCard.tsx`, comics host only): the most recently edited studio comic within 14 days with
  something left to do, else the most recent finished one (picked once per list load). It shows the same stage row and status as the comic's card, and its next step (a
  deep link) or Continue when the stage is unknown, plus Read. No fill. On a phone its buttons run under the cover and the
  words, so the next step keeps its words on one line; from 640 px they sit under the words, beside the cover.
- **No comics yet** (`MyComicsEmpty.tsx`, the main dashboard; the comics host shows the idea form instead): the page's one
  warm moment, the empty-state wash (`WASH_EMPTY`, listed in `tests/config/colourUseGuard.test.ts` WASH_FILES), a line
  drawing, one sentence and Create a new comic, which opens the form and spends nothing.

- **Starting from a Library look** ("Start a comic like this", `library/originalLooks.ts`): the look's brief goes into
  the idea form after the person's own words, after a blank line. Each labelled line it writes ("Format: …", "Art
  direction: …", and any label a look adds later: Look, Layout, Design, Page shape) replaces the idea's line with the
  same label wherever it sits (`withLookBrief`, case-insensitive), so a second look swaps the first one's lines instead
  of stacking another pair. The person's other lines stay (a "Chapter 1:" or "Mira says:" line is not a label the brief
  names), picking the same look again changes nothing, and nothing is created or sent until they start.

## 6. Key files and tests

- `components/ProjectDashboard.tsx`; `components/comicstudio/home/{MyComicCard,MyComicsEmpty,ContinueCard}.tsx`,
  `homeModel.ts`, `useComicStages.ts`, `workspaceTaskTarget.ts`; `services/comicWorkspaceActivity.ts` (`loadComicStages`);
  `server/sql/comic_docs_listing.sql` (the `listing` column, its trigger and backfill; additive, idempotent, applied by
  hand); `components/ds/ComicCard.tsx` (the shared click handoff); `components/comicstudio/ComicStudio.tsx` (the `share`
  target), `useStudio.ts` / `board/ReaderTab.tsx` (`ReaderRequest.share`); `qa/app/scenes/creator-home.tsx` (fixture
  stages: every stage, three that need you, two saved before stages).
- Tests: `home/myComicsModel.test.ts` (each state, older comics, classic, Read, order, filter, places, what a failed
  look, cover or page leads to, a build's time left), `home/MyComicCard.test.tsx` (structure, deep link, menu, rename,
  cover, no colour, Needs you after the heading, the phone row and its whole status), `home/ContinueCard.test.tsx`,
  `ProjectDashboard.cards.test.tsx` (one read of the listing column and its fallback, Needs you first, 150 comics, never
  on a timer, a settled run, the hidden tab, coming back after 30 s, back from a comic, the 12 s limit, empty states),
  `ProjectDashboard{,.home,.touch}.test.tsx` (the search bar's container layout, sentence case, edit times in the page's
  language, no Duplicate on a studio comic, the main dashboard's safe areas; a second look replacing the first's lines),
  `library/originalLooks.test.ts` (`withLookBrief`: any label, the person's lines kept, the same look twice),
  `tests/config/creationWorkspaceTokens.test.ts` (the frame's safe areas), `ComicStudio.taskTarget.test.tsx`, `board/tabs.test.tsx` and
  `useStudio.undo.test.tsx` (the Share sheet request), `ComicStudio.share.test.tsx` (one Share sheet on arrival),
  `services/comicWorkspaceActivity.test.ts`, `server/src/comic/store.test.ts` (the summary filled on first open),
  `server/sql/tests/comic_docs_listing.test.sql` (backfill, trigger, nothing private copied, locked-down function).

## 7. Left out on purpose

- No backfill of every comic at once: a comic gets its stage the first time it is opened (or saved); one never opened
  since stages shipped keeps "Open to see" (the listing's SQL backfill copies only what the doc already holds, and the
  stage is worked out in code, not SQL).
- Arriving at the conversation shows its newest message; it does not scroll to and focus the approval card the way the
  studio's own strip does (that needs the mounted conversation).
- The pick of the Continue comic still ignores "Needs you" (it is the most recent comic; the grid puts what waits first).

## A handmade book's cover

When a comic's cover is the child's own page (Handmade Books, [`handmade-books.md`](handmade-books.md)), the private
row carries `coverFit: 'contain'` and `coverTone` (the measured paper's base colour). The card then shows the whole
cover contained (never cropped to the box) on its paper tone: `ART_SCOPE` + `ART_SOFT_BG` with `--ds-art` set to the
tone, tokens only; the words around it stay ink. A public row never carries either key.


## Series (PUB-2)

A series is one card in the grid (`components/comicstudio/sets/setsModel.ts`), drawn as a stack: two hairline sheets
offset behind it (`COMIC_CARD_STACK`, tokens only). Its status line reads "3 issues · Issue 3 drawing", its stage word
is "Series", and its next step "Open series" opens the series studio. The grid groups issues under their series with
`groupSeries`, from the one stage read (each summary's `set` / `series` facts), so no doc is loaded. An issue whose
series is not in the list (filtered out, or not loaded yet) keeps its own card, so nothing disappears. In the list's
order the stack stands for its issues (`seriesActivity`): "Recently updated" places it by its newest issue's edit, and
it rises with the Needs you cards when one of its issues waits on the person.

The ⋯ menu offers **Start issue N** (free) on a studio comic with a drawn page; a young or simple creator's account
reads **Make book N** (from the caps this page session already knows: a studio load or New comic's read; My comics
alone never asks for them). On a series card it starts after the latest
issue. "Setting up Issue N" ("Book N" for kids) shows while the issue is made, then the new issue opens in the studio.
A failure shows calm words with OK.

**Delete** on a series or an issue first asks the series to let it go (`POST /projects/:id/leave-sets`), so no series
page keeps a deleted comic. The comic is deleted either way. The side panel nests each issue under its series in the
same group, indented, in issue order. A series row reads "Series · N issues".

See [`series-and-collections.md`](series-and-collections.md).

## Collections (PUB-3)
**New collection** (Collection · Magazine · Family shelf; kids: "Make a book") makes an empty collection for free and opens
its studio. A collection is a stacked card in its wrapper's word ("Magazine · 4 stories", "Zine · 2 stories", "Family
shelf · 2 stories"; a summary saved before the wrapper was kept reads "Collection"); its stories keep their
own cards (a comic can be in several collections). Deleting a comic first leaves every set it is in (`leave-sets`).

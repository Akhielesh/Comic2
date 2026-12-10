# Page layouts: every page laid out for its moment (LAY-1, LAY-2, LAY-3)

Comic Studio release 4 ("layouts"), package LAY-1. The Director lays out each page of a new comic for what happens on
it (a wide view to open a scene, one big picture for a reveal, quick cuts for action, room to breathe for a quiet
beat), says why in one plain clause, and never asks the person to choose. The person can see and change any page's
layout for free from its **Layout** sheet, change the whole book's **page family** in one tap, or ask in chat; every
change has an exact Undo. Only redrawing an already drawn page to a new layout costs anything, and that is the
person's own direct ask with its price. Since LAY-2 a composed page is drawn into its layout's borderless cells, cut
exactly to its frames, and says honestly whether the drawing followed (§ 11, Drawn to the layout). Since LAY-3 the
person can shape a page by hand in the page editor's Layout mode, and a drawn page says honestly whether each reshaped
panel still fits its drawing (§ 12, Shape it by hand).

Code: `shared/comic/composition/` (the catalog, the chooser, the op and the change), `server/src/comic/planLayout.ts`
and `tools/layout.ts`, `components/comicstudio/layout/` (the sheets and the card; loaded lazily).

## 1. Which books

- **Composed books.** A book is composed when `format.layoutFamily` is set and it is not a handmade book
  (`isComposed`, `shared/comic/composition/family.ts`). Where composed pages are on for the person
  (`composedPagesOn(caps)`, owner decisions 12 and 22: admins at release), a new comic gets its family when it is
  created (`POST /api/comic/projects`, `defaultLayoutFormat(kind, kids)`). Where they are off, a new comic stays Classic
  exactly as before (no family, today's plan and rows). The create waits only for the person's base caps (plan, role,
  flags) before the store write; the usage read runs beside the write. Since LAY-2 the switch is its own cap,
  `caps.composedPages` (COMIC_COMPOSED_PAGES, `off | admins | all`, admins at release;
  `docs/infrastructure/ENV_MATRIX.md`), read by `composedPagesOn(caps)` everywhere LAY-1 read the admin gate.

  | Kind | Family, variety |
  |------|-----------------|
  | comic | Cinematic, varied |
  | manga | Manga, varied |
  | webtoon | Webtoon, varied |
  | strip | Strip, steady |
  | storybook, or a kids book | Picture book, steady (a kids webtoon or strip keeps its own family, steady) |

- **Older books, imports and handmade books** have no family. Their writer prompt, plan schema, layouts, page hashes,
  drawing, export and publishing are exactly as before, and none of the new buttons appear on them.
- **Kids** (`layoutAudienceOf(doc, caps)`): a young creator, the simple voice, or a comic whose own voice is young or
  simple. They stay in the Picture book, Quiet and Classic families (a kids strip or webtoon also keeps its own Strip or
  Webtoon family, first: `kidsFamiliesFor(kind)`) at energy 3 or less, see three big cards and plain words, and are
  never shown a "child", an age or a name anywhere in a card, prompt or log. The chooser, the family sheet, the Layout
  sheet and the chat tools all use the same list.
- **Make my comic.** When the draft chooses a different kind, or a kids book, the family the comic was created with is
  re-picked to match (a picture book lays out like one). A family the person or a layout line chose stays.

## 2. The catalog and the families

- **About fifty layouts in nine families** (`catalog.ts`): Classic, Editorial, Manga, Cinematic, Action, Quiet,
  Picture book, Webtoon and Strip. Each layout has a plain name (and a kids name where the name is jargon), its panel
  count, the moments it serves (`open`, `establish`, `talk`, `build`, `action`, `reveal`, `quiet`, `montage`, `turn`,
  `climax`, `close`), an energy from 1 (calm) to 5 (explosive), the kinds and page shapes it suits, and the reason the
  Director gives for it. A shape two families share is one entry, so a page never repeats under two names.
- **Classic is the editor's fifteen page templates.** `editor/templates.ts` is now a view over the catalog, with the
  same ids and the same layout sentences.
- **Only row-safe layouts are drawn or offered.** Their layout sentence goes through today's row blueprint
  (`pageGeometry.ts`), so their frames are exactly what a person could already get. The other entries (the Originals'
  editorial pages and a staggered pair) carry a row-safe `fallback`; until they can be drawn, only the Originals parity
  test reads them.
- **The Originals' frames** are measured from their pages by `scripts/ops/measureOriginalLayouts.ts` (local, $0; it
  only reads `server/assets/originals/`) into `shared/comic/composition/__fixtures__/originals.json`: numbers only, no
  pixels and no words. `originals.parity.test.ts` checks the editorial generators against them.
- **Variety** sets which families the Director may use: Steady stays in the book's family, Varied adds Classic, and
  Bold allows any family that fits the moment (kids never get Bold).

## 3. The Director's choice

- **Planning (composed books only).** The writer names each page's `beat` (one of the moments above) and may hint a
  `composition` from a MENU of at most 10 drawable layouts this book can use (`layoutMenu`). The family's pacing line
  takes the place of the row-vocabulary rule. Books without a family keep exactly the prompt they had (the legacy
  prompt hash is pinned in the writer tests).
- **The chooser** (`chooseCompositions`, `choose.ts`) is one seeded pass over the book (deterministic for a comic). For
  each undrawn page the Director may change, it picks the layout that best serves the page's beat and words, in the
  book's family and variety, under four hard rules:
  1. never overfull while some layout with the page's panel count fits its words (the density meter);
  2. never the same page twice in a row, and a rare layout (a splash, a montage burst) at most once in 4 pages;
  3. a page that opens a new place starts on a full-width establishing slot;
  4. kids stay in their calm families (`kidsFamiliesFor(kind)`) at energy 3 or less.
- **Only layouts for the book.** Every pick suits the book's kind and page shape (`suitsBook`: a webtoon stacks, a
  strip is one row): the chooser, the sheet, `pickComposition`, the op's solver (`solvedFor`), the sanitizer (409 "That
  layout is not for this kind of book.") and `set_page_layout` (which names the layouts that do fit). An Undo's
  `restore` puts back exactly what the page had.
- **What is never changed.** Pages the person chose, drawn pages, pages drawing now (queued or rendering), pages whose
  frames were placed by hand in the editor, and pages whose layout sentence was rewritten by hand (`isHandLaidOut`: the
  page still has a composition but its sentence matches neither reading direction's solve) are never changed by the
  chooser or a family change. They only constrain their neighbours. Shuffle, a feel or a pick from the person opens the
  pages they name again (`reopen`), except drawn pages and pages drawing now.
- **"Pages differ"** (owner decision 14) when the arrangement differs or any frame edge moves by 8% of the page or
  more. `signature.ts` `differs()` is the one home of that rule; the chooser, the sheet's "Same as page N" and the page
  check all use it.
- **Free.** No model call and no picture. The chooser runs inside the plan write, so it has no line of its own: the
  writer's activity line says so instead ("Writing the page plan and its layouts", or "Rewriting pages and their
  layouts", `planActivityLabel`). The plan's fit pass runs after it, and a page it lays out again loses its composition
  (the why line is then honest); an undrawn page whose cells plan it re-lays out loses that plan's frames too, so its
  board and editor show the rows it will be drawn to (`planLayout.ts` `withoutStaleComposition`; a page set to show
  its frames keeps them).

## 4. Why each page looks the way it does

- Each composed page stores `page.composition = {id, v: 1, by: 'director' | 'person', beat?, params?}`. The why line is
  derived from the catalog and the beat (`whyLine`), never stored and never model text:
  "Big reveal: one big picture for the moment everything changes".
- It is visible, not only on hover: the Pages tab's page cards show it under the page summary (`data-line="layout"`,
  two lines at most, the full line as its title), the breakdown's selected page shows "Layout: …" under its summary
  (each page picture also carries it as its title and in its spoken label), and the plan card's plain page list shows
  it under each page. Kids read the kids names and words in every one of them. `compositionOf` returns a layout only
  while the page's layout sentence still matches it (and the layout suits the book), so a page edited by hand never
  shows a stale reason.

## 5. The Layout sheet

**Where it opens.** The **Layout** button on a page's card on the Pages tab, and **Layout** in the editor's Page
actions. Both show only where composed pages are on for the person (LAY-2: before, any composed book showed them), on
a composed book, for a page with panels that are not placed by hand on no drawing (a drawn page shown in its frames
re-crops, § 11) and that is not drawing (a page that starts drawing while the sheet is open shows "Page 3 is drawing now, so its layout waits. Ask
again when the drawing is done." and no cards). It is a popover under the button on tablets and desktops and a bottom sheet on phones (`AdaptiveSheet`), and
it loads on first use.

**What it shows** (`layoutSheetView`, `components/comicstudio/layout/layoutModel.ts`):
- A preview of the chosen layout with its name, why line and fit ("Fits", "Tight" or "Too full").
- A radiogroup of cards: **The Director's pick** first, then the layout on the page now, then the rest of the book's
  family for the page's panel count, each a small picture of its frames (`CompositionThumb`, ink only). A card that
  would repeat the page before or after it says **Same as page N** and is dimmed; it stays choosable.
- **More layouts (k)** adds every other drawable layout for the page's panel count. The layout on the page now and the
  Director's pick are always among the cards, even when they came from More layouts.
- **Shuffle** asks the chooser for the next best layout. **Mirror** and **Star picture** (which panel is the big one)
  are settings of the chosen card where the layout has them.

**Keys and screen readers.** Arrows and `[` `]` move through the cards, Home and End jump, Enter or Space uses one.
Each card's spoken label is its name, its role ("The Director's pick", "On the page now") and its note. A status line
(`aria-live`) says what happened: "Page 3 is now Big reveal."

**An undrawn page.** A tap or Enter lays the page out at once: one `page_composition` op through `studio.patch`, free,
with the Undo toast. Nothing is priced.

**A drawn page.** A tap only previews the layout. **Redraw page N to this layout** shows its price beside it in muted
ink (no colour on or beside it; people on DreamStream's allowance read a share of their usage, never $ or cents). It is
the person's own direct ask: it lays the page out and starts the redraw at once (`render_pages` with `force` and the
quoted price), and the balance check still stops it. If the layout itself did not save, nothing is started or spent
("That layout didn't save, so page 3 wasn't redrawn. Try again."). If the redraw is refused or fails to start, the old
layout is put back without an Undo entry ("Page 3 wasn't redrawn, so its layout is back as it was."). If the run is
waiting for an Approve, the sheet says what the page shows meanwhile: "Waiting for your Approve in the chat. Page 3
shows Big reveal until it is redrawn; Undo puts its old layout back." (the sheet closes while the run waits, so a
decline in chat leaves the new layout on the page, out of date, with its Undo.)

**Kids.** Three big cards, **Try another** in place of Shuffle, plain names, no fit words, no Mirror, star or More
layouts.

## 6. The page family

- On a composed book, the Pages tab (under the plan header) shows one line: **Pages: Cinematic, varied · Change**. The
  plan card's plain page list (`PlanList`, used when the breakdown card is not registered) ends with the same line.
- **Change** opens the family sheet (`FamilySheet`): the nine families as cards, each with a sample page, its blurb and
  "now" on the current one (kids: Picture book, Quiet and Classic, after the book's own Strip or Webtoon family), and
  Steady / Varied / Bold (kids: no Bold). The current family is the selected, tabbable card; when it is not offered,
  the first card is.
- Before **Use**, the sheet says what will happen: "Lays out 5 pages again. 2 drawn pages, 1 page drawing now and 1 you
  chose stay as they are." (a page laid out by hand counts as one the person chose). Use commits one patch, the format
  change and every page the Director laid out, with one Undo. Free.

## 7. In chat

- **Never asked.** The DOC SUMMARY's layout line says the Director lays out each page itself and never asks.
  `materialGaps` never raises a layout gap, and `ask_user` refuses a question about page layouts (`layoutAskRefusal`,
  `replies.ts`; `isLayoutQuestion`: layout words tied to a page or panel, "Which layout should page 2 use?", "Should
  page 3 be a splash page?") unless the person's own turn asked to choose one ("show me some layout options for page
  3"). A story question that only shares a word ("Which flower arrangement should Mara pick?", "Does the fish splash
  or dive?") is asked as usual. The refusal names the free tools only "when they are offered", and the Layout button
  on the page tile.
- **The tools** join the Director's `layout` group (`server/src/comic/tools/layout.ts`), all free:
  - `set_page_layout {pages, layout?, feel?}`: undrawn pages in a named layout, or the best layout for a feel.
  - `shuffle_layout {page}`: the next best layout for one undrawn page.
  - `arrange_book {family?, variety?}`: the book's page family and variety; every page the Director laid out follows.
- **When they are offered.** Only on a turn about page layouts (`LAYOUT_HINT_RE`, `shared/comic/composition/hint.ts`:
  "lay out page 3 as one big picture", "shuffle page 2", "make the pages more cinematic", "make page 3 more dramatic",
  "page 4 should feel calmer") on a book with pages to lay out. Arrangement, composition, shuffle and splash words count
  only next to pages, panels or layouts, and a feel word only next to a page number ("make the fight scene more
  dramatic" is a story ask). A turn that names one panel of a drawn page gets `fix_panel` alone, and a layout turn gets the three layout tools
  alone, so neither ask uses up the other's tool seats. Every other turn's tools and prompt are as before.
- **What a change does.** Each tool commits `page_composition` (and a `format` op for a family) with origin
  `director` through the conflict guard (`layout:<pageId>` keys), posts one **layout card** in chat and answers with
  the layout's name and why. A drawn page, a page drawing now or one with hand-placed frames is refused in words ("Page
  3 is drawn, so its layout stays. Open Layout on its tile to see another and redraw the page to it.", "Page 3 is
  drawing now, so its layout waits. Ask again when the drawing is done."). Kids keep calm layouts (energy at most
  `COMPOSE_LIMITS.kidsEnergy`, in `kidsFamiliesFor(kind)`); a kids strip can change its variety alone or pick Strip.
- **The layout card** (`layout_change`, `LayoutChangeCard.tsx`): "Pages: Classic → Cinematic, varied" for a family
  change, then each page before → after as small pictures with their names ("and 3 more pages" past four). **Undo**
  puts every page back exactly while the pages are still as the change left them (a cells layout's frames, shapes and
  edges included: the card's before and after carry each panel's frame, `LayoutSnapshot.frames`); after that the card
  says it can no longer be undone. A settled card is never mounted (`settle.ts`).

## 8. Data and ops

- `doc.ts`: `LayoutBeat`, `LayoutFamilyId`, `LayoutVariety`, `PageComposition`, `Page.composition?`,
  `Format.layoutFamily?`, `Format.layoutVariety?`. `normalizePage` and `normalizeDoc` drop malformed values; absent
  stays absent. The composition is not part of a page's drawing hash.
- **Op** `page_composition {pageId, composition | null, restore?}` (`composition/ops.ts`): without `restore`, the
  layout sentence and panel sizes are solved from the catalog (the op carries no free text); `restore` is written only
  by the exact inverse and brings back the page's earlier sentence and sizes. The server's sanitizer
  (`sanitize/panels.ts`) accepts catalog ids, enums and bounded numbers only, and refuses handmade books, a wrong panel
  count, layouts that cannot be drawn, a new layout not for the book's kind or page shape (409), and any change to a
  page drawing now (409, Undo included: it waits until the drawing is done). The `format` sanitizer accepts `layoutFamily` and `layoutVariety` (enums).
- **Card** `LayoutChangeCard {type: 'layout_change', changes: [{pageId, n, before, after}], family?}` with
  before/after `{layout, sizes, composition?}`.
- Limits (`COMPOSE_LIMITS`, `shared/comic/limits.ts`): the 8% edge, one rare layout in 4 pages, a MENU of 10, kids
  energy 3 and three cards, the split between tiers 0.3-0.7.
- No SQL: everything lives in the comic document.

## 9. The page check

A composed book's page check notes two pages in a row with the same shape (`rhythmIssues`, `pagePlanCheck.ts`):
"Page 4 has the same layout as page 3: Shuffle one of them so the pages don't repeat." It is a note only, never sent
back to the writer: the chooser already avoids a repeat whenever another layout exists, so one left here is a page the
person chose, a drawn page, or a panel count with only one layout.

## 10. Start a comic like this

A Studio Original's brief also carries `Layout: <family>` and `Page shape: <aspect>`
(`library/originalLooks.ts`, measured from its pages). The draft (`directorDraft.ts`, `composition/draftLines.ts`)
reads only a known family and a known page shape, sets `format.layoutFamily` and `pageAspect` where composed pages are
on for the person (`composedPagesOn`; off, both lines are ignored and the comic stays Classic), and never echoes either
line into the story. See `public-library.md`.

## 11. Drawn to the layout (LAY-2)

Comic Studio release 4, package LAY-2. Where composed pages are on, a composed page is drawn into its layout's
borderless cells and cut exactly to its frames. Each drawing is checked against its cells for free, and the page says
honestly how it went: ok, loose or off. "Make panels editable" is free for everyone.

**The switch.** `COMIC_COMPOSED_PAGES` (`caps.composedPages`, `shared/comic/capabilities.ts`; `off | admins | all`,
admins at release). Off: no new layout can be picked (the sanitizer refuses a new `page_composition` with 403; an
Undo's `restore` still puts back exactly what the page had), drawing is today's byte for byte, and no Layout button,
notice, sweep or re-crop shows. Pages already drawn keep their frames. "Make panels editable" is not behind it.

**Which pages** (`shared/comic/composition/cells.ts`). `cellsMode(doc, page, caps)` is the switch and `cellsPlanned`:
a page whose composition is known for its panel count (a row-safe entry, whose cells are the layout as drawn, or a
cells entry, whose cells are its planned frames), in a book lettered over the art, not handmade, whose page model still
has a reference slot for the guide after the comic's own references (`guideSlotLeft`). The guide takes the 'guide' slot
of STY-1's order (guide, characters, samples, places, previous page, earlier art) and never pushes a style sample out.
Every other page draws exactly as before.

**Cells entries** (`catalog.ts` `isCellsEntry`): Stagger pair, Offset two + wide, Lone picture, Slanted pair, Slanted
three, Edge to edge + corner, Wide + round window, One picture, lifted (a shadow) and Open memories. They can be drawn only in cells
mode (`drawableFor(entry, cells)`); each names a row-safe fallback with the same panel count, whose sentence the page
keeps (the page hash and a page drawn without its guide read one sentence). A family listed in `CELLS_WITHDRAWN`
(empty at release) draws from its fallbacks. Picking one (`page_composition`, `composition/ops.ts`) plans each panel's
frame and keys its shape (a polygon or an ellipse), its edges (slanted, open, to the page edge) and the page's shadow by
panel id. Its inverse is exact (the frames go and the sentence and sizes come back).

**The guide and the prompt** (server). `panelize/wireframe.ts` `renderCellsGuide` draws light grey cells on white paper
with no lines: polygons, ellipses, bleeds to the page edge, insets inside a white ring, each cell grown a little about
its centre so a drawing that drifts slightly is still found (`COMPOSE_LIMITS`). It is sent as the PAGE LAYOUT GUIDE
reference whatever `COMIC_LAYOUT_GUIDE` says, and never stored. The cells branch of `prompts.ts` `layoutBlock` says to
draw into the grey cells, gives one line per cell (where it is, its shape on the page, straight, slanted, open or to the
edge) and the faces rule (a face stays 8% inside its cell's edge); the crisp-borders line goes. Every other page's
prompt is byte for byte as before. If the guide cannot be drawn, or no slot is left after the compile, the page is
compiled from its fallback sentence and the job goes on.

**The check** (`panelize/cells.ts` `measureCells`, $0, numbers only). A small grey copy of the drawing; per cell,
picture just inside its edge and white paper just outside the grown cell, with a shift search of 3% of the page and a
drawn-border inset on straight sides. A cell's score is the lower of the two and the page's is its lowest cell: ok at
0.85 or more, loose at 0.6 or more, else off. It never throws (on an internal error the page commits as it would have
before LAY-2) and logs `comic_cells_measured {status, score, family, cells}`.

**The commit** (`jobs.ts`, in the render's own commit: one moment, one Undo). Ok and loose land with `page_cuts` by
`'guide'` on the new drawing (path-guarded; loose notes `'loose'`) and `page_frames` (`artMode: 'panels'`, the planned
cells). Off lands with the cuts noted `'off'` and the page stays one picture, as drawn, and the chat says "Page 3 didn't
follow its layout, so it's shown as drawn and wasn't redrawn. Keep it, or redraw it to the layout from the page."
Nothing is retried and nothing more is spent. After the page check, `panelizeAfterLetter` slides a guide cut that clips
a face the check found inside the drawn slack (`faceSafeCuts`; free, path-guarded). An edit of the page (whole-page or
a marked area; a panel edit already did) carries the guide's cuts onto the edited drawing, so a page shown in its
cells stays in its panels; an edit of a page that came out off stays one picture.

**What the person sees** (the notice and the re-crop in `components/comicstudio/layout/`, loaded on demand; the words
in `board/cellsModel.ts` and the making sweep in `board/CellsSweep.tsx`, which the board, the editor and the timeline
import at first paint; no file outside `layout/` imports that folder statically, `tests/config/layoutLazyGuard.test.ts`):
- While a cells page draws, its card shows its cells over it, each with the making sweep (`CellsSweep`; decoration only,
  under the card's status words, no timer of its own; never in the reader).
- **Ok:** nothing to say. The page shows in its cells.
- **Loose:** "Panel 2 is cropped tight." · **Reframe** (free) opens the page in the editor on that panel. The note goes
  once that panel is reframed or the cuts are edited.
- **Off:** "Page 3 didn't follow its layout. It's shown as drawn, and nothing more was spent." · **Keep it as drawn**
  (free: the guide's cuts are cleared, with Undo) · **Redraw to the layout · price**. The redraw is the person's own
  direct ask (`render_pages` with `force` and its quote): it starts on the tap and states its cost, and the balance
  check and a stale price still stop it at Approve ("Waiting for your Approve in the chat.").
- The notice (`CellsNotice`, loaded lazily) is ink only: no colour on its words, its price or its buttons, and people on
  DreamStream's allowance read a share of their usage, never $ or cents. On a phone it is a full-width card with 44 px
  buttons; wider, one quiet row. It is a `role="status"` and every button is reachable by keyboard.

### Make panels editable

`panelize_page` (`server/src/comic/actions/panels.ts`; free, for everyone, not behind the switch): a drawn page shown as
one picture becomes its panels and looks the same. The cuts come from, best first, the drawing's own cuts (one per
panel), the page check's panel boxes, the drawing's white gutters (`panelize/cells.ts` `gutterScan`), else the layout
it was drawn from. One commit (server-stamped cuts on this drawing, path-guarded, and the page shown in its frames)
with origin `'user'`: one Undo puts it back as one picture. Refused while the page draws, on a handmade book, with no
drawing, or when its panels are already editable (`makeEditableView` hides the button in exactly those cases and shows
it waiting, with its reason, while the page draws). Ways in: the page card, the board's page menu ("Make panels
editable · Free") and the editor's Page actions (a phone shows them in its Tools sheet).

### Re-crop

On a drawn page shown in its frames (made editable, or drawn into cells that followed), the Layout sheet lists the
layouts with its panel count, the page's own first. Each card says **Fits the drawing** or **Needs a redraw to fit**
(`recropKeep`: every new frame keeps at least 80% of its panel's drawn picture; fits sort first). A tap re-crops for
free: one `page_composition` op that moves only the frames, with the Undo toast ("Page 2 is re-cropped as Big
reveal."). Shuffle prefers the next layout that fits. After a layout that needs a redraw, **Redraw page 2 to fit this
layout · price** (`render_pages` with `force` and its quote) is the only spend. Where cells pages are on, the redraw
follows the page's cells (its frames). Elsewhere a drawing follows the page's sentence, which a re-crop leaves as it
was, so the page first leaves its frames and takes the layout's sentence (`page_frames` with `artMode: null` and the
layout's `page_composition`, one Undo), and then redraws to the layout the person picked; a save that fails spends
nothing, and a refused redraw puts the frames and the old sentence back at once. Kids read "Page 2 is drawn. Pick a new
look and the picture is cut to it, free."

### Readers, print and exports

`compose/pageNodes.ts` `composeScene` draws a cell's shape (`framePathD` with the shape), slanted and polygon borders,
an open edge's paper feather (stacked strokes inside the clip) and the shadow (a fill under the frame) the same in the
editor, the readers, print, PDF and image exports (`compose/parity.test.ts`, `compose/cells.test.ts`). A published
snapshot carries only what readers draw (the shapes, edges and shadow keyed by panel); who chose the layout, its beat
and its settings stay private, and a page without shapes publishes exactly as before.

### Cost

One extra reference image per page drawn into cells (the guide), on the quote's existing "extra references" line
(`plan.ts` `quoteRenderPages`, `q.cells`; the client and the server read the same rule) inside the one Approve. The
check, the face reframes, Keep it as drawn, a re-crop and Make panels editable are free. After the switch is turned off,
a planned page may quote one reference it no longer sends (inside the stale-quote tolerance).

### The eval

`server/scripts/layoutEval.ts` (dev only) draws each cells family on each candidate model with the real guide and
prompt, measures every page with `measureCells`, and reports ok, loose and off per model and family, with the families
to add to `CELLS_WITHDRAWN`. It spends on the owner's own key: it refuses without `--spend`, without that key, or in CI
(`layoutEval.test.ts` tests the refusals only). It has not been run for this package; `all` waits on it.

## 12. Shape it by hand (LAY-3)

The page editor's **Layout** mode (the controls, keys and devices: [pro-edit.md § 12](pro-edit.md#12-layout-mode-lay-3-release-4))
lets the person move the lines between pictures, slant them, resize and add panels, and change edges, the shadow,
breathing room and mirror. Every change is free and has an exact Undo; on a drawn page it re-crops the drawing at once.

### Where

Only where composed pages are on for the person (`composedPagesOn`), on a book that is not handmade, and only where the
page's panels are its own to shape (`layoutModeOf`, `shared/comic/editor/handLayout.ts`): a drawn page shown in its
frames, or a page not drawn yet while it draws into its cells (`cellsMode`: its frames are what gets drawn). A drawn page
shown as one picture first needs **Make panels editable** (free); any other undrawn page keeps the Layout sheet. Where
Layout mode is not offered there is no button for it at all.

### The edits (shared, pure)

`shared/comic/editor/handLayout.ts` wraps the frame engine (`editor/frames.ts`: gutter drag, corner resize, split, join,
add a frame, bigger) and adds its own:

| Edit | What it does | Bounds |
|---|---|---|
| Move a line (`handGutterDragEdit`) | moves the line between pictures; snaps at ⅓ · ½ · ⅔ of the room its pictures share; a slanted line keeps its tilt | every frame keeps `frameMin` |
| Slant a line (`slantGutterEdit`) | both sides become convex four-point shapes in `composition.shapes`; the boxes grow to hold them; 0 straightens | rise ≤ `COMPOSE_LIMITS.slantMax` (0.12 of the page); the gap never narrows below the current gap or `guideGapMin`; a frame slanted on the other axis refuses in words |
| Edge (`edgeEdit`) | Straight · Slant · Open · To the edge (`composition.edges`; Straight removes); To the edge pushes that side of a frame on the margin out to the page edge | that side only |
| Shadow (`shadowEdit`) | the page's offset shadow on or off | `COMPOSE_LIMITS.shadowMax` |
| Breathing room (`breatheEdit`) | levels 0–3 set `params.space` (0, 0.01, 0.02, 0.03): every inner line widens, frames shrink on their inner sides only, the outer margins stay | `COMPOSE_LIMITS.spaceMax`; refuses where a frame would go below `frameMin` |
| Mirror (`mirrorEdit`) | frames and shapes flipped left for right; `params.mirror` toggled | — |

Every edit returns one `EditResult` whose ops carry the frames (`page_frames`) and the composition together, so one Undo
puts both back. The composition is written by a new form of the existing op: `page_composition` with `keep: true` sets
the composition only (sentence, sizes and frames stay; the edit's own `page_frames` shapes them), always `by: 'person'`,
so the chooser leaves the page alone; its inverse is the existing restore form. A frame that moves makes the page's
layout the person's own: the composition id becomes `custom` (`CUSTOM_COMPOSITION`, no catalog entry; shapes and edges
kept for the panels that survive, and a slant on a panel whose box changed is dropped with its partner, said in the
toast: "Panel 2 is straight again."). Edges and shadow keep the id; breathing room and mirror keep it with their
params where the frames are what the page shows or draws. The server's sanitizer takes the `keep` form only
from the person, with composed pages on, for the page's own composition id or `custom`: a `keep` carrying any other id
(a stale page, or a pick dressed as a keep) is refused (409, "The page changed: that is not its layout any more.")
before the catalog is read, so it never skips the drawable and suits-this-book checks a new pick takes; `custom` is
never a pick of its own. A `custom` page with every panel framed draws into its own frames (`cellsComposition`, `cellsOf`,
`plannedFrameBoxes`), and the writer's fit pass keeps it (`planLayout.ts withoutStaleComposition`).

Data added: `CompositionParams.space` (Breathing room; normalized, never hashed), the `custom` id, `COMPOSE_LIMITS.slantMax`
and `spaceMax`, and `CompositionOp.keep`. No SQL.

### Fit words on a drawn page ($0)

`shared/comic/panelize/reach.ts` `cropReach(doc, page, panelId, box?, hold?)` reads how much of the panel's drawn
picture a frame at `box` still shows, with the person's fit ignored (the re-crop's rule):

- **Fits the drawing** when at least 80% of the picture stays (`RECROP_KEEP`, the line LAY-2's re-crop words use);
  otherwise **Needs a redraw to fit**. Kids: "The picture fits" / "Needs drawing again to fit".
- **May look soft** once the crop is enlarged past `EDITOR_LIMITS.upscaleSoft` (1.5×).
- While a frame is being changed, a dotted outline shows the largest frame that still fits, read from the frame as the
  finger leaves it and grown from the side that moves: the sides the gesture holds stay put (`reachHoldOf`: a line
  dragged below a panel holds its top, a corner holds the opposite corner; an axis where both sides move is read around
  its middle). The frame lies inside the outline exactly while the fit word says it fits, so **Beyond this needs a
  redraw** (kids: "Past this, the picture needs drawing again") shows exactly when the word says **Needs a redraw to
  fit**, never one without the other. The words follow the finger; nothing is saved until the release.

Without a panel picked, the page says which panels no longer fit ("Panel 1 needs a redraw to fit.").

### Redraw to fit (direct asks)

Two asks, each the person's own direct ask: it starts at once and states its cost, and the server's balance check still
stops it (a fresher price, the confirm-always setting or the budget open Approve instead: "Waiting for your Approve in
the chat."). Prices in ink only, never a colour on or beside them or the button; people on DreamStream's allowance read
a share of their usage, never `$`.

- **Redraw panel 2 to fit · price** (kids: "Draw picture 2 again to fit"): `fix_panel {mode: 'extend', quotedUsd}`, one
  panel job on the comic's model plus the page check, the same price list as the quick fixes (`panelFixJobs`). The
  server (`actions/panelFix.ts panelFixBounds`) grows the panel's cut to its frame's shape inside the drawing and clear of
  every other panel's cut (shared `extendBox`). A frame that already fits, a page not shown in its frames, no room to
  grow and a marked area ("Redrawing panel 2 to fit takes the whole panel.") are refused in words before any spend.
  The crop, the paste and every recheck use that box; the instruction is written by the server ("composed for the new
  shape"); the new version's cut for the panel becomes the box, so the frame shows its whole picture again. The
  lettering stays, and the earlier take stays in the page's History.
- **Redraw page 3 to fit · price** (kids: "Draw page 3 again to fit"): `render_pages {pageIds, force, followFrames,
  quotedUsd}`, offered only where this page draws into its frames: `cellsMode` for the page (`layoutModeOf`'s
  `cellsPage`: cells pages on for this person and book, and the page has a layout of its own, a catalog cells entry or
  `custom`), so the redraw draws the layout shown: a `followFrames` redraw of a page in cells mode draws its cells from
  its current frames (`jobs.ts`). A book that could take cells is not enough: a drawn page with no layout of its own
  (its frames moved by a checks quick fix or an older edit) redraws from its row sentence, so it is offered only the
  panel ask, and its page quote is never computed. Elsewhere only the panel ask is offered.
- **The Director** can ask for the panel redraw too (`fix_panel` mode `fit`, mapped to `extend`); like every fix the
  Director starts, it waits for Approve.

### Reading order

After an edit, when the frames now read in another order than their numbers (straight frames, so a slant never reads as
a jump; right-to-left books read right to left), a soft note says so: "Readers may read panel 3 before panel 2", with
**Renumber the panels** (free, one `panels_order` op, Undo; kids: "Fix the order"). Nothing is renumbered by itself.

## 13. Gallery and QA

- Gallery: Settings → Gallery → Comic Studio, "Page layouts" (`layout/LayoutGallery.tsx`): the sheet undrawn, drawn on
  the allowance and on an own key, for kids, the family sheet and the layout card; LAY-2: a page drawing into its cells
  (the sweep), the loose notice, and the off notice on the allowance and on an own key (`cellsDemoDoc`).
- QA scene `layout-sheet` (`qa/app/scenes/layout-sheet.tsx`): `?surface=app&scene=layout-sheet` with `page=drawn`,
  `who=key`, `kids=1`, `view=family`, `view=card` and `open=0`. Nothing reaches the network; taps are recorded in
  `window.__qaOps`.
- QA scene `composed-page` (`qa/app/scenes/composed-page.tsx`, LAY-2): `?surface=app&scene=composed-page` shows the
  board's page cards for a cells comic (ok, loose, off and drawing); `state=ok|loose|off|drawing` shows one, and
  `who=key` prices in dollars. Keep, Redraw, Make panels editable and Undo are recorded in `window.__qaOps`.
- Gallery, LAY-3: "Shape it by hand" demos in `LayoutGallery.tsx` (`handLayoutDemoDoc`): a drawn page whose panels fit,
  a reshaped panel that needs a redraw on the allowance and on an own key, the kids' bar, and the reading-order note.
- QA scene `layout-mode` (`qa/app/scenes/layout-mode.tsx`, LAY-3): `?surface=app&scene=layout-mode` opens Layout mode on
  a drawn page with panel 2 chosen; `state=fits|reshaped|order`, `who=allowance|key`, `kids=1`, `pick=0` (none chosen).
  The bar takes the device's presentation (a dock on a phone, at most 40% of the stage; a right rail on a landscape
  phone; a popover beside, above or below the chosen panel elsewhere, docked at the stage's foot when none has room);
  Done leaves and a button opens it again. Edits and redraws are recorded in `window.__qaOps`; nothing reaches the
  network.

## 14. Tests

- `shared/comic/composition/`: `catalog.test.ts` (catalog properties, the solver, `differs`), `choose.test.ts` (the
  chooser: hard rules, kids, sticky pages, determinism), `change.test.ts` (the change, its caption and Undo, draft
  lines), `originals.parity.test.ts` (the measured Originals).
- `shared/comic/`: `comic.contract.test.ts` (the op is in the contract), `undo.test.ts` (the op's exact inverse),
  `conflicts.test.ts` (`layout:<pageId>`), `settle.turns.test.ts` (the `layout_change` card), `pagePlanCheck.test.ts`
  (the rhythm note).
- `server/src/comic/`: `writer.test.ts` (composition mode; the legacy prompt kept byte for byte),
  `tools/layout.compositions.test.ts` (the three tools, the group's `when` and halves, drawing pages, a webtoon's
  refusal, a kids strip), `sanitize/panels.test.ts` (a page drawing now, a layout for another kind, restore),
  `askLess.test.ts` (`layoutAskRefusal`, story questions asked as usual), `directorDraft.test.ts` (draft lines only
  where composed pages are on), `routes/comic.routes.test.ts` (a new comic's family only where composed pages are on).
- `components/comicstudio/layout/layoutModel.test.ts` (the page's layout kept among the cards, kids strip and webtoon
  rows), `LayoutSheet.test.tsx` (radiogroup and keys, Same as page N, kids words, a governed person sees no $, Redraw
  with force and its quote, no spend when the layout did not save, the old layout back on a refusal, the Approve note,
  a page drawing now, no colour, the family sheet, the card's Undo), `LayoutGallery.test.tsx`, `PageEditor.test.tsx` (the editor's Layout),
  `qa/app/scenes/layout-sheet.test.tsx`, `board/PagesTab.test.tsx` and `breakdown/BreakdownCard.test.tsx` (the
  visible layout line, kids words, none on a book without a family), and the registry tests (`features.test.tsx`,
  `seams.test.tsx`).
- LAY-2: `shared/comic/composition/cells.test.ts` (which pages, the op's frames, shapes, edges and exact inverse, the
  guide cells, the quote's guide reference, ok/loose/off and their ops, the faces check and face-safe reframes,
  `recropKeep`), `catalog.test.ts`, `server/src/comic/panelize/cells.test.ts` (`measureCells` and `gutterScan` on
  synthetic drawings), `jobs.cells.test.ts` (one commit with the cuts by guide, off as drawn with its notice and never
  retried, the gate's guide reference, a redraw's cuts, an edit keeping the guide's cuts, the switch off drawing from
  the row sentence), `change.test.ts` (the card's Undo of a cells layout), `server/src/comic/planLayout.test.ts` (the fit
  pass drops a stale cells plan's frames), `prompts.test.ts` and `prompts.samples.test.ts` (the cells branch, classic pages byte for
  byte, the guide never pushing a sample out), `actions/panels.test.ts` (Make panels editable: its seeds, one moment,
  its refusals), `sanitize/panels.test.ts` (the switch, cells books, Undo), `publication/snapshot.ship2.test.ts`,
  `routes/comic.routes.test.ts`, `tests/config/envMatrix.test.ts`, `server/scripts/layoutEval.test.ts` (its refusals),
  `components/comicstudio/compose/cells.test.ts` and `parity.test.ts`, in `components/comicstudio/layout/`:
  `CellsNotice.test.tsx`, `layoutModel.test.ts` and `LayoutSheet.test.tsx` (the re-crop, and Redraw to fit without
  cells), `LayoutGallery.test.tsx`; in `board/`: `cellsModel.test.ts`, `CellsSweep.test.tsx`, `PageEditor.test.tsx` (no
  Layout without the switch); `tests/config/layoutLazyGuard.test.ts` (the lazy folder), `timeline/BookTimeline.test.tsx` (the menu item) and `qa/app/scenes/composed-page.test.tsx`.
- LAY-3: `shared/comic/editor/handLayout.test.ts` (every edit and its exact Undo, slants convex with at most eight
  points and the gap kept, shadow and breathing room inside their limits, mirror and right-to-left reading, a composed
  page becoming the person's own, a custom page drawing into its frames, `cropReach` inside, at the edge, beyond and upscaled, `extendBox`,
  the outline grown from the side that moves and agreeing with the fit word, `cellsPage` per page, the reading-order
  note and its Renumber, the spoken names), `server/src/comic/sanitize/panels.test.ts` (the `keep` form and `custom`; a
  `keep` with any other catalog id refused), `planLayout.test.ts` (a custom page kept), `jobs.panelFix.test.ts` (Redraw panel to fit: the price
  stated, the grown box that becomes the cut, the refusals before any spend, the Director's waiting for Approve), in `components/comicstudio/layout/`: `layoutModeModel.test.ts`, `LayoutMode.test.tsx`
  (fit words and the dotted outline agreeing, the two redraws with their quotes, no page ask on a page without a layout
  of its own, Approve, no `$` for a governed person, no colour, the kids' More, the Shadow toggle's one name, handles
  under a pinch, the phone dock's scroll), `layoutModeModel.test.ts` (where the popover goes, the dock's cap),
  `LayoutGallery.test.tsx`;
  `editor/shell.test.tsx` (the F key), `qa/app/scenes/layout-mode.test.tsx`, and `tests/e2e/editor.touch.spec.ts`
  § Layout mode on touch (written; run through the release slot).

## 15. Left out, and why

- Zones and page design (furniture, captions placed by layout: LAY-4). Nothing is stubbed for them in the UI.
- Layout mode (LAY-3): free polygons beyond slants (catalog shapes stay catalog-only); dragging a panel's body to move
  it (arrows move it, a drag picks it); a separate pinch zoom (the editor's stage zoom serves); balloons are not edited
  while Layout mode is on. "Redraw page N to fit" is offered only where this page draws into its frames; elsewhere a
  reshaped panel is redrawn on its own.
- Drawn borders are found on straight sides only, not on slanted or round ones: they are rare in a borderless guide,
  and the faces rule keeps faces away from those edges.
- A rough or brush border on a shaped cell draws as a plain outline; an open edge's feather is stacked strokes, not a
  true blur (the same in every renderer).
- The chooser does not run again by itself after a page is added, split, merged or moved: those ops stay as they were.
  The person can Shuffle or ask for the pages to be arranged again.
- The preview lives in the sheet; nothing ghosts over the page itself on hover.
- The phone editor's own toolbar has no separate Layout entry: the Page actions (which a phone shows in its Tools sheet)
  carry it.
- A page laid out from chat is marked as the person's (`by: 'person'`), so the chooser keeps it.

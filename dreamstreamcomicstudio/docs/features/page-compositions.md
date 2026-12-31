# Page layouts: every page laid out for its moment (LAY-1 to LAY-5)

Comic Studio release 4 ("layouts"), package LAY-1. The Director lays out each page of a new comic for what happens on
it (a wide view to open a scene, one big picture for a reveal, quick cuts for action, room to breathe for a quiet
beat), says why in one plain clause, and never asks the person to choose. The person can see and change any page's
layout for free from its **Layout** sheet, change the whole book's **page family** in one tap, or ask in chat; every
change has an exact Undo. Only redrawing an already drawn page to a new layout costs anything, and that is the
person's own direct ask with its price. Since LAY-2 a composed page is drawn into its layout's borderless cells, cut
exactly to its frames, and says honestly whether the drawing followed (§ 11, Drawn to the layout). Since LAY-3 the
person can shape a page by hand in the page editor's Layout mode, and a drawn page says honestly whether each reshaped
panel still fits its drawing (§ 12, Shape it by hand). Since LAY-4 a comic can wear a page design around its pictures
(§ 16, Page designs), and since LAY-5 the nine Studio Originals' own pages are designs too (§ 17).

Code: `shared/comic/composition/` (the catalog, the chooser, the op and the change), `server/src/comic/planLayout.ts`
and `tools/layout.ts`, `components/comicstudio/layout/` (the sheets and the card; loaded lazily).

## 1. Which books

- **Composed books.** A book is composed when `format.layoutFamily` is set and it is not a handmade book
  (`isComposed`, `shared/comic/composition/family.ts`). A new comic gets its family when it is created
  (`POST /api/comic/projects`, `defaultLayoutFormat(kind, kids)`) wherever page layouts are on for the person.
- **Two switches, two halves** (`docs/infrastructure/ENV_MATRIX.md`):

  | Cap (switch) | Who, at release | What it turns on |
  |---|---|---|
  | `caps.composedLayouts` (`COMIC_COMPOSED_LAYOUTS`) | everyone | the Director's free choice of layout per page, the Layout and family sheets, the book strip, Design these pages, and the layout tools in chat, over **row-safe** layouts only |
  | `caps.composedPages` (`COMIC_COMPOSED_PAGES`) | admins | the same over every layout, **drawn into its cells** (§ 11), plus Layout mode (§ 12) and page designs (§ 16) |

  `composedLayoutsOn(caps)` is true with either; `composedPagesOn(caps)` is the second alone. The first half costs
  nothing: a page chosen without cells drawing is marked `composition.plain`, so it is drawn from its row sentence with
  no guide picture, quotes exactly what plain rows quote, and stays that way if cells drawing is turned on later. With
  both off a new comic stays Classic exactly as before (no family, plain rows).
- The create waits only for the person's base caps (plan, role, flags) before the store write; the usage read runs
  beside the write.

  | Kind | Family, variety |
  |------|-----------------|
  | comic | Cinematic, varied |
  | manga | Manga, varied |
  | webtoon | Webtoon, varied |
  | strip | Strip, steady |
  | storybook, or a kids book | Picture book, steady (a kids webtoon or strip keeps its own family, steady) |

- **Older books, imports and handmade books** have no family. Their writer prompt, plan schema, layouts, page hashes,
  drawing, export and publishing are exactly as before. An older or imported comic with pages shows one line, "Pages:
  plain rows · **Design these pages**" (`BookLayoutRow`, `canDesignPages`): it opens the family sheet on the family a new
  comic of its kind starts with, says "Lays out 10 pages. 2 drawn pages stay as they are.", and Use gives the book its
  family in one free edit whose Undo takes it away again. A handmade book never shows it.
- **Kids** (`layoutAudienceOf(doc, caps)`): a young creator, the simple voice, or a comic whose own voice is young or
  simple. They stay in the Picture book, Quiet and Classic families (a kids strip or webtoon also keeps its own Strip or
  Webtoon family, first: `kidsFamiliesFor(kind)`) at energy 3 or less, see three big cards and plain words, and are
  never shown a "child", an age or a name anywhere in a card, prompt or log. The chooser, the family sheet, the Layout
  sheet and the chat tools all use the same list.
- **Make my comic.** When the draft chooses a different kind, or a kids book, the family the comic was created with is
  re-picked to match (a picture book lays out like one). A family the person or a layout line chose stays.

## 2. The catalog and the families

- **Ninety-six layouts in nine families** (`catalog.ts`, `grammar.ts`): sixty row-safe and thirty-six drawn into cells. Classic, Editorial, Manga, Cinematic, Action, Quiet,
  Picture book, Webtoon and Strip. Each layout has a plain name (and a kids name where the name is jargon), its panel
  count, the moments it serves (`open`, `establish`, `talk`, `build`, `action`, `reveal`, `quiet`, `montage`, `turn`,
  `climax`, `close`), an energy from 1 (calm) to 5 (explosive), the kinds and page shapes it suits, and the reason the
  Director gives for it. A shape two families share is one entry, so a page never repeats under two names.
- **Classic is the editor's fifteen page templates.** `editor/templates.ts` is now a view over the catalog, with the
  same ids and the same layout sentences.
- **Row-safe layouts** go through the row blueprint (`pageGeometry.ts`) from their sentence, so their frames are exactly
  what a person could already get. They include tiers that grow to a landing, a tall panel beside a stack, a small
  picture in the corner of a big one, and pages of four to nine panels.
- **The page grammar** (`grammar.ts`): twenty-seven pages a comic reader expects beyond rows of equal boxes. Uneven
  tiers, pictures that run off the paper, a page-high picture, a close look set inside a big picture (`z` puts it on
  top), leaning cuts, white space used on purpose, and six-panel pages. Each is drawn into its own cells and names a
  row-safe `fallback` with the same panel count, so it is only a candidate where cells drawing is on.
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
- **The star.** The writer also names the panel each page is about (`star`, 1-based, in the composed plan's schema only).
  Without one, the biggest panel it asked for is the star, and a page that lands (a reveal, a turn, a climax, action, a
  build) leans to its last picture, a page that opens to its first (`pacing.ts` `starFor`).
- **The chooser** (`chooseCompositions`, `choose.ts`) is one seeded pass over the whole book (deterministic for a
  comic). For each undrawn page the Director may change, it picks the layout that best serves the page's beat and words,
  in the book's family and variety, under four hard rules:
  1. never overfull while some layout with the page's panel count fits its words (the density meter);
  2. never the same page twice in a row, and a rare layout (a splash, a montage burst) at most once in 4 pages;
  3. a page that opens a new place starts on a picture that fills the view: across the page, or nearly half of it;
  4. kids stay in their calm families (`kidsFamiliesFor(kind)`) at energy 3 or less.

  Below those, taste (`pacing.ts`): the star gets the biggest picture, and is never tucked
  into a corner inset when the writer named it; a picture's shape suits its shot (a wide view is
  wide, a figure is tall); the book is remembered, so a layout does not come back while others are fresh; and after two
  plain pages the next one breaks the grid (a bleed, an inset, a slant, white space, one big picture).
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

**Where it opens.** The **Layout** button on a page's card on the Pages tab. In the page editor the same choices are in
the Layout panel (below), with no button to press first. Both show only where page layouts are on for the person (§ 1),
for a page with panels that are not placed by hand on no drawing (a drawn page shown in its frames
re-crops, § 11) and that is not drawing (a page that starts drawing while the sheet is open shows "Page 3 is drawing now, so its layout waits. Ask
again when the drawing is done." and no cards). It is a popover under the button on tablets and desktops and a bottom sheet on phones (`AdaptiveSheet`), and
it loads on first use.

**What it shows** (`layoutSheetView`, `components/comicstudio/layout/layoutModel.ts`):
- A preview of the chosen layout with its name, why line and fit ("Fits", "Tight" or "Too full").
- A radiogroup of cards: **The Director's pick** first, then the layout on the page now, then the rest of the book's
  family for the page's panel count, each a small picture of the page it makes (`CompositionThumb`, ink only: slants,
  rounds, pictures to the page edge, insets in their ring of paper, open edges and the lifted shadow, `thumbShapes.ts`). A card that
  would repeat the page before or after it says **Same as page N** and its picture is dimmed (the words keep full
  strength, so they stay readable); it stays choosable. A card's name and its note wrap on a narrow card; none is cut
  with an ellipsis.
- **More layouts (k)** adds every other drawable layout for the page's panel count. The layout on the page now and the
  Director's pick are always among the cards, even when they came from More layouts.
- The preview **glides** from one layout to the next (transform and opacity only, `--ds-motion-enter`); a different panel
  count fades across, and with reduced motion it changes at once. The book strip does the same.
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
("That layout didn't save, so page 3 wasn't redrawn. Try again."). If the server says no to
the redraw, the old layout is put back without an Undo entry, with the reason ("Page 3 wasn't redrawn, so its layout is
back as it was."). If no answer comes (the connection dropped), the new layout stays, because its picture may be on the
way: "The connection dropped. Page 3 may still be drawing. It shows here when it lands." If the run is
waiting for an Approve, the sheet says what the page shows meanwhile: "Waiting for your Approve in the chat. Page 3
shows Big reveal until it is redrawn; Undo puts its old layout back." (the sheet closes while the run waits, so a
decline in chat leaves the new layout on the page, out of date, with its Undo.)

**Kids.** Three big cards, **Try another** in place of Shuffle, plain names, no fit words, no Mirror, star or More
layouts.

### The Layout panel

The page editor's **Layout** mode (`components/comicstudio/layout/LayoutPanel.tsx`, loaded on first use) is the place to
change a page's layout with the page beside it as the preview. It works on every book, one planned before page families
included.

- **Every layout at once** (`LayoutPicker` with `inline`), in groups by what looks different first (`layoutGroupsOf`):
  Best for this page, One big moment, Slanted, Small pictures on a big one, To the edge of the page, Even rows. A layout
  is in one group only, and a group with nothing to offer is not shown. The slanted, inset and edge groups need pages
  drawn into cells (§ 11).
- **The page's own pictures.** On a drawn page each card shows this page's panels where that layout would put them
  (`pageArt.ts` cuts the drawing at thumbnail size). A withheld drawing is never shown: the cards show numbers.
- **One panel by hand** (`PanelTools.tsx`). Pick a panel by its number or by tapping it on the page, then: Smaller,
  Bigger or A page of its own; Farther or Closer; Earlier, Later or Swap with; Join with the next, Split in two or
  Remove. Every one of these is the edit the Director makes in chat (`shared/comic/structure/edit.ts`), so a tap and a
  sentence are the same change with the same Undo. Smaller and Bigger pick the nearest layout that really changes that
  panel's size (`resizeChoice`).
- **Nothing is picked for the person.** A card is marked only when the page has that layout now. The larger preview,
  its button and its price appear with the first pick.
- **On a phone** the panel is the page's tools: tapping Layout lifts them to half the screen, with the page above.
- **One picked panel.** Where the page has handles of its own (`LayoutMode`), a panel picked on the page is the one picked
  in the panel, and the other way round (`panelId`, `onPanelId`: the panel itself, so it stays picked when it moves and is
  let go when it is gone). On a phone the panel's bar waits while the tools sheet is
  up, and a layout picked in the sheet leaves the sheet open.
- **The sketch is the plan.** A page not drawn yet shows slanted and round panels in their own shape (`PlanSketch`).
- **Money.** A page not drawn yet changes on the tap, free, with Undo. A drawn page shows the page before and after and
  what drawing it again costs, and nothing changes until **Change it and redraw** is pressed. A refused redraw puts the
  page back. If the page's panels change before the answer, the question is put away and says so.
- **Who sees what.** Only a young creator gets the three big cards here (`youngLayoutsFor`). A grown-up laying out a
  book for children gets the calm layouts first and all the others after them.

## 6. The page family

- On a composed book, where page layouts are on for the person, the Pages tab (under the plan header) shows one line:
  **Pages: Cinematic, varied · Change**. The plan card's plain page list (`PlanList`, used when the breakdown card is
  not registered) ends with the same line. With page layouts off the line does not show (`BookLayoutRow`), so there
  is no Change that would only be refused: a book that got its family earlier keeps it.
- **Change** opens the family sheet (`FamilySheet`): the families this kind of book has pages for, as cards (a page
  comic is not offered Webtoon), each with a sample page, its blurb and
  "now" on the current one (kids: Picture book, Quiet and Classic, after the book's own Strip or Webtoon family), and
  Steady / Varied / Bold (kids: no Bold). The current family is the selected, tabbable card; when it is not offered,
  the first card is.
- Before **Use**, the sheet says what will happen: "Lays out 5 pages again. 2 drawn pages, 1 page drawing now and 1 you
  chose stay as they are." (a page laid out by hand counts as one the person chose). Use commits one patch, the format
  change and every page the Director laid out, with one Undo. Free.

### The book strip

`BookRhythm` (`board/BookLayoutRow.tsx`, mounted once in the Pages tab, loaded lazily) shows **The book, page by page**
under the family line on a composed book with more than one page (`RhythmStrip.tsx`, `rhythmModel.ts`): each page's true
thumb, or its art once it is drawn, with its number and its moment (Opening, Talk, Reveal, Quiet). A page that stays as
it is says why instead: Drawn, Drawing, By hand, Waiting (in an open approval) or Yours. Held-back art is never shown.

- Tap or Enter opens that page's Layout sheet. **S** shuffles the page (a pointer also gets a Shuffle button on the
  tile). Arrows, Home and End move; the strip is one tab stop, and each tile speaks its page, moment, layout and state.
- **Re-pace the book** runs the chooser again over the Director's pages and shows the result first: the pages that would
  change say **New**, the rest dim, and one line says "Changes 2 pages. 2 drawn pages and 1 you chose stay as they are."
  **Use these** is one free edit with Undo; **Keep as it is** puts the strip back. On a book just laid out it usually has
  nothing to change, and says so. It is not offered while the plan is still arriving, or once every page is settled.
- While the Director is still planning, the pages to come are empty sheets with "7 more pages are being planned".
- Kids read "Your pages in order" and "Lay them out again", and no moments.

## 7. In chat

- **Never asked.** The DOC SUMMARY's layout line says the Director lays out each page itself and never asks.
  `materialGaps` never raises a layout gap, and `ask_user` refuses a question about page layouts (`layoutAskRefusal`,
  `replies.ts`; `isLayoutQuestion`: layout words tied to a page or panel, "Which layout should page 2 use?", "Should
  page 3 be a splash page?") unless the person's own turn asked to choose one ("show me some layout options for page
  3"). A story question that only shares a word ("Which flower arrangement should Mara pick?", "Does the fish splash
  or dive?") is asked as usual. The refusal names the free tools only "when they are offered", and the Layout button
  on the page tile.
- **The tools** join the Director's `layout` group (`server/src/comic/tools/layout.ts`), all free:
  - `set_page_layout {pages, layout?, feel?, panels?}`: pages in a named layout, the best layout for a feel, or a number
    of pictures (merging neighbours keeps every word). A drawn page waits on a before and after card with its price.
  - `try_variations {page, n}`: 2 to 4 differently shaped layouts of one page on a card to pick from.
  - `shuffle_layout {page}`: the next best layout for one page.
  - `arrange_book {family?, variety?}`: the book's page family and variety; every page the Director laid out follows.
- **When they are offered.** `set_page_layout` and `try_variations` on every book with pages, whatever the words ("I
  don't like this page" names no layout), with page layouts on or off: off, a page gets the layout's rows and sizes and
  no `composition` (comic-studio-v4.md § Change the structure). `shuffle_layout` joins on a turn about page layouts
  (`LAYOUT_HINT_RE`, `shared/comic/composition/hint.ts`: "lay out page 3 as one big picture", "make page 3 more dramatic",
  "add a splash", "they all look the same"), and `arrange_book` with the "Page family" line on the same turns where
  page layouts are on (`composedLayoutsOn(ctx.caps)`). A turn that names one panel of a drawn page adds `fix_panel`.
- **The second lock.** The tools commit through the conflict guard, which does not run the patch sanitizer, so each tool that
  sets the whole book's look (`arrange_book`, `set_page_design`) also refuses on its own with its
  switch off and changes nothing: "Page layouts and page designs aren't on for this account yet, so the pages stay as
  they are." (`LAYOUTS_OFF`). `set_format` never sets the page family: it drops `layoutFamily` and `layoutVariety`
  (that is `arrange_book`'s).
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
  before/after `{layout, sizes, composition?, frames?, z?}` (a panel set on top keeps its order through Undo).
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
reads only a known family and a known page shape, sets `format.layoutFamily` and `pageAspect` where page layouts are
on for the person (`composedLayoutsOn`; off, both lines are ignored and the comic stays Classic) with the variety
`varied`, so the new comic is not held to one page all the way through, and never echoes either line into the story. See `public-library.md`. "Use this page design" (LAY-5) brings a `Design: <key>` line with the
book's own page shape instead (§ 17).

## 11. Drawn to the layout (LAY-2)

Comic Studio release 4, package LAY-2. Where composed pages are on, a composed page is drawn into its layout's
borderless cells and cut exactly to its frames. Each drawing is checked against its cells for free, and the page says
honestly how it went: ok, loose or off. "Make panels editable" is free for everyone.

**The switch.** `COMIC_COMPOSED_PAGES` (`caps.composedPages`, `shared/comic/capabilities.ts`; `off | admins | all`,
admins at release). Off, with page layouts on (§ 1): only row-safe layouts are chosen and offered, each marked
`plain`; the server marks a new pick itself, so an older app cannot ask for cells. Drawing is today's byte for byte,
and no notice, sweep, re-crop, Layout mode or "Use its layouts too" shows. With both switches off, no new layout can be
picked (the sanitizer refuses a new `page_composition` with 403; an Undo's `restore` still puts back exactly what the
page had), and no first page family either (a `format` op that gives a book without one its `layoutFamily` gets the
same 403; changing or clearing a family the book already has, and the variety alone, pass as before); the Director is
offered none of the layout tools and each refuses on its own (§ 7); and no Layout button, family line or strip shows.
Pages already drawn keep their frames either way. "Make panels editable" is behind neither.

**Which pages** (`shared/comic/composition/cells.ts`). `cellsMode(doc, page, caps)` is the switch and `cellsPlanned`:
a page whose composition is known for its panel count (a row-safe entry, whose cells are the layout as drawn, or a
cells entry, whose cells are its planned frames), in a book lettered over the art, not handmade, whose page model still
has a reference slot for the guide after the comic's own references (`guideSlotLeft`). The guide takes the 'guide' slot
of STY-1's order (guide, characters, samples, places, previous page, earlier art) and never pushes a style sample out.
Every other page draws exactly as before.

**Cells entries** (`catalog.ts` `isCellsEntry`): Stagger pair, Offset two + wide, Lone picture, Slanted pair, Slanted
three, Edge to edge + corner, Wide + round window, One picture, lifted (a shadow), Open memories and the page grammar's
twenty-seven (§ 2). A `plain` composition is never drawn into cells. They can be drawn only in cells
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
cells stays in its panels; an edit of a page that came out off stays one picture. One panel of a page shown in its
cells can be fixed on its own inside the guide's cut when its cell is rectangular ([pro-edit.md § Fix one
panel](pro-edit.md#11-fix-one-panel-dr-panelfix-release-4)); a shaped cell stays a marked-area edit.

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
  buttons; wider, one quiet row. It is a `role="status"` and every button is reachable by keyboard. A button's words
  (and the redraw's price) wrap rather than being cut, and each button's spoken name starts with the words it shows.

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

### Draw it: draw my own layout (VIS-4)

Layout mode's bar starts with **Draw it** (`layout/direct/LayoutSketch.tsx`, lazy): a sketch layer over the page that
starts from the page's frames, faint. Each stroke is read as it lands (`shared/comic/direct/sketch/strokes.ts`
`classifyStroke`, `framesFromSketch`): a rough box is a new frame, pulled inside the margins and snapped to the margins
and its neighbours with one gutter between (the frames it mostly covers are replaced, the rest give way, one drawn
inside a frame is an inset); a line across a frame splits it; a scribble removes the frame under it; specks do nothing.
Edges drawn nearly level become one edge, a side is never under `frameMin`, a page never holds more than nine, and the
frames read in the page's order (right to left on a right-to-left book; `readingOrderOf`). Undo takes back a stroke;
Start over starts from a blank page; Esc or × leaves the sketch with the layout as it was. One finger, a pen or the
mouse draws; once a pen is seen fingers don't; a second finger cancels the stroke. fn-feel (comic-studio-motion.md): a
stroke that made, split or removed a frame snaps; one the sketch couldn't read, and a layout it refuses, nudge (refuse);
Use this layout settles the page (commit).

**Every panel keeps its own frame.** `framesFromSketch` says which of the page's frames each sketch frame keeps
(`SketchFrame.from`): a frame left alone, a box drawn over a frame (over several, the first), and the first half of a
split in reading order keep their panel; a scribbled-out frame's panel goes; a box in free space, an inset and the
other half of a split are new. Each frame wears the number of the panel that stays in it (a new one says New), so the
Use button's words read true. Start over (or every frame scribbled out) draws a new layout for the same panels: panel 1
takes the first frame.

**Use this layout · free** puts the frames on the page as one hand edit (`direct/sketch/layout.ts` `sketchLayoutEdit`
through `handEdit`): LAY's own `page_frames` (each panel into the frame that kept it), `panel_remove` for the panels
whose frames went, `panel_add` for new frames at their place in reading order (and `panels_order` when the drawing
reads in another order), and the person's `page_composition` (keep, `{id: 'custom', by: 'person'}`) where composed pages
are on. VIS adds no layout op. The button says what changes: **Add a panel** ("Panel 2 is new and empty: say what
happens in it" on a drawn page), **Remove panel 2** (its lines move to the panel before it, or after it for the first;
refused in words when that would pass the lines cap), or both ("Remove panel 2, add a panel"). "Same as page 2"
(`signature.differs`) shows softly; the person always wins. On a drawn page the frames re-crop the drawing for free, each
panel's lettering staying over its own art, and the fit words and "Redraw page N to fit" follow as for any hand edit.
Esc and Ctrl/Cmd+Z belong to the sketch while it is open (a text field keeps its own undo); the Gallery's demo opens it
behind "Try Draw it". The strokes stay on the device. The big-picture variant gets **Move the panels** instead (the Layout
sheet's three big cards). Button alternative: the bar's Split and the panel's numbers.

Tests: `shared/comic/direct/sketch/sketch.test.ts` (at least 95% of synthetic boxes, lines, scribbles and noise read
right; a 2 × 2 grid snapped to margins and gutters; split, delete, frameMin, the cap, right to left; 95% of 200 synthetic
rough layouts drawn as meant; the edit's exact Undo, the count rule, "Same as page 2"; a scribble over panel 2 of 4
removes it and panels 3 and 4 stay in their own frames, a split puts the new panel right after its panel, a redrawn
frame keeps its panel, taking out and adding at once) and the Draw it cases (the edit, and its moments) in
`layout/direct/PoseFigure.test.tsx`.

## 13. Gallery and QA

- Gallery: Settings → Gallery → Comic Studio, "Page layouts" (`layout/LayoutGallery.tsx`): the sheet undrawn, drawn on
  the allowance and on an own key, for kids, the family sheet and the layout card; LAY-2: a page drawing into its cells
  (the sweep), the loose notice, and the off notice on the allowance and on an own key (`cellsDemoDoc`).
- The same gallery demo opens with the true thumbs, the book strip (row layouts, cells, still planning, all drawn,
  waiting for an approval, for kids) and an older comic's Design these pages (`rhythmDemoDoc.ts`).
- QA scene `book-strip` (`qa/app/scenes/book-strip.tsx`): `?surface=app&scene=book-strip` with `cells=1`, `kids=1`,
  `state=planning` and `state=older`. Edits are recorded in `window.__qaOps`.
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
- The grammar, pacing and the free half: `composition/grammar.test.ts`, `choose.test.ts`, `letterBox.test.ts` (balloons
  stay in their own slanted or round picture), `cells.test.ts` ("page layouts for everyone": the quote equals plain
  rows), `server/src/comic/panelize/cellsDrift.test.ts` (a drawing two percent off its layout still follows it, and the
  whole page's slide is found first), and in `components/comicstudio/layout/`: `CompositionThumb.test.tsx`,
  `rhythmModel.test.ts`, `RhythmStrip.test.tsx` (keys, shuffle, Re-pace, older comics), `qa/app/scenes/book-strip.test.tsx`.
- `shared/comic/`: `comic.contract.test.ts` (the op is in the contract), `undo.test.ts` (the op's exact inverse),
  `conflicts.test.ts` (`layout:<pageId>`), `settle.turns.test.ts` (the `layout_change` card), `pagePlanCheck.test.ts`
  (the rhythm note).
- `server/src/comic/`: `writer.test.ts` (composition mode; the legacy prompt kept byte for byte),
  `tools/layout.compositions.test.ts` (the three tools, the group's `when` and halves, drawing pages, a webtoon's
  refusal, a kids strip; with composed pages off: no layout tool, rule or line on a layout turn, every tool refusing
  with nothing changed, and the sanitizer refusing a first family by patch), `tools/layout.designs.test.ts` (the
  context lines only on a turn that offers their tools), `extensions.test.ts` (the group is real with the switch on), `sanitize/panels.test.ts` (a page drawing now, a layout for another kind, restore),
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

- Page designs, the paper, furniture and words under the art (LAY-4), are § 16; the Originals' own designs (LAY-5)
  are § 17.
- Layout mode (LAY-3): free polygons beyond slants (catalog shapes stay catalog-only); dragging a panel's body to move
  it (arrows move it, a drag picks it); a separate pinch zoom (the editor's stage zoom serves); balloons are not edited
  while Layout mode is on. "Redraw page N to fit" is offered only where this page draws into its frames; elsewhere a
  reshaped panel is redrawn on its own.
- Drawn borders are found on straight sides only, not on slanted or round ones: they are rare in a borderless guide,
  and the faces rule keeps faces away from those edges.
- A rough or brush border on a shaped cell draws as a plain outline; an open edge's feather is stacked strokes, not a
  true blur (the same in every renderer).
- The chooser does not run again by itself after a page is added, split, merged or moved: those ops stay as they were.
  The person can Shuffle, use Re-pace the book, or ask for the pages to be arranged again.
- Rows whose columns do not line up (brick rows) are cells layouts; the row sentence has no words for uneven columns, so
  people without cells drawing get their row-safe fallbacks.
- The preview lives in the sheet; nothing ghosts over the page itself on hover.
- The phone editor's own toolbar has no separate Layout entry: the Page actions (which a phone shows in its Tools sheet)
  carry it.
- A page laid out from chat is marked as the person's (`by: 'person'`), so the chooser keeps it.

## 16. Page designs (LAY-4)

A **page design** is how every page of a comic looks around its picture: the paper, the margins, a running head, the
page number and, for the word designs, a band of text under the art. It is chosen from real mini-pages of the
person's own page 1, changes every page at once, is free, and has an exact Undo. Comics without one read, letter,
print, export, publish and hash exactly as before.

Code: `shared/comic/composition/designs.ts` (the one catalog and how a stored design resolves), `plate.ts` (the
geometry and its drawing nodes), `designOps.ts` (the op); `components/comicstudio/board/PagePlate.tsx` (the plate on
screen) and `PageDesignEntry.tsx` (the ways in); `components/comicstudio/layout/PageDesignSheet.tsx`, `DesignCard.tsx`,
`DesignTweaks.tsx` and `designModel.ts` (the sheet, lazy).

### What a design is

The plate is drawn **around** the page at render time from `doc.pageDesign`. It never rewrites a page's frames,
balloons or drawing, so switching designs costs nothing, is never stale and is never part of a spec hash.

| Design | Paper | Words | Type | Page number | Running head |
| --- | --- | --- | --- | --- | --- |
| Studio | White | Balloons | Comic | Outer corner, bottom | None |
| Classic | (none) | Balloons | Comic | (none) | (none): the page as drawn, edge to edge |
| Picture book | Cream, grain | Story text under | Book | Centred, bottom | None |
| Editorial strips | White | Name-tagged lines | Editorial | Outer corner, bottom | Book title |
| Story text under | Cream | Story text under | Book | Outer corner, bottom | Title and chapter |
| Manga margin | White, wide margins | Balloons | Comic | Outer corner, top | None |
| Poster panorama | Newsprint, grain | Captions under | Editorial | None | None |

The stored design is a catalog id plus the person's tweaks, ids and enums only (`PageDesign` in `doc.ts`,
`normalizePageDesign`): `paper` (white, cream, newsprint, mist, kraft), `grain`, `words` (balloons, tagged_strips,
prose_under, captions_under), `type` (comic, book, editorial, handwritten), `frames` (clean, brush, rough, none, soft,
shadow), `folio` (outer, center, none) and `head` (title, title_chapter, none). A tweak equal to the design's own value
is not stored (`designWith`).

- **Where the words go.** Story text under and Captions under move captions into the band; Name-tagged lines also move
  dialogue (speech, thought, whisper, shout), each line set with its speaker's name. Sound effects always stay in the
  art. The band keeps the design's minimum height on every page so a book's pages stay one size, grows to fit, then
  shrinks its type to 85 % before it says it is crowded (and then grows past its room rather than lose a word). A band
  line is set once, never again as a balloon. Each line is set in its own language (a line an edition leaves
  untranslated keeps the comic's language: its face, wrapping, direction and `lang`).
- **Crowded words are named.** When a band is crowded, the Page design row says where, in words ("The words under the
  art are crowded on page 3; pages 2 and 5 in Spanish, so they are set smaller to fit. Shorten them, or pick a design
  with more room (free).") and the page editor's Page design button reads "Page design · crowded words" with the same
  note for that page (`crowdedBands`, `crowdedNote`). Each edition is measured too, since a long translation is the
  usual cause; a page an edition leaves untranslated is named once. A warning ink with an icon and the words, never
  colour alone; measured again when a face arrives, never on a timer.
- **Speaker tags** take the speaker's name from the line's `speakerId` (the cast name, never the text) and a tone by cast
  order (`shared/comic/lettering/speakers.ts`); every tone reads at 4.5:1 or better on all five papers. A name longer
  than the tag column is shortened with an ellipsis (either direction), so it never runs into the line.
- **Type** pairs a face for the plate with one balloon lettering look from the one `LETTERING_PRESETS` list: Comic with
  Classic, Book with Storybook, Editorial with Minimal, Handwritten with Handwritten. Book is the Atkinson body with
  Cinzel heads (no book serif was added). The first design remembers the comic's own base look when it is not the
  default (`letteringBefore`: manga, noir…), so Classic puts that back rather than Classic lettering; a look the person
  changed while a design was on (no longer the paired one) is theirs and stays. Published copies never carry it.
- **Frames.** A page's own stored frame style still wins; otherwise the design's frame look draws the gutters and
  borders of pages shown in editable panels. A page drawn whole keeps the frames drawn into its picture, so Fine-tune
  offers the Frames row only when some page has editable panels (and says which it changes), and otherwise says the
  frames stay as drawn. When the comic's drawings lead (STY-1), the frame look follows the Panel borders trait
  (`bordersTrait`, one definition in `designs.ts`, re-exported by `style/traits.ts`), unless the person picked one in
  Fine-tune.
- **The page number** sits on the outer corner of the side the page is shown on in the book's spreads (`pageSideOf` in
  `shared/comic/book.ts`, the same rule as the reader's `bookViews`: the cover's art, `firstPageRight`, a cast page,
  right-to-left mirroring).
- **Page numbers have a switch of their own** (`book.pageNumbers`, on in a new comic): on, every page carries its number
  with or without a page design, on the paper margin of its plate; off, no page does, whatever the design says; absent
  (an older comic), the design's `folio` alone decides. `pageNumbersShown` answers for the pages, `wearsPlate` for every
  export, and `numberable` keeps numbers off a webtoon, a strip and a handmade book. In a comic made with all its parts,
  `pageSideOf` counts the title page and Previously… too, as its readers show them. The Fine-tune row and the Pages
  tab's switch are the same choice (`composition/designPick.ts folioShown`, `folioSwitchOps`).
- **Words drawn into the picture** (`lettering: 'in_art'`) stay there: the design dresses the paper and margins, the
  band stays empty, and the sheet offers no Words choices.
- **No design at all** for a handmade book (it keeps its own pages) or a webtoon (it scrolls without pages).

### Choosing one: the Page design sheet

- **Ways in** (`board/PageDesignEntry.tsx`, eager and thin; the sheet loads on demand): "Page design: Studio ·
  Change" in the Style tab and under the Pages tab's book layout line, and a **Page design** button beside Layout in
  the page editor's page actions. Offered where the comic can wear a design and composed pages are on for the person,
  or where it already wears one (so it can always be changed or taken off).
- **The cards.** A radiogroup of the seven designs in catalog order. Each card is a mini-page of the person's own page 1
  in that design (`DesignMiniPage`: the plate's paper, the page as drawn in its live rect, the furniture and the band
  drawn by the same nodes as the reader), with its name and a one-line summary. A screen reader hears the design in
  words ("Story text under, cream paper, book type, story text under the art, on the pages now").
- **A tap** (or Enter / Space) dresses every page at once: one `page_design` op through `studio.patch`, toast "Undo page
  design". When the new design's Type differs and the words are lettered over the art, its balloon lettering look comes
  in the same batch (`letter_style` with `keepOverrides: true`), so one Undo puts both back and the person's own
  lettering tweaks are kept. Classic sends `design: null` and the comic is exactly as it was before designs. Arrows,
  Home and End move between the cards (mirrored right to left) without picking.
- **Fine-tune** (shown while a design other than Classic is on the pages): Paper (five swatches and Paper grain),
  Words, Type, Frames, Page numbers and Running head, each a small Segmented row that changes the design at once. A run
  of changes on one row within 600 ms is one Undo (`coalesce: page-design-<row>`). Under 460 px the longer rows stand
  up, one choice a line, so nothing scrolls sideways at 320 px.
- **Young voices** (`layoutAudienceOf`): four big cards, Picture book first (Picture book, Studio, Classic, Poster), kind
  words ("How your pages look", "Your pages look like Picture book now."), and no Fine-tune.
- A status line says what changed, or "That design didn't save. Try again." when the save fails.
- Free and ink only: no price, no spend control, no hue except the paper swatches (the comic's own colour, `ART_SCOPE`).
  No timers and no requests of its own.

### Data, op and server

- **Op** `{ op: 'page_design', design: PageDesign | null }` with an exact inverse (the previous design, or none).
  Client-patchable through `server/src/comic/sanitize/panels.ts`: catalog ids and known words only; a first design is
  refused unless composed pages are on; taking one off is always allowed; a handmade book is refused. An inverse that
  puts an earlier design back (Undo of Classic or of a switch) is marked `restore: true`, so Undo works even when
  composed pages are off for the person (a restore, not a first design).
- **New comics** with composed pages on start on Studio, or Picture book for storybooks and young voices; a strip and a
  handmade book start with none (`defaultDesignFor`, `server/src/routes/comic.ts`). Existing comics stay Classic.
- **Published copies** carry the design allow-listed to ids and words, its frame look resolved (a public copy has no
  style read: `publicPageDesign`); the snapshot fingerprint appends it only when present, so every comic without one
  keeps its fingerprint.
- **The writer** (`server/src/comic/writer.ts`, `bandRule`): a design that sets captions (or name-tagged dialogue)
  under the art says so, and those lines do not count against the panel budget (`density.ts`) or the per-balloon and
  per-page lettering caps: the room under the art is their limit, stated in words for Latin-script books
  (`bandWordBudget`). A storybook on such a design is asked for story text under each picture (a sentence or a short
  paragraph), not the "2 sentences max" balloon captions. A comic without a design gets the prompt it always had.

### Readers, print and downloads

- `ComicPageView` draws the plate on every reading view (the board's pages, the studio reader, the immersive reader
  and Book stage, the public reader): the box takes the plate's shape, the paper and furniture are hidden from
  assistive tech, and the page is drawn in the live rect exactly as without a design.
- Every reader sizes a page's box to its plate through one call (`itemPlate` / `itemAspect` in `PagePlate.tsx`): the
  immersive reader, its Book stage and the inline studio reader, so the plate is never letterboxed into a box of the
  drawing's shape.
- Guided View and **Read to me** frame the panel in the live rect together with the band rows that set its words
  (`plateFocusBox`): the camera and the spotlight include the line being read, so it is never off screen or in the shade.
- **Storyboard mode** (the owner's planned pages) shows each planned page on its plate: the design's paper, running head
  and page number, and the band set with the real lines (not lettered again on the wireframe).
- The page editor, Comic History's compare view and every editing surface draw the page as drawn (`plain`), so their
  hit geometry and change outlines stay in page coordinates.
- Print and PDF (`export/printView.ts`) and PNG / ZIP downloads (`export/rasterize.ts`) draw the same plate nodes
  (`plateSvgMarkup`, `drawPlateNodes`) around the page; a comic without a design prints and exports byte for byte as
  before. Motion comic and GIF exports draw the page without the plate.
- A plated print sheet is painted with the design's paper, so the trim around a plate of another shape is paper, not
  white bars. When a picture's real shape differs from the recorded one (or none was recorded), the print document
  plates that page again around the real shape once the picture has loaded and re-plans its balloons in the live rect
  (`decoratePrintDocument`, idempotent): the picture is never stretched.

### Gallery and QA

- Gallery: Settings → Gallery → Comic Studio, "Page layouts" (`layout/LayoutGallery.tsx`, `designGalleryDoc`): the
  sheet over a drawn page 1 in Story text under with Fine-tune, the four big cards young voices see, and a book lettered
  into its pictures (no Words choices).
- QA scene `page-design` (`qa/app/scenes/page-design.tsx`): `?surface=app&scene=page-design` with `design=<id>`,
  `kids=1`, `inart=1` and `open=0`; page 1 is shown below the row as the reader draws it. Taps and tweaks are recorded
  in `window.__qaOps`; nothing reaches the network.

### Tests

`shared/comic/composition/designs.test.ts` (the catalog, `normalizePageDesign` bounds, `designOf`, the op and its exact
inverse, plate geometry for three designs at three aspects, the right-to-left page number, band growth, the shrink
floor and crowded, SVG and canvas node parity, speaker tones on every paper, tags from `speakerId`, comics without a
design plating to nothing), `undo.test.ts`, `comic.contract.test.ts`, `history/sections.test.ts`;
`server/src/comic/sanitize/panels.test.ts` (with designs off, Classic and then Undo), `publication/snapshot.design.test.ts`,
`writer.test.ts` (the band leaves the lettering caps, story text under the art), `routes/comic.routes.test.ts`;
`designs.test.ts` also covers a long speaker name in both directions, mixed-language band lines and the page number's
side with `firstPageRight` off or no cover (checked against `bookViews` in `immersive/readerLayout.test.ts`);
`components/comicstudio/board/pagePlate.test.tsx` (the plate on screen, plain views, every reader's box, Read to me
framing the band in the camera and spotlight, a planned page on its plate, crowded bands in an edition, the print
sheet's paper and the re-plated print page) and `pageDesignEntry.test.tsx` (the crowded note in the row and the editor
button); `components/comicstudio/layout/designModel.test.ts` (the cards, the spoken words, the pick and tweak ops, the
paired lettering, Classic restoring the comic's own look, Undo round trips) and `PageDesignSheet.test.tsx` (the
radiogroup, a tap's one patch, keys, Fine-tune and its coalescing, Frames only for editable panels, kids, words in the
art, a handmade book, a failed save); `qa/app/scenes/page-design.test.tsx`. The legacy goldens are unchanged.

### Left out, and why

- **A book serif.** Only a large variable font was at hand and nothing here subsets one, so Book is Atkinson with
  Cinzel heads.
- **Balloons over the frame edge and captions in the side margins.** They need the placement engine to move balloons
  across frames, which LAY-3 is changing in parallel. The Words row offers the four modes above.
- **New lettering presets.** The band's words are set by the plate in the design's type; balloons keep the one preset
  list, paired by Type.
- **Zones between panel tiers, and editorial zone layouts drawn into cells.** They would change every caller of the
  cells layouts, which LAY-3 is editing.
- **The page editor shows the page as drawn,** not on its plate, so its hit geometry is untouched; it names a crowded
  band through its Page design button instead.
- **No cross-fade on a card tap:** the pages change at once.

## 17. The Originals' page designs (LAY-5)

The nine published Studio Originals' own pages join the page designs: their paper, margins, where their words sit,
their type and their page numbers, each labelled **"As in <title>"** (owner decision 11). A person can take one three
ways, all free with an exact Undo: "Use this page design" on the book in the Library or on its End card (a new comic),
"From the Library" in the Page design sheet (the comic open now), or by asking in chat ("laid out like Hat Shop"). The
drawings never change: an Original's drawing style is its look (STY-5, "Use this look"), a separate choice.

Code: `shared/comic/composition/originalDesigns.ts` (the nine rows), `designPick.ts` (the pick, its paired lettering
and its change), `draftLines.ts` (the Design line); `server/src/comic/tools/layout.ts` (`set_page_design`) and
`directorDraft.ts`; `components/comicstudio/library/originalLooks.ts` (the brief) and `useComposedPagesCaps.ts`;
`components/comicstudio/layout/PageDesignSheet.tsx` and `designModel.ts` (the row, lazy).

### What they are

- **Measured, not guessed.** `scripts/ops/measureOriginalLayouts.ts` reads every story page of the nine publishable
  Originals from `server/assets/originals/` (read only, local `sharp`, $0) and writes numbers only to
  `shared/comic/composition/__fixtures__/originalDesigns.json`: the paper tone (the median of each page's outer ring),
  the margins (from the page's edges to the frames' extent), the rows of words outside every frame, the furniture
  above the first frame and below the last, and where the page number sits. `npx tsx scripts/ops/measureOriginalLayouts.ts
  check` exits 1 when the fixture differs from a fresh measure. Only tests read the fixture; it is never in a bundle the
  app loads.
- **Kept small.** `originalDesigns.ts` holds one hand-written row per book (the medians from the fixture; words, type and
  frame look assigned from the books themselves), so the design surfaces carry nine short rows, not the measurements.
  Margins and the words band are fractions of the plate's width, like every design.
- **Out of the first load.** What "Use this page design" writes (each book's design id, layout family and page shape)
  lives on its own in `originalDesignBriefs.ts`, which `originalDesigns.ts` builds from. The app's first load reads only
  those lines (App → `library/originalLooks.ts`), never the rows; `tests/config/layoutLazyGuard.test.ts` holds that, and
  `tests/config/platformChunks.test.ts` the first-load ceiling.
- **One catalog.** The rows join `designs.ts` under the Original's key (`ORIGINAL_DESIGN_IDS` in `doc.ts`, part of
  `PAGE_DESIGN_IDS`), so they store, normalize, sanitize, publish, print and Undo exactly like the seven Studio designs:
  the stored design is the id plus the person's tweaks. Their paper keeps the book's own tone until the person picks a
  paper swatch in Fine-tune (any swatch, even the one nearest the tone: `designWith` keeps a paper picked on a toned
  design), and "Its own" there brings the tone back.
- **Only the nine published books**, in the Library's order (`LIBRARY_DESIGN_IDS`); a held book (Tide, Bubble) has
  none. Each also carries the book's page family and variety (LAY-1) and the catalog page shape nearest the art area the
  design leaves on the Original's page (`aspect`: Glass Hills is 16:9, Parrots 9:16).

| Original | Paper | Words | Type | Head | Page number | Family |
| --- | --- | --- | --- | --- | --- | --- |
| The Last Orchard on Six | Cream | Name-tagged lines | Editorial | Title | Outer, top | Editorial |
| The Fox Who Borrowed Tomorrow | Cream | Story text under | Book | None | Centred | Quiet |
| Table Nine Is Missing | Cream | Name-tagged lines | Editorial | Title | Outer, top | Classic |
| The Harbor That Listened | Cream | Name-tagged lines | Book | Title | None | Cinematic |
| The Girl in the Margin | White | Balloons | Comic | None | None | Manga, varied |
| The Weaver and the Seventh Parrot | Cream | Story text under | Book | None | Centred | Picture book |
| West of the Glass Hills | Cream | Name-tagged lines | Editorial | Title | None | Cinematic |
| The Night Garden Atlas | Newsprint | Captions under | Book | None | None | Quiet |
| Four Letters and a Hat Shop | Cream | Balloons | Comic | None | None | Classic |

### Use this page design: the Library card and the End card

- **Who sees it.** A signed-in reader, where composed pages are on for them (`useComposedPagesCaps`: GET
  `/api/comic/caps` once per account per page session, the studio API loaded on demand; false while unknown, off or
  failed; never on a timer). It is the third button of STY-5's one look-actions row on a published Original's Library
  card, and the third outlined link on its End card. Never signed out, never inside an embed, never for the book's owner,
  never on a held book or a member's comic. The Library asks for the caps only once a published Original's look-actions
  row first comes within 200 px of the screen (`useSeenOnce` in `useComposedPagesCaps.ts`: one IntersectionObserver for
  every row, gone after the first sighting; at once where the browser has none), so a page of members' comics never
  asks; the End card asks only once the reader reaches the last page.
- **Its name says the book**: "Use Harbor That Listened's page design" (a leading "The" is dropped: `shortTitle` in
  `shared/comic/originals.ts`, the same on the Library card and the End card), in English in every edition, like every
  reader's words (`useThisDesign`, `useDesignOf` in `i18n/readerStrings.ts`; owner decision 24).
- **What it does.** New comic opens with the book's brief: its format line, then `Design: <key>`, `Layout: <family>` and
  `Page shape: <w:h>` (`originalDesign` in `originalLooks.ts`, the lines from `designBriefLines` in
  `originalDesigns.ts`; ids and a ratio only). No new questions and no stop. The End card links to
  `/?view=dashboard&design=<slug>`; the Library calls App directly. Like the look's lines, a second pick replaces each
  labelled line rather than adding one (`withLookBrief`), so a look and then a design leave one Format, one Art
  direction, one Design, one Layout and one Page shape line, and the person can edit or delete any of them first. App
  keeps the last look apart from the last pick (`withLibraryPick`), so a look and then a design from another book still
  create the comic led by that look (its `styleSource`), wearing the design.
- **The draft** (`directorDraft.ts`, `draftDesignOf`) reads only a catalog id from the Design line, any case, the last
  line winning. Where composed pages are on, the new comic wears that design with its paired lettering in the same
  batch, its words lettered over the art (the band sets them), and an Original's family, variety and page shape where no
  other Layout or Page shape line chose them: the Library brief's own Layout line names the book's family, so the draft
  keeps the book's variety too (eight of the nine are steady). Kids keep calm families: for a young creator or a picture
  book, a family from a Design line or any Layout line (Start a comic like this included) outside `kidsFamiliesFor` is
  dropped, the comic keeping its own calm family or getting the default, and a bold variety becomes varied; the design
  and its page shape still apply. Any other word on the line is ignored and never echoed into the story; a handmade
  book or a webtoon gets no design; with composed pages off the line is ignored and the comic stays Classic.
- **Devices.** On a phone's card the row stacks, each button the card's full width (a 44 px target); wider cards keep
  it inline.

### From the Library: the Page design sheet

- Under the Studio designs, an overline "From the Library", one line on what it is, and a radiogroup of nine mini pages
  of the person's own page 1 in each Original's design (the same `DesignCard` and `DesignMiniPage` as the Studio
  cards), each named "As in <title>" with a spoken summary.
- **A tap** dresses every page at once: one `page_design` op (and the paired lettering) through `studio.patch`, toast
  "Undo page design", status "Every page now wears the pages of <title>." (young voices: "Your pages look like the pages
  of <title> now."). Arrows, Home and End move within the row without picking.
- **Fine-tune** shows for an Original's design as for any design but Classic. Its Paper row starts with **Its own**
  (the book's measured tone, with its swatch; checked while the tone is kept) before the six swatches, with one line:
  "Its own is the paper as in the book; a swatch replaces it." A swatch replaces the tone, even the swatch nearest it,
  and Its own brings the tone back; each is one `page_design` op with Undo.
- **Use its layouts too.** Where composed pages are on for the person (off, it never shows: `libraryLayoutsOffer`
  takes the switch), while an Original's design is on, its page family (and variety) is not already the comic's,
  and the family suits the book and the audience (`libraryLayoutsOffer`; a comic with no variety stored is varied, as in
  `familiesFor` and the tool), an outlined "Use its layouts too" button follows the row (named "Use the layouts of <title> too:
  <family>"). It re-lays out the pages in that family (`familyPreview`, the same ops as the Family sheet), free, toast
  "Undo page family".
- **Devices.** At 320 px the row is one line of cards that scrolls sideways and snaps to each card; from `sm` it is a
  grid of three.
- **Young voices** see all nine too (with "Pages like the books in the Library."); Picture book stays their default
  and their four Studio cards are unchanged.
- Free and ink only: no price, no spend control, no colour but each card's own paper.

### In chat: set_page_design

- One free tool in the layout group, offered where composed pages are on and the book can wear a design, when the turn
  talks about the page design ("page design", "laid out like", "make the pages look like", a paper, page numbers, a
  running head: `DESIGN_HINT_RE` in `hint.ts`) or names an Original (`kitTitleIn`). Arguments: `original` (the title as
  said, or a key) or `design` (a catalog id), plus tweaks (`paper`, `words`, `type`, `frames`, `folio`, `head`) and
  `layouts: true` for the book's page family too.
- It commits through the conflict guard as the Director (the existing owner-only studio session; nothing new is
  authorised), the design and its lettering as one unit, and answers in one line with LAY-1's one `layout_change` card,
  which now also shows page 1 before and after as two mini pages around an arrow, with Undo (`LayoutChangeCard`,
  `card.design`).
- "Like Harbor" alone stays a look (`use_image`, STY-5); the page design is for pages, layouts and paper. A held book
  answers that it isn't out yet, with the closest published book's design. A book that is not ours gets one sentence and
  the closest Studio design by kind (manga, picture book, editorial, otherwise Studio), never repeating its name: "That
  book isn't one of ours, so the closest I can offer is the Studio design <label>: say if you'd like it." A handmade
  book and a webtoon are refused in words.
- **The context line** "Page design: …" goes to the Director only on a turn that offers `set_page_design`: the halves
  `tools()` offers are kept per turn (`turnHalves`), and the summary follows them: with composed pages off the Director
  sees neither the page family nor the design, a shuffle that never mentions the design sees the page family alone,
  and a summary on a turn the group was never asked about names neither.

### Gallery and QA

- Gallery: Settings → Gallery → Comic Studio, "Page layouts": the sheet with the "From the Library" row (and Use its
  layouts too) and a `layout_change` card for Studio → As in Four Letters and a Hat Shop.
- QA scene `originals-parity` (`qa/app/scenes/originals-parity.tsx`): `?surface=app&scene=originals-parity` shows the
  nine designs page beside page with their Originals. On the left, "This design": the plate at the Original's page size
  with the book's own layout drawn in its live area (its LAY-1 generators at the best fit, the same placement the parity
  test scores: `shared/comic/composition/__fixtures__/originalsFit.ts`) and the Original's measured content edges as a
  dashed outline. On the right, "The Original, page N, measured": that page redrawn from its numbers alone (its paper
  tone, its frames, its words, its running head and page number; no pixels, `server/assets/originals/` never read),
  the page whose fit is the book's median. Under them, the fit ("0.9x over the book, 0.9x on this page", a match at a
  mean IoU of 0.85) and a table of top, left, right and foot edges ("match" within 2 %, else "off X %").
  `book=<key>` shows one; `page=<n>` shows that measured page; `outline=0` hides the outline. Nothing reaches the
  network.

### Tests

`shared/comic/composition/originalDesigns.test.ts` (the nine in the Library's order and never a held book, "As in"
labels, the op and its exact inverse, the measured paper until a swatch, readable ink on every paper, sane numbers, the
pick's paired lettering and its Undo, the Design line read and kept out of the story, no design on handmade books and
webtoons) and `originalDesigns.parity.test.ts` (per book: the page shape, the paper colour, content edges within 2 %,
the words where the Original sets them, the head and page number only where it has them, and its own layouts where its
frames sit, mean IoU ≥ 0.85); `server/src/comic/directorDraft.test.ts` (the Design line's design, lettering, family and shape; a Layout or Page
shape line winning; the real Library brief keeping the book's family, variety and shape; kids keeping a calm family
from a Design line; a word not in the catalog, a held book and composed pages off all ignored);
`server/src/comic/tools/layout.designs.test.ts` (the group's `when` and hint order, free, a
title, a key, tweaks, layouts too in one batch, a held book, a book that is not ours in one sentence, young voices,
handmade and webtoon answers, one card with Undo, the design line only on a turn that offers the tool);
`components/comicstudio/library/originalLooks.test.ts` (the design brief, the pick in the address and the tab, a look
then a design keeping the look's style source);
`components/PublicGallery.test.tsx` (the button with caps on, absent with caps off, signed out or without the handler;
the caps read only once an Original's row comes into view, never for a page of members' comics);
`components/comicstudio/PublicComicReader.test.tsx` (the link after the last page, caps asked once, none for the owner,
an embed or signed out); `immersive/EndCard.test.tsx` (third in the row, outlined, its name, Spanish);
`components/ProjectDashboard.home.test.tsx` (a look and then a design keep one line each);
`layout/PageDesignSheet.test.tsx` (the row's labels, a tap's op, arrows, Use its layouts too and its Undo label, kids
see nine, Fine-tune's Its own and a swatch replacing the tone), `layout/designModel.test.ts` (the tone as Its own, the
nearest swatch kept, Its own restoring, no variety read as varied), `layout/LayoutGallery.test.tsx` (the design row of
the change card and its Undo);
`qa/app/scenes/originals-parity.test.tsx` (edges within 2 %, the book's layout drawn with as many frames as the
measured page beside it, mean IoU ≥ 0.85, `page=`, nothing fetched).

### Left out, and why

- **Ornaments and tags** on the Originals' pages (flourishes, a chapter tag) are not reproduced: a design has no
  ornament slot, and adding one would change every plate.
- **One words band per page**, not the per-frame word zones some books use: the band is the catalog's one zone model
  (Orchard's measured band is 5 % of the width).
- **The design's page shape is the art area's shape.** It replaces the look's `Page shape` line from LAY-1 when a design
  is picked (Glass Hills: 16:9 for the design, 3:2 for the look), so the pages keep the Original's proportions inside
  its margins.
- **The Library card has no owner notion** (it never reads the reader's comics), so its button is gated by sign-in and
  caps; the End card also hides it for the owner and in embeds.
- **The Original's page beside the design is redrawn from numbers**, not shown as a picture: the package keeps
  `server/assets/originals/` out of every bundle, so the QA scene draws the measured frames, words, head and page
  number on the measured paper tone.

# Page layouts: every page laid out for its moment (LAY-1)

Comic Studio release 4 ("layouts"), package LAY-1. The Director lays out each page of a new comic for what happens on
it (a wide view to open a scene, one big picture for a reveal, quick cuts for action, room to breathe for a quiet
beat), says why in one plain clause, and never asks the person to choose. The person can see and change any page's
layout for free from its **Layout** sheet, change the whole book's **page family** in one tap, or ask in chat; every
change has an exact Undo. Only redrawing an already drawn page to a new layout costs anything, and that is the
person's own direct ask with its price.

Code: `shared/comic/composition/` (the catalog, the chooser, the op and the change), `server/src/comic/planLayout.ts`
and `tools/layout.ts`, `components/comicstudio/layout/` (the sheets and the card; loaded lazily).

## 1. Which books

- **Composed books.** A book is composed when `format.layoutFamily` is set and it is not a handmade book
  (`isComposed`, `shared/comic/composition/family.ts`). A new comic gets its family when it is created
  (`POST /api/comic/projects`, `defaultLayoutFormat(kind, kids)`):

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
  simple. They stay in the Picture book, Quiet and Classic families at energy 3 or less, see three big cards and plain
  words, and are never shown a "child", an age or a name anywhere in a card, prompt or log.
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
  4. kids stay in their three families at energy 3 or less.
- **What is never changed.** Pages the person chose, drawn pages and pages whose frames were placed by hand in the
  editor are never changed. They only constrain their neighbours.
- **"Pages differ"** (owner decision 14) when the arrangement differs or any frame edge moves by 8% of the page or
  more. `signature.ts` `differs()` is the one home of that rule; the chooser, the sheet's "Same as page N" and the page
  check all use it.
- **Free.** No model call and no picture: the thinking line "Choosing a layout for each page…" carries the free badge.
  The plan's fit pass runs after it, and a page it lays out again loses its composition (the why line is then honest).

## 4. Why each page looks the way it does

- Each composed page stores `page.composition = {id, v: 1, by: 'director' | 'person', beat?, params?}`. The why line is
  derived from the catalog and the beat (`whyLine`), never stored and never model text:
  "Big reveal: one big picture for the moment everything changes".
- The breakdown's page pictures (what the plan card shows in the studio) carry it as their title (shown on hover), and
  the plan card's plain page list shows it under each page. `compositionOf` returns a layout only while the page's layout sentence still matches it, so a page
  edited by hand never shows a stale reason.

## 5. The Layout sheet

**Where it opens.** The **Layout** button on a page's card on the Pages tab, and **Layout** in the editor's Page
actions. Both show only on a composed book, for a page with panels that are not drawn panel by panel and that is not
drawing. It is a popover under the button on tablets and desktops and a bottom sheet on phones (`AdaptiveSheet`), and
it loads on first use.

**What it shows** (`layoutSheetView`, `components/comicstudio/layout/layoutModel.ts`):
- A preview of the chosen layout with its name, why line and fit ("Fits", "Tight" or "Too full").
- A radiogroup of cards: **The Director's pick** first, then the layout on the page now, then the rest of the book's
  family for the page's panel count, each a small picture of its frames (`CompositionThumb`, ink only). A card that
  would repeat the page before or after it says **Same as page N** and is dimmed; it stays choosable.
- **More layouts (k)** adds every other drawable layout for the page's panel count.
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
quoted price), and the balance check still stops it. If the redraw is refused or fails to start, the old layout is put
back without an Undo entry ("Page 3 wasn't redrawn, so its layout is back as it was."). If the run is waiting for an
Approve, the sheet says so.

**Kids.** Three big cards, **Try another** in place of Shuffle, plain names, no fit words, no Mirror, star or More
layouts.

## 6. The page family

- On a composed book, the Pages tab (under the plan header) shows one line: **Pages: Cinematic, varied · Change**. The
  plan card's plain page list (`PlanList`, used when the breakdown card is not registered) ends with the same line.
- **Change** opens the family sheet (`FamilySheet`): the nine families as cards, each with a sample page, its blurb and
  "now" on the current one (kids: Picture book, Quiet and Classic), and Steady / Varied / Bold (kids: no Bold).
- Before **Use**, the sheet says what will happen: "Lays out 5 pages again. 2 drawn pages and 1 you chose stay as they
  are." Use commits one patch, the format change and every page the Director laid out, with one Undo. Free.

## 7. In chat

- **Never asked.** The DOC SUMMARY's layout line says the Director lays out each page itself and never asks.
  `materialGaps` never raises a layout gap, and `ask_user` refuses a question about layouts
  (`layoutAskRefusal`, `replies.ts`) unless the person's own turn asked to choose one ("show me some layout options for
  page 3"). The refusal sends the Director to its free tools.
- **The tools** join the Director's `layout` group (`server/src/comic/tools/layout.ts`), all free:
  - `set_page_layout {pages, layout?, feel?}`: undrawn pages in a named layout, or the best layout for a feel.
  - `shuffle_layout {page}`: the next best layout for one undrawn page.
  - `arrange_book {family?, variety?}`: the book's page family and variety; every page the Director laid out follows.
- **When they are offered.** Only on a turn about page layouts (`LAYOUT_HINT_RE`, `shared/comic/composition/hint.ts`:
  "lay out page 3 as one big picture", "shuffle page 2", "make the pages more cinematic") on a book with pages to lay
  out. A turn that names one panel of a drawn page gets `fix_panel` alone, and a layout turn gets the three layout tools
  alone, so neither ask uses up the other's tool seats. Every other turn's tools and prompt are as before.
- **What a change does.** Each tool commits `page_composition` (and a `format` op for a family) with origin
  `director` through the conflict guard (`layout:<pageId>` keys), posts one **layout card** in chat and answers with
  the layout's name and why. A drawn page or one with hand-placed frames is refused in words ("Page 3 is drawn, so its
  layout stays. Open Layout on its tile to see another and redraw the page to it."). Kids keep calm layouts.
- **The layout card** (`layout_change`, `LayoutChangeCard.tsx`): "Pages: Classic → Cinematic, varied" for a family
  change, then each page before → after as small pictures with their names ("and 3 more pages" past four). **Undo**
  puts every page back exactly while the pages are still as the change left them; after that the card says it can no
  longer be undone. A settled card is never mounted (`settle.ts`).

## 8. Data and ops

- `doc.ts`: `LayoutBeat`, `LayoutFamilyId`, `LayoutVariety`, `PageComposition`, `Page.composition?`,
  `Format.layoutFamily?`, `Format.layoutVariety?`. `normalizePage` and `normalizeDoc` drop malformed values; absent
  stays absent. The composition is not part of a page's drawing hash.
- **Op** `page_composition {pageId, composition | null, restore?}` (`composition/ops.ts`): without `restore`, the
  layout sentence and panel sizes are solved from the catalog (the op carries no free text); `restore` is written only
  by the exact inverse and brings back the page's earlier sentence and sizes. The server's sanitizer
  (`sanitize/panels.ts`) accepts catalog ids, enums and bounded numbers only, and refuses handmade books, a wrong panel
  count and layouts that cannot be drawn. The `format` sanitizer accepts `layoutFamily` and `layoutVariety` (enums).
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
reads only a known family and a known page shape, sets `format.layoutFamily` and `pageAspect`, and never echoes either
line into the story. See `public-library.md`.

## 11. Gallery and QA

- Gallery: Settings → Gallery → Comic Studio, "Page layouts" (`layout/LayoutGallery.tsx`): the sheet undrawn, drawn on
  the allowance and on an own key, for kids, the family sheet and the layout card.
- QA scene `layout-sheet` (`qa/app/scenes/layout-sheet.tsx`): `?surface=app&scene=layout-sheet` with `page=drawn`,
  `who=key`, `kids=1`, `view=family`, `view=card` and `open=0`. Nothing reaches the network; taps are recorded in
  `window.__qaOps`.

## 12. Tests

- `shared/comic/composition/`: `catalog.test.ts` (catalog properties, the solver, `differs`), `choose.test.ts` (the
  chooser: hard rules, kids, sticky pages, determinism), `change.test.ts` (the change, its caption and Undo, draft
  lines), `originals.parity.test.ts` (the measured Originals).
- `shared/comic/`: `comic.contract.test.ts` (the op is in the contract), `undo.test.ts` (the op's exact inverse),
  `conflicts.test.ts` (`layout:<pageId>`), `settle.turns.test.ts` (the `layout_change` card), `pagePlanCheck.test.ts`
  (the rhythm note).
- `server/src/comic/`: `writer.test.ts` (composition mode; the legacy prompt kept byte for byte),
  `tools/layout.compositions.test.ts` (the three tools, the group's `when` and halves, the sanitizer), `askLess.test.ts`
  (`layoutAskRefusal`).
- `components/comicstudio/layout/layoutModel.test.ts`, `LayoutSheet.test.tsx` (radiogroup and keys, Same as page N,
  kids words, a governed person sees no $, Redraw with force and its quote, the old layout back on a refusal, no
  colour, the family sheet, the card's Undo), `LayoutGallery.test.tsx`, `PageEditor.test.tsx` (the editor's Layout),
  `qa/app/scenes/layout-sheet.test.tsx`, and the registry tests (`features.test.tsx`, `seams.test.tsx`).

## 13. Left out, and why

- Drawing the non-row-safe layouts (editorial generators, slants, shapes, edges, zones, shadows), a Layout mode and
  page design: LAY-2 and later. Nothing is stubbed for them in the UI.
- The chooser does not run again by itself after a page is added, split, merged or moved: those ops stay as they were.
  The person can Shuffle or ask for the pages to be arranged again.
- The preview lives in the sheet; nothing ghosts over the page itself on hover.
- The phone editor's own toolbar has no separate Layout entry: the Page actions (which a phone shows in its Tools sheet)
  carry it.
- A page laid out from chat is marked as the person's (`by: 'person'`), so the chooser keeps it.

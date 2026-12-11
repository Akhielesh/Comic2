# Publishing a release: your cover, your link card (PUB-1)

Publishing feels like releasing a book you designed. Before the first publish, "Make it look great" designs the cover
title and the link card people see before they tap, from THIS comic's own art, faces, lines and palette, by software,
at $0. A kid reaches a family link in two taps. Everything here is free except a new painted cover, which says its
price on its own button and starts at once when tapped (the balance check still stops it).

## What the person sees

### The Publish sheet (the Share sheet before a first publish)

- **Who can read it?** Two picture tiles (`publish/WhoTiles.tsx`, ds `PresetGrid`, a radiogroup; arrow keys move and
  choose, mirrored right to left) over the sheet's own visibility values, so a publish sends the request it always did:
  - "Anyone with the link" (unlisted) — read "Family & friends" for a handmade book or a young creator, where it is
    already chosen when the sheet opens (`publishDefaultsFor`, KID-4);
  - "Everyone" (public: "Listed in the Library, with a link to share. Checked for PG-13 before it's listed."); a young
    creator meets "Check with a grown-up first" before it.
  - A kid's tiles (`caps.simple` or `caps.youngCreator`) say "Share with my family" and "Put it in the Library", never
    "visibility" or "unlisted".
  - Nothing is chosen for other adults: the first tap on a tile is the choice. A live (or paused) comic keeps the
    three-way choice (Private · Link only · Library + link) as before.
- **Readiness** is ONE line: the first thing not ready (a row that stops the publish before one that only needs
  attention; `readinessLine` in `share/shareModel.ts`) with its fix: "Pick a picture" opens the cover picker in the sheet
  (a kid's three pictures come into view), "See pages" opens the Pages tab. "Checking your comic…" while the comic is
  checked; "Ready to publish" when all is well.
- **More options** (adults; folded, `share/PublishPanel.tsx` `first`): every readiness row, the languages and the
  switches (downloads, embedding, username). Folded, it says what goes out ("English, हिन्दी · downloads on · embedding
  on"). A kid's sheet has none: the defaults hold (downloads on, the name off).
- **Make it look great** (adults; `components/comicstudio/publish/LookDesigner.tsx`), folded to one row:
  "Look · Poster card · Storybook title · Change". Open, it shows:
  - the cover as readers see it (the art with its software title, kicker and badge; page 1 stands in when there is no
    cover yet);
  - the link card in the messenger mock (`share/LinkPreviewMock.tsx`, `card` prop) with the dashed centre square that
    square apps (WhatsApp, Discord, iMessage) keep;
  - the cover designer and the card designer (below). A screen reader hears "Card preview updated: Poster" on every
    change (the words differ each time, so a live region always speaks).
  - A design this comic can't draw any more (an Issue card whose badge lost its number, a Quote with no spoken line)
    shows as the Cover card with the reason, exactly as the server falls back (`drawnCardOf`); the "Look · …" row names
    the card people will see.
- **Kids** (`caps.simple` or `caps.youngCreator`; `publish/KidsPicturePick.tsx`): a big picture of the link card and
  "Pick your favourite picture", three parts of their own pages. A tap sets the card to the Panel design with that
  picture; with no cover yet the same page also becomes the cover (free). No templates, no prices, no words like
  "visibility".
- **The button** is the panel's one ink button, no price and no colour: "Send to family" on a family link, else
  "Publish" ("Update published version" on a live link). Errors stay in the sheet, as before. Publishing first sends any
  edit still on its way (`StudioController.whenSaved`: a kicker or card line typed a moment ago goes out with it).
- **Taps**: a kid reaches a family link in two taps (Share, Send to family); anyone else in three (Share, a tile,
  Publish), left to right and right to left (tested on the real sheet).
- On a wide screen the dialog widens to 960 px while the first publish is being designed.

### The cover designer (`publish/CoverDesigner.tsx`)

- **Cover picture**: "From a picture in the book · Free" (six suggested parts of drawn pages, then nudge: arrow keys
  move, Shift moves further, plus and minus zoom, a drag on the big view moves and is saved once when it ends) →
  `cover_from_page`; "Back to the cover you had" after a cut (`cover_from_page_undo`); "Draw a cover · price" (no cover)
  or "Paint another cover · price".
  The price is the usual quote (`useCostFormat`): dollars on an own key, a share of the usage on the allowance.
- **Title look** (a cover whose title is software lettering, `cover.lettering === 'overlay'`): eight masthead tiles
  drawn on the person's own cover (Classic, Storybook, Poster, Manga, Kicker + title, Handwritten, Magazine, Minimal;
  `shared/comic/lettering/masthead.ts`), the title's place (Top · Middle · Bottom; it snaps to thirds; a title never
  placed goes to the preset's own third, or the clearest third when the cover check found a face there: `clearThird`),
  and colour dots from the art's palette (plus white and ink). Every title, tagline and kicker passes through
  `designChecks.ensureContrast` in the one planner (`planCoverTitle`): a colour that would read under 4.5:1 on the art
  (read as dark art, `COVER_BACKDROP_LUMINANCE`; the kicker strip as ink) gets an outline in the ink that reads, so an
  ink title on a dark cover gets a light outline in the studio, the readers and the exports alike. Minimal's band is
  part of its look.
- **A painted cover** keeps its painted title: the kicker line and the badge sit on top, and "Make the title editable ·
  price" is the existing textless cover redraw.
- **Line above the title** (≤ 40) and **Badge** ("No. 2", ≤ 12), on any cover. Enter saves (blur); the Enter an IME
  composition uses to pick a candidate never does (`components/ds/enterKey.ts`).
- **A handmade book**: "The cover is the child's own drawing, kept exactly as drawn." Only the link card is designed.

### The card designer (`publish/CardDesigner.tsx`)

- Six designs drawn as tiles from this comic (`publish/CardArt.tsx` draws the shared plan as SVG): **Cover** (today's
  card, byte-identical on the server), **Poster**, **Panel**, **Quote**, **Issue** and **Peek inside**. A design the
  comic cannot draw yet says why on its tile (Issue needs a badge number; Quote a spoken line from the first part;
  Peek inside three drawn panels).
- **Pick the picture** (Poster, Panel): six parts of the book's pages, from `cropPick` (faces kept whole, ≥ 600 px on
  the short side, never from the last 20% of pages), labelled from the panel's action. A drag is one change (one Undo);
  a run of arrow-key or zoom nudges folds into one Undo.
- **One line** (≤ 40) with three suggestions built from the story (`lineSuggestions`: the lead's own lines from the
  first 60%, then "Mira and the Lantern Market"), each passing the copy rules.
- **The line on the card** (Quote): three spoken lines from the first part of the book (`quotePick`), "page N" and who
  says it; a tap stores `quoteLineId`.
- **Tone**: Art (the art blurred), Paper, Ink or Colour (dots from the art's palette; with no swatch picked, the
  palette's first colour, the same on the client and the server).
- **Back to Cover** stores nothing: today's Cover card draws the comic's own title and description, so a design's line,
  picture or tone is never left behind where nobody can see or clear it.

Every design tap is a free client patch with Undo in the studio's toast.

### After the first publish

The **published moment** (`publish/PublishedMoment.tsx`): the cover settles onto a simple shelf drawn in the art's own
colour (the style palette's first colour; a neutral grey without one; `.ds-rise-in`, a fade under reduced motion),
"It's live" / "Sent to your family" / "It's in the Library", WhatsApp and Email; the link card below it keeps Copy link,
Share… and the QR code. Done returns to the live sheet.

### A live comic

The same "Look · … · Change" row reopens the designers. A change marks the publication behind; readers see it after
Update, as with any edit.

### The Director

- `design_release` (free, applied at once): title look, title colour, kicker, badge, link card, its line and tone, and
  `quote` (the Quote card's line: one of the book's own lines from `propose_release_copy`, word for word). It posts a
  `release_look` card (before → after in words, the card as it will look, Undo while the comic still has that look;
  `publish/ReleaseLookCard.tsx`, loaded on first use). The card keeps the cover's exact title style from before
  (`beforeTitleStyle`), so its Undo ("Put the earlier look back") returns the title to the place it had, or to none.
  It never asks (no `ask_user`, no chips) and never spends. A line, tone or quote on the Cover card is refused (that
  card draws the comic's own words). A handmade book's cover arguments are refused kindly; its card can still change.
- `propose_release_copy` (free): the title, logline, leads, others, places, up to six of the book's own lines from its
  first 60% that pass the copy rules, the current look, and the title ideas offered while it drew (fn-premiere's
  `titleIdeas`, filtered by the same rules). The Director writes at most three options from these.
- Prompt rules RELEASE (one next step that fits this book, never a menu) and COPY (a name or place from this book; no
  hype or sales words, links, @names or prices; nothing from the last 40%). The DOC SUMMARY carries
  "Release look: …" only when the comic has one.

## Data (JSON in the doc; no SQL)

- `Cover.kicker?` (≤ 40), `Cover.badge?: { kind: 'text'; text }` (≤ 12), `Cover.source?: { kind: 'page'; pageId; box;
  prev? }` (where a cut cover came from, with exactly what it replaced: the picture's `path`, or `none`, the lettering
  and the reader description; private, never published), `CoverTitleStyle.preset?` (one of the eight ids).
- `ComicDoc.release?: { v: 1; card?: ReleaseCard }`, `ReleaseCard = { template; crop?: { pageId; box }; quoteLineId?;
  line? (≤ 40); tone?; swatch? }`. `normalizeDoc` clamps and drops; a doc without them is unchanged.
- Client ops: the `cover` patch accepts `kicker`, `badge` and `titleStyle` (preset, box, title and tagline styles; no
  Pro face from a client; refused on a handmade book); the new `release { card | null }` op (the picture's page must be
  drawn, the quoted line must exist, the line ≤ 40). Both go through the batch-wide word screen; the publish gate reads
  the kicker, the badge and the card line too (`publishableText`). Undo inverses and history sections cover them.
- Actions (free, never a model): `cover_from_page { pageId, box }` cuts the part (fitted to the cover's shape, ≥ 600 px)
  into a NEW image in the comic's art lane (source `derived`, so it publishes like drawn art and is image-checked by
  the publish gate), sets it through the render op (the painted cover stays in its versions) and turns the title into
  software lettering; `cover_from_page_undo { path }` brings back exactly the cover it replaced (that picture, or no
  cover) with its lettering and description, refused once the cover changed (or when the picture it replaced has left
  the cover's versions). Refused on handmade books, undrawn pages, outside images and a cover that is drawing.
- A handmade book's names check (`shared/comic/handmade/privacy.ts` `sharedTexts`, NB-5) reads the kicker, the badge
  and the link card's line ("The link card's line"), so a hidden name typed on the card is caught before the public
  preview image draws it.
- The published snapshot carries `cover.kicker` and `cover.badge`; `cover.source` and `release` never go out. The
  "changes since publishing" fingerprint adds the kicker, badge and card design only when set, so older comics keep
  their fingerprint.

## The server card (`server/src/comic/publication/ogTemplates.ts`)

- The layout is the SAME pure plan the sheet previews (`shared/comic/release/cardLayout.ts`); both sides fit the words
  with the registry estimate (`estimateMeasure`), so the lines break where the preview breaks them. The server paints
  each planned line with sharp + Pango (every word through `escPango`), the pictures from the published cover and
  published pages (never a page left out of the publication), the product mark at the bottom right, one sharp slot,
  JPEG ≤ 300 KB.
- The rating chip sits beside the meta words in the foot row, inside the centre square, with every important word.
- The Quote design quotes the edition's own words when the edition has the line (the vendored faces must draw it,
  else the original's line); the alt text says what the card shows ("A picture from …", "“…”, a line from …").
- The file name hashes the plan and the picture paths (`templateOgHash`, `OG_TEMPLATE_REV`), so an unchanged card is
  reused; each picture is read once per publish, however many languages it is drawn in. 'cover' (and every comic that
  never designed a card) never comes here: `renderOgCard` is untouched
  (`OG_RENDER_REV` unchanged). A template that fails falls back to the Cover card for that language.
- The masthead faces are vendored as TTFs (`server/assets/fonts`, converted from the @fontsource WOFF files by
  `scripts/fonts/woffToSfnt.mjs`, format only; OFL / Apache-2.0 notices beside them); the Docker font smoke checks each.

## Tests

`shared/comic/release/release.test.ts` (data, ops and Undo, copy rules, quotes, crops, design checks, every layout
square-safe with no overlapping words in Latin, Devanagari and Arabic), `server/src/comic/sanitize/release.test.ts`,
`server/src/comic/actions/release.test.ts`, `server/src/comic/publication/ogTemplates.test.ts` (each design 1200×630
≤ 300 KB, pairwise dHash ≥ 12 bits, escaping, file names), the PUB-1 block in `publication.test.ts` (snapshot keys,
fingerprint, a designed card painted at publish), the release tools in `tools/publish.test.ts`, and
`components/comicstudio/publish/publish.test.tsx` (model, every CardArt design, designers, kids pick, the moment, the
card's Undo, the Quote line, a drag saved once, IME Enter, the live region, and the sheet's real tap counts left to
right and right to left with no price on the button). Gallery: "Publishing a release" (`publish/PublishGallery.tsx`).

## Left out on purpose

- **The cover face** (a flattened cover with its software title for the Library listing and `snapshot.cover.face`):
  needs a server text measure matching the browser within 1% and a listing change; sets (PUB-3) need it first. Readers
  and the studio already draw the software title live.
- `Cover.lines` and the `{ kind: 'issue' }` badge: they mean something only for sets (PUB-3) and series (PUB-2).
- A free drag of the title: it snaps to thirds (three choices, keyboard first).
- Three side-by-side mocks from 1440 px: one mock with its Light/Dark chat switch.

# Print & keep and the Extras section (PUB-4)

A finished comic can be held in the hand and kept: a fold-and-staple booklet from a home printer, a print-shop PDF that
comes out right, and a family keepsake with QR cards. A collector's Extras section (alternate covers, Meet the cast,
the creator's notes behind the pages, sketches) publishes after The End and is checked like pages. Everything is made
on the device and costs $0: no server render, no model, no price anywhere on these surfaces. No SQL.

## Print & keep

### Where it opens

- **The published moment**: "Print & keep" for grown-ups, "Print my book" for kids (`publish/PublishedMoment.tsx`).
- **The live Share sheet**: a row "Print & keep · Booklet, print shop PDF, keepsake cards" ("Booklet and QR cards" for
  a handmade book; "Print my book" for kids; `share/ShareSheet.tsx`).
- **The owner End card** (studio Read view): one ghost "Print & keep" among the next steps, grown-ups only (kids keep
  their three steps; `immersive/PremiereNextSteps.tsx`, `board/ReaderTab.tsx`).
- **The public reader's download menu**, only while the author leaves downloads on (owner decision 18): "Print at
  home" and "Print-ready PDF" (`PublicComicReader.tsx`, loads `share/ReaderPrintKeep.tsx` on first tap).
- **A collection page**: "Print the magazine" (`reader/sets/CollectionPage.tsx`), the whole collection in one file.

### The sheet (`share/PrintKeepSheet.tsx`)

A ds Dialog with up to three tiles in a radiogroup ("How to print it"). The owner sees three; a handmade book shows
the booklet and the keepsake (owner decision 19, no print-shop file); readers and a collection see the first two.

1. **Print at home** (kids: "Print my book"): a booklet on A4 or Letter (`Segmented`; Letter by default only where
   the locale's region uses it, `defaultPaperFor`), folded and stapled. An illustrated three-step guide ("Print on
   both sides, flip on the short edge", "Fold the stack in half", "Staple twice on the fold") and "Pages come in
   fours; any space left at the end becomes “My notes” pages to write or draw on".
2. **Print shop PDF**: four trims as a radiogroup (Comic book 6.625×10.25 in, Digest 5.5×8.5 in, A5 148×210 mm,
   Square 8×8 in) with "0.125 in (3 mm) bleed on every side", a "Crop marks" switch, the page count padded to the
   printer's multiple of 4 with "My notes" pages, and the **preflight** ("Check each page"): one list, a heading per
   page, each saying "Sharp" (≥ 300 dpi), "Good"
   (200-299) or "May look soft · try Digest" (the largest smaller trim that reaches Good), plus "Move this caption in
   from the edge" when lettering leaves the 0.25 in safe area. One truth line above Download, for example
   "Print: Good at Digest size · RGB colour, ask your printer to convert".
3. **Family keepsake** (owner only): the Family link, "Who is it for?" (writes the existing
   `ReaderSettings.dedication`, ≤ 140, the field fn-premiere writes too; coalesced, Undo in the toast), a sheet of four
   QR cards (cover, title, who it is for, "Scan to read", dashed cut lines) and the booklet. Without a link yet the
   tile says "The cards open the Family link. Send it as a Family link first." with "Share as a Family link".

Layout: on a phone the sheet fills the screen (`--app-h`), the tiles stack, the preflight folds into a Collapse and
Download stays in a sticky footer; from 768 px it is two panes (a page preview with the trim and bleed drawn over it
| the options), at most 960 px wide. The footer holds a determinate `Progress` ("Page 7 of 24"), Cancel while it
works, and "Made on this device. Free." The result is said in words ("Saved <file>: 24 pages, 2 of them “My notes”.",
"… 1 couldn’t be drawn and was left out."), never a code.

### How the files are made (`components/comicstudio/export/`)

- `printSources.ts`: the pages to print. The owner's comic (`bookPrintSource`) goes through the one export sequence
  (`sequence.ts collectExportSlots`: cover, the opening plates, the pages, The End, the Extras plates, the back cover)
  in the current language. A reader's copy reads the public snapshot only (`pub/` images, a published language, the
  author's download switch, a handmade book's masked cover). A collection (`collectionPrintSource`) walks PUB-3's
  `setSequence` with each story's real page count and draws its plates through `setPlateLayout`; it is refused in words
  when any story turned downloads off ("“<title>” can’t be printed in the collection: its author turned off
  downloads.").
- `rasterize.ts` gains `layer: 'art' | 'letters'`: the same pipeline draws only the picture, or only the words on a
  transparent canvas, so the print file keeps lettering sharp over a JPEG picture.
- `printEdition.ts` (print shop): each PDF page is the trim plus 0.125 in bleed (`printBoxes`), with TrimBox and
  BleedBox set and optional crop marks outside the bleed. The art fills the bleed box (`fitArt`: cover when its shape
  is within 6% of the trim's, else placed whole on paper) and its outer pixels are mirrored into the bleed
  (`mirrorBleed`). Padding pages ("My notes") go before the back cover. Pages render one at a time and are released
  before the next; the dpi steps down under a small device memory budget (`printDpiFor`, never below 200). File:
  `<title>-print-<trim>.pdf`.
- `booklet.ts` (home): landscape A4/Letter sheets, two pages per side in saddle-stitch order (`shared/comic/release/
  impose.ts`: 8 pages print as [8,1]/[2,7], [6,3]/[4,5]), 0.25 in margin, a fold gap, 200 dpi, "My notes" pages.
- `keepsakeCard.ts`: four cards per sheet, the QR drawn as vector squares from the same `qrMatrix` the share sheet
  shows; refused for anything but an https link.
- PDF writing is the lazy `@cantoo/pdf-lib` chunk the PDF export already loads; nothing lands in the first load.

### Shared rules (`shared/comic/release/`)

`print.ts` (trims, bleed, safe area, papers, `padCount`, `printBoxes`, `fitArt`, `artDpi`, `printDpiFor`),
`preflight.ts` (`qualityOf`, `preflightPage` with the planned lettering boxes measured by the registry estimate, and
`preflightBook` with the truth line), `impose.ts` (`saddleStitch`, `bookletSides`).

## The Extras section

### What the owner sees (`publish/ExtrasRow.tsx`)

In the Publish sheet before a first publish and in the live sheet, for grown-ups: "Extras · Alternate covers, Behind
the pages · Change". Change opens a list with one switch "Publish Extras after The End" ("A collector's section,
checked like pages. Free.") and a part per kind:

- **Alternate covers**: earlier covers of THIS comic from its history and archive (never the current cover, never an
  upload, only art the owner may see), picked in order, up to 8.
- **Meet the cast**: fn-premiere's own switch (`book.castPage`) and plate; one switch, never a second page.
- **Behind the pages**: the creator's notes. A note is written on the board under a page ("Note for readers", up to
  280 letters, one paragraph; `board/PageEditor.tsx`); the switch publishes them. With no note yet the part says so.
- **Sketches**: ready character sheets (drawn, not a reference upload), place sheets and the style board, up to 8.

The row is hidden for a handmade book and a collection. Every tap is a free client patch (`release_extras`) with Undo.
When the publish gate leaves a picture out, the row says how many in one line ("2 pictures don’t fit this comic’s
rating and are left out."), never a blocker.

### What gets published

- The Extras come after The End and before the back cover (`shared/comic/book.ts bookSequence`): `extras_covers`,
  `extras_sketches`, then `extras_note` plates ("Behind the pages", four notes a plate). They are plates, never
  numbered pages, drawn by the shared plate layouts (`timeline/plates.ts`), so the readers, the PDF/ZIP export and the
  print files show the same thing. The motion comic skips them.
- The publish gate judges the Extras pictures in the same image pool as the pages and cover, with the same verdict
  store (a republish reuses verdicts at $0). A picture that is blocked, over the comic's rating or unchecked is left out;
  it never blocks the publish. The notes are words: the gate reads them with the rest of the book
  (`publishableText`) only while notes are on.
- The snapshot copies only art the studio made (server-written, generated, derived or library) that passed:
  covers to `pub/<key>/cover-<sha12>`, sketches to `pub/<key>/x-<sha12>`, and writes `doc.extras = { v: 1, covers?,
  sketches?: { asset, label }[], notes?: true }` and each page's `readerNote` only while notes are on. The edge's
  public image list (`api-proxy/src/publicComic.ts snapshotImagePaths`) adds those paths; the "changes since publishing"
  fingerprint adds the Extras only when set, so older comics keep theirs. Copies are best effort: a failed copy leaves
  that picture out, never the publish.

## Data (JSON in the doc; no SQL)

- `ComicDoc.release` keeps any of `card` (PUB-1), `extras` and `print`. `extras?: { on; altCovers?: string[] (≤ 8
  paths); notes?: boolean; sketches?: string[] (≤ 8 paths) }`; `print?: { trim; marks?; paper? }` (the owner's last
  print choices, remembered by the sheet). `Page.readerNote?` (≤ 280, one paragraph). `normalizeDoc` clamps and drops;
  a doc without them is unchanged.
- Snapshot only: `ComicDoc.extras` (above). A history section "extras: excluded" (it is never in a live doc).
- Client ops `release_extras { extras | null }` and `release_print { print | null }` (both free, invertible, in Undo
  and the history sections). The server sanitizer keeps only paths that are this comic's own candidates and refuses
  Extras on a handmade book; the `page` patch takes `readerNote` (`''` clears it). The `release` op now keeps the other
  parts when it changes the card.

## Tests

`shared/comic/release/print.test.ts` (imposition for 8/12/16 pages, page boxes, fit, dpi labels and budget, paper by
region, preflight safe area and truth line, Extras normalize/candidates/ops/Undo, the sequence places Extras after The
End), `components/comicstudio/export/printEdition.test.ts` (mirrored bleed pixels, PDF size = trim + bleed with
TrimBox/BleedBox, crop marks, a 240-page magazine rendered one page at a time under the budget with "Page 7 of 240",
Cancel, padding before the back cover, the Letter booklet, downloads-off refusal),
`server/src/comic/publication/snapshot.extras.test.ts` (copies, key set, notes absent when off, a blocked sketch left
out, edge paths), the undo property test and the history table. Gallery: "Print & keep" (`share/PrintGallery.tsx`:
the sheet for the owner and a reader, the Extras row and the Extras plates).

## Left out on purpose

- CMYK, PDF/X and a cover wrap with a spine: colour management and spine width depend on the printer's stock; the file
  is RGB and says so in one line.
- A print-shop file for a handmade book (owner decision 19 adds the booklet and the QR cards only). A public link has
  no handmade marker, so a reader of a handmade book's public link sees both reader tiles; the file is made from the
  same public pages and masked cover the reader's PDF download already gives.
- The Director offering print: the sheet is one tap from every surface above.

# Publishing a release: your cover, your link card (PUB-1)

Publishing feels like releasing a book you designed. Before the first publish, "Make it look great" designs the cover
title and the link card people see before they tap, from THIS comic's own art, faces, lines and palette, by software,
at $0. A kid reaches a family link in two taps. Everything here is free except a new painted cover, which says its
price on its own button and starts at once when tapped (the balance check still stops it).

## What the person sees

### The Share sheet before a first publish

- **Who can read it**: the sheet's existing choice (Private · Link only or Family link · Library + link). A kid's comic, a
  handmade book and a young creator's comic open on the family link (`publishDefaultsFor`, KID-4), so Publish is the
  second tap; anyone else taps the link choice, then Publish (three taps from a closed sheet: `publishTapPath`).
- **Make it look great** (adults; `components/comicstudio/publish/LookDesigner.tsx`), folded to one row:
  "Look · Poster card · Storybook title · Change". Open, it shows:
  - the cover as readers see it (the art with its software title, kicker and badge; page 1 stands in when there is no
    cover yet);
  - the link card in the messenger mock (`share/LinkPreviewMock.tsx`, `card` prop) with the dashed centre square that
    square apps (WhatsApp, Discord, iMessage) keep;
  - the cover designer and the card designer (below). A screen reader hears "Card preview updated" once per change.
- **Kids** (`caps.simple` or `caps.youngCreator`; `publish/KidsPicturePick.tsx`): a big picture of the link card and
  "Pick your favourite picture", three parts of their own pages. A tap sets the card to the Panel design with that
  picture; with no cover yet the same page also becomes the cover (free). No templates, no prices, no words like
  "visibility".
- **Publish** is the panel's one button, no price and no colour; errors stay in the sheet, as before.
- On a wide screen the dialog widens to 960 px while the first publish is being designed.

### The cover designer (`publish/CoverDesigner.tsx`)

- **Cover picture**: "From a picture in the book · Free" (six suggested parts of drawn pages, then nudge: arrow keys
  move, Shift moves further, plus and minus zoom, a drag on the big view moves) → `cover_from_page`; "Back to the cover
  you had" after a cut (`cover_from_page_undo`); "Draw a cover · price" (no cover) or "Paint another cover · price".
  The price is the usual quote (`useCostFormat`): dollars on an own key, a share of the usage on the allowance.
- **Title look** (a cover whose title is software lettering, `cover.lettering === 'overlay'`): eight masthead tiles
  drawn on the person's own cover (Classic, Storybook, Poster, Manga, Kicker + title, Handwritten, Magazine, Minimal;
  `shared/comic/lettering/masthead.ts`), the title's place (Top · Middle · Bottom; it snaps to thirds and the default
  avoids faces), and colour dots from the art's palette. Words that would read under 4.5:1 get an outline or a soft
  band on their own (`designChecks.ensureContrast`).
- **A painted cover** keeps its painted title: the kicker line and the badge sit on top, and "Make the title editable ·
  price" is the existing textless cover redraw.
- **Line above the title** (≤ 40) and **Badge** ("No. 2", ≤ 12), on any cover.
- **A handmade book**: "The cover is the child's own drawing, kept exactly as drawn." Only the link card is designed.

### The card designer (`publish/CardDesigner.tsx`)

- Six designs drawn as tiles from this comic (`publish/CardArt.tsx` draws the shared plan as SVG): **Cover** (today's
  card, byte-identical on the server), **Poster**, **Panel**, **Quote**, **Issue** and **Peek inside**. A design the
  comic cannot draw yet says why on its tile (Issue needs a badge number; Quote a spoken line from the first part;
  Peek inside three drawn panels).
- **Pick the picture** (Poster, Panel): six parts of the book's pages, from `cropPick` (faces kept whole, ≥ 600 px on
  the short side, never from the last 20% of pages), labelled from the panel's action.
- **One line** (≤ 40) with three suggestions built from the story (`lineSuggestions`: the lead's own lines from the
  first 60%, then "Mira and the Lantern Market"), each passing the copy rules.
- **Tone**: Art (the art blurred), Paper, Ink or Colour (dots from the art).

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

- `design_release` (free, applied at once): title look, title colour, kicker, badge, link card, its line and tone. It
  posts a `release_look` card (before → after in words, the card as it will look, Undo while the comic still has that
  look; `publish/ReleaseLookCard.tsx`, loaded on first use). It never asks (no `ask_user`, no chips) and never spends.
  A handmade book's cover arguments are refused kindly; its card can still change.
- `propose_release_copy` (free): the title, logline, leads, others, places, up to six of the book's own lines from its
  first 60% that pass the copy rules, the current look, and the title ideas offered while it drew (fn-premiere's
  `titleIdeas`, filtered by the same rules). The Director writes at most three options from these.
- Prompt rules RELEASE (one next step that fits this book, never a menu) and COPY (a name or place from this book; no
  hype or sales words, links, @names or prices; nothing from the last 40%). The DOC SUMMARY carries
  "Release look: …" only when the comic has one.

## Data (JSON in the doc; no SQL)

- `Cover.kicker?` (≤ 40), `Cover.badge?: { kind: 'text'; text }` (≤ 12), `Cover.source?: { kind: 'page'; pageId; box;
  prev? }` (where a cut cover came from, with the lettering and reader description it replaced; private, never
  published), `CoverTitleStyle.preset?` (one of the eight ids).
- `ComicDoc.release?: { v: 1; card?: ReleaseCard }`, `ReleaseCard = { template; crop?: { pageId; box }; quoteLineId?;
  line? (≤ 40); tone?; swatch? }`. `normalizeDoc` clamps and drops; a doc without them is unchanged.
- Client ops: the `cover` patch accepts `kicker`, `badge` and `titleStyle` (preset, box, title and tagline styles; no
  Pro face from a client; refused on a handmade book); the new `release { card | null }` op (the picture's page must be
  drawn, the quoted line must exist, the line ≤ 40). Both go through the batch-wide word screen; the publish gate reads
  the kicker, the badge and the card line too (`publishableText`). Undo inverses and history sections cover them.
- Actions (free, never a model): `cover_from_page { pageId, box }` cuts the part (fitted to the cover's shape, ≥ 600 px)
  into a NEW image in the comic's art lane (source `derived`, so it publishes like drawn art and is image-checked by
  the publish gate), sets it through the render op (the painted cover stays in its versions) and turns the title into
  software lettering; `cover_from_page_undo { path }` brings the cover it replaced back with its lettering and
  description, refused once the cover changed. Refused on handmade books, undrawn pages, outside images and a cover
  that is drawing.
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
  reused. 'cover' (and every comic that never designed a card) never comes here: `renderOgCard` is untouched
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
card's Undo, tap budgets and no price on the button). Gallery: "Publishing a release" (`publish/PublishGallery.tsx`).

## Left out on purpose

- **One-line readiness and picture tiles for "Who can read it"**: the sheet keeps its three-way choice and readiness
  rows (every existing flow and its tests stay as they were); the tap budgets hold with them.
- **The cover face** (a flattened cover with its software title for the Library listing and `snapshot.cover.face`):
  needs a server text measure matching the browser within 1% and a listing change; sets (PUB-3) need it first. Readers
  and the studio already draw the software title live.
- `Cover.lines` and the `{ kind: 'issue' }` badge: they mean something only for sets (PUB-3) and series (PUB-2).
- A free drag of the title: it snaps to thirds (three choices, keyboard first).
- Three side-by-side mocks from 1440 px: one mock with its Light/Dark chat switch.

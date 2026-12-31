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
  switches (downloads, embedding, username). Folded, it says what goes out ("English, Hindi · downloads on · embedding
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
  or "Paint another cover · price". While a character on it is being drawn, it waits for that picture and then starts; when that picture fails, the cover is not drawn, costs nothing and says whose picture comes first.
- **A cover's picture remembers how it was shown** (`shared/comic/coverPicture.ts`, `RenderVersion.shown`): whether its
  title is painted in or laid over it, and its reader description. Picked again in the versions, or brought back by an
  Undo, it brings both along: never two titles, never none. "Back to the cover you had" is there only while the cover
  still shows the cut, and never for a cover the safety check holds back. A cover the person picked on purpose is not
  offered to be drawn again (`RenderState.kept`); one the studio put back, or an Undo, keeps what it was before.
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
- **A whole book, published** (`snapshot.ts publishedBookOf`, comic-studio-v4.md § A book with all its parts). The copy
  of a comic made with all its parts holds them finished: each part as it is in the owner's whole book, the credit lines
  as words and `auto: []`, because the copy has only the drawn pages and could not work them out again. An older comic's
  settings go out as stored. "No cover" publishes without a cover, and nothing asks for one (`coverGoesOut`). Page
  numbers switched off go out as `folio: 'none'` on the page design. Apps already on phones read `reader.credits`, so
  the maker's line is written there too when it is empty.
- **A young creator's name stays at home** (`hideAuthor`: a young creator, a PG ceiling, or a young age said in the
  comic's own chat, `youngPersonIn`), on link-only and public copies alike: no `book.author`, no `cover.byline`, and no
  credit line that contains the name. In a comic that starts with all its parts a line that signs the book ("Story by …",
  `signsBook`) stays home too, whether or not a name is on record. Their own copy, PDF and print keep it, and the credits
  editor says that the lines show on a shared link.
- **What a book does not print does not travel** (a comic that starts with all its parts): with The End taken out its
  credit lines stay home, and the name too unless a title page prints it.
- **A book without a cover** is ready as it is: the list says "No cover, as you chose", nothing paid is offered for it
  (cover art, the textless cover for another language), and the server refuses to draw one until the cover is put back.
- The published snapshot carries `cover.kicker`, `cover.badge` and `cover.byline`; `cover.source` and `release` never go
  out. The "changes since publishing" fingerprint adds the kicker, badge, byline and card design only when set, so older
  comics keep their fingerprint.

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

## Out on Friday: a scheduled release (PUB-5)

A comic (or a collection) can come out on a day and time instead of now. It is **checked now** (the same publish gate,
at schedule time; nothing runs at release), its link works at once as a **Coming soon** page, and at its time the same
link is the comic, for everyone, with no timer and no job: the database decides at read time.

**Where the truth lives.** `comic_publications.release_at` (timestamptz, added by the ask-first
`server/sql/comic_release_schedule.sql`) is what the anon RPCs compare with the database clock; the frozen card carries
the same time as `card.releaseAt` (epoch ms), so the edge, the link preview and the owner view agree without a clock of
their own. The owner's IANA zone stays server-side in `safety.releaseTz` (it words the teaser card; never public). The
column is written only when a schedule is set or may need clearing (`rowToDb`), so a server without the SQL never names it.

**Gating (owner decision 20).** Scheduling is offered only once the column is there: `caps.releaseScheduling` comes from
a cached probe (`publication/store.ts releaseColumnProbe`: a yes is kept for the process, a no is asked again after five
minutes, a failed read is "no"). Without it the When step is hidden, the Director has no `release_at`, and the server
refuses a time with 409 ("Scheduling isn’t switched on yet, so nothing was published") before the budget is taken.
Schedules are never hidden: the teaser is public on purpose.

**What the person sees.**
- The Publish sheet's **When** step (`share/WhenPicker.tsx`, folded to "When · Now" on a phone, open from 768 px): chips
  Now, the series' usual day (an issue of a series with a rhythm: the owner view's `seriesRhythm`, read from the series
  doc by `getPublicationView` while scheduling is on), Tonight 7 pm, Tomorrow 9 am, then the next days by name; "Pick a
  day and time" opens the device's own date and time pickers; "Your time · Europe/London" under them. A kid gets Now and
  the days only (no times, no pickers). The chips are worked out each time the sheet opens. From 768 px wide (and 480 px
  tall) a small month preview sits beside them (`MonthPreview`: today ringed, the chosen day filled, the usual day
  underlined, days outside the window faded; decorative, hidden from screen readers). The button says when: **Schedule ·
  Fri 18 Dec, 6:00 pm**. Five minutes to 60 days ahead (`RELEASE_LIMITS`); a time across a clock change resolves forward
  (a skipped hour) or to the first of two.
- After a scheduled first publish the published moment says **Scheduled · Fri 18 Dec, 6:00 pm** and that until then the
  link shows a Coming soon page (and joins the Library at its time, for a Library comic): never "It's in the Library".
- A live scheduled link (`share/ReleaseRow.tsx`): "Release · Scheduled Fri 5:00 pm" with **Release now** (a publish with
  `releaseAt: null`, built like Update so the pages the owner chose to leave out stay out: checked again, out now),
  **Change** (the same chips without Now; a PATCH of `releaseAt`, refused
  with "It’s already out" once released) and **Cancel** (the sheet's unpublish confirm). The status line reads
  "Scheduled · Fri 5:00 pm · Link only" until then.
- The chat publish card (`share/PublishCard.tsx`) shows "Schedule “…”?", the day in words and the Schedule button. The
  time is kept only while it is at least five minutes ahead, decided again at the tap: a card tapped late first says the
  time has passed (nothing is sent), and the next tap publishes now. A "release it now" card (`releaseAt: null`) reads
  "Release “…” now?" and sends `releaseAt: null`, so a scheduled link really comes out.
- The Director: `publish_comic` gains `release_at` ("sunday morning", "friday 18:00", "tomorrow 6pm", "2026-12-14
  09:00", "now") once scheduling is on, read in the turn's zone (`resolveReleaseAsk`); its rules say to answer with one
  card and say the day back in one line. A comic already out is never scheduled again: the tool shows no card and says
  so, and the server refuses a time on an Update of a released comic or magazine with 409 "It’s already out" (only a
  first publish, or a link still scheduled, takes a time). The summary line says "Scheduled: comes out Friday 18
  December at 6:00 pm, London time", in the zone the schedule was set in (the mirror's `releaseTz`).

**Readers.**
- `/c/<slug>` before the time is the **Coming soon page** (`reader/sets/ScheduledCover.tsx`): the cover, "Coming soon",
  the title and blurb, "Out Friday 18 December, 6:00 pm" in the reader's own zone, **Add to calendar** (an RFC 5545
  `.ics` made on the device by `icsFor`, with a 30-minute reminder), **Follow the series** for an issue, and **Share**.
  One local timer waits for the time in steps (a minute in the last day and a half, an hour before; capped at the
  browser's longest delay), keeping "in 5 hours · your time" current, and at the time only changes the words to "It’s
  out · Read now". It stops while the page is hidden and reads the clock again on return (visibilitychange, pageshow), so
  a phone woken after the time shows Read now at once. Reading is the person's tap, which asks for the comic once. The
  boot card carries the time, so the page paints before the API answers.
- The edge (`api-proxy/src/publicComic.ts`) answers a teaser — the card from an allow-list (`teaserCardOf`: words,
  cover, the teaser image; never the designed link card, which can crop inside pages), the rating, the time and the
  series pointer, `allowDownload: false`, no pages — when the RPC says `teaser: true` **or** the card's own time is still ahead (an RPC
  from before the SQL never hands pages out early). The link preview and oEmbed use the teaser card until then
  (`functions/_shared/shareHead.ts`).
- The **teaser link card** ("COMING SOON", the title in the cover's own face, "Out Fri 18 Dec · 6:00 pm GMT", the rating)
  is the shared pure `teaserCardLayout` painted by `renderTemplateCard` at publish (`publication/teaser.ts`), one per
  language under the same key, reused while unchanged, removed when the release moves or clears. One that fails is left
  out and the preview falls back to the comic's own card.
- Nothing counts or lists before the time: the track RPC counts nothing, Discover, the account Library, profiles and the
  stats leave it out (`services/publicListing.ts`: `state->>releaseAt` absent or past), and the Library's **Coming soon**
  shelf lists the inverse (`library/ComingSoonShelf.tsx`).
- Series and collections read their members' times at read time (`visibleMembers`): a series page shows an issue still
  to come as "Arrives Fri 18 Dec" (hidden when the series turns off "Show issues still to come"), Start and Continue skip
  it, and the End card's next issue reads "Issue 3 · Out Fri 18 Dec" with Add to calendar and a filled "See the series".
  A collection lists only the stories that are out.

### The SQL (applied to production on 2026-12-18)

`server/sql/comic_release_schedule.sql` (test: `server/sql/tests/comic_release_schedule.test.sql`). It matches
`comic_discover_list` in both forms it has had: the one `comic_discovery.sql` writes and the one live on production (where
the slug list re-checks the rating and unrated comics are listed). Apply it **after**
`comic_publications.sql`, `comic_discovery.sql`, `comic_reader_library.sql` and `studio_original_collection.sql` (owner
decision 20: after fx-public and fx-library), and again after any of those is re-applied (each `create or replace` puts
back a body without the release clause). It is additive and idempotent: the `release_at` column with a check (at most 61 days
after the row's last change, so a release moved later is still allowed) and an index; a private helper `comic_release_private.teaser` (no client grants); and anchored edits of
`comic_public_payload` (the teaser shape before the time), `comic_publication_track` (counts nothing before it),
`comic_discover_list` (lists nothing before it, and dates a released comic by its release in the 'new' sort, New this
week and its card) and the account Library view `comic_reader_private.listed`. Each edit
checks the body it expects and stops the whole file (one transaction) on anything else, so a diverged database is never
half-changed. Until it is applied the server's probe keeps scheduling off and every surface hides it.

## Tests

`shared/comic/release/release.test.ts` (data, ops and Undo, copy rules, quotes, crops, design checks, every layout
square-safe with no overlapping words in Latin, Devanagari and Arabic), `server/src/comic/sanitize/release.test.ts`,
`server/src/comic/actions/release.test.ts`, `server/src/comic/publication/ogTemplates.test.ts` (each design 1200×630
≤ 300 KB, pairwise dHash ≥ 12 bits, escaping, file names), the PUB-1 block in `publication.test.ts` (snapshot keys,
fingerprint, a designed card painted at publish), the release tools in `tools/publish.test.ts`, and
`components/comicstudio/publish/publish.test.tsx` (model, every CardArt design, designers, kids pick, the moment, the
card's Undo, the Quote line, a drag saved once, IME Enter, the live region, and the sheet's real tap counts left to
right and right to left with no price on the button). Gallery: "Publishing a release" (`publish/PublishGallery.tsx`).

PUB-5: `shared/comic/release/schedule.test.ts` (bounds, London and New York across both clock changes, words, chips,
rhythm slots, the Director's asks, `.ics`), the teaser layout in `release.test.ts`, the PUB-5 block in
`publication.test.ts` (parse, refused without the column, schedule, keep, move, release now, released, new link,
unpublish), `ogTemplates.test.ts` (the teaser card painted and reused), `store.test.ts` (column writes, mirror, probe),
`access.test.ts`, `tools/publish.test.ts` (`release_at`), `sets/sets.test.ts` (an issue still to come on a series
page), the edge in `api-proxy/src/publicComic.test.ts` and `functions/share.test.ts`, the SQL harness
`server/sql/tests/comic_release_schedule.test.sql` (both sides of `release_at`), `services/publicListing.test.ts`, and the
client in `share/releaseSchedule.client.test.tsx` and `reader/sets/scheduledCover.test.tsx` (one timer, no request).
Gallery: the "Out on Friday" demos in `publish/PublishGallery.tsx`.

## First load

Every surface of this release (the Publish sheet's designers, the published moment, the series and collection studios
and pages, Print & keep, the When step, the Coming soon page) is lazy. What rides in every page's first load is small
and on purpose: the Library's listing rule (`services/publicListing.ts`: a comic still to come stays off every list, and
the Coming soon shelf's inverse), the publication shape check that knows `releaseAt`, and the two state keys a gallery
card reads (`setKind`, `releaseAt`). With the release's new lazy chunks joining the entry's preload map, the joined
release first went 867 B over the unchanged ceiling. The release took more than that back out of the entry: the publish
text check (`shared/comic/safety.ts`, on every page) reads a comic's editions through `shared/comic/i18nState.ts`, so
the translation helpers and the language registry (`i18n.ts`, `languages.ts`) load with the studio and the readers
instead. This is the same change, line for line, that the fast-lane and direct-it releases make, so the three merge
cleanly; `tests/config/platformChunks.test.ts` keeps both out of the entry, under the unchanged ceiling.

## Left out on purpose

- **PUB-5:** notifications at release (email, push) and a hidden schedule: the Coming soon page is public on purpose.
  A series page is never scheduled itself (it comes out with its issues). A comic already out is never scheduled again
  (unpublish and publish again for a new link). A client that strips `state.releaseAt` from its own row only lists its
  own card early; the RPCs still answer a teaser. The share-card RPC still names the designed card's file before the
  time (link previews show the teaser instead); gating the `/og/` route on release is left for later.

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

A ds Dialog with up to three tiles in a radiogroup ("How to print it": one Tab stop, the arrow keys move and choose,
Home and End jump, mirrored right to left; the ds roving helper Segmented uses). The owner sees three; a handmade book
shows the booklet and the keepsake (owner decision 19, no print-shop file); readers and a collection see the first two.

1. **Print at home** (kids: "Print my book"): a booklet on A4 or Letter (`Segmented`; Letter by default only where
   the locale's region uses it, `defaultPaperFor`), folded and stapled. An illustrated three-step guide ("Print on
   both sides, flip on the short edge", "Fold the stack in half", "Staple twice on the fold") and "Pages come in
   fours; any space left at the end becomes “My notes” pages to write or draw on".
2. **Print shop PDF**: four trims as a radiogroup (Comic book 6.625×10.25 in, Digest 5.5×8.5 in, A5 148×210 mm,
   Square 8×8 in) with "0.125 in (3 mm) bleed on every side", a "Crop marks" switch, the page count padded to the
   printer's multiple of 4 with "My notes" pages, and the **preflight** ("Check each page"): one list, a heading per
   page, each saying "Sharp" (≥ 300 dpi), "Good"
   (200-299) or "May look soft · try Digest" (the largest smaller trim that reaches Good), plus "Move this caption in
   from the edge" when lettering leaves the 0.25 in safe area. A reader can't move a caption, so a reader's list says it
   as a fact instead ("Words sit close to the edge on this page"; summary "1 page has words near the edge"). On a phone
   the list is a disclosure ("Check each page"); in the two-pane layout it is always open and "Check each page" is a
   heading, not a button. One truth line above Download, for example
   "Print: Good at Digest size · RGB colour, ask your printer to convert".
3. **Family keepsake** (owner only): the Family link, "Who is it for?" (writes the existing
   `ReaderSettings.dedication` with fn-premiere's own words and limit, `shared/comic/finish.ts dedicationFor` and
   `DEDICATION_CHARS`: "Grandma" is kept as "For Grandma", a sentence the person wrote is kept as written; the field
   shows what was saved; Undo in the toast), a sheet of four QR cards (cover, title, who it is for, "Scan to read",
   dashed cut lines) and the booklet. The hint says where the words go: "It goes on the cards, and inside the cover
   when people read it online." Without a link yet the tile says "The cards open the Family link. Send it as a Family
   link first." with "Share as a Family link".

Layout: on a phone, and on a phone turned on its side, the sheet fills the screen (`--app-h`) inside the safe areas
(its header clears the status bar and the notch: `--sa-top`, `--sa-left`, `--sa-right`), the tiles stack, the
preflight folds into a Collapse and Download stays in a sticky footer that carries the bottom safe area. Two panes (the
first page as it prints, with the trim and the safe area drawn over it | the options), at most 960 px wide, only when
there is room both ways: `(min-width: 768px) and (min-height: 600px)` (`PRINT_WIDE_QUERY`). The preview shows the same
page the preflight reads first, in its printed shape: a page with a page design sits on its paper with the art in the
art's own box (`PagePrintFacts.live`), never stretched (`preserveAspectRatio` meet); its height is capped at half the
screen so the options and Download stay in reach. The footer holds a determinate `Progress` ("Page 7 of 24"), Cancel
while it works, and "Made on this device. Free." The result is said in words ("Saved <file>: 24 pages, 2 of them “My
notes”.", "… 1 couldn’t be drawn and was left out.", " Drawn at 250 dpi to fit this device’s memory."), never a
code.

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
  before the next. **Memory**: a PDF is held whole until it is saved (every page's pictures, then a second copy when it
  is written), so before anything is drawn the WHOLE file is planned against this device's export budget (the ZIP's,
  `zipMemory.ts zipMemoryBudget`: a phone 256 MB, a computer 768 MB, else ~8 % of the device's memory):
  `shared/comic/release/print.ts planShopMemory` adds what every page leaves in the file (its JPEG art and words layer,
  pessimistic bytes a pixel) and one page's canvases, and steps the dpi down from 300 in 25s, never below 200. A file too
  big even then is refused in words before any work (`ExportError` 'too_big'): "This magazine is too big to print on
  this device (240 pages would need about 396 MB of memory). Print each story from its own page or use a computer." (a
  book: "This book is …"; when a smaller trim fits, "Print it at A5 size or use a computer."). A file drawn under 300
  dpi says so in its result line. File: `<title>-print-<trim>.pdf`.
- `booklet.ts` (home): landscape A4/Letter sheets, two pages per side in saddle-stitch order (`shared/comic/release/
  impose.ts`: 8 pages print as [8,1]/[2,7], [6,3]/[4,5]), 0.25 in margin, a fold gap, "My notes" pages, 200 dpi. The
  whole booklet is planned the same way (`planPrintMemory`, plates kept as PNG): stepped down to no less than 150 dpi
  (a home printer still prints it well), else refused in the same words.
- `keepsakeCard.ts`: four cards per sheet, the QR drawn as vector squares from the same `qrMatrix` the share sheet
  shows; refused for anything but an https link.
- PDF writing is the lazy `@cantoo/pdf-lib` chunk the PDF export already loads; nothing lands in the first load.

### Shared rules (`shared/comic/release/`)

`print.ts` (trims, bleed, safe area, papers, `padCount`, `printBoxes`, `fitArt`, `artDpi`, the whole-file memory plan
`planPrintMemory` / `planShopMemory` / `smallerTrimThatFits`),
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
On the board the Extras show as plate clips after The End; each "Behind the pages" clip draws its own part of the notes
(`ClipVM.part`), and tapping an Extras clip, or its one menu item "Change the Extras", opens the Share sheet with the
Extras row unfolded and in view (`share/openShare.ts openShareSheet('extras')`, the sheet's `start: 'extras'`). The
owner's "Read the plan" (storyboard) keeps the Extras after the last page, as the reader does.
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

`shared/comic/release/print.test.ts` (imposition for 8/12/16 pages, page boxes, fit, dpi labels, the whole-file memory
plan: a short book at 300 dpi, a long one stepped down within the budget, refused past 200, a smaller trim offered;
paper by region, preflight safe area and truth line, Extras normalize/candidates/ops/Undo, the sequence places Extras
after The End), `components/comicstudio/export/printEdition.test.ts` (mirrored bleed pixels, PDF size = trim + bleed
with TrimBox/BleedBox, crop marks, a 240-page magazine on the default device budgets: refused in words on a phone before
anything is drawn, printed one page at a time on a computer at the planned dpi within the budget with "Page 7 of 240";
a book offered a smaller size; Cancel, padding before the back cover, the Letter booklet and its own memory plan,
downloads-off refusal), `server/src/comic/publication/snapshot.extras.test.ts` (copies, notes absent when off, a sketch
the gate did not clear left out, sanitizers), the PUB-4 block in `publication.test.ts` (the exact snapshot key set with
Extras and a page note; publish hands the gate the Extras pictures and copies only those it passed),
`server/src/comic/safety/publishGate.test.ts` (Extras judged in the same pool: blocked, over the rating, unchecked and
passed each mapped by path, never a blocker, the pages and status unchanged, the new verdict committed and reused at
$0), `api-proxy/src/publicComic.test.ts` (the edge's image list adds the Extras and the cast crops; a malformed list is
refused whole), `components/comicstudio/share/PrintKeepSheet.test.tsx` (tiles as a radio group, the preflight heading
in two panes, reader words, the dedication, the unstretched preview, the phone sheet's safe areas and sticky footer),
`components/comicstudio/immersive/CreatorNote.test.tsx` (the note strip is the same on every page while notes are on;
the note never over the art), `components/comicstudio/timeline/extrasClips.test.tsx` (each "Behind the pages" clip
draws its own part; "Change the Extras"), the PUB-4 block in `components/comicstudio/board/PageEditor.test.tsx` (the
page's "Note for readers" saves up to 280 letters and clears when emptied), the storyboard order test, the undo property
test and the history table.
QA scene `print-keep` (`qa/app/scenes/print-keep.tsx`: the owner's sheet on each tile, kids, a reader, the Extras row),
measured by the layout smoke at every width: the default view lays the sheet's panel out in the page, as the sheet does at
that width, and `&sheet=1` opens the real modal sheet. The per-page list in the preflight is a focusable scroll region
("Each page as it will print"), so a keyboard can scroll it. Gallery: "Print & keep" (`share/PrintGallery.tsx`: the sheet for the owner
and a reader, the Extras row and the Extras plates).

## Left out on purpose

- CMYK, PDF/X and a cover wrap with a spine: colour management and spine width depend on the printer's stock; the file
  is RGB and says so in one line.
- A print-shop file for a handmade book (owner decision 19 adds the booklet and the QR cards only). A public link has
  no handmade marker, so a reader of a handmade book's public link sees both reader tiles; the file is made from the
  same public pages and masked cover the reader's PDF download already gives.
- The Director offering print: the sheet is one tap from every surface above.

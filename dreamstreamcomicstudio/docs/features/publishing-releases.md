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

### The SQL (ask-first, not applied)

`server/sql/comic_release_schedule.sql` (test: `server/sql/tests/comic_release_schedule.test.sql`). Apply it **after**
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

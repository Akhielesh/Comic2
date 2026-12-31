# Series: Start issue 2, the series page and Next issue

PUB-2 (release 7, "editions"). A finished comic becomes issue 1 of a series in one free tap. The next issue keeps the
same cast, look, lettering and page design, and readers get a series page and a "Next: Issue 3" at The End.

## What the person sees

**Start issue 2** (kids: "Make book 2") is free. It appears in these places:

- the published moment and the live Share sheet (the series row);
- the owner's End card next steps (fn-premiere's `PremiereNextSteps`);
- the My comics card menu, for a comic with a drawn page (a young or simple creator's account reads "Make book 2"
  there and "Setting up Book 2" while it runs, from the caps this page session already knows: a studio load or New
  comic's read; My comics alone never asks for them);
- the series studio's "+ Issue N";
- the Director's `next_issue` card (`start_next_issue`), and "Make this a series" (`add_to_series`).

A young creator's End card keeps its three steps (KID's chip policy): their "Make book 2" is on My comics and the
Director's card.

A tap shows "Setting up Issue 2" with the cast's faces and two honest steps: copying, then opening. The new issue then
opens in the studio, with:

- a greeting that names the cast ("Issue 2 of Moon Pirates. Mira, Juno and Pip are here, drawn exactly the same. What
  happens next?");
- the title "Moon Pirates · Issue 2" (editable) and a "No. 2" badge, both software-lettered;
- a **Previously…** page after the title page, holding issue 1's blurb (or logline). It is on and editable in the
  plate editor ("Edit Previously…" in its clip menu), free, and switching it off keeps its words. An issue whose issue 1
  had no blurb or logline offers "+ Previously…" in the book timeline; it opens the editor empty to write one.
- when issue 1's conversation stated a young age ("I'm 8"; owner decision 2), the protection carries over without
  storing an age: issue 2's rating is clamped to PG at most, the Director talks the simple way (a young creator's
  simple is the young voice) unless the person chose a voice, and the greeting says "Book 2". The name they signed
  issue 1 with, and credit lines that say it, stay with issue 1.

**My comics** shows one stacked card per series ("3 issues · Issue 3 drawing") that opens the series studio. Its
issues fold under it. An issue whose series is not listed (for example, filtered out) keeps its own card. The stack
stands for its issues in the list's order: "Recently updated" places it by its newest issue's edit, and it rises with the
"Needs you" cards when one of its issues waits on the person.

Deleting a series or an issue first lets the series go. The issues stay in My comics, and the series page no longer
lists a deleted comic. The side panel lists each issue indented under its series, in issue order.

The **series studio** opens for a series project. It has:

- a banner over issue 1's cover;
- the issues in reading order, each with its cover, number and a status word and icon (Draft, Drawing, Ready,
  Published);
- reorder with the handles or Alt+arrows, each move announced ("Issue 3 moved to 2");
- "+ Issue N" and "Add a comic I made";
- Remove ("It stays in My comics");
- the series page card: its title and line, who can read it (Link only or Library + link, a Segmented radio group:
  arrow keys, one tab stop), and Publish or Update. It starts on Link only. A young creator's Library choice shows the
  Share sheet's grown-up step first ("Everyone can read this. Check with a grown-up first."), and "Keep the family
  link" publishes nothing. The fields read 16 px on a phone, so focusing one never zooms the page.

Renaming a series in its studio re-points every issue (in the background of the save, each issue under its own lock):
the Share sheet's "Issue 2 of …", title pages and the Director all say the new name, and an issue still titled as the
series wrote it ("Moon Pirates · Issue 2") takes the new name. Readers keep the published title until the series page
is published again.

**The Share sheet**, for an issue, shows "Issue 2 of Moon Pirates · Also update the series page", on by default. It runs
the series' own normal publish, at the issue's visibility or wider.

**Readers:**

- A series link (`/c/<slug>`) opens the **series page**. It shows issue 1's cover, "Series · 4 issues · Rated PG",
  "Start with Issue 1" or "Continue Issue 3 · page 5", a Follow button (kept on this device) and the issues as rows or
  a grid, inside the public pages' header (DreamStream home, or Close in the app; the Library; Report, by the series'
  slug) and a "Made with Comic Studio" footer. An embed shows neither.
- "Continue" reads this device's series places (`ds.series.places.v1` in localStorage: slugs and page numbers only, the
  newest 48). An issue's reader writes its place whenever its snapshot links to a series, whatever the link's visibility
  (a family link too), for a reader who is not signed in; a signed-in reader's places follow their Library history and
  its consent.
- An issue's reader top bar reads "Moon Pirates · Issue 2 of 4", or "2/4" under 360 px. Its title page prints
  "Issue 2 of Moon Pirates".
- When the reader turns onto an issue's last two pages, the series payload is fetched once (an event, never a timer),
  and the End card's "Next: Issue 3" slot fills in. A read cut short (the reader turned back, a backend waking, an
  offline moment) does not count: the next approach to the end reads it again.

## Data

- `shared/comic/release/set.ts` holds the types, limits and pure helpers.
- A series is a comic project whose doc carries `set: { v: 1, kind: 'series', members: [{ projectId, n }] }`. It is
  never drawn or planned. `server/src/comic/sets/guard.ts` refuses its jobs, renders and the Director stream, and
  allows only brief, cover, reader, book and release edits.
- An issue carries `memberOf: [{ setId, kind, n, title, soFar? }]`. Only the server writes it (op `member_of`).
- Both `set` and `member_of` are server-only ops. History excludes them, and they do not count as captures.
- Public snapshots carry public-only keys, never project ids:
  - a series snapshot carries `series: { title, members: [{ slug, n, title, cover }] }`;
  - an issue snapshot carries `issueOf: { slug, title, n, count }`.
- `book.previously: { on, text }` holds the Previously… plate's words (at most 300 characters). The publish text gate
  checks them while the plate is on.
- The workspace summary carries `set: { kind, count }` and `series: { setId, n }`. My comics and the side panel group
  by these without loading any doc.

## Server

- `POST /api/comic/projects/:id/next-issue` (`sets/service.ts startNextIssue`):
  - Free. Takes one in-flight start per person (409 for a second). Refuses a series or a handmade book.
  - Makes the series around the tapped comic when it has none, but only after the new issue exists: a failed copy or
    save leaves the comic exactly as it was. A pointer to a series that is gone (or no longer lists the comic) never
    blocks this; the comic joins the new series.
  - Seeds the new issue from the latest issue (`sets/nextIssue.ts seedNextIssue`): the brief's basics, format, style
    (profile, tune and lead), cast and places with their current sheets, cover look and badge, settings without the
    budget, letter style, page design, book with Previously… on, reader and consistency.
  - Copies up to 60 referenced pictures into the new comic (`copyIntoComic`, own lane and `draft-v1-` prefix kept),
    each with its size copies (480 and 1080), every object registered in `image_assets` for the new comic. It removes
    the copies again on any failure. A sheet current in issue N is stamped current for issue N+1 once the board's path
    is rewritten, so the cast reads "drawn exactly the same", never out of date.
  - Writes "so far" (≤ 600 characters, newest kept) for the writer's SERIES SO FAR part. A renumber or a rename keeps
    it.
- `POST /api/comic/sets` makes a series from a comic. `PUT /api/comic/projects/:id/set/members` adds, removes or
  reorders issues (409 when the comic is already in another series). `POST /api/comic/projects/:id/leave-sets` makes
  an issue leave, or lets every issue of a series go. An issue that leaves (removed, or its series deleted) also loses
  its public link to the series (`dropSeriesLinks`).
- `sets/refresh.ts refreshSet` runs on every publish, update, regenerate, unpublish and takedown, and on every
  membership change. It takes no session locks and never throws. It reads every issue's row in one batch
  (`getMany`: two queries, whatever the count). It writes with conditional publication patches (`patchIf`, matched on
  the row's `updated_at` to the millisecond, which every write moves on), so a refresh that raced a newer publish, a
  settings Update or another refresh reads the row again and builds on it. It lists an issue only when that issue is
  live, has a known rating, is at least as public as the series and is not held. It copies each listed cover to
  `pub/<key>/m/…` (only covers the page does not hold yet, four at a time) and removes covers that drop out first. The
  rating is the highest of the listed issues. It writes `issueOf` pointers only while the series is live and at least
  as public as the issue, and a pointer's title is the series' PUBLISHED title (the words that passed the text gate),
  never a later private rename.
- `publishSeries` gates the series' own words, refuses a series with no listed issue, and mirrors the listing keys
  (`setKind`, `setCount`, `seriesSlug`, `issueN`). These are always rewritten from the server's own facts, so a
  forged key is overwritten.
- The edge (`api-proxy/src/publicComic.ts`) serves the series members' cover copies.

## Gallery

Settings → Gallery → Comic Studio → Series (`components/comicstudio/sets/SeriesGallery.tsx`): the Director's card in
both modes, a series' stacked card beside a lone comic's, and issue 2's title and Previously… pages, in the plates'
own colours and on a page design's paper.

## Left out (for later packages)

- The series masthead, wrapper and cover mosaics (PUB-3).
- A series link card design (`ShareCard.set` / `issue`) and a series OG template.
- Library shelves and folding, and notifications for followers. Follow is kept on this device only.
- Per-issue reader statistics.
- Long-press drag to reorder issues. The handles and Alt+arrows do the same, and are announced.
- The plan card's "Matches Issue 1: look, cast, page design" line and its "Keep as Issue 1": everything is already
  copied when the issue is made.
- A ⋯ entry in the side panel. Start issue lives on the My comics card menu, the Share sheet, the End card, the series
  studio and the Director's card.

## Rhythm and issues still to come (PUB-5)

A series can keep a **release rhythm** (`set.rhythm`: every week, two weeks or month; a weekday; an hour; the owner's
zone) and say whether its page shows **issues still to come** (`set.showUpcoming: false` hides them; absent shows them).
Both travel by the existing `collection` op, which on a series takes only these two keys (`SERIES_PATCH_KEYS`; Undo puts
them back), and the series sanitizer cleans them (`sanitizeSeriesPatch`). Nothing runs on the rhythm: it suggests the
usual-day chip in each issue's Share sheet ("Fri · your usual day", first after Now: the owner view of an issue carries
`seriesRhythm`, one owner-scoped read of the series doc in `getPublicationView` while scheduling is on) and drives
**Release one a week** in the series studio (`sets/SeriesRhythm.tsx`), which schedules the drawn, unpublished issues one
per slot (`rhythmSlots`; "a month" is the first such weekday of each month), each checked and published now with its own
day, one at a time, with a row per issue saying how it went. Each is a batch publish (`fromCollection`, as for a
collection's "Publish N stories first"): a handmade book is refused by the server before anything counts, its row says
it goes out from its own Share sheet (which asks about the artist's name), and the issues after it move up a slot.
Shown only while scheduling is on (`caps.releaseScheduling`).

Turning **Show issues still to come** on or off saves the choice and, when the series page is live, publishes the page
again at the visibility it has, so readers see the change at once (an unpublished page takes it on its first publish).

The series page lists an issue still to come with its time (`PublicSetMember.releaseAt`, written by the refresh while
it is ahead); readers decide at read time (`visibleMembers`, `nextVisibleAfter`): "Arrives Fri 18 Dec" on its tile,
never where Start or Continue leads, and the End card's next issue says when with Add to calendar. A series page itself
is never scheduled (`publishSeries` refuses a time with 400). A collection lists only its stories that are out; a
collection can be scheduled like a comic (its teaser card says "Magazine · N stories"). See
`publishing-releases.md` § Out on Friday.

## Collections, magazines and family shelves (PUB-3)

A collection is a set project like a series (`ComicDoc.set.kind = 'collection'`, pages `[]`): a magazine, an anthology,
a treasury (the kids' default), a zine, or a family shelf. It holds up to 12 of the person's own comics, in order; a
comic can be in one series and up to eight collections at once (`memberOf`), and a series can hold a collection as one
of its issues (one level: "Room 4 Monthly, No. 3"). A family shelf can't be an issue of a series.

**Ways in.** My comics → **New collection** (Collection · Magazine · Family shelf; kids see "Make a book"), and the
Director's free `make_collection` card ("make a magazine of my three dragon comics"): the stories it found (the person's
own drawn comics matching the words, oldest first) and three masthead ideas that each name a story
(`release/collection.ts mastheadIdeas`, through copyCheck). One tap makes it (`POST /api/comic/sets { kind: 'collection'
}`) and opens it. The Director never makes or publishes one itself. The card is stamped with what it made
(`message_patch`, `fromCard`), so after a reload or on another device it offers "Open it", never a second Make. The tool
reads the person's most recently edited comics four at a time and keeps only their title, cast, places and age, stopping
once twelve match. A series takes a collection as an issue from its own studio's **Add a comic I made** (comics and
collections are listed; a series, a family shelf or a comic already in a series is not).

**The collection studio** (`components/comicstudio/sets/CollectionStudio.tsx`): Stories (add, Move up/down or
Alt+arrows, announced: a move shows at once, keeps focus on a handle that can still move, and the order goes to the server
behind it, one save at a time with the newest order winning; Remove keeps the comic in My comics; each story's rating and
state read at the visibility picked in Publish, from each live story's own visibility in the owner view; "Publish it
first"; "Publish N stories first" runs each story's own publish, one after another, each with its own check), Style (four wrappers drawn
live on the person's covers), Cover (grid, fan, hero and strip, mosaic, or one story's own cover; cover lines from the
stories' titles, each one toggleable), Words (title, line, masthead, issue line, editor's note ≤ 600, free masthead
ideas) and Publish (Link only or Library + link; a family shelf is link only; the rating line explains itself: "Rated PG
because of “Night Bus”"). A phone shows one step with a sticky Next; from 768 px a live preview pages through the
collection as it prints (below). The design is the person's through one client op, `collection` (sanitize/collection.ts):
the header's Undo and Ctrl/Cmd+Z outside a field undo it, and the word fields follow the doc (an Undo, another tab) while
none is being typed in. Membership stays server-only.

**Publish N stories first.** One normal publish per story at the visibility picked (`fromCollection: true`). A handmade
book is refused by the server before anything is spent or counted (409, `HANDMADE`): its own Share sheet asks about the
artist's name first (the by-line box and the names check), so the row says "A handmade book: publish it from its own
Share sheet" with Open it. A young creator's stories go out by link; for a Library collection there is no batch at all
(a grown-up puts each story in the Library from its own Share sheet, and each row says so). The publishing limit stops
the run with "tap again in a minute for the rest"; a story that does not go out says why. Membership edits and making a
set count on their own rate budget (`comic_set_edit`, 40 a minute), never the publishing one.

**The collection as a book.** `shared/comic/book.ts setSequence(setDoc, memberCards)` is the print order: cover → "This
book belongs to" (a treasury) → contents → the editor's note (when there is one) → each story [its opener, its own pages]
→ "Next issue" (a magazine) → colophon, each slot with the page it starts on, so the contents print true page numbers.
`timeline/plates.ts setPlateLayout` lays out the collection plates (`SetPlateKind`: masthead, contents, note, opener,
next_issue, colophon) on the wrapper's paper and ink, through the same PlateView, canvas and print renderers as a comic's
plates; chrome words are English. The studio's preview pages through it today; Print & keep (PUB-4) prints it.

**Publishing.** `publishSet` (sets/refresh.ts) lists only stories that are live, not held, rated, and at least as public
as the collection; a family shelf is published unlisted whatever is asked, so it is never in the Library. The set's own
words (masthead, issue line, note) pass the publish text check (`publishableText`). The cover is drawn by software
(sets/cover.ts, sharp in the sharp gate, free) from the stories' covers copied into the collection's own `pub/<key>/m/`
folder — their PUBLISHED covers, so a handmade book's masked cover is what shows — in the same boxes the studio draws
(`mosaicRects`). The rating is the most grown-up story's. Every refresh (a story published, updated, unpublished, taken
down, a membership change) rebuilds the page; a dropped story's cover and the drawn cover that showed it are removed
first. The listing row carries `state.setKind`, `setCount` and `setMembers` (slugs and numbers), written or removed on
every mirror, so a forged value never survives a publish.

**Readers.** `/c/<collection>` is the collection page (`reader/sets/CollectionPage.tsx`): the cover with its masthead,
issue line and cover lines in the wrapper's face (`sets/CollectionCover.tsx`; the light masthead sits on the soft dark
band whenever its lettering has no outline of its own, so a magazine nameplate still reads over a pale cover or the
paper gutter between covers), then the contents (number, title, page it starts on, rating), the
editor's note ("From the editor" in a magazine), and Start reading; a treasury adds "This book belongs to". Each story
opens in its own reader at `/c/<story>?in=<collection>`: `in` is taken out of the address bar at once (a copied story
link never carries a family shelf) and kept in that history entry's state, so a reload, a tab the browser discarded and
Back keep the place; the collection is read once on opening, and only when it lists the story does the
HUD show "Story 2 of 4 · Contents" with a segmented strip and the End card's filled button read "Next story: <title>".
Each story keeps its own pages, reading direction, lettering, languages and downloads under its author's switch.

**Add to a family shelf.** After a comic goes out by link, the Share sheet's published moment offers "Add to <shelf>"
(at most two of the person's family shelves it is not on; one read of the private listing when the moment shows). One
tap adds it; nothing is published by the tap.

**Library.** One extra listing query (after the first page of comics) for public set rows, shown as one
**Series and collections** shelf, or as **Series** and **Collections and magazines** once there are four of each (ds Shelf: swipe on
touch, arrows on fine pointers), plus **New from series you
follow** (this device's Follow list, `services/seriesFollow.ts`; one `.in` query). A series card is a stack with "+3
issues"; an issue's grid card reads "Issue 2 · Moon Pirates". Set rows never take a grid card of their own. Kids-friendly
applies to sets (a set is rated as its most grown-up member).

**Left for later.** Printing the collection (the PDF, the booklet and the whole-magazine download over setSequence and
the collection plates) belongs to Print & keep (PUB-4); a picture cut from a story as the set cover; long-press selection
in My comics; the contents as a drawer inside the reader (Contents is a link back to the collection page); the NB-5
names check over a collection's own words (it matches a handmade book's artist's name by salted hashes kept on that
book, which a collection does not hold; the words pass the publish text check, and a handmade book itself never goes
out from a collection).

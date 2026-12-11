# Series: Start issue 2, the series page and Next issue

PUB-2 (release 7, "editions"). A finished comic becomes issue 1 of a series in one free tap. The next issue keeps the
same cast, look, lettering and page design, and readers get a series page and a "Next: Issue 3" at The End.

## What the person sees

**Start issue 2** (kids: "Make book 2") is free. It appears in these places:

- the published moment and the live Share sheet (the series row);
- the owner's End card next steps (fn-premiere's `PremiereNextSteps`);
- the My comics card menu, for a comic with a drawn page;
- the series studio's "+ Issue N";
- the Director's `next_issue` card (`start_next_issue`), and "Make this a series" (`add_to_series`).

A tap shows "Setting up Issue 2" with the cast's faces and two honest steps: copying, then opening. The new issue then
opens in the studio, with:

- a greeting that names the cast ("Issue 2 of Moon Pirates. Mira, Juno and Pip are here, drawn exactly the same. What
  happens next?");
- the title "Moon Pirates · Issue 2" (editable) and a "No. 2" badge, both software-lettered;
- a **Previously…** page after the title page, holding issue 1's blurb (or logline). It is on and editable in the
  plate editor, free, and switching it off keeps its words.

**My comics** shows one stacked card per series ("3 issues · Issue 3 drawing") that opens the series studio. Its
issues fold under it. An issue whose series is not listed (for example, filtered out) keeps its own card.

Deleting a series or an issue first lets the series go. The issues stay in My comics, and the series page no longer
lists a deleted comic. The side panel lists each issue indented under its series, in issue order.

The **series studio** opens for a series project. It has:

- a banner over issue 1's cover;
- the issues in reading order, each with its cover, number and a status word and icon (Draft, Drawing, Ready,
  Published);
- reorder with the handles or Alt+arrows, each move announced ("Issue 3 moved to 2");
- "+ Issue N" and "Add a comic I made";
- Remove ("It stays in My comics");
- the series page card: its title and line, who can read it (Link only or Library), and Publish or Update.

**The Share sheet**, for an issue, shows "Issue 2 of Moon Pirates · Also update the series page", on by default. It runs
the series' own normal publish, at the issue's visibility or wider.

**Readers:**

- A series link (`/c/<slug>`) opens the **series page**. It shows issue 1's cover, "Series · 4 issues · Rated PG",
  "Start with Issue 1" or "Continue Issue 3 · page 5" (from this device's reading history), a Follow button (kept on
  this device) and the issues as rows or a grid.
- An issue's reader top bar reads "Moon Pirates · Issue 2 of 4", or "2/4" under 360 px. Its title page prints
  "Issue 2 of Moon Pirates".
- When the reader turns onto an issue's last two pages, the series payload is fetched once (an event, never a timer),
  and the End card's "Next: Issue 3" slot fills in.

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
  - Makes the series around the tapped comic when it has none.
  - Seeds the new issue from the latest issue (`sets/nextIssue.ts seedNextIssue`): the brief's basics, format, style
    (profile, tune and lead), cast and places with their current sheets, cover look and badge, settings without the
    budget, letter style, page design, book with Previously… on, reader and consistency.
  - Copies up to 60 referenced pictures into the new comic (`copyIntoComic`, own lane and `draft-v1-` prefix kept).
    It removes the copies again on any failure.
  - Writes "so far" (≤ 600 characters, newest kept) for the writer's SERIES SO FAR part.
- `POST /api/comic/sets` makes a series from a comic. `PUT /api/comic/projects/:id/set/members` adds, removes or
  reorders issues (409 when the comic is already in another series). `POST /api/comic/projects/:id/leave-sets` makes
  an issue leave, or lets every issue of a series go.
- `sets/refresh.ts refreshSet` runs on every publish, update, regenerate, unpublish and takedown, and on every
  membership change. It takes no session locks: it writes with conditional publication patches (`patchIf`) and never
  throws. It lists an issue only when that issue is live, has a known rating, is at least as public as the series and
  is not held. It copies each listed cover to `pub/<key>/m/…` and removes covers that drop out first. The rating is
  the highest of the listed issues. It writes `issueOf` pointers only while the series is live and at least as public
  as the issue.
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

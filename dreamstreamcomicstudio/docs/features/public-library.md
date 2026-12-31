# Public Library: what a visitor sees listed

Code: `services/publicListing.ts` (the rule), `components/PublicGallery.tsx` and `components/publicGallery.css` (the
Library on both hosts; its parts are in `components/comicstudio/library/`), `services/libraryLayout.ts` (how a person has
arranged the page), `services/libraryShelves.ts` (what each shelf shows), `services/libraryStyles.ts` (the art styles it
names), `services/libraryLikes.ts` (one like record per comic), `services/db.ts` `getPublicProjectsByUser` (a public
profile's comics), `services/stats.ts` (public counts). Tests: `services/publicListing.test.ts`,
`components/PublicGallery.test.tsx`, `components/PublicGallery.sections.test.tsx`,
`components/PublicGallery.pages.test.tsx`, `components/publicGallery.layout.test.ts`, `services/bootEntry.test.ts`, `services/libraryLayout.test.ts`, `services/libraryShelves.test.ts`,
`services/libraryStyles.test.ts`, `components/comicstudio/library/*.test.*`, `services/libraryLikes.test.ts`,
`services/db.publicProjects.test.ts`, `services/db.likes.test.ts`, `tests/e2e/library.responsive.spec.ts`.

## The rule

Member publications use the same listing rule in the Library, profile grids and studio counts. A member comic must pass the publish check and satisfy every condition below on its `projects` row.

| Part | Who writes it |
|---|---|
| `is_public = true`, `is_forced_private` not true | the server mirror (v4 rows); moderation holds |
| `state.studioVersion = 4` | the studio's store; pinned on client writes by `projects_guard_publication_state` |
| `state.shareSlug` (17 letters and digits) | the server mirror at publish; removed at unpublish |
| `content_rating` in G, PG, PG-13 | the server mirror at publish; a client cannot set it (`projects_guard_content_rating`) |

The rating is the part an owner cannot forge, so an older comic that copies the studio keys into its own state is
still not listed. G, PG and PG-13 are the only ratings a publication carries, which also keeps the PG-13 ceiling.

The rule runs twice: as PostgREST filters in the query (`filterPublicListing`: hidden rows are never downloaded) and
again on the rows that come back (`isPubliclyListed`, a backstop). The Library's first page asks for an exact count, so
"N comics" counts every listed comic, less any the backstop dropped.

What the rule is, and is not: it decides what the public lists show and count. It is not access control. Every
`projects` row with `is_public = true` stays readable through the API under the existing select policy (public or
owner), as before this release; an older public comic is hidden from lists, not made private. Making older public
rows reachable by id only would take a view or function that applies the rule and a narrower select policy (a
schema change, not part of this release).

## The page

The Library is one page of sections. Each has an id, a default place and, except All comics, a switch
(`LIBRARY_SECTIONS`, `services/libraryLayout.ts`). The heading, the search and All comics are always there.

| Section | What it shows |
|---|---|
| Featured comic | One large comic: § The featured comic |
| Continue reading | Comics with a saved place, the one read last first, each with a thin line and "Page 7 of 15". The small **Reading progress** menu on this row has the guest's line and the member's sync settings |
| For you | Today's three Discover picks, the cover beside its words: the reason ("Because you read …", "Liked by readers", "Published Nov 2026"), the overview and the facts |
| Coming soon | The comics with a release day, soonest first |
| Series and collections | One row for both, until there are four of each (`SETS_APART_MIN`); then a row for each |
| New comics | The members' comics that came out last, newest first, while the page holds every comic there is |
| Studio Originals | The approved editions |
| Kids-friendly | Comics rated G or PG. An unrated comic is never here |
| Browse by style | A tile for each style with two comics or more, then a shelf for each larger style |
| All comics | Every comic: sort, the Kids-friendly filter, the full cards with likes and look actions, Load more |
| Studio samples | The two samples |

**One request.** The shelves are made from what the page loads anyway: the first page of the listing (48 comics, the
most liked first) and the Studio Originals. They do not change with a sort, a search or Load more, so nothing above the
reader moves. A comic beyond the first page reaches Continue reading through the revalidated earlier reads, which are
asked for again whenever the first page is, so a comic that has been withdrawn leaves that row too.

That page is the best liked comics, so in a larger Library it cannot say which are the newest, nor how many comics a
style has. There New comics is left out (**Recent** in All comics has them), and a style's tile and page say "7 comics so
far" (`home.whole`).

**A shelf** (`components/ds/Shelf.tsx` with `fit`) is one sideways list: whole covers with the edge of the next one
showing, snapping to a cover. With a mouse it has two arrows that go a row of covers at a time; the one that has nowhere
to go is hidden and hands its focus to the other. A card on a shelf is one link: cover, title, one quiet line. The rating
is that line's first word; nothing is written on the art, because a cover carries its own title. One to three comics
coming soon, series or collections would leave most of a wide row empty, so each has its words beside its cover, as in
For you.

**See all** shows when the topic holds more than the shelf. It opens the topic in place of the shelves, under its own
title and in the shelf's order, with **Back to Library**. The browser's Back does the same. The page comes back as it was
left, with every comic that was loaded, and the focus is on the button that opened the topic. Nothing is asked for again:
the page's own listing is put aside meanwhile. Only Kids-friendly in a Library of more than one page asks for a listing
of its own. The address does not change; the topic is written in its history entry (`libraryTopic`), so a reload opens it
again (`services/bootEntry.ts` reads that entry before the app drops what a reload leaves behind).

**Load more comics** adds the next comics after the ones on the page and moves nothing above them: the Discover order, the
liked styles first and the comics no row has shown first, is applied to each page of the listing on its own. The focus
goes to the first comic that came. When none of them is shown here (finished comics that are hidden, another style) the
page says so.

**The search** is a field in the heading. It finds titles, and in the comics the page holds also styles and formats.
While there are words in it, All comics shows the results in place of every section; clearing it brings them back. A
search for a style offers **See every Manga comic**. When nothing matches, **Clear search** empties the field and leaves
the focus in it.

**Clear filters** goes back to the Library as the person arranged it: a Kids-friendly filter switched on in Arrange stays.
With a keyboard the page's first stop is **Skip to All comics**.

### When a shelf shows

A shelf earns its place by showing something. The numbers are named constants in `services/libraryShelves.ts`:

| Constant | Value | Meaning |
|---|---|---|
| `SHELVES_MIN` | 8 | Fewer comics have no topic shelves and no For you: All comics shows them all, and the day's picks lead it with their reasons |
| `FEATURED_MIN` | 5 | Fewer comics feature none |
| `READING_MIN` | 3 | Fewer comics have no Continue reading row; their wide cards say where the reader is |
| `SHELF_MIN` | 3 | The fewest covers in a shelf |
| `SHELF_NEW_MIN` | 2 | The comics a shelf must have that no earlier row shows |
| `SHOWN_MAX` | 2 | A comic in this many rows is left off the next one |
| `SHELF_MAX`, `NEW_MAX` | 12, 10 | The most covers in a shelf, and in New comics |
| `NEW_MIN` | 4 | Fewer new comics lead All comics instead |
| `KIDS_MIN` | 4 | Kids-friendly needs this many, and some comic that is not |
| `TOPIC_MOST_BELOW` | 24 | In a smaller Library a Kids-friendly shelf that would hold more than half of the comics is All comics again. Studio Originals are left out in the same way at every size |
| `STYLE_MIN`, `STYLE_SHELVES_MAX` | 3, 4 | Comics a style needs for a shelf, and the most style shelves |
| `BROWSE_MIN`, `BROWSE_STYLE_MIN` | 3, 2 | Styles that Browse by style needs, and the comics each of them must have |

`planShelves` decides the rows in the page's own order, wherever the person has put the sections: moving a section only
moves it. A hidden section counts for nothing. After liked styles, a shelf starts with the comics no row has shown, and
a liked style's own shelf is decided before the rows that begin with it. All comics in its Discover order starts with them
too (`discoverOrder`), so the covers under a short page's shelves are not the ones just above. While the Library is
mostly Studio Originals that makes the page the featured comic, For you and All comics.

### The featured comic

The day's comic is the UTC day's number round the list of Studio Originals (without any, round the comics with a cover,
newest first), so it is the same for everybody on a day. There is no timer and nothing at random. A comic the reader is in
the middle of does not take its place; when the day's comic happens to be one, its button reads "Continue from page 7".
A reader whose page leaves the day's comic out (Kids-friendly, finished comics hidden) has the next one on the list that
it does not; leaving out any other comic changes nothing.
It shows the title, one line of facts (pages, rating, technique), the opening of the overview (`openingWords`: its first
whole sentence), **Read**, and for an Original the quiet **Start a comic like this**. The words are beside the art or
under it, never on it, and the art is always whole. It is the page's largest cover at every width and cover size: on a
wide page it fills the end of the frame from edge to edge, portrait or landscape, and on a phone it is above the words.
Its frame is there before the picture, in the cover's own shape (`coverShapeOf`). While Arrange is open beside it on a
desktop the art moves clear of the panel.

### The names of styles

A listing row's style name and page count are read as untrusted words (`services/libraryStyles.ts`): the type is
checked, a name is one short line of at most 60 characters with nothing like a link in it, and a page count is a whole
number from 1 to 500. Anything odd counts as absent. A shelf title, a tile or a "Styles I like" chip only ever says a
name the app knows: the style picker's looks and the Originals' techniques, matched ignoring case and spacing. A name
somebody typed is at most that one card's plain text.

### Arrange

**Arrange**, at the end of the heading, opens a panel under the button on a desktop and a sheet on a phone
(`components/comicstudio/library/LibraryArrange.tsx`, loaded on the first tap). Changes show on the page at once.

On a phone the sheet covers half of the page, so a change scrolls the section it is about into view above it. The panel's
title and Close stay in place while the rest scrolls.

- **Sections:** a row for each, with a handle to drag it, **Move up** and **Move down**, and a switch. A section that is
  on and has nothing in it says "Nothing to show right now". Browse by style says that it brings a shelf for each larger
  style with it.
- **Cover size:** Small, Medium or Large, for the shelves and the grid.
- **Featured comic:** Today's pick, My choice (from at most 12: the Originals, then the newest) or Off.
- **Styles I like:** a chip for each style on the page. Comics in these styles come first on the shelves and in Discover.
- **Hide comics I have finished:** they leave every section. All comics says how many are hidden (its number is "so
  far" until every comic is loaded, because a finished one can still be to come), and a search still
  finds them.
- **Kids-friendly only:** the filter starts switched on. The button in All comics still changes it for the visit. A filter
  that is on stays on when the account changes.
- **Reading progress:** the same controls as in the menu, while Continue reading is not on the page.
- **Put everything back**, with **Undo**.

The arrangement is kept on the device (`ds.library.layout.v1.guest`, or `.u.<account>`), one per account, and never sent
anywhere. The panel says "Saved on this device." A stored copy is normalised when it is read (`normaliseLayout`): an
unknown section is dropped, one the copy lacks goes where it belongs by default, and any other odd value is the default.
Where storage is blocked or full the change lasts for the visit and the panel says so. The page as it ships stores nothing.

## Older comics

`LEGACY_PUBLIC_LISTING = false`: comics made before the current Comic Studio are not listed or counted anywhere public.
A direct link (`/?view=read&id=…`, `getPublicProject`) still opens one that was made public before. Setting the
constant to true brings back the old rule (public and not held) for every list at once.

A direct link to a current Comic Studio comic that is published to the Library (`/?view=read&id=<id>`, the address an
owner's own reader shows) moves every reader but the owner to the comic's share page `/c/<slug>`, keeping the link's
page and language (`?p=`, `?lang=`). So an old link gets the same reader as a Library card: Download when the author
allows it, Share, Report, the rating badge, and its read counted. The move replaces the old address in the history, so
Back goes where the reader came from. The owner keeps their own preview.

### A classic comic is never made public

A classic comic (no `comic_docs` row) has no publish check and no rating, so nothing makes it public any more. Only
Comic Studio comics publish, from the studio's Share sheet.

| Path | What it does now |
|---|---|
| Project info, Overview | A read-only chip: **Not public**, or **Anyone with the link** for one made public before. Not public, never "Private": a share link made in Share still opens it for anyone signed in, so under the chip it reads "Any share links you made still work until you revoke them in Share. To publish, open the story in Comic Studio from the classic editor." (the classic editor's banner brings the story into a new Comic Studio comic). That one also reads "Anyone with the link can read this. It is not checked or listed." with **Make private**, which asks once ("It can't be made public again."; Make it private / Keep the link). Confirming calls `makeProjectPrivate` (`hooks/useProjectManager.ts`): a library card loads its full state first, and the save goes at once, not after the debounce. The status line reads "Making it private…" until that save is answered, then "Private now. The link no longer opens it. Any share links you made still work until you revoke them in Share." (a share link is read through the server, which never looks at `is_public`; revoking stays in the classic editor's Share). If the state cannot load or the save fails, the notice stays with "Couldn't make it private. Check your connection and try again." and **Try again**, and the chip still reads Anyone with the link. Focus moves to the warning (not to Make it private, so a held or repeated Enter cannot confirm an irreversible step unread; Tab reaches the confirm next), back to Make private on Keep the link, to the status line, and to Try again. There is no switch and no Library claim. |
| `saveProject` (`services/db.ts`) | A classic save sends `is_public` only as `false` (a new comic, Make private). A save of an older public comic leaves the stored value as it is, and never stamps a publish date it did not have. |
| Reader Info (classic reader) | **Visibility**: Anyone with the link (an older public comic), Shared with you (read through a share link), or Not public (the owner's own, as in Project info). It never says "Private", "Not public yet" or "Published". |
| Duplicate | The copy starts private, without a published date. |
| Classic share (`POST /api/shares`, Review & Export) | A public share is a link that needs sign-in, read through the server. It no longer sets `is_public`. |
| The database | `server/sql/classic_publish_gate_2026_11.sql` (ask-first, not applied): the `projects_guard_classic_publish` trigger refuses `is_public` false → true, and a public insert, on a row with no `comic_docs` row, for every caller, the service role included. An older public comic still saves and can be made private; once private it stays private. An operator restore under `session_replication_role = replica` is not blocked. Test: `server/sql/tests/classic_publish_gate.test.sql`. |

Tests: `components/modals/ProjectInfoModal.atlas.test.tsx`, `services/db.saveProject.test.ts`,
`hooks/useProjectManager.test.ts` (the copy), `hooks/useProjectManager.cardSafety.test.ts` (Make private settles with its
save), `components/ComicReader.contact.test.tsx` (reader Info), `server/src/routes/sharing.test.ts`,
`tests/config/naming.test.ts`.

## What a public row carries

A public read asks only for what a reader is shown, and a row that is public again keeps nothing from a hold:

- `getPublicProject` asks for `PUBLIC_PROJECT_SELECT` (id, user_id, name, cover_image_url, is_public, content_rating,
  likes_count, views_count, created_at, updated_at, state), never `*`: the hold and republish bookkeeping never reaches a
  reader. A database without the rating and counter columns gets the shorter list (`services/db.publicRead.test.ts`).
- A hold ends one way, whichever path ends it (`holdEndedColumns`, `server/src/comic/safety/store.ts`): approving a
  republish request (`POST /api/moderation/projects/:id/approve-republish`) and an automatic hold lifted with its last
  open case (`liftAutoHold`) both put every hold and republish column back to its default: `republish_request_status`
  reads `none` (not `approved`), and the request and review dates, ids and words are cleared. A row that can be public
  again shows no sign it was held, appealed or reviewed, and a request left pending leaves the moderation queue. The
  record stays in `project_moderation_actions` (action, reason, moderator, time) and in the owner's notification, and
  the approve reply still says `approved`. A rejection keeps its review fields only while the comic is held, so the row
  is not public (`server/src/routes/moderation.test.ts`, `server/src/comic/safety/store.test.ts`).
- The Library asks for three more keys of the published copy in the same listing request (`DISCOVERY_SELECT`,
  `PublicGallery.tsx`): the overview, `styleCategory` and `studioPages`. Profile grids do not ask for them. A row without
  them is a card without a style or a page count, and so is one on a database whose listing falls back to another order.
- On a public Comic Studio row the card shows what was published: the cover (`pub/` only), the published blurb, and the
  style name, page aspect and page counts (`styleCategory`, `styleAspectRatio`, `studioPages`, `studioRendered`). Every
  publish and update writes them from the published snapshot (`listingFactsOf`, publication `mirrorState`), so the
  counts are the published pages, never planned or withheld ones. Between publishes the doc mirror keeps them as stored
  (a key the row never held stays absent), so a later edit of the live draft reaches the row only with the next update
  publish, or once it is private again (`server/src/comic/store.ts` `mergeLegacyProjectState`, `store.test.ts`,
  `publication/store.test.ts`, `publication.test.ts`).

## Discover and reading progress

Discover is the default Library order. It recommends up to three comics from the first 48 eligible results: they are the
For you shelf, or lead the grid in a Library too small for one. The featured comic is never one of the three. Likes and completed or unfinished reads can match another story through words shared by its published title and synopsis. A recommendation explains which comic prompted it. The remaining entries keep their catalog order. Without a match, Discover mixes popular and newer publications, preferring different rating categories, and at most one Studio Original, when available. The standard Trending and Recent orders, title search and Kids-friendly filter are also available.

A listing row never carries who made a comic: the card select (`GALLERY_CARD_SELECT`) has no `user_id`, so Discover
ranks member comics without an owner. The Studio Originals share one public byline, so they share one creator key
(`studio-originals`) and do not fill all three picks. A profile grid asks for one creator's comics and so already knows
whose they are; a like reads the owner of that one comic when it sends the like notification
(`toggleProjectLike`, `services/db.likes.test.ts`).

Guests keep up to 24 recent public reading positions in tab session storage. Clearing reading history removes these positions. Guests’ earlier bookmarks stay separate. Neither guest history nor device bookmarks are imported into a member account.

The **Reading progress** menu is on the Continue reading row. While that row is not on the page the same controls are in
Arrange. Members can choose **Sync my reading progress** there. Sync starts off. An opted-in member’s public reader saves the last actual page displayed, and their Library on another signed-in device can resume at that page. **Clear reading history** erases the saved positions across devices. **Turn off sync and delete progress** also withdraws consent. A tab opened under the old consent or book revision cannot restore a cleared or superseded position. If the account service is unavailable, the catalog and reader remain usable; the control offers a refresh.

The account stores the publication ID, page, database timestamp and revision. The consenting member can retrieve up to 24 positions from the past 30 days. Owner previews, embeds and unlisted links are excluded. Visibility, current publication slug, rating, moderation holds and frozen page bounds are checked in the database. Withdrawals, rotations and moderation holds remove affected saved positions. Discovery also rechecks the public listing before showing a card or using its published title as a recommendation reason.

### The Studio Originals in synced progress

A member's place in a Studio Original is synced like a member publication's. The public reader records an Original
through the same recorder (`PublicComicReader.tsx`), and `server/sql/comic_reader_library_originals.sql` lets the account
save and list it. The edition's place lives in `comic_reader_private.original_positions`, keyed by the edition, with no
slug, URL or title. `comic_reader_private.listed_originals` holds the live, checked editions and their frozen page counts;
`listed` keeps its shape. An edition that leaves or re-enters live, or gets a new slug or asset key, loses its saved
places.

`comic_reader_library.sql` holds the one definition of `library()` and `expire_positions()`. Each also covers
`original_positions` whenever that table exists (checked at run time), so re-applying either file never drops the other's
behaviour. With both applied, `library()` uses one consent epoch, one per-member revision counter, one 24-place cap and
the 30-day boundary across both kinds of book; Clear and Turn off delete both; `expire_positions()` expires both tables.

**Status: ask-first, not applied.** Re-apply the current `comic_reader_library.sql`, then apply
`comic_reader_library_originals.sql` after `studio_original_editions.sql`. The Originals file stops with "apply the
current comic_reader_library.sql" when the database still has the older functions. Tests:
`server/sql/tests/comic_reader_library_originals.test.sql` (including a re-apply of the base file on its own) and
`server/sql/tests/comic_reader_library.test.sql`.

Until it is applied, the account answers "not saved" for an Original. The recorder (`createReadingRecorder`,
`keepUnsaved`) then keeps the member's place in the tab, under that account's own key
(`ds.library.reads.v1.originals.<account>`, Originals only, never read by a guest or another account). It does so only
after the account confirmed that sync is on, and it stores the consent epoch it confirmed on each place. The Library
adds the places of the account's current epoch to the synced ones while sync is on, the newest place per book winning
(`mergeLibraryReads`). A clear or Turn off on any device gives the account a new epoch, so this tab's places drop out
at the Library's next refresh; Clear and Turn off in this tab also delete the key. With sync off nothing is kept, and
turning sync on never brings back places read before. Once the account has saved a book, the tab keeps no new place for
it, so the tab copy ends by itself when the migration is applied.

Apply `server/sql/comic_reader_library.sql` after `comic_publications.sql` and the project content-rating guard. Its authenticated, owner-bound `comic_reader_library` RPC exposes no direct table grants. The migration installs a ten-minute, bounded expiry cleanup when `pg_cron` is enabled. On installations without `pg_cron`, schedule `select comic_reader_private.expire_positions()` as the migration owner for physical expiry of inactive accounts’ rows. Reads always enforce the 30-day boundary. Auth-user deletions cascade. The rollback path is to revert the client, unschedule `comic-reader-expiry` if installed, and withdraw the authenticated execute grants on both the public wrapper and the private implementation. Preserve private records for recovery unless an intentional data deletion has been approved.

An unfinished comic opens directly at its saved page. Older reads beyond the first page and recent likes are revalidated against the same public catalog before use.

## Studio Originals

The Library combines the approved editorial editions from `comic_originals_catalog()` with member results. Title search, rating filters, guest and synced reading history (see above) and recommendations include these books. Member project pagination, likes and profile grids keep their existing scope.

In the grid, an editorial card has the one 2:3 cover frame; a landscape edition's art sits whole inside it, on the well
colour, so every title in a row starts at the same height. Under the title comes one line of facts, "Studio Original ·
15 pages" (two whole parts: a 133 px phone card breaks between them, never inside one). The art technique follows as a
chip (`CHIP` + `CHIP_VARIANT.filled`, the chip that names a style); a long technique wraps inside its chip. A second,
outlined chip appears only for a format other than the usual portrait page ("Landscape", "Right to left"). The rating badge stands beside the facts, on every card, never on the art. An editorial
card shows no date. **Start a comic like this** keeps its arrow on the end of its words. It is one line wherever the card
has the room (every tablet and desktop width, and phones from about 360 px). On a narrower card (a 320 px phone) it
breaks once between words ("Start a comic / like this →") and never pushes the arrow to the card's edge.

### A Studio Original's look (STY-5)

A published Original carries its real look (two or three crops from its pages, its words and palette:
[`style-from-drawings.md` § 24](style-from-drawings.md#24-studio-originals-as-looks-sty-5)). For a signed-in reader
the card's actions are one row of outlined buttons (an ink outline at the control radius, no fill, no colour, no
underline): **Start a comic like this** and **Use this look**, side by side where the card has the room and one under
the other on a phone's card, each a 44 px target, their names saying the book ("Use the look of West
of the Glass Hills"). Signed out, Start a comic like this stays alone and asks for sign-up first. Held books (Tide,
Bubble) and member comics have no look actions. Where composed pages are on for the reader, **Use this page design**
(LAY-5) is the row's third button.

- **Start a comic like this** opens New comic with the book's brief, and the new comic starts led by the look (its crops
  in Style, Inspired), free, while the idea still holds the look's Art direction line (not
  with drawings of their own, and never for a handmade book). New comic shows the book's picture and name on its Look chip. The brief also
  carries the book's page layouts (LAY-1): a `Layout: <family>` line and a `Page shape: <aspect>` line, measured from
  the Original's own pages (`components/comicstudio/library/originalLooks.ts`; Glass Hills is `Layout: cinematic` and
  `Page shape: 3:2`). The draft reads both (`shared/comic/composition/draftLines.ts`), so the new comic starts in the
  same page family and shape; like the other lines, a second Start a comic like this replaces them and the person can
  edit or delete them first ([page-compositions.md](page-compositions.md) §10).
- **Use this look** opens one sheet: [New comic], the reader's newest 6 comics and More… (the list the app already
  holds; nothing is fetched). A comic opens and the look is added there, free, with an Undo toast. A popover on tablets
  and desktops, a bottom sheet on phones (two columns held sideways); focus stays in it and goes back to the button.
- **Use this page design** (LAY-5; [page-compositions.md](page-compositions.md) § 17) opens New comic with the book's
  page design instead of its look: the brief's format line, then `Design: <key>`, `Layout: <family>` and
  `Page shape: <w:h>` (ids and a ratio only, never echoed into the story), with no new questions. The new comic wears
  the book's paper, margins, words and page numbers ("As in <title>"), its layouts and the shape of its art area, free,
  and can change it in the Page design sheet with Undo. It shows only for a signed-in reader for whom composed pages are
  on: the Library asks GET `/api/comic/caps` once per account per page session, and only once a published Original's
  look actions first come into view (one shared IntersectionObserver; a page of members' comics never asks), loading
  the studio API on demand (never in the Library's first load, never on a timer). Its name says the book ("Use Harbor
  That Listened's page design"). A look and then a design (or the other way round) leave one line of each label in the
  brief, and the new comic still starts led by that look: the app keeps the last look apart from the last pick
  (`withLibraryPick` in `originalLooks.ts`), so a design picked after a look from another book keeps the look's kit.
- **On a phone** the row stacks, each button the card's full width; wider cards keep the buttons inline.

**The End card.** A published Original read by a signed-in reader who is not its owner ends with the same two actions,
outlined, in the End card's one row and in place of "Make comics like this". They are links into the app (the reader
stays read-only and never reads the reader's comics): Start a comic like this opens New comic led by the look
(`/?view=dashboard&look=<slug>`), and Use this look opens the Library on that book's sheet
(`/?view=gallery&uselook=<slug>`). Where composed pages are on for the reader, a third outlined link, **Use this page
design**, opens New comic with the book's page design (`/?view=dashboard&design=<slug>`); the reader asks for the caps
once, when the reader first reaches the last page, never before. Their words and names ("Start a comic like <title>",
"Use the look of <title>", "Use <title>'s page design") are in English in every edition, like every reader's words
(`i18n/readerStrings.ts`; owner decision 24).
An embed, the owner, a signed-out reader, a held book and a member's comic keep the End card as before.

### Downloads on the Studio Originals

The rule for shared and public links is read-only, and readers may download. `comic_originals_share_card` answered
`allowDownload: false` for every edition, so the public reader hid PDF and page downloads on the Originals only. Nothing
recorded that as an editorial choice. `server/sql/studio_original_downloads.sql` re-creates the function with
`'allowDownload', true` and every other field and grant unchanged. The reader, the share page and its link preview read
it through `comic_originals_public_payload`. Tests: `server/sql/tests/studio_original_downloads.test.sql`, and the edge
pass-through in `api-proxy/src/publicComic.test.ts`.

**Decision record: ask-first, pending the owner's sign-off, not applied** (fx-library, 2026-11-27). Until it is applied,
Originals readers see no Download, as before. Once the owner approves, apply it after `studio_original_editions.sql`, and
re-apply it whenever that file is re-applied (it re-creates the function with downloads off). If the owner decides the
Originals stay download-free, delete the migration and record that decision here instead.

Readers can search by art style, format, reading direction or page count. **Start a comic like this** opens an editable brief in the same tab, including after sign-up or sign-in. A sign-up verification link opened in another browser can restore the selection through its registered public edition identifier. The brief carries over the public art technique and reading format. The Director plans the new story and shows a quote before any drawing begins.

Each registered editorial slug uses its own published share-card and frozen-payload RPC on the ordinary `/c/<slug>`, embed and oEmbed routes. Withdrawing the publication removes its Library entry and makes its reader unavailable; its artwork stays in its folder, which no deletion touches (below). Editorial feedback opens the shared report form with the title and current page editable before submission.

An edition's artwork lives under `comic-assets/pub/<asset_key>/`, like a member publication's, but it has no
`comic_publications` row, so anything that reasons from that table can take an edition's folder for an orphan. One
server guard, `server/src/comic/originals/protectedKeys.ts`, answers which `pub/` folders belong to an edition (every
`studio_original_editions` row, whatever its status: a withdrawn edition's snapshot and card still name its folder;
reused for a minute; the read has the asset store's 30-second storage time limit), and every deletion under
`pub/` asks it:

- the asset store's `remove` (every cleanup, moderation removal and photo purge goes through it) keeps an edition's
  files and deletes the rest;
- the asset store's `removePrefix` (the orphan sweep, moderation takedowns, a republished suspension's old key) never
  empties an edition's folder;
- the orphan sweep (`sweepOrphanPublications`) reads the same keys first and skips them;
- the account purge never drains an edition's folder.

It fails closed: while the editions can't be read (a missing table, an error or a read that times out), nothing under
`pub/` is deleted, and the callers try again later. A failed or timed-out read is never reused. The account purge then
drains the account's other folders and ends the pass as failed, so it backs off and raises `account_purge_stuck` like
any failing pass ([account-deletion.md](account-deletion.md)). A moderator's withhold that can't remove a page's public
copy records `public_copy_remove_failed` instead of `public_copy_removed`, and still pauses the comic.
`server/sql/studio_original_orphan_guard.sql` also excludes every edition key from `comic_publication_orphan_keys()`,
whatever its status, so the two guards agree. Re-apply that file after `comic_publications.sql` whenever the latter is
re-applied.

Before the server guard shipped (2026-11-26), the sweep could remove an edition's folder from the day after it was
published. If artwork is ever missing again, running the publisher puts it back: for a live edition whose source is
unchanged it checks every file the live snapshot and card name, and stores the missing ones from the bundle, without a
new review and without touching the edition's snapshot, card, date or slug
([originals-artwork-check.md § Repairing missing artwork](../production/originals-artwork-check.md#repairing-missing-artwork)).

### Registering and publishing an edition

The publisher runs each registered current edition independently. Apply `server/sql/studio_original_harbor.sql` after `studio_original_editions.sql` to register Harbor’s independent identifier. The migration checks for member slug collisions. Harbor first appears at `/c/DSOriginalPort001` once the deployed publisher has checked its manuscript, cover and fifteen page illustrations and verified the uploaded bytes. The normal publication workflow waits for the deployed backend to match the selected Git revision.

Apply `server/sql/studio_original_collection.sql` after the Harbor, rating-review and Discover migrations. The collection registers `margin`, `parrots`, `bubble`, `glass-hills` and `night-atlas`. Their source manifests include the title, reading direction, comic kind and orientation. The publisher verifies physical dimensions on the cover and every story page, plus the exact number of numbered pages assigned in `shared/comic/originals.ts`. Each edition’s first publication requires text, cover and all its illustrations to pass the ordinary gate. The frozen reader keeps its reading direction and derives its supported aspect ratio from the artwork.

Apply `server/sql/studio_original_hat_shop.sql` after the collection migration. *Four Letters and a Hat Shop* has its own source, 15-page portrait reader, and share identifier `DSOriginalHats001`. Its manuscript, cover and 15 separate page illustrations each require an affirmative assessment before publication.

Tide and Pip retain their original identifiers and historical moderation records. The release workflow omits both. Operators can inspect either source offline with `npx tsx scripts/ops/studioOriginal.ts check <key> server/assets/originals`, using `tide` or `bubble` as the key.

## Likes

Each comic has one like record for the signed-in account (`services/libraryLikes.ts`, keyed by the project id). A comic
can be on the page as a listing card and as an "earlier reading" card (a liked or partly read comic beyond the first
page). Every copy reads its heart and count from that record. A tap writes it: the optimistic flip, the server's answer,
or the old state again after a failure (with "Your like for “…” could not be saved."). So the heart and count change on
every copy, and a second tap undoes the like instead of repeating it. A comic that is both liked and partly read comes
back as one card, liked. A partly read comic that is not among the recent likes asks for its own like state. Fetched
pages refresh the record, except for a comic whose like is still in flight; that comic's heart stays busy until its like
settles, across a new sort or filter too. A record belongs to one account: an answer that arrives after the account
changed is dropped. The like notification to the comic's owner is best effort and the heart never waits for it. With
`server/sql/comic_creator_blocks.sql` (applied 2026-12-30) the database keeps no like notification between two people of whom one
has blocked the other ([contract](../ios/README.md#22-report-this-picture-and-block-this-creator-ios-4)); the like stands.

## When something does not load

- **While they load**, the heading, Arrange, the featured frame, a For you row and the grid hold their places. The shelves
  come once both requests have answered.
- **The comics and the Studio Originals both fail:** one notice, "The Library could not be loaded.", with one **Try
  again** that reloads both. No separate Originals notice.
- **Only the Originals fail:** the comics show, with "Studio Originals could not be loaded." and a **Try Originals
  again** button (the ds `Button`, outline, small; 44 px under touch). When the listing itself is empty, that notice
  stands alone: the empty-state lines ("No matching comics.", "No kids-friendly comics yet.", "Keep exploring the
  Library.") appear only for a search, the Kids-friendly filter or further pages.
- **Only the comics fail, or a later page fails:** "The Library could not be loaded." (the samples stay below) or "The
  next comics could not be loaded. Your place is saved.", each with **Try again** for that request.

## Layout

- **Heading:** the title, the search and Arrange in one row; below 900 px the search has a row of its own.
- **Larger text:** what no longer fits beside the title goes under it. From about 130% (`data-large-text`, `isLargeText`)
  no title or name is cut after two lines, the grid has two cards to a row (one below 900 px) and a shelf's cards grow
  with the text; the next one still peeks in.
- **Search:** one row at every width. The field shrinks, and the submit never wraps under it. Below 360 px the submit is
  the magnifier alone, a 44 px square named "Search". Under touch the submit is 44 px tall at every width.
- **Dates:** a card's date sits below its title with a small gap, never pulled up into it.
- **Side safe areas:** `[data-comics-library] .library-content` gives each side the wider of the page gutter
  (`clamp(20px, 4vw, 64px)`) and that side's inset (`--sa-left`, `--sa-right`). The column is capped at 1460 px and
  centred inside the safe region. On a landscape iPhone (852 × 393, 59 px insets) nothing sits under the notch or the
  rounded corners. With no insets it is the column it always was. The rule is scoped under the Library root, so it wins
  over `.comics-shell-width` in any stylesheet order.

These were checked on the real Library (fixture rows and Originals) at 320 × 568, 360 × 740, 390 × 844, 852 × 393 with
59 px insets, 768 × 1024, 1180 × 820, 1440 × 900, 1920 × 1080 and 2560 × 1440. The checks covered no page overflow,
2:3 covers, titles level in each row, dates below titles, nothing spilling a card, the search on one row and nothing
inside the inset bands.

## A small Library

With five to ten comics the grid has as many to a row as leave the least of it empty (`data-count`): five or six in one
row, seven and eight in rows of four, nine and ten in rows of five. A cover size somebody chose stands.

With no listed Originals and `LIBRARY_TOOLS_MIN` (6) member comics or fewer the Library shows the comics and nothing else: no search box, sort,
Kids-friendly toggle or visible count (the count stays in a screen-reader status). Arrange is there at every size. With
no comics it shows the Studio samples alone, never an empty shelf. With one or two (`LIBRARY_FEW_MAX`) a cover grid would leave most of its row empty, so
each comic is a wide card the shape of the Studio samples below it: the cover on the left; title, date and "Read
comic" on the right (one link), the likes at its foot; two a row from `sm`, one below. The page is the `<main>` landmark. Cards carry no maker name: profiles are readable by their owner only, and a publication's
"show my name" choice is not on the listing row.

## Reading without an account

A listed card links to the comic's share page `/c/<slug>` (a plain link: a full page load the share reader owns), which
the app serves to everyone (`publiccomic` view; not in App's protected views). The Library itself is not protected
either. Likes are shown to visitors as a count; only a signed-in reader gets the like button. A card shows its read
count only when it is above zero: a current Comic Studio comic's reads are counted with its publication
(`comic_publication_stats`), not on the `projects` row, so the row's count stays 0 and is left out rather than shown.

## What can and can't be borrowed

A comic in the Library can be read, liked and shared; its art cannot be copied into another member's comic. The
studio's "Use a look from…" and the Director's `find_images` / `use_image` (STY-4,
[`style-from-drawings.md` § 23](style-from-drawings.md#23-use-whats-already-yours-reuse-and-refusals-sty-4)) decide it
in one place (`shared/comic/style/sourceRules.ts` `decideSource`, run again on the server by
`server/src/comic/style/adopt.ts`):

| Source | Can it be used? |
|---|---|
| Your own comics (any of them, published or not) | Yes: a cover, page, sheet or style picture becomes this comic's look, a character or a place, free with Undo. The bytes are copied into this comic's own private references |
| Your Image workspace | Yes, the same way |
| Another member's comic, listed in the Library | No. "That comic belongs to another member, so I can't copy its art. These have a similar feel:" and the 3 closest looks the app ships (owner decision 9; a creator's "Let others borrow this look" is not built) |
| Another member's comic that is not public | Not found: the studio reads comics with the caller's own id only, so it cannot tell that one exists |
| A Studio Original | Yes, the nine published ones, as a look: its own crops, free with Undo ("Use this look", "Start a comic like this", or by name in the chat; STY-5, [`style-from-drawings.md` § 24](style-from-drawings.md#24-studio-originals-as-looks-sty-5)), led at Inspired (owner decision 10). Never its pages whole. One that is not out yet (Tide, Bubble) says "That Studio Original isn't out yet." with the closest published look |
| A picture rated above the comic's limit | No: "That one is rated above this comic's PG limit." (the comic's own limit), with the closest looks at or under it |
| A picture that failed the content check | No, and nothing is offered instead |
| A web address | Never fetched: "I can use images you add, ones from your comics, and the Studio Originals. Save it and add it if it's yours to use." |

Borrowing leaves no trace in the Library: a publication's snapshot carries no references (`refs: []` for the style,
the cast and the places), so no record of where a picture came from, and no source comic's id or title, reaches `pub/`
or a listing row. The counters carry enums only.

## Catalog queries

The Library reads eligible member publications from `projects` and editorial publications from `comic_originals_catalog()`. The production Discover list and shelf RPCs also include published Studio Originals and enforce their rating and visibility filters. Member reading progress uses its own authenticated RPC. See [Discover](discovery.md).

## Series and collection shelves (PUB-3)
After the first page of comics arrives, the Library asks once more (the same listing rule, `services/publicListing.ts`)
for public set rows (`state->>setKind` not null; only columns every Library list already reads, the publish time from
the mirrored `state.publishedAt`, newest rows first by `created_at` as in the grid) and shows them as two ds Shelf rows, **Series** and **Collections &
magazines** (`components/comicstudio/library/SetShelves.tsx`, model in `setShelves.ts`), plus **New from series you
follow** from this device's Follow list (`services/seriesFollow.ts`, one `.in('state->>shareSlug', …)` query). They are the **Series and
collections** section, and look like every other shelf. Set rows
never take a grid card; an issue's card reads "Issue 2 · Moon Pirates" from its series row's `setMembers`. Kids-friendly
applies to the shelves. Family shelves are link-only, so never listed. See series-and-collections.md.

## Coming soon (PUB-5)

A comic scheduled for later (`state.releaseAt`, mirrored by the server with the slug and removed on every other write)
is off every list until its time: `filterPublicListing` adds `or=(state->>releaseAt.is.null,state->>releaseAt.lte.<now>)`
(a 13-digit epoch-ms text compare) and `isPubliclyListed` keeps the same rule as the client backstop. It joins the lists
by itself when the time passes; nothing writes. The Library's **Coming soon** shelf (`library/ComingSoonShelf.tsx`,
above the set shelves unless the person moved it) lists the inverse (`filterComingSoon`, soonest first, at most 12, G and PG in a kids Library),
each card saying "Out Fri 18 Dec" in the reader's zone and linking to its Coming soon page. One query when the Library
opens; no refresh timer. The account Library view (`comic_reader_private.listed`) and Discover leave it out in the
database too (`server/sql/comic_release_schedule.sql`).

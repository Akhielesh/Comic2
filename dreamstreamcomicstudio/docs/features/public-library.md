# Public Library: what a visitor sees listed

Code: `services/publicListing.ts` (the rule), `components/PublicGallery.tsx` (the Library on both hosts),
`services/db.ts` `getPublicProjectsByUser` (a public profile's comics), `services/stats.ts` (public counts). Tests: `services/publicListing.test.ts`,
`components/PublicGallery.test.tsx`, `services/db.publicProjects.test.ts`.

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

## Older comics

`LEGACY_PUBLIC_LISTING = false`: comics made before the current Comic Studio are not listed or counted anywhere public.
A direct link (`/?view=read&id=…`, `getPublicProject`) still opens one that was made public before. Setting the
constant to true brings back the old rule (public and not held) for every list at once.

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

Anyone can read a `projects` row with `is_public = true` (the select policy is public or owner), so:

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
- On a public Comic Studio row the card shows what was published: the cover (`pub/` only), the published blurb, and the
  style name, page aspect and page counts (`styleCategory`, `styleAspectRatio`, `studioPages`, `studioRendered`). Every
  publish and update writes them from the published snapshot (`listingFactsOf`, publication `mirrorState`), so the
  counts are the published pages, never planned or withheld ones. Between publishes the doc mirror keeps them as stored
  (a key the row never held stays absent), so a later edit of the live draft reaches the row only with the next update
  publish, or once it is private again (`server/src/comic/store.ts` `mergeLegacyProjectState`, `store.test.ts`,
  `publication/store.test.ts`, `publication.test.ts`).

Column privileges or a view for anonymous reads would narrow this in the database; that is a schema change, not part
of this release.

## Discover and reading progress

Discover is the default Library order. It recommends up to three comics from the first 48 eligible results. Likes and completed or unfinished reads can match another story through words shared by its published title and synopsis. A recommendation explains which comic prompted it. The remaining entries keep their catalog order. Without a match, Discover mixes popular and newer publications, preferring different creators and rating categories when available. The standard Trending and Recent orders, title search and Kids-friendly filter are also available.

Guests keep up to 24 recent public reading positions in tab session storage. Clearing reading history removes these positions. Guests’ earlier bookmarks stay separate. Neither guest history nor device bookmarks are imported into a member account.

Members can open **Reading progress → Sync my reading progress** in the Library. Sync starts off. An opted-in member’s public reader saves the last actual page displayed, and their Library on another signed-in device can resume at that page. **Clear reading history** erases the saved positions across devices. **Turn off sync and delete progress** also withdraws consent. A tab opened under the old consent or book revision cannot restore a cleared or superseded position. If the account service is unavailable, the catalog and reader remain usable; the control offers a refresh.

The account stores the publication ID, page, database timestamp and revision. The consenting member can retrieve up to 24 positions from the past 30 days. Owner previews, embeds and unlisted links are excluded. Visibility, current publication slug, rating, moderation holds and frozen page bounds are checked in the database. Withdrawals, rotations and moderation holds remove affected saved positions. Discovery also rechecks the public listing before showing a card or using its published title as a recommendation reason.

Apply `server/sql/comic_reader_library.sql` after `comic_publications.sql` and the project content-rating guard. Its authenticated, owner-bound `comic_reader_library` RPC exposes no direct table grants. The migration installs a ten-minute, bounded expiry cleanup when `pg_cron` is enabled. On installations without `pg_cron`, schedule `select comic_reader_private.expire_positions()` as the migration owner for physical expiry of inactive accounts’ rows. Reads always enforce the 30-day boundary. Auth-user deletions cascade. The rollback path is to revert the client, unschedule `comic-reader-expiry` if installed, and withdraw the authenticated execute grants on both the public wrapper and the private implementation. Preserve private records for recovery unless an intentional data deletion has been approved.

An unfinished comic opens directly at its saved page. Older reads beyond the first page and recent likes are revalidated against the same public catalog before use.

## Studio Originals

The Library combines the approved editorial editions from `comic_originals_catalog()` with member results. Each editorial card carries the DreamStream Studio Originals byline, published cover and story-page count. Title search, rating filters, local guest reading history and recommendations include these books. Member project pagination, likes, profile grids and account reading history keep their existing scope.

Readers can search by art style, format, reading direction or page count. **Start a comic like this** opens an editable brief in the same tab, including after sign-up or sign-in. A sign-up verification link opened in another browser can restore the selection through its registered public edition identifier. The brief carries over the public art technique and reading format. The Director plans the new story and shows a quote before any drawing begins.

Each registered editorial slug uses its own published share-card and frozen-payload RPC on the ordinary `/c/<slug>`, embed and oEmbed routes. Withdrawing the publication removes its Library entry and makes its reader unavailable. Editorial feedback opens the shared report form with the title and current page editable before submission.

An edition's artwork lives under `comic-assets/pub/<asset_key>/`, like a member publication's, but it has no
`comic_publications` row. The publication orphan sweep therefore skips every `asset_key` in
`studio_original_editions`, whatever the edition's status, at two levels. The server (`sweepOrphanPublications`)
reads the edition keys first and deletes nothing if it cannot. `server/sql/studio_original_orphan_guard.sql` also
excludes them from `comic_publication_orphan_keys()`. Re-apply that file after `comic_publications.sql` whenever
the latter is re-applied.

### Registering and publishing an edition

The publisher runs each registered current edition independently. Apply `server/sql/studio_original_harbor.sql` after `studio_original_editions.sql` to register Harbor’s independent identifier. The migration checks for member slug collisions. Harbor first appears at `/c/DSOriginalPort001` once the deployed publisher has checked its manuscript, cover and fifteen page illustrations and verified the uploaded bytes. The normal publication workflow waits for the deployed backend to match the selected Git revision.

Apply `server/sql/studio_original_collection.sql` after the Harbor, rating-review and Discover migrations. The collection registers `margin`, `parrots`, `bubble`, `glass-hills` and `night-atlas`. Their source manifests include the title, reading direction, comic kind and orientation. The publisher verifies physical dimensions on the cover and every story page, plus the exact number of numbered pages assigned in `shared/comic/originals.ts`. Each edition’s first publication requires text, cover and all its illustrations to pass the ordinary gate. The frozen reader keeps its reading direction and derives its supported aspect ratio from the artwork.

Apply `server/sql/studio_original_hat_shop.sql` after the collection migration. *Four Letters and a Hat Shop* has its own source, 15-page portrait reader, and share identifier `DSOriginalHats001`. Its manuscript, cover and 15 separate page illustrations each require an affirmative assessment before publication.

Tide and Pip retain their original identifiers and historical moderation records. The release workflow omits both. Operators can inspect either source offline with `npx tsx scripts/ops/studioOriginal.ts check <key> server/assets/originals`, using `tide` or `bubble` as the key.

## A small Library

With no listed Originals and `LIBRARY_TOOLS_MIN` (6) member comics or fewer the Library shows the comics and nothing else: no search box, sort,
Kids-friendly toggle or visible count (the count stays in a screen-reader status). With none it shows the Studio samples
alone, never an empty shelf. With one or two (`LIBRARY_FEW_MAX`) a cover grid would leave most of its row empty, so
each comic is a wide card the shape of the Studio samples below it: the cover on the left; title, date and "Read
comic" on the right (one link), the likes at its foot; two a row from `sm`, one below. The page is the `<main>` landmark. Cards carry no maker name: profiles are readable by their owner only, and a publication's
"show my name" choice is not on the listing row.

## Reading without an account

A listed card links to the comic's share page `/c/<slug>` (a plain link: a full page load the share reader owns), which
the app serves to everyone (`publiccomic` view; not in App's protected views). The Library itself is not protected
either. Likes are shown to visitors as a count; only a signed-in reader gets the like button. A card shows its read
count only when it is above zero: a current Comic Studio comic's reads are counted with its publication
(`comic_publication_stats`), not on the `projects` row, so the row's count stays 0 and is left out rather than shown.

## Catalog queries

The Library reads eligible member publications from `projects` and editorial publications from `comic_originals_catalog()`. The production Discover list and shelf RPCs also include published Studio Originals and enforce their rating and visibility filters. Member reading progress uses its own authenticated RPC. See [Discover](discovery.md).

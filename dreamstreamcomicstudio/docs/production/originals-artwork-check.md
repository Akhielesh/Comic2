# Studio Originals artwork check and repair

**What it confirms:** every Studio Original that is not withdrawn still has its public artwork in
`comic-assets/pub/<asset_key>/`: the cover and its downscales, every story page and its downscales, and the link-preview
(OG) card. [Repairing missing artwork](#repairing-missing-artwork) puts back what is missing.

**Why:** an edition's folder has no `comic_publications` row, so before the orphan-sweep guard shipped (hotfix #321:
`sweepOrphanPublications` skips edition keys, and `server/sql/studio_original_orphan_guard.sql`) the publication orphan
sweep could read it as an orphan a day after publishing and remove it. Since then one server guard
(`server/src/comic/originals/protectedKeys.ts`) is asked by every deletion under `pub/` and deletes nothing there while
it can't read the editions ([public-library.md § Studio Originals](../features/public-library.md#studio-originals)).

**Steps 1 to 5 read; none writes.** Steps 2 to 4 need the rights the server has: `comic_publication_orphan_keys()` runs
only as `service_role`, and `studio_original_editions` is readable only by `service_role`, so a read-only role gets
"permission denied". Run them in the Supabase SQL editor of the "Comic" project (it runs as `postgres`), or with `psql`
as `postgres` or `service_role` inside a read-only transaction that is rolled back:

```sql
begin read only;
-- steps 1 to 4
rollback;
```

Background: [public-library.md § Studio Originals](../features/public-library.md#studio-originals).

## 1. The guard is the installed version

```sql
select pg_get_functiondef('public.comic_publication_orphan_keys(integer)'::regprocedure)
       like '%studio_original_editions%' as guard_installed;
```

Expect `true`. `false` means `comic_publications.sql` was re-applied after the guard: re-apply
`server/sql/studio_original_orphan_guard.sql` (a schema change: ask the owner first). The server skips edition keys
either way.

## 2. No edition folder is on the sweep's list

```sql
select k
  from public.comic_publication_orphan_keys(1000) k
 where k in (select asset_key from public.studio_original_editions);
```

Expect 0 rows.

## 3. Each edition's folder holds files

```sql
select e.book_key, e.slug, e.status, count(o.name) as objects
  from public.studio_original_editions e
  left join storage.objects o
         on o.bucket_id = 'comic-assets' and o.name like 'pub/' || e.asset_key || '/%'
 where e.status <> 'withdrawn'
 group by e.book_key, e.slug, e.status
 order by e.book_key;
```

Expect every live edition to show objects (one per cover, page, downscale and OG card). An empty folder (`0`) is lost
artwork.

## 4. Every file an edition names is there

```sql
with e as (select * from public.studio_original_editions where status <> 'withdrawn'),
named as (
  select e.slug, v #>> '{}' as path
    from e, lateral jsonb_path_query(jsonb_build_array(e.snapshot, e.card), 'strict $.**') v
   where jsonb_typeof(v) = 'string' and starts_with(v #>> '{}', 'pub/' || e.asset_key || '/')
  union
  select e.slug, e.cover_path from e where e.cover_path is not null
)
select n.slug, n.path
  from named n
 where not exists (select 1 from storage.objects o where o.bucket_id = 'comic-assets' and o.name = n.path)
 order by 1, 2;
```

Expect 0 rows. Each row is a file the reader, the Library card or the link preview asks for and cannot get.

## 5. Look at each one

For each live slug from step 3: open `/c/<slug>`, page to the last page, and check the Library card's cover. Paste the
link into a chat app to see its preview card.

## If something is missing

Change nothing from this checklist. Write down the slugs and how many paths step 4 lists for each, and tell the owner.
Putting the artwork back is a write to public storage, so it waits for the owner's go-ahead; then follow
[Repairing missing artwork](#repairing-missing-artwork).

## Repairing missing artwork

The editorial publisher restores a live edition's missing files from the artwork and manuscripts in the repository
(`server/assets/originals/`), without a new review.

1. **The backend serves the branch head.** The workflow first waits (up to 45 minutes) for
   `/api/system/version` to report the commit it runs on. If the last commit on `Dreamstrream-v1` did not change the
   backend, run **Deploy API (Worker + backend container)** by hand first and let it finish.
2. **Run it by hand:** GitHub, Actions, **Publish Studio Originals**, **Run workflow** on `Dreamstrream-v1`. It runs
   each of the nine books on its own, two at a time.
3. **Read each book's line.** A book that got files back prints its reader link and `(restored N missing files)`; a
   book with nothing missing prints `(no files missing)`.
4. **Check again:** steps 3 and 4 above. Expect objects in every live folder and 0 rows from step 4, then look at each
   book (step 5).

What it does, for each live edition whose source is unchanged: it reads the edition's live snapshot and share card,
checks every file they name (the cover and its downscales, each page and its downscales, the link-preview card), and
stores each missing one from the same checked bundle bytes: downscales made exactly as at publishing, and the
link-preview card drawn again and stored at the path the card already names. Nothing is overwritten (an existing file
is never replaced), each stored file is read back and its checksum compared, no review runs and nothing is spent, and
the edition's snapshot, card, publication date and link stay exactly as they are.

When a book's job fails, its line names a code:

| Code | Meaning | What to do |
|---|---|---|
| `STORAGE_CHECK_FAILED` | Storage didn't answer whether a file exists. Nothing was written. | Run it again later. |
| `RESTORE_UNSUPPORTED` | The edition names a file the bundle can't make. Nothing was written. | Tell the owner; don't retry. |
| `EDITION_READ_FAILED` | The live edition couldn't be read. Nothing was written. | Run it again later. |
| `STORAGE_WRITE_FAILED`, `STORAGE_VERIFY_FAILED` | A file couldn't be stored, or read back the same. Files already stored stay. | Run it again; if it repeats, tell the owner. |
| `READER_VERIFY_FAILED` | The files were checked (and any missing ones stored), but the live reading copy no longer matches what this version of the publisher would build. | Run steps 3 and 4 above; tell the owner. |

The server logs one line per book, `studio_original_restore_checked`, with the slug, how many files the edition names and
how many were put back.

## Finding of 2026-12-11

Read-only checks of production on 2026-12-11 found all nine live editions (published 2026-11-23 and 2026-11-24) with
**0** objects under their `pub/<asset_key>/` folders, in any bucket, while their snapshot, card and cover path still
named those files, so the Library and the `/c/<slug>` readers showed missing covers and pages. The orphan-sweep guard
(step 1) was installed. Every other publication was intact: `comic-assets/pub/` held 146 objects, the oldest from
2026-11-12 and the newest from 2026-12-10. The publisher had stored and read back every file before each edition went
live, so the files were removed afterwards. The most likely cause is the publication orphan sweep in the days between
publishing and the server guard (2026-11-26). The one gap left in that guard (a missing-table answer counted as "no
editions") is closed, every other deletion path now asks the same guard, and the publisher restores missing files as
above.

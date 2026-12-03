# Studio Originals artwork check (read-only)

**What it confirms:** every Studio Original that is not withdrawn still has its public artwork in
`comic-assets/pub/<asset_key>/`: the cover and its downscales, every story page and its downscales, and the link-preview
(OG) card.

**Why:** an edition's folder has no `comic_publications` row, so before the orphan-sweep guard shipped (hotfix #321:
`sweepOrphanPublications` skips edition keys, and `server/sql/studio_original_orphan_guard.sql`) the publication orphan
sweep could read it as an orphan a day after publishing and remove it. The guard is in place; this checklist confirms
nothing was removed before it landed. Nine editions were live on 2026-11-24.

**Every step reads; none writes.** Steps 2 to 4 need the rights the server has: `comic_publication_orphan_keys()` runs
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

Change nothing from this checklist. Write down the slug and the missing paths and tell the owner. Putting the artwork
back is a write through the editorial publisher
([public-library.md § Registering and publishing an edition](../features/public-library.md#registering-and-publishing-an-edition)),
which needs the owner's go-ahead.

-- Continue reading for the Studio Originals (fx-library). ASK-FIRST: not applied by the change that adds it.
--
-- Apply after comic_reader_library.sql (its current version: that file holds the one definition of library() and
-- expire_positions(), which cover the tables added here once they exist) and studio_original_editions.sql (and the later
-- studio_original_*.sql files). Re-applying either file later keeps both working. Idempotent (create ... if not exists /
-- create or replace / drop trigger if exists). Test: server/sql/tests/comic_reader_library_originals.test.sql.
--
-- A member's synced Library positions covered member publications only: comic_reader_private.positions references
-- comic_publications, and an edition has no row there (studio_original_editions). A signed-in reader with sync on
-- therefore never got Continue Reading for the Originals, while a guest did (tab history). This adds:
--   * comic_reader_private.listed_originals: the live, checked editions a reader can resume (slug, frozen page count),
--     the editorial twin of comic_reader_private.listed (which stays as it is: a union view could not be locked FOR
--     SHARE, and re-applying comic_reader_library.sql would fail on an added column);
--   * comic_reader_private.original_positions: the member's place in an edition, keyed by the edition (book_key), with
--     the same page, revision and timestamp as a member publication's position and no slug, URL or title;
--   * a purge when an edition leaves (or re-enters) live or its slug or asset key changes, so a withdrawn and relisted
--     edition never revives old places (as forget_publication does for member publications).
-- With both in place, library() saves an edition's place with the same checks as a member publication's (frozen page
-- count, consent epoch, per-book revision, one per-member revision counter), keeps one 24-position cap and the 30-day
-- boundary across both tables, lists both, and deletes both on clear and disable; expire_positions() expires both.
-- No grant changes: the new table and view are private (RLS on, no policies, no grants); the authenticated, owner-bound
-- public.comic_reader_library RPC stays the only way in.
begin;

do $$
begin
  if to_regclass('comic_reader_private.positions') is null or to_regclass('comic_reader_private.listed') is null then
    raise exception 'apply comic_reader_library.sql before comic_reader_library_originals.sql';
  end if;
  if to_regclass('public.studio_original_editions') is null then
    raise exception 'apply studio_original_editions.sql before comic_reader_library_originals.sql';
  end if;
  -- library() and expire_positions() come from comic_reader_library.sql; an older copy would leave this file's table unused.
  if position('original_positions' in pg_get_functiondef('comic_reader_private.library(uuid,text,uuid,text,integer,integer,integer)'::regprocedure)) = 0
     or position('original_positions' in pg_get_functiondef('comic_reader_private.expire_positions()'::regprocedure)) = 0 then
    raise exception 'apply the current comic_reader_library.sql before comic_reader_library_originals.sql';
  end if;
end $$;

create table if not exists comic_reader_private.original_positions (
  owner_id uuid not null references comic_reader_private.preferences(owner_id) on delete cascade,
  book_key text not null references public.studio_original_editions(book_key) on delete cascade,
  page integer not null check (page between 1 and 500),
  revision integer not null check (revision > 0),
  updated_at timestamptz not null,
  primary key (owner_id, book_key)
);
create index if not exists comic_reader_original_positions_book on comic_reader_private.original_positions(book_key);
create index if not exists comic_reader_original_positions_expiry on comic_reader_private.original_positions(updated_at);
alter table comic_reader_private.original_positions enable row level security;
revoke all on comic_reader_private.original_positions from public, anon, authenticated, service_role;

-- The editions a reader can resume: the same rows comic_originals_share_card serves (live, checked digest), with a
-- well-formed slug and their frozen story pages (the public reader numbers those pages consecutively).
create or replace view comic_reader_private.listed_originals as
select e.book_key, e.slug, jsonb_array_length(e.snapshot -> 'pages') as page_count
  from public.studio_original_editions e
 where e.status = 'live' and e.checked_digest = e.source_digest and e.slug ~ '^[A-Za-z0-9]{17}$'
   and e.rating in ('G','PG','PG-13') and jsonb_typeof(e.snapshot -> 'pages') = 'array';
revoke all on comic_reader_private.listed_originals from public, anon, authenticated, service_role;

create or replace function comic_reader_private.forget_original() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from comic_reader_private.original_positions where book_key = old.book_key;
  return null;
end;
$$;
revoke all on function comic_reader_private.forget_original() from public, anon, authenticated, service_role;
drop trigger if exists comic_reader_forget_original on public.studio_original_editions;
create trigger comic_reader_forget_original after update of slug, asset_key, status on public.studio_original_editions
  for each row when (old.slug is distinct from new.slug or old.asset_key is distinct from new.asset_key
    or (old.status = 'live') is distinct from (new.status = 'live')) execute function comic_reader_private.forget_original();

commit;

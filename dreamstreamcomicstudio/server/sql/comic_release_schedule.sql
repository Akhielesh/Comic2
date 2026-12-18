-- Scheduled releases (PUB-5; docs/features/publishing-releases.md § Out on Friday). Written and tested
-- (server/sql/tests/comic_release_schedule.test.sql); applied to production on 2026-12-18 at the owner's request.
--
-- Apply with the Supabase MCP `apply_migration`, name `comic_release_schedule`, on the "Comic" project, AFTER
-- comic_publications.sql, comic_discovery.sql (and studio_original_collection.sql, which edits the same Discover function)
-- and comic_reader_library.sql: fx-public's and fx-library's versions of the functions and the view patched below. The
-- server finds the new column on its own (a probe, server/src/comic/publication/store.ts releaseColumnProbe) and only
-- then offers scheduling (caps.releaseScheduling): until this file is applied, nobody can schedule anything.
--
-- What it changes:
--   * comic_publications.release_at (timestamptz, null = not scheduled), at most 61 days after the row's last write
--     (updated_at: the server allows 60 days ahead of the write that sets it, a publish or a moved release alike).
--   * comic_public_payload: before release_at (the database's own clock), the TEASER only: `teaser: true`, the publication
--     (its card: cover, title, logline; the rating; the release time) and the issue's series pointer. Never the snapshot.
--   * comic_publication_track: nothing is counted before release_at.
--   * comic_discover_list: unreleased rows are in no sort, search or shelf (comic_discover_shelves calls it); a released
--     one is new from its release time (the 'new' sort, New this week, and its card's dates), not from the scheduling.
--   * comic_reader_private.listed: unreleased rows can't be resumed in the account Library.
-- The Library's own listing (projects rows, services/publicListing.ts) leaves them out through the server-mirrored
-- state.releaseAt instead; Coming soon is that rule's inverse. The share card RPC is unchanged: before release the card
-- itself (title, logline, cover, rating, time) is the teaser, public on purpose (owner decision 20).
--
-- comic_discover_list is matched in two known forms: the one comic_discovery.sql writes, and the one live on production
-- (where the slug list also re-checks the rating and unrated comics are listed). Both get the same two release checks.
--
-- Anchored replacements (the studio_original_collection.sql precedent): each function is read back with
-- pg_get_functiondef, the exact expressions this file expects are replaced, and the result is executed. Re-applying is a
-- no-op; a definition that is neither the expected one nor the patched one aborts the migration instead of guessing.
-- CREATE OR REPLACE keeps each function's owner, grants, SECURITY DEFINER and search_path. The view is replaced only
-- when it still equals the definition comic_reader_library.sql made (compared through pg_get_viewdef), for the same reason.

begin;

do $$
begin
  if to_regclass('public.comic_publications') is null then raise exception 'apply comic_publications.sql before comic_release_schedule.sql'; end if;
  if to_regprocedure('public.comic_discover_list(text,text,text,text,text,text,boolean,integer,text,text[])') is null then
    raise exception 'apply comic_discovery.sql before comic_release_schedule.sql';
  end if;
  if to_regclass('comic_reader_private.listed') is null then raise exception 'apply comic_reader_library.sql before comic_release_schedule.sql'; end if;
end $$;

-- ── The column ──────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.comic_publications add column if not exists release_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'comic_publications_release_window') then
    alter table public.comic_publications add constraint comic_publications_release_window
      check (release_at is null or release_at <= updated_at + interval '61 days');
  end if;
end $$;
create index if not exists comic_publications_release_idx on public.comic_publications (release_at) where release_at is not null;

-- ── The teaser (private helper; called only inside the SECURITY DEFINER payload function) ──────────────────────────
create schema if not exists comic_release_private;
revoke all on schema comic_release_private from public, anon, authenticated;

create or replace function comic_release_private.teaser(p_release timestamptz, p_payload jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
           when p_payload is not null and p_release is not null and p_release > now()
             then jsonb_strip_nulls(jsonb_build_object(
                    'teaser', true,
                    'publication', (p_payload -> 'publication')
                                   || jsonb_build_object('releaseAt', (extract(epoch from p_release) * 1000)::bigint),
                    'issueOf', p_payload #> '{doc,issueOf}'))
           else p_payload
         end
$$;
revoke all on function comic_release_private.teaser(timestamptz, jsonb) from public, anon, authenticated;

-- ── comic_public_payload: a teaser until release ─────────────────────────────────────────────────────────────────
do $$
declare
  f regprocedure := 'public.comic_public_payload(text)'::regprocedure;
  def text := pg_get_functiondef(f);
  prev_open text := $o$  select jsonb_build_object(
           'publication', jsonb_build_object($o$;
  next_open text := $n$  select comic_release_private.teaser(c.release_at, jsonb_build_object(
           'publication', jsonb_build_object($n$;
  prev_close text := $o$           'doc', c.snapshot)$o$;
  next_close text := $n$           'doc', c.snapshot))$n$;
begin
  if strpos(def, next_open) > 0 and strpos(def, next_close) > 0 then return; end if;
  if cardinality(string_to_array(def, prev_open)) <> 2 or cardinality(string_to_array(def, prev_close)) <> 2
     or strpos(def, 'comic_release_private') > 0 then
    raise exception 'Unexpected comic_public_payload definition: review it before scheduling releases';
  end if;
  execute replace(replace(def, prev_open, next_open), prev_close, next_close);
end $$;

-- ── comic_publication_track: nothing counts before release ───────────────────────────────────────────────────────
do $$
declare
  f regprocedure := 'public.comic_publication_track(text,text,text,text,text,text)'::regprocedure;
  def text := pg_get_functiondef(f);
  prev_where text := $o$where c.slug = p_slug and c.status = 'live' and coalesce(p.is_forced_private, false) = false;$o$;
  next_where text := $n$where c.slug = p_slug and c.status = 'live' and coalesce(p.is_forced_private, false) = false
     and (c.release_at is null or c.release_at <= now());$n$;
begin
  if strpos(def, next_where) > 0 then return; end if;
  if cardinality(string_to_array(def, prev_where)) <> 2 or strpos(def, 'release_at') > 0 then
    raise exception 'Unexpected comic_publication_track definition: review it before scheduling releases';
  end if;
  execute replace(def, prev_where, next_where);
end $$;

-- ── comic_discover_list: unreleased rows are listed nowhere (in the ranking and where the rows are built), and a
-- released one is "new" from its release, not from the day it was scheduled: the 'new' sort, the New this week shelf
-- (p_week) and the card's publishedAt / firstPublishedAt read greatest(<first published>, release_at). A comic
-- scheduled on the 1st for the 12th is new on the 12th (greatest() ignores a null release_at: nothing else moves). ──
do $$
declare
  f regprocedure := 'public.comic_discover_list(text,text,text,text,text,text,boolean,integer,text,text[])'::regprocedure;
  def text := pg_get_functiondef(f);
  prev_rank text := $o$       and (p_slugs is null or c.slug = any(p_slugs))$o$;
  next_rank text := $n$       and (c.release_at is null or c.release_at <= now())
       and (p_slugs is null or c.slug = any(p_slugs))$n$;
  prev_rows text := $o$     and c.safety ->> 'rating' in ('G', 'PG', 'PG-13'));$o$;
  next_rows text := $n$     and c.safety ->> 'rating' in ('G', 'PG', 'PG-13')
     and (c.release_at is null or c.release_at <= now()));$n$;
  -- The definition live on production since then: the slug list re-checks the rating, and an unrated comic is listed
  -- (its rows clause takes unrated too). The same two inserts go in the same places.
  live_rank text := $o$       and (p_slugs is null or (c.slug = any(p_slugs) and c.safety ->> 'rating' in ('G','PG','PG-13')))$o$;
  live_next_rank text := $n$       and (c.release_at is null or c.release_at <= now())
       and (p_slugs is null or (c.slug = any(p_slugs) and c.safety ->> 'rating' in ('G','PG','PG-13')))$n$;
  live_rows text := $o$     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G', 'PG', 'PG-13')));$o$;
  live_next_rows text := $n$     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G', 'PG', 'PG-13'))
     and (c.release_at is null or c.release_at <= now()));$n$;
  prev_new text := $o$when 'new' then (extract(epoch from coalesce(c.first_published_at, c.published_at, c.updated_at)) * 1000000)::bigint$o$;
  next_new text := $n$when 'new' then (extract(epoch from greatest(coalesce(c.first_published_at, c.published_at, c.updated_at), c.release_at)) * 1000000)::bigint$n$;
  prev_week text := $o$(p_sort = 'new' and coalesce(c.first_published_at, c.published_at, c.updated_at) >= now() - interval '7 days')$o$;
  next_week text := $n$(p_sort = 'new' and greatest(coalesce(c.first_published_at, c.published_at, c.updated_at), c.release_at) >= now() - interval '7 days')$n$;
  prev_pub text := $o$'publishedAt', (extract(epoch from coalesce(c.published_at, c.updated_at)) * 1000)::bigint,$o$;
  next_pub text := $n$'publishedAt', (extract(epoch from greatest(coalesce(c.published_at, c.updated_at), c.release_at)) * 1000)::bigint,$n$;
  prev_first text := $o$'firstPublishedAt', (extract(epoch from coalesce(c.first_published_at, c.published_at, c.updated_at)) * 1000)::bigint,$o$;
  next_first text := $n$'firstPublishedAt', (extract(epoch from greatest(coalesce(c.first_published_at, c.published_at, c.updated_at), c.release_at)) * 1000)::bigint,$n$;
begin
  -- Each of the two clauses is matched in whichever known form the function has; anything else still aborts below.
  if cardinality(string_to_array(def, live_rank)) = 2 or strpos(def, live_next_rank) > 0 then
    prev_rank := live_rank; next_rank := live_next_rank;
  end if;
  if cardinality(string_to_array(def, live_rows)) = 2 or strpos(def, live_next_rows) > 0 then
    prev_rows := live_rows; next_rows := live_next_rows;
  end if;
  if strpos(def, next_rank) > 0 and strpos(def, next_rows) > 0 and strpos(def, next_new) > 0 and strpos(def, next_week) > 0
     and strpos(def, next_pub) > 0 and strpos(def, next_first) > 0 then
    return;
  end if;
  if cardinality(string_to_array(def, prev_rank)) <> 2 or cardinality(string_to_array(def, prev_rows)) <> 2
     or cardinality(string_to_array(def, prev_new)) <> 2 or cardinality(string_to_array(def, prev_week)) <> 2
     or cardinality(string_to_array(def, prev_pub)) <> 2 or cardinality(string_to_array(def, prev_first)) <> 2
     or strpos(def, 'release_at') > 0 then
    raise exception 'Unexpected comic_discover_list definition: review it before scheduling releases';
  end if;
  execute replace(replace(replace(replace(replace(replace(def,
    prev_rank, next_rank), prev_rows, next_rows), prev_new, next_new), prev_week, next_week), prev_pub, next_pub), prev_first, next_first);
end $$;

-- ── comic_reader_private.listed: no account Library place before release ─────────────────────────────────────────
do $$
declare
  live text := pg_get_viewdef('comic_reader_private.listed'::regclass, true);
  stock text;
  patched text;
begin
  -- The two definitions this file knows, read back the way Postgres prints them (so whitespace never matters).
  create temporary view release_listed_stock as
  select c.id, c.user_id as author_id, c.slug,
         case when jsonb_typeof(c.snapshot -> 'pages') = 'array' then jsonb_array_length(c.snapshot -> 'pages') end as page_count
    from public.comic_publications c
    join public.projects p on p.id = c.project_id and p.user_id = c.user_id
   where c.status = 'live' and c.visibility = 'public' and c.slug ~ '^[A-Za-z0-9]{17}$'
     and p.is_public is true and not coalesce(p.is_forced_private, false)
     and p.state -> 'studioVersion' = '4'::jsonb and p.state ->> 'shareSlug' = c.slug
     and p.content_rating in ('G','PG','PG-13')
     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G','PG','PG-13'));
  create temporary view release_listed_patched as
  select c.id, c.user_id as author_id, c.slug,
         case when jsonb_typeof(c.snapshot -> 'pages') = 'array' then jsonb_array_length(c.snapshot -> 'pages') end as page_count
    from public.comic_publications c
    join public.projects p on p.id = c.project_id and p.user_id = c.user_id
   where c.status = 'live' and c.visibility = 'public' and c.slug ~ '^[A-Za-z0-9]{17}$'
     and p.is_public is true and not coalesce(p.is_forced_private, false)
     and p.state -> 'studioVersion' = '4'::jsonb and p.state ->> 'shareSlug' = c.slug
     and p.content_rating in ('G','PG','PG-13')
     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G','PG','PG-13'))
     and (c.release_at is null or c.release_at <= now());
  stock := pg_get_viewdef('release_listed_stock'::regclass, true);
  patched := pg_get_viewdef('release_listed_patched'::regclass, true);
  drop view release_listed_stock;
  drop view release_listed_patched;
  if live = patched then return; end if;
  if live <> stock then raise exception 'Unexpected comic_reader_private.listed definition: review it before scheduling releases'; end if;
  create or replace view comic_reader_private.listed as
  select c.id, c.user_id as author_id, c.slug,
         case when jsonb_typeof(c.snapshot -> 'pages') = 'array' then jsonb_array_length(c.snapshot -> 'pages') end as page_count
    from public.comic_publications c
    join public.projects p on p.id = c.project_id and p.user_id = c.user_id
   where c.status = 'live' and c.visibility = 'public' and c.slug ~ '^[A-Za-z0-9]{17}$'
     and p.is_public is true and not coalesce(p.is_forced_private, false)
     and p.state -> 'studioVersion' = '4'::jsonb and p.state ->> 'shareSlug' = c.slug
     and p.content_rating in ('G','PG','PG-13')
     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G','PG','PG-13'))
     and (c.release_at is null or c.release_at <= now());
end $$;
revoke all on comic_reader_private.listed from public, anon, authenticated, service_role;

commit;

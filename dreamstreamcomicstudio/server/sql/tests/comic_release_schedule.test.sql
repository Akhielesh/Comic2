-- comic_release_schedule.sql (PUB-5), on a throwaway Postgres with stand-ins for the tables it reads and the files it
-- patches under it (comic_publications.sql, comic_discovery.sql, comic_reader_library.sql). Synthetic data only.
--   * it applies twice (idempotent), and refuses a function or view body it does not expect;
--   * the column and its 61-day check;
--   * on both sides of release_at (the database clock): the payload is a teaser (card, rating, time, series pointer, no
--     snapshot) before and the full payload after; tracking counts nothing before and counts after; Discover and the
--     account Library list a comic only once it is out, and Discover's New dates it by its release; an unscheduled comic
--     is untouched;
--   * the helper is out of the clients' reach, and the RPCs keep their grants and SECURITY DEFINER.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text,
  state jsonb,
  is_public boolean default false,
  is_forced_private boolean default false,
  content_rating text,
  cover_image_url text,
  likes_count integer not null default 0,
  views_count integer not null default 0,
  updated_at timestamptz default now()
);
create table public.comic_docs (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  doc jsonb not null,
  rev integer not null default 0
);
create or replace function auth.role() returns text language sql stable as $$ select nullif(auth.jwt() ->> 'role', '') $$;
create schema if not exists storage;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz default now());

\ir ../comic_publications.sql
alter table public.profiles add column if not exists avatar_url text;
\ir ../comic_discovery.sql
\ir ../comic_reader_library.sql

-- A diverged body is refused (the file aborts and changes nothing): a copy of the payload function with one word changed.
do $$
declare d text := pg_get_functiondef('public.comic_public_payload(text)'::regprocedure);
begin
  execute replace(d, $o$'doc', c.snapshot)$o$, $n$'doc', c.snapshot || '{}'::jsonb)$n$);
end $$;
\set ON_ERROR_STOP off
\ir ../comic_release_schedule.sql
\set ON_ERROR_STOP on
rollback;
do $$ begin
  assert not exists (select 1 from information_schema.columns where table_name = 'comic_publications' and column_name = 'release_at'),
    'a refused apply leaves no column behind';
end $$;
-- Back to the stock body, then apply twice.
\ir ../comic_publications.sql
\ir ../comic_release_schedule.sql
\ir ../comic_release_schedule.sql

do $$ begin
  assert exists (select 1 from information_schema.columns where table_name = 'comic_publications' and column_name = 'release_at' and data_type = 'timestamp with time zone');
  assert exists (select 1 from pg_constraint where conname = 'comic_publications_release_window');
  assert (select count(*) from regexp_matches(pg_get_functiondef('public.comic_public_payload(text)'::regprocedure), 'comic_release_private\.teaser', 'g')) = 1;
  assert (select count(*) from regexp_matches(pg_get_functiondef('public.comic_publication_track(text,text,text,text,text,text)'::regprocedure), 'release_at', 'g')) = 2;
  assert (select count(*) from regexp_matches(pg_get_functiondef('public.comic_discover_list(text,text,text,text,text,text,boolean,integer,text,text[])'::regprocedure), 'release_at', 'g')) = 8;
  assert (select prosecdef from pg_proc where oid = 'public.comic_public_payload(text)'::regprocedure);
  assert (select prosecdef from pg_proc where oid = 'public.comic_publication_track(text,text,text,text,text,text)'::regprocedure);
  assert has_function_privilege('anon', 'public.comic_public_payload(text)', 'execute');
  assert has_function_privilege('anon', 'public.comic_publication_track(text,text,text,text,text,text)', 'execute');
  assert not has_function_privilege('anon', 'comic_release_private.teaser(timestamptz,jsonb)', 'execute');
  assert not has_function_privilege('authenticated', 'comic_release_private.teaser(timestamptz,jsonb)', 'execute');
  assert not has_schema_privilege('anon', 'comic_release_private', 'usage');
  assert not has_table_privilege('authenticated', 'comic_reader_private.listed', 'select');
end $$;

-- ── Fixtures: three public comics, one out yesterday, one out in two days, one never scheduled ───────────────────
insert into auth.users (id) values ('00000000-0000-4000-8000-00000000000a');
create function pg_temp.mk(p_slug text, p_title text, p_published timestamptz, p_release timestamptz) returns uuid language plpgsql as $$
declare
  v_project uuid := gen_random_uuid();
  v_key text := 'K' || left(md5(p_slug), 21);
  v_pub uuid;
begin
  insert into public.projects (id, user_id, name, state, is_public, content_rating)
  values (v_project, '00000000-0000-4000-8000-00000000000a', p_title,
          jsonb_build_object('studioVersion', 4, 'shareSlug', p_slug), true, 'PG');
  insert into public.comic_publications (project_id, user_id, status, visibility, slug, asset_key, languages,
                                         snapshot, card, safety, first_published_at, published_at, release_at)
  values (v_project, '00000000-0000-4000-8000-00000000000a', 'live', 'public', p_slug, v_key, '{en}',
          jsonb_build_object('format', jsonb_build_object('kind', 'comic'),
                             'cover', jsonb_build_object('render', jsonb_build_object('status', 'ready', 'asset',
                                        jsonb_build_object('path', 'pub/' || v_key || '/cover-0123456789ab.webp'))),
                             'pages', jsonb_build_array(jsonb_build_object('n', 1), jsonb_build_object('n', 2)),
                             'issueOf', jsonb_build_object('slug', 'SeriesPage0000001', 'title', 'Moon Pirates', 'n', 3, 'count', 3)),
          jsonb_build_object('v', 1, 'title', p_title, 'description', 'About ' || p_title, 'kindLabel', 'Comic',
                             'pageCount', 2, 'aspect', '2:3', 'og', '{}'::jsonb, 'i18n', '{}'::jsonb),
          '{"rating":"PG"}', p_published, p_published, p_release)
  returning id into v_pub;
  return v_pub;
end $$;
select pg_temp.mk('OutYesterday00001', 'Out Yesterday', now() - interval '3 days', now() - interval '1 day');
select pg_temp.mk('OutOnFriday000001', 'Out On Friday', now() - interval '1 hour', now() + interval '2 days');
select pg_temp.mk('NeverScheduled001', 'Never Scheduled', now() - interval '1 day', null);
-- Scheduled ten days ago, out an hour ago: new from its release, not from the day it was scheduled.
select pg_temp.mk('LateRelease000001', 'Late Release', now() - interval '10 days', now() - interval '1 hour');

-- The 61-day window is enforced by the database too, from the write that sets it (a release moved long after the first
-- publish is measured from the move, as the server measures it).
do $$ begin
  begin
    update public.comic_publications set release_at = updated_at + interval '62 days' where slug = 'OutOnFriday000001';
    assert false, 'a release past 61 days must be refused';
  exception when check_violation then null;
  end;
  update public.comic_publications set published_at = now() - interval '40 days', updated_at = now(), release_at = now() + interval '55 days' where slug = 'NeverScheduled001';
  update public.comic_publications set release_at = null where slug = 'NeverScheduled001';
end $$;

-- ── The payload, on both sides of release_at ─────────────────────────────────────────────────────────────────────
set role anon;
do $$
declare t jsonb := public.comic_public_payload('OutOnFriday000001');
        out jsonb := public.comic_public_payload('OutYesterday00001');
        plain jsonb := public.comic_public_payload('NeverScheduled001');
begin
  -- Before release: the teaser only.
  assert t ->> 'teaser' = 'true', 'an unreleased comic answers a teaser';
  assert not (t ? 'doc'), 'a teaser never carries the snapshot';
  assert t #>> '{publication,card,title}' = 'Out On Friday';
  assert t #>> '{publication,rating}' = 'PG';
  assert (t #>> '{publication,releaseAt}')::bigint > (extract(epoch from now()) * 1000)::bigint;
  assert t #>> '{issueOf,slug}' = 'SeriesPage0000001', 'the series pointer rides with the teaser';
  -- After release, and never scheduled: the full payload, unchanged.
  assert not (out ? 'teaser') and out #> '{doc,pages}' is not null and jsonb_array_length(out #> '{doc,pages}') = 2;
  assert not (plain ? 'teaser') and plain ? 'doc' and plain #>> '{publication,card,title}' = 'Never Scheduled';
  assert not (plain -> 'publication' ? 'releaseAt');
end $$;
reset role;

-- ── Tracking counts nothing before release ───────────────────────────────────────────────────────────────────────
insert into public.comic_publication_config (key, value) values ('view_salt', repeat('s', 40));
create function pg_temp.track(p_slug text) returns void language plpgsql as $$
declare viewer text := md5('reader one');
begin
  perform public.comic_publication_track(p_slug, 'view', viewer, 'direct', 'en',
    encode(extensions.hmac(p_slug || ':' || viewer || ':' || to_char(current_date, 'YYYY-MM-DD'), repeat('s', 40), 'sha256'), 'hex'));
end $$;
select pg_temp.track('OutOnFriday000001');
select pg_temp.track('OutYesterday00001');
select pg_temp.track('NeverScheduled001');
do $$ begin
  assert not exists (select 1 from public.comic_publication_stats s join public.comic_publications c on c.id = s.publication_id where c.slug = 'OutOnFriday000001'),
    'nothing is counted before release';
  assert (select views from public.comic_publication_stats s join public.comic_publications c on c.id = s.publication_id where c.slug = 'OutYesterday00001') = 1;
  assert (select views from public.comic_publication_stats s join public.comic_publications c on c.id = s.publication_id where c.slug = 'NeverScheduled001') = 1;
end $$;

-- ── Discover and the account Library leave it out until it is out ────────────────────────────────────────────────
set role anon;
do $$
declare listed jsonb := public.comic_discover_list(p_sort => 'new', p_limit => 24);
        slugs text[] := array(select x ->> 'slug' from jsonb_array_elements(listed -> 'items') x);
        shelves jsonb := public.comic_discover_shelves();
        searched jsonb := public.comic_discover_list(p_q => 'Friday');
        direct jsonb := public.comic_discover_list(p_slugs => array['OutOnFriday000001', 'OutYesterday00001']);
begin
  assert 'OutYesterday00001' = any(slugs) and 'NeverScheduled001' = any(slugs);
  assert not ('OutOnFriday000001' = any(slugs)), 'an unreleased comic is in no Discover list';
  assert jsonb_array_length(searched -> 'items') = 0, 'nor in a search';
  assert not (shelves::text like '%OutOnFriday000001%'), 'nor on a shelf';
  assert jsonb_array_length(direct -> 'items') = 1 and direct #>> '{items,0,slug}' = 'OutYesterday00001';
end $$;
reset role;
do $$ begin
  assert exists (select 1 from comic_reader_private.listed where slug = 'OutYesterday00001');
  assert exists (select 1 from comic_reader_private.listed where slug = 'NeverScheduled001');
  assert not exists (select 1 from comic_reader_private.listed where slug = 'OutOnFriday000001'), 'no Library place before release';
end $$;

-- ── New from its release: the 'new' sort, the New this week shelf and the card's dates read the release time ──────
set role anon;
do $$
declare week jsonb := public.comic_discover_list(p_sort => 'new', p_week => true, p_limit => 24);
        item jsonb;
begin
  select x into item from jsonb_array_elements(week -> 'items') x where x ->> 'slug' = 'LateRelease000001';
  assert item is not null, 'a comic scheduled long before it came out is in New this week';
  assert week #>> '{items,0,slug}' = 'LateRelease000001', 'and it sorts by its release, newest first';
  assert (item ->> 'firstPublishedAt')::bigint >= (extract(epoch from now() - interval '2 hours') * 1000)::bigint, 'its card is dated by its release';
  assert (item ->> 'publishedAt')::bigint >= (extract(epoch from now() - interval '2 hours') * 1000)::bigint;
  -- Never scheduled: dated as before.
  select x into item from jsonb_array_elements(week -> 'items') x where x ->> 'slug' = 'NeverScheduled001';
  assert (item ->> 'firstPublishedAt')::bigint <= (extract(epoch from now() - interval '23 hours') * 1000)::bigint, 'an unscheduled comic keeps its own date';
end $$;
reset role;

-- ── The other side of the same release: once its time has passed, everything is full ─────────────────────────────
update public.comic_publications set published_at = now() - interval '2 days', release_at = now() - interval '1 minute' where slug = 'OutOnFriday000001';
select pg_temp.track('OutOnFriday000001');
set role anon;
do $$
declare p jsonb := public.comic_public_payload('OutOnFriday000001');
        listed jsonb := public.comic_discover_list(p_sort => 'new');
begin
  assert not (p ? 'teaser') and jsonb_array_length(p #> '{doc,pages}') = 2, 'after release the payload is the comic';
  assert exists (select 1 from jsonb_array_elements(listed -> 'items') x where x ->> 'slug' = 'OutOnFriday000001');
end $$;
reset role;
do $$ begin
  assert (select views from public.comic_publication_stats s join public.comic_publications c on c.id = s.publication_id where c.slug = 'OutOnFriday000001') = 1;
  assert exists (select 1 from comic_reader_private.listed where slug = 'OutOnFriday000001');
end $$;

-- A diverged view is refused too (the stock file put back, then one clause changed by hand).
\set ON_ERROR_STOP off
begin;
create or replace view comic_reader_private.listed as
select c.id, c.user_id as author_id, c.slug, 1 as page_count from public.comic_publications c where c.status = 'live';
\ir ../comic_release_schedule.sql
\set ON_ERROR_STOP on
rollback;
do $$ begin
  assert strpos(pg_get_viewdef('comic_reader_private.listed'::regclass, true), 'release_at') > 0, 'the patched view survives a refused re-apply';
end $$;

-- The Discover function as it is live on production: the slug list re-checks the rating and unrated comics are listed.
-- The stock file is put back, turned into that form, and the release file patches it the same way (twice: a no-op).
\ir ../comic_discovery.sql
do $$
declare d text := pg_get_functiondef('public.comic_discover_list(text,text,text,text,text,text,boolean,integer,text,text[])'::regprocedure);
begin
  assert strpos(d, 'release_at') = 0, 'the stock Discover function is back';
  d := replace(d, $o$       and (p_slugs is null or c.slug = any(p_slugs))$o$,
                  $n$       and (p_slugs is null or (c.slug = any(p_slugs) and c.safety ->> 'rating' in ('G','PG','PG-13')))$n$);
  d := replace(d, $o$     and c.safety ->> 'rating' in ('G', 'PG', 'PG-13'));$o$,
                  $n$     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G', 'PG', 'PG-13')));$n$);
  assert strpos(d, $o$(c.slug = any(p_slugs) and c.safety$o$) > 0 and strpos(d, $o$     and (c.safety ->> 'rating' is null or$o$) > 0,
    'the stand-in now has the live form';
  execute d;
end $$;
\ir ../comic_release_schedule.sql
\ir ../comic_release_schedule.sql
do $$
declare d text := pg_get_functiondef('public.comic_discover_list(text,text,text,text,text,text,boolean,integer,text,text[])'::regprocedure);
begin
  assert (select count(*) from regexp_matches(d, 'release_at', 'g')) = 8, 'the live form gets every release check, once';
  assert strpos(d, $n$       and (c.release_at is null or c.release_at <= now())
       and (p_slugs is null or (c.slug = any(p_slugs) and c.safety ->> 'rating' in ('G','PG','PG-13')))$n$) > 0;
  assert strpos(d, $n$     and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G', 'PG', 'PG-13'))
     and (c.release_at is null or c.release_at <= now()));$n$) > 0;
end $$;
-- And it behaves: a comic scheduled for tomorrow leaves every Discover list, the slug list included, until it is out.
update public.comic_publications set release_at = now() + interval '1 day', updated_at = now() where slug = 'NeverScheduled001';
do $$
declare listed jsonb := public.comic_discover_list(p_sort => 'new', p_limit => 24);
        direct jsonb := public.comic_discover_list(p_slugs => array['NeverScheduled001', 'OutYesterday00001']);
begin
  assert not exists (select 1 from jsonb_array_elements(listed -> 'items') x where x ->> 'slug' = 'NeverScheduled001'),
    'an unreleased comic is in no Discover list on the live form';
  assert exists (select 1 from jsonb_array_elements(listed -> 'items') x where x ->> 'slug' = 'OutYesterday00001');
  assert jsonb_array_length(direct -> 'items') = 1 and direct #>> '{items,0,slug}' = 'OutYesterday00001';
end $$;

\echo COMIC_RELEASE_SCHEDULE_OK

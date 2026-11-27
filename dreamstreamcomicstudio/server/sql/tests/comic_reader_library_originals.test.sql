-- Continue reading for the Studio Originals (comic_reader_library_originals.sql) on the real reader-library schema:
-- a member with sync on saves and gets a place in a live edition like a member publication's, under one cap, one
-- revision counter and one consent epoch; a withdrawn edition is never saved or listed and loses its places; nothing
-- new is granted to any client role; re-applying comic_reader_library.sql alone keeps all of it.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create table public.projects (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade,
  name text, state jsonb, is_public boolean default false, is_forced_private boolean default false,
  content_rating text, cover_image_url text, updated_at timestamptz default now()
);
create table public.comic_docs (project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, doc jsonb not null, rev integer default 0);
create or replace function auth.role() returns text language sql stable as $$ select nullif(auth.jwt() ->> 'role','') $$;
create schema if not exists storage;
create table storage.objects (id uuid primary key default gen_random_uuid(),bucket_id text,name text,created_at timestamptz default now());
\ir ../comic_publications.sql
\ir ../comic_reader_library.sql
\ir ../studio_original_editions.sql
\ir ../comic_reader_library_originals.sql
\ir ../comic_reader_library_originals.sql

insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
create function pg_temp.member(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.slug(n int) returns text language sql immutable as $$ select 'Book' || lpad(n::text,13,'0') $$;
create function pg_temp.book(n int, author_id uuid) returns void language plpgsql as $$
declare proj uuid;
begin
  insert into public.projects(user_id,name,state,is_public,content_rating) values(author_id,'Fixture',jsonb_build_object('studioVersion',4,'shareSlug',pg_temp.slug(n)),true,'PG') returning id into proj;
  insert into public.comic_publications(project_id,user_id,slug,asset_key,visibility,snapshot,safety) values(proj,author_id,pg_temp.slug(n),'K' || lpad(n::text,21,'0'),'public',jsonb_build_object('pages',jsonb_build_array('one','two','three','four')),'{"rating":"PG"}');
end $$;
select pg_temp.book(i,pg_temp.member(2)) from generate_series(1,30) i;
-- Three editions: two live (15 frozen pages), one withdrawn.
create function pg_temp.edition(k text, s text, key text, st text) returns void language sql as $$
  insert into public.studio_original_editions(book_key,slug,source_digest,asset_key,status,checked_digest,gate_hash,checked_at,
    moderation_status,rating,snapshot,card,cover_path,published_at)
  values (k,s,repeat('a',64),key,st,repeat('a',64),repeat('a',24),now(),'cleared','G',
    jsonb_build_object('pages',(select jsonb_agg(i) from generate_series(1,15) i)),'{"title":"Fixture","pageCount":15}',
    'pub/' || key || '/cover.webp',now())
$$;
select pg_temp.edition('orchard','DSOriginalTree001','OrchardFixtureKey00001','live');
select pg_temp.edition('fox','DSOriginalFox0001','FoxFixtureKey000000001','live');
select pg_temp.edition('tide','DSOriginalTide001','TideFixtureKey00000001','withdrawn');

-- Nothing new reaches a client role; the RPC is still the only way in.
do $$ declare r text; t text; begin
  foreach r in array array['authenticated','anon','service_role'] loop
    foreach t in array array['comic_reader_private.original_positions','comic_reader_private.listed_originals','comic_reader_private.positions','comic_reader_private.listed'] loop
      assert not has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'), format('%s on %s',r,t);
    end loop;
    assert not has_function_privilege(r,'comic_reader_private.forget_original()','EXECUTE');
    assert not has_function_privilege(r,'comic_reader_private.expire_positions()','EXECUTE');
  end loop;
  assert has_function_privilege('authenticated','public.comic_reader_library(uuid,text,uuid,text,integer,integer,integer)','execute');
  assert not has_function_privilege('anon','public.comic_reader_library(uuid,text,uuid,text,integer,integer,integer)','execute');
  assert (select relrowsecurity from pg_class where oid='comic_reader_private.original_positions'::regclass);
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='comic_reader_private.library(uuid,text,uuid,text,integer,integer,integer)'::regprocedure);
  assert not exists(select 1 from information_schema.columns where table_schema='comic_reader_private' and table_name='original_positions' and column_name in ('slug','url','title','asset_key'));
  -- The member view keeps its shape, so re-applying comic_reader_library.sql still works.
  assert (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
           where table_schema='comic_reader_private' and table_name='listed') = array['id','author_id','slug','page_count'];
end $$;

set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ declare me uuid=pg_temp.member(1); e uuid; result jsonb; rev int; n int; reads jsonb; begin
  -- Before consent nothing is saved, an Original included.
  assert public.comic_reader_library(me,'save',null,'DSOriginalTree001',6,15,0)='{"saved":false}'::jsonb;
  e=(public.comic_reader_library(me,'enable')->>'epoch')::uuid;
  result=public.comic_reader_library(me,'save',e,'DSOriginalTree001',6,15,0); rev=(result->>'revision')::int;
  assert result->>'saved'='true' and rev=1, result::text;
  reads=public.comic_reader_library(me)->'reads';
  assert jsonb_array_length(reads)=1 and (reads->0)-'at'=jsonb_build_object('slug','DSOriginalTree001','page',6,'lastPage',15,'revision',1), reads::text;
  -- The same checks as a member publication: frozen page count, per-book revision, a repeated page answers its revision.
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',6,14,rev)='{"saved":false}'::jsonb;
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',7,15,0)='{"saved":false}'::jsonb;
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',6,15,rev)=result;
  assert public.comic_reader_library(me,'save',gen_random_uuid(),'DSOriginalTree001',7,15,rev)='{"saved":false}'::jsonb;
  -- A withdrawn edition and an unknown editorial slug are never saved.
  assert public.comic_reader_library(me,'save',e,'DSOriginalTide001',2,15,0)='{"saved":false}'::jsonb;
  assert public.comic_reader_library(me,'save',e,'DSOriginalNope001',2,15,0)='{"saved":false}'::jsonb;
  -- One revision counter for both kinds of book; get lists both, newest first.
  result=public.comic_reader_library(me,'save',e,pg_temp.slug(1),2,4,0);
  assert result->>'saved'='true' and (result->>'revision')::int=2, result::text;
  result=public.comic_reader_library(me,'save',e,'DSOriginalTree001',9,15,rev);
  assert result='{"saved":true,"revision":3}'::jsonb, result::text;
  reads=public.comic_reader_library(me)->'reads';
  assert jsonb_array_length(reads)=2 and reads->0->>'slug'='DSOriginalTree001' and reads->0->>'page'='9' and reads->1->>'slug'=pg_temp.slug(1), reads::text;
  -- Clear removes both kinds and rotates the epoch.
  e=(public.comic_reader_library(me,'clear',e)->>'epoch')::uuid;
  assert public.comic_reader_library(me)->'reads'='[]'::jsonb;
  -- One cap of 24 across both: the Original saved first is the one evicted.
  assert public.comic_reader_library(me,'save',e,'DSOriginalFox0001',3,15,0)->>'saved'='true';
  for n in 1..24 loop assert public.comic_reader_library(me,'save',e,pg_temp.slug(n),2,4,0)->>'saved'='true'; end loop;
  reads=public.comic_reader_library(me)->'reads';
  assert jsonb_array_length(reads)=24 and not exists(select 1 from jsonb_array_elements(reads) x where x->>'slug'='DSOriginalFox0001'), reads::text;
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',4,15,0)->>'saved'='true';
  reads=public.comic_reader_library(me)->'reads';
  assert jsonb_array_length(reads)=24 and reads->0->>'slug'='DSOriginalTree001'
     and not exists(select 1 from jsonb_array_elements(reads) x where x->>'slug'=pg_temp.slug(1)), reads::text;
  -- Disable deletes every place and withdraws consent.
  result=public.comic_reader_library(me,'disable',e);
  assert result->>'enabled'='false' and result->'reads'='[]'::jsonb;
  e=(public.comic_reader_library(me,'enable',(result->>'epoch')::uuid)->>'epoch')::uuid;
  assert public.comic_reader_library(me)->'reads'='[]'::jsonb;
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',5,15,0)->>'saved'='true';
  assert public.comic_reader_library(me,'save',e,'DSOriginalFox0001',5,15,0)->>'saved'='true';
end $$;
reset role;
select set_config('request.jwt.claims','{}',false);

do $$ begin
  assert (select count(*) from comic_reader_private.original_positions where owner_id=pg_temp.member(1))=2;
  assert (select count(*) from comic_reader_private.positions where owner_id=pg_temp.member(1))=0;
end $$;
-- A routine edit of a live edition keeps its places; withdrawing it purges them, and relisting never revives them.
update public.studio_original_editions set card=card || '{"title":"Fixture, revised"}' where book_key='orchard';
do $$ begin assert exists(select 1 from comic_reader_private.original_positions where book_key='orchard'); end $$;
update public.studio_original_editions set status='withdrawn' where book_key='orchard';
update public.studio_original_editions set status='live' where book_key='orchard';
do $$ begin assert not exists(select 1 from comic_reader_private.original_positions where book_key='orchard'); end $$;
-- A new asset key is a new edition: its old places go too.
update public.studio_original_editions set asset_key='FoxFixtureKey000000002', cover_path='pub/FoxFixtureKey000000002/cover.webp' where book_key='fox';
do $$ begin assert not exists(select 1 from comic_reader_private.original_positions); end $$;

set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ declare me uuid=pg_temp.member(1); e uuid=(public.comic_reader_library(pg_temp.member(1))->>'epoch')::uuid; begin
  assert public.comic_reader_library(me)->'reads'='[]'::jsonb;
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',2,15,0)->>'saved'='true';
end $$;
reset role;
select set_config('request.jwt.claims','{}',false);
-- Thirty days on, the place is neither listed nor kept.
update comic_reader_private.original_positions set updated_at=now()-interval '31 days';
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ begin assert public.comic_reader_library(pg_temp.member(1))->'reads'='[]'::jsonb; end $$;
reset role;
select set_config('request.jwt.claims','{}',false);
select comic_reader_private.expire_positions();
do $$ begin assert not exists(select 1 from comic_reader_private.original_positions); end $$;

-- Re-applying comic_reader_library.sql on its own keeps the Originals working: it holds the one library() and
-- expire_positions(), which cover original_positions whenever the table exists. Save, list, clear and expiry all still
-- reach an Original's place.
\ir ../comic_reader_library.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ declare me uuid=pg_temp.member(1); e uuid=(public.comic_reader_library(pg_temp.member(1))->>'epoch')::uuid; begin
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',3,15,0)->>'saved'='true';
  assert public.comic_reader_library(me)->'reads'->0->>'slug'='DSOriginalTree001';
  e=(public.comic_reader_library(me,'clear',e)->>'epoch')::uuid;
  assert public.comic_reader_library(me)->'reads'='[]'::jsonb;
  assert public.comic_reader_library(me,'save',e,'DSOriginalFox0001',4,15,0)->>'saved'='true';
end $$;
reset role;
select set_config('request.jwt.claims','{}',false);
do $$ begin
  assert (select count(*) from comic_reader_private.original_positions)=1;
  assert not exists(select 1 from comic_reader_private.original_positions where book_key='orchard');
end $$;
update comic_reader_private.original_positions set updated_at=now()-interval '31 days';
select comic_reader_private.expire_positions();
do $$ begin assert not exists(select 1 from comic_reader_private.original_positions); end $$;
-- And this file again on top changes nothing.
\ir ../comic_reader_library_originals.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ declare me uuid=pg_temp.member(1); e uuid=(public.comic_reader_library(pg_temp.member(1))->>'epoch')::uuid; begin
  assert public.comic_reader_library(me,'save',e,'DSOriginalTree001',5,15,0)->>'saved'='true';
  assert public.comic_reader_library(me)->'reads'->0->>'page'='5';
end $$;
reset role;
\echo COMIC_READER_LIBRARY_ORIGINALS_OK

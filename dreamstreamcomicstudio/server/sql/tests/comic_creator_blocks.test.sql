-- Block this creator (comic_creator_blocks.sql) on the real publication, reader library, notification and account deletion
-- schemas. Invented people and comics only.
--   * the file applies twice;
--   * the table is closed to every client role, and the functions are for signed-in people only, always as themselves;
--   * a block starts from a public comic, never from one's own, an unlisted, withdrawn, held or later one, a Studio Original or a
--     slug nobody has; every refusal is the same one;
--   * no answer holds an account or a name, and `slugs` are the comics public at that moment;
--   * a second block changes nothing, only the person's own blocks can be taken back;
--   * no like notification between the two in either direction, every other one as before, and again after an unblock;
--   * the notifications table answers an insert the same with and without a block, whoever asks;
--   * deleting an account removes the blocks it made and those made of it.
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
\ir ../social_foundation.sql
alter table public.profiles add column if not exists avatar_url text;
\ir ../comic_publications.sql
\ir ../comic_discovery.sql
\ir ../comic_reader_library.sql
\ir ../comic_release_schedule.sql
\ir ../studio_original_editions.sql
\ir ../account_deletion.sql
\ir ../comic_creator_blocks.sql
\ir ../comic_creator_blocks.sql

create function pg_temp.member(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.slug(n int) returns text language sql immutable as $$ select 'Book' || lpad(n::text,13,'0') $$;
-- Ada (1) reads. Ben (2) and Cy (3) make comics. Dee (4) reads too.
insert into auth.users(id, email) select pg_temp.member(n), 'member' || n || '@example.test' from generate_series(1,4) n;
insert into public.profiles(id, username) values
  (pg_temp.member(1),'ada-reads'),(pg_temp.member(2),'ben-draws'),(pg_temp.member(3),'cy-draws'),(pg_temp.member(4),'dee-reads');
create function pg_temp.book(n int, author int, title text) returns void language plpgsql as $$
declare proj uuid;
begin
  insert into public.projects(user_id,name,state,is_public,content_rating) values(pg_temp.member(author),'Working title ' || n,jsonb_build_object('studioVersion',4,'shareSlug',pg_temp.slug(n)),true,'PG') returning id into proj;
  insert into public.comic_publications(project_id,user_id,slug,asset_key,visibility,snapshot,safety,card)
    values(proj,pg_temp.member(author),pg_temp.slug(n),'K' || lpad(n::text,21,'0'),'public','{"pages":["one","two"]}','{"rating":"PG"}',case when title is null then '{}'::jsonb else jsonb_build_object('title',title,'creator','ben-draws') end);
end $$;
select pg_temp.book(1,2,'The Spice Run');
select pg_temp.book(2,2,'Harbor Lights');
select pg_temp.book(3,2,'Only by link');
select pg_temp.book(4,2,'Taken back');
select pg_temp.book(5,2,'On hold');
select pg_temp.book(6,2,'Above the ceiling');
select pg_temp.book(7,3,'Night Tram');
select pg_temp.book(8,1,null);
select pg_temp.book(9,2,'Out on Friday');
update public.comic_publications set visibility='unlisted' where slug=pg_temp.slug(3);
update public.projects set is_public=false where state->>'shareSlug'=pg_temp.slug(3);
update public.comic_publications set status='unpublished' where slug=pg_temp.slug(4);
update public.projects set is_forced_private=true where state->>'shareSlug'=pg_temp.slug(5);
update public.comic_publications set safety='{"rating":"R"}' where slug=pg_temp.slug(6);
-- An older publication without a rating: Discover lists it, so a block covers it.
update public.comic_publications set safety='{}' where slug=pg_temp.slug(2);
update public.projects set content_rating=null where state->>'shareSlug'=pg_temp.slug(2);
update public.comic_publications set release_at=now()+interval '3 days' where slug=pg_temp.slug(9);
insert into public.studio_original_editions(book_key,slug,source_digest,asset_key,status,checked_digest,gate_hash,checked_at,moderation_status,rating,snapshot,card,cover_path,published_at)
  values ('orchard','DSOriginalTree001',repeat('a',64),'OrchardFixtureKey00001','live',repeat('a',64),repeat('a',24),now(),'cleared','G',
    jsonb_build_object('pages',(select jsonb_agg(i) from generate_series(1,15) i)),'{"title":"Fixture","pageCount":15}','pub/OrchardFixtureKey00001/cover.webp',now());

-- Who may do what.
do $$ declare r text; f text; begin
  assert (select relrowsecurity from pg_class where oid='public.comic_creator_blocks'::regclass), 'row level security is on';
  assert not exists(select 1 from pg_policies where tablename='comic_creator_blocks'), 'and there is no policy';
  foreach r in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(r,'comic_reader_private.public_comics','SELECT'), format('%s reads the view',r);
    assert not has_table_privilege(r,'public.comic_creator_blocks','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), format('%s holds something on the table',r);
    assert not has_function_privilege(r,'public.comic_blocked_like_notification()','EXECUTE'), format('%s can run the trigger function',r);
  end loop;
  foreach f in array array['public.comic_blocked_creators()','public.comic_block_creator(text)','public.comic_unblock_creator(uuid)'] loop
    assert has_function_privilege('authenticated',f,'EXECUTE'), f;
    assert not has_function_privilege('anon',f,'EXECUTE') and not has_function_privilege('service_role',f,'EXECUTE'), f;
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f::regprocedure), f;
  end loop;
  -- One of each, so none that takes an account.
  assert (select count(*) from pg_proc where proname in ('comic_blocked_creators','comic_block_creator','comic_unblock_creator'))=3;
end $$;

-- Signed out: refused with the database's own code, which is how the app tells "not signed in" from "not there".
set role anon;
select set_config('request.jwt.claims','{"role":"anon"}',false);
do $$ begin
  begin perform public.comic_blocked_creators(); assert false; exception when insufficient_privilege then null; end;
  begin perform public.comic_block_creator('Book0000000000001'); assert false; exception when insufficient_privilege then null; end;
  begin perform public.comic_unblock_creator(gen_random_uuid()); assert false; exception when insufficient_privilege then null; end;
end $$;
reset role;

create temp table seen(what text primary key, answer jsonb);
grant all on seen to authenticated;
set role authenticated;
-- A session without a person is nobody's.
select set_config('request.jwt.claims','{"role":"authenticated"}',false);
do $$ begin
  begin perform public.comic_blocked_creators(); assert false; exception when insufficient_privilege then null; end;
  begin perform public.comic_block_creator(pg_temp.slug(1)); assert false; exception when insufficient_privilege then null; end;
  begin perform public.comic_unblock_creator(gen_random_uuid()); assert false; exception when insufficient_privilege then null; end;
end $$;

-- Ada.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ declare s text; said text; first jsonb; again jsonb; cy jsonb; mine jsonb; begin
  begin perform 1 from public.comic_creator_blocks; assert false; exception when insufficient_privilege then null; end;
  begin perform 1 from comic_reader_private.public_comics; assert false; exception when insufficient_privilege then null; end;
  begin insert into public.comic_creator_blocks(blocker_id,blocked_id,title,slug) values(pg_temp.member(1),pg_temp.member(2),'x',pg_temp.slug(1)); assert false; exception when insufficient_privilege then null; end;
  assert public.comic_blocked_creators()='[]'::jsonb, 'nobody is blocked yet';

  -- Only by link, taken back, on hold, above the ceiling, not out yet, her own, a Studio Original, nobody's, no slug: one refusal for all.
  foreach s in array array[pg_temp.slug(3),pg_temp.slug(4),pg_temp.slug(5),pg_temp.slug(6),pg_temp.slug(9),pg_temp.slug(8),'DSOriginalTree001',pg_temp.slug(999),'','not a slug',null] loop
    begin
      perform public.comic_block_creator(s);
      assert false, format('%s can be blocked from',s);
    exception when invalid_parameter_value then
      said := coalesce(said, sqlerrm);
      assert said=sqlerrm, format('%s is refused in other words',s);
    end;
  end loop;
  assert public.comic_blocked_creators()='[]'::jsonb;

  first=public.comic_block_creator(pg_temp.slug(1));
  assert (select array_agg(k order by k) from jsonb_object_keys(first) k)=array['id','slugs','title'], first::text;
  assert first->>'title'='The Spice Run' and first->'slugs'=jsonb_build_array(pg_temp.slug(1),pg_temp.slug(2)), first::text;
  assert first::text !~ '00000000-0000-4000-8000' and first::text !~ 'ben-draws|example\.test|Working title|Only by link|Taken back|Out on Friday|Above the ceiling', 'the answer names nobody';
  -- From another of his comics: the same block, known by the comic it was made from.
  again=public.comic_block_creator(pg_temp.slug(2));
  assert again=first, again::text;
  assert public.comic_blocked_creators()=jsonb_build_array(first);

  cy=public.comic_block_creator(pg_temp.slug(7));
  assert cy->>'title'='Night Tram' and cy->'slugs'=jsonb_build_array(pg_temp.slug(7)), cy::text;
  mine=public.comic_blocked_creators();
  assert jsonb_array_length(mine)=2 and mine @> jsonb_build_array(first,cy), mine::text;
  assert mine::text !~ '00000000-0000-4000-8000' and mine::text !~ 'ben-draws|cy-draws', 'the list names nobody';
  insert into seen values('ben',first),('cy',cy);
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.comic_creator_blocks)=2;
  assert exists(select 1 from public.comic_creator_blocks where blocker_id=pg_temp.member(1) and blocked_id=pg_temp.member(2) and title='The Spice Run' and slug=pg_temp.slug(1));
  begin insert into public.comic_creator_blocks(blocker_id,blocked_id,title,slug) values(pg_temp.member(4),pg_temp.member(4),'x',pg_temp.slug(1)); assert false; exception when check_violation then null; end;
end $$;

-- `slugs` follow what is public: a comic on hold leaves them, one listed again or out now joins, and the block stays without any.
update public.projects set is_forced_private=true where state->>'shareSlug'=pg_temp.slug(1);
update public.projects set is_forced_private=false where state->>'shareSlug'=pg_temp.slug(5);
update public.comic_publications set status='live' where slug=pg_temp.slug(5);
update public.comic_publications set release_at=now()-interval '1 minute' where slug=pg_temp.slug(9);
update public.comic_publications set status='unpublished' where slug=pg_temp.slug(7);
set role authenticated;
do $$ declare mine jsonb=public.comic_blocked_creators(); begin
  assert (select x->'slugs' from jsonb_array_elements(mine) x where x->>'title'='The Spice Run')=jsonb_build_array(pg_temp.slug(2),pg_temp.slug(5),pg_temp.slug(9)), mine::text;
  assert (select x->'slugs' from jsonb_array_elements(mine) x where x->>'title'='Night Tram')='[]'::jsonb, mine::text;
end $$;

-- Ben sees nothing of it and cannot take it back.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',false);
do $$ begin
  assert public.comic_blocked_creators()='[]'::jsonb;
  assert not public.comic_unblock_creator((select (answer->>'id')::uuid from seen where what='ben')), 'somebody else''s block';
  assert not public.comic_unblock_creator(gen_random_uuid()) and not public.comic_unblock_creator(null), 'and one that is not there: the same answer';
  -- He likes one of Ada's comics: the page that tells her sees nothing unusual.
  insert into public.notifications(user_id,actor_id,type,entity_id) values
    (pg_temp.member(1),pg_temp.member(2),'like','a'),(pg_temp.member(1),pg_temp.member(2),'comment','b'),
    (pg_temp.member(1),pg_temp.member(2),'follow','c'),(pg_temp.member(4),pg_temp.member(2),'like','d');
end $$;
-- The table answers the same with and without a block: the liker's insert counts as one row whether it is kept or not, and
-- a row in somebody else's name is refused in the same words.
do $$ declare n int; blocked text; other text; begin
  insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(1),pg_temp.member(2),'like','a');
  get diagnostics n = row_count;
  assert n=1, 'the insert counts as no row';
  begin insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(1),pg_temp.member(3),'like','x'); assert false, 'a row in another name'; exception when insufficient_privilege then blocked := sqlerrm; end;
  begin insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(4),pg_temp.member(3),'like','x'); assert false; exception when insufficient_privilege then other := sqlerrm; end;
  assert blocked=other, blocked;
end $$;
set role anon;
select set_config('request.jwt.claims','{"role":"anon"}',false);
do $$ declare blocked text; other text; begin
  begin insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(1),pg_temp.member(2),'like','x'); assert false, 'a row from somebody signed out'; exception when insufficient_privilege then blocked := sqlerrm; end;
  begin insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(4),pg_temp.member(2),'like','x'); assert false; exception when insufficient_privilege then other := sqlerrm; end;
  assert blocked=other, blocked;
end $$;
set role authenticated;
-- Ada likes one of his from an old link.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(2),pg_temp.member(1),'like','e'),(pg_temp.member(4),pg_temp.member(1),'like','f');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',false);
insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(2),pg_temp.member(4),'like','g');
reset role;
insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(1),null,'system','h'),(pg_temp.member(1),null,'like','i');
do $$ begin
  assert (select array_agg(entity_id order by entity_id) from public.notifications)=array['b','c','d','f','g','h','i'], 'only the likes between the two are left out';
end $$;

-- Undo: gone for Ada, the other block stays, and likes are told again.
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ declare id uuid=(select (answer->>'id')::uuid from seen where what='ben'); begin
  assert public.comic_unblock_creator(id) and not public.comic_unblock_creator(id), 'once';
  assert (select array_agg(x->>'title') from jsonb_array_elements(public.comic_blocked_creators()) x)=array['Night Tram'];
  insert into public.notifications(user_id,actor_id,type,entity_id) values (pg_temp.member(2),pg_temp.member(1),'like','j');
  -- Again after an undo, from the comic that is listed now: a new block.
  assert public.comic_block_creator(pg_temp.slug(2))->>'id'<>id::text;
end $$;
-- Ben blocks Ada from her own comic; Dee blocks Cy once he is listed again.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',false);
-- (A comic without a title on its card: no title, and never the name it has in the studio.)
do $$ begin assert public.comic_block_creator(pg_temp.slug(8))-'id'=jsonb_build_object('title','','slugs',jsonb_build_array(pg_temp.slug(8))); end $$;
reset role;
update public.comic_publications set status='live' where slug=pg_temp.slug(7);
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',false);
do $$ begin assert public.comic_block_creator(pg_temp.slug(7))->'slugs'=jsonb_build_array(pg_temp.slug(7)); end $$;
reset role;

-- Newest first.
do $$ begin
  update public.comic_creator_blocks set created_at=now()-interval '1 day' where blocker_id=pg_temp.member(1) and blocked_id=pg_temp.member(3);
  assert exists(select 1 from public.notifications where entity_id='j'), 'a like is told again after an undo';
end $$;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
do $$ begin
  assert (select array_agg(x->>'title' order by n) from jsonb_array_elements(public.comic_blocked_creators()) with ordinality t(x,n))=array['Harbor Lights','Night Tram'];
end $$;
reset role;

-- Ada deletes her account. During the 30 days her comic is on nobody's list and her blocks wait; the purge takes them,
-- and Ben's block of her, with the auth user. Dee's stays.
do $$ begin
  perform public.account_deletion_request(pg_temp.member(1));
  assert (select count(*) from public.comic_creator_blocks)=4;
  update public.account_deletions set requested_at=now()-interval '31 days', purge_after=now()-interval '1 day' where user_id=pg_temp.member(1);
  perform public.account_deletion_claim(1,900);
  perform public.account_deletion_purge_rows(pg_temp.member(1));
  delete from auth.users where id=pg_temp.member(1);
  assert (select count(*) from public.comic_creator_blocks)=1 and exists(select 1 from public.comic_creator_blocks where blocker_id=pg_temp.member(4) and blocked_id=pg_temp.member(3)), 'only Dee''s block of Cy is left';
end $$;

\echo COMIC_CREATOR_BLOCKS_OK

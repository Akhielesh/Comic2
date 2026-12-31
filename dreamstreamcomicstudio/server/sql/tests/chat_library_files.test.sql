-- chat_library_files.sql: the books and documents in Chat's library.
--   * the file applies twice (idempotent) and keeps the rows it finds; the bucket is private, with a size and type limit;
--   * RLS is on with no policy; anon and authenticated hold no privilege on a table and cannot run a function;
--   * room is held before an upload and settled or given back after it, and a person never goes past their limit;
--   * an upload that failed, a second copy and a replaced cover stay named until their objects are gone;
--   * highlights have a most per item and per person, and so do the chats one was asked in;
--   * a storage policy that would reach the bucket stops the file before anything is applied;
--   * the same file and the same address are kept once per person; another person's items are out of reach;
--   * a file can become a link and a link a file, with its place and highlights kept;
--   * the newest reading place and the newest highlight win, and a highlight keeps every chat it was asked in;
--   * deleting the auth user deletes their rows only.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema if not exists storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
create policy "Own folder" on storage.objects for all to authenticated using (bucket_id = 'comic-assets' and name like auth.uid()::text || '/%');
insert into storage.buckets (id, name, public) values ('comic-assets', 'comic-assets', true);

-- With a policy that would open the bucket, the file stops and leaves nothing behind (its errors are printed; they are expected).
create policy "Every file" on storage.objects for select to authenticated using (true);
\set ON_ERROR_STOP 0
\ir ../chat_library_files.sql
\set ON_ERROR_STOP 1
do $$ begin
  assert to_regclass('public.chat_library_items') is null and not exists (select 1 from storage.buckets where id = 'chat-library'), 'a policy for every bucket stops it';
end $$;
drop policy "Every file" on storage.objects;
create policy "Library files" on storage.objects for insert to authenticated with check (bucket_id = 'chat-library');
\set ON_ERROR_STOP 0
\ir ../chat_library_files.sql
\set ON_ERROR_STOP 1
do $$ begin
  assert to_regclass('public.chat_library_items') is null, 'so does one that names it';
end $$;
drop policy "Library files" on storage.objects;

\ir ../chat_library_files.sql

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a1@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'a2@example.com');

create function pg_temp.item(p_id text, p_hash text, p_bytes bigint, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'shelf', 'book', 'kind', 'epub', 'title', 'A book', 'mime_type', 'application/epub+zip',
    'object_path', 'u/a/' || p_id, 'original_bytes', p_bytes, 'stored_bytes', p_bytes, 'compression', 'none',
    'content_hash', repeat(p_hash, 64), 'added_by', 'auto', 'file_url', 'https://example.org/' || p_id || '.epub') || p_more
$$;

set role service_role;
do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000000a1';
  b constant uuid := '00000000-0000-0000-0000-0000000000a2';
  i1 constant text := '10000000-0000-0000-0000-000000000001';
  i2 constant text := '10000000-0000-0000-0000-000000000002';
  i3 constant text := '10000000-0000-0000-0000-000000000003';
  h constant uuid := '20000000-0000-0000-0000-000000000001';
  h2 constant uuid := '20000000-0000-0000-0000-000000000002';
  m constant text := '30000000-0000-0000-0000-000000000001';
  r jsonb;
  u public.chat_library_usage;
  roomy constant bigint := 1000000;
begin
  -- A save holds its room, then becomes an item.
  r := public.chat_library_hold(a, h, 600, array['u/a/' || i1, 'u/a/' || i1 || '.cover.webp'], 1000, 100);
  assert (r->>'ok')::boolean and (r->'usage'->>'held')::int = 600, 'room is held';
  r := public.chat_library_hold(a, h2, 600, array['u/a/x'], 1000, 100);
  assert not (r->>'ok')::boolean and r->>'reason' = 'full', 'a second save counts what the first one holds';
  assert (public.chat_library_hold(b, h2, 600, array['u/b/x'], 1000, 100)->>'ok')::boolean, 'another person has their own room';
  assert not public.chat_library_release(a, h2), 'nobody gives back another person''s hold';
  assert public.chat_library_release(b, h2) and not public.chat_library_release(b, h2), 'a hold is given back once';

  begin
    perform public.chat_library_settle(a, h, pg_temp.item(i1, 'a', 5));
    assert false, 'settled for a size that was not held';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.chat_library_settle(a, h, pg_temp.item(i1, 'a', 600, '{"object_path":"u/other/file"}'));
    assert false, 'settled for a path that was not held';
  exception when invalid_parameter_value then null; end;

  r := public.chat_library_settle(a, h, pg_temp.item(i1, 'a', 600, '{"author":"Someone","tags":["maths"]}'));
  assert (r->>'ok')::boolean and not (r->>'already')::boolean and r->>'id' = i1, 'it is on the shelf';
  select * into u from public.chat_library_usage where owner_id = a;
  assert u.used_bytes = 600 and u.held_bytes = 0 and u.item_count = 1, 'the counter moved from held to used';
  assert public.chat_library_settle(a, h, pg_temp.item(i1, 'a', 600))->>'reason' = 'hold-gone', 'a hold settles once';

  -- The same file again is not kept twice.
  perform public.chat_library_hold(a, h, 300, array['u/a/' || i2], 1000, 100);
  r := public.chat_library_settle(a, h, pg_temp.item(i2, 'a', 300));
  assert (r->>'already')::boolean and r->>'id' = i1, 'the same file is the item that has it';
  assert r->'left' = jsonb_build_array('u/a/' || i2) and (select lapsed from public.chat_library_holds where id = h), 'its second copy is named until it is gone';
  assert public.chat_library_release(a, h), 'and then the hold goes';
  select * into u from public.chat_library_usage where owner_id = a;
  assert u.used_bytes = 600 and u.held_bytes = 0 and u.item_count = 1, 'and takes no more room';

  -- The most items, and a limit of one's own.
  assert public.chat_library_hold(a, h, 1, array['u/a/y'], 1000, 1)->>'reason' = 'too-many', 'no more than the most items';
  update public.chat_library_usage set limit_bytes = 700 where owner_id = a;
  assert public.chat_library_hold(a, h, 200, array['u/a/y'], 1000, 100)->>'reason' = 'full', 'a person''s own limit counts';
  update public.chat_library_usage set limit_bytes = null where owner_id = a;

  -- A hold whose server went away: its room comes back and its objects are named until they are removed.
  perform public.chat_library_hold(a, h, 400, array['u/a/lost'], 1000, 100);
  update public.chat_library_holds set created_at = now() - interval '31 minutes' where id = h;
  r := public.chat_library_hold(a, h2, 400, array['u/a/new'], 1000, 100);
  assert (r->>'ok')::boolean and r->'lapsed'->0->'paths'->>0 = 'u/a/lost' and (r->'usage'->>'held')::int = 400, 'a lapsed hold gives its room back';
  assert public.chat_library_settle(a, h, pg_temp.item(i2, 'b', 400))->>'reason' = 'hold-gone', 'and can no longer settle';
  assert public.chat_library_release(a, h) and (select held_bytes from public.chat_library_usage where owner_id = a) = 400, 'clearing it does not give the room back twice';
  perform public.chat_library_release(a, h2);

  -- An upload that failed: its room comes back at once, it can no longer settle, and nothing is cleared while the upload
  -- could still be on its way.
  perform public.chat_library_hold(a, h, 400, array['u/a/late'], 1000, 100);
  assert not public.chat_library_lapse(b, h), 'nobody lapses another person''s hold';
  assert public.chat_library_lapse(a, h) and public.chat_library_lapse(a, h), 'it lapses, and saying so twice changes nothing';
  assert (select held_bytes from public.chat_library_usage where owner_id = a) = 0, 'its room came back once';
  assert public.chat_library_settle(a, h, pg_temp.item(i2, 'b', 400))->>'reason' = 'hold-gone', 'it can no longer settle';
  r := public.chat_library_hold(a, h2, 1, array['u/a/new'], 1000, 100);
  assert r->'lapsed' = '[]', 'a late upload is waited for';
  perform public.chat_library_release(a, h2);
  update public.chat_library_holds set created_at = now() - interval '31 minutes' where id = h;
  r := public.chat_library_hold(a, h2, 1, array['u/a/new'], 1000, 100);
  assert r->'lapsed'->0->'paths'->>0 = 'u/a/late', 'and then its object is named';
  perform public.chat_library_release(a, h2);
  assert public.chat_library_release(a, h) and not public.chat_library_lapse(a, h), 'gone, once';

  -- Links.
  r := public.chat_library_add_link(a, jsonb_build_object('id', i2, 'shelf', 'document', 'title', 'A paper', 'added_by', 'auto', 'file_url', 'https://example.org/p.pdf', 'page_url', 'https://example.org/p', 'original_bytes', 90), 100);
  assert (r->>'ok')::boolean and not (r->>'already')::boolean, 'a link is kept';
  r := public.chat_library_add_link(a, jsonb_build_object('id', i3, 'shelf', 'document', 'title', 'Again', 'added_by', 'address', 'page_url', 'https://example.org/p.pdf'), 100);
  assert (r->>'already')::boolean and r->>'id' = i2, 'the same address is kept once';
  assert public.chat_library_add_link(a, jsonb_build_object('id', i3, 'shelf', 'book', 'title', 'X', 'added_by', 'address', 'page_url', 'https://example.org/x'), 2)->>'reason' = 'too-many', 'links count as items';

  -- A place and highlights.
  assert public.chat_library_set_place(a, i2::uuid, 'p:4', 40, 'Page 4', now() - interval '1 minute'), 'a place is kept';
  assert not public.chat_library_set_place(a, i2::uuid, 'p:2', 20, 'Page 2', now() - interval '1 hour'), 'an older place does not win';
  assert not public.chat_library_set_place(b, i2::uuid, 'p:9', 90, 'Page 9', now()), 'nor does another person''s';
  assert (select place_at from public.chat_library_items where id = i2::uuid) = 'p:4', 'the newest place stays';

  assert public.chat_library_mark(b, i2::uuid, jsonb_build_object('id', m, 'at_place', 'p:4', 'body', 'words'), 10, roomy)->>'reason' = 'not-found', 'only the owner marks';
  perform public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', m, 'at_place', 'p:4', 'body', 'words', 'hue', 2, 'updated_at', now(), 'asked', '[{"chatId":"c1","turnId":"t1","when":2}]'::jsonb), 10, roomy);
  perform public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', m, 'at_place', 'p:4', 'body', 'old words', 'note', 'old', 'updated_at', now() - interval '1 day', 'asked', '[{"chatId":"c0","turnId":"t0","when":1},{"chatId":"c1","turnId":"t1","when":2}]'::jsonb), 10, roomy);
  r := public.chat_library_list(a, 1000, i2::uuid)->'items'->0;
  assert r->'highlights'->0->>'body' = 'words' and r->'highlights'->0->>'note' is null, 'the newest words win';
  assert jsonb_array_length(r->'highlights'->0->'asked') = 2 and r->'highlights'->0->'asked'->0->>'chatId' = 'c0', 'every chat it was asked in is kept, once, oldest first';
  assert not (r ? 'owner_id'), 'the answer does not repeat the owner';
  assert public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', h, 'at_place', 'p:5', 'body', 'more'), 1, roomy)->>'reason' = 'too-many', 'highlights have a ceiling';
  assert public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', h, 'at_place', 'p:5', 'body', repeat('x', 4000)), 10, 4000)->>'reason' = 'full', 'and so has everything a person marked together';
  assert (public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', h, 'at_place', 'p:5', 'body', repeat('x', 3000)), 10, 4500)->>'ok')::boolean, 'what fits is kept';
  assert (public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', h, 'at_place', 'p:5', 'body', repeat('y', 3000)), 10, 4500)->>'ok')::boolean, 'a change to it is not counted twice';
  perform public.chat_library_mark(a, i2::uuid, jsonb_build_object('id', h, 'at_place', 'p:5', 'body', 'more', 'asked',
    (select jsonb_agg(jsonb_build_object('chatId', 'c', 'turnId', 't' || n, 'when', n)) from generate_series(1, 130) n)), 10, roomy);
  r := (select asked from public.chat_library_highlights where id = h);
  assert jsonb_array_length(r) = 100 and r->0->>'turnId' = 't31' and r->99->>'turnId' = 't130', 'the newest hundred chats stay, oldest first';
  delete from public.chat_library_highlights where id = h;

  -- The link becomes the file, and the file a link again, with everything of the person's kept.
  update public.chat_library_items set cover_path = 'u/a/old.webp' where id = i2::uuid;
  perform public.chat_library_hold(a, h, 100, array['u/a/' || i2, 'u/a/new.webp'], 1000, 100);
  r := public.chat_library_settle(a, h, pg_temp.item(i2, 'c', 100, '{"title":"Another title","kind":"pdf","mime_type":"application/pdf","cover_path":"u/a/new.webp"}'));
  assert (r->>'ok')::boolean and r->>'id' = i2, 'the link became the file';
  assert r->'left' = '["u/a/old.webp"]' and (select object_paths from public.chat_library_holds where id = h) = array['u/a/old.webp'], 'the cover it had is named until it is gone';
  assert (select cover_path from public.chat_library_items where id = i2::uuid) = 'u/a/new.webp' and public.chat_library_release(a, h), 'and the new one is on it';
  assert (select kept = 'account' and title = 'A paper' and place_at = 'p:4' from public.chat_library_items where id = i2::uuid), 'with its title and place';
  select * into u from public.chat_library_usage where owner_id = a;
  assert u.used_bytes = 700 and u.item_count = 2, 'counted once';
  assert not public.chat_library_to_link(b, i2::uuid), 'another person cannot let it go';
  assert public.chat_library_to_link(a, i2::uuid) and not public.chat_library_to_link(a, i2::uuid), 'a file becomes a link once';
  select * into u from public.chat_library_usage where owner_id = a;
  assert u.used_bytes = 600 and u.item_count = 2, 'its room came back';
  assert (select count(*) from public.chat_library_highlights where item_id = i2::uuid) = 1, 'its highlights stay';

  -- The whole list, and taking things off the shelf.
  r := public.chat_library_list(a, 1000);
  assert jsonb_array_length(r->'items') = 2 and (r->'usage'->>'used')::int = 600 and (r->'usage'->>'limit')::int = 1000, 'one answer has it all';
  assert jsonb_array_length(public.chat_library_list(b, 1000)->'items') = 0, 'and only the person''s own';
  assert not public.chat_library_remove(b, i1::uuid), 'another person removes nothing';
  assert public.chat_library_remove(a, i1::uuid) and not public.chat_library_remove(a, i1::uuid), 'removed once';
  select * into u from public.chat_library_usage where owner_id = a;
  assert u.used_bytes = 0 and u.item_count = 1, 'the room came back';
end $$;
reset role;

-- Two saves at the same moment: the second waits for the first and then sees what it holds.
select public.chat_library_hold('00000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000b0', 0, array['u/b/warm'], 1000, 100);
begin;
select public.chat_library_hold('00000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000b1', 700, array['u/b/one'], 1000, 100);
do $$ begin
  assert (select count(*) from pg_locks l join pg_class c on c.oid = l.relation where c.relname = 'chat_library_usage' and l.mode = 'RowShareLock') > 0, 'the counter is read for update';
end $$;
commit;
do $$ begin
  assert public.chat_library_hold('00000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000b2', 700, array['u/b/two'], 1000, 100)->>'reason' = 'full', 'the second save sees the first';
end $$;

\ir ../chat_library_files.sql

do $$
declare
  t text;
  f regprocedure;
  bad text;
  priv text;
begin
  assert (select public is false and file_size_limit = 52428800 and 'application/pdf' = any (allowed_mime_types) and not 'text/html' = any (allowed_mime_types) from storage.buckets where id = 'chat-library'), 'a private bucket with limits';
  assert (select public from storage.buckets where id = 'comic-assets'), 'no other bucket changed';
  assert (select count(*) from public.chat_library_items) = 1, 'applying it again keeps the rows';
  foreach t in array array['chat_library_usage', 'chat_library_items', 'chat_library_highlights', 'chat_library_holds'] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), format('RLS is on for %s', t);
    assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t), format('no policy on %s', t);
    foreach priv in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
      assert not has_table_privilege('anon', 'public.' || t, priv) and not has_table_privilege('authenticated', 'public.' || t, priv), format('clients have no %s on %s', priv, t);
    end loop;
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'chat\_library\_%' loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'), format('clients cannot run %s', f);
    assert has_function_privilege('service_role', f, 'execute'), format('the server can run %s', f);
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = f), format('%s has a fixed search path', f);
  end loop;
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'chat\_library\_%') = 12, 'every function was checked';

  foreach bad in array array[
    $q$insert into public.chat_library_items (id, owner_id, kept, shelf, title, added_by) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 'link', 'book', 'No address', 'auto')$q$,
    $q$insert into public.chat_library_items (id, owner_id, kept, shelf, title, added_by, file_url) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 'account', 'book', 'No file', 'auto', 'https://example.org/a')$q$,
    $q$insert into public.chat_library_items (id, owner_id, kept, shelf, title, added_by, file_url) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 'link', 'book', 'Not https', 'auto', 'http://example.org/a')$q$
  ] loop
    begin
      execute bad;
      assert false, format('accepted: %s', bad);
    exception when check_violation then null;
    end;
  end loop;

  delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
  assert (select count(*) from public.chat_library_items) = 0 and (select count(*) from public.chat_library_highlights) = 0, 'rows go with their account';
  assert (select array_agg(owner_id::text) from public.chat_library_usage) = array['00000000-0000-0000-0000-0000000000a2'], 'and only that account''s';
end $$;

\echo CHAT_LIBRARY_FILES_OK

-- user_space_docs.sql: a person's boards, kept with the account.
--   * the file applies twice (idempotent) and keeps the rows it finds;
--   * RLS is on with no policy; anon and authenticated hold no privilege, whatever Supabase's default ACL grants;
--   * a live row must have a body and a removed one must not; ids and kinds are plain words;
--   * deleting the auth user deletes their rows only.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

\ir ../user_space_docs.sql

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'd1@example.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'd2@example.com');

set role service_role;
insert into public.user_space_docs (user_id, doc_id, kind, encrypted_data, iv) values
  ('00000000-0000-0000-0000-0000000000d1', 'board-1', 'board', 'c2VhbGVk', 'aXY='),
  ('00000000-0000-0000-0000-0000000000d2', 'board-1', 'board', 'c2VhbGVk', 'aXY=');
update public.user_space_docs set deleted = true, encrypted_data = null, iv = null, rev = 2
 where user_id = '00000000-0000-0000-0000-0000000000d2' and doc_id = 'board-1' and rev = 1;
reset role;

\ir ../user_space_docs.sql

do $$
declare
  priv text;
  bad text;
begin
  assert (select count(*) from public.user_space_docs) = 2, 'applying it again keeps the rows';
  assert (select relrowsecurity from pg_class where oid = 'public.user_space_docs'::regclass), 'RLS is on';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_space_docs'), 'no policy';
  foreach priv in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
    assert not has_table_privilege('anon', 'public.user_space_docs', priv), format('anon has no %s', priv);
    assert not has_table_privilege('authenticated', 'public.user_space_docs', priv), format('authenticated has no %s', priv);
  end loop;
  foreach priv in array array['select', 'insert', 'update', 'delete'] loop
    assert has_table_privilege('service_role', 'public.user_space_docs', priv), format('service_role keeps %s', priv);
  end loop;

  foreach bad in array array[
    $q$insert into public.user_space_docs (user_id, doc_id, kind) values ('00000000-0000-0000-0000-0000000000d1', 'empty', 'board')$q$,
    $q$insert into public.user_space_docs (user_id, doc_id, kind, encrypted_data, iv, deleted) values ('00000000-0000-0000-0000-0000000000d1', 'ghost', 'board', 'x', 'y', true)$q$,
    $q$insert into public.user_space_docs (user_id, doc_id, kind, encrypted_data, iv) values ('00000000-0000-0000-0000-0000000000d1', '../x', 'board', 'x', 'y')$q$,
    $q$insert into public.user_space_docs (user_id, doc_id, kind, encrypted_data, iv) values ('00000000-0000-0000-0000-0000000000d1', 'x', 'Not A Kind', 'x', 'y')$q$
  ] loop
    begin
      execute bad;
      assert false, format('accepted: %s', bad);
    exception when check_violation then null;
    end;
  end loop;

  delete from auth.users where id = '00000000-0000-0000-0000-0000000000d1';
  assert (select array_agg(user_id::text) from public.user_space_docs) = array['00000000-0000-0000-0000-0000000000d2'], 'rows go with their account only';
end $$;

\echo USER_SPACE_DOCS_OK

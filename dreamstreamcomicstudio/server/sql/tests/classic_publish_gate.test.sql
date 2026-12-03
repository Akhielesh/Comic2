-- classic_publish_gate_2026_11.sql on a throwaway Postgres, with stand-ins for the production tables it reads (projects,
-- comic_docs). Synthetic data only.
--   * a classic comic (no comic_docs row) never becomes public: not by an update, an insert or an upsert, not by a
--     client and not by the service role;
--   * an older public classic comic still saves (rename, re-save with is_public = true, an upsert) and can be made
--     private, and once private it cannot be made public again;
--   * a Comic Studio comic (a comic_docs row) is left to the other guards (the server mirror publishes it);
--   * an operator restore under session_replication_role = replica is not blocked;
--   * the trigger function is SECURITY DEFINER with search_path = public and no API role can call it.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- Like Supabase: new tables in public are granted to the API roles unless revoked.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text,
  state jsonb,
  is_public boolean default false,
  updated_at timestamptz default now()
);
create table public.comic_docs (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  doc jsonb not null default '{}'::jsonb,
  rev integer not null default 0
);

create function pg_temp.id(n int) returns uuid language sql immutable as $$
  select ('cafe0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.public_of(n int) returns boolean language sql stable as $$
  select is_public from public.projects where id = pg_temp.id(n)
$$;
-- Runs one statement and returns the refusal message, or null when it went through.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when insufficient_privilege then
  return sqlerrm;
end $$;
grant execute on function pg_temp.id(int), pg_temp.public_of(int), pg_temp.refusal(text) to authenticated, service_role;

-- ── Fixtures, written before the gate exists (as production rows were) ─────────────────────────────────────────
insert into auth.users (id) values (pg_temp.id(100));
insert into public.projects (id, user_id, name, state, is_public) values
  (pg_temp.id(1), pg_temp.id(100), 'Classic, private', '{}'::jsonb, false),
  (pg_temp.id(2), pg_temp.id(100), 'Classic, public before this release', '{"overview":"An older comic."}'::jsonb, true),
  (pg_temp.id(3), pg_temp.id(100), 'Classic, null visibility', '{}'::jsonb, null),
  (pg_temp.id(4), pg_temp.id(100), 'Studio comic', '{"studioVersion":4}'::jsonb, false);
insert into public.comic_docs (project_id, user_id) values (pg_temp.id(4), pg_temp.id(100));

\ir ../classic_publish_gate_2026_11.sql
\ir ../classic_publish_gate_2026_11.sql

-- ── A signed-in owner (the classic editor's saves, an old tab, a direct REST call) ─────────────────────────────
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(100), 'role', 'authenticated')::text, false);
set role authenticated;
do $$
declare
  msg constant text := 'Classic comics can no longer be made public. Publish from Comic Studio.';
  r text;
begin
  -- Turning a classic comic public is refused, from false and from null.
  r := pg_temp.refusal(format('update public.projects set is_public = true where id = %L', pg_temp.id(1)));
  assert r = msg, 'false -> true is refused: ' || coalesce(r, 'went through');
  assert pg_temp.public_of(1) = false, 'and the row stays private';
  r := pg_temp.refusal(format('update public.projects set is_public = true where id = %L', pg_temp.id(3)));
  assert r = msg, 'null -> true is refused: ' || coalesce(r, 'went through');

  -- A new classic comic is never created public; private ones are created as before.
  r := pg_temp.refusal(format('insert into public.projects (id, user_id, name, is_public) values (%L, %L, %L, true)',
                              pg_temp.id(10), pg_temp.id(100), 'New and public'));
  assert r = msg, 'a public insert is refused: ' || coalesce(r, 'went through');
  assert not exists (select 1 from public.projects where id = pg_temp.id(10)), 'and nothing was written';
  insert into public.projects (id, user_id, name, is_public) values (pg_temp.id(11), pg_temp.id(100), 'New, private', false);
  insert into public.projects (id, user_id, name) values (pg_temp.id(12), pg_temp.id(100), 'New, no visibility');
  assert pg_temp.public_of(11) = false and pg_temp.public_of(12) = false, 'private inserts go through';

  -- The classic client's upsert: refused when it would publish, fine when the row is already public.
  r := pg_temp.refusal(format(
    'insert into public.projects (id, user_id, name, is_public) values (%L, %L, %L, true) '
    'on conflict (id) do update set name = excluded.name, is_public = excluded.is_public',
    pg_temp.id(1), pg_temp.id(100), 'Upserted public'));
  assert r = msg, 'an upsert that publishes is refused: ' || coalesce(r, 'went through');
  assert (select name from public.projects where id = pg_temp.id(1)) = 'Classic, private', 'and changes nothing';
  insert into public.projects (id, user_id, name, is_public) values (pg_temp.id(2), pg_temp.id(100), 'Older comic, renamed', true)
    on conflict (id) do update set name = excluded.name, is_public = excluded.is_public;
  assert (select name from public.projects where id = pg_temp.id(2)) = 'Older comic, renamed' and pg_temp.public_of(2),
    'an older public comic still saves through the upsert';
  insert into public.projects (id, user_id, name, is_public) values (pg_temp.id(1), pg_temp.id(100), 'Private, re-saved', false)
    on conflict (id) do update set name = excluded.name, is_public = excluded.is_public;
  assert (select name from public.projects where id = pg_temp.id(1)) = 'Private, re-saved', 'a private re-save goes through';

  -- An older public comic: edits keep it public, Make private works, and then it stays private.
  update public.projects set state = '{"overview":"Edited."}'::jsonb, is_public = true where id = pg_temp.id(2);
  assert pg_temp.public_of(2), 'true -> true goes through';
  update public.projects set is_public = false where id = pg_temp.id(2);
  assert pg_temp.public_of(2) = false, 'Make private goes through';
  r := pg_temp.refusal(format('update public.projects set is_public = true where id = %L', pg_temp.id(2)));
  assert r = msg, 'and it cannot be made public again: ' || coalesce(r, 'went through');
end $$;
reset role;

-- ── The service role: no server path publishes a classic comic; the studio's publish mirror still works ────────
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
set role service_role;
do $$
declare
  msg constant text := 'Classic comics can no longer be made public. Publish from Comic Studio.';
  r text;
begin
  r := pg_temp.refusal(format('update public.projects set is_public = true where id = %L', pg_temp.id(1)));
  assert r = msg, 'the service role cannot publish a classic comic: ' || coalesce(r, 'went through');
  r := pg_temp.refusal(format('insert into public.projects (id, user_id, name, is_public) values (%L, %L, %L, true)',
                              pg_temp.id(13), pg_temp.id(100), 'Server-made public'));
  assert r = msg, 'nor create one public: ' || coalesce(r, 'went through');
  update public.projects set is_public = true where id = pg_temp.id(4);
  assert pg_temp.public_of(4), 'a Comic Studio comic is published by the server mirror';
  update public.projects set is_public = false where id = pg_temp.id(4);
  update public.projects set is_public = true where id = pg_temp.id(4);
  assert pg_temp.public_of(4), 'and republished';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);

-- ── An operator restore (replica mode skips ordinary triggers) ─────────────────────────────────────────────────
set session_replication_role = replica;
update public.projects set is_public = true where id = pg_temp.id(3);
set session_replication_role = origin;
do $$
begin
  assert pg_temp.public_of(3), 'a restore under session_replication_role = replica is not blocked';
end $$;

-- ── Catalogue ───────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  fn constant regprocedure := 'public.projects_guard_classic_publish()'::regprocedure;
begin
  assert (select prosecdef from pg_proc where oid = fn), 'SECURITY DEFINER (it reads comic_docs, which clients cannot)';
  assert (select proconfig @> array['search_path=public'] from pg_proc where oid = fn), 'search_path = public';
  assert not has_function_privilege('anon', fn, 'execute'), 'anon cannot call it';
  assert not has_function_privilege('authenticated', fn, 'execute'), 'authenticated cannot call it';
  assert (select count(*) from pg_trigger
           where tgrelid = 'public.projects'::regclass and tgname = 'projects_guard_classic_publish' and not tgisinternal) = 1,
    'one trigger, however often the file runs';
  -- tgtype bits: 2 = BEFORE, 4 = INSERT, 16 = UPDATE, 1 = FOR EACH ROW.
  assert (select tgtype & (1 | 2 | 4 | 16) = (1 | 2 | 4 | 16) from pg_trigger
           where tgrelid = 'public.projects'::regclass and tgname = 'projects_guard_classic_publish'),
    'BEFORE INSERT OR UPDATE, for each row';
end $$;

\echo CLASSIC_PUBLISH_GATE_OK

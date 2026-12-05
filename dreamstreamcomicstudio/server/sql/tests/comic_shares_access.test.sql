-- comic_shares.sql and mcp_servers.sql on a throwaway Postgres, with a stand-in for the projects table they
-- reference. Synthetic data only.
--   * both files apply twice (idempotent), also over a table that still has the older policies and grants;
--   * neither the anon nor the authenticated role holds any privilege on either table, and comic_shares has no
--     policies left while RLS stays on;
--   * a signed-in role reading or writing either table directly is refused;
--   * the service role still creates, reads and revokes shares and saves MCP servers.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
set search_path = public, extensions;

-- Like Supabase: new tables in public are granted to the API roles unless revoked.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text
);

-- An older copy of the table, as an earlier version of comic_shares.sql left it: both policies on, default grants.
create table public.comic_shares (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id),
  share_type text not null check (share_type in ('public', 'private')),
  share_token text unique not null default encode(gen_random_bytes(16), 'hex'),
  allowed_emails text[] default '{}',
  allowed_usernames text[] default '{}',
  expires_at timestamptz,
  allow_download boolean default false,
  allow_reshare boolean default false,
  created_at timestamptz default now(),
  revoked_at timestamptz
);
alter table public.comic_shares enable row level security;
create policy shares_owner_all on public.comic_shares for all to authenticated using (owner_id = auth.uid());
create policy shares_recipient_read on public.comic_shares for select to authenticated using (share_type = 'public');

\ir ../comic_shares.sql
\ir ../comic_shares.sql
\ir ../mcp_servers.sql
\ir ../mcp_servers.sql

do $$
declare
  priv text;
  tbl text;
begin
  foreach tbl in array array['public.comic_shares', 'public.mcp_servers'] loop
    foreach priv in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
      assert not has_table_privilege('anon', tbl, priv), format('anon keeps %s on %s', priv, tbl);
      assert not has_table_privilege('authenticated', tbl, priv), format('authenticated keeps %s on %s', priv, tbl);
    end loop;
    assert has_table_privilege('service_role', tbl, 'select') and has_table_privilege('service_role', tbl, 'insert'),
      format('service_role lost access to %s', tbl);
  end loop;
  assert (select relrowsecurity from pg_class where oid = 'public.comic_shares'::regclass), 'comic_shares RLS is off';
  assert (select relrowsecurity from pg_class where oid = 'public.mcp_servers'::regclass), 'mcp_servers RLS is off';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'comic_shares'),
    'comic_shares still has a policy';
end $$;

-- Synthetic people and a project.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'owner@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'reader@example.test');
insert into public.projects (id, user_id, name) values
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Synthetic comic');

-- The service role (the backend) creates, reads and revokes a share, and saves an MCP server.
set role service_role;
insert into public.comic_shares (project_id, owner_id, share_type)
  values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'public');
do $$ begin
  assert (select count(*) = 1 from public.comic_shares where share_token ~ '^[0-9a-f]{32}$'), 'share row not readable';
end $$;
update public.comic_shares set revoked_at = now();
insert into public.mcp_servers (user_id, name, url)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Synthetic tools', 'https://tools.example.test/mcp');
reset role;

-- A signed-in member reading or writing either table directly is refused.
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', false);
set role authenticated;
do $$
declare
  refused int := 0;
begin
  begin perform 1 from public.comic_shares; exception when insufficient_privilege then refused := refused + 1; end;
  begin
    insert into public.comic_shares (project_id, owner_id, share_type)
      values ('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'public');
  exception when insufficient_privilege then refused := refused + 1; end;
  begin perform 1 from public.mcp_servers; exception when insufficient_privilege then refused := refused + 1; end;
  begin
    insert into public.mcp_servers (user_id, name, url)
      values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Mine', 'https://mine.example.test/mcp');
  exception when insufficient_privilege then refused := refused + 1; end;
  assert refused = 4, format('expected 4 refusals, got %s', refused);
end $$;
reset role;

do $$ begin
  assert (select count(*) = 1 from public.comic_shares), 'a direct insert landed';
  assert (select count(*) = 1 from public.mcp_servers), 'a direct insert landed';
end $$;

\echo COMIC_SHARES_ACCESS_OK

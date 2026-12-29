-- Delete my account, with a 30-day grace (owner decision 29; docs/features/account-deletion.md).
--
-- Additive and idempotent: create ... if not exists, create or replace, drop policy if exists. It can run twice and
-- changes no existing row until a person asks to delete their account. Until it is applied the server's status route
-- answers `available: false` and Settings never shows "Delete my account", so nothing is half-live.
--
-- One row per account that asked to be deleted. The row references auth.users ON DELETE CASCADE, so the purge's last
-- step (the admin API deleting the auth user) removes it too: nothing about the account is left behind but the records
-- other tables deliberately keep without naming it (safety check events, and reports it made about other people's
-- comics, without its note).
--
--   * account_deletion_request(user, days): in one transaction records the request and hides the account's public
--     surface at once: live publications -> suspended, listed projects -> unlisted, active share links -> revoked
--     (revoked_at = the request instant), active ventures -> paused. What it changed is kept in `hidden`, so a cancel
--     restores exactly that and nothing else. A listed classic comic (no comic_docs row) is recorded apart, in
--     `hidden.classic`: classic comics are never made public again (classic_publish_gate_2026_11.sql), so a cancel
--     leaves it private. A second request returns the first one unchanged.
--   * account_deletion_cancel(user): while still scheduled, restores what the request hid (a publication or project
--     moderation forced private in the meantime stays hidden; a listing a database guard refuses stays unlisted and
--     never fails the cancel) and deletes the row. False once purging has begun.
--   * account_deletion_claim(limit, lease): the purge runner's claim, FOR UPDATE SKIP LOCKED, of due rows (scheduled
--     and past purge_after) and of purging rows whose lease ran out (a pass that crashed or stopped at its budget; a
--     failed pass sets a longer lease, so a row that keeps failing waits longer each time). Fewest attempts first, so
--     rows that keep failing never take every slot from accounts not yet tried.
--   * account_deletion_purge_rows(user): deletes the account's rows in tables whose key predates its SQL file or has
--     no ON DELETE CASCADE (each guarded: a table or column this database lacks is skipped), and clears the
--     administrative *_by references that would block deleting the auth user. Only for a row that is purging.
--
-- Every function is SECURITY DEFINER with an empty search_path and is executable by service_role only. The table has
-- RLS on, no policies, and no grants to anon or authenticated: only the server reads or writes it.
begin;

create table if not exists public.account_deletions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'scheduled' check (status in ('scheduled', 'purging')),
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null,
  hidden jsonb not null default '{}'::jsonb,
  renewal_stopped boolean not null default false,
  -- The last purge step finished (its check is declared by name below, so a re-run converges on the current list).
  purge_step text,
  attempts integer not null default 0 check (attempts >= 0),
  lease_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  updated_at timestamptz not null default now(),
  check (purge_after > requested_at)
);
alter table public.account_deletions drop constraint if exists account_deletions_purge_step_check;
alter table public.account_deletions add constraint account_deletions_purge_step_check
  check (purge_step is null or purge_step in ('billing', 'storage', 'connectors', 'rows', 'auth'));
create index if not exists account_deletions_due_idx on public.account_deletions (purge_after) where status = 'scheduled';

alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from public, anon, authenticated;
grant select, insert, update, delete on public.account_deletions to service_role;

create or replace function public.account_deletion_request(p_user uuid, p_days integer default 30)
returns table(status text, requested_at timestamptz, purge_after timestamptz, created boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.account_deletions;
  v_now timestamptz := now();
  v_pubs uuid[] := '{}';
  v_projects uuid[] := '{}';
  v_classic uuid[] := '{}';
  v_shares uuid[] := '{}';
  v_ventures uuid[] := '{}';
begin
  if p_user is null or p_days is null or p_days not between 1 and 90 then
    raise exception 'Invalid deletion request' using errcode = '22023';
  end if;
  -- One request per account: a second (a double tap, a retry after a dropped answer) returns the first.
  select * into v_row from public.account_deletions d where d.user_id = p_user for update;
  if found then
    return query select v_row.status, v_row.requested_at, v_row.purge_after, false;
    return;
  end if;

  if to_regclass('public.comic_publications') is not null then
    with hid as (
      update public.comic_publications c set status = 'suspended', updated_at = v_now
       where c.user_id = p_user and c.status = 'live'
      returning c.id)
    select coalesce(array_agg(hid.id), '{}') into v_pubs from hid;
  end if;
  if to_regclass('public.projects') is not null then
    -- Every listing goes at once. A Comic Studio comic (a comic_docs row) is listed again on a cancel; a classic comic
    -- never becomes public again (the classic publish gate), so it is recorded apart and stays private.
    if to_regclass('public.comic_docs') is not null then
      with hid as (
        update public.projects p set is_public = false
         where p.user_id = p_user and coalesce(p.is_public, false)
        returning p.id, exists (select 1 from public.comic_docs d where d.project_id = p.id) as studio)
      select coalesce(array_agg(hid.id) filter (where hid.studio), '{}'),
             coalesce(array_agg(hid.id) filter (where not hid.studio), '{}')
        into v_projects, v_classic
        from hid;
    else
      with hid as (
        update public.projects p set is_public = false
         where p.user_id = p_user and coalesce(p.is_public, false)
        returning p.id)
      select coalesce(array_agg(hid.id), '{}') into v_classic from hid;
    end if;
  end if;
  if to_regclass('public.comic_shares') is not null then
    with hid as (
      update public.comic_shares s set revoked_at = v_now
       where s.owner_id = p_user and s.revoked_at is null
      returning s.id)
    select coalesce(array_agg(hid.id), '{}') into v_shares from hid;
  end if;
  if to_regclass('public.ventures') is not null then
    with hid as (
      update public.ventures v set status = 'paused', pause_reason = 'account_deletion', updated_at = v_now
       where v.user_id = p_user and v.status = 'active'
      returning v.id)
    select coalesce(array_agg(hid.id), '{}') into v_ventures from hid;
  end if;

  insert into public.account_deletions (user_id, status, requested_at, purge_after, hidden, updated_at)
  values (p_user, 'scheduled', v_now, v_now + make_interval(days => p_days),
    jsonb_build_object('publications', to_jsonb(v_pubs), 'projects', to_jsonb(v_projects), 'classic', to_jsonb(v_classic),
      'shares', to_jsonb(v_shares), 'ventures', to_jsonb(v_ventures)), v_now)
  returning * into v_row;
  return query select v_row.status, v_row.requested_at, v_row.purge_after, true;
end $$;

create or replace function public.account_deletion_cancel(p_user uuid)
returns table(cancelled boolean, renewal_stopped boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.account_deletions;
  v_ids uuid[];
  v_id uuid;
begin
  select * into v_row from public.account_deletions d where d.user_id = p_user for update;
  if not found then
    return query select true, false;
    return;
  end if;
  if v_row.status <> 'scheduled' then
    return query select false, v_row.renewal_stopped;
    return;
  end if;

  if to_regclass('public.comic_publications') is not null then
    v_ids := array(select jsonb_array_elements_text(coalesce(v_row.hidden->'publications', '[]'::jsonb))::uuid);
    update public.comic_publications c set status = 'live', updated_at = now()
     where c.id = any(v_ids) and c.user_id = p_user and c.status = 'suspended'
       and (to_regclass('public.projects') is null
         or not exists (select 1 from public.projects p where p.id = c.project_id and coalesce(p.is_forced_private, false)));
  end if;
  if to_regclass('public.projects') is not null and to_regclass('public.comic_docs') is not null then
    -- Only Comic Studio comics are listed again (`hidden.classic` stays private: classic comics are never made public
    -- again). One listing at a time, each in its own block: a database guard that refuses one (42501, as every
    -- projects guard raises) leaves that comic unlisted and never rolls back the cancel, so Keep my account can't fail.
    v_ids := array(select jsonb_array_elements_text(coalesce(v_row.hidden->'projects', '[]'::jsonb))::uuid);
    foreach v_id in array v_ids loop
      begin
        update public.projects p set is_public = true
         where p.id = v_id and p.user_id = p_user and not coalesce(p.is_public, false)
           and not coalesce(p.is_forced_private, false)
           and exists (select 1 from public.comic_docs d where d.project_id = p.id);
      exception when insufficient_privilege then
        null;
      end;
    end loop;
  end if;
  if to_regclass('public.comic_shares') is not null then
    v_ids := array(select jsonb_array_elements_text(coalesce(v_row.hidden->'shares', '[]'::jsonb))::uuid);
    update public.comic_shares s set revoked_at = null
     where s.id = any(v_ids) and s.owner_id = p_user and s.revoked_at = v_row.requested_at;
  end if;
  if to_regclass('public.ventures') is not null then
    v_ids := array(select jsonb_array_elements_text(coalesce(v_row.hidden->'ventures', '[]'::jsonb))::uuid);
    update public.ventures v set status = 'active', pause_reason = null, updated_at = now()
     where v.id = any(v_ids) and v.user_id = p_user and v.status = 'paused' and v.pause_reason = 'account_deletion';
  end if;

  delete from public.account_deletions d where d.user_id = p_user;
  return query select true, v_row.renewal_stopped;
end $$;

create or replace function public.account_deletion_claim(p_limit integer default 2, p_lease_seconds integer default 900)
returns setof public.account_deletions
language plpgsql security definer set search_path = '' as $$
begin
  if p_limit is null or p_limit not between 1 and 10 or p_lease_seconds is null or p_lease_seconds not between 60 and 3600 then
    raise exception 'Invalid claim' using errcode = '22023';
  end if;
  return query
    update public.account_deletions d
       set status = 'purging', attempts = d.attempts + 1,
           lease_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
     where d.user_id in (
       select x.user_id from public.account_deletions x
        where (x.status = 'scheduled' and x.purge_after <= now())
           or (x.status = 'purging' and (x.lease_until is null or x.lease_until < now()))
        -- Fewest tries first: an account whose purge keeps failing (it also waits out a longer lease each time) never
        -- holds every slot while accounts not yet tried wait behind it.
        order by x.attempts, x.purge_after
        limit p_limit
        for update skip locked)
    returning d.*;
end $$;

create or replace function public.account_deletion_purge_rows(p_user uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_target record;
  v_done integer := 0;
begin
  if not exists (select 1 from public.account_deletions d where d.user_id = p_user and d.status = 'purging') then
    raise exception 'No deletion is under way for this account' using errcode = '42501';
  end if;
  select u.email into v_email from auth.users u where u.id = p_user;

  -- Rows keyed to the account. Most of these cascade from auth.users anyway; the ones listed first predate their SQL
  -- files (their foreign keys are not known here) or have none, so they are deleted by name. Order: children first.
  for v_target in
    select * from (values
      (1, 'comic_shares', 'owner_id'),
      (2, 'comic_publications', 'user_id'),
      (3, 'comic_docs', 'user_id'),
      (4, 'image_assets', 'user_id'),
      (5, 'projects', 'user_id'),
      (6, 'notifications', 'user_id'),
      (7, 'user_feedback', 'user_id'),        -- its receipts and report images cascade
      (9, 'contact_messages', 'user_id'),
      (10, 'email_log', 'user_id'),
      (11, 'user_memories', 'user_id'),
      (12, 'user_memory_prefs', 'user_id'),
      (13, 'user_settings', 'user_id'),
      (14, 'user_api_keys', 'user_id'),
      (15, 'mcp_servers', 'user_id'),
      (16, 'custom_agents', 'user_id'),
      (17, 'recipes', 'user_id'),
      (18, 'user_connections', 'user_id'),
      -- Written by the app itself and older than any SQL file here: synced chats, generation records, devices,
      -- saved characters, the old usage counters.
      (19, 'chat_sync', 'user_id'),
      (20, 'artifacts', 'user_id'),
      (21, 'user_devices', 'user_id'),
      (22, 'character_library', 'user_id'),
      (23, 'usage_limits', 'user_id'),
      (24, 'profile_private', 'id'),
      (25, 'profiles', 'id'),
      -- Boards and saved data sets kept with the account (user_space_docs.sql); its own cascade would take them too.
      (26, 'user_space_docs', 'user_id')
    ) as t(ord, tbl, col) order by ord
  loop
    if to_regclass(format('public.%I', v_target.tbl)) is not null and exists (
      select 1 from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = v_target.tbl and c.column_name = v_target.col) then
      execute format('delete from public.%I where %I = $1', v_target.tbl, v_target.col) using p_user;
      v_done := v_done + 1;
    end if;
  end loop;

  -- Administrative references without ON DELETE: keep the coupon and price records, drop who touched them.
  for v_target in
    select * from (values
      ('coupon_definitions', 'first_redeemed_by'),
      ('coupon_definitions', 'last_redeemed_by'),
      ('coupon_definitions', 'created_by'),
      ('stripe_price_configs', 'created_by'),
      ('coupon_assignments', 'redeemed_by'),
      ('coupon_assignments', 'revoked_by')
    ) as t(tbl, col)
  loop
    if to_regclass(format('public.%I', v_target.tbl)) is not null and exists (
      select 1 from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = v_target.tbl and c.column_name = v_target.col) then
      execute format('update public.%I set %I = null where %I = $1', v_target.tbl, v_target.col, v_target.col) using p_user;
      v_done := v_done + 1;
    end if;
  end loop;

  -- Safety records keep nothing of the account. Images held for a safety review (q/<user>/…) leave with its storage, so
  -- the map of where they went goes too; a report it made about someone else's comic stays for that comic's review,
  -- without its note (and, once the auth user goes, without its name). Cases about its own comics went with them above.
  if to_regclass('public.comic_quarantine') is not null then
    delete from public.comic_quarantine q
     where q.user_id = p_user or q.quarantine_path like 'q/' || p_user::text || '/%';
    v_done := v_done + 1;
  end if;
  if to_regclass('public.comic_safety_cases') is not null then
    update public.comic_safety_cases c set note = null where c.reporter_id = p_user and c.note is not null;
    v_done := v_done + 1;
  end if;

  -- Newsletter and interest sign-ups are kept by address, not by account.
  if v_email is not null and to_regclass('public.waitlist_signups') is not null then
    delete from public.waitlist_signups w where lower(w.email) = lower(v_email);
    v_done := v_done + 1;
  end if;

  update public.account_deletions d set purge_step = 'rows', updated_at = now() where d.user_id = p_user;
  return v_done;
end $$;

revoke all on function public.account_deletion_request(uuid, integer) from public, anon, authenticated;
revoke all on function public.account_deletion_cancel(uuid) from public, anon, authenticated;
revoke all on function public.account_deletion_claim(integer, integer) from public, anon, authenticated;
revoke all on function public.account_deletion_purge_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_request(uuid, integer) to service_role;
grant execute on function public.account_deletion_cancel(uuid) to service_role;
grant execute on function public.account_deletion_claim(integer, integer) to service_role;
grant execute on function public.account_deletion_purge_rows(uuid) to service_role;

commit;

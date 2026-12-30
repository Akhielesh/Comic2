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
--     leaves it private. A second request returns the first one unchanged. `purge_after` is never before noon UTC of
--     its day: the person is told that day by name, and west of UTC the day before it is still going on until then.
--   * account_deletion_guard: while the row exists nothing of the account can go live again, and no share link of
--     its own opens. A publish that was still checking or copying when the person asked is refused at its last write,
--     like any failed save.
--   * account_deletion_cancel(user): while still scheduled, deletes the row and restores what the request hid. A comic
--     moderation acted on in the meantime stays hidden, also when the hold was lifted since: as without a request, its
--     owner publishes it again. A listing a database guard refuses stays unlisted and never fails the cancel. False
--     once purging has begun.
--   * account_deletion_claim(limit, lease): the purge runner's claim, FOR UPDATE SKIP LOCKED, of due rows (scheduled
--     and past purge_after) and of purging rows whose lease ran out (a pass that crashed or stopped at its budget; a
--     failed pass sets a longer lease, so a row that keeps failing waits longer each time). Fewest attempts first, so
--     rows that keep failing never take every slot from accounts not yet tried.
--   * account_deletion_purge_rows(user): deletes the account's rows in tables whose key predates its SQL file or has
--     no ON DELETE CASCADE (each guarded: a table or column this database lacks is skipped), clears the
--     administrative *_by references that would block deleting the auth user, and removes what is kept by address.
--     Only for a row that is purging. A new table that points at auth.users or public.profiles without ON DELETE has to
--     be named here too, or the last step (the auth user) is refused: the check at the end of this file lists them.
--
-- Every function is SECURITY DEFINER with an empty search_path and is executable by service_role only. The table has
-- RLS on, no policies, and no grants to anon or authenticated: only the server reads or writes it.
begin;
-- Applying it takes brief locks on tables every reader uses, all at the start and in the order a view and a publish use.
-- It gives up rather than hold others in a queue, and sooner than the second after which Postgres looks for writes that
-- wait for each other, so a visitor's write is not the one that fails. Nothing is applied then: apply it again.
set local lock_timeout = '800ms';
do $$
declare
  t text;
begin
  foreach t in array array['comic_publications', 'projects', 'comic_shares'] loop
    if to_regclass('public.' || t) is not null then
      execute format('lock table public.%I in share row exclusive mode', t);
    end if;
  end loop;
end $$;

create table if not exists public.account_deletions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'scheduled' check (status in ('scheduled', 'purging')),
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null,
  hidden jsonb not null default '{}'::jsonb,
  renewal_stopped boolean not null default false,
  -- What the server still owes this request: the email that names the day, and stopping the plan's renewal. Each is
  -- cleared once done; a later request or the hourly pass does what a failure left open.
  notice_due boolean not null default true,
  renewal_due boolean not null default true,
  -- The last purge step finished (its check is declared by name below, so a re-run converges on the current list).
  purge_step text,
  attempts integer not null default 0 check (attempts >= 0),
  lease_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  updated_at timestamptz not null default now(),
  check (purge_after > requested_at)
);
alter table public.account_deletions add column if not exists notice_due boolean not null default true;
alter table public.account_deletions add column if not exists renewal_due boolean not null default true;
alter table public.account_deletions drop constraint if exists account_deletions_purge_step_check;
alter table public.account_deletions add constraint account_deletions_purge_step_check
  check (purge_step is null or purge_step in ('billing', 'storage', 'connectors', 'rows', 'auth'));
create index if not exists account_deletions_due_idx on public.account_deletions (purge_after) where status = 'scheduled';

alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from public, anon, authenticated;
grant select, insert, update, delete on public.account_deletions to service_role;

-- Dropped first: an earlier version answered fewer columns, and a replace can't change that. The answer is the whole row,
-- so the server never needs a second read to know that the request stands.
drop function if exists public.account_deletion_request(uuid, integer);
create function public.account_deletion_request(p_user uuid, p_days integer default 30)
returns table(deletion public.account_deletions, created boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.account_deletions;
  v_now timestamptz := now();
  v_pubs uuid[] := '{}';
  v_projects uuid[] := '{}';
  v_classic uuid[] := '{}';
  v_shares uuid[] := '{}';
  v_ventures uuid[] := '{}';
  v_listing jsonb := '{}';
  v_after timestamptz := v_now + make_interval(days => p_days);
begin
  if p_user is null or p_days is null or p_days not between 1 and 90 then
    raise exception 'Invalid deletion request' using errcode = '22023';
  end if;
  -- One request per account: a second (a double tap, two devices at once, a retry after a dropped answer) waits for the
  -- first and returns it.
  perform pg_advisory_xact_lock(hashtextextended('account_deletion:' || p_user::text, 0));
  select * into v_row from public.account_deletions d where d.user_id = p_user for update;
  if found then
    return query select v_row, false;
    return;
  end if;

  -- Publications, then projects: the order a reader's view takes them in, which is by far the most common writer. A
  -- moderation hold and a deleted comic go the other way round, so the server asks again when Postgres ends one of two
  -- that wait for each other (server/src/lib/deadlock.ts).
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
      -- What the listings say now: a private comic's row follows its draft, and a cancel must not put that on show.
      select coalesce(jsonb_object_agg(p.id, jsonb_build_object('name', p.name, 'state', p.state)), '{}') into v_listing
        from public.projects p where p.user_id = p_user and coalesce(p.is_public, false)
         and exists (select 1 from public.comic_docs d where d.project_id = p.id);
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
  values (p_user, 'scheduled', v_now,
    greatest(v_after, date_trunc('day', v_after at time zone 'utc') at time zone 'utc' + interval '12 hours'),
    jsonb_build_object('publications', to_jsonb(v_pubs), 'projects', to_jsonb(v_projects), 'classic', to_jsonb(v_classic),
      'listing', v_listing, 'shares', to_jsonb(v_shares), 'ventures', to_jsonb(v_ventures)), v_now)
  returning * into v_row;
  return query select v_row, true;
end $$;

-- After the write, not before it: the table's own access rules come first, so a write in somebody else's name is refused
-- like any other and never says that an account is leaving.
create or replace function public.account_deletion_guard()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_key bigint;
begin
  if tg_table_name = 'comic_shares' then
    v_user := new.owner_id;
  else
    v_user := new.user_id;
  end if;
  if v_user is null then
    return null;
  end if;
  -- The request's lock, shared: a write already under way ends before the request looks for what to hide. Never waited
  -- for: this write holds its own row, which a request under way may be about to hide, so the two would wait for each
  -- other. A request or a cancel at this very moment refuses the write instead, and it can be tried again. A cancel
  -- restores under its own lock; with a second cancel waiting behind it the try says no, so that one is looked up.
  v_key := hashtextextended('account_deletion:' || v_user::text, 0);
  if not pg_try_advisory_xact_lock_shared(v_key) and not exists (
    select 1 from pg_catalog.pg_locks l
     where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.mode = 'ExclusiveLock' and l.granted
       and l.objsubid = 1 and l.classid::bigint = ((v_key >> 32) & 4294967295) and l.objid::bigint = (v_key & 4294967295)) then
    raise exception 'This account is being changed right now. Try again.' using errcode = '42501';
  end if;
  if exists (select 1 from public.account_deletions d where d.user_id = v_user) then
    raise exception 'This account is set to be deleted, so nothing of it can be made public.' using errcode = '42501';
  end if;
  return null;
end $$;

do $$
begin
  if to_regclass('public.comic_publications') is not null then
    create or replace trigger comic_publications_account_deletion after insert or update of status on public.comic_publications
      for each row when (new.status = 'live') execute function public.account_deletion_guard();
  end if;
  if to_regclass('public.projects') is not null then
    create or replace trigger projects_account_deletion after insert or update of is_public on public.projects
      for each row when (new.is_public) execute function public.account_deletion_guard();
  end if;
  if to_regclass('public.comic_shares') is not null then
    create or replace trigger comic_shares_account_deletion after insert or update of revoked_at on public.comic_shares
      for each row when (new.revoked_at is null) execute function public.account_deletion_guard();
  end if;
end $$;
-- An earlier version of the guard, under another name and for two of the tables.
drop function if exists public.account_deletion_keep_hidden();

create or replace function public.account_deletion_cancel(p_user uuid)
returns table(cancelled boolean, renewal_stopped boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.account_deletions;
  v_ids uuid[];
  v_id uuid;
  v_moderated uuid[] := '{}';
  v_listing jsonb;
begin
  -- The request's lock, before the row like there: an ask and a keep at the same moment wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('account_deletion:' || p_user::text, 0));
  select * into v_row from public.account_deletions d where d.user_id = p_user for update;
  if not found then
    return query select true, false;
    return;
  end if;
  if v_row.status <> 'scheduled' then
    return query select false, v_row.renewal_stopped;
    return;
  end if;
  -- First: while the row exists nothing may go live (account_deletion_guard).
  delete from public.account_deletions d where d.user_id = p_user;

  if to_regclass('public.project_moderation_actions') is not null then
    -- Only what takes a comic down. A closed appeal, a restored page or a refused publish changes nothing public.
    v_moderated := array(select distinct a.project_id from public.project_moderation_actions a
      where a.owner_user_id = p_user and a.created_at >= v_row.requested_at and a.project_id is not null
        and (a.action in ('force_private', 'auto_hold')
          or (a.action = 'withhold_page' and coalesce(a.metadata->'effects', '[]'::jsonb) ?| array['paused', 'public_copy_removed', 'public_copy_remove_failed'])));
  end if;
  if to_regclass('public.comic_publications') is not null then
    v_ids := array(select jsonb_array_elements_text(coalesce(v_row.hidden->'publications', '[]'::jsonb))::uuid);
    update public.comic_publications c set status = 'live', updated_at = now()
     where c.id = any(v_ids) and c.user_id = p_user and c.status = 'suspended' and not (c.project_id = any(v_moderated))
       and (to_regclass('public.projects') is null
         or not exists (select 1 from public.projects p where p.id = c.project_id and coalesce(p.is_forced_private, false)));
    if to_regclass('public.projects') is not null then
      -- A moderation hold still under way could not be seen above, and it found the publication hidden already. Wait for
      -- it, then look again: what it took down stays down. (One that comes later waits here and hides it itself.)
      perform 1 from public.projects p
        where p.id in (select c.project_id from public.comic_publications c where c.id = any(v_ids) and c.user_id = p_user)
        order by p.id for no key update;
      update public.comic_publications c set status = 'suspended', updated_at = now()
       where c.id = any(v_ids) and c.user_id = p_user and c.status = 'live'
         and exists (select 1 from public.projects p where p.id = c.project_id and coalesce(p.is_forced_private, false));
    end if;
  end if;
  if to_regclass('public.projects') is not null and to_regclass('public.comic_docs') is not null then
    -- Only Comic Studio comics are listed again (`hidden.classic` stays private: classic comics are never made public
    -- again). One listing at a time, each in its own block: a database guard that refuses one (42501, as every
    -- projects guard raises) leaves that comic unlisted and never rolls back the cancel, so Keep my account can't fail.
    -- What each listing said is read once for all of them: the record holds every one, and is long for a big account.
    for v_id, v_listing in
      select x.id::uuid, l.value
        from jsonb_array_elements_text(coalesce(v_row.hidden->'projects', '[]'::jsonb)) as x(id)
        left join jsonb_each(coalesce(v_row.hidden->'listing', '{}'::jsonb)) as l on l.key = x.id
    loop
      begin
        update public.projects p set is_public = true, name = coalesce(v_listing->>'name', p.name),
               state = coalesce(v_listing->'state', p.state)
         where p.id = v_id and p.user_id = p_user and not coalesce(p.is_public, false)
           and not coalesce(p.is_forced_private, false) and not (p.id = any(v_moderated))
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

  -- Rows keyed to the account. Many of these cascade from auth.users anyway; the ones named here predate their SQL files
  -- (their foreign keys refuse, or are not known) or have none, so they are deleted by name. Order: children first, and
  -- notifications it caused before its profile (their actor is a profile).
  for v_target in
    select * from (values
      -- On other people's comics and profiles: its likes and comments (the likes on a comment cascade), whom it
      -- followed and who followed it, and the notifications it caused.
      (1, 'comment_likes', 'user_id'),
      (2, 'comments', 'user_id'),
      (3, 'follows', 'follower_id'),
      (4, 'follows', 'following_id'),
      (5, 'notifications', 'actor_id'),
      -- Its own.
      (6, 'comic_shares', 'owner_id'),
      (7, 'comic_publications', 'user_id'),
      (8, 'comic_docs', 'user_id'),
      (9, 'image_assets', 'user_id'),
      (10, 'projects', 'user_id'),
      (11, 'notifications', 'user_id'),
      (12, 'user_feedback', 'user_id'),        -- its receipts and report images cascade
      (13, 'contact_messages', 'user_id'),
      (14, 'email_log', 'user_id'),
      (15, 'user_memories', 'user_id'),
      (16, 'user_memory_prefs', 'user_id'),
      (17, 'user_settings', 'user_id'),
      (18, 'user_api_keys', 'user_id'),
      (19, 'mcp_servers', 'user_id'),
      (20, 'custom_agents', 'user_id'),
      (21, 'recipes', 'user_id'),
      (22, 'user_connections', 'user_id'),
      -- Written by the app itself and older than any SQL file here: synced chats, generation records, devices,
      -- saved characters, the old usage counters.
      (23, 'chat_sync', 'user_id'),
      (24, 'artifacts', 'user_id'),
      (25, 'user_devices', 'user_id'),
      (26, 'character_library', 'user_id'),
      (27, 'usage_limits', 'user_id'),
      (28, 'profile_private', 'id'),
      (29, 'profiles', 'id'),
      -- Boards and saved data sets kept with the account (user_space_docs.sql); its own cascade would take them too.
      (30, 'user_space_docs', 'user_id'),
      (31, 'user_billing_prefs', 'user_id')   -- keyed by the account with no foreign key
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
      ('coupons', 'redeemed_by'),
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
    -- One report per person, page and day (comic_safety_cases_dedupe): a key of its own takes the name's place, or two
    -- accounts that reported the same page on one day could not both go.
    update public.comic_safety_cases c set note = null, reporter_fingerprint = md5(c.id::text), reporter_id = null
     where c.reporter_id = p_user;
    v_done := v_done + 1;
  end if;
  -- Usage and error events stay as counts, without the address and browser they came from.
  if to_regclass('public.telemetry_events') is not null then
    update public.telemetry_events t set ip = null, user_agent = null
     where t.user_id = p_user and (t.ip is not null or t.user_agent is not null);
    v_done := v_done + 1;
  end if;

  -- Kept by address, not by account: newsletter and interest sign-ups, invitations sent to it, mail logged without an
  -- account, a coupon offered to the address that no account holds. The record that a coupon was used stays, without the address. What stops mail
  -- to an address (email_suppressions) stays, so nobody writes to it again.
  if v_email is not null then
    if to_regclass('public.waitlist_signups') is not null then
      delete from public.waitlist_signups w where lower(w.email) = lower(v_email);
      v_done := v_done + 1;
    end if;
    if to_regclass('public.access_invite_sends') is not null then
      delete from public.access_invite_sends i where lower(i.to_email) = lower(v_email);
      v_done := v_done + 1;
    end if;
    if to_regclass('public.email_log') is not null then
      delete from public.email_log l where l.user_id is null and lower(l.to_email) = lower(v_email);
      v_done := v_done + 1;
    end if;
    if to_regclass('public.coupon_assignments') is not null then
      delete from public.coupon_assignments a where a.user_id is null and lower(a.email) = lower(v_email);
      v_done := v_done + 1;
    end if;
    if to_regclass('public.coupon_redemption_events') is not null then
      update public.coupon_redemption_events e set email = null where e.user_id = p_user or lower(e.email) = lower(v_email);
      v_done := v_done + 1;
    end if;
  end if;

  update public.account_deletions d set purge_step = 'rows', updated_at = now() where d.user_id = p_user;
  return v_done;
end $$;

revoke all on function public.account_deletion_request(uuid, integer) from public, anon, authenticated;
revoke all on function public.account_deletion_guard() from public, anon, authenticated;
revoke all on function public.account_deletion_cancel(uuid) from public, anon, authenticated;
revoke all on function public.account_deletion_claim(integer, integer) from public, anon, authenticated;
revoke all on function public.account_deletion_purge_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_request(uuid, integer) to service_role;
grant execute on function public.account_deletion_cancel(uuid) to service_role;
grant execute on function public.account_deletion_claim(integer, integer) to service_role;
grant execute on function public.account_deletion_purge_rows(uuid) to service_role;

commit;

-- ── Checks after applying (read-only) ─────────────────────────────────────────────────────────────────────────
-- 1) What would refuse the last step. Every line this answers must be named in account_deletion_purge_rows above:
--    select c.conrelid::regclass, (select string_agg(a.attname, ',') from pg_attribute a
--                                   where a.attrelid = c.conrelid and a.attnum = any(c.conkey)) as col, c.confrelid::regclass
--      from pg_constraint c
--     where c.contype = 'f' and c.confdeltype in ('a', 'r')
--       and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass) order by 1, 2;
-- 2) What could refuse it otherwise: a unique index over a column that the last step sets to null. Every line has to be
--    settled in account_deletion_purge_rows (comic_safety_cases.reporter_id is):
--    select c.conrelid::regclass, a.attname, pg_get_indexdef(i.indexrelid)
--      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
--      join pg_index i on i.indrelid = c.conrelid and i.indisunique and pg_get_indexdef(i.indexrelid) ~ ('\m' || a.attname || '\M')
--     where c.contype = 'f' and c.confdeltype = 'n'
--       and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass);
-- 3) Only the server reaches the table and the functions:
--    select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
--           has_function_privilege('anon', p.oid, 'execute') as signed_out,
--           has_function_privilege('service_role', p.oid, 'execute') as server
--      from pg_proc p where p.proname like 'account_deletion%';          -- false, false, true (the trigger function too)

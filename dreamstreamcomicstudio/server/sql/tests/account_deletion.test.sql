-- account_deletion.sql on a throwaway Postgres, with small stand-ins for the tables it touches. Synthetic data only.
--   * the file applies twice (idempotent);
--   * a request hides the account's live publications, listed projects, active share links and active ventures in
--     one step, records exactly what it hid, and a second request changes nothing;
--   * the day the person is told has begun everywhere before the purge may start (never due before noon UTC of it);
--   * while the request stands nothing of the account can go live or be listed, and no share link opens, however it is
--     written;
--   * a cancel restores exactly that (never a comic moderation suspended, forced private or acted on meanwhile, even
--     when the hold was lifted since), then forgets the request;
--   * with the classic publish gate applied, a cancel still succeeds: a listed classic comic stays private (it is never
--     made public again), and a listing any other guard refuses stays unlisted without rolling the cancel back;
--   * the purge claim takes only due rows, leases them, and takes a row back once its lease runs out; fewest attempts
--     first, so accounts whose purge keeps failing never take every slot, and a backed-off lease is waited out;
--   * a cancel is refused once purging began; purge_rows runs only for a purging row and clears the account's rows;
--   * safety records keep nothing of the account: its quarantine map goes, a report it made about someone else's comic
--     stays without its note, and cases about its own comics go with them; two accounts that reported the same page on
--     the same day can both go;
--   * what it left with other people goes (comments, likes, follows, the notifications it caused), theirs stays, and no
--     older foreign key without ON DELETE refuses the last step: the stand-ins below point the way production's do;
--   * what is kept by address goes too (a coupon it used stays, without the address; email_suppressions stays);
--   * deleting the auth user removes the request row; a table this database lacks is skipped;
--   * neither the table nor any function is reachable by anon or authenticated.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
set search_path = public, extensions;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  name text not null,
  state jsonb not null default '{}',
  is_public boolean default false,
  is_forced_private boolean default false
);
-- Comic Studio comics have a comic_docs row; a classic comic has none.
create table public.comic_docs (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null
);
create table public.comic_publications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'live' check (status in ('live', 'unpublished', 'suspended')),
  updated_at timestamptz not null default now()
);
create table public.comic_shares (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id),
  revoked_at timestamptz
);
create table public.ventures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'draft',
  pause_reason text,
  updated_at timestamptz not null default now()
);
create table public.comic_safety_cases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null default 'report',
  reporter_id uuid references auth.users(id) on delete set null,
  reporter_fingerprint text check (reporter_fingerprint is null or reporter_fingerprint ~ '^[0-9a-f]{16,64}$'),
  report_day date default current_date,
  target jsonb,
  reason text not null default 'other',
  note text
);
-- As comic_safety.sql has it: one report per person, page and day.
create unique index comic_safety_cases_dedupe on public.comic_safety_cases
  (project_id, coalesce(reporter_id::text, reporter_fingerprint, ''), coalesce(target->>'path', ''), report_day) where kind = 'report';
create table public.project_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table public.telemetry_events (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null, event_type text not null, ip text, user_agent text);
create table public.access_invite_sends (id uuid primary key default gen_random_uuid(), to_email text not null);
create table public.comic_quarantine (
  path text primary key,
  quarantine_path text not null,
  user_id uuid references auth.users(id) on delete set null
);
create table public.user_feedback (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null, comment text);
create table public.waitlist_signups (id uuid primary key default gen_random_uuid(), email text not null);
-- Tables the app writes that predate any SQL file (no foreign key at all here).
create table public.chat_sync (key text primary key, user_id uuid not null, body jsonb);
create table public.coupon_definitions (id uuid primary key default gen_random_uuid(), code text, first_redeemed_by uuid references auth.users(id), last_redeemed_by uuid references auth.users(id));

-- The older social and coupon tables: their foreign keys have no ON DELETE in production (social_foundation.sql says
-- cascade, but the tables were there before it), so any row left behind refuses the delete of the auth user.
alter table public.profiles add constraint profiles_id_fkey foreign key (id) references auth.users(id);
create table public.comments (id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade, user_id uuid not null references auth.users(id), text text not null);
create table public.comment_likes (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), comment_id uuid not null references public.comments(id) on delete cascade);
create table public.follows (follower_id uuid not null references auth.users(id), following_id uuid not null references auth.users(id), primary key (follower_id, following_id));
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), actor_id uuid references public.profiles(id), type text not null);
create table public.coupons (code text primary key, is_redeemed boolean default false, redeemed_by uuid references auth.users(id));
create table public.coupon_assignments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, email text, redeemed_by uuid references auth.users(id), revoked_by uuid references auth.users(id));
create table public.coupon_redemption_events (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null, email text, coupon_code text not null);
create table public.email_log (id uuid primary key default gen_random_uuid(), to_email text not null, user_id uuid);
create table public.email_suppressions (email text primary key);
create table public.user_billing_prefs (user_id uuid primary key);

\ir ../user_space_docs.sql
\ir ../account_deletion.sql
\ir ../account_deletion.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'ada@example.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'ben@example.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'cy@example.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'dee@example.test'),
  ('00000000-0000-4000-8000-0000000000e5', 'eve@example.test'),
  ('00000000-0000-4000-8000-0000000000f6', 'fay@example.test');

-- Ada: two public Comic Studio comics (one moderation later forces private), one private, one already suspended by
-- moderation, an older public classic comic, a public Comic Studio comic a guard below refuses to list again, two
-- active links (one already revoked), an active and a draft venture. Ben is another account.
insert into public.projects (id, user_id, name, is_public, is_forced_private) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000a1', 'Harbor', true, false),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000a1', 'Tram', true, false),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-0000000000a1', 'Draft', false, false),
  ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000a1', 'Held', false, true),
  ('00000000-0000-4000-8000-000000000105', '00000000-0000-4000-8000-0000000000a1', 'Old classic', true, false),
  ('00000000-0000-4000-8000-000000000106', '00000000-0000-4000-8000-0000000000a1', 'Guarded', true, false),
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000b2', 'Bens', true, false);
update public.projects set state = '{"title": "Harbor"}' where id = '00000000-0000-4000-8000-000000000101';
insert into public.comic_docs (project_id, user_id) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000106', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000b2');
insert into public.comic_publications (id, project_id, user_id, status) values
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000a1', 'live'),
  ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000a1', 'live'),
  ('00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000a1', 'suspended'),
  ('00000000-0000-4000-8000-000000000304', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000b2', 'live');
insert into public.comic_shares (id, project_id, owner_id, revoked_at) values
  ('00000000-0000-4000-8000-000000000401', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000a1', null),
  ('00000000-0000-4000-8000-000000000402', '00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-0000000000a1', '2026-01-01'),
  ('00000000-0000-4000-8000-000000000403', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000b2', null);
insert into public.ventures (id, user_id, status) values
  ('00000000-0000-4000-8000-000000000501', '00000000-0000-4000-8000-0000000000a1', 'active'),
  ('00000000-0000-4000-8000-000000000502', '00000000-0000-4000-8000-0000000000a1', 'draft');

-- The production guards on listing: the classic publish gate (written before it, like production rows), and a stand-in
-- for any other guard that refuses to list one comic again (every projects guard raises 42501).
\ir ../classic_publish_gate_2026_11.sql
create function pg_temp.refuse_guarded() returns trigger language plpgsql as $$
begin
  if new.id = '00000000-0000-4000-8000-000000000106' and new.is_public and not coalesce(old.is_public, false) then
    raise exception 'refused by a guard' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger zz_refuse_guarded before update on public.projects for each row execute function pg_temp.refuse_guarded();

do $$
declare
  r record;
  ada constant uuid := '00000000-0000-4000-8000-0000000000a1';
  ben constant uuid := '00000000-0000-4000-8000-0000000000b2';
begin
  -- Request: everything public goes at once, and only Ada's.
  select * into r from public.account_deletion_request(ada);
  assert r.created and (r.deletion).status = 'scheduled', 'the first request is recorded';
  assert (r.deletion).notice_due and (r.deletion).renewal_due, 'the email and the plan are still owed';
  assert (r.deletion).purge_after >= (r.deletion).requested_at + interval '30 days'
    and (r.deletion).purge_after < (r.deletion).requested_at + interval '30 days 12 hours', 'the grace is 30 days, and the rest of the night before';
  assert ((r.deletion).purge_after at time zone 'utc')::date = (((r.deletion).requested_at + interval '30 days') at time zone 'utc')::date, 'the day the person is told stays the same';
  assert extract(hour from (r.deletion).purge_after at time zone 'utc') >= 12, 'due once that day has begun everywhere';
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000301') = 'suspended', 'live publication hidden';
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000304') = 'live', 'another account is untouched';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000101'), 'gallery listing hidden';
  assert (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000201'), 'another listing is untouched';
  assert (select revoked_at from public.comic_shares where id = '00000000-0000-4000-8000-000000000401') = (r.deletion).requested_at, 'active link revoked at the request instant';
  assert (select revoked_at from public.comic_shares where id = '00000000-0000-4000-8000-000000000403') is null, 'another link is untouched';
  assert (select status from public.ventures where id = '00000000-0000-4000-8000-000000000501') = 'paused', 'active venture paused';
  assert (select status from public.ventures where id = '00000000-0000-4000-8000-000000000502') = 'draft', 'a draft venture is left alone';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000105'), 'the classic listing is hidden too';
  assert (select jsonb_array_length(hidden->'publications') from public.account_deletions where user_id = ada) = 2, 'two publications recorded';
  assert (select hidden->'projects' from public.account_deletions where user_id = ada) @> '["00000000-0000-4000-8000-000000000101", "00000000-0000-4000-8000-000000000106"]'::jsonb
    and (select jsonb_array_length(hidden->'projects') from public.account_deletions where user_id = ada) = 3, 'the Comic Studio listings recorded';
  assert (select hidden->'classic' from public.account_deletions where user_id = ada) = '["00000000-0000-4000-8000-000000000105"]'::jsonb, 'the classic listing recorded apart';
  assert (select jsonb_array_length(hidden->'shares') from public.account_deletions where user_id = ada) = 1, 'only the active link recorded';

  -- A second request changes nothing and says so.
  select * into r from public.account_deletion_request(ada);
  assert not r.created, 'a second request returns the first';
  assert (select count(*) from public.account_deletions) = 1, 'still one row';

  -- A publish that was under way when she asked, or any later one, can't put anything back; Ben still can.
  begin
    update public.comic_publications set status = 'live' where id = '00000000-0000-4000-8000-000000000301';
    assert false, 'a publication went live during the grace';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.comic_publications (project_id, user_id, status) values ('00000000-0000-4000-8000-000000000103', ada, 'live');
    assert false, 'a first publish went live during the grace';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.projects set is_public = true where id = '00000000-0000-4000-8000-000000000101';
    assert false, 'a comic was listed during the grace';
  exception when insufficient_privilege then null;
  end;
  -- Nor can a share link be made or opened again. Ben's still can.
  begin
    insert into public.comic_shares (project_id, owner_id) values ('00000000-0000-4000-8000-000000000105', ada);
    assert false, 'a share link was made during the grace';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.comic_shares set revoked_at = null where id = '00000000-0000-4000-8000-000000000401';
    assert false, 'a share link was opened again during the grace';
  exception when insufficient_privilege then null;
  end;
  update public.comic_shares set revoked_at = now() where id = '00000000-0000-4000-8000-000000000403';
  update public.comic_shares set revoked_at = null where id = '00000000-0000-4000-8000-000000000403';
  -- A save meanwhile writes the draft into the row, as it does for any private comic.
  update public.projects set name = 'Harbor, a draft', state = '{"title": "Harbor, a draft"}' where id = '00000000-0000-4000-8000-000000000101';
  update public.comic_publications set status = 'unpublished' where id = '00000000-0000-4000-8000-000000000304';
  update public.comic_publications set status = 'live' where id = '00000000-0000-4000-8000-000000000304';

  -- Meanwhile moderation forces Tram private: the cancel must not bring it back.
  update public.projects set is_forced_private = true where id = '00000000-0000-4000-8000-000000000102';

  select * into r from public.account_deletion_cancel(ada);
  assert r.cancelled and not r.renewal_stopped, 'the cancel is accepted, with the classic gate and a refusing guard in place';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000105'), 'a classic comic is never made public again';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000106'), 'a listing a guard refuses stays unlisted';
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000301') = 'live', 'Harbor is back';
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000302') = 'suspended', 'a forced-private comic stays hidden';
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000303') = 'suspended', 'a moderation suspension is never lifted';
  assert (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000101'), 'Harbor listed again';
  assert (select name = 'Harbor' and state = '{"title": "Harbor"}'::jsonb from public.projects where id = '00000000-0000-4000-8000-000000000101'), 'the listing says what it said, not what the draft says';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000102'), 'a forced-private listing stays off';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000103'), 'a private comic stays private';
  assert (select revoked_at from public.comic_shares where id = '00000000-0000-4000-8000-000000000401') is null, 'the link works again';
  assert (select revoked_at from public.comic_shares where id = '00000000-0000-4000-8000-000000000402') = '2026-01-01', 'a link revoked before stays revoked';
  assert (select status from public.ventures where id = '00000000-0000-4000-8000-000000000501') = 'active', 'the venture runs again';
  assert not exists (select 1 from public.account_deletions where user_id = ada), 'the request is forgotten';
  select * into r from public.account_deletion_cancel(ada);
  assert r.cancelled, 'a cancel with nothing to cancel is a no-op';

  -- A hold that came and was lifted inside the grace: like anybody's comic after a hold, its owner publishes it again.
  perform public.account_deletion_request(ada);
  insert into public.project_moderation_actions (project_id, owner_user_id, action) values
    ('00000000-0000-4000-8000-000000000101', ada, 'force_private'), ('00000000-0000-4000-8000-000000000101', ada, 'approve_republish');
  perform public.account_deletion_cancel(ada);
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000301') = 'suspended', 'a comic moderation acted on is not put back by a cancel';
  assert not (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000101'), 'nor listed again';
  delete from public.project_moderation_actions;
  update public.comic_publications set status = 'live' where id = '00000000-0000-4000-8000-000000000301';
  update public.projects set is_public = true where id = '00000000-0000-4000-8000-000000000101';
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000301') = 'live', 'the owner publishes again once the account is kept';

  -- What takes nothing down keeps nothing down: a closed appeal, a restored page, a refused publish, a page withheld from
  -- the draft alone. A withheld page whose public copy went does.
  perform public.account_deletion_request(ada);
  insert into public.project_moderation_actions (project_id, owner_user_id, action, metadata)
    select '00000000-0000-4000-8000-000000000101', ada, x, '{"effects": ["verdict_x", "quarantined"]}'
      from unnest(array['appeal', 'appeal_resolved', 'restore_page', 'publish_blocked', 'withhold_page']) x;
  perform public.account_deletion_cancel(ada);
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000301') = 'live', 'a record that took nothing down does not keep the comic hidden';
  assert (select is_public from public.projects where id = '00000000-0000-4000-8000-000000000101'), 'nor unlisted';
  delete from public.project_moderation_actions;
  perform public.account_deletion_request(ada);
  insert into public.project_moderation_actions (project_id, owner_user_id, action, metadata) values
    ('00000000-0000-4000-8000-000000000101', ada, 'withhold_page', '{"effects": ["verdict_x", "public_copy_removed", "paused"]}');
  perform public.account_deletion_cancel(ada);
  assert (select status from public.comic_publications where id = '00000000-0000-4000-8000-000000000301') = 'suspended', 'a comic with a page taken down stays hidden';
  delete from public.project_moderation_actions;
  update public.comic_publications set status = 'live' where id = '00000000-0000-4000-8000-000000000301';
  update public.projects set is_public = true where id = '00000000-0000-4000-8000-000000000101';

  -- Claim: nothing is due inside the grace.
  perform public.account_deletion_request(ada);
  assert not exists (select 1 from public.account_deletion_claim(2, 900)), 'nothing due inside the grace';
  update public.account_deletions set requested_at = now() - interval '31 days', purge_after = now() - interval '1 day' where user_id = ada;
  select * into r from public.account_deletion_claim(2, 900);
  assert r.user_id = ada and r.status = 'purging' and r.attempts = 1 and r.lease_until > now(), 'a due row is claimed and leased';
  assert not exists (select 1 from public.account_deletion_claim(2, 900)), 'a leased row is not claimed twice';
  update public.account_deletions set lease_until = now() - interval '1 second' where user_id = ada;
  select * into r from public.account_deletion_claim(2, 900);
  assert r.user_id = ada and r.attempts = 2, 'an expired lease is taken back (a pass that crashed resumes)';

  -- Too late to cancel once purging.
  select * into r from public.account_deletion_cancel(ada);
  assert not r.cancelled, 'no cancel while purging';
  assert exists (select 1 from public.account_deletions where user_id = ada), 'the row stays';

  -- purge_rows only for a purging row.
  begin
    perform public.account_deletion_purge_rows(ben);
    assert false, 'purge_rows ran for an account that never asked';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Safety records: Ada and Cy reported the same page of Ben's comic (Ada with a note); Ben reported Ada's; both had
-- images held.
insert into public.comic_safety_cases (project_id, reporter_id, target, note) values
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000a1', '{"path":"page/3"}', 'synthetic report note'),
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000c3', '{"path":"page/3"}', null);
insert into public.comic_safety_cases (project_id, reporter_id, note) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000b2', 'another synthetic note');
insert into public.comic_quarantine (path, quarantine_path, user_id) values
  ('u/00000000-0000-4000-8000-0000000000a1/p/x/img/1.webp', 'q/00000000-0000-4000-8000-0000000000a1/x/1.webp', '00000000-0000-4000-8000-0000000000a1'),
  ('u/00000000-0000-4000-8000-0000000000b2/p/y/img/2.webp', 'q/00000000-0000-4000-8000-0000000000b2/y/2.webp', '00000000-0000-4000-8000-0000000000b2');
insert into public.telemetry_events (user_id, event_type, ip, user_agent) values
  ('00000000-0000-4000-8000-0000000000a1', 'view', '192.0.2.1', 'synthetic browser'),
  ('00000000-0000-4000-8000-0000000000b2', 'view', '192.0.2.2', 'synthetic browser');
insert into public.access_invite_sends (to_email) values ('Ada@example.test'), ('ben@example.test');
insert into public.user_feedback (user_id, comment) values ('00000000-0000-4000-8000-0000000000a1', 'synthetic note');
insert into public.chat_sync (key, user_id) values ('session:1', '00000000-0000-4000-8000-0000000000a1'), ('session:2', '00000000-0000-4000-8000-0000000000b2');
insert into public.user_space_docs (user_id, doc_id, kind, encrypted_data, iv) values
  ('00000000-0000-4000-8000-0000000000a1', 'board-1', 'board', 'x', 'y'), ('00000000-0000-4000-8000-0000000000b2', 'board-1', 'board', 'x', 'y');
insert into public.waitlist_signups (email) values ('ADA@example.test'), ('ben@example.test');
insert into public.coupon_definitions (code, first_redeemed_by, last_redeemed_by)
  values ('SYNTH', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2');

-- What Ada and Ben left with each other.
insert into public.profiles (id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2') on conflict do nothing;
insert into public.comments (id, project_id, user_id, text) values
  ('00000000-0000-4000-8000-000000000601', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000a1', 'from Ada'),
  ('00000000-0000-4000-8000-000000000602', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-0000000000b2', 'from Ben'),
  ('00000000-0000-4000-8000-000000000603', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000b2', 'Ben on Harbor');
insert into public.comment_likes (user_id, comment_id) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000602'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000602'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000601');
insert into public.follows (follower_id, following_id) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000c3');
insert into public.notifications (user_id, actor_id, type) values
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a1', 'like'),
  ('00000000-0000-4000-8000-0000000000b2', null, 'system'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2', 'follow');
insert into public.coupons (code, is_redeemed, redeemed_by) values ('OLD', true, '00000000-0000-4000-8000-0000000000a1');
insert into public.coupon_assignments (user_id, email, redeemed_by, revoked_by) values
  ('00000000-0000-4000-8000-0000000000b2', null, '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1'),
  (null, 'Ada@example.test', null, null),
  (null, 'ben@example.test', null, null);
insert into public.coupon_redemption_events (user_id, email, coupon_code) values
  ('00000000-0000-4000-8000-0000000000a1', 'ada@example.test', 'OLD'), ('00000000-0000-4000-8000-0000000000b2', 'ben@example.test', 'OLD');
insert into public.email_log (to_email, user_id) values
  ('ada@example.test', '00000000-0000-4000-8000-0000000000a1'), ('ADA@example.test', null), ('ben@example.test', null);
insert into public.email_suppressions values ('ada@example.test');
insert into public.user_billing_prefs values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2');

do $$
declare
  ada constant uuid := '00000000-0000-4000-8000-0000000000a1';
  n integer;
begin
  n := public.account_deletion_purge_rows(ada);
  assert n > 0, 'purge_rows touched the account''s tables';
  assert not exists (select 1 from public.projects where user_id = ada), 'projects gone';
  assert not exists (select 1 from public.comic_publications where user_id = ada), 'publications gone';
  assert not exists (select 1 from public.comic_shares where owner_id = ada), 'links gone';
  assert not exists (select 1 from public.user_feedback where user_id = ada), 'feedback gone';
  assert not exists (select 1 from public.chat_sync where user_id = ada), 'synced chats gone (a table with no foreign key)';
  assert exists (select 1 from public.chat_sync where key = 'session:2'), 'Ben''s chats stay';
  assert (select count(*) from public.user_space_docs) = 1 and not exists (select 1 from public.user_space_docs where user_id = ada), 'only Ada''s boards go';
  assert (select count(*) from public.waitlist_signups) = 1 and exists (select 1 from public.waitlist_signups where email = 'ben@example.test'), 'only Ada''s sign-up goes';
  assert (select first_redeemed_by from public.coupon_definitions where code = 'SYNTH') is null, 'Ada leaves the coupon record';
  assert (select last_redeemed_by from public.coupon_definitions where code = 'SYNTH') is not null, 'Ben stays on it';
  assert exists (select 1 from public.projects where user_id = '00000000-0000-4000-8000-0000000000b2'), 'Ben keeps his comic';
  assert (select count(*) from public.comic_safety_cases) = 2, 'both reports on Ben''s comic stay, the case about Ada''s own comic went with it';
  assert not exists (select 1 from public.comic_safety_cases where reporter_id = ada or note is not null), 'Ada''s report stays without her name and her note';
  assert (select count(*) from public.telemetry_events) = 2 and (select count(*) from public.telemetry_events where ip is not null or user_agent is not null) = 1, 'her events stay as counts, without where they came from';
  assert (select count(*) from public.access_invite_sends) = 1, 'invitations sent to her address go';
  assert not exists (select 1 from public.comic_quarantine where user_id = ada), 'Ada''s quarantine map goes with her held images';
  assert exists (select 1 from public.comic_quarantine where user_id = '00000000-0000-4000-8000-0000000000b2'), 'Ben''s stays';
  assert (select purge_step from public.account_deletions where user_id = ada) = 'rows', 'progress recorded';
  assert (select count(*) from public.comments) = 1 and (select text from public.comments) = 'from Ben', 'only Ben''s comment on his own comic is left';
  assert (select count(*) from public.comment_likes) = 1, 'Ada''s like and the likes on her comment are gone, Ben''s stays';
  assert (select count(*) from public.follows) = 1 and not exists (select 1 from public.follows where ada in (follower_id, following_id)), 'nobody follows her, she follows nobody';
  assert (select count(*) from public.notifications) = 1 and (select type from public.notifications) = 'system', 'the notifications she caused and got are gone';
  assert (select is_redeemed and redeemed_by is null from public.coupons where code = 'OLD'), 'the old coupon stays used, by nobody';
  assert (select count(*) from public.coupon_assignments) = 2 and not exists (select 1 from public.coupon_assignments where redeemed_by = ada or revoked_by = ada), 'the coupon offered to her address goes, the others stay';
  assert (select count(*) from public.coupon_redemption_events) = 2 and not exists (select 1 from public.coupon_redemption_events where email ilike 'ada@%'), 'the record of use stays without her address';
  assert (select count(*) from public.email_log) = 1 and (select to_email from public.email_log) = 'ben@example.test', 'mail logged to her address goes, with or without the account';
  assert (select count(*) from public.email_suppressions) = 1, 'nobody writes to her address again';
  assert (select count(*) from public.user_billing_prefs) = 1 and not exists (select 1 from public.user_billing_prefs where user_id = ada), 'only her billing choices go';
  -- Running it again is harmless (a crash after the rows, before the auth user).
  perform public.account_deletion_purge_rows(ada);

  -- The auth user goes last and takes the request row with it.
  delete from auth.users where id = ada;
  assert not exists (select 1 from public.account_deletions where user_id = ada), 'the request row went with the account';

  -- Cy, who reported the same page on the same day, can go as well.
  insert into public.account_deletions (user_id, status, requested_at, purge_after) values
    ('00000000-0000-4000-8000-0000000000c3', 'purging', now() - interval '31 days', now() - interval '1 day');
  perform public.account_deletion_purge_rows('00000000-0000-4000-8000-0000000000c3');
  delete from auth.users where id = '00000000-0000-4000-8000-0000000000c3';
  assert (select count(*) from public.comic_safety_cases where reporter_id is null) = 2, 'both reports still count as two';
end $$;

-- An evening in Los Angeles: the day named in the email is not over before it has begun there.
do $$
declare v_due timestamptz;
begin
  v_due := greatest(timestamptz '2026-12-31 03:00+00' + interval '30 days',
    date_trunc('day', (timestamptz '2026-12-31 03:00+00' + interval '30 days') at time zone 'utc') at time zone 'utc' + interval '12 hours');
  assert v_due = timestamptz '2027-01-30 12:00+00' and v_due at time zone 'America/Los_Angeles' > timestamp '2027-01-30 00:00'
    and v_due at time zone 'Pacific/Honolulu' > timestamp '2027-01-30 00:00', 'due only after January 30 has begun there';
end $$;

-- Fairness: two accounts whose purge keeps failing never hold every slot, and a backed-off lease is waited out.
do $$
declare
  dee constant uuid := '00000000-0000-4000-8000-0000000000d4';
  eve constant uuid := '00000000-0000-4000-8000-0000000000e5';
  fay constant uuid := '00000000-0000-4000-8000-0000000000f6';
  r record;
  n integer;
begin
  insert into public.account_deletions (user_id, status, requested_at, purge_after, attempts, lease_until) values
    (dee, 'purging', now() - interval '70 days', now() - interval '40 days', 9, now() - interval '1 second'),
    (eve, 'purging', now() - interval '70 days', now() - interval '40 days', 9, now() - interval '1 second'),
    (fay, 'scheduled', now() - interval '31 days', now() - interval '1 day', 0, null);
  select * into r from public.account_deletion_claim(1, 900);
  assert r.user_id = fay, 'an account not yet tried goes before two that keep failing';
  -- Dee's last failure backed off for hours: only Eve's lease has run out.
  update public.account_deletions set lease_until = now() + interval '4 hours' where user_id = dee;
  select count(*) into n from public.account_deletion_claim(2, 900);
  assert n = 1 and (select lease_until > now() from public.account_deletions where user_id = eve), 'a backed-off row waits out its lease';
  delete from public.account_deletions where user_id in (dee, eve, fay);
end $$;

-- A database without the ventures table still takes requests.
drop table public.ventures;
do $$
declare r record;
begin
  select * into r from public.account_deletion_request('00000000-0000-4000-8000-0000000000d4');
  assert r.created, 'a missing table is skipped';
  assert (select hidden->'ventures' from public.account_deletions where user_id = '00000000-0000-4000-8000-0000000000d4') = '[]'::jsonb, 'nothing recorded for it';
end $$;

-- Nobody but the server.
do $$
declare
  priv text;
  fn text;
begin
  foreach priv in array array['select', 'insert', 'update', 'delete'] loop
    assert not has_table_privilege('anon', 'public.account_deletions', priv), format('anon holds %s', priv);
    assert not has_table_privilege('authenticated', 'public.account_deletions', priv), format('authenticated holds %s', priv);
  end loop;
  assert has_table_privilege('service_role', 'public.account_deletions', 'update'), 'service_role can work the queue';
  assert (select relrowsecurity from pg_class where oid = 'public.account_deletions'::regclass), 'RLS is on';
  assert not has_function_privilege('authenticated', 'public.account_deletion_guard()', 'execute')
    and not has_function_privilege('anon', 'public.account_deletion_guard()', 'execute'), 'the guard is not callable';
  foreach fn in array array['public.account_deletion_request(uuid,integer)', 'public.account_deletion_cancel(uuid)',
      'public.account_deletion_claim(integer,integer)', 'public.account_deletion_purge_rows(uuid)'] loop
    assert not has_function_privilege('anon', fn, 'execute'), format('anon can run %s', fn);
    assert not has_function_privilege('authenticated', fn, 'execute'), format('authenticated can run %s', fn);
    assert has_function_privilege('service_role', fn, 'execute'), format('service_role cannot run %s', fn);
  end loop;
end $$;

-- Dee is still leaving. Eve, signed in, tries to list a comic in Dee's name: refused by the table's own rules, in the same
-- words as for anybody else. Dee, who may know, is told why; and her private comics still save.
-- (The classic gate refuses some of this first, for everybody alike; it is out of the way here.)
drop trigger projects_guard_classic_publish on public.projects;
alter table public.projects enable row level security;
create policy "own projects" on public.projects for all using (auth.uid() = user_id);
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e5","role":"authenticated"}', false);
do $$
declare
  said text;
  dee constant uuid := '00000000-0000-4000-8000-0000000000d4';
  ben constant uuid := '00000000-0000-4000-8000-0000000000b2';
  who uuid;
begin
  foreach who in array array[dee, ben] loop
    begin
      insert into public.projects (user_id, name, is_public) values (who, 'Not mine', true);
      assert false, 'a comic was made in somebody else''s name';
    exception when insufficient_privilege then
      get stacked diagnostics said = message_text;
      assert said like 'new row violates row-level security policy%', format('a stranger learns something: %s', said);
    end;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', dee, 'role', 'authenticated')::text, false);
  begin
    insert into public.projects (user_id, name, is_public) values (dee, 'Mine', true);
    assert false, 'an account that is leaving listed a comic';
  exception when insufficient_privilege then
    get stacked diagnostics said = message_text;
    assert said like 'This account is set to be deleted%', said;
  end;
  insert into public.projects (user_id, name) values (dee, 'Mine');
end $$;
reset role;

\echo ACCOUNT_DELETION_OK

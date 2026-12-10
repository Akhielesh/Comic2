-- Sign in with Apple (docs/features/sign-in-with-apple.md). Apply after member_referrals.sql, before turning the
-- Apple keys on: /api/auth/apple/status stays disabled until these objects answer. Additive and idempotent.
begin;

-- 1. Short-lived sign-in state, the same shape as google_login_flows. Its own table, so a Google grant can never be
--    redeemed as an Apple one (or the other way round).
create table if not exists public.apple_login_flows (
  id_hash text primary key check (id_hash ~ '^[0-9a-f]{64}$'),
  stage text not null check (stage in ('authorize', 'complete')),
  browser_challenge text not null check (browser_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  ciphertext text not null,
  iv text not null,
  expires_at timestamptz not null
);
create index if not exists apple_login_flows_expiry on public.apple_login_flows(expires_at);
alter table public.apple_login_flows enable row level security;
revoke all on public.apple_login_flows from public, anon, authenticated;
grant select, insert, delete on public.apple_login_flows to service_role;

-- 2. The verified Apple subject, bound atomically with its Auth row (as google_login_private.subjects).
create schema if not exists apple_login_private;
revoke all on schema apple_login_private from public, anon, authenticated;
create table if not exists apple_login_private.subjects (
  subject text primary key check (length(subject) between 1 and 255),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table apple_login_private.subjects enable row level security;
revoke all on apple_login_private.subjects from public, anon, authenticated;

-- 3. Apple's refresh token, encrypted by the backend (AES-256-GCM, lib/secureStore.ts), one per Apple client
--    ('web' = the Services ID, 'app' = the iOS bundle ID). Kept only so the account's Apple authorization can be
--    revoked when the account is deleted, as Apple requires. Rows go with the Auth row: revoke first, then delete.
create table if not exists apple_login_private.tokens (
  user_id uuid not null references auth.users(id) on delete cascade,
  client text not null check (client in ('web', 'app')),
  ciphertext text not null,
  iv text not null,
  saved_at timestamptz not null default now(),
  primary key (user_id, client)
);
alter table apple_login_private.tokens enable row level security;
revoke all on apple_login_private.tokens from public, anon, authenticated;

-- 4. Referrals by Apple sign-up: the method check gains 'apple', and Apple carries a proof like Google. The two old
--    checks are replaced by wider ones; every email and Google row satisfies both, and both are found by what they
--    say, not by their generated names.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.member_referral_signups'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%method%' and pg_get_constraintdef(oid) not like '%apple%'
  loop
    execute format('alter table public.member_referral_signups drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_referral_signups'::regclass
                 and conname = 'member_referral_signups_method_known') then
    alter table public.member_referral_signups add constraint member_referral_signups_method_known
      check (method in ('email', 'google', 'apple'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_referral_signups'::regclass
                 and conname = 'member_referral_signups_proof_known') then
    alter table public.member_referral_signups add constraint member_referral_signups_proof_known
      check ((method in ('google', 'apple')) = (proof_id is not null));
  end if;
end $$;

-- 5. Only the backend can supply raw_app_meta_data on user creation (as google_login_private.bind_new_account).
create or replace function apple_login_private.bind_new_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  subject_value text := new.raw_app_meta_data->>'dreamstream_apple_sub';
  invite_code text := new.raw_app_meta_data->>'dreamstream_referral_code';
begin
  if subject_value is null then return new; end if;
  insert into apple_login_private.subjects(subject, user_id) values (subject_value, new.id);
  if invite_code ~ '^[a-f0-9]{32}$' then
    insert into public.member_referral_signups(member_id, referrer_id, method, proof_id, verified_at)
    select new.id, l.owner_id, 'apple', new.id, new.email_confirmed_at
    from public.member_referral_links l where l.code = invite_code and l.owner_id <> new.id
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function apple_login_private.bind_new_account() from public, anon, authenticated;
create or replace trigger bind_dreamstream_apple_identity after insert on auth.users
for each row when (new.raw_app_meta_data ? 'dreamstream_apple_sub')
execute function apple_login_private.bind_new_account();

-- 6. Return only the account that owns this subject. An unbound email match returns just a conflict flag.
create or replace function public.lookup_apple_login(p_subject text, p_email text)
returns table(bound_id uuid, login_email text, email_in_use boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text, exists(select 1 from auth.users e where lower(e.email) = lower(p_email) and e.deleted_at is null)
  from (values (1)) as seed(dummy) left join apple_login_private.subjects a on a.subject = p_subject
  left join auth.users u on u.id = a.user_id and u.deleted_at is null;
$$;
revoke all on function public.lookup_apple_login(text, text) from public, anon, authenticated;
grant execute on function public.lookup_apple_login(text, text) to service_role;

-- 7. Keep the newest refresh token for a client, only for the account that owns the subject.
create or replace function public.save_apple_login_token(p_user uuid, p_subject text, p_client text, p_ciphertext text, p_iv text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_client not in ('web', 'app') or coalesce(p_ciphertext, '') = '' or coalesce(p_iv, '') = '' then return false; end if;
  if not exists (select 1 from apple_login_private.subjects s where s.subject = p_subject and s.user_id = p_user) then return false; end if;
  insert into apple_login_private.tokens(user_id, client, ciphertext, iv, saved_at)
  values (p_user, p_client, p_ciphertext, p_iv, now())
  on conflict (user_id, client) do update set ciphertext = excluded.ciphertext, iv = excluded.iv, saved_at = excluded.saved_at;
  return true;
end $$;
revoke all on function public.save_apple_login_token(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_apple_login_token(uuid, text, text, text, text) to service_role;

-- 8. The tokens to revoke when an account is deleted.
create or replace function public.apple_login_tokens(p_user uuid)
returns table(client text, ciphertext text, iv text)
language sql stable security definer set search_path = '' as $$
  select t.client, t.ciphertext, t.iv from apple_login_private.tokens t where t.user_id = p_user order by t.client;
$$;
revoke all on function public.apple_login_tokens(uuid) from public, anon, authenticated;
grant execute on function public.apple_login_tokens(uuid) to service_role;
commit;

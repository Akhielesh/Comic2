\set ON_ERROR_STOP 1
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists raw_app_meta_data jsonb;
alter table auth.users add column if not exists deleted_at timestamptz;
\ir ../member_referrals.sql
\ir ../google_login_accounts.sql
\ir ../apple_login.sql
\ir ../apple_login.sql
do $$
declare
  owner uuid:=gen_random_uuid(); member uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  google_member uuid:=gen_random_uuid(); plain uuid:=gen_random_uuid(); invite text;
begin
  insert into auth.users(id,email,email_confirmed_at) values(owner,'old@example.test',now());
  select code into invite from public.member_referral_summary(owner);

  -- A new Apple account binds its subject atomically and records the referral as an Apple sign-up.
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values(member,'x1y2@privaterelay.appleid.com',now(),
    jsonb_build_object('provider','email','dreamstream_apple_sub','001234.apple-sub','dreamstream_referral_code',invite));
  assert (select bound_id=member and login_email='x1y2@privaterelay.appleid.com' from public.lookup_apple_login('001234.apple-sub','x1y2@privaterelay.appleid.com'));
  assert (select count(*)=1 from public.member_referral_signups where member_id=member and method='apple' and proof_id=member and verified_at is not null);
  assert (select verified_signups=1 from public.member_referral_summary(owner));

  -- An unbound email match is only a conflict flag; a Google subject is never an Apple one.
  assert (select bound_id is null and email_in_use from public.lookup_apple_login('other-sub','OLD@example.test'));
  assert (select bound_id is null and not email_in_use from public.lookup_apple_login('other-sub','nobody@example.test'));

  -- Google sign-ups and their referrals still work after the referral checks were widened.
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values(google_member,'g@example.test',now(),
    jsonb_build_object('dreamstream_google_sub','google-1','dreamstream_referral_code',invite));
  assert (select method='google' from public.member_referral_signups where member_id=google_member);
  assert (select bound_id is null from public.lookup_apple_login('google-1','g@example.test'));
  begin
    insert into public.member_referral_signups(member_id,referrer_id,method) values(plain,owner,'apple');
    raise exception 'apple referral without proof accepted';
  exception when check_violation or foreign_key_violation then null;
  end;
  begin
    insert into public.member_referral_signups(member_id,referrer_id,method,proof_id) values(owner,owner,'facebook',gen_random_uuid());
    raise exception 'unknown referral method accepted';
  exception when check_violation then null;
  end;

  -- One subject, one account.
  begin
    insert into auth.users(id,email,raw_app_meta_data) values(other_id,'dup@example.test','{"dreamstream_apple_sub":"001234.apple-sub"}');
    raise exception 'duplicate subject accepted';
  exception when unique_violation then null;
  end;
  assert not exists(select 1 from auth.users where id=other_id);

  -- User-editable metadata cannot bind a subject.
  insert into auth.users(id,email,raw_user_meta_data) values(plain,'plain@example.test','{"dreamstream_apple_sub":"fake"}');
  assert (select bound_id is null from public.lookup_apple_login('fake','plain@example.test'));

  -- Refresh tokens: only for the account that owns the subject, one per client, newest wins.
  assert public.save_apple_login_token(member,'001234.apple-sub','web','c1','i1');
  assert public.save_apple_login_token(member,'001234.apple-sub','web','c2','i2');
  assert public.save_apple_login_token(member,'001234.apple-sub','app','c3','i3');
  assert not public.save_apple_login_token(plain,'001234.apple-sub','web','c4','i4');
  assert not public.save_apple_login_token(member,'001234.apple-sub','tv','c5','i5');
  assert not public.save_apple_login_token(member,'001234.apple-sub','web','','i6');
  assert (select array_agg(client||':'||ciphertext order by client)=array['app:c3','web:c2'] from public.apple_login_tokens(member));
  assert not exists(select 1 from public.apple_login_tokens(plain));

  -- Deleting the account takes its binding and tokens with it.
  delete from auth.users where id=member;
  assert not exists(select 1 from apple_login_private.subjects where user_id=member);
  assert not exists(select 1 from apple_login_private.tokens where user_id=member);

  -- Only the backend reaches any of it.
  assert not has_function_privilege('authenticated','public.lookup_apple_login(text,text)','EXECUTE');
  assert not has_function_privilege('anon','public.lookup_apple_login(text,text)','EXECUTE');
  assert has_function_privilege('service_role','public.lookup_apple_login(text,text)','EXECUTE');
  assert not has_function_privilege('authenticated','public.save_apple_login_token(uuid,text,text,text,text)','EXECUTE');
  assert not has_function_privilege('anon','public.apple_login_tokens(uuid)','EXECUTE');
  assert has_function_privilege('service_role','public.apple_login_tokens(uuid)','EXECUTE');
  assert not has_schema_privilege('authenticated','apple_login_private','USAGE');
  assert not has_table_privilege('authenticated','public.apple_login_flows','SELECT');
  assert not has_table_privilege('anon','public.apple_login_flows','INSERT');
  assert has_table_privilege('service_role','public.apple_login_flows','DELETE');
end $$;
\echo APPLE_LOGIN_OK

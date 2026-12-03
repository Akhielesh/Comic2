\set ON_ERROR_STOP 1
-- The wake tick: no GET without wake_url or a due job, one GET per tick while wakes make progress, and none after three
-- wakes that changed nothing, until the queue moves again. pg_net's http_get is a stand-in that records each call.
alter table auth.users add column if not exists email_confirmed_at timestamptz;
create or replace function net.http_get(
  url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000
) returns bigint language plpgsql as $$
begin
  insert into net.calls (url) values (url);
  return 1;
end $$;
\ir ../waitlist_signups.sql
\ir ../email_system.sql
\ir ../email_lifecycle.sql
\ir ../email_lifecycle_wake.sql
\ir ../email_lifecycle_wake.sql
\ir ../email_lifecycle.sql

do $$
declare
  gets integer;
  claimed public.email_lifecycle_jobs;
begin
  assert not has_function_privilege('anon','public.email_lifecycle_wake_tick()','execute');
  assert not has_function_privilege('authenticated','public.email_lifecycle_wake_tick()','execute');
  assert not has_table_privilege('authenticated','public.email_lifecycle_wake','select');
  assert (select count(*) from public.email_lifecycle_wake)=1, 'one singleton row, applied twice';

  -- No wake_url: off, even with a due job.
  insert into public.waitlist_signups(email,kind,mail_requested_at) values('due@example.test','access',now());
  assert public.email_lifecycle_wake_tick()='off';
  update public.email_lifecycle_settings set wake_url='https://api.example.test/api/health';

  -- A due job nobody drains: three wakes, then held with no further GET.
  assert public.email_lifecycle_wake_tick()='woke';
  assert public.email_lifecycle_wake_tick()='woke';
  assert public.email_lifecycle_wake_tick()='woke';
  assert public.email_lifecycle_wake_tick()='held';
  assert public.email_lifecycle_wake_tick()='held';
  select count(*) into gets from net.calls where url='https://api.example.test/api/health';
  assert gets=3, 'three wakes that changed nothing, then no GET: ' || gets;
  assert (select held_since is not null from public.email_lifecycle_wake);

  -- The queue moves (a request claimed the job and it is due again after a lease lapse): wakes resume.
  select * into claimed from public.claim_lifecycle_email();
  update public.email_lifecycle_jobs set lease_until=now()-interval '1 minute' where id=claimed.id;
  assert public.email_lifecycle_wake_tick()='woke';
  assert (select held_since is null and idle_wakes=0 from public.email_lifecycle_wake);
  select count(*) into gets from net.calls;
  assert gets=4;

  -- A new job also counts as the queue moving.
  assert public.email_lifecycle_wake_tick()='woke';
  assert public.email_lifecycle_wake_tick()='woke';
  assert public.email_lifecycle_wake_tick()='held';
  insert into public.waitlist_signups(email,kind,mail_requested_at) values('second@example.test','access',now());
  assert public.email_lifecycle_wake_tick()='woke';

  -- Nothing due: idle, no GET, no write.
  update public.email_lifecycle_jobs set state='skipped', lease_id=null, lease_until=null;
  select count(*) into gets from net.calls;
  assert public.email_lifecycle_wake_tick()='idle';
  assert (select count(*) from net.calls)=gets;
end $$;
\echo EMAIL_LIFECYCLE_WAKE_OK

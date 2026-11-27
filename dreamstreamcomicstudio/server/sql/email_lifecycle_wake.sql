-- Apply after email_lifecycle.sql. Additive and idempotent; it can run twice. It changes no job and sends no mail.
--
-- The optional wake (pg_cron + pg_net, wake_url set) GETs the API's /api/health every five minutes while a lifecycle
-- job is due, so a sleeping container wakes and drains the queue. If the API cannot drain it (a claim error, an old
-- API with a dormant mailer), the job stays due and the wake kept the container awake forever. This puts a stop on it:
--
--   * Each tick takes a mark of the queue: count(*) + sum(attempts) over every job. A claim, a new job or a removed
--     one moves it; a queue nobody works on keeps it.
--   * Before each GET, a mark equal to the one at the previous wake counts as an idle wake (that wake changed nothing).
--     At three idle wakes in a row the tick holds: no GET until the queue moves again (a real request drained a job, a
--     new job arrived, an operator requeued one). Then it wakes again, with three more tries.
--   * Nothing is due: no GET and no write.
--
-- A healthy API empties the due set on the first wake and the tick goes quiet on its own. A dormant one
-- (services/lifecycleEmail.ts) claims nothing and leaves fresh jobs for a configured runner, so this hold is what stops
-- it being woken for them.
begin;
create table if not exists public.email_lifecycle_wake (
  id boolean primary key default true check (id),
  last_mark bigint,
  idle_wakes integer not null default 0 check (idle_wakes >= 0),
  last_wake_at timestamptz,
  held_since timestamptz
);
insert into public.email_lifecycle_wake(id) values(true) on conflict do nothing;
alter table public.email_lifecycle_wake enable row level security;
revoke all on public.email_lifecycle_wake from public, anon, authenticated;
grant select on public.email_lifecycle_wake to service_role;

-- 'off' (no wake_url), 'idle' (nothing due), 'woke' (one GET issued), 'held' (three wakes changed nothing).
create or replace function public.email_lifecycle_wake_tick() returns text
language plpgsql set search_path = '' as $$
declare
  v_url text;
  v_mark bigint;
  v_state public.email_lifecycle_wake;
  v_idle integer;
begin
  select s.wake_url into v_url from public.email_lifecycle_settings s where s.id;
  if v_url is null then return 'off'; end if;
  if not exists(select 1 from public.email_lifecycle_jobs j
      where (j.state='queued' and j.available_at<=now()) or (j.state='sending' and j.lease_until<now())) then
    return 'idle';
  end if;
  select count(*) + coalesce(sum(j.attempts),0) into v_mark from public.email_lifecycle_jobs j;
  insert into public.email_lifecycle_wake(id) values(true) on conflict do nothing;
  select * into v_state from public.email_lifecycle_wake w where w.id for update;
  v_idle := case when v_state.last_mark is not distinct from v_mark then v_state.idle_wakes + 1 else 0 end;
  if v_idle >= 3 then
    -- Held: written once when it starts, then nothing until the queue moves.
    if v_state.held_since is null then
      update public.email_lifecycle_wake set idle_wakes=v_idle, held_since=now() where id;
    end if;
    return 'held';
  end if;
  perform net.http_get(url := v_url);
  update public.email_lifecycle_wake set last_mark=v_mark, idle_wakes=v_idle, last_wake_at=now(), held_since=null where id;
  return 'woke';
end $$;
revoke all on function public.email_lifecycle_wake_tick() from public, anon, authenticated;

do $$
begin
  if exists(select 1 from pg_extension where extname='pg_cron')
    and exists(select 1 from pg_extension where extname='pg_net') then
    -- Same job name: this replaces the unguarded command email_lifecycle.sql scheduled.
    perform cron.schedule('dreamstream-email-wake', '*/5 * * * *', 'select public.email_lifecycle_wake_tick()');
  end if;
end $$;
commit;

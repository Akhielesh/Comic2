-- Classic comics are never made public again (publish gate on every path, 2026-11). ASK-FIRST.
--
-- Apply after comic_security_guard_2026_10.sql, on the "Comic" project, once the owner agrees. Idempotent (create or
-- replace / drop trigger if exists), changes no data, grants or tables. Tested by
-- server/sql/tests/classic_publish_gate.test.sql.
--
-- Only Comic Studio comics (a comic_docs row) pass the publish check and get a rating, and they publish through the
-- server. A classic comic (no comic_docs row) has no check and no rating, so it may not become public:
--   * UPDATE is_public false (or null) -> true on a row with no comic_docs row is refused, for every caller (the
--     service role too: no server path publishes a classic comic).
--   * INSERT with is_public = true is refused when no row with that id exists (a new row never has comic_docs). When
--     it exists (an upsert), the UPDATE branch decides, so re-saving an older public comic still works.
--   * true -> true (an older public comic saved again) and true -> false (Make private) pass, and so does every v4 row.
-- An operator restore that must keep older public rows runs with session_replication_role = replica, which skips
-- ordinary triggers.
--
-- Trigger order (BEFORE triggers fire alphabetically): projects_guard_classic_publish runs first, then
-- projects_guard_client_writes, projects_guard_publication_state and projects_hold_unlists.

create or replace function public.projects_guard_classic_publish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(new.is_public, false) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if exists (select 1 from public.projects p where p.id = new.id) then
      return new;
    end if;
    raise exception 'Classic comics can no longer be made public. Publish from Comic Studio.'
      using errcode = '42501';
  end if;

  if coalesce(old.is_public, false) then
    return new;
  end if;
  if exists (select 1 from public.comic_docs d where d.project_id = old.id) then
    return new;
  end if;
  raise exception 'Classic comics can no longer be made public. Publish from Comic Studio.'
    using errcode = '42501';
end;
$$;

revoke all on function public.projects_guard_classic_publish() from public, anon, authenticated;

drop trigger if exists projects_guard_classic_publish on public.projects;
create trigger projects_guard_classic_publish
  before insert or update on public.projects
  for each row execute function public.projects_guard_classic_publish();

-- Post-apply assertion: fail the migration rather than leave the gate missing.
do $$
begin
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.projects'::regclass
                    and t.tgname = 'projects_guard_classic_publish'
                    and not t.tgisinternal) then
    raise exception 'projects_guard_classic_publish trigger is missing';
  end if;
end $$;

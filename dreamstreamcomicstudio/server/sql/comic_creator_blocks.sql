-- Block this creator (docs/ios/README.md § 2.2). ASK-FIRST: written and tested, not applied to any database by this change.
--
-- Apply with the Supabase MCP `apply_migration`, name `comic_creator_blocks`, on the "Comic" project, AFTER
-- comic_publications.sql, comic_reader_library.sql (its private schema), comic_release_schedule.sql (the release time) and
-- social_foundation.sql (the notifications). It only adds: one table, one private view, three functions and one trigger.
-- No row, policy, grant or function that exists today changes, and applying it again changes nothing. Until it is applied,
-- the app finds no such function and offers no Block. Tested by server/sql/tests/comic_creator_blocks.test.sql.
--
--   comic_block_creator(p_slug)   -> {id, title, slugs}     the creator of a comic that is public
--   comic_unblock_creator(p_id)   -> true | false           one of the person's own blocks, by the id it was given
--   comic_blocked_creators()      -> [{id, title, slugs}]   the person's blocks, newest first
--
--   * The person is always auth.uid(): no function takes an account, and only signed-in people may call them.
--   * An answer names nobody. A byline can be off, so a block is known by the comic it was made from (`title`), and
--     `slugs` are that creator's comics that are public and live at this moment: what the app leaves out. A comic that is
--     unlisted, unpublished, on hold or not out yet is never among them.
--   * Block starts from such a comic too. A link somebody shared (unlisted) never leads to what else its maker has
--     published, a person cannot block themselves, and a Studio Original is no member's comic: all of these get the one
--     refusal (22023) that an unknown slug gets.
--   * Once either of two people has blocked the other, neither gets a like notification from the other. The like itself
--     stands, and nobody is told: the browser that sends the notification (services/db.ts) sees no difference.
--   * Deleting an account takes its blocks with it, those it made and those made of it (the keys below; the purge in
--     account_deletion.sql deletes the auth user last, and needs no change for this).
begin;

do $$
begin
  if to_regclass('public.comic_publications') is null then raise exception 'apply comic_publications.sql before comic_creator_blocks.sql'; end if;
  if to_regclass('comic_reader_private.listed') is null then raise exception 'apply comic_reader_library.sql before comic_creator_blocks.sql'; end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'comic_publications' and column_name = 'release_at') then
    raise exception 'apply comic_release_schedule.sql before comic_creator_blocks.sql';
  end if;
  if to_regclass('public.notifications') is null then raise exception 'apply social_foundation.sql before comic_creator_blocks.sql'; end if;
end $$;

-- ── The table: reached through the functions below and by nobody directly ─────────────────────────────────────
create table if not exists public.comic_creator_blocks (
  id         uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  -- The comic it was made from, as the person knew it then.
  title      text not null check (char_length(title) <= 200),
  slug       text not null check (slug ~ '^[A-Za-z0-9]{17}$'),
  created_at timestamptz not null default now(),
  constraint comic_creator_blocks_once unique (blocker_id, blocked_id),
  constraint comic_creator_blocks_not_self check (blocker_id <> blocked_id)
);
create index if not exists comic_creator_blocks_blocked_idx on public.comic_creator_blocks (blocked_id);
alter table public.comic_creator_blocks enable row level security;
revoke all on public.comic_creator_blocks from public, anon, authenticated, service_role;

-- ── The comics it is about: public, live, out, and not on hold ────────────────────────────────────────────────
-- As wide as comic_discover_list, the widest of the public lists. comic_reader_private.listed is narrower (a comic must
-- also carry a rating on its projects row), and a blocked creator's comic would stay in a list that shows the others.
create or replace view comic_reader_private.public_comics as
select c.user_id as author_id, c.slug, coalesce(c.card ->> 'title', '') as title
  from public.comic_publications c
  join public.projects p on p.id = c.project_id
 where c.status = 'live' and c.visibility = 'public' and c.slug ~ '^[A-Za-z0-9]{17}$'
   and not coalesce(p.is_forced_private, false)
   and (c.release_at is null or c.release_at <= now())
   and (c.safety ->> 'rating' is null or c.safety ->> 'rating' in ('G', 'PG', 'PG-13'));
revoke all on comic_reader_private.public_comics from public, anon, authenticated, service_role;

-- ── The person's blocks ───────────────────────────────────────────────────────────────────────────────────────
create or replace function public.comic_blocked_creators()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', b.id,
             'title', b.title,
             'slugs', (select coalesce(jsonb_agg(c.slug order by c.slug), '[]'::jsonb)
                         from comic_reader_private.public_comics c where c.author_id = b.blocked_id)
           ) order by b.created_at desc, b.id), '[]'::jsonb)
      from public.comic_creator_blocks b
     where b.blocker_id = me);
end;
$$;

create or replace function public.comic_block_creator(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  creator uuid;
  known_as text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select c.author_id, left(btrim(c.title), 200) into creator, known_as
    from comic_reader_private.public_comics c where c.slug = p_slug;
  if creator is null or creator = me then
    raise exception 'The creator of this comic cannot be blocked.' using errcode = '22023';
  end if;
  -- Blocked before, from this comic or another of theirs: that block stays as it is.
  insert into public.comic_creator_blocks (blocker_id, blocked_id, title, slug)
  values (me, creator, known_as, p_slug)
  on conflict (blocker_id, blocked_id) do nothing;
  return (
    select entry
      from public.comic_creator_blocks b, jsonb_array_elements(public.comic_blocked_creators()) entry
     where b.blocker_id = me and b.blocked_id = creator and entry ->> 'id' = b.id::text);
end;
$$;

-- An id that is not one of the person's own blocks is the same `false`, whoever's it is.
create or replace function public.comic_unblock_creator(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  delete from public.comic_creator_blocks b where b.id = p_id and b.blocker_id = me;
  return found;
end;
$$;

revoke all on function public.comic_blocked_creators(), public.comic_block_creator(text), public.comic_unblock_creator(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.comic_blocked_creators(), public.comic_block_creator(text), public.comic_unblock_creator(uuid)
  to authenticated;

-- ── Like notifications between the two ────────────────────────────────────────────────────────────────────────
-- Left out here and not in the page that sends them: that page is the liker's, and is not told of a block. The row is taken
-- back in the transaction that added it: the table's own rules have answered by then, the same with and without a block.
create or replace function public.comic_blocked_like_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.comic_creator_blocks b
     where (b.blocker_id = new.user_id and b.blocked_id = new.actor_id)
        or (b.blocker_id = new.actor_id and b.blocked_id = new.user_id)) then
    delete from public.notifications n where n.id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function public.comic_blocked_like_notification() from public, anon, authenticated, service_role;
drop trigger if exists comic_blocked_like_notification on public.notifications;
create trigger comic_blocked_like_notification after insert on public.notifications
  for each row when (new.type = 'like' and new.user_id is not null and new.actor_id is not null)
  execute function public.comic_blocked_like_notification();

commit;

-- ── Checks after applying (read-only) ─────────────────────────────────────────────────────────────────────────
-- 1) Row level security on, no policy, nothing granted:
--    select relrowsecurity from pg_class where oid = 'public.comic_creator_blocks'::regclass;                       -- true
--    select count(*) from pg_policies where tablename = 'comic_creator_blocks';                                     -- 0
--    select count(*) from information_schema.role_table_grants where table_name = 'comic_creator_blocks'
--       and grantee in ('anon', 'authenticated', 'service_role');                                                   -- 0
-- 2) The three functions, for signed-in people only:
--    select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
--           has_function_privilege('anon', p.oid, 'execute') as signed_out
--      from pg_proc p where p.proname in ('comic_block_creator', 'comic_unblock_creator', 'comic_blocked_creators'); -- true, false
-- 3) get_advisors(security): besides the notes for a table without policies and for functions signed-in people may call
--    (both on purpose), nothing new.
--
-- Taking it back: drop trigger comic_blocked_like_notification on public.notifications; then drop the four functions, the
-- view and the table. The app offers no Block again as soon as the functions are gone.

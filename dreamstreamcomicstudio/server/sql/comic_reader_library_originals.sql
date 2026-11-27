-- Continue reading for the Studio Originals (fx-library). ASK-FIRST: not applied by the change that adds it.
--
-- Apply after comic_reader_library.sql and studio_original_editions.sql (and the later studio_original_*.sql files).
-- Re-apply it whenever comic_reader_library.sql is re-applied: that file re-creates library() and expire_positions()
-- without the editions. Idempotent (create ... if not exists / create or replace / drop trigger if exists).
-- Test: server/sql/tests/comic_reader_library_originals.test.sql.
--
-- A member's synced Library positions covered member publications only: comic_reader_private.positions references
-- comic_publications, and an edition has no row there (studio_original_editions). A signed-in reader with sync on
-- therefore never got Continue Reading for the Originals, while a guest did (tab history). This adds:
--   * comic_reader_private.listed_originals: the live, checked editions a reader can resume (slug, frozen page count),
--     the editorial twin of comic_reader_private.listed (which stays as it is: a union view could not be locked FOR
--     SHARE, and re-applying comic_reader_library.sql would fail on an added column);
--   * comic_reader_private.original_positions: the member's place in an edition, keyed by the edition (book_key), with
--     the same page, revision and timestamp as a member publication's position and no slug, URL or title;
--   * library(): the same RPC contract. A save finds a member publication or a live edition by slug with the same
--     checks (frozen page count, consent epoch, per-book revision, one per-member revision counter); one 24-position cap
--     and the 30-day boundary cover both tables; get returns both; clear and disable delete both;
--   * expire_positions(): expires both tables;
--   * a purge when an edition leaves (or re-enters) live or its slug or asset key changes, so a withdrawn and relisted
--     edition never revives old places (as forget_publication does for member publications).
-- No grant changes: the new table and view are private (RLS on, no policies, no grants); the authenticated, owner-bound
-- public.comic_reader_library RPC stays the only way in.
begin;

do $$
begin
  if to_regclass('comic_reader_private.positions') is null or to_regclass('comic_reader_private.listed') is null then
    raise exception 'apply comic_reader_library.sql before comic_reader_library_originals.sql';
  end if;
  if to_regclass('public.studio_original_editions') is null then
    raise exception 'apply studio_original_editions.sql before comic_reader_library_originals.sql';
  end if;
end $$;

create table if not exists comic_reader_private.original_positions (
  owner_id uuid not null references comic_reader_private.preferences(owner_id) on delete cascade,
  book_key text not null references public.studio_original_editions(book_key) on delete cascade,
  page integer not null check (page between 1 and 500),
  revision integer not null check (revision > 0),
  updated_at timestamptz not null,
  primary key (owner_id, book_key)
);
create index if not exists comic_reader_original_positions_book on comic_reader_private.original_positions(book_key);
create index if not exists comic_reader_original_positions_expiry on comic_reader_private.original_positions(updated_at);
alter table comic_reader_private.original_positions enable row level security;
revoke all on comic_reader_private.original_positions from public, anon, authenticated, service_role;

-- The editions a reader can resume: the same rows comic_originals_share_card serves (live, checked digest), with a
-- well-formed slug and their frozen story pages (the public reader numbers those pages consecutively).
create or replace view comic_reader_private.listed_originals as
select e.book_key, e.slug, jsonb_array_length(e.snapshot -> 'pages') as page_count
  from public.studio_original_editions e
 where e.status = 'live' and e.checked_digest = e.source_digest and e.slug ~ '^[A-Za-z0-9]{17}$'
   and e.rating in ('G','PG','PG-13') and jsonb_typeof(e.snapshot -> 'pages') = 'array';
revoke all on comic_reader_private.listed_originals from public, anon, authenticated, service_role;

create or replace function comic_reader_private.forget_original() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from comic_reader_private.original_positions where book_key = old.book_key;
  return null;
end;
$$;
revoke all on function comic_reader_private.forget_original() from public, anon, authenticated, service_role;
drop trigger if exists comic_reader_forget_original on public.studio_original_editions;
create trigger comic_reader_forget_original after update of slug, asset_key, status on public.studio_original_editions
  for each row when (old.slug is distinct from new.slug or old.asset_key is distinct from new.asset_key
    or (old.status = 'live') is distinct from (new.status = 'live')) execute function comic_reader_private.forget_original();

create or replace function comic_reader_private.expire_positions() returns void
language sql set search_path = '' as $$
  delete from comic_reader_private.positions r using (
    select owner_id, publication_id from comic_reader_private.positions
     where updated_at <= statement_timestamp() - interval '30 days'
     order by updated_at limit 5000 for update skip locked
  ) expired where r.owner_id = expired.owner_id and r.publication_id = expired.publication_id;
  delete from comic_reader_private.original_positions r using (
    select owner_id, book_key from comic_reader_private.original_positions
     where updated_at <= statement_timestamp() - interval '30 days'
     order by updated_at limit 5000 for update skip locked
  ) expired where r.owner_id = expired.owner_id and r.book_key = expired.book_key;
$$;
revoke all on function comic_reader_private.expire_positions() from public, anon, authenticated, service_role;

create or replace function comic_reader_private.library(p_owner uuid, p_action text, p_epoch uuid, p_slug text,
   p_page integer, p_last_page integer, p_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  pref comic_reader_private.preferences%rowtype;
  pub_id uuid;
  book text;
  published_pages integer;
  saved_page integer;
  saved_revision integer;
  next_revision integer;
  reads jsonb = '[]'::jsonb;
  cutoff timestamptz = statement_timestamp() - interval '30 days';
begin
  if p_owner is null or p_owner is distinct from auth.uid() then
    raise exception 'Sign in to your own Library.' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('get','enable','clear','disable','save') then
    raise exception 'Unknown Library action.' using errcode = '22023';
  end if;
  -- Serialize only this member's mutations, including the first opt-in before a preference row exists.
  if p_action = 'get' then perform pg_advisory_xact_lock_shared(hashtextextended(p_owner::text, 9214723));
  else perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 9214723)); end if;
  select * into pref from comic_reader_private.preferences where owner_id = p_owner;
  if p_action = 'enable' and p_epoch is not distinct from pref.epoch then
    if pref.owner_id is null then
      insert into comic_reader_private.preferences(owner_id, enabled) values(p_owner, true) returning * into pref;
    elsif not pref.enabled then
      update comic_reader_private.preferences set enabled = true, epoch = gen_random_uuid(), last_revision = 0
       where owner_id = p_owner returning * into pref;
    end if;
  elsif p_action in ('clear','disable') and p_epoch = pref.epoch then
    delete from comic_reader_private.positions where owner_id = p_owner;
    delete from comic_reader_private.original_positions where owner_id = p_owner;
    update comic_reader_private.preferences set enabled = enabled and p_action <> 'disable', epoch = gen_random_uuid(), last_revision = 0
     where owner_id = p_owner returning * into pref;
  elsif p_action = 'save' then
    if not coalesce(pref.enabled and p_epoch = pref.epoch and p_slug ~ '^[A-Za-z0-9]{17}$'
         and p_page between 1 and p_last_page and p_last_page between 1 and 500 and p_revision >= 0, false) then
      return jsonb_build_object('saved', false);
    end if;
    -- A member publication first (never the reader's own), else a live Studio Original with that slug.
    select l.id, l.page_count into pub_id, published_pages from comic_reader_private.listed l
     where l.slug = p_slug and l.author_id <> p_owner for share;
    if pub_id is null then
      select o.book_key, o.page_count into book, published_pages from comic_reader_private.listed_originals o
       where o.slug = p_slug for share;
    end if;
    if (pub_id is null and book is null) or published_pages is distinct from p_last_page then
      return jsonb_build_object('saved', false);
    end if;
    delete from comic_reader_private.positions where owner_id = p_owner and updated_at <= cutoff;
    delete from comic_reader_private.original_positions where owner_id = p_owner and updated_at <= cutoff;
    if pub_id is not null then
      select r.page, r.revision into saved_page, saved_revision from comic_reader_private.positions r
       where r.owner_id = p_owner and r.publication_id = pub_id;
    else
      select r.page, r.revision into saved_page, saved_revision from comic_reader_private.original_positions r
       where r.owner_id = p_owner and r.book_key = book;
    end if;
    if p_revision <> coalesce(saved_revision, 0) then return jsonb_build_object('saved', false); end if;
    if saved_page = p_page then return jsonb_build_object('saved', true, 'revision', saved_revision); end if;
    -- A per-member monotonic revision cannot repeat when an expired or evicted position is created again.
    update comic_reader_private.preferences set last_revision = last_revision + 1
     where owner_id = p_owner returning last_revision into next_revision;
    if pub_id is not null then
      insert into comic_reader_private.positions(owner_id,publication_id,page,revision,updated_at)
        values (p_owner,pub_id,p_page,next_revision,clock_timestamp())
        on conflict (owner_id,publication_id) do update set page = excluded.page, revision = excluded.revision, updated_at = excluded.updated_at;
    else
      insert into comic_reader_private.original_positions(owner_id,book_key,page,revision,updated_at)
        values (p_owner,book,p_page,next_revision,clock_timestamp())
        on conflict (owner_id,book_key) do update set page = excluded.page, revision = excluded.revision, updated_at = excluded.updated_at;
    end if;
    -- One cap across both kinds of book: the 24 most recent places stay.
    with mine as (
      select r.publication_id, null::text as book_key, r.updated_at, r.revision
        from comic_reader_private.positions r where r.owner_id = p_owner
      union all
      select null::uuid, r.book_key, r.updated_at, r.revision
        from comic_reader_private.original_positions r where r.owner_id = p_owner
    ), excess as (
      select publication_id, book_key from mine order by updated_at desc, revision desc offset 24
    ), evicted as (
      delete from comic_reader_private.positions r using excess x
       where r.owner_id = p_owner and x.publication_id is not null and r.publication_id = x.publication_id
      returning 1
    )
    delete from comic_reader_private.original_positions r using excess x
     where r.owner_id = p_owner and x.book_key is not null and r.book_key = x.book_key;
    return jsonb_build_object('saved', true, 'revision', next_revision);
  end if;
  if pref.enabled then
    select coalesce(jsonb_agg(x.item order by x.updated_at desc, x.revision desc), '[]'::jsonb) into reads from (
      select jsonb_build_object('slug', l.slug,'page',least(r.page,l.page_count),'lastPage',l.page_count,
               'at',floor(extract(epoch from r.updated_at)*1000)::bigint,'revision',r.revision) as item, r.updated_at, r.revision
        from comic_reader_private.positions r join comic_reader_private.listed l on l.id = r.publication_id
       where r.owner_id = p_owner and l.author_id <> p_owner and l.page_count between 1 and 500 and r.updated_at > cutoff
      union all
      select jsonb_build_object('slug', o.slug,'page',least(r.page,o.page_count),'lastPage',o.page_count,
               'at',floor(extract(epoch from r.updated_at)*1000)::bigint,'revision',r.revision), r.updated_at, r.revision
        from comic_reader_private.original_positions r join comic_reader_private.listed_originals o on o.book_key = r.book_key
       where r.owner_id = p_owner and o.page_count between 1 and 500 and r.updated_at > cutoff
    ) x;
  end if;
  return jsonb_build_object('enabled',coalesce(pref.enabled,false),'epoch',pref.epoch,'reads',reads);
end;
$$;
revoke all on function comic_reader_private.library(uuid,text,uuid,text,integer,integer,integer) from public, anon, authenticated, service_role;
grant execute on function comic_reader_private.library(uuid,text,uuid,text,integer,integer,integer) to authenticated;
commit;

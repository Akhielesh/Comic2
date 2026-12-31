-- Books, papers and study files a person keeps in Chat's library (server/src/routes/library.ts, services/library).
--
-- Additive and idempotent: it can run twice and touches no other table. Until it is applied the route answers
-- `reason: 'storage_disabled'` and the library keeps things on the device only.
--
--   * chat-library is a private bucket with no storage policy: only the server writes it, and a person reads their own
--     file through a signed link that lives five minutes. Objects sit under u/<user id>/.
--   * chat_library_items holds one row per kept file or link. The same file is kept once per person (its SHA-256).
--   * chat_library_usage counts what a person's files take up. It only ever changes inside the functions below, under
--     that row's lock, so two saves at the same moment can never go past the limit together.
--   * A save first holds its room (chat_library_hold), then uploads, then settles the hold. When the upload fails, or the
--     server goes away, the hold lapses: its room comes back, and its row stays until the objects it names are removed. An
--     object that must go for another reason (a second copy, a replaced cover) is named by a lapsed hold too, so nothing is
--     left behind when the server stops halfway.
--
-- RLS is on with no policies and no grants to anon or authenticated: only the server reads or writes these tables. The
-- rows go with the account (they cascade from auth.users); the files are drained by the account deletion saga
-- (server/src/services/accountDeletion.ts) before that.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-library', 'chat-library', false, 52428800,
  array[
    'application/pdf',
    'application/epub+zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.oasis.opendocument.text',
    'application/rtf',
    'application/gzip',
    'text/plain',
    'image/webp'
  ]
)
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.chat_library_usage (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  used_bytes bigint not null default 0 check (used_bytes >= 0),
  held_bytes bigint not null default 0 check (held_bytes >= 0),
  item_count integer not null default 0 check (item_count >= 0),
  -- A limit of this person's own; empty means the server's default.
  limit_bytes bigint check (limit_bytes is null or limit_bytes >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_library_items (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kept text not null check (kept in ('account', 'link')),
  shelf text not null check (shelf in ('book', 'document')),
  kind text check (kind in ('pdf', 'epub', 'docx', 'odt', 'pptx', 'xlsx', 'rtf', 'md', 'html', 'txt', 'csv', 'json')),
  title text not null check (char_length(title) between 1 and 300),
  author text check (char_length(author) <= 300),
  language text check (char_length(language) <= 35),
  page_count integer check (page_count > 0),
  object_path text,
  cover_path text,
  mime_type text,
  original_bytes bigint check (original_bytes >= 0),
  stored_bytes bigint check (stored_bytes >= 0),
  compression text not null default 'none' check (compression in ('none', 'gzip')),
  content_hash text check (content_hash ~ '^[0-9a-f]{64}$'),
  page_url text check (page_url like 'https://%' and char_length(page_url) <= 2048),
  file_url text check (file_url like 'https://%' and char_length(file_url) <= 2048),
  licence_basis text check (licence_basis in ('public-domain', 'open-licence', 'publisher-free')),
  licence_words text check (char_length(licence_words) <= 160),
  licence_url text check (licence_url like 'https://%' and char_length(licence_url) <= 2048),
  licence_source text check (char_length(licence_source) <= 120),
  added_by text not null check (added_by in ('auto', 'address', 'upload', 'chat')),
  chat_id text check (char_length(chat_id) <= 120),
  turn_id text check (char_length(turn_id) <= 120),
  connected boolean not null default false,
  place_at text check (char_length(place_at) <= 400),
  place_percent real check (place_percent between 0 and 100),
  place_label text check (char_length(place_label) <= 120),
  place_when timestamptz,
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  opened_at timestamptz,
  -- A kept file has an object, a size and a fingerprint; a link has an address and none of them.
  constraint chat_library_items_kept check (
    (kept = 'account' and object_path is not null and stored_bytes is not null and content_hash is not null and kind is not null and mime_type is not null)
    or (kept = 'link' and object_path is null and stored_bytes is null and content_hash is null and coalesce(file_url, page_url) is not null)
  )
);

create unique index if not exists chat_library_items_same_file on public.chat_library_items (owner_id, content_hash) where content_hash is not null;
create index if not exists chat_library_items_owner on public.chat_library_items (owner_id, created_at desc);

create table if not exists public.chat_library_highlights (
  item_id uuid not null references public.chat_library_items(id) on delete cascade,
  id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  at_place text not null check (char_length(at_place) between 1 and 400),
  body text not null check (char_length(body) <= 4000),
  note text check (char_length(note) <= 4000),
  hue smallint not null default 1 check (hue between 1 and 7),
  label text check (char_length(label) <= 120),
  -- [{ chatId, turnId, when }], oldest first.
  asked jsonb not null default '[]' check (jsonb_typeof(asked) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (item_id, id)
);
create index if not exists chat_library_highlights_owner on public.chat_library_highlights (owner_id);

create table if not exists public.chat_library_holds (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  bytes bigint not null check (bytes >= 0),
  object_paths text[] not null,
  -- It holds no room any more; the row waits for the server to remove the objects it names.
  lapsed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists chat_library_holds_owner on public.chat_library_holds (owner_id, created_at);

alter table public.chat_library_usage enable row level security;
alter table public.chat_library_items enable row level security;
alter table public.chat_library_highlights enable row level security;
alter table public.chat_library_holds enable row level security;
revoke all on public.chat_library_usage, public.chat_library_items, public.chat_library_highlights, public.chat_library_holds from public, anon, authenticated;
grant select, insert, update, delete on public.chat_library_usage, public.chat_library_items, public.chat_library_highlights, public.chat_library_holds to service_role;

-- The person's counter, locked until the transaction ends: every change to their library waits here for its turn.
create or replace function public.chat_library_lock(p_owner uuid)
returns public.chat_library_usage language plpgsql security definer set search_path = '' as $$
declare
  v_usage public.chat_library_usage;
begin
  insert into public.chat_library_usage (owner_id) values (p_owner) on conflict (owner_id) do nothing;
  select * into v_usage from public.chat_library_usage where owner_id = p_owner for update;
  return v_usage;
end $$;

create or replace function public.chat_library_usage_json(p_owner uuid, p_limit bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'used', coalesce(u.used_bytes, 0), 'held', coalesce(u.held_bytes, 0),
    'limit', coalesce(u.limit_bytes, p_limit), 'count', coalesce(u.item_count, 0))
  from (select p_owner as owner_id) o left join public.chat_library_usage u on u.owner_id = o.owner_id
$$;

-- Set room aside for a file that is about to be uploaded. Says no when it would not fit.
create or replace function public.chat_library_hold(p_owner uuid, p_hold uuid, p_bytes bigint, p_paths text[], p_limit bigint, p_max_items integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usage public.chat_library_usage;
  v_back bigint;
  v_running integer;
  v_lapsed jsonb;
  v_reason text;
begin
  if p_bytes < 0 or cardinality(p_paths) = 0 then
    raise exception 'chat_library_hold: bad size or path' using errcode = '22023';
  end if;
  v_usage := public.chat_library_lock(p_owner);

  with gone as (
    update public.chat_library_holds set lapsed = true
     where owner_id = p_owner and not lapsed and created_at < now() - interval '30 minutes'
    returning bytes)
  select coalesce(sum(bytes), 0) into v_back from gone;
  if v_back > 0 then
    update public.chat_library_usage set held_bytes = greatest(0, held_bytes - v_back) where owner_id = p_owner returning * into v_usage;
  end if;
  select count(*) into v_running from public.chat_library_holds where owner_id = p_owner and not lapsed;
  -- Only those old enough that no upload for them can still be on its way.
  select coalesce(jsonb_agg(jsonb_build_object('hold', id, 'paths', object_paths)), '[]') into v_lapsed
    from (select id, object_paths from public.chat_library_holds
           where owner_id = p_owner and lapsed and created_at < now() - interval '30 minutes' order by created_at limit 20) l;

  if v_usage.item_count + v_running >= p_max_items then
    v_reason := 'too-many';
  elsif v_usage.used_bytes + v_usage.held_bytes + p_bytes > coalesce(v_usage.limit_bytes, p_limit) then
    v_reason := 'full';
  else
    insert into public.chat_library_holds (id, owner_id, bytes, object_paths) values (p_hold, p_owner, p_bytes, p_paths);
    update public.chat_library_usage set held_bytes = held_bytes + p_bytes, updated_at = now() where owner_id = p_owner;
  end if;
  return jsonb_build_object('ok', v_reason is null, 'reason', v_reason, 'lapsed', v_lapsed, 'usage', public.chat_library_usage_json(p_owner, p_limit));
end $$;

-- The upload failed, or nobody knows how it ended. The room comes back at once and the hold can no longer settle; its row
-- stays until the objects it names are gone. False when there is no hold: it settled, or it was cleared.
create or replace function public.chat_library_lapse(p_owner uuid, p_hold uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_hold public.chat_library_holds;
begin
  perform public.chat_library_lock(p_owner);
  select * into v_hold from public.chat_library_holds where id = p_hold and owner_id = p_owner;
  if not found then return false; end if;
  if not v_hold.lapsed then
    update public.chat_library_holds set lapsed = true where id = p_hold;
    update public.chat_library_usage set held_bytes = greatest(0, held_bytes - v_hold.bytes), updated_at = now() where owner_id = p_owner;
  end if;
  return true;
end $$;

-- A hold's objects are gone, or were never made: its row goes, and its room when it still had any.
create or replace function public.chat_library_release(p_owner uuid, p_hold uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_hold public.chat_library_holds;
begin
  perform public.chat_library_lock(p_owner);
  delete from public.chat_library_holds where id = p_hold and owner_id = p_owner returning * into v_hold;
  if not found then return false; end if;
  if not v_hold.lapsed then
    update public.chat_library_usage set held_bytes = greatest(0, held_bytes - v_hold.bytes), updated_at = now() where owner_id = p_owner;
  end if;
  return true;
end $$;

-- The upload landed: turn the hold into a kept item, in one step with the counter. When the same file is here already
-- the answer names the item that has it. An item that was only a link becomes the file and keeps its tags, place and
-- highlights. `left` names the objects nothing points to any more (a second copy, the cover that was replaced): the caller
-- removes them and then releases the hold, which stays, lapsed, until that is done.
create or replace function public.chat_library_settle(p_owner uuid, p_hold uuid, p_item jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hold public.chat_library_holds;
  v_row public.chat_library_items;
  v_same uuid;
  v_was_link boolean;
  v_cover text;
begin
  perform public.chat_library_lock(p_owner);
  select * into v_hold from public.chat_library_holds where id = p_hold and owner_id = p_owner and not lapsed;
  if not found then return jsonb_build_object('ok', false, 'reason', 'hold-gone'); end if;

  v_row := jsonb_populate_record(null::public.chat_library_items, p_item);
  if v_row.stored_bytes is distinct from v_hold.bytes or not (v_row.object_path = any (v_hold.object_paths)) then
    raise exception 'chat_library_settle: the item is not what was held for' using errcode = '22023';
  end if;
  update public.chat_library_usage set held_bytes = greatest(0, held_bytes - v_hold.bytes), updated_at = now() where owner_id = p_owner;

  select id into v_same from public.chat_library_items where owner_id = p_owner and content_hash = v_row.content_hash;
  if found then
    update public.chat_library_holds set lapsed = true where id = p_hold;
    return jsonb_build_object('ok', true, 'already', true, 'id', v_same, 'left', v_hold.object_paths);
  end if;

  select kept = 'link', cover_path into v_was_link, v_cover from public.chat_library_items where id = v_row.id and owner_id = p_owner;
  if v_was_link and v_row.cover_path is not null and v_cover <> v_row.cover_path then
    update public.chat_library_holds set lapsed = true, object_paths = array[v_cover] where id = p_hold;
  else
    v_cover := null;
    delete from public.chat_library_holds where id = p_hold;
  end if;
  if v_was_link then
    update public.chat_library_items set
      kept = 'account', kind = v_row.kind, object_path = v_row.object_path, cover_path = coalesce(v_row.cover_path, cover_path), mime_type = v_row.mime_type,
      original_bytes = v_row.original_bytes, stored_bytes = v_row.stored_bytes, compression = v_row.compression, content_hash = v_row.content_hash,
      file_url = coalesce(v_row.file_url, file_url), author = coalesce(author, v_row.author), language = coalesce(language, v_row.language),
      page_count = coalesce(v_row.page_count, page_count), licence_basis = v_row.licence_basis, licence_words = v_row.licence_words,
      licence_url = v_row.licence_url, licence_source = v_row.licence_source, updated_at = now()
     where id = v_row.id;
  else
    insert into public.chat_library_items (
      id, owner_id, kept, shelf, kind, title, author, language, page_count, object_path, cover_path, mime_type, original_bytes, stored_bytes,
      compression, content_hash, page_url, file_url, licence_basis, licence_words, licence_url, licence_source, added_by, chat_id, turn_id, connected, tags)
    values (
      v_row.id, p_owner, 'account', v_row.shelf, v_row.kind, v_row.title, v_row.author, v_row.language, v_row.page_count, v_row.object_path, v_row.cover_path,
      v_row.mime_type, v_row.original_bytes, v_row.stored_bytes, v_row.compression, v_row.content_hash, v_row.page_url, v_row.file_url, v_row.licence_basis,
      v_row.licence_words, v_row.licence_url, v_row.licence_source, v_row.added_by, v_row.chat_id, v_row.turn_id, coalesce(v_row.connected, false), coalesce(v_row.tags, '{}'));
  end if;
  update public.chat_library_usage
     set used_bytes = used_bytes + v_hold.bytes, item_count = item_count + case when v_was_link then 0 else 1 end
   where owner_id = p_owner;
  return jsonb_build_object('ok', true, 'already', false, 'id', v_row.id, 'left', to_jsonb(array_remove(array[v_cover], null)));
end $$;

-- Keep only the address of something. An address that is here already, as a link or as a file, is not added twice.
create or replace function public.chat_library_add_link(p_owner uuid, p_item jsonb, p_max_items integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usage public.chat_library_usage;
  v_row public.chat_library_items;
  v_same uuid;
begin
  v_usage := public.chat_library_lock(p_owner);
  v_row := jsonb_populate_record(null::public.chat_library_items, p_item);
  select id into v_same from public.chat_library_items
   where owner_id = p_owner and (file_url = v_row.file_url or page_url = v_row.page_url or file_url = v_row.page_url or page_url = v_row.file_url)
   order by kept, created_at limit 1;
  if found then return jsonb_build_object('ok', true, 'already', true, 'id', v_same); end if;
  if v_usage.item_count >= p_max_items then return jsonb_build_object('ok', false, 'reason', 'too-many'); end if;
  insert into public.chat_library_items (
    id, owner_id, kept, shelf, kind, title, author, language, page_count, original_bytes, page_url, file_url, licence_basis, licence_words,
    licence_url, licence_source, added_by, chat_id, turn_id, connected, tags)
  values (
    v_row.id, p_owner, 'link', v_row.shelf, v_row.kind, v_row.title, v_row.author, v_row.language, v_row.page_count, v_row.original_bytes, v_row.page_url,
    v_row.file_url, v_row.licence_basis, v_row.licence_words, v_row.licence_url, v_row.licence_source, v_row.added_by, v_row.chat_id, v_row.turn_id,
    coalesce(v_row.connected, false), coalesce(v_row.tags, '{}'));
  update public.chat_library_usage set item_count = item_count + 1, updated_at = now() where owner_id = p_owner;
  return jsonb_build_object('ok', true, 'already', false, 'id', v_row.id);
end $$;

-- Take an item off the shelf. The server removed its objects first.
create or replace function public.chat_library_remove(p_owner uuid, p_item uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_row public.chat_library_items;
begin
  perform public.chat_library_lock(p_owner);
  delete from public.chat_library_items where id = p_item and owner_id = p_owner returning * into v_row;
  if not found then return false; end if;
  update public.chat_library_usage
     set used_bytes = greatest(0, used_bytes - coalesce(v_row.stored_bytes, 0)), item_count = greatest(0, item_count - 1), updated_at = now()
   where owner_id = p_owner;
  return true;
end $$;

-- Let the file go and keep where it came from, with its place, tags and highlights.
create or replace function public.chat_library_to_link(p_owner uuid, p_item uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_bytes bigint;
begin
  perform public.chat_library_lock(p_owner);
  select stored_bytes into v_bytes from public.chat_library_items
   where id = p_item and owner_id = p_owner and kept = 'account' and coalesce(file_url, page_url) is not null;
  if not found then return false; end if;
  update public.chat_library_items
     set kept = 'link', object_path = null, mime_type = null, stored_bytes = null, compression = 'none', content_hash = null, updated_at = now()
   where id = p_item;
  update public.chat_library_usage set used_bytes = greatest(0, used_bytes - v_bytes), updated_at = now() where owner_id = p_owner;
  return true;
end $$;

-- Where the person stopped reading. The newest place wins, whichever device tells it last.
create or replace function public.chat_library_set_place(p_owner uuid, p_item uuid, p_at text, p_percent real, p_label text, p_when timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.chat_library_items
     set place_at = p_at, place_percent = p_percent, place_label = p_label, place_when = least(p_when, now()),
         opened_at = greatest(opened_at, least(p_when, now()))
   where id = p_item and owner_id = p_owner and (place_when is null or place_when < least(p_when, now()));
  return found;
end $$;

-- Add or change a highlight. The newest change wins; the chats it was asked in are only ever added to, and the newest 100
-- stay. One item has a most, and so does everything a person marked together (p_max_bytes): all of it travels with the
-- shelf, so it has to stay something the server can hold at once.
create or replace function public.chat_library_mark(p_owner uuid, p_item uuid, p_mark jsonb, p_max integer, p_max_bytes bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_new public.chat_library_highlights;
  v_old public.chat_library_highlights;
  v_asked jsonb;
  v_others bigint;
begin
  perform public.chat_library_lock(p_owner);
  perform 1 from public.chat_library_items where id = p_item and owner_id = p_owner;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not-found'); end if;
  v_new := jsonb_populate_record(null::public.chat_library_highlights, p_mark);
  select * into v_old from public.chat_library_highlights where item_id = p_item and id = v_new.id;
  if not found and (select count(*) from public.chat_library_highlights where item_id = p_item) >= p_max then
    return jsonb_build_object('ok', false, 'reason', 'too-many');
  end if;
  select coalesce(jsonb_agg(e order by (e->>'when')::numeric), '[]') into v_asked from (
    select e from (
      select distinct on (e->>'chatId', e->>'turnId') e
        from jsonb_array_elements(coalesce(v_old.asked, '[]') || coalesce(v_new.asked, '[]')) e
       order by e->>'chatId', e->>'turnId', (e->>'when')::numeric) once
     order by (e->>'when')::numeric desc nulls last limit 100) d;
  -- 300 for what every highlight takes besides its words: its ids, dates and field names.
  select coalesce(sum(300 + octet_length(body) + coalesce(octet_length(note), 0) + octet_length(at_place) + octet_length(asked::text)), 0) into v_others
    from public.chat_library_highlights where owner_id = p_owner and not (item_id = p_item and id = v_new.id);
  if v_others + 300 + octet_length(v_new.body) + coalesce(octet_length(v_new.note), 0) + octet_length(v_new.at_place) + octet_length(v_asked::text) > p_max_bytes then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;
  insert into public.chat_library_highlights (item_id, id, owner_id, at_place, body, note, hue, label, asked, created_at, updated_at)
  values (p_item, v_new.id, p_owner, v_new.at_place, v_new.body, v_new.note, coalesce(v_new.hue, 1), v_new.label, v_asked, coalesce(v_new.created_at, now()), coalesce(v_new.updated_at, now()))
  on conflict (item_id, id) do update set
    at_place = case when excluded.updated_at >= chat_library_highlights.updated_at then excluded.at_place else chat_library_highlights.at_place end,
    body = case when excluded.updated_at >= chat_library_highlights.updated_at then excluded.body else chat_library_highlights.body end,
    note = case when excluded.updated_at >= chat_library_highlights.updated_at then excluded.note else chat_library_highlights.note end,
    hue = case when excluded.updated_at >= chat_library_highlights.updated_at then excluded.hue else chat_library_highlights.hue end,
    label = case when excluded.updated_at >= chat_library_highlights.updated_at then excluded.label else chat_library_highlights.label end,
    asked = excluded.asked,
    updated_at = greatest(excluded.updated_at, chat_library_highlights.updated_at);
  return jsonb_build_object('ok', true);
end $$;

-- Everything on a person's shelves in one answer, highlights with their item, and what it all takes up.
create or replace function public.chat_library_list(p_owner uuid, p_limit bigint, p_item uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'usage', public.chat_library_usage_json(p_owner, p_limit),
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) - 'owner_id' || jsonb_build_object('highlights', coalesce(h.list, '[]')) order by i.created_at desc)
        from public.chat_library_items i
        left join (
          select item_id, jsonb_agg(to_jsonb(m) - 'owner_id' - 'item_id' order by m.created_at) as list
            from public.chat_library_highlights m
           where m.owner_id = p_owner and (p_item is null or m.item_id = p_item)
           group by item_id) h on h.item_id = i.id
       where i.owner_id = p_owner and (p_item is null or i.id = p_item)), '[]'))
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'chat_library_lock(uuid)',
    'chat_library_usage_json(uuid, bigint)',
    'chat_library_hold(uuid, uuid, bigint, text[], bigint, integer)',
    'chat_library_lapse(uuid, uuid)',
    'chat_library_release(uuid, uuid)',
    'chat_library_settle(uuid, uuid, jsonb)',
    'chat_library_add_link(uuid, jsonb, integer)',
    'chat_library_remove(uuid, uuid)',
    'chat_library_to_link(uuid, uuid)',
    'chat_library_set_place(uuid, uuid, text, real, text, timestamptz)',
    'chat_library_mark(uuid, uuid, jsonb, integer, bigint)',
    'chat_library_list(uuid, bigint, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Only the server reaches the bucket. A policy that names it, or one for people that names no bucket at all, would open it:
-- then nothing here is applied, and the message says which policy to look at.
do $$
declare
  v_policy text;
begin
  select policyname into v_policy from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and permissive = 'PERMISSIVE'
     and (concat(qual, ' ', with_check) ilike '%chat-library%'
          or (roles && array['public', 'anon', 'authenticated']::name[] and concat(qual, ' ', with_check) not ilike '%bucket_id%'))
   limit 1;
  if found then
    raise exception 'chat-library must stay private, but the storage policy "%" reaches it. Limit that policy to its own bucket, then apply this file again.', v_policy;
  end if;
end $$;

commit;

-- PostgREST learns the new functions and tables at once instead of at its next reload.
notify pgrst, 'reload schema';

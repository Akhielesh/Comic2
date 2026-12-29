-- A person's boards (and later their saved data sets), so they follow the account from one device to the next
-- (server/src/routes/spaceDocs.ts, services/board/sync.ts).
--
-- Additive and idempotent: it can run twice and touches no other table. Until it is applied the route answers
-- `reason: 'storage_disabled'` and boards simply stay in the browser they were made in.
--
--   * One row per document. The body is AES-256-GCM encrypted by the server before it is written
--     (server/src/lib/secureStore.ts); the row itself says only what kind of thing it is and when it changed.
--   * `rev` counts the saves of a row. A save names the revision it was made from and only lands on that one, so two
--     devices cannot silently overwrite each other.
--   * A removed document leaves an empty row for a while (`deleted`), so the account's other devices remove it too
--     instead of bringing it back. The route clears those after 90 days.
--
-- RLS is on with no policies and no grants to anon or authenticated: only the server reads or writes it. The rows go
-- with the account: the key cascades from auth.users, and account_deletion.sql lists the table as well.
begin;

create table if not exists public.user_space_docs (
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_id text not null check (doc_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  kind text not null check (kind ~ '^[a-z][a-z0-9_-]{0,31}$'),
  encrypted_data text,
  iv text,
  rev bigint not null default 1 check (rev > 0),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_id),
  -- A live row has a body and a removed one has none.
  constraint user_space_docs_body check (
    (deleted and encrypted_data is null and iv is null) or (not deleted and encrypted_data is not null and iv is not null)
  )
);

create index if not exists user_space_docs_removed_idx on public.user_space_docs (user_id, updated_at) where deleted;

alter table public.user_space_docs enable row level security;
revoke all on public.user_space_docs from public, anon, authenticated;
grant select, insert, update, delete on public.user_space_docs to service_role;

commit;

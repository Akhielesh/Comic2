-- Comic Sharing System
-- Supports public links (login required to view) and private sharing
-- with email/username access control, time limits, and download protection.
-- A link only ever serves a project owned by the share's owner (checked by the server on
-- every token read, GET /api/shares/token/:token).

create table if not exists public.comic_shares (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id),
  share_type text not null check (share_type in ('public', 'private')),
  share_token text unique not null default encode(gen_random_bytes(16), 'hex'),
  allowed_emails text[] default '{}',
  allowed_usernames text[] default '{}',
  expires_at timestamptz,
  allow_download boolean default false,
  allow_reshare boolean default false,
  created_at timestamptz default now(),
  revoked_at timestamptz
);

-- Index for fast token lookups
create index if not exists idx_comic_shares_token on public.comic_shares (share_token);
create index if not exists idx_comic_shares_project on public.comic_shares (project_id);

-- Access: the backend is the only reader and writer of this table (server/src/routes/sharing.ts
-- uses the service role for create, list, revoke and token reads), and no browser code queries
-- it. So the API roles get no grants and no policies: RLS stays on with nothing allowed, and
-- the service role (not subject to RLS) keeps working. Safe to run again.
alter table public.comic_shares enable row level security;

drop policy if exists shares_owner_all on public.comic_shares;
drop policy if exists shares_recipient_read on public.comic_shares;

revoke all on public.comic_shares from anon, authenticated;

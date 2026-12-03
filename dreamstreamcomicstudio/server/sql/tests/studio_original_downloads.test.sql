\set ON_ERROR_STOP on
-- Readers may download a Studio Original (studio_original_downloads.sql): the share card and the public payload say
-- allowDownload true, for anon and signed-in readers alike; every other field, the row filter and the grants stay as
-- studio_original_editions.sql made them; re-applying the editions file and then this one keeps downloads on.
create table public.comic_publications(slug text,asset_key text);
grant select on public.comic_publications to service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
\ir ../studio_original_editions.sql
insert into public.studio_original_editions(book_key,slug,source_digest,asset_key,status,checked_digest,gate_hash,checked_at,
  moderation_status,rating,snapshot,card,cover_path,published_at)
values ('orchard','DSOriginalTree001',repeat('a',64),'OrchardFixtureKey00001','live',repeat('a',64),repeat('a',24),now(),'cleared','G',
  jsonb_build_object('pages',(select jsonb_agg(i) from generate_series(1,15) i)),'{"title":"Fixture","pageCount":15}',
  'pub/OrchardFixtureKey00001/cover.webp','2026-11-01T00:00:00Z');
-- Before: the editions file hid downloads on every edition (the bug this fixes).
do $$ begin assert public.comic_originals_share_card('DSOriginalTree001')->>'allowDownload'='false'; end $$;
create temp table before_card as select public.comic_originals_share_card('DSOriginalTree001') as card;
\ir ../studio_original_downloads.sql
\ir ../studio_original_downloads.sql
do $$ declare before jsonb=(select card from before_card); after jsonb=public.comic_originals_share_card('DSOriginalTree001'); begin
  assert after->'allowDownload'='true'::jsonb, after::text;
  -- Only the switch changed.
  assert after-'allowDownload'=before-'allowDownload', after::text;
  assert after->>'visibility'='public' and after->'allowEmbed'='true'::jsonb and after->>'assetKey'='OrchardFixtureKey00001';
  assert public.comic_originals_public_payload('DSOriginalTree001')#>>'{publication,allowDownload}'='true';
  assert has_function_privilege('anon','public.comic_originals_share_card(text)','execute');
  assert has_function_privilege('authenticated','public.comic_originals_share_card(text)','execute');
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.comic_originals_share_card(text)'::regprocedure);
end $$;
set role anon;
do $$ begin
  assert public.comic_originals_public_payload('DSOriginalTree001')#>>'{publication,allowDownload}'='true';
  assert public.comic_originals_share_card('DSOriginalNope001') is null;
end $$;
reset role;
-- A withdrawn edition still has no card at all.
update public.studio_original_editions set status='withdrawn';
do $$ begin assert public.comic_originals_share_card('DSOriginalTree001') is null; end $$;
update public.studio_original_editions set status='live';
-- The documented order: re-applying the editions file turns downloads off again until this file follows it.
\ir ../studio_original_editions.sql
do $$ begin assert public.comic_originals_share_card('DSOriginalTree001')->>'allowDownload'='false'; end $$;
\ir ../studio_original_downloads.sql
do $$ begin assert public.comic_originals_share_card('DSOriginalTree001')->>'allowDownload'='true'; end $$;
\echo STUDIO_ORIGINAL_DOWNLOADS_OK

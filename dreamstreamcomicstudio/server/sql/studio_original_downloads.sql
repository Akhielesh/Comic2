-- Readers may download a Studio Original (fx-library). ASK-FIRST: the owner signs off before it is applied; not applied
-- by the change that adds it (docs/features/public-library.md records the decision).
--
-- The rule for every share and public link is read-only, and readers may download. comic_originals_share_card
-- (studio_original_editions.sql) answered 'allowDownload', false for every edition, so the public reader hid PDF and
-- page downloads on the Originals only, while a member publication allows them by default (PUBLISH_DEFAULTS). Nothing
-- recorded that as an editorial choice. This re-creates the function with 'allowDownload', true and every other field,
-- the row filter, the language and the grants exactly as before; comic_originals_public_payload reads it, so the
-- reader, the share page and its link preview follow.
--
-- Apply after studio_original_editions.sql; re-apply it whenever that file is re-applied (it re-creates the function
-- with downloads off). Idempotent (create or replace, the same signature). Test:
-- server/sql/tests/studio_original_downloads.test.sql.
begin;

do $$
begin
  if to_regclass('public.studio_original_editions') is null or to_regprocedure('public.comic_originals_share_card(text)') is null then
    raise exception 'apply studio_original_editions.sql before studio_original_downloads.sql';
  end if;
end $$;

create or replace function public.comic_originals_share_card(p_slug text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('slug',e.slug,'visibility','public','languages',jsonb_build_array('en'),'defaultLang','en',
   'allowDownload',true,'allowEmbed',true,'startPage',null,'publishedAt',(extract(epoch from e.published_at)*1000)::bigint,
   'updatedAt',(extract(epoch from e.published_at)*1000)::bigint,'assetKey',e.asset_key,'card',e.card,'rating',e.rating)
 from public.studio_original_editions e where e.slug=p_slug and e.status='live' and e.checked_digest=e.source_digest
$$;
revoke all on function public.comic_originals_share_card(text) from public,anon,authenticated,service_role;
grant execute on function public.comic_originals_share_card(text) to anon,authenticated,service_role;
commit;

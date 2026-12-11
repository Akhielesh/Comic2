\set ON_ERROR_STOP 1
create schema if not exists storage;
create table storage.buckets(id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]);
insert into storage.buckets values
  ('comic-private',false,41943040,array['image/webp','image/png','image/jpeg']),
  ('comic-assets',true,10485760,array['image/webp']);
\ir ../comic_public_audio.sql
\ir ../comic_public_audio.sql
do $$ begin
  assert (select allowed_mime_types=array['image/webp','audio/wav'] and file_size_limit=10485760 and public is true from storage.buckets where id='comic-assets');
  assert (select allowed_mime_types=array['image/webp','image/png','image/jpeg'] from storage.buckets where id='comic-private');
end $$;
update storage.buckets set allowed_mime_types=null where id='comic-assets';
\ir ../comic_public_audio.sql
do $$ begin
  assert (select allowed_mime_types is null from storage.buckets where id='comic-assets');
end $$;
\echo COMIC_PUBLIC_AUDIO_OK

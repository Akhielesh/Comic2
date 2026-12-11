\set ON_ERROR_STOP 1
create schema if not exists storage;
create table storage.buckets(id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]);
insert into storage.buckets values
  ('comic-private',false,41943040,array['image/webp','image/png','image/jpeg']),
  ('comic-assets',true,10485760,array['image/webp']);
\ir ../comic_private_audio.sql
\ir ../comic_private_audio.sql
do $$ begin
  assert (select allowed_mime_types=array['image/webp','image/png','image/jpeg','audio/wav'] and file_size_limit=41943040 and public is false from storage.buckets where id='comic-private');
  assert (select allowed_mime_types=array['image/webp'] from storage.buckets where id='comic-assets');
end $$;
update storage.buckets set allowed_mime_types=null where id='comic-private';
\ir ../comic_private_audio.sql
do $$ begin
  assert (select allowed_mime_types is null from storage.buckets where id='comic-private');
end $$;
\echo COMIC_PRIVATE_AUDIO_OK

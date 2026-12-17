-- Readers hear the cast (TR-1; docs/features/table-read.md): when the author turns it on, a publish copies the cast's
-- recordings of the published editions into the publication's own opaque lane of the public bucket
-- (pub/<key>/audio-<sha12>.wav, WAV only), beside the published pages. Additive and idempotent: audio/wav is appended
-- to comic-assets' allowed types once; nothing else about the bucket changes (it stays public by exact path, with no
-- listing). A bucket that allows every type (allowed_mime_types null) is left as it is.
-- Until this is applied a publish that would copy recordings publishes without them (readers hear their device's voice).
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'comic-assets' and public is true) then
    raise exception 'The public comic-assets bucket is required';
  end if;
  update storage.buckets
     set allowed_mime_types = array_append(allowed_mime_types, 'audio/wav')
   where id = 'comic-assets'
     and allowed_mime_types is not null
     and not ('audio/wav' = any (allowed_mime_types));
end $$;

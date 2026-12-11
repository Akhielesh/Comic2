-- Table read (TR-1; docs/features/table-read.md): the private bucket also takes the recorded lines of a table read
-- (u/<user>/p/<project>/audio/<id>.wav, WAV only). Additive and idempotent: audio/wav is appended to comic-private's
-- allowed types once; nothing else about the bucket changes (no policies: only the server reads or writes it, and the
-- owner gets 5-minute signed links). A bucket that allows every type (allowed_mime_types null) is left as it is.
-- Until this is applied the Table read checks storage before any paid call and says it can't save recordings yet.
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'comic-private' and public is false) then
    raise exception 'The private comic-private bucket is required';
  end if;
  update storage.buckets
     set allowed_mime_types = array_append(allowed_mime_types, 'audio/wav')
   where id = 'comic-private'
     and allowed_mime_types is not null
     and not ('audio/wav' = any (allowed_mime_types));
end $$;

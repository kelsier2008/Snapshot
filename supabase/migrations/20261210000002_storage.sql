-- Storage buckets. Everything holding personal photographs is PRIVATE and is only
-- reachable through short-lived signed URLs created for authorised users.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('photos',       'photos',       false, 10485760, array['image/jpeg','image/png','image/webp']),
  ('room-photos',  'room-photos',  false, 10485760, array['image/jpeg','image/png','image/webp']),
  ('exports',      'exports',      false, 20971520, array['image/jpeg','image/png']),
  ('avatars',      'avatars',      true,   2097152, array['image/jpeg','image/png','image/webp']),
  -- previews and background art of *published* templates (never personal photos)
  ('templates',    'templates',    true,   5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Per-user folders: <uid>/...
create policy "own folder read" on storage.objects for select to authenticated
  using (bucket_id in ('photos','exports','avatars','templates')
         and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own folder insert" on storage.objects for insert to authenticated
  with check (bucket_id in ('photos','exports','avatars','templates')
         and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own folder update" on storage.objects for update to authenticated
  using (bucket_id in ('photos','exports','avatars','templates')
         and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('photos','exports','avatars','templates')
         and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own folder delete" on storage.objects for delete to authenticated
  using (bucket_id in ('photos','exports','avatars','templates')
         and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Room photos: <room_id>/<uploader_uid>/<file>
create policy "room photos read" on storage.objects for select to authenticated
  using (bucket_id = 'room-photos'
         and public.is_room_member(((storage.foldername(name))[1])::uuid));
create policy "room photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'room-photos'
         and public.is_room_member(((storage.foldername(name))[1])::uuid)
         and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy "room photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'room-photos'
         and ((storage.foldername(name))[2] = (select auth.uid())::text
              or public.is_room_owner(((storage.foldername(name))[1])::uuid)));

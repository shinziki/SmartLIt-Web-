-- Apply after supabase_teams.sql.
begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-banners', 'team-banners', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists team_banner_read on storage.objects;
create policy team_banner_read on storage.objects for select to authenticated
using (bucket_id = 'team-banners' and name in
  (select id::text || suffix from unnest(public.sa_coach_team_ids()) as teams(id)
   cross join (values ('/banner'), ('/profile')) as photos(suffix)));

drop policy if exists team_banner_add on storage.objects;
create policy team_banner_add on storage.objects for insert to authenticated
with check (bucket_id = 'team-banners' and name in
  (select id::text || suffix from unnest(public.sa_coach_team_ids()) as teams(id)
   cross join (values ('/banner'), ('/profile')) as photos(suffix)));

drop policy if exists team_banner_replace on storage.objects;
create policy team_banner_replace on storage.objects for update to authenticated
using (bucket_id = 'team-banners' and name in
  (select id::text || suffix from unnest(public.sa_coach_team_ids()) as teams(id)
   cross join (values ('/banner'), ('/profile')) as photos(suffix)))
with check (bucket_id = 'team-banners' and name in
  (select id::text || suffix from unnest(public.sa_coach_team_ids()) as teams(id)
   cross join (values ('/banner'), ('/profile')) as photos(suffix)));
commit;

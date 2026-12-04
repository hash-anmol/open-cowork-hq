-- Idea notes: editable markdown with a title, colour, pin and images.
alter table public.ideas add column if not exists title text;
alter table public.ideas add column if not exists color text not null default 'amber';
alter table public.ideas add column if not exists pinned boolean not null default false;
alter table public.ideas add column if not exists updated_at timestamptz default now();
alter table public.ideas add column if not exists updated_by uuid references public.profiles(id) on delete set null;
alter table public.ideas drop constraint if exists ideas_body_check;

-- Images dropped into notes. Public read (unguessable names), signed-in team can upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('idea-images', 'idea-images', true, 8388608, array['image/png','image/jpeg','image/gif','image/webp','image/avif'])
on conflict (id) do update set public = true, file_size_limit = 8388608;

drop policy if exists "idea images upload" on storage.objects;
create policy "idea images upload" on storage.objects for insert to authenticated with check (bucket_id = 'idea-images');
drop policy if exists "idea images delete" on storage.objects;
create policy "idea images delete" on storage.objects for delete to authenticated using (bucket_id = 'idea-images');

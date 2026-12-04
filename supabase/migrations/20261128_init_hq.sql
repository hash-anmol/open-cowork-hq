-- Cowork HQ base schema. The invite code is created by the 20261204 migration, never committed.
create schema if not exists private;
create table private.settings (key text primary key, value text not null);
-- insert into private.settings values ('invite_code','HQ-XXXXXXXX');
revoke all on schema private from anon, authenticated;

create or replace function private.gate_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data->>'invite_code','') <> (select value from private.settings where key='invite_code') then
    raise exception 'Invalid invite code';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;
create trigger gate_signup before insert on auth.users for each row execute function private.gate_signup();

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default 'Teammate', color text not null default '#4f7cff',
  focus_music text default 'rain', voice_link text, created_at timestamptz default now()
);
create or replace function private.new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare palette text[] := array['#4f7cff','#ff7a59','#22b07d','#a35cff','#ff4f8b','#f5a623'];
begin
  insert into public.profiles(id,name,color) values (new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
    palette[1 + floor(random()*6)::int]);
  return new;
end $$;
create trigger new_profile after insert on auth.users for each row execute function private.new_profile();

create table public.blocks (
  id uuid primary key default gen_random_uuid(), title text not null, notes text,
  starts_at timestamptz not null,
  focus_min int not null default 50 check (focus_min between 5 and 240),
  break_min int not null default 10 check (break_min between 0 and 60),
  rounds int not null default 1 check (rounds between 1 and 8),
  repeat text not null default 'none' check (repeat in ('none','daily','weekdays')),
  color text not null default 'yellow',
  host uuid not null references public.profiles(id) on delete cascade, created_at timestamptz default now()
);
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  block_id uuid not null references public.blocks(id) on delete cascade, occ_start timestamptz not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pledge text, proof text, result text check (result in ('done','partly','not')),
  joined_at timestamptz default now(), finished_at timestamptz, unique (block_id, occ_start, user_id)
);
create table public.goals (
  id uuid primary key default gen_random_uuid(), title text not null, why text,
  target numeric not null default 100, progress numeric not null default 0, unit text default '%',
  owner uuid references public.profiles(id) on delete set null, due date, color text default 'blue',
  archived boolean default false, created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz default now()
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(), title text not null,
  owner uuid references public.profiles(id) on delete set null,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  goal_id uuid references public.goals(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null, done_at timestamptz, created_at timestamptz default now()
);
create table public.ideas (
  id uuid primary key default gen_random_uuid(), body text not null,
  created_by uuid references public.profiles(id) on delete set null, votes uuid[] not null default '{}',
  status text not null default 'inbox' check (status in ('inbox','later','task','dropped')), created_at timestamptz default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(), user_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(body) <= 2000), created_at timestamptz default now()
);
create table public.boards (
  id uuid primary key default gen_random_uuid(), name text not null default 'Untitled board',
  scene jsonb not null default '{"elements":[]}', updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz default now(), created_at timestamptz default now()
);
create table public.activity (
  id uuid primary key default gen_random_uuid(), user_id uuid references public.profiles(id) on delete cascade,
  kind text not null, body text not null, xp int not null default 0, created_at timestamptz default now()
);
create index on public.activity (created_at desc);
create index on public.messages (created_at desc);
create index on public.tasks (day);

do $$ declare t text; begin
  foreach t in array array['profiles','blocks','attendance','goals','tasks','ideas','messages','boards','activity'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "team read" on public.%I for select to authenticated using (true)', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

create policy "team write" on public.blocks for all to authenticated using (true) with check (true);
create policy "team write" on public.goals for all to authenticated using (true) with check (true);
create policy "team write" on public.tasks for all to authenticated using (true) with check (true);
create policy "team write" on public.ideas for all to authenticated using (true) with check (true);
create policy "team write" on public.boards for all to authenticated using (true) with check (true);
create policy "own row" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "own row" on public.attendance for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own row" on public.messages for insert to authenticated with check (user_id = auth.uid());
create policy "own delete" on public.messages for delete to authenticated using (user_id = auth.uid());
create policy "own row" on public.activity for insert to authenticated with check (user_id = auth.uid());
alter table public.boards replica identity full;

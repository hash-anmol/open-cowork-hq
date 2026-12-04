-- YPT-style time tracking: one row per stretch of work. Pause = end the row, Start = new row.
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  label text not null default 'Deep work',
  source text not null default 'manual' check (source in ('manual', 'block')),
  block_key text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create unique index sessions_one_running on public.sessions (user_id) where ended_at is null;
create index sessions_user_started on public.sessions (user_id, started_at desc);
alter table public.sessions enable row level security;
create policy "team reads sessions" on public.sessions for select to authenticated using (true);
create policy "own sessions insert" on public.sessions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own sessions update" on public.sessions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own sessions delete" on public.sessions for delete to authenticated using (user_id = (select auth.uid()));
alter publication supabase_realtime add table public.sessions;

alter table public.profiles add column if not exists daily_goal_min int not null default 360 check (daily_goal_min between 30 and 960);

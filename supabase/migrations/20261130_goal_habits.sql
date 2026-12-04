-- Goals can now be a number target, a repeating habit with a streak, or a one-off milestone.
alter table public.goals
  add column if not exists kind text not null default 'target' check (kind in ('target', 'habit', 'milestone')),
  add column if not exists every_days int not null default 1 check (every_days between 1 and 90),
  add column if not exists per_period int not null default 1 check (per_period between 1 and 20),
  add column if not exists start_day date;

-- One row per day a habit was done. Whoever logs it earns the XP, recorded here so an undo can take it back.
create table if not exists public.goal_checks (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  xp int not null default 0,
  created_at timestamptz not null default now(),
  unique (goal_id, user_id, day)
);
create index if not exists goal_checks_goal_day on public.goal_checks (goal_id, day desc);
alter table public.goal_checks enable row level security;
create policy "team read" on public.goal_checks for select to authenticated using (true);
create policy "own row" on public.goal_checks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter publication supabase_realtime add table public.goal_checks;

alter table public.tasks
  add column if not exists notes text,
  add column if not exists starred boolean not null default false,
  add column if not exists parent_id uuid references public.tasks(id) on delete cascade,
  add column if not exists due_time time,
  add column if not exists position double precision not null default extract(epoch from now());
alter table public.tasks alter column day drop not null;
create index if not exists tasks_parent on public.tasks(parent_id);

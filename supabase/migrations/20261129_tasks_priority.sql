alter table public.tasks add column if not exists priority smallint check (priority between 1 and 3);

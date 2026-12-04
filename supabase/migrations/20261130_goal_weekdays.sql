-- Habits can be scheduled on certain weekdays (0 = Sunday ... 6 = Saturday) instead of every N days.
alter table public.goals add column if not exists weekdays smallint[];

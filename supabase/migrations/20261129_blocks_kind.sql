alter table public.blocks add column if not exists kind text not null default 'focus' check (kind in ('focus','chat'));

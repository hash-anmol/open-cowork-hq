alter table public.blocks drop constraint if exists blocks_kind_check;
alter table public.blocks add constraint blocks_kind_check check (kind in ('focus','chat','break'));

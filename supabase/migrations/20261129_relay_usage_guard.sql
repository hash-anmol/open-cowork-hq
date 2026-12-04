create table if not exists public.relay_usage (month text primary key, bytes bigint not null default 0);
alter table public.relay_usage enable row level security;
create or replace function public.add_relay_usage(p_bytes bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into public.relay_usage (month, bytes) values (to_char(now(), 'YYYY-MM'), greatest(0, least(p_bytes, 2000000000)))
  on conflict (month) do update set bytes = public.relay_usage.bytes + excluded.bytes;
end $$;
create or replace function public.relay_usage_month() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select bytes from public.relay_usage where month = to_char(now(), 'YYYY-MM')), 0)
$$;
revoke all on function public.add_relay_usage(bigint) from public;
grant execute on function public.add_relay_usage(bigint) to authenticated;
revoke all on function public.relay_usage_month() from public;
grant execute on function public.relay_usage_month() to anon, authenticated;

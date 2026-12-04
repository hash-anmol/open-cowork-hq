-- Open-source setup: team admin, a generated invite code, and a signup gate that fails closed.
-- Safe to run on an existing project (everything is idempotent).

-- Who administers the team. Kept outside public.* so no API client can edit it.
create table if not exists private.admins (user_id uuid primary key references auth.users on delete cascade);

-- Every install gets its own random invite code (set only if none exists yet).
insert into private.settings (key, value)
select 'invite_code', 'HQ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
where not exists (select 1 from private.settings where key = 'invite_code');

-- Signup needs the invite code. A missing or empty code on the server now refuses everyone
-- instead of letting everyone in. The comparison ignores case and surrounding spaces.
create or replace function private.gate_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare want text := (select value from private.settings where key = 'invite_code');
begin
  if want is null or btrim(want) = ''
     or upper(btrim(coalesce(new.raw_user_meta_data->>'invite_code', ''))) <> upper(btrim(want)) then
    raise exception 'Invalid invite code';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;

-- The first person to join with the code becomes the admin.
create or replace function private.new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare palette text[] := array['#4f7cff','#ff7a59','#22b07d','#a35cff','#ff4f8b','#f5a623'];
begin
  perform pg_advisory_xact_lock(7140301);
  insert into public.profiles(id, name, color) values (new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
    palette[1 + floor(random()*6)::int]);
  if not exists (select 1 from private.admins) then
    insert into private.admins(user_id) values (new.id);
  end if;
  return new;
end $$;

-- Installs that already have people: make the earliest profile the admin so someone can manage the team.
insert into private.admins (user_id)
select id from public.profiles order by created_at asc nulls last limit 1
on conflict do nothing;

create or replace function public.am_i_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admins where user_id = auth.uid())
$$;

create or replace function public.get_invite_code() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.am_i_admin() then raise exception 'Admins only'; end if;
  return (select value from private.settings where key = 'invite_code');
end $$;

create or replace function public.rotate_invite_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare fresh text := 'HQ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
begin
  if not public.am_i_admin() then raise exception 'Admins only'; end if;
  update private.settings set value = fresh where key = 'invite_code';
  return fresh;
end $$;

-- Remove someone from the team (their account and their data go with it). Never an admin, never yourself.
create or replace function public.remove_member(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.am_i_admin() then raise exception 'Admins only'; end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  if exists (select 1 from private.admins where user_id = p_user) then raise exception 'Admins cannot be removed'; end if;
  delete from auth.users where id = p_user;
end $$;

revoke all on function public.am_i_admin(), public.get_invite_code(), public.rotate_invite_code(), public.remove_member(uuid) from public, anon;
grant execute on function public.am_i_admin(), public.get_invite_code(), public.rotate_invite_code(), public.remove_member(uuid) to authenticated;

-- Goals can belong to everyone (owners null) or any chosen set of people; finishing one pays XP to all of them.
alter table public.goals add column if not exists completed_at timestamptz;
alter table public.goals add column if not exists owners uuid[];
alter table public.goals add column if not exists awarded_at timestamptz;
update public.goals set owners = array[owner] where owner is not null and owners is null;
update public.goals set awarded_at = completed_at where completed_at is not null and awarded_at is null;

create or replace function public.finish_goal(p_goal uuid, p_xp int, p_title text) returns void
language plpgsql security definer set search_path = public as $$
declare g public.goals; ids uuid[]; me uuid := auth.uid(); u uuid;
begin
  if not exists (select 1 from profiles where id = me) then raise exception 'not signed in'; end if;
  select * into g from goals where id = p_goal;
  if not found then raise exception 'no such goal'; end if;
  update goals set completed_at = coalesce(completed_at, now()) where id = p_goal;
  if g.awarded_at is not null then return; end if;
  ids := case when g.owners is null or cardinality(g.owners) = 0 then array(select id from profiles) else g.owners end;
  update goals set awarded_at = now() where id = p_goal;
  foreach u in array ids loop
    insert into activity (user_id, kind, body, xp)
    values (u, 'goal', case when u = me then 'finished the goal “' || p_title || '”' else 'shared in finishing the goal “' || p_title || '”' end, least(greatest(p_xp, 0), 100));
  end loop;
end $$;

create or replace function public.reopen_goal(p_goal uuid, p_xp int, p_title text) returns void
language plpgsql security definer set search_path = public as $$
declare g public.goals; ids uuid[]; me uuid := auth.uid(); u uuid;
begin
  if not exists (select 1 from profiles where id = me) then raise exception 'not signed in'; end if;
  select * into g from goals where id = p_goal;
  if not found then raise exception 'no such goal'; end if;
  update goals set completed_at = null where id = p_goal;
  if g.awarded_at is null then return; end if;
  ids := case when g.owners is null or cardinality(g.owners) = 0 then array(select id from profiles) else g.owners end;
  update goals set awarded_at = null where id = p_goal;
  foreach u in array ids loop
    insert into activity (user_id, kind, body, xp)
    values (u, 'goal', 'reopened the goal “' || p_title || '”', -least(greatest(p_xp, 0), 100));
  end loop;
end $$;

revoke all on function public.finish_goal(uuid, int, text) from public, anon;
revoke all on function public.reopen_goal(uuid, int, text) from public, anon;
grant execute on function public.finish_goal(uuid, int, text) to authenticated;
grant execute on function public.reopen_goal(uuid, int, text) to authenticated;

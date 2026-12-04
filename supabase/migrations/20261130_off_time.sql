-- Off time: a daily window each person protects. Everyone can read it (it shows on their desk card).
alter table public.profiles
  add column if not exists off_on boolean not null default false,
  add column if not exists off_start text not null default '22:00',
  add column if not exists off_end text not null default '07:00',
  add column if not exists off_days smallint[] not null default '{0,1,2,3,4,5,6}',
  add column if not exists off_note text,
  add column if not exists off_remind smallint[] not null default '{30,15,5}',
  add column if not exists off_tz text;

-- Minutes before off time set aside to write down tasks and plan tomorrow.
alter table public.profiles add column if not exists off_buffer smallint not null default 20;

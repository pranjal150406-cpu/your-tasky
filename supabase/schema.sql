-- Your Tasky: database setup.
-- Run this once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- It is safe to run again (it skips or replaces what already exists).

create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 500),
  description  text not null default '' check (char_length(description) <= 10000),
  status       text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  priority     text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  start_date   timestamptz,
  due_date     timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists tasks_user_id_idx on public.tasks (user_id);

-- Row-level security: each user can only see and change their own tasks.
alter table public.tasks enable row level security;

drop policy if exists "Users read own tasks" on public.tasks;
create policy "Users read own tasks" on public.tasks
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users add own tasks" on public.tasks;
create policy "Users add own tasks" on public.tasks
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users edit own tasks" on public.tasks;
create policy "Users edit own tasks" on public.tasks
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete own tasks" on public.tasks;
create policy "Users delete own tasks" on public.tasks
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.tasks to authenticated;

-- Timestamps are decided by the server, so every device agrees:
-- updated_at on every change, completed_at when a task becomes done (cleared if reopened).
create or replace function public.tasks_set_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.completed_at := case when new.status = 'done' then now() else null end;
  else
    new.created_at := old.created_at;
    new.user_id := old.user_id;
    if new.status = 'done' then
      new.completed_at := coalesce(old.completed_at, now());
    else
      new.completed_at := null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tasks_set_timestamps on public.tasks;
create trigger tasks_set_timestamps
  before insert or update on public.tasks
  for each row execute function public.tasks_set_timestamps();

-- ───────────────────────────────────────────── Profiles (Team mode, step 1) ─────
-- One row per account with the name teammates see (never the email).
-- The database fills it in by itself: when someone signs up, and whenever they change their name.
-- The app only changes the name on the account; it never writes to this table directly.

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- For now you can only see your own profile. Team mode step 2 adds "and the people in your teams".
drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

-- Reading only: no insert/update/delete for the app, so nobody can rename someone else.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- Which name to show, same order as the app (src/services/auth.ts):
-- the name they chose in Your Tasky, else the one from sign-up / Google, else the start of their email.
create or replace function public.profile_name(meta jsonb, email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(coalesce(
    nullif(btrim(meta ->> 'display_name'), ''),
    nullif(btrim(meta ->> 'name'), ''),
    nullif(btrim(meta ->> 'full_name'), ''),
    nullif(split_part(coalesce(email, ''), '@', 1), ''),
    'Guest'
  ), 80);
$$;
revoke execute on function public.profile_name(jsonb, text) from public, anon, authenticated;

create or replace function public.sync_profile()
returns trigger
language plpgsql
security definer -- runs as the database owner, so it may write to profiles
set search_path = ''
as $$
begin
  insert into public.profiles as p (id, name)
  values (new.id, public.profile_name(new.raw_user_meta_data, new.email))
  on conflict (id) do update set name = excluded.name, updated_at = now()
  where p.name is distinct from excluded.name;
  return new;
exception when others then
  -- Never let a profile problem stop someone from signing up or logging in.
  raise warning 'sync_profile failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists sync_profile_on_signup on auth.users;
create trigger sync_profile_on_signup
  after insert on auth.users
  for each row execute function public.sync_profile();

-- Only when the name data or email changes (not on every log-in).
drop trigger if exists sync_profile_on_change on auth.users;
create trigger sync_profile_on_change
  after update on auth.users
  for each row
  when (old.raw_user_meta_data is distinct from new.raw_user_meta_data or old.email is distinct from new.email)
  execute function public.sync_profile();

-- Accounts made before this table existed get their profile now.
insert into public.profiles as p (id, name)
select id, public.profile_name(raw_user_meta_data, email) from auth.users
on conflict (id) do update set name = excluded.name, updated_at = now()
where p.name is distinct from excluded.name;

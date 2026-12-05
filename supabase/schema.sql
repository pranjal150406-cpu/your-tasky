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

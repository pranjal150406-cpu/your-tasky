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
-- How it repeats (your own tasks): see "Tasks that repeat" further down.
alter table public.tasks add column if not exists repeat jsonb;

-- Row-level security: you see and change your own tasks. Team tasks (given by a team owner to a member)
-- add a few columns and rules: they're further down, after the teams tables ("Team tasks").
alter table public.tasks enable row level security;

grant select, insert, update, delete on public.tasks to authenticated;

-- Timestamps are decided by the server, so every device agrees:
-- updated_at on every change, completed_at when a task becomes done (cleared if reopened),
-- and for team tasks submitted_at, when the member hands it in (the column is added further down).
create or replace function public.tasks_set_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.completed_at := case when new.status = 'done' then now() else null end;
    new.submitted_at := case when new.status = 'submitted' then now() else null end;
  else
    new.created_at := old.created_at;
    -- A task keeps its owner. The one exception: a team task follows its team's owner, when the team
    -- is handed over (hand_over_team() further down). Nothing else can move a task to someone else.
    if old.team_id is null or new.user_id is distinct from (select t.owner_id from public.teams t where t.id = old.team_id) then
      new.user_id := old.user_id;
    end if;
    if new.status = 'done' then
      new.completed_at := coalesce(old.completed_at, now());
    else
      new.completed_at := null;
    end if;
    -- The latest hand-in. It stays once the owner marks the task Done (so "submitted late" is still known),
    -- and goes when the task is sent back.
    if new.status = 'submitted' then
      new.submitted_at := case when old.status = 'submitted' then old.submitted_at else now() end;
    elsif new.status = 'done' then
      new.submitted_at := old.submitted_at;
    else
      new.submitted_at := null;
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

-- Who can read a profile (you, and the people in your teams) is set further down, after the teams tables.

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

-- ───────────────────────────────────────────── Teams (Team mode, step 2) ─────
-- A team has one owner (whoever made it) and members who joined with its invite link.
-- The database itself enforces every rule here, not just the app's buttons:
-- - you only see teams you're in, and the names of the people in them (never their email);
-- - only the owner sees the invite link, renames or deletes the team, or removes someone;
-- - a member can leave; nobody can add themselves to a team without a working invite link.

create table if not exists public.teams (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists teams_owner_id_idx on public.teams (owner_id);

create table if not exists public.team_members (
  team_id   uuid not null references public.teams (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index if not exists team_members_user_id_idx on public.team_members (user_id);

-- The invite link's code, in a table of its own so that only the owner can read it.
create table if not exists public.team_invites (
  team_id uuid primary key references public.teams (id) on delete cascade,
  code    text not null unique,
  enabled boolean not null default true
);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;

-- Helpers for the security rules. "security definer" lets them look at team_members
-- without going through team_members' own rules (which would loop forever).
create or replace function public.is_team_member(team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members m
    where m.team_id = team and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_team_owner(team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.teams t
    where t.id = team and t.owner_id = (select auth.uid())
  );
$$;

-- True when the logged-in user and `other` are in at least one team together.
create or replace function public.shares_team_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members mine
    join public.team_members theirs on theirs.team_id = mine.team_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = other
  );
$$;

revoke execute on function public.is_team_member(uuid), public.is_team_owner(uuid), public.shares_team_with(uuid)
  from public, anon;
grant execute on function public.is_team_member(uuid), public.is_team_owner(uuid), public.shares_team_with(uuid)
  to authenticated;

-- Profiles: your own, and the people you share a team with.
drop policy if exists "Users read own profile" on public.profiles;
drop policy if exists "Users read own and teammates' profiles" on public.profiles;
create policy "Users read own and teammates' profiles" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id or public.shares_team_with(id));

-- Teams: members see their teams; only the owner renames (name only) or deletes one.
-- New teams are made with create_team() below, so the owner and the invite link always come with them.
drop policy if exists "Members read their teams" on public.teams;
create policy "Members read their teams" on public.teams
  for select to authenticated using (public.is_team_member(id));

drop policy if exists "Owners rename their teams" on public.teams;
create policy "Owners rename their teams" on public.teams
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners delete their teams" on public.teams;
create policy "Owners delete their teams" on public.teams
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Members: everyone in a team sees who else is in it. People join with join_team() below.
-- The owner can remove members; a member can leave. Nobody can remove the owner.
drop policy if exists "Members see their teammates" on public.team_members;
create policy "Members see their teammates" on public.team_members
  for select to authenticated using (public.is_team_member(team_id));

drop policy if exists "Owners remove members, members leave" on public.team_members;
create policy "Owners remove members, members leave" on public.team_members
  for delete to authenticated
  using (role <> 'owner' and ((select auth.uid()) = user_id or public.is_team_owner(team_id)));

-- Invite links: only the owner sees the link or switches it on and off.
-- A new link (the old one stops working) comes from new_team_invite() below.
drop policy if exists "Owners read their invite link" on public.team_invites;
create policy "Owners read their invite link" on public.team_invites
  for select to authenticated using (public.is_team_owner(team_id));

drop policy if exists "Owners switch their invite link" on public.team_invites;
create policy "Owners switch their invite link" on public.team_invites
  for update to authenticated
  using (public.is_team_owner(team_id))
  with check (public.is_team_owner(team_id));

-- What the app may do to each table at all (the rules above then pick the rows).
revoke all on public.teams, public.team_members, public.team_invites from anon, authenticated;
grant select, delete on public.teams to authenticated;
grant update (name) on public.teams to authenticated;
grant select, delete on public.team_members to authenticated;
grant select on public.team_invites to authenticated;
grant update (enabled) on public.team_invites to authenticated;

-- A new invite code: 10 characters from a 32-letter alphabet with no look-alikes (no i, l, o, u),
-- so about a million billion possible links: nobody can guess one.
create or replace function public.new_invite_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('0123456789abcdefghjkmnpqrstvwxyz', get_byte(r.bytes, i) % 32 + 1, 1), '' order by i)
  from (select decode(replace(gen_random_uuid()::text, '-', ''), 'hex') as bytes) r,
       unnest(array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12]) as i; -- only a UUID's fully random bytes
$$;
revoke execute on function public.new_invite_code() from public, anon, authenticated;

-- Makes a team: you become its owner, and it gets an invite link (switched on). Returns the team's id.
create or replace function public.create_team(team_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := btrim(coalesce(team_name, ''));
  new_id uuid;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if char_length(clean) not between 1 and 60 then
    raise exception 'A team name needs 1 to 60 characters.';
  end if;
  if (select count(*) from public.teams t where t.owner_id = me) >= 20 then
    raise exception 'You can own up to 20 teams. Delete one you don’t use to make a new one.';
  end if;
  insert into public.teams (name, owner_id) values (clean, me) returning id into new_id;
  insert into public.team_members (team_id, user_id, role) values (new_id, me, 'owner');
  insert into public.team_invites (team_id, code) values (new_id, public.new_invite_code());
  return new_id;
end;
$$;

-- What an invite link's page shows before joining: the team, who made it, how many people.
-- Anyone with the link may look, even before logging in (the link is the secret).
-- A link that's switched off shows nothing about the team, except to people already in it.
drop function if exists public.invite_preview(text);
create function public.invite_preview(invite_code text)
returns table (team_id uuid, team_name text, owner_name text, member_count int, enabled boolean, joined boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  inv record;
  is_in boolean;
begin
  select i.team_id, i.enabled into inv
  from public.team_invites i
  where i.code = lower(btrim(coalesce(invite_code, '')));
  if not found then
    return; -- no such link: no rows
  end if;
  is_in := exists (
    select 1 from public.team_members m where m.team_id = inv.team_id and m.user_id = (select auth.uid())
  );
  if not inv.enabled and not is_in then
    return query select null::uuid, null::text, null::text, null::int, false, false;
    return;
  end if;
  return query
    select t.id, t.name, coalesce(p.name, 'Someone'),
           (select count(*)::int from public.team_members m where m.team_id = t.id),
           inv.enabled, is_in
    from public.teams t
    left join public.profiles p on p.id = t.owner_id
    where t.id = inv.team_id;
end;
$$;

-- Joins the team behind an invite link as a member. Returns the team's id
-- (also when you're already in it, so pressing Join twice is harmless).
create or replace function public.join_team(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  inv record;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  select i.team_id, i.enabled into inv
  from public.team_invites i
  where i.code = lower(btrim(coalesce(invite_code, '')));
  if not found then
    raise exception 'This invite link doesn’t work. Ask the team owner for a new one.';
  end if;
  if exists (select 1 from public.team_members m where m.team_id = inv.team_id and m.user_id = me) then
    return inv.team_id;
  end if;
  if not inv.enabled then
    raise exception 'This invite link is switched off. Ask the team owner to switch it back on.';
  end if;
  if (select count(*) from public.team_members m where m.team_id = inv.team_id) >= 50 then
    raise exception 'This team is full: a team can have up to 50 people.';
  end if;
  insert into public.team_members (team_id, user_id, role) values (inv.team_id, me, 'member')
  on conflict do nothing;
  return inv.team_id;
end;
$$;

-- Owner only: replaces the invite link with a new one (and switches it on). The old link stops working.
create or replace function public.new_team_invite(team uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_code text := public.new_invite_code();
begin
  if not public.is_team_owner(team) then
    raise exception 'Only the team owner can make a new invite link.';
  end if;
  update public.team_invites set code = new_code, enabled = true where team_id = team;
  if not found then
    insert into public.team_invites (team_id, code) values (team, new_code);
  end if;
  return new_code;
end;
$$;

-- The teams you're in, with your role, the owner's name and how many people are in each.
-- Runs with your own permissions, so the security rules above still apply.
drop function if exists public.my_teams();
create function public.my_teams()
returns table (id uuid, name text, owner_id uuid, owner_name text, role text, member_count int, created_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select t.id, t.name, t.owner_id, coalesce(p.name, 'Someone'), m.role,
         (select count(*)::int from public.team_members x where x.team_id = t.id),
         t.created_at
  from public.team_members m
  join public.teams t on t.id = m.team_id
  left join public.profiles p on p.id = t.owner_id
  where m.user_id = (select auth.uid())
  order by t.created_at;
$$;

-- The people in one of your teams: owner first, then in the order they joined.
drop function if exists public.team_member_list(uuid);
create function public.team_member_list(team uuid)
returns table (user_id uuid, name text, role text, joined_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select m.user_id, coalesce(p.name, 'Someone'), m.role, m.joined_at
  from public.team_members m
  left join public.profiles p on p.id = m.user_id
  where m.team_id = team
  order by m.role = 'owner' desc, m.joined_at;
$$;

revoke execute on function public.create_team(text), public.join_team(text), public.new_team_invite(uuid),
  public.my_teams(), public.team_member_list(uuid), public.invite_preview(text)
  from public, anon;
grant execute on function public.create_team(text), public.join_team(text), public.new_team_invite(uuid),
  public.my_teams(), public.team_member_list(uuid), public.invite_preview(text)
  to authenticated;
-- The invite page also works before logging in.
grant execute on function public.invite_preview(text) to anon;

-- ───────────────────────────────────────────── Online status (Team mode) ─────
-- The green "Online" dot. It uses Supabase Realtime "presence" on private channels, one per person,
-- named 'user:<their id>'. While you have the app open (and on screen), your app says "I'm here" in
-- your own channel, and your teammates' apps listen in. Nothing is stored: presence only lives while
-- you're connected. The two rules below decide who may do what with these channels.
-- (Supabase already has row level security switched on for realtime.messages; don't switch it on here.)

-- 'user:<id>' → that id. Any other channel name → null, so odd names never cause an error.
create or replace function public.presence_channel_user(topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when topic ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then substring(topic from 6)::uuid
  end;
$$;

-- You may listen to your own channel, and to the channel of anyone you share a team with.
create or replace function public.can_see_presence(topic text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  person uuid := public.presence_channel_user(topic);
begin
  return person is not null and (person = auth.uid() or public.shares_team_with(person));
end;
$$;

revoke execute on function public.presence_channel_user(text), public.can_see_presence(text) from public, anon;
grant execute on function public.presence_channel_user(text), public.can_see_presence(text) to authenticated;

drop policy if exists "Teammates see who's online" on realtime.messages;
create policy "Teammates see who's online"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension = 'presence'
    and public.can_see_presence((select realtime.topic()))
  );

-- Only you can say you're online, and only in your own channel (nobody can fake someone else's dot).
drop policy if exists "You say you're online in your own channel" on realtime.messages;
create policy "You say you're online in your own channel"
  on realtime.messages for insert
  to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and (select realtime.topic()) = 'user:' || (select auth.uid())::text
  );

-- ───────────────────────────────────────────── Team tasks (Team mode, step 3) ─────
-- A team owner gives a task to a member. It's a row in the same tasks table, with the team and the person
-- doing it. Its life: To do → In progress → Submitted ("I've finished, please check") → Done.
-- The database itself enforces every rule, not just the app's buttons:
-- - only the team owner gives tasks, and only to a member of that team;
-- - the member only sees the tasks given to them, and only moves them along (To do / In progress / Submitted);
-- - only the owner changes the title, details, dates or who does it, marks a task Done, or deletes it.
-- Someone who leaves the team (or is removed) keeps nothing: they stop seeing the tasks, which stay in the team
-- for the owner to give to someone else. If they join again, the tasks still given to them come back.

alter table public.tasks add column if not exists team_id uuid references public.teams (id) on delete cascade;
alter table public.tasks add column if not exists assignee_id uuid references auth.users (id) on delete set null;
alter table public.tasks add column if not exists submitted_at timestamptz;
create index if not exists tasks_team_id_idx on public.tasks (team_id);
create index if not exists tasks_assignee_id_idx on public.tasks (assignee_id);

alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check
  check (status in ('todo', 'in_progress', 'submitted', 'done'));
-- A personal task has no team and nobody doing it, so it's never "submitted".
alter table public.tasks drop constraint if exists tasks_personal_shape;
alter table public.tasks add constraint tasks_personal_shape
  check (team_id is not null or (assignee_id is null and submitted_at is null and status <> 'submitted'));

-- True when `person` is a member of the team (not its owner): the people tasks can be given to.
create or replace function public.can_be_given_tasks(team uuid, person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members m
    where m.team_id = team and m.user_id = person and m.role = 'member'
  );
$$;
revoke execute on function public.can_be_given_tasks(uuid, uuid) from public, anon, authenticated;

-- The rules for who may change what in a team task. Runs before the timestamps trigger
-- (triggers run in name order: tasks_check_rules, then tasks_set_timestamps).
create or replace function public.tasks_check_rules()
returns trigger
language plpgsql
security definer -- so it may use can_be_given_tasks()
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  -- Not checked: changes made in the Supabase dashboard (nobody logged in), and the database's own clean-up
  -- (when an account is deleted, its tasks lose their person: that comes from inside another change).
  if me is null or pg_trigger_depth() > 1 then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.team_id is null then
      return new; -- a personal task
    end if;
    if not public.is_team_owner(new.team_id) then
      raise exception 'Only the team owner can give tasks in this team.';
    end if;
    if new.assignee_id is null or not public.can_be_given_tasks(new.team_id, new.assignee_id) then
      raise exception 'Pick someone in the team to give this task to.';
    end if;
    new.status := 'todo'; -- a task someone has just been given hasn't been started yet
    return new;
  end if;

  -- An update. A task never moves between teams, or between a team and your personal list.
  new.team_id := old.team_id;
  if old.team_id is null then
    return new; -- a personal task: only its owner gets here (the security rules below)
  end if;

  if old.user_id = me then
    -- The owner, who gave the task.
    if new.status = 'submitted' and old.status <> 'submitted' then
      raise exception 'Only the person doing the task can submit it.';
    end if;
    if new.assignee_id is distinct from old.assignee_id then
      if new.assignee_id is null or not public.can_be_given_tasks(old.team_id, new.assignee_id) then
        raise exception 'Pick someone in the team to give this task to.';
      end if;
      -- Someone new starts from the beginning.
      if new.status <> 'done' then
        new.status := 'todo';
      end if;
    end if;
    return new;
  end if;

  -- The member doing the task: they only move it along.
  if new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.priority is distinct from old.priority
     or new.start_date is distinct from old.start_date
     or new.due_date is distinct from old.due_date
     or new.assignee_id is distinct from old.assignee_id then
    raise exception 'Only the team owner can change this task’s details.';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'done' then
      raise exception 'This task is done. Only the team owner can open it again.';
    end if;
    if new.status = 'done' then
      raise exception 'Only the team owner can mark a task Done. Submit it, and they’ll check it.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_check_rules on public.tasks;
create trigger tasks_check_rules
  before insert or update on public.tasks
  for each row execute function public.tasks_check_rules();

-- Who sees and changes which tasks:
-- your own (your personal tasks, and the team tasks you gave), and the team tasks given to you
-- while you're in that team. Only the owner (who gave it) deletes a team task.
-- (The first four are the rules from before Team mode, replaced by the four after them.)
drop policy if exists "Users read own tasks" on public.tasks;
drop policy if exists "Users add own tasks" on public.tasks;
drop policy if exists "Users edit own tasks" on public.tasks;
drop policy if exists "Users delete own tasks" on public.tasks;

drop policy if exists "Read your tasks and the ones given to you" on public.tasks;
create policy "Read your tasks and the ones given to you" on public.tasks
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    or (assignee_id = (select auth.uid()) and public.is_team_member(team_id))
  );

drop policy if exists "Add your tasks, or give tasks in your team" on public.tasks;
create policy "Add your tasks, or give tasks in your team" on public.tasks
  for insert to authenticated
  with check ((select auth.uid()) = user_id and (team_id is null or public.is_team_owner(team_id)));

drop policy if exists "Edit your tasks, move along the ones given to you" on public.tasks;
create policy "Edit your tasks, move along the ones given to you" on public.tasks
  for update to authenticated
  using (
    (select auth.uid()) = user_id
    or (assignee_id = (select auth.uid()) and public.is_team_member(team_id))
  )
  with check (
    (select auth.uid()) = user_id
    or (assignee_id = (select auth.uid()) and public.is_team_member(team_id))
  );

drop policy if exists "Delete your tasks" on public.tasks;
create policy "Delete your tasks" on public.tasks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- The name of the person doing a task, for the owner who gave it (and for that person).
-- Names are normally shared only between people in a team together; this one still shows after they've
-- left, so the owner knows whose task it was. Nobody else gets anything.
create or replace function public.task_assignee_name(task uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.name
  from public.tasks t
  join public.profiles p on p.id = t.assignee_id
  where t.id = task and (t.user_id = (select auth.uid()) or t.assignee_id = (select auth.uid()));
$$;
revoke execute on function public.task_assignee_name(uuid) from public, anon;
grant execute on function public.task_assignee_name(uuid) to authenticated;

-- (team_tasks(), the list of team tasks the app loads, is at the end of this file: it also counts each task's
-- chat messages, so it comes after the chat tables.)

-- Live updates: when a team task is given, changed or deleted, the database tells the people on it
-- (the owner, and whoever does it, before and after a change) through Supabase Realtime, in a private
-- channel of their own, 'tasks:<their id>'. The message only says "something changed"; the app then
-- loads the tasks again, through the rules above.
create or replace function public.tasks_tell_people()
returns trigger
language plpgsql
security definer -- writes to Realtime's messages table
set search_path = ''
as $$
declare
  person uuid;
  people uuid[];
begin
  if tg_op = 'INSERT' then
    people := array[new.user_id, new.assignee_id];
  elsif tg_op = 'UPDATE' then
    -- old.user_id too: when a team is handed over, its tasks move to the new owner, and the old one's list changes.
    people := array[new.user_id, old.user_id, new.assignee_id, old.assignee_id];
  else
    people := array[old.user_id, old.assignee_id];
  end if;
  if coalesce(new.team_id, old.team_id) is null then
    return null; -- a personal task: nobody else to tell
  end if;
  for person in select distinct p from unnest(people) as p where p is not null loop
    begin
      perform realtime.send(jsonb_build_object('task', coalesce(new.id, old.id)), 'tasks_changed', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: never stop the change itself (the app also reloads when you come back to it)
    end;
  end loop;
  return null;
end;
$$;

drop trigger if exists tasks_tell_people on public.tasks;
create trigger tasks_tell_people
  after insert or update or delete on public.tasks
  for each row execute function public.tasks_tell_people();

-- Only you can listen to your own 'tasks:<id>' channel. Nobody can send to it from the app:
-- only the database does (above).
drop policy if exists "You hear about your team tasks" on realtime.messages;
create policy "You hear about your team tasks"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'tasks:' || (select auth.uid())::text
  );

-- ───────────────────────────────────────────── Settings: hand over a team, delete your account ─────
-- Hands a team you own to one of its members. They become the owner: they get the invite link, Rename / Delete,
-- and every task given in the team (they're the one who checks them now). You stay in the team as a member.
create or replace function public.hand_over_team(team uuid, new_owner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if not exists (select 1 from public.teams t where t.id = team and t.owner_id = me) then
    raise exception 'Only the team owner can hand the team over.';
  end if;
  if new_owner is null or not exists (
    select 1 from public.team_members m where m.team_id = team and m.user_id = new_owner and m.role = 'member'
  ) then
    raise exception 'Pick someone in the team to hand it over to.';
  end if;
  if (select count(*) from public.teams t where t.owner_id = new_owner) >= 20 then
    raise exception 'They already own 20 teams, the most anyone can. Pick someone else.';
  end if;

  update public.teams set owner_id = new_owner where id = team;
  update public.team_members set role = 'member' where team_id = team and user_id = me;
  update public.team_members set role = 'owner' where team_id = team and user_id = new_owner;
  -- The tasks given in the team are the new owner's now. (Tasks that were given to the new owner stay
  -- with them: they can mark them done, or give them to someone else.)
  update public.tasks set user_id = new_owner where team_id = team;
end;
$$;

-- Deletes your own account, for good: your personal tasks, your profile, your place in your teams.
-- Tasks given to you stay in their team for its owner (they show "account deleted").
-- Not while you own a team: hand it over (above) or delete it first, so nobody loses a team by surprise.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer -- the account itself lives in Supabase's auth schema, which the app can't touch directly
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  owned int;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  select count(*) into owned from public.teams t where t.owner_id = me;
  if owned = 1 then
    raise exception 'You still own a team. Hand it over to someone in it, or delete it, before deleting your account.';
  elsif owned > 1 then
    raise exception 'You still own % teams. Hand each one over to someone in it, or delete it, before deleting your account.', owned;
  end if;
  delete from auth.users where id = me;
end;
$$;

revoke execute on function public.hand_over_team(uuid, uuid), public.delete_my_account() from public, anon;
grant execute on function public.hand_over_team(uuid, uuid), public.delete_my_account() to authenticated;

-- ───────────────────────────────────────────── Task chat (Team mode, step 5) ─────
-- Every team task has a chat between the team owner and the member doing it. Messages show up live.
-- Each message belongs to the conversation with one member: member_id, whoever was doing the task when it
-- was written. When the owner gives the task to someone else, that person starts with an empty chat, unless
-- the owner lets them see the chat so far (task_chat_shares). Nothing is deleted when a task changes hands:
-- if it goes back to someone, their old conversation comes back. The owner always sees every message.
-- The app never reads or writes these tables directly: it goes through the functions below, which check
-- who you are first. (Row level security is on with no rules, so a direct request gets nothing.)

create table if not exists public.task_messages (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks (id) on delete cascade,
  member_id  uuid not null references auth.users (id) on delete cascade,
  sender_id  uuid references auth.users (id) on delete set null, -- null once the sender's account is deleted
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists task_messages_task_idx on public.task_messages (task_id, created_at);
create index if not exists task_messages_sender_idx on public.task_messages (sender_id, created_at);
create index if not exists task_messages_member_idx on public.task_messages (member_id);

-- viewer may read the conversation the owner had with member on this task (given when the task changed hands).
create table if not exists public.task_chat_shares (
  task_id   uuid not null references public.tasks (id) on delete cascade,
  viewer_id uuid not null references auth.users (id) on delete cascade,
  member_id uuid not null references auth.users (id) on delete cascade,
  primary key (task_id, viewer_id, member_id)
);
create index if not exists task_chat_shares_viewer_idx on public.task_chat_shares (viewer_id);
create index if not exists task_chat_shares_member_idx on public.task_chat_shares (member_id);

-- When you last read a task's chat: messages after that are "new" for you.
create table if not exists public.task_chat_reads (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists task_chat_reads_user_idx on public.task_chat_reads (user_id);

alter table public.task_messages enable row level security;
alter table public.task_chat_shares enable row level security;
alter table public.task_chat_reads enable row level security;
revoke all on public.task_messages, public.task_chat_shares, public.task_chat_reads from anon, authenticated;

-- Chat extras (step 8; see "Chat extras" at the end), up here because the chat functions below use them.
-- "Seen": when you last read the chat with it open on your screen (seen_at). Only read_task_chat() moves it, so a
-- blue ✓✓ always means the person had the message in front of them. When this is first run, it starts from when
-- each person last read the chat.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'task_chat_reads' and column_name = 'seen_at') then
    alter table public.task_chat_reads add column seen_at timestamptz;
    update public.task_chat_reads set seen_at = last_read_at;
  end if;
end;
$$;
-- A message its sender changed (they can, for 15 minutes after sending it): when. "edited" shows by its time.
alter table public.task_messages add column if not exists edited_at timestamptz;
-- A message its sender deleted for everyone: its text goes, "This message was deleted" shows (delete_task_messages(),
-- under "Chat extras")…
alter table public.task_messages add column if not exists deleted_at timestamptz;
alter table public.task_messages drop constraint if exists task_messages_body_check;
alter table public.task_messages add constraint task_messages_body_check
  check (char_length(body) between 1 and 2000 or (deleted_at is not null and body = ''));
-- …and one you deleted just for you (anyone's): the other person still has it.
create table if not exists public.task_message_hides (
  message_id uuid not null references public.task_messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists task_message_hides_user_idx on public.task_message_hides (user_id);
alter table public.task_message_hides enable row level security;
revoke all on public.task_message_hides from anon, authenticated;

-- The reactions there are (the app shows the same six: REACTIONS in src/utils/chat.ts).
create or replace function public.chat_reaction_ok(emoji text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏');
$$;

-- Reactions under a message: any of the six, one of each a person.
create table if not exists public.task_message_reactions (
  message_id uuid not null references public.task_messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index if not exists task_message_reactions_user_idx on public.task_message_reactions (user_id, created_at);
alter table public.task_message_reactions drop constraint if exists task_message_reactions_emoji_check;
alter table public.task_message_reactions add constraint task_message_reactions_emoji_check
  check (public.chat_reaction_ok(emoji));

-- Settings → Privacy, for task chats and personal chats alike. show_seen off: nobody sees when you've read their
-- messages, and you don't see when they've read yours.
create table if not exists public.chat_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  show_seen  boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.task_message_reactions enable row level security;
alter table public.chat_settings enable row level security;
revoke all on public.task_message_reactions, public.chat_settings from anon, authenticated;

-- Whether `person` lets others see when they've read something (yes, unless they switched it off).
create or replace function public.shows_seen(person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.show_seen from public.chat_settings s where s.user_id = person), true);
$$;

-- The reactions on a task chat message: [{"emoji": "👍", "users": [{"id": …, "name": "Ann"}, …]}, …], each emoji in
-- the order it was first used, and its people in the order they used it. Null: none.
create or replace function public.task_message_reactions_of(message uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('emoji', g.emoji, 'users', g.users) order by g.first_at, g.emoji)
  from (
    select r.emoji, min(r.created_at) as first_at,
           jsonb_agg(jsonb_build_object('id', r.user_id, 'name', coalesce(p.name, 'Someone'))
                     order by r.created_at, r.user_id) as users
    from public.task_message_reactions r
    left join public.profiles p on p.id = r.user_id
    where r.message_id = message
    group by r.emoji
  ) g;
$$;
revoke execute on function public.chat_reaction_ok(text), public.shows_seen(uuid), public.task_message_reactions_of(uuid)
  from public, anon, authenticated;

-- Who you are in a task's chat: 'owner' (you gave the task), 'member' (it's given to you and you're in its
-- team), or null (not yours: no chat for you).
create or replace function public.task_chat_role(task uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when t.user_id = (select auth.uid()) then 'owner'
    when t.assignee_id = (select auth.uid())
         and exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = t.assignee_id)
      then 'member'
  end
  from public.tasks t
  where t.id = task and t.team_id is not null;
$$;

-- True when `person` may read the conversation with `member` on this task: it's theirs, or it was shared with them.
create or replace function public.task_chat_is_open_to(task uuid, person uuid, member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select person is not null and (
    member = person
    or exists (
      select 1 from public.task_chat_shares s
      where s.task_id = task and s.viewer_id = person and s.member_id = member
    )
  );
$$;
revoke execute on function public.task_chat_is_open_to(uuid, uuid, uuid) from public, anon, authenticated;

-- A task's messages, newest first (the app turns them round), 50 at a time. For more, pass the id of the
-- oldest message you have as older_than. The owner gets every conversation on the task; the member gets
-- their own and the ones shared with them. member_sees: whether the person doing the task now can read it
-- (the owner's window says so next to older conversations).
-- kind 'file': "<someone> added a file" (see "Files on tasks" below): body is the file's name, and file_id
-- its file, or null once the file was removed.
-- Chat extras (step 8): seen, on your own messages only (null on theirs): the other person in that conversation
-- has read it (the member it was for, or the owner), unless either of you switched "Seen" off in Settings;
-- edited_at: when its sender changed it; reactions: see task_message_reactions_of().
-- deleted: its sender deleted it for everyone (no text any more). The ones you deleted for yourself aren't in it.
drop function if exists public.task_chat(uuid, uuid, int);
create function public.task_chat(task uuid, older_than uuid default null, max_rows int default 50)
returns table (
  id uuid, member_id uuid, member_name text, sender_id uuid, sender_name text,
  body text, created_at timestamptz, member_sees boolean,
  kind text, file_id uuid, file_path text, file_mime text, file_size bigint,
  seen boolean, edited_at timestamptz, reactions jsonb, deleted boolean
)
language plpgsql
stable
security definer -- reads the chat tables, which the app can't (see above); the checks below decide what you get
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_role text := public.task_chat_role(task);
  doer uuid;
  task_owner uuid;
  i_show_seen boolean := public.shows_seen((select auth.uid()));
  cursor_at timestamptz;
  cursor_id uuid;
begin
  if my_role is null then
    raise exception 'This chat isn’t open to you. The task may have been deleted, or you’re no longer on it.';
  end if;
  select t.assignee_id, t.user_id into doer, task_owner from public.tasks t where t.id = task;
  if older_than is not null then
    select m.created_at, m.id into cursor_at, cursor_id from public.task_messages m where m.id = older_than and m.task_id = task;
  end if;
  return query
    select m.id, m.member_id, coalesce(mp.name, 'Someone'), m.sender_id, coalesce(sp.name, 'Someone'),
           m.body, m.created_at, public.task_chat_is_open_to(task, doer, m.member_id),
           m.kind, f.id, f.path, f.mime, f.size,
           case when m.sender_id = me then i_show_seen and coalesce((
             select r.seen_at >= m.created_at
             from public.task_chat_reads r
             where r.task_id = task
               and r.user_id = case when my_role = 'owner' then m.member_id else task_owner end
               and public.shows_seen(r.user_id)), false)
           end,
           m.edited_at, case when m.deleted_at is null then public.task_message_reactions_of(m.id) end, m.deleted_at is not null
    from public.task_messages m
    left join public.profiles mp on mp.id = m.member_id
    left join public.profiles sp on sp.id = m.sender_id
    left join public.task_files f on f.id = m.file_id
    where m.task_id = task
      and (my_role = 'owner' or public.task_chat_is_open_to(task, me, m.member_id))
      and not exists (select 1 from public.task_message_hides h where h.message_id = m.id and h.user_id = me)
      and (cursor_id is null or (m.created_at, m.id) < (cursor_at, cursor_id))
    order by m.created_at desc, m.id desc
    limit least(greatest(coalesce(max_rows, 50), 1), 200);
end;
$$;

-- Sends a message in a task's chat, from the owner or the member doing it, into the conversation with
-- whoever does the task now. Returns the message as saved (spaces at the start and end are trimmed).
drop function if exists public.send_task_message(uuid, text);
create function public.send_task_message(task uuid, message text)
returns table (id uuid, body text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_role text := public.task_chat_role(task);
  doer uuid;
  team uuid;
  clean text := regexp_replace(coalesce(message, ''), '^\s+|\s+$', '', 'g');
begin
  if my_role is null then
    raise exception 'You can’t write in this chat. The task may have been deleted, or you’re no longer on it.';
  end if;
  if clean = '' then
    raise exception 'Write a message first.';
  end if;
  if char_length(clean) > 2000 then
    raise exception 'That message is too long. Keep it under 2,000 characters.';
  end if;
  select t.assignee_id, t.team_id into doer, team from public.tasks t where t.id = task;
  if doer is null then
    raise exception 'Nobody is doing this task now (their account was deleted). Give it to someone to chat with them.';
  end if;
  if not exists (select 1 from public.team_members m where m.team_id = team and m.user_id = doer) then
    raise exception 'They left the team, so they can’t read this chat. Give the task to someone else to chat with them.';
  end if;
  -- A brake on runaway sending (a stuck key, a loop): 30 messages a minute is plenty for a person.
  if (select count(*) from public.task_messages m where m.sender_id = me and m.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'That’s a lot of messages in one minute. Wait a moment, then send it again.';
  end if;
  return query
    insert into public.task_messages as m (task_id, member_id, sender_id, body)
    values (task, doer, me, clean)
    returning m.id, m.body, m.created_at;
end;
$$;

-- Marks a task's chat as read up to now, for you. Your other devices hear about it, so their numbers go too.
-- (The app calls it while the chat is open on your screen, so it's also when you've "seen" it: chat extras.)
create or replace function public.read_task_chat(task uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_role text := public.task_chat_role(task);
  seen_before timestamptz;
  read_now timestamptz := now();
  person uuid;
begin
  if my_role is null then
    return; -- not your chat: nothing to mark
  end if;
  select r.seen_at into seen_before from public.task_chat_reads r where r.task_id = task and r.user_id = me;
  insert into public.task_chat_reads as r (task_id, user_id, last_read_at, seen_at)
  values (task, me, read_now, read_now)
  on conflict (task_id, user_id) do update
    set last_read_at = greatest(r.last_read_at, excluded.last_read_at), seen_at = greatest(r.seen_at, excluded.seen_at);
  begin
    perform realtime.send(jsonb_build_object('task', task), 'tasks_changed', 'tasks:' || me::text, true);
  exception when others then
    null; -- Realtime isn't there: the numbers update when the other device loads the tasks again
  end;
  -- "Seen": whoever wrote to you since you last read it hears that you have (a blue ✓✓ on their messages), unless
  -- either of you switched it off in Settings. The owner reads every conversation; the member, their own.
  if not public.shows_seen(me) then
    return;
  end if;
  for person in
    select distinct m.sender_id
    from public.task_messages m
    where m.task_id = task and m.sender_id is not null and m.sender_id <> me
      and m.created_at > coalesce(seen_before, '-infinity') and m.created_at <= read_now
      and (my_role = 'owner' or m.member_id = me)
  loop
    continue when not public.shows_seen(person);
    begin
      perform realtime.send(jsonb_build_object('task_id', task, 'reader', me, 'up_to', read_now),
                            'chat_seen', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: they see it when they open the chat again
    end;
  end loop;
end;
$$;

-- Owner only, just before giving a task to someone else: lets `viewer` (the person it's going to) read the chat
-- so far, i.e. everything the person doing it now can read. Without this, the new person starts with an empty chat.
create or replace function public.share_task_chat(task uuid, viewer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  doer uuid;
  team uuid;
begin
  if public.task_chat_role(task) is distinct from 'owner' then
    raise exception 'Only the team owner can share this task’s chat.';
  end if;
  select t.assignee_id, t.team_id into doer, team from public.tasks t where t.id = task;
  if viewer is null or not public.can_be_given_tasks(team, viewer) then
    raise exception 'Pick someone in the team to give this task to.';
  end if;
  if doer is null or doer = viewer then
    return; -- nothing to share
  end if;
  insert into public.task_chat_shares (task_id, viewer_id, member_id)
  select task, viewer, doer
  union
  select task, viewer, s.member_id
  from public.task_chat_shares s
  where s.task_id = task and s.viewer_id = doer and s.member_id <> viewer
  on conflict do nothing;
end;
$$;

revoke execute on function public.task_chat_role(uuid), public.task_chat(uuid, uuid, int), public.send_task_message(uuid, text),
  public.read_task_chat(uuid), public.share_task_chat(uuid, uuid) from public, anon;
grant execute on function public.task_chat_role(uuid), public.task_chat(uuid, uuid, int), public.send_task_message(uuid, text),
  public.read_task_chat(uuid), public.share_task_chat(uuid, uuid) to authenticated;

-- Live: a new message goes straight to the owner and to the member it's for, in their own private channel
-- ('tasks:<id>', the one the task list already listens to), as a 'task_message' with the whole message.
create or replace function public.task_messages_tell_people()
returns trigger
language plpgsql
security definer -- writes to Realtime's messages table, reads names
set search_path = ''
as $$
declare
  owner_id uuid;
  person uuid;
  message jsonb;
  f_id uuid;
  f_path text;
  f_mime text;
  f_size bigint;
begin
  select t.user_id into owner_id from public.tasks t where t.id = new.task_id;
  if new.file_id is not null then
    select f.id, f.path, f.mime, f.size into f_id, f_path, f_mime, f_size from public.task_files f where f.id = new.file_id;
  end if;
  message := jsonb_build_object(
    'id', new.id,
    'task_id', new.task_id,
    'member_id', new.member_id,
    'member_name', coalesce((select p.name from public.profiles p where p.id = new.member_id), 'Someone'),
    'sender_id', new.sender_id,
    'sender_name', coalesce((select p.name from public.profiles p where p.id = new.sender_id), 'Someone'),
    'body', new.body,
    'created_at', new.created_at,
    'member_sees', true, -- a new message always goes into the conversation with the person doing the task
    'kind', new.kind,
    'file_id', f_id,
    'file_path', f_path,
    'file_mime', f_mime,
    'file_size', f_size
  );
  for person in select distinct p from unnest(array[owner_id, new.member_id]) as p where p is not null loop
    begin
      perform realtime.send(message, 'task_message', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: never stop the message itself (the app loads the chat again when you come back)
    end;
  end loop;
  return null;
end;
$$;

drop trigger if exists task_messages_tell_people on public.task_messages;
create trigger task_messages_tell_people
  after insert on public.task_messages
  for each row execute function public.task_messages_tell_people();

-- ───────────────────────────────────────────── Files on tasks (Team mode, step 4) ─────
-- PDFs, pictures, and Word, Excel, PowerPoint or text files (up to 10 MB each) on a team task: the owner's
-- (instructions, they go with the task) and the work of the member doing it. The files themselves are in a
-- private Supabase Storage bucket, 'task-files', at '<task id>/<file id>.<ext>'; task_files keeps their names
-- and who added them, and the Storage rules further down check it before anyone uploads, opens or removes one.
-- Who sees what follows the chat: the owner sees every file; the member doing the task sees the owner's files,
-- their own, and the ones shared with them when the task was given to them ("…see the chat and files so far").
-- A file sent in the chat also gets a line there ("<name> added report.pdf"). One given with the task, or added in
-- its Files section, shows only in Files (asked by the user, 26 Dec 2026).
--
-- Supabase's database can't delete a stored file by itself (only the Storage service can), so before a task
-- or a team is deleted, the app removes its files first (task_file_paths() below says which).
-- An upload takes three steps: new_task_file() (checks, and says where to put it), the upload to Storage
-- (allowed only for that place, by that person, for an hour), then task_file_added() (shows it).

-- The bucket: private (no public links), 10 MB a file, only these kinds of files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-files', 'task-files', false, 10485760, array[
  'application/pdf',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain'
])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.task_files (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks (id) on delete cascade,
  path        text not null unique, -- where the file is in the bucket
  name        text not null check (char_length(name) between 1 and 120), -- its name, as the app shows it
  mime        text not null,
  size        bigint not null check (size between 1 and 10485760),
  from_owner  boolean not null, -- the owner's file: whoever does the task sees it
  member_id   uuid references auth.users (id) on delete set null, -- a member's file: whose work it is
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  added_at    timestamptz -- null while it's still uploading (nobody sees it yet)
);
create index if not exists task_files_task_idx on public.task_files (task_id, added_at);
create index if not exists task_files_uploader_idx on public.task_files (uploaded_by, created_at);
create index if not exists task_files_member_idx on public.task_files (member_id);

-- Like the chat, the app never touches this table directly: only through the functions below.
alter table public.task_files enable row level security;
revoke all on public.task_files from anon, authenticated;

-- A chat line for each file sent in the chat: kind 'file', the file's name as the text, and the file (null once removed).
alter table public.task_messages add column if not exists kind text not null default 'text';
alter table public.task_messages drop constraint if exists task_messages_kind_check;
alter table public.task_messages add constraint task_messages_kind_check check (kind in ('text', 'file'));
alter table public.task_messages add column if not exists file_id uuid references public.task_files (id) on delete set null;
create index if not exists task_messages_file_idx on public.task_messages (file_id);

-- True when you may open this stored file: it's on a task of yours and you can see it (the rules at the top).
-- An upload that hasn't finished: only the person uploading it, and the task's owner (who removes it with the task:
-- Storage only removes files you can see).
create or replace function public.can_open_task_file(file_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.task_files f
    where f.path = file_path
      and case
        when f.added_at is null then f.uploaded_by = (select auth.uid()) or public.task_chat_role(f.task_id) = 'owner'
        else public.task_chat_role(f.task_id) = 'owner'
          or (public.task_chat_role(f.task_id) = 'member'
              and (f.from_owner or coalesce(public.task_chat_is_open_to(f.task_id, (select auth.uid()), f.member_id), false)))
      end
  );
$$;

-- True when you may upload this file now: new_task_file() made its place for you less than an hour ago, it isn't
-- uploaded yet, and you're still on the task (the owner, or the member doing it while it isn't Done).
create or replace function public.can_upload_task_file(file_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.task_files f
    join public.tasks t on t.id = f.task_id
    where f.path = file_path
      and f.added_at is null
      and f.uploaded_by = (select auth.uid())
      and f.created_at > now() - interval '1 hour'
      and (public.task_chat_role(f.task_id) = 'owner'
           or (public.task_chat_role(f.task_id) = 'member' and t.status <> 'done'))
  );
$$;

-- True when you may remove this file: the owner removes any file on their task; the member removes the ones
-- they added, until the task is Done.
create or replace function public.can_remove_task_file(file_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.task_files f
    join public.tasks t on t.id = f.task_id
    where f.path = file_path
      and (public.task_chat_role(f.task_id) = 'owner'
           or (public.task_chat_role(f.task_id) = 'member' and f.uploaded_by = (select auth.uid()) and t.status <> 'done'))
  );
$$;

-- Storage's own rules for the bucket. Nobody can replace a stored file (no update rule): a new version is a new file.
drop policy if exists "Task files: open" on storage.objects;
create policy "Task files: open" on storage.objects
  for select to authenticated
  using (bucket_id = 'task-files' and public.can_open_task_file(name));
drop policy if exists "Task files: upload" on storage.objects;
create policy "Task files: upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'task-files' and public.can_upload_task_file(name));
drop policy if exists "Task files: remove" on storage.objects;
create policy "Task files: remove" on storage.objects
  for delete to authenticated
  using (bucket_id = 'task-files' and public.can_remove_task_file(name));

-- Tells the owner and the person doing a task that its files changed ('task_files_changed' on their channels):
-- open windows load the files again, and the task lists their numbers.
create or replace function public.tell_about_task_files(task uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid;
begin
  for person in
    select distinct p from public.tasks t, unnest(array[t.user_id, t.assignee_id]) as p
    where t.id = task and p is not null
  loop
    begin
      perform realtime.send(jsonb_build_object('task', task), 'task_files_changed', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: the app loads the files again when you come back to it
    end;
  end loop;
end;
$$;
revoke execute on function public.tell_about_task_files(uuid) from public, anon, authenticated;

-- Step 1 of an upload: checks the file and makes its place. Returns where to upload it and its type.
-- The type comes from the name's ending, so it's always one of the bucket's.
drop function if exists public.new_task_file(uuid, text, bigint);
create function public.new_task_file(task uuid, file_name text, file_size bigint)
returns table (id uuid, path text, mime text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_role text := public.task_chat_role(task);
  task_status text;
  clean text := btrim(regexp_replace(coalesce(file_name, ''), '[[:cntrl:]/\\]+', '', 'g'));
  ext text;
  file_mime text;
  fid uuid := gen_random_uuid();
begin
  if my_role is null then
    raise exception 'You can’t add files to this task. It may have been deleted, or you’re no longer on it.';
  end if;
  select t.status into task_status from public.tasks t where t.id = task;
  if my_role = 'member' and task_status = 'done' then
    raise exception 'This task is done, so files can’t be added to it any more.';
  end if;
  ext := lower(substring(clean from '\.([A-Za-z0-9]+)$'));
  file_mime := case ext
    when 'pdf' then 'application/pdf'
    when 'jpg' then 'image/jpeg'
    when 'jpeg' then 'image/jpeg'
    when 'png' then 'image/png'
    when 'webp' then 'image/webp'
    when 'gif' then 'image/gif'
    when 'heic' then 'image/heic'
    when 'heif' then 'image/heif'
    when 'doc' then 'application/msword'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xls' then 'application/vnd.ms-excel'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'csv' then 'text/csv'
    when 'ppt' then 'application/vnd.ms-powerpoint'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    when 'txt' then 'text/plain'
  end;
  if file_mime is null then
    raise exception 'Only PDFs, pictures, and Word, Excel, PowerPoint or text files can be added.';
  end if;
  if char_length(clean) > 120 then
    raise exception 'That file’s name is too long. Rename it to under 120 characters.';
  end if;
  if coalesce(file_size, 0) < 1 then
    raise exception 'That file is empty.';
  end if;
  if file_size > 10485760 then
    raise exception 'That file is bigger than 10 MB, the most a file can be.';
  end if;
  if (select count(*) from public.task_files f
      where f.task_id = task and (f.added_at is not null or f.created_at > now() - interval '1 hour')) >= 30 then
    raise exception 'This task has 30 files, the most it can have. Remove one to add another.';
  end if;
  -- A brake on runaway uploading (a loop, a stuck button): 20 files in 10 minutes is plenty for a person.
  if (select count(*) from public.task_files f where f.uploaded_by = me and f.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'That’s a lot of files in a few minutes. Wait a little, then add it again.';
  end if;

  return query
    insert into public.task_files as f (id, task_id, path, name, mime, size, from_owner, member_id, uploaded_by)
    values (fid, task, task::text || '/' || fid::text || '.' || ext, clean, file_mime, file_size,
            my_role = 'owner', case when my_role = 'member' then me end, me)
    returning f.id, f.path, f.mime;
end;
$$;

-- Step 3 of an upload: the file is in Storage, so show it to the people on the task. Safe to call twice.
-- `place` is where it was added:
--   'chat'      in the task's chat: it gets a line there too (when someone is doing the task), which is returned
--   'files'     in the Files section: only there. The owner's: the person doing the task hears it changed
--   'new_task'  picked while giving the task: only in Files ("gave you a task" already told them)
-- (An app from before this leaves `place` out, and gets the chat line as it always did.)
drop function if exists public.task_file_added(uuid);
drop function if exists public.task_file_added(uuid, text);
create function public.task_file_added(file uuid, place text default 'chat')
returns table (message_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  f public.task_files;
  t public.tasks;
  doer uuid; -- the person doing the task, if they're still in the team
  msg_id uuid;
  msg_at timestamptz;
begin
  select * into f from public.task_files x where x.id = file and x.uploaded_by = me;
  if not found then
    raise exception 'That file isn’t there any more. Add it again.';
  end if;
  if f.added_at is not null then
    return; -- already done
  end if;
  if not public.can_upload_task_file(f.path) then
    raise exception 'You can’t add files to this task any more.';
  end if;
  update public.task_files x set added_at = now() where x.id = f.id;
  select * into t from public.tasks x where x.id = f.task_id;
  doer := (select m.user_id from public.team_members m where m.team_id = t.team_id and m.user_id = t.assignee_id);
  if doer is not null and coalesce(place, 'chat') = 'chat' then
    insert into public.task_messages as m (task_id, member_id, sender_id, body, kind, file_id)
    values (f.task_id, doer, me, f.name, 'file', f.id)
    returning m.id, m.created_at into msg_id, msg_at;
  elsif doer is not null and place = 'files' and f.from_owner and t.status <> 'done' then
    perform public.send_notification(doer, 'task_edited', me, t.team_id, t.id,
      (select tm.name from public.teams tm where tm.id = t.team_id), t.title);
  end if;
  perform public.tell_about_task_files(f.task_id);
  if msg_id is not null then
    return query select msg_id, msg_at;
  end if;
end;
$$;

-- After the app removed a file from Storage: forget it (its chat line stays, marked removed).
create or replace function public.remove_task_file(file uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  f public.task_files;
  my_role text;
  task_status text;
  still_there boolean := false;
begin
  select * into f from public.task_files x where x.id = file;
  if not found then
    return; -- already gone
  end if;
  my_role := public.task_chat_role(f.task_id);
  select t.status into task_status from public.tasks t where t.id = f.task_id;
  if my_role is null then
    raise exception 'This task isn’t open to you any more.';
  end if;
  if my_role = 'member' and f.uploaded_by is distinct from me then
    raise exception 'Only the person who added this file, or the team owner, can remove it.';
  end if;
  if my_role = 'member' and task_status = 'done' then
    raise exception 'This task is done. Only the team owner can remove its files now.';
  end if;
  -- The app removes the stored file first. If it's still there, forgetting it would leave it taking up space.
  -- (If this database may not look into Storage's table, carry on: the app has just removed it.)
  begin
    select exists (select 1 from storage.objects o where o.bucket_id = 'task-files' and o.name = f.path) into still_there;
  exception when insufficient_privilege then
    still_there := false;
  end;
  if still_there then
    raise exception 'The file couldn’t be removed. Try again.';
  end if;
  delete from public.task_files x where x.id = f.id;
  perform public.tell_about_task_files(f.task_id);
end;
$$;

-- A task's files that you can see, oldest first. can_remove: you may remove it. member_sees: the person doing the
-- task now can see it (the owner's window marks the ones they can't, e.g. an earlier member's work).
drop function if exists public.task_files(uuid);
create function public.task_files(task uuid)
returns table (
  id uuid, path text, name text, mime text, size bigint, from_owner boolean,
  member_id uuid, uploaded_by uuid, uploader_name text, added_at timestamptz,
  can_remove boolean, member_sees boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_role text := public.task_chat_role(task);
  doer uuid;
  task_status text;
begin
  if my_role is null then
    raise exception 'These files aren’t open to you. The task may have been deleted, or you’re no longer on it.';
  end if;
  select t.assignee_id, t.status into doer, task_status from public.tasks t where t.id = task;
  return query
    select f.id, f.path, f.name, f.mime, f.size, f.from_owner, f.member_id, f.uploaded_by,
           coalesce(p.name, 'Someone'), f.added_at,
           my_role = 'owner' or (f.uploaded_by = me and task_status <> 'done'),
           doer is not null and (f.from_owner or coalesce(public.task_chat_is_open_to(task, doer, f.member_id), false))
    from public.task_files f
    left join public.profiles p on p.id = f.uploaded_by
    where f.task_id = task
      and f.added_at is not null
      and (my_role = 'owner' or f.from_owner or coalesce(public.task_chat_is_open_to(task, me, f.member_id), false))
    order by f.added_at, f.id;
end;
$$;

-- How many files you can see on a task (the 📎 number on its card), and how many of the member's files the
-- person doing it can see (shared with the next person if the owner says so when giving the task to someone else).
create or replace function public.task_file_counts(task uuid)
returns table (total int, doer_work int)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as id, public.task_chat_role(task) as role,
           (select t.assignee_id from public.tasks t where t.id = task) as doer
  )
  select
    count(*) filter (
      where me.role = 'owner' or f.from_owner or coalesce(public.task_chat_is_open_to(task, me.id, f.member_id), false)
    )::int,
    count(*) filter (
      where not f.from_owner and coalesce(public.task_chat_is_open_to(task, me.doer, f.member_id), false)
    )::int
  from me
  join public.task_files f on f.task_id = task and f.added_at is not null
  where me.role is not null;
$$;

-- Owner only: where the files of these tasks (or of every task in this team) are stored, uploads not finished
-- included. The app removes them from Storage just before deleting the tasks or the team.
drop function if exists public.task_file_paths(uuid[], uuid);
create function public.task_file_paths(task_ids uuid[] default null, team uuid default null)
returns table (path text)
language sql
stable
security definer
set search_path = ''
as $$
  select f.path
  from public.task_files f
  join public.tasks t on t.id = f.task_id
  where t.user_id = (select auth.uid())
    and t.team_id is not null
    and (t.id = any(coalesce(task_ids, '{}')) or t.team_id = team);
$$;

revoke execute on function public.can_open_task_file(text), public.can_upload_task_file(text), public.can_remove_task_file(text),
  public.new_task_file(uuid, text, bigint), public.task_file_added(uuid, text), public.remove_task_file(uuid),
  public.task_files(uuid), public.task_file_counts(uuid), public.task_file_paths(uuid[], uuid) from public, anon;
grant execute on function public.can_open_task_file(text), public.can_upload_task_file(text), public.can_remove_task_file(text),
  public.new_task_file(uuid, text, bigint), public.task_file_added(uuid, text), public.remove_task_file(uuid),
  public.task_files(uuid), public.task_file_counts(uuid), public.task_file_paths(uuid[], uuid) to authenticated;

-- ───────────────────────────────────────────── Notifications (Team mode, step 7) ─────
-- The bell in the sidebar. The database writes a notification when something happens that someone should know
-- about: a task given to you, handed in, checked; new chat messages; someone joining your team; … and reminders
-- when a task is due within a day or is overdue (made when you open the app: my_notifications() below).
-- You never get one for what you did yourself. Each group can be switched off in Settings (notification_settings).
-- Like the chat, the app never reads these tables directly, only through the functions below.
-- (Down here because it also watches the chat, and a chat line can be a file.)

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade, -- who it's for
  kind       text not null,
  actor_id   uuid references auth.users (id) on delete set null, -- who did it (none for reminders)
  actor_name text,  -- their name then: shown once you're no longer in a team together
  team_id    uuid references public.teams (id) on delete cascade, -- a deleted team takes its notifications with it
  team_name  text,
  task_id    uuid references public.tasks (id) on delete cascade, -- …and so does a deleted task
  task_title text,
  body       text,  -- the start of a chat message, a team's old name, or its new owner's name
  times      int not null default 1, -- chat: how many new messages (one notification a task until it's read);
                                      -- a repeating reminder: how many times it went off
  remind_for timestamptz, -- the due date it's about
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'task_given', 'task_taken', 'task_deleted',             -- given: to the person doing a task
  'task_started', 'task_submitted', 'task_unsubmitted',   -- progress: to the owner who gave it
  'task_done', 'task_sent_back', 'task_reopened',         -- checked: to the person doing it
  'task_due_changed', 'task_edited',                      -- changes: to the person doing it
  'chat',                                                 -- chat: new messages and files
  'dm',                                                   -- dm: personal chats (see "Personal chats" at the end)
  'due_soon', 'overdue',                                  -- reminders
  'reminder',                                             -- yours, on your own tasks (see "Reminders" at the end)
  'member_joined', 'member_left',                         -- people: to the team owner
  'removed', 'team_handed_over', 'team_new_owner', 'team_renamed', 'team_deleted', -- teams: to the people in it
  'app_error'                                             -- the app broke for someone: to whoever runs it (at the end)
));
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_actor_idx on public.notifications (actor_id);
create index if not exists notifications_team_idx on public.notifications (team_id);
create index if not exists notifications_task_idx on public.notifications (task_id);
-- One unread "new messages" (or "changed") notification a task: more of them add to it.
create unique index if not exists notifications_grouped_idx on public.notifications (user_id, task_id, kind)
  where read_at is null and kind in ('chat', 'task_edited');
-- A reminder comes once for each due date.
create unique index if not exists notifications_reminder_idx on public.notifications (user_id, task_id, kind, remind_for)
  where kind in ('due_soon', 'overdue');

-- The groups you switched off in Settings (see notification_group()).
create table if not exists public.notification_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  muted      text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.notifications enable row level security;
alter table public.notification_settings enable row level security;
revoke all on public.notifications, public.notification_settings from anon, authenticated;

-- Which switch in Settings a kind belongs to.
create or replace function public.notification_group(what text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when what in ('task_given', 'task_taken', 'task_deleted') then 'given'
    when what in ('task_started', 'task_submitted', 'task_unsubmitted') then 'progress'
    when what in ('task_done', 'task_sent_back', 'task_reopened') then 'checked'
    when what in ('task_due_changed', 'task_edited') then 'changes'
    when what = 'chat' then 'chat'
    when what = 'dm' then 'dm'
    when what = 'due_soon' then 'due_soon'
    when what = 'overdue' then 'overdue'
    when what = 'reminder' then 'reminder' -- (no switch: you set them yourself, and remove them on the task)
    when what = 'app_error' then 'app_error' -- (no switch: only whoever runs the app gets them)
    when what in ('member_joined', 'member_left') then 'people'
    else 'teams'
  end;
$$;

-- Writes one notification for `recipient` (unless it's what they did themselves, or they switched its group off),
-- and tells their open apps through their private channel, so the bell's number changes live.
-- 'chat' and 'task_edited' add to the unread one for that task, if there is one.
create or replace function public.send_notification(
  recipient uuid, what text, actor uuid, team uuid, task uuid,
  team_label text, task_label text, detail text default null, remind timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if recipient is null or recipient is not distinct from actor then
    return; -- nobody to tell, or they did it themselves
  end if;
  -- Part of a clean-up: deleting an account, a team or a task also changes other rows (memberships, tasks), and
  -- their triggers run once it's gone. Nothing to tell then (and a notification can't point at what's gone).
  if not exists (select 1 from auth.users u where u.id = recipient)
     or (actor is not null and not exists (select 1 from auth.users u where u.id = actor))
     or (team is not null and not exists (select 1 from public.teams tm where tm.id = team))
     or (task is not null and not exists (select 1 from public.tasks tk where tk.id = task)) then
    return;
  end if;
  if exists (
    select 1 from public.notification_settings s
    where s.user_id = recipient and public.notification_group(what) = any (s.muted)
  ) then
    return; -- switched off in their Settings
  end if;
  insert into public.notifications as n
    (user_id, kind, actor_id, actor_name, team_id, team_name, task_id, task_title, body, remind_for)
  values
    (recipient, what, actor, (select p.name from public.profiles p where p.id = actor),
     team, team_label, task, task_label, left(detail, 160), remind)
  on conflict (user_id, task_id, kind) where read_at is null and kind in ('chat', 'task_edited')
  do update set
    times = n.times + 1, actor_id = excluded.actor_id, actor_name = excluded.actor_name,
    team_name = excluded.team_name, task_title = excluded.task_title, body = excluded.body,
    remind_for = excluded.remind_for, created_at = now();
  begin
    perform realtime.send(jsonb_build_object('kind', what), 'notification', 'tasks:' || recipient::text, true);
  exception when others then
    null; -- Realtime isn't there: the bell loads again when you come back to the app
  end;
end;
$$;

-- Team tasks: given, taken off someone, deleted; started, handed in, checked; due date or details changed.
create or replace function public.tasks_notify()
returns trigger
language plpgsql
security definer -- writes notifications, reads team names
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  team uuid := coalesce(new.team_id, old.team_id);
  team_label text;
  doer uuid;
  what text;
begin
  -- Not for: changes made in the Supabase dashboard (nobody logged in), changes made by another trigger, or
  -- personal tasks. (Tasks changed by deleting a team or an account: send_notification() skips those.)
  if me is null or pg_trigger_depth() > 1 or team is null then
    return null;
  end if;
  team_label := (select tm.name from public.teams tm where tm.id = team);

  if tg_op = 'INSERT' then
    perform public.send_notification(new.assignee_id, 'task_given', me, team, new.id, team_label, new.title, null, new.due_date);
    return null;
  end if;

  -- The person doing it, if they're still in the team (someone who left gets nothing more about it).
  doer := (select m.user_id from public.team_members m where m.team_id = team and m.user_id = old.assignee_id);

  if tg_op = 'DELETE' then
    if old.status <> 'done' then
      -- No link to the task (it's gone): only its name.
      perform public.send_notification(doer, 'task_deleted', me, team, null, team_label, old.title);
    end if;
    return null;
  end if;

  -- An update.
  if new.user_id is distinct from old.user_id then
    return null; -- the team was handed over, and its tasks with it (that has a notification of its own)
  end if;
  if new.assignee_id is distinct from old.assignee_id then
    perform public.send_notification(new.assignee_id, 'task_given', me, team, new.id, team_label, new.title, null, new.due_date);
    perform public.send_notification(doer, 'task_taken', me, team, new.id, team_label, old.title);
    return null;
  end if;

  if new.status is distinct from old.status then
    what := null;
    if me = new.user_id then
      -- The owner checked it.
      if new.status = 'done' then
        what := 'task_done';
      elsif old.status = 'done' then
        what := 'task_reopened';
      elsif old.status = 'submitted' then
        what := 'task_sent_back';
      end if;
      if what is not null then
        perform public.send_notification(doer, what, me, team, new.id, team_label, new.title);
      end if;
    else
      -- The person doing it moved it along.
      if new.status = 'submitted' then
        what := 'task_submitted';
      elsif old.status = 'submitted' then
        what := 'task_unsubmitted';
      elsif old.status = 'todo' and new.status = 'in_progress' then
        what := 'task_started';
      end if;
      if what is not null then
        perform public.send_notification(new.user_id, what, me, team, new.id, team_label, new.title);
      end if;
    end if;
  end if;

  -- The owner changed it (not worth telling once it's done).
  if me = new.user_id and new.status <> 'done' then
    if new.due_date is distinct from old.due_date then
      perform public.send_notification(doer, 'task_due_changed', me, team, new.id, team_label, new.title, null, new.due_date);
    elsif new.title is distinct from old.title or new.description is distinct from old.description
          or new.priority is distinct from old.priority or new.start_date is distinct from old.start_date then
      perform public.send_notification(doer, 'task_edited', me, team, new.id, team_label, new.title);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists tasks_notify on public.tasks;
create trigger tasks_notify
  after insert or update or delete on public.tasks
  for each row execute function public.tasks_notify();

-- Teams: someone joins or leaves (to the owner); someone is removed (to them).
create or replace function public.team_members_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  t record;
begin
  if me is null or pg_trigger_depth() > 1 then
    return null; -- the dashboard, or a team / account being deleted
  end if;
  if tg_op = 'INSERT' then
    if new.role = 'member' then
      select tm.owner_id, tm.name into t from public.teams tm where tm.id = new.team_id;
      perform public.send_notification(t.owner_id, 'member_joined', new.user_id, new.team_id, null, t.name, null);
    end if;
    return null;
  end if;
  select tm.owner_id, tm.name into t from public.teams tm where tm.id = old.team_id;
  if not found then
    return null;
  end if;
  if old.user_id = me then
    perform public.send_notification(t.owner_id, 'member_left', me, old.team_id, null, t.name, null);
  else
    perform public.send_notification(old.user_id, 'removed', me, old.team_id, null, t.name, null);
  end if;
  return null;
end;
$$;

drop trigger if exists team_members_notify on public.team_members;
create trigger team_members_notify
  after insert or delete on public.team_members
  for each row execute function public.team_members_notify();

-- Teams: handed over, renamed (after the change), deleted (before, while its people are still in it).
create or replace function public.teams_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  person uuid;
  new_owner_name text;
begin
  if me is null or pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    for person in select m.user_id from public.team_members m where m.team_id = old.id loop
      perform public.send_notification(person, 'team_deleted', me, null, null, old.name, null);
    end loop;
    return old; -- (a "before" trigger: returning nothing would stop the delete)
  end if;

  if new.owner_id is distinct from old.owner_id then
    new_owner_name := (select p.name from public.profiles p where p.id = new.owner_id);
    for person in select m.user_id from public.team_members m where m.team_id = new.id loop
      if person = new.owner_id then
        perform public.send_notification(person, 'team_handed_over', me, new.id, null, new.name, null);
      else
        perform public.send_notification(person, 'team_new_owner', me, new.id, null, new.name, null, new_owner_name);
      end if;
    end loop;
  end if;
  if new.name is distinct from old.name then
    for person in select m.user_id from public.team_members m where m.team_id = new.id loop
      perform public.send_notification(person, 'team_renamed', me, new.id, null, new.name, null, old.name);
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists teams_notify_change on public.teams;
create trigger teams_notify_change
  after update on public.teams
  for each row execute function public.teams_notify();
drop trigger if exists teams_notify_delete on public.teams;
create trigger teams_notify_delete
  before delete on public.teams
  for each row execute function public.teams_notify();

-- Chat: a new message (or file) for the owner and the person doing the task, whoever didn't write it.
create or replace function public.task_messages_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  preview text := case when new.kind = 'file' then '📎 ' || new.body else new.body end;
begin
  select tk.user_id, tk.assignee_id, tk.team_id, tk.title, tm.name as team_name into t
  from public.tasks tk
  join public.teams tm on tm.id = tk.team_id
  where tk.id = new.task_id;
  if not found then
    return null;
  end if;
  perform public.send_notification(t.user_id, 'chat', new.sender_id, t.team_id, new.task_id, t.team_name, t.title, preview);
  -- The person doing it: only their own conversation, and only while they're in the team.
  if new.member_id = t.assignee_id
     and exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = new.member_id) then
    perform public.send_notification(new.member_id, 'chat', new.sender_id, t.team_id, new.task_id, t.team_name, t.title, preview);
  end if;
  return null;
end;
$$;

drop trigger if exists task_messages_notify on public.task_messages;
create trigger task_messages_notify
  after insert on public.task_messages
  for each row execute function public.task_messages_notify();

-- Reading a task's chat also marks its "new messages" notification read (and tells your other open apps).
create or replace function public.task_chat_reads_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications n set read_at = now()
  where n.user_id = new.user_id and n.task_id = new.task_id and n.kind = 'chat' and n.read_at is null;
  if found then
    begin
      perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || new.user_id::text, true);
    exception when others then
      null;
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists task_chat_reads_notify on public.task_chat_reads;
create trigger task_chat_reads_notify
  after insert or update on public.task_chat_reads
  for each row execute function public.task_chat_reads_notify();

-- The bell: your newest notifications (50), newest first, with the names as they are now (or as they were, for a
-- team you've left or a task that isn't yours any more), and how many you haven't read (`unread`, on every row).
-- task_open / team_open: whether the app can take you there. task_personal: a task of your own (Personal mode).
-- dm_chat_id / dm_open: the personal chat a "new messages" one is about (see "Personal chats" at the end).
-- First it adds the reminders that are due (make_due_notifications, below: due soon, overdue, and the ones you set
-- yourself; repeat_every: how often a repeating one repeats; repeat_days: the days of a daily one); a "due soon" or
-- "overdue" that no longer applies (the task is done, handed in, has a new due date) is marked read. Old ones go: read
-- ones after 60 days, and anything past your newest 200. Ones you cleared (clear_notifications, below) aren't in it.
alter table public.notifications add column if not exists cleared_at timestamptz;
alter table public.notifications add column if not exists repeat_every int; -- a repeating reminder's line: how often
alter table public.notifications add column if not exists repeat_days int[]; -- …and a daily one's days (1 Monday … 7 Sunday)
-- The reminders the bell makes by itself, for one person: "due soon" (within a day) for the tasks they do, their
-- own ones too (not for a task that comes every day: it would say so every day), and "overdue" (up to a week late) for
-- those and for the tasks they gave, each once per due date; then
-- the reminders they set themselves that have gone off (see "Reminders" at the end): a repeating one is one line a
-- task, which comes back to the top and counts each time it goes off. my_notifications() (below) calls it when the
-- list loads; for people with pop-ups on, a job also calls it every minute, so they pop up on time with the app
-- closed (see "Pop-ups with the app closed" at the end).
create or replace function public.make_due_notifications(person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  switched_off text[];
  rep record;
begin
  if person is null then
    return;
  end if;
  switched_off := coalesce((select s.muted from public.notification_settings s where s.user_id = person), '{}');

  if not 'due_soon' = any (switched_off) then
    insert into public.notifications as n (user_id, kind, team_id, team_name, task_id, task_title, remind_for, created_at)
    select person, 'due_soon', t.team_id, tm.name, t.id, t.title, t.due_date, greatest(t.due_date - interval '1 day', t.created_at)
    from public.tasks t
    left join public.teams tm on tm.id = t.team_id
    where t.status in ('todo', 'in_progress')
      and t.due_date > now() and t.due_date <= now() + interval '1 day'
      and not public.repeats_daily(t.repeat, t.due_date)
      and ((t.team_id is null and t.user_id = person)
           or (t.team_id is not null and t.assignee_id = person
               and exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = person)))
    on conflict (user_id, task_id, kind, remind_for) where kind in ('due_soon', 'overdue') do nothing;
  end if;

  if not 'overdue' = any (switched_off) then
    insert into public.notifications as n
      (user_id, kind, actor_id, actor_name, team_id, team_name, task_id, task_title, remind_for, created_at)
    select person, 'overdue', p.id, p.name, t.team_id, tm.name, t.id, t.title, t.due_date, t.due_date
    from public.tasks t
    left join public.teams tm on tm.id = t.team_id
    -- For a task you gave: who's doing it ("Book the hall (Mamba) is overdue").
    left join public.profiles p on p.id = t.assignee_id and t.team_id is not null and t.user_id = person
    where t.status in ('todo', 'in_progress')
      and t.due_date <= now() and t.due_date > now() - interval '7 days'
      and ((t.team_id is null and t.user_id = person)
           or (t.team_id is not null and t.user_id = person and t.assignee_id is not null)
           or (t.team_id is not null and t.assignee_id = person
               and exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = person)))
    on conflict (user_id, task_id, kind, remind_for) where kind in ('due_soon', 'overdue') do nothing;
  end if;

  -- Your own reminders that have gone off in the last week, on unfinished tasks: once for each task and time. Only
  -- ones whose time came after they were set ("1 day before it's due" on a task due in 2 hours never goes off).
  -- Up to 30 seconds early: the app asks at the time by its own clock, which may be a little ahead.
  insert into public.notifications as n (user_id, kind, task_id, task_title, remind_for, created_at)
  select distinct on (t.id, f.at) person, 'reminder', t.id, t.title, f.at, least(f.at, now())
  from public.task_reminders r
  join public.tasks t on t.id = r.task_id
  cross join lateral (select coalesce(r.remind_at, t.due_date - make_interval(mins => r.before_due)) as at) f
  where r.user_id = person and t.user_id = person and t.team_id is null and t.status <> 'done'
    and r.repeat_every is null and r.daily_at is null
    and f.at <= now() + interval '30 seconds' and f.at > now() - interval '7 days'
    and f.at >= r.created_at - interval '1 minute'
  on conflict (user_id, task_id, remind_for) where kind = 'reminder' do nothing;

  -- Your repeating reminders, daily ones too: the last time each went off (in the last week, up to the task's due
  -- date, while the task isn't finished; least() leaves out a missing due date; not before it was set). A daily one on a
  -- task that repeats goes on after the due date: until you've done it, and then for the next one.
  -- One line a task: the one it has comes back to the top, unread, counting one more ("· 3 times"); with none (or
  -- after you cleared it), a new one. A time that's been told already is skipped.
  for rep in
    select distinct on (t.id) t.id as task, t.title, f.at, coalesce(r.repeat_every, 1440) as every, r.daily_days as days
    from public.task_reminders r
    join public.tasks t on t.id = r.task_id
    cross join lateral (select least(now() + interval '30 seconds',
                                     case when r.daily_at is null or t.repeat is null then t.due_date end) as upto) u
    cross join lateral (select case
      when r.repeat_every is not null then public.reminder_last(r.remind_at, r.repeat_every, u.upto)
      when r.daily_at is not null then public.reminder_day_time(r.daily_at, r.daily_days, r.zone, t.start_date, u.upto, false)
    end as at) f
    where r.user_id = person and t.user_id = person and t.team_id is null and t.status <> 'done'
      and f.at > now() - interval '7 days' and f.at >= r.created_at
    order by t.id, f.at desc, coalesce(r.repeat_every, 1440)
  loop
    continue when exists (select 1 from public.notifications x
                          where x.user_id = person and x.task_id = rep.task and x.kind = 'reminder' and x.remind_for = rep.at);
    update public.notifications x
    set times = x.times + 1, remind_for = rep.at, repeat_every = rep.every, repeat_days = rep.days,
        task_title = rep.title, created_at = now(), read_at = null
    where x.id = (select y.id from public.notifications y
                  where y.user_id = person and y.task_id = rep.task and y.kind = 'reminder' and y.repeat_every is not null
                    and y.cleared_at is null
                  order by y.created_at desc, y.id desc
                  limit 1)
      and x.remind_for < rep.at; -- (another device that counted this time already: not twice)
    if not found then
      insert into public.notifications (user_id, kind, task_id, task_title, remind_for, created_at, repeat_every, repeat_days)
      values (person, 'reminder', rep.task, rep.title, rep.at, least(rep.at, now()), rep.every, rep.days)
      on conflict (user_id, task_id, remind_for) where kind = 'reminder' do nothing;
    end if;
  end loop;
end;
$$;
revoke execute on function public.make_due_notifications(uuid) from public, anon, authenticated;

drop function if exists public.my_notifications(int);
create function public.my_notifications(max_rows int default 50)
returns table (
  id uuid, kind text, actor_id uuid, actor_name text, team_id uuid, team_name text, task_id uuid, task_title text,
  body text, times int, remind_for timestamptz, created_at timestamptz, read_at timestamptz,
  task_open boolean, task_personal boolean, team_open boolean, unread int,
  dm_chat_id uuid, dm_open boolean, repeat_every int, repeat_days int[]
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  perform public.make_due_notifications(me);

  update public.notifications n set read_at = now()
  where n.user_id = me and n.read_at is null and n.kind in ('due_soon', 'overdue')
    and ((n.kind = 'due_soon' and n.remind_for <= now()) -- it's overdue now (that one says so)
         or not exists (
           select 1 from public.tasks t
           where t.id = n.task_id and t.status in ('todo', 'in_progress') and t.due_date = n.remind_for
             and (t.user_id = me or t.assignee_id = me)
         ));
  -- A reminder for a task that's done now: nothing to remind you of.
  update public.notifications n set read_at = now()
  where n.user_id = me and n.read_at is null and n.kind = 'reminder'
    and not exists (select 1 from public.tasks t where t.id = n.task_id and t.status <> 'done');

  -- (Cleared reminders stay out of sight until they can't come back: a week after their time. See clear_notifications.)
  delete from public.notifications n
  where n.user_id = me
    and ((n.read_at is not null and n.created_at < now() - interval '60 days')
         or (n.cleared_at is not null and (n.remind_for is null or n.remind_for < now() - interval '8 days'))
         or n.id in (
           select x.id from public.notifications x where x.user_id = me and x.cleared_at is null
           order by x.created_at desc, x.id desc offset 200
         ));

  return query
  select n.id, n.kind, n.actor_id,
    coalesce(case when n.actor_id is not null and public.shares_team_with(n.actor_id) then p.name end, n.actor_name,
             case when n.actor_id is not null then 'Someone' end), -- (reminders have nobody)
    n.team_id,
    coalesce(case when o.team_open then tm.name end, n.team_name),
    n.task_id,
    coalesce(case when o.task_open then t.title end, n.task_title),
    n.body, n.times, n.remind_for, n.created_at, n.read_at,
    o.task_open, coalesce(o.task_open and t.team_id is null, false), o.team_open,
    (select count(*)::int from public.notifications u where u.user_id = me and u.read_at is null and u.cleared_at is null),
    n.dm_chat_id, coalesce(n.dm_chat_id is not null and public.dm_is_mine(n.dm_chat_id), false), n.repeat_every, n.repeat_days
  from public.notifications n
  left join public.tasks t on t.id = n.task_id
  left join public.teams tm on tm.id = n.team_id
  left join public.profiles p on p.id = n.actor_id
  cross join lateral (
    select
      coalesce(t.id is not null and (
        (t.team_id is null and t.user_id = me)
        or (t.team_id is not null and (t.user_id = me or t.assignee_id = me)
            and exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = me))
      ), false) as task_open,
      exists (select 1 from public.team_members m where m.team_id = tm.id and m.user_id = me) as team_open
  ) o
  where n.user_id = me and n.cleared_at is null
  order by n.created_at desc, n.id desc
  limit least(greatest(coalesce(max_rows, 50), 1), 100);
end;
$$;

-- Marks notifications read: the ones listed, or all of yours (no list). Your other open apps hear about it.
create or replace function public.read_notifications(ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  update public.notifications n set read_at = now()
  where n.user_id = me and n.read_at is null and (ids is null or n.id = any (ids));
  if found then
    begin
      perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
    exception when others then
      null;
    end;
  end if;
end;
$$;

-- Clears notifications off your list (the ✕ on one, or the bin at the top): these (ids), or all of yours of these
-- kinds (kinds; none = every kind) up to a time (up_to: the newest one you saw, so one that came in meanwhile stays).
-- The reminders the list makes by itself ("due soon", "overdue", your own reminders) are kept out of sight instead
-- of deleted, or they would come back the next time it loads; they go for good once they can't come back (a week
-- after their time, in my_notifications). Your other open apps hear about it. Resolves to how many went.
create or replace function public.clear_notifications(ids uuid[] default null, kinds text[] default null, up_to timestamptz default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  kept int;
  gone int;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  update public.notifications n set cleared_at = now(), read_at = coalesce(n.read_at, now())
  where n.user_id = me and n.cleared_at is null and n.kind in ('due_soon', 'overdue', 'reminder')
    and (ids is null or n.id = any (ids)) and (kinds is null or n.kind = any (kinds))
    and (up_to is null or date_trunc('milliseconds', n.created_at) <= up_to);
  get diagnostics kept = row_count;
  delete from public.notifications n
  where n.user_id = me and n.kind not in ('due_soon', 'overdue', 'reminder')
    and (ids is null or n.id = any (ids)) and (kinds is null or n.kind = any (kinds))
    and (up_to is null or date_trunc('milliseconds', n.created_at) <= up_to);
  get diagnostics gone = row_count;
  if kept + gone > 0 then
    begin
      perform realtime.send(jsonb_build_object('cleared', kept + gone), 'notification', 'tasks:' || me::text, true);
    exception when others then
      null; -- Realtime isn't there: the other apps see it when they load the list again
    end;
  end if;
  return kept + gone;
end;
$$;
revoke execute on function public.clear_notifications(uuid[], text[], timestamptz) from public, anon;
grant execute on function public.clear_notifications(uuid[], text[], timestamptz) to authenticated;

-- Your switches in Settings: the groups you turned off.
create or replace function public.notification_prefs()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.muted from public.notification_settings s where s.user_id = (select auth.uid())), '{}');
$$;

-- Saves them (the whole list of groups to turn off). Returns what was saved.
create or replace function public.set_notification_prefs(groups text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text[];
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  select coalesce(array_agg(distinct g order by g), '{}') into clean from unnest(coalesce(groups, '{}')) as g;
  if exists (
    select 1 from unnest(clean) as g
    where g not in ('given', 'progress', 'checked', 'changes', 'chat', 'dm', 'due_soon', 'overdue', 'people', 'teams')
  ) then
    raise exception 'That isn’t a notification setting.';
  end if;
  insert into public.notification_settings as s (user_id, muted) values (me, clean)
  on conflict (user_id) do update set muted = excluded.muted, updated_at = now();
  return clean;
end;
$$;

revoke execute on function public.notification_group(text),
  public.send_notification(uuid, text, uuid, uuid, uuid, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.my_notifications(int), public.read_notifications(uuid[]),
  public.notification_prefs(), public.set_notification_prefs(text[]) from public, anon;
grant execute on function public.my_notifications(int), public.read_notifications(uuid[]),
  public.notification_prefs(), public.set_notification_prefs(text[]) to authenticated;

-- How many messages the person doing a task can read (the owner's window offers to share them when giving
-- the task to someone else), and how many you haven't read yet (the number on the task's chat button).
-- A file that was deleted doesn't count: its line isn't shown any more (nor is it the newest message, below).
-- Nor does a message deleted for everyone, or (for your unread ones) one you deleted for yourself.
-- (Down here, not with the chat, because it reads `kind` and `file_id`, which the files part adds to task_messages.)
create or replace function public.task_chat_counts(task uuid)
returns table (total int, unread int)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as id, public.task_chat_role(task) as role,
           (select t.assignee_id from public.tasks t where t.id = task) as doer,
           coalesce((select r.last_read_at from public.task_chat_reads r
                     where r.task_id = task and r.user_id = (select auth.uid())), '-infinity'::timestamptz) as read_at
  )
  select
    count(*) filter (where public.task_chat_is_open_to(task, me.doer, m.member_id))::int,
    count(*) filter (
      where (me.role = 'owner' or public.task_chat_is_open_to(task, me.id, m.member_id))
        and m.sender_id is distinct from me.id
        and m.created_at > me.read_at
        and not exists (select 1 from public.task_message_hides h where h.message_id = m.id and h.user_id = me.id)
    )::int
  from me
  join public.task_messages m on m.task_id = task
  where me.role is not null
    and m.deleted_at is null
    and (m.kind <> 'file' or m.file_id is not null);
$$;

revoke execute on function public.task_chat_counts(uuid) from public, anon;
grant execute on function public.task_chat_counts(uuid) to authenticated;

-- The newest message in a task's chat that you can read (the owner: any; the member: their own conversation and
-- the ones shared with them), for the list of chats on the chat page: when, the start of it, and who wrote it.
-- (Down here, not with the chat, because it reads `kind`, which the files part adds to task_messages.)
create or replace function public.task_chat_last(task uuid)
returns table (last_at timestamptz, last_body text, last_kind text, last_sender_id uuid, last_sender_name text)
language sql
stable
security definer -- reads the chat tables, which the app can't; the where below decides what you get
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as id, public.task_chat_role(task) as role
  )
  select m.created_at, left(m.body, 120), case when m.deleted_at is null then m.kind else 'deleted' end,
         m.sender_id, coalesce(p.name, 'Someone')
  from me
  join public.task_messages m on m.task_id = task
  left join public.profiles p on p.id = m.sender_id
  where me.role is not null
    and (me.role = 'owner' or coalesce(public.task_chat_is_open_to(task, me.id, m.member_id), false))
    and (m.kind <> 'file' or m.file_id is not null)
    and not exists (select 1 from public.task_message_hides h where h.message_id = m.id and h.user_id = me.id)
  order by m.created_at desc, m.id desc
  limit 1;
$$;
revoke execute on function public.task_chat_last(uuid) from public, anon;
grant execute on function public.task_chat_last(uuid) to authenticated;

-- ───────────────────────────────────────────── Done tasks off your list (Team mode) ─────
-- The person a task was given to can't delete it (it's the owner's), but once it's done they can take it off their
-- own list. The owner keeps it, with its chat and files. It comes back to them when the owner opens it again (or gives
-- it to someone else and back), or writes in its chat (a message or a file).
-- The other way round (asked by the user 22 Dec 2026): when the owner deletes a done task, the member who did it
-- keeps it, with its chat and files, until they take it off their list too. Then nobody has it, and the owner's app
-- deletes it for real (their stored files first). It comes back to the owner if the member writes in its chat.
-- The app never reads or writes this table directly: the functions below and team_tasks() do.

create table if not exists public.task_hides (
  task_id   uuid not null references public.tasks (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists task_hides_user_idx on public.task_hides (user_id);
alter table public.task_hides enable row level security;
revoke all on public.task_hides from anon, authenticated;

-- True when you took this task off your list.
create or replace function public.task_hidden_by_me(task uuid)
returns boolean
language sql
stable
security definer -- reads task_hides, which the app can't
set search_path = ''
as $$
  select exists (select 1 from public.task_hides h where h.task_id = task and h.user_id = (select auth.uid()));
$$;
revoke execute on function public.task_hidden_by_me(uuid) from public, anon;
grant execute on function public.task_hidden_by_me(uuid) to authenticated;

-- Takes done tasks given to you off your list ("Remove from my list", "Clear all"). Tasks that aren't done, aren't
-- given to you, or that you gave yourself are skipped. Their unread notifications are marked read. Your other
-- devices hear about it. Resolves to how many went.
create or replace function public.hide_done_tasks(task_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  hidden uuid[];
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  with added as (
    insert into public.task_hides (task_id, user_id)
    select t.id, me
    from public.tasks t
    where t.id = any (task_ids)
      and t.team_id is not null and t.assignee_id = me and t.user_id <> me and t.status = 'done'
    on conflict do nothing
    returning task_id
  )
  select coalesce(array_agg(added.task_id), '{}') into hidden from added;
  if cardinality(hidden) = 0 then
    return 0;
  end if;
  update public.notifications n set read_at = now()
  where n.user_id = me and n.read_at is null and n.task_id = any (hidden);
  begin
    perform realtime.send(jsonb_build_object('hidden', cardinality(hidden)), 'tasks_changed', 'tasks:' || me::text, true);
    perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
  exception when others then
    null; -- Realtime isn't there: the other devices see it when they load the tasks again
  end;
  return cardinality(hidden);
end;
$$;
revoke execute on function public.hide_done_tasks(uuid[]) from public, anon;
grant execute on function public.hide_done_tasks(uuid[]) to authenticated;

-- True when the member doing this task still has it: they're in the team, they aren't its owner, and they haven't
-- taken it off their list.
create or replace function public.task_kept_by_doer(task uuid)
returns boolean
language sql
stable
security definer -- reads task_hides
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    join public.team_members m on m.team_id = t.team_id and m.user_id = t.assignee_id
    where t.id = task
      and t.assignee_id <> t.user_id
      and not exists (select 1 from public.task_hides h where h.task_id = t.id and h.user_id = t.assignee_id)
  );
$$;
revoke execute on function public.task_kept_by_doer(uuid) from public, anon, authenticated;

-- The owner deletes done tasks they gave ("Delete" on a done task, or "Delete all" in the Done row). One the member
-- who did it still has only goes off the owner's list: its unread notifications are marked read, and the owner's
-- other devices hear about it. Resolves to the others, which nobody else has (the member took it off their list
-- already, left the team, or deleted their account): the app deletes those for real, their stored files first.
-- Tasks that aren't done, or that you didn't give, are skipped.
create or replace function public.drop_done_tasks(task_ids uuid[])
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  hidden uuid[];
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  with added as (
    insert into public.task_hides (task_id, user_id)
    select t.id, me
    from public.tasks t
    where t.id = any (task_ids)
      and t.team_id is not null and t.user_id = me and t.status = 'done'
      and public.task_kept_by_doer(t.id)
    on conflict do nothing
    returning task_id
  )
  select coalesce(array_agg(added.task_id), '{}') into hidden from added;
  if cardinality(hidden) > 0 then
    update public.notifications n set read_at = now()
    where n.user_id = me and n.read_at is null and n.task_id = any (hidden);
    begin
      perform realtime.send(jsonb_build_object('hidden', cardinality(hidden)), 'tasks_changed', 'tasks:' || me::text, true);
      perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
    exception when others then
      null; -- Realtime isn't there: the other devices see it when they load the tasks again
    end;
  end if;
  return query
    select t.id
    from public.tasks t
    where t.id = any (task_ids)
      and t.team_id is not null and t.user_id = me and t.status = 'done'
      and not public.task_kept_by_doer(t.id);
end;
$$;

-- Owner only: done tasks you deleted that nobody has any more (the member took them off their list too, left the
-- team, or deleted their account). The app deletes them for real, their stored files first, when it loads your tasks.
create or replace function public.dropped_tasks()
returns setof uuid
language sql
stable
security definer -- reads task_hides
set search_path = ''
as $$
  select t.id
  from public.tasks t
  join public.task_hides h on h.task_id = t.id and h.user_id = t.user_id
  where t.user_id = (select auth.uid())
    and t.team_id is not null
    and not public.task_kept_by_doer(t.id);
$$;
revoke execute on function public.drop_done_tasks(uuid[]), public.dropped_tasks() from public, anon;
grant execute on function public.drop_done_tasks(uuid[]), public.dropped_tasks() to authenticated;

-- Back on the list: the owner opened it again (any change of status) or gave it to someone else. But when the person
-- doing it deletes their account (it loses its person), a task the owner deleted stays deleted: nobody has it now,
-- so the owner's app deletes it for real (dropped_tasks() above).
create or replace function public.tasks_unhide()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.task_hides h
  where h.task_id = new.id
    and not (new.assignee_id is null and new.status = old.status and h.user_id = new.user_id);
  return null;
end;
$$;
revoke execute on function public.tasks_unhide() from public, anon, authenticated;

drop trigger if exists tasks_unhide on public.tasks;
create trigger tasks_unhide
  after update of status, assignee_id on public.tasks
  for each row
  when (old.status is distinct from new.status or old.assignee_id is distinct from new.assignee_id)
  execute function public.tasks_unhide();

-- Back on the list: the other person wrote in its chat (a message, or a file sent there). The owner writing brings it
-- back for the member doing it; that member writing brings it back for the owner.
create or replace function public.task_messages_unhide()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.task_hides h
  where h.task_id = new.task_id
    and h.user_id is distinct from new.sender_id
    and (h.user_id = new.member_id or h.user_id = (select t.user_id from public.tasks t where t.id = new.task_id));
  return null;
end;
$$;
revoke execute on function public.task_messages_unhide() from public, anon, authenticated;

drop trigger if exists task_messages_unhide on public.task_messages;
create trigger task_messages_unhide
  after insert on public.task_messages
  for each row
  execute function public.task_messages_unhide();

-- The team tasks you can see (the ones you gave, and the ones given to you), with the names the app shows:
-- the team, its owner, and the person doing it, the chat and file numbers, and the chat's newest message.
-- Runs with your own permissions, so the task rules above apply. assignee_in_team is false when that person has
-- left the team. Done tasks you took off your list, or deleted while the member still has them ("Done tasks off
-- your list" above), are left out.
drop function if exists public.team_tasks();
create function public.team_tasks()
returns table (
  id uuid, team_id uuid, team_name text, owner_id uuid, owner_name text,
  assignee_id uuid, assignee_name text, assignee_in_team boolean,
  title text, description text, status text, priority text,
  start_date timestamptz, due_date timestamptz, submitted_at timestamptz, completed_at timestamptz,
  created_at timestamptz, updated_at timestamptz,
  chat_count int, chat_unread int,
  file_count int, file_share int,
  chat_last_at timestamptz, chat_last_body text, chat_last_kind text, chat_last_sender_id uuid, chat_last_sender_name text
)
language sql
stable
set search_path = ''
as $$
  select t.id, t.team_id, tm.name, tm.owner_id, coalesce(op.name, 'Someone'),
         t.assignee_id, public.task_assignee_name(t.id),
         exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = t.assignee_id),
         t.title, t.description, t.status, t.priority,
         t.start_date, t.due_date, t.submitted_at, t.completed_at,
         t.created_at, t.updated_at,
         coalesce(c.total, 0), coalesce(c.unread, 0),
         coalesce(fc.total, 0), coalesce(fc.doer_work, 0),
         cl.last_at, cl.last_body, cl.last_kind, cl.last_sender_id, cl.last_sender_name
  from public.tasks t
  join public.teams tm on tm.id = t.team_id
  left join public.profiles op on op.id = tm.owner_id
  left join lateral public.task_chat_counts(t.id) c on true
  left join lateral public.task_file_counts(t.id) fc on true
  left join lateral public.task_chat_last(t.id) cl on true
  where t.team_id is not null
    and not public.task_hidden_by_me(t.id)
  order by t.created_at;
$$;
revoke execute on function public.team_tasks() from public, anon;
grant execute on function public.team_tasks() to authenticated;

-- ───────────────────────────────────────────── Personal chats (Team mode, step 6) ─────
-- A chat between two people who are in a team together: the owner and a member, or two members. Two people have
-- one chat, whichever teams they share. Messages and files show up live, like a task's chat. Only the two of them
-- can read it: a team's owner can't read the chats between its members. When they're no longer in any team
-- together, the chat stays, read-only, until they share a team again. If one of them deletes their account, the
-- other keeps the chat (their messages then say "Someone"), like a task's chat. Either of them can delete the chat
-- for themselves, or one message (just for themselves, or one of their own for both): see "Deleting in personal
-- chats" below.
-- Files go in the same private bucket as task files, under 'dm/<chat id>/<file id>.<ext>', with rules of their own.
-- Down here, at the end, because a new message also makes a notification (kind 'dm', "Notifications" above).
-- The app never reads or writes these tables directly: it goes through the functions below, which check who you
-- are first. (Row level security is on with no rules, so a direct request gets nothing.)

create table if not exists public.dm_chats (
  id         uuid primary key default gen_random_uuid(),
  -- The two people, the smaller id first (so two people can only have one chat). Null once their account is deleted.
  user_a     uuid references auth.users (id) on delete set null,
  user_b     uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint dm_chats_pair_check check (user_a is null or user_b is null or user_a < user_b)
);
create unique index if not exists dm_chats_pair_idx on public.dm_chats (user_a, user_b);
create index if not exists dm_chats_b_idx on public.dm_chats (user_b);

create table if not exists public.dm_files (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.dm_chats (id) on delete cascade,
  path        text not null unique, -- where the file is in the bucket
  name        text not null check (char_length(name) between 1 and 120),
  mime        text not null,
  size        bigint not null check (size between 1 and 10485760),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  added_at    timestamptz -- null while it's still uploading (nobody sees it yet)
);
create index if not exists dm_files_chat_idx on public.dm_files (chat_id, added_at);
create index if not exists dm_files_uploader_idx on public.dm_files (uploaded_by, created_at);

create table if not exists public.dm_messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.dm_chats (id) on delete cascade,
  sender_id  uuid references auth.users (id) on delete set null, -- null once the sender's account is deleted
  body       text not null check (char_length(body) between 1 and 2000), -- for a file: its name
  kind       text not null default 'text' check (kind in ('text', 'file')),
  file_id    uuid references public.dm_files (id) on delete set null, -- null once the file was removed
  created_at timestamptz not null default now()
);
create index if not exists dm_messages_chat_idx on public.dm_messages (chat_id, created_at);
create index if not exists dm_messages_sender_idx on public.dm_messages (sender_id, created_at);
create index if not exists dm_messages_file_idx on public.dm_messages (file_id);

-- When you last read a chat: messages after that are "new" for you. (Having one also puts a chat with no messages
-- yet in your list: the one you've just started.)
create table if not exists public.dm_reads (
  chat_id      uuid not null references public.dm_chats (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create index if not exists dm_reads_user_idx on public.dm_reads (user_id);

-- Deleting ("Deleting in personal chats" below). A chat you deleted: its messages up to cleared_at are gone for you,
-- and it's off your list (hidden) until there's a new message or you open it again…
alter table public.dm_reads add column if not exists cleared_at timestamptz;
alter table public.dm_reads add column if not exists hidden boolean not null default false;
-- …a message its sender deleted for everyone: its text goes (and its file, removed first), "Message deleted" shows…
alter table public.dm_messages add column if not exists deleted_at timestamptz;
alter table public.dm_messages drop constraint if exists dm_messages_body_check;
alter table public.dm_messages add constraint dm_messages_body_check
  check (char_length(body) between 1 and 2000 or (deleted_at is not null and body = ''));
-- …and a message you deleted just for you.
create table if not exists public.dm_message_hides (
  message_id uuid not null references public.dm_messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists dm_message_hides_user_idx on public.dm_message_hides (user_id);
alter table public.dm_message_hides enable row level security;
revoke all on public.dm_message_hides from anon, authenticated;

alter table public.dm_chats enable row level security;
alter table public.dm_files enable row level security;
alter table public.dm_messages enable row level security;
alter table public.dm_reads enable row level security;
revoke all on public.dm_chats, public.dm_files, public.dm_messages, public.dm_reads from anon, authenticated;

-- Chat extras (step 8; see "Chat extras" at the end), up here because the chat functions below use them, the same
-- as for task chats: when you last read the chat with it open on your screen ("Seen"; only read_dm() moves it, so
-- not deleting the chat; at first: when you last read it), when a message was changed, and reactions.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'dm_reads' and column_name = 'seen_at') then
    alter table public.dm_reads add column seen_at timestamptz;
    update public.dm_reads set seen_at = last_read_at;
  end if;
end;
$$;
alter table public.dm_messages add column if not exists edited_at timestamptz;

create table if not exists public.dm_message_reactions (
  message_id uuid not null references public.dm_messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index if not exists dm_message_reactions_user_idx on public.dm_message_reactions (user_id, created_at);
alter table public.dm_message_reactions drop constraint if exists dm_message_reactions_emoji_check;
alter table public.dm_message_reactions add constraint dm_message_reactions_emoji_check
  check (public.chat_reaction_ok(emoji));
alter table public.dm_message_reactions enable row level security;
revoke all on public.dm_message_reactions from anon, authenticated;

-- The reactions on a personal chat message, like task_message_reactions_of(). Null: none.
create or replace function public.dm_message_reactions_of(message uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('emoji', g.emoji, 'users', g.users) order by g.first_at, g.emoji)
  from (
    select r.emoji, min(r.created_at) as first_at,
           jsonb_agg(jsonb_build_object('id', r.user_id, 'name', coalesce(p.name, 'Someone'))
                     order by r.created_at, r.user_id) as users
    from public.dm_message_reactions r
    left join public.profiles p on p.id = r.user_id
    where r.message_id = message
    group by r.emoji
  ) g;
$$;
revoke execute on function public.dm_message_reactions_of(uuid) from public, anon, authenticated;

-- A "new messages" notification points at its chat: one unread one a chat (more messages add to it).
alter table public.notifications add column if not exists dm_chat_id uuid references public.dm_chats (id) on delete cascade;
create index if not exists notifications_dm_idx on public.notifications (dm_chat_id);
create unique index if not exists notifications_dm_grouped_idx on public.notifications (user_id, dm_chat_id)
  where read_at is null and kind = 'dm';

-- True when the chat is yours (you're one of its two people).
create or replace function public.dm_is_mine(chat uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.dm_chats c where c.id = chat and (select auth.uid()) in (c.user_a, c.user_b));
$$;

-- The other person in your chat (null: not your chat, or their account was deleted).
create or replace function public.dm_other(chat uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when c.user_a = (select auth.uid()) then c.user_b else c.user_a end
  from public.dm_chats c
  where c.id = chat and (select auth.uid()) in (c.user_a, c.user_b);
$$;

-- Stops with the reason when you can't write in a chat now: it isn't yours, their account is gone, or you're no
-- longer in a team together.
create or replace function public.dm_check_write(chat uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  other uuid;
begin
  if not public.dm_is_mine(chat) then
    raise exception 'This chat isn’t open to you.';
  end if;
  other := public.dm_other(chat);
  if other is null then
    raise exception 'Their account was deleted, so nobody would read what you write here.';
  end if;
  if not public.shares_team_with(other) then
    raise exception 'You’re not in a team together any more, so you can’t write to them. What you wrote before stays here.';
  end if;
end;
$$;

-- How many messages in your chat you haven't read (the other person's, since you last read it; not ones they
-- deleted, nor files that were removed: their line isn't shown).
create or replace function public.dm_unread(chat uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.dm_messages m
  where m.chat_id = chat
    and m.sender_id is distinct from (select auth.uid())
    and m.deleted_at is null
    and (m.kind <> 'file' or m.file_id is not null)
    and m.created_at > coalesce(
      (select r.last_read_at from public.dm_reads r where r.chat_id = chat and r.user_id = (select auth.uid())),
      '-infinity'::timestamptz);
$$;

-- When you deleted this chat ('-infinity': never): its messages up to then are gone for you.
create or replace function public.dm_cleared_at(chat uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select r.cleared_at from public.dm_reads r where r.chat_id = chat and r.user_id = (select auth.uid())),
    '-infinity'::timestamptz);
$$;

-- True when you see a message of your chat: it came after you last deleted the chat, and you didn't delete it
-- just for you.
create or replace function public.dm_shown(message uuid, chat uuid, sent timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select sent > public.dm_cleared_at(chat)
     and not exists (select 1 from public.dm_message_hides h where h.message_id = message and h.user_id = (select auth.uid()));
$$;

-- The people you can start a chat with (everyone in a team with you), by name, with the teams you share and your
-- chat with them, if you have one. For "New chat".
drop function if exists public.dm_people();
create function public.dm_people()
returns table (id uuid, name text, teams text, chat_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, string_agg(distinct tm.name, ', '),
         (select c.id from public.dm_chats c
          where c.user_a = least((select auth.uid()), p.id) and c.user_b = greatest((select auth.uid()), p.id))
  from public.team_members mine
  join public.team_members theirs on theirs.team_id = mine.team_id and theirs.user_id <> mine.user_id
  join public.teams tm on tm.id = mine.team_id
  join public.profiles p on p.id = theirs.user_id
  where mine.user_id = (select auth.uid())
  group by p.id, p.name
  order by lower(p.name), p.id;
$$;

-- Opens your chat with someone: the one you have, or a new one (only with someone in a team with you).
-- Returns its id. It shows in your list straight away; in theirs once there's a message. One you deleted comes
-- back (with only what comes after).
create or replace function public.start_dm(person uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  chat uuid;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if person is null or person = me then
    raise exception 'Pick someone else to chat with.';
  end if;
  select c.id into chat from public.dm_chats c where c.user_a = least(me, person) and c.user_b = greatest(me, person);
  if chat is null then
    if not public.shares_team_with(person) then
      raise exception 'You can only chat with people who are in a team with you.';
    end if;
    insert into public.dm_chats as c (user_a, user_b) values (least(me, person), greatest(me, person))
    on conflict (user_a, user_b) do nothing -- they started it at the same moment
    returning c.id into chat;
    if chat is null then
      select c.id into chat from public.dm_chats c where c.user_a = least(me, person) and c.user_b = greatest(me, person);
    end if;
  end if;
  insert into public.dm_reads as r (chat_id, user_id) values (chat, me)
  on conflict (chat_id, user_id) do update set hidden = false;
  return chat;
end;
$$;

-- Your chats, newest message first: who with (other_gone: their account was deleted), whether you can write
-- (you're in a team together), the teams you share, the newest message, how many you haven't read, and how many
-- files. A chat with no messages shows only for whoever opened it. Only what you see counts (not what you
-- deleted); a chat you deleted is left out until there's a new message. last_kind 'deleted': deleted for everyone.
drop function if exists public.my_dm_chats();
create function public.my_dm_chats()
returns table (
  id uuid, other_id uuid, other_name text, other_gone boolean, can_write boolean, teams text,
  last_at timestamptz, last_body text, last_kind text, last_sender_id uuid, last_sender_name text,
  unread int, file_count int, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select c.id, c.created_at, case when c.user_a = (select auth.uid()) then c.user_b else c.user_a end as other
    from public.dm_chats c
    where (select auth.uid()) in (c.user_a, c.user_b)
  )
  select c.id, c.other, coalesce(p.name, 'Someone'), c.other is null,
         c.other is not null and public.shares_team_with(c.other),
         (select string_agg(tm.name, ', ' order by lower(tm.name)) from public.teams tm
          where exists (select 1 from public.team_members a where a.team_id = tm.id and a.user_id = (select auth.uid()))
            and exists (select 1 from public.team_members b where b.team_id = tm.id and b.user_id = c.other)),
         l.created_at, left(l.body, 120), case when l.deleted_at is not null then 'deleted' else l.kind end,
         l.sender_id, coalesce(lp.name, 'Someone'),
         public.dm_unread(c.id),
         (select count(*)::int from public.dm_files f
          where f.chat_id = c.id and f.added_at is not null and f.added_at > public.dm_cleared_at(c.id)
            and not exists (select 1 from public.dm_messages fm
                            join public.dm_message_hides h on h.message_id = fm.id and h.user_id = (select auth.uid())
                            where fm.file_id = f.id)),
         c.created_at
  from mine c
  left join public.profiles p on p.id = c.other
  left join lateral (
    select m.created_at, m.body, m.kind, m.sender_id, m.deleted_at
    from public.dm_messages m
    where m.chat_id = c.id and public.dm_shown(m.id, m.chat_id, m.created_at)
      and (m.kind <> 'file' or m.file_id is not null or m.deleted_at is not null) -- (not a removed file's)
    order by m.created_at desc, m.id desc
    limit 1
  ) l on true
  left join public.profiles lp on lp.id = l.sender_id
  where not exists (select 1 from public.dm_reads r
                    where r.chat_id = c.id and r.user_id = (select auth.uid()) and r.hidden)
    and (l.created_at is not null
         or exists (select 1 from public.dm_reads r where r.chat_id = c.id and r.user_id = (select auth.uid())))
  order by coalesce(l.created_at, c.created_at) desc, c.id;
$$;

-- A chat's messages, newest first (the app turns them round), 50 at a time; for more, pass the id of the oldest
-- message you have as older_than. kind 'file': the text is the file's name, file_id its file (null once removed).
-- deleted: deleted for everyone (no text). Not the ones you deleted (just for you, or the whole chat).
-- Chat extras (step 8): seen, on your own messages only (null on theirs): the other person has read it, unless
-- either of you switched "Seen" off in Settings; edited_at: when its sender changed it; reactions: see
-- dm_message_reactions_of(). A deleted message has neither.
drop function if exists public.dm_messages(uuid, uuid, int);
create function public.dm_messages(chat uuid, older_than uuid default null, max_rows int default 50)
returns table (
  id uuid, chat_id uuid, sender_id uuid, sender_name text, body text, created_at timestamptz,
  kind text, file_id uuid, file_path text, file_mime text, file_size bigint, deleted boolean,
  seen boolean, edited_at timestamptz, reactions jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  their_seen timestamptz;
  cursor_at timestamptz;
  cursor_id uuid;
begin
  if not public.dm_is_mine(chat) then
    raise exception 'This chat isn’t open to you.';
  end if;
  if public.shows_seen(me) then
    select r.seen_at into their_seen
    from public.dm_reads r
    where r.chat_id = chat and r.user_id = public.dm_other(chat) and public.shows_seen(r.user_id);
  end if;
  if older_than is not null then
    select m.created_at, m.id into cursor_at, cursor_id from public.dm_messages m where m.id = older_than and m.chat_id = chat;
  end if;
  return query
    select m.id, m.chat_id, m.sender_id, coalesce(p.name, 'Someone'), m.body, m.created_at,
           m.kind, f.id, f.path, f.mime, f.size, m.deleted_at is not null,
           case when m.sender_id = me and m.deleted_at is null then coalesce(m.created_at <= their_seen, false) end,
           m.edited_at,
           case when m.deleted_at is null then public.dm_message_reactions_of(m.id) end
    from public.dm_messages m
    left join public.profiles p on p.id = m.sender_id
    left join public.dm_files f on f.id = m.file_id
    where m.chat_id = chat
      and public.dm_shown(m.id, m.chat_id, m.created_at)
      and (cursor_id is null or (m.created_at, m.id) < (cursor_at, cursor_id))
    order by m.created_at desc, m.id desc
    limit least(greatest(coalesce(max_rows, 50), 1), 200);
end;
$$;

-- Sends a message. Returns it as saved (spaces at the start and end are trimmed).
drop function if exists public.send_dm(uuid, text);
create function public.send_dm(chat uuid, message text)
returns table (id uuid, body text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := regexp_replace(coalesce(message, ''), '^\s+|\s+$', '', 'g');
begin
  perform public.dm_check_write(chat);
  if clean = '' then
    raise exception 'Write a message first.';
  end if;
  if char_length(clean) > 2000 then
    raise exception 'That message is too long. Keep it under 2,000 characters.';
  end if;
  -- A brake on runaway sending (a stuck key, a loop): 30 messages a minute is plenty for a person.
  if (select count(*) from public.dm_messages m where m.sender_id = me and m.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'That’s a lot of messages in one minute. Wait a moment, then send it again.';
  end if;
  return query
    insert into public.dm_messages as m (chat_id, sender_id, body)
    values (chat, me, clean)
    returning m.id, m.body, m.created_at;
end;
$$;

-- Marks a chat read up to now, for you, and its "new messages" notification too. Your other devices hear about it.
-- (The app calls it while the chat is open on your screen, so it's also when you've "seen" it: chat extras.)
create or replace function public.read_dm(chat uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  bell_changed boolean;
  seen_before timestamptz;
  read_now timestamptz := now();
  other uuid;
begin
  if not public.dm_is_mine(chat) then
    return; -- not your chat: nothing to mark
  end if;
  select r.seen_at into seen_before from public.dm_reads r where r.chat_id = chat and r.user_id = me;
  insert into public.dm_reads as r (chat_id, user_id, last_read_at, seen_at)
  values (chat, me, read_now, read_now)
  on conflict (chat_id, user_id) do update
    set last_read_at = greatest(r.last_read_at, excluded.last_read_at), seen_at = greatest(r.seen_at, excluded.seen_at);
  update public.notifications n set read_at = now()
  where n.user_id = me and n.kind = 'dm' and n.dm_chat_id = chat and n.read_at is null;
  bell_changed := found;
  begin
    perform realtime.send(jsonb_build_object('chat', chat), 'dm_changed', 'tasks:' || me::text, true);
    if bell_changed then
      perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
    end if;
  exception when others then
    null; -- Realtime isn't there: the numbers update when the other device loads the chats again
  end;
  -- "Seen": if they wrote since you last read it, they hear that you have (a blue ✓✓ on their messages), unless
  -- either of you switched it off in Settings.
  other := public.dm_other(chat);
  if other is not null and public.shows_seen(me) and public.shows_seen(other)
     and exists (select 1 from public.dm_messages m
                 where m.chat_id = chat and m.sender_id = other and m.deleted_at is null
                   and m.created_at > coalesce(seen_before, '-infinity') and m.created_at <= read_now) then
    begin
      perform realtime.send(jsonb_build_object('chat_id', chat, 'reader', me, 'up_to', read_now),
                            'chat_seen', 'tasks:' || other::text, true);
    exception when others then
      null; -- Realtime isn't there: they see it when they open the chat again
    end;
  end if;
end;
$$;

-- The bell: "new messages" from `actor` in a chat, for `recipient` (unless they switched personal chats off).
create or replace function public.notify_dm(recipient uuid, actor uuid, chat uuid, detail text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if recipient is null or actor is null or recipient = actor then
    return;
  end if;
  if exists (
    select 1 from public.notification_settings s
    where s.user_id = recipient and public.notification_group('dm') = any (s.muted)
  ) then
    return; -- switched off in their Settings
  end if;
  insert into public.notifications as n (user_id, kind, actor_id, actor_name, dm_chat_id, body)
  values (recipient, 'dm', actor, (select p.name from public.profiles p where p.id = actor), chat, left(detail, 160))
  on conflict (user_id, dm_chat_id) where read_at is null and kind = 'dm'
  do update set times = n.times + 1, actor_name = excluded.actor_name, body = excluded.body, created_at = now();
  begin
    perform realtime.send(jsonb_build_object('kind', 'dm'), 'notification', 'tasks:' || recipient::text, true);
  exception when others then
    null; -- Realtime isn't there: the bell loads again when they come back to the app
  end;
end;
$$;

-- Live: a new message goes straight to both people, in their own private channel ('tasks:<id>', the one the task
-- list already listens to), as a 'dm_message' with the whole message; and the other person's bell rings. A chat
-- either of them deleted comes back to their list.
create or replace function public.dm_messages_tell()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a uuid;
  b uuid;
  person uuid;
  payload jsonb;
begin
  update public.dm_reads r set hidden = false where r.chat_id = new.chat_id and r.hidden;
  select c.user_a, c.user_b into a, b from public.dm_chats c where c.id = new.chat_id;
  select jsonb_build_object(
    'id', new.id, 'chat_id', new.chat_id, 'sender_id', new.sender_id,
    'sender_name', coalesce((select p.name from public.profiles p where p.id = new.sender_id), 'Someone'),
    'body', new.body, 'created_at', new.created_at, 'kind', new.kind,
    'file_id', f.id, 'file_path', f.path, 'file_mime', f.mime, 'file_size', f.size
  ) into payload
  from (select 1) one
  left join public.dm_files f on f.id = new.file_id;
  foreach person in array array[a, b] loop
    continue when person is null;
    begin
      perform realtime.send(payload, 'dm_message', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: the chat loads again when you come back to it
    end;
  end loop;
  perform public.notify_dm(
    case when a = new.sender_id then b else a end, new.sender_id, new.chat_id,
    case when new.kind = 'file' then '📎 ' || new.body else new.body end);
  return null;
end;
$$;
drop trigger if exists dm_messages_tell on public.dm_messages;
create trigger dm_messages_tell
  after insert on public.dm_messages
  for each row execute function public.dm_messages_tell();

-- Files. The type of a file from its name's ending (only the ones the bucket takes), or null.
create or replace function public.file_mime_of(file_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(substring(file_name from '\.([A-Za-z0-9]+)$'))
    when 'pdf' then 'application/pdf'
    when 'jpg' then 'image/jpeg'
    when 'jpeg' then 'image/jpeg'
    when 'png' then 'image/png'
    when 'webp' then 'image/webp'
    when 'gif' then 'image/gif'
    when 'heic' then 'image/heic'
    when 'heif' then 'image/heif'
    when 'doc' then 'application/msword'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xls' then 'application/vnd.ms-excel'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'csv' then 'text/csv'
    when 'ppt' then 'application/vnd.ms-powerpoint'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    when 'txt' then 'text/plain'
  end;
$$;

-- True when you're the only one left in this chat: the other person's account was deleted.
create or replace function public.dm_last_one(chat uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.dm_is_mine(chat) and public.dm_other(chat) is null;
$$;
revoke execute on function public.dm_last_one(uuid) from public, anon, authenticated;

-- True when you may open this stored file: it's in your chat (and sent, or it's yours, still uploading).
create or replace function public.can_open_dm_file(file_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dm_files f
    where f.path = file_path
      and public.dm_is_mine(f.chat_id)
      and (f.added_at is not null or f.uploaded_by = (select auth.uid()) or public.dm_last_one(f.chat_id))
  );
$$;

-- True when you may upload this file now: new_dm_file() made its place for you less than an hour ago, it isn't
-- uploaded yet, and you can still write in the chat.
create or replace function public.can_upload_dm_file(file_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dm_files f
    join public.dm_chats c on c.id = f.chat_id
    where f.path = file_path
      and f.added_at is null
      and f.uploaded_by = (select auth.uid())
      and f.created_at > now() - interval '1 hour'
      and c.user_a is not null and c.user_b is not null
      and public.shares_team_with(case when c.user_a = (select auth.uid()) then c.user_b else c.user_a end)
  );
$$;

-- True when you may remove this file: you sent it (in your chat), or you're the only one left in the chat (the app
-- removes them all just before your account goes: see "When both accounts are gone").
create or replace function public.can_remove_dm_file(file_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dm_files f
    where f.path = file_path
      and ((f.uploaded_by = (select auth.uid()) and public.dm_is_mine(f.chat_id)) or public.dm_last_one(f.chat_id))
  );
$$;

-- Storage's rules for these files (the bucket's other rules are for task files). No update rule: a new version
-- is a new file.
drop policy if exists "Chat files: open" on storage.objects;
create policy "Chat files: open" on storage.objects
  for select to authenticated
  using (bucket_id = 'task-files' and name like 'dm/%' and public.can_open_dm_file(name));
drop policy if exists "Chat files: upload" on storage.objects;
create policy "Chat files: upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'task-files' and name like 'dm/%' and public.can_upload_dm_file(name));
drop policy if exists "Chat files: remove" on storage.objects;
create policy "Chat files: remove" on storage.objects
  for delete to authenticated
  using (bucket_id = 'task-files' and name like 'dm/%' and public.can_remove_dm_file(name));

-- Tells both people that a chat's files changed ('dm_files_changed'): an open Files panel loads them again.
create or replace function public.tell_about_dm_files(chat uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid;
begin
  for person in
    select p from public.dm_chats c, unnest(array[c.user_a, c.user_b]) as p where c.id = chat and p is not null
  loop
    begin
      perform realtime.send(jsonb_build_object('chat', chat), 'dm_files_changed', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: the app loads the files again when you come back to it
    end;
  end loop;
end;
$$;

-- Step 1 of sending a file: checks it and makes its place. Returns where to upload it and its type.
drop function if exists public.new_dm_file(uuid, text, bigint);
create function public.new_dm_file(chat uuid, file_name text, file_size bigint)
returns table (id uuid, path text, mime text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := btrim(regexp_replace(coalesce(file_name, ''), '[[:cntrl:]/\\]+', '', 'g'));
  file_mime text := public.file_mime_of(clean);
  fid uuid := gen_random_uuid();
begin
  perform public.dm_check_write(chat);
  if file_mime is null then
    raise exception 'Only PDFs, pictures, and Word, Excel, PowerPoint or text files can be sent.';
  end if;
  if char_length(clean) > 120 then
    raise exception 'That file’s name is too long. Rename it to under 120 characters.';
  end if;
  if coalesce(file_size, 0) < 1 then
    raise exception 'That file is empty.';
  end if;
  if file_size > 10485760 then
    raise exception 'That file is bigger than 10 MB, the most a file can be.';
  end if;
  if (select count(*) from public.dm_files f
      where f.chat_id = chat and (f.added_at is not null or f.created_at > now() - interval '1 hour')) >= 100 then
    raise exception 'This chat has 100 files, the most it can have. Remove one you sent to send another.';
  end if;
  -- A brake on runaway uploading (a loop, a stuck button): 20 files in 10 minutes is plenty for a person.
  if (select count(*) from public.dm_files f where f.uploaded_by = me and f.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'That’s a lot of files in a few minutes. Wait a little, then send it again.';
  end if;
  return query
    insert into public.dm_files as f (id, chat_id, path, name, mime, size, uploaded_by)
    values (fid, chat, 'dm/' || chat::text || '/' || fid::text || '.' || lower(substring(clean from '\.([A-Za-z0-9]+)$')),
            clean, file_mime, file_size, me)
    returning f.id, f.path, f.mime;
end;
$$;

-- Step 3: the file is in Storage, so show it in the chat (a message with the file). Returns that message.
-- Safe to call twice.
drop function if exists public.dm_file_added(uuid);
create function public.dm_file_added(file uuid)
returns table (message_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  f public.dm_files;
  msg_id uuid;
  msg_at timestamptz;
begin
  select * into f from public.dm_files x where x.id = file and x.uploaded_by = me;
  if not found then
    raise exception 'That file isn’t there any more. Send it again.';
  end if;
  if f.added_at is not null then
    return; -- already done
  end if;
  if not public.can_upload_dm_file(f.path) then
    raise exception 'You can’t send files in this chat any more.';
  end if;
  update public.dm_files x set added_at = now() where x.id = f.id;
  insert into public.dm_messages as m (chat_id, sender_id, body, kind, file_id)
  values (f.chat_id, me, f.name, 'file', f.id)
  returning m.id, m.created_at into msg_id, msg_at;
  perform public.tell_about_dm_files(f.chat_id);
  return query select msg_id, msg_at;
end;
$$;

-- After the app removed a file you sent from Storage: forget it (its message stays, marked removed).
create or replace function public.remove_dm_file(file uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  f public.dm_files;
  still_there boolean := false;
begin
  select * into f from public.dm_files x where x.id = file;
  if not found then
    return; -- already gone
  end if;
  if not public.dm_is_mine(f.chat_id) then
    raise exception 'This chat isn’t open to you.';
  end if;
  if f.uploaded_by is distinct from me then
    raise exception 'Only the person who sent this file can remove it.';
  end if;
  -- The app removes the stored file first. If it's still there, forgetting it would leave it taking up space.
  -- (If this database may not look into Storage's table, carry on: the app has just removed it.)
  begin
    select exists (select 1 from storage.objects o where o.bucket_id = 'task-files' and o.name = f.path) into still_there;
  exception when insufficient_privilege then
    still_there := false;
  end;
  if still_there then
    raise exception 'The file couldn’t be removed. Try again.';
  end if;
  delete from public.dm_files x where x.id = f.id;
  perform public.tell_about_dm_files(f.chat_id);
end;
$$;

-- A chat's files, oldest first. can_remove: you sent it. Not the ones you deleted (their message, or the chat).
drop function if exists public.dm_files(uuid);
create function public.dm_files(chat uuid)
returns table (
  id uuid, path text, name text, mime text, size bigint,
  uploaded_by uuid, uploader_name text, added_at timestamptz, can_remove boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.dm_is_mine(chat) then
    raise exception 'These files aren’t open to you.';
  end if;
  return query
    select f.id, f.path, f.name, f.mime, f.size, f.uploaded_by, coalesce(p.name, 'Someone'), f.added_at,
           coalesce(f.uploaded_by = (select auth.uid()), false)
    from public.dm_files f
    left join public.profiles p on p.id = f.uploaded_by
    where f.chat_id = chat and f.added_at is not null and f.added_at > public.dm_cleared_at(chat)
      and not exists (select 1 from public.dm_messages fm
                      join public.dm_message_hides h on h.message_id = fm.id and h.user_id = (select auth.uid())
                      where fm.file_id = f.id)
    order by f.added_at, f.id;
end;
$$;

revoke execute on function public.dm_is_mine(uuid), public.dm_other(uuid), public.dm_check_write(uuid),
  public.dm_unread(uuid), public.dm_cleared_at(uuid), public.dm_shown(uuid, uuid, timestamptz),
  public.notify_dm(uuid, uuid, uuid, text), public.dm_messages_tell(),
  public.tell_about_dm_files(uuid) from public, anon, authenticated;
revoke execute on function public.file_mime_of(text) from public, anon;
revoke execute on function public.dm_people(), public.start_dm(uuid), public.my_dm_chats(),
  public.dm_messages(uuid, uuid, int), public.send_dm(uuid, text), public.read_dm(uuid),
  public.can_open_dm_file(text), public.can_upload_dm_file(text), public.can_remove_dm_file(text),
  public.new_dm_file(uuid, text, bigint), public.dm_file_added(uuid), public.remove_dm_file(uuid),
  public.dm_files(uuid) from public, anon;
grant execute on function public.dm_people(), public.start_dm(uuid), public.my_dm_chats(),
  public.dm_messages(uuid, uuid, int), public.send_dm(uuid, text), public.read_dm(uuid),
  public.can_open_dm_file(text), public.can_upload_dm_file(text), public.can_remove_dm_file(text),
  public.new_dm_file(uuid, text, bigint), public.dm_file_added(uuid), public.remove_dm_file(uuid),
  public.dm_files(uuid) to authenticated;

-- ───────────────────────────────────────────── Deleting in personal chats ─────
-- Asked for by the user: a 🗑 at the top of a personal chat deletes the whole chat, and ⋯ on a message deletes it.
-- The whole chat goes only for you: off your list, and its messages and files up to now out of your view. The other
-- person keeps theirs; a new message (theirs or yours), or opening the chat again, brings it back with only what
-- comes after. One message: "Delete for me" (any message: only you stop seeing it), or "Delete for everyone" (your
-- own: its text goes for both of you, and "Message deleted" shows in its place; a file's message once the app has
-- removed the file, with remove_dm_file above). Deleted just for you, a message is still there for the other
-- person, so it's kept (and so is a chat you both deleted).

-- The whole chat, just for you. Its "new messages" in your bell go too. Your other devices hear it ('dm_chat_deleted').
drop function if exists public.delete_dm_chat(uuid);
create function public.delete_dm_chat(chat uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if not public.dm_is_mine(chat) then
    raise exception 'This chat isn’t open to you.';
  end if;
  insert into public.dm_reads as r (chat_id, user_id, last_read_at, cleared_at, hidden)
  values (chat, me, now(), now(), true)
  on conflict (chat_id, user_id)
  do update set last_read_at = greatest(r.last_read_at, now()), cleared_at = now(), hidden = true;
  -- Messages you deleted one by one are all before that now: not needed any more.
  delete from public.dm_message_hides h using public.dm_messages m
  where h.message_id = m.id and m.chat_id = chat and h.user_id = me;
  delete from public.notifications n where n.user_id = me and n.kind = 'dm' and n.dm_chat_id = chat;
  begin
    perform realtime.send(jsonb_build_object('chat', chat), 'dm_chat_deleted', 'tasks:' || me::text, true);
    perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
  exception when others then
    null; -- Realtime isn't there: your other devices see it when they load the chats again
  end;
end;
$$;

-- One message: just for you, or (your own) for everyone. For everyone, the other person's unread "new messages"
-- from you are counted again without it (what you sent since they last read the chat or the bell; none left: that
-- notification goes), and one they've read that showed its text doesn't any more. Whoever is told hears it live ('dm_message_deleted'; just_me: only you stopped seeing it).
drop function if exists public.delete_dm_message(uuid, boolean);
create function public.delete_dm_message(message uuid, for_everyone boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  m public.dm_messages;
  other uuid;
  person uuid;
  said text;
  their_read timestamptz;
  left_count int;
  newest text;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  select * into m from public.dm_messages x where x.id = message;
  if not found then
    return; -- gone already
  end if;
  if not public.dm_is_mine(m.chat_id) then
    raise exception 'This chat isn’t open to you.';
  end if;

  if not coalesce(for_everyone, false) then
    insert into public.dm_message_hides (message_id, user_id) values (message, me) on conflict do nothing;
    begin
      perform realtime.send(jsonb_build_object('chat_id', m.chat_id, 'id', message, 'just_me', true),
                            'dm_message_deleted', 'tasks:' || me::text, true);
      perform realtime.send(jsonb_build_object('chat', m.chat_id), 'dm_changed', 'tasks:' || me::text, true);
    exception when others then
      null;
    end;
    return;
  end if;

  if m.sender_id is distinct from me then
    raise exception 'Only the person who sent a message can delete it for everyone.';
  end if;
  if m.deleted_at is not null then
    return; -- deleted already
  end if;
  if m.file_id is not null then
    raise exception 'Its file is still there. Try again.'; -- the app removes the file first
  end if;
  said := left(case when m.kind = 'file' then '📎 ' || m.body else m.body end, 160);
  update public.dm_messages x set deleted_at = now(), body = '' where x.id = message;

  other := public.dm_other(m.chat_id);
  if other is not null then
    update public.notifications n set body = null
    where n.user_id = other and n.kind = 'dm' and n.dm_chat_id = m.chat_id and n.read_at is not null and n.body = said;
    their_read := greatest(
      coalesce((select r.last_read_at from public.dm_reads r where r.chat_id = m.chat_id and r.user_id = other), '-infinity'),
      coalesce((select max(n.read_at) from public.notifications n
                where n.user_id = other and n.kind = 'dm' and n.dm_chat_id = m.chat_id), '-infinity'));
    if m.created_at > their_read then
      select count(*)::int,
             (array_agg(case when x.kind = 'file' then '📎 ' || x.body else x.body end order by x.created_at desc, x.id desc))[1]
      into left_count, newest
      from public.dm_messages x
      where x.chat_id = m.chat_id and x.sender_id = me and x.deleted_at is null and x.created_at > their_read;
      if left_count = 0 then
        delete from public.notifications n
        where n.user_id = other and n.kind = 'dm' and n.dm_chat_id = m.chat_id and n.read_at is null;
      else
        update public.notifications n set times = left_count, body = left(newest, 160)
        where n.user_id = other and n.kind = 'dm' and n.dm_chat_id = m.chat_id and n.read_at is null;
      end if;
    end if;
  end if;
  foreach person in array array[me, other] loop
    continue when person is null;
    begin
      perform realtime.send(jsonb_build_object('chat_id', m.chat_id, 'id', message), 'dm_message_deleted', 'tasks:' || person::text, true);
      perform realtime.send(jsonb_build_object('chat', m.chat_id), 'dm_changed', 'tasks:' || person::text, true);
      if person = other then
        perform realtime.send(jsonb_build_object('kind', 'dm'), 'notification', 'tasks:' || person::text, true);
      end if;
    exception when others then
      null; -- Realtime isn't there: they see it when they load the chat again
    end;
  end loop;
end;
$$;

revoke execute on function public.delete_dm_chat(uuid), public.delete_dm_message(uuid, boolean) from public, anon;
grant execute on function public.delete_dm_chat(uuid), public.delete_dm_message(uuid, boolean) to authenticated;

-- ───────────────────────────────────────────── When both accounts are gone ─────
-- A personal chat stays with the other person when one of you deletes their account. Once the second account goes too,
-- nobody can open it, so it's erased (asked by the user 26 Dec 2026). Its files are in Storage, which only the app can
-- remove from: just before your account goes, it asks for these and removes them.
-- (Nothing while you own a team: delete_my_account() refuses then, and the files must stay.)
create or replace function public.my_last_dm_files()
returns table (path text)
language sql
stable
security definer
set search_path = ''
as $$
  select f.path from public.dm_files f
  where public.dm_last_one(f.chat_id)
    and not exists (select 1 from public.teams t where t.owner_id = (select auth.uid()));
$$;
revoke execute on function public.my_last_dm_files() from public, anon;
grant execute on function public.my_last_dm_files() to authenticated;

-- Erases a chat nobody is in any more. If a file of it is still in Storage (an account deleted in the Supabase
-- dashboard, say), its messages go and the chat's row stays, so it's still known where that file is.
create or replace function public.erase_dm_chat_if_empty(chat uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  files_left boolean := false;
begin
  if not exists (select 1 from public.dm_chats c where c.id = chat and c.user_a is null and c.user_b is null) then
    return;
  end if;
  begin
    select exists (
      select 1 from public.dm_files f
      join storage.objects o on o.bucket_id = 'task-files' and o.name = f.path
      where f.chat_id = chat
    ) into files_left;
  exception when insufficient_privilege then
    files_left := false; -- this database may not look into Storage's table: the app has just removed them
  end;
  delete from public.dm_messages m where m.chat_id = chat;
  if not files_left then
    delete from public.dm_chats c where c.id = chat;
  end if;
end;
$$;
revoke execute on function public.erase_dm_chat_if_empty(uuid) from public, anon, authenticated;

create or replace function public.dm_chats_erase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.erase_dm_chat_if_empty(new.id);
  return null;
end;
$$;
drop trigger if exists dm_chats_erase on public.dm_chats;
create trigger dm_chats_erase
  after update on public.dm_chats
  for each row when (new.user_a is null and new.user_b is null)
  execute function public.dm_chats_erase();

-- The ones left from before.
select public.erase_dm_chat_if_empty(c.id) from public.dm_chats c where c.user_a is null and c.user_b is null;

-- ───────────────────────────────────────────── Reminders (Personal mode) ─────
-- Reminders you set on your own tasks, as many as 10 a task: at a set time ("Tue 22 Dec, 9:00 am"; "in 30 minutes"
-- and Snooze are a set time too), or a number of minutes before the task is due ("1 hour before it's due": it moves
-- with the due date). When one goes off, my_notifications (in "Notifications" above) makes a 'reminder'
-- notification, once for each task and time: the app shows it in a box in the corner (or the browser's own pop-up
-- while you're in another tab) and in the bell. The app keeps a timer for the next one and loads the bell then.
-- One only goes off if its time came after it was set, and not for a finished task. Set times more than a week
-- old are cleared away. The app never reads or writes the table directly, only through the functions below.
-- A reminder can also repeat ("every 1 hour", repeat_every): the first time that long after it's set (remind_at),
-- then again and again, until you stop it (stop_repeating_reminders, or remove it), up to the task's due date, and
-- not while the task is finished. In the bell it's one line a task that counts ("Reminder: X · 3 times"). It goes a
-- week after the due date.
-- A daily one (asked for by the user, 1 Jan 2027: "if I have to start studying at 8 am") repeats too, but by the clock:
-- at 8:00 on the days you pick (daily_at, daily_days), in the time zone it was set in. So it stays at 8:00 when the
-- clocks change, which "every 24 hours" wouldn't. It doesn't come before the day the task starts.
-- On a task that repeats (see "Tasks that repeat", below), each next one has the same reminders again: they stay as long
-- as the task, and move along with its dates.

create table if not exists public.task_reminders (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  remind_at  timestamptz, -- a set time…
  before_due int,         -- …or this many minutes before the task is due (0: when it's due)
  repeat_every int,       -- with a set time (the first one): again every this many minutes
  daily_at   time,        -- with a set time (the first one): every day at this time on the clock…
  daily_days int[],       -- …on these days (1 Monday … 7 Sunday)…
  zone       text,        -- …in this time zone ("Asia/Kolkata")
  created_at timestamptz not null default now(),
  constraint task_reminders_kind_check check ((remind_at is null) <> (before_due is null)),
  constraint task_reminders_before_check check (before_due is null or before_due between 0 and 86400)
);
alter table public.task_reminders add column if not exists repeat_every int;
alter table public.task_reminders drop constraint if exists task_reminders_repeat_check;
alter table public.task_reminders add constraint task_reminders_repeat_check
  check (repeat_every is null or (remind_at is not null and repeat_every between 5 and 10080));
alter table public.task_reminders add column if not exists daily_at time;
alter table public.task_reminders add column if not exists daily_days int[];
alter table public.task_reminders add column if not exists zone text;
-- A snoozed one, on a task that repeats: only for this one (the reminder it comes from stays, for the next ones).
alter table public.task_reminders add column if not exists snoozed boolean not null default false;
alter table public.task_reminders drop constraint if exists task_reminders_daily_check;
alter table public.task_reminders add constraint task_reminders_daily_check check (
  case when daily_at is null then daily_days is null and zone is null
  else remind_at is not null and repeat_every is null and zone is not null
    and cardinality(daily_days) between 1 and 7 and daily_days <@ array[1, 2, 3, 4, 5, 6, 7] end);
-- The same reminder twice on one task is one reminder (one "every 1 hour" a task, whenever it started).
drop index if exists public.task_reminders_at_idx;
drop index if exists public.task_reminders_at_once_idx;
create unique index if not exists task_reminders_set_time_idx on public.task_reminders (task_id, remind_at)
  where remind_at is not null and repeat_every is null and daily_at is null;
create unique index if not exists task_reminders_daily_idx on public.task_reminders (task_id, daily_at, daily_days, zone)
  where daily_at is not null;
create unique index if not exists task_reminders_repeat_idx on public.task_reminders (task_id, repeat_every)
  where repeat_every is not null;
create unique index if not exists task_reminders_before_idx on public.task_reminders (task_id, before_due)
  where before_due is not null;
create index if not exists task_reminders_user_idx on public.task_reminders (user_id);

alter table public.task_reminders enable row level security;
revoke all on public.task_reminders from anon, authenticated;

-- A reminder's notification comes once for each task and time (two reminders at the same time make one).
create unique index if not exists notifications_reminder_once_idx on public.notifications (user_id, task_id, remind_for)
  where kind = 'reminder';

-- Tells your open apps that your reminders changed: they load them again and set their timers.
create or replace function public.tell_about_reminders(person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('reminders', true), 'reminders_changed', 'tasks:' || person::text, true);
exception when others then
  null; -- Realtime isn't there: the app loads them again when you come back to it
end;
$$;

-- A device's time zone as this database knows it (null: it doesn't). Browsers still say "Asia/Calcutta"; databases
-- are dropping such old names, so the new one is kept where there is one.
create or replace function public.reminder_zone(name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  known text;
begin
  if name is null or name !~ '^[A-Za-z][A-Za-z0-9_+/-]{1,63}$' then
    return null;
  end if;
  foreach known in array array[
    case name
      when 'Asia/Calcutta' then 'Asia/Kolkata' when 'Asia/Katmandu' then 'Asia/Kathmandu'
      when 'Asia/Rangoon' then 'Asia/Yangon' when 'Asia/Saigon' then 'Asia/Ho_Chi_Minh'
      when 'Europe/Kiev' then 'Europe/Kyiv' when 'America/Buenos_Aires' then 'America/Argentina/Buenos_Aires'
      when 'America/Godthab' then 'America/Nuuk' when 'Atlantic/Faeroe' then 'Atlantic/Faroe'
      else name end,
    name]
  loop
    begin
      perform now() at time zone known;
      return known;
    exception when invalid_parameter_value then
      null; -- not this one
    end;
  end loop;
  return null;
end;
$$;

-- What's wrong with a new reminder (null: nothing). Exactly one of: a set time (not in the past, at most 2 years
-- ahead), minutes before the due date (0 to 60 days), how often it repeats (every 5 minutes to every week), or a time
-- on the clock (with at least one day, and the time zone it's in).
drop function if exists public.reminder_problem(timestamptz, int);
drop function if exists public.reminder_problem(timestamptz, int, int);
create or replace function public.reminder_problem(at_time timestamptz, minutes_before int, every_minutes int,
                                                   at_clock time, on_days int[], in_zone text)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when num_nonnulls(at_time, minutes_before, every_minutes, at_clock) <> 1 then 'Pick when to remind you.'
    when at_time < now() - interval '1 minute' then 'That time has already passed.'
    when at_time > now() + interval '2 years' then 'That’s too far ahead: 2 years at most.'
    when minutes_before not between 0 and 86400 then 'A reminder can be up to 60 days before the due date.'
    when every_minutes not between 5 and 10080 then 'A reminder can repeat every 5 minutes at most, and every week at least.'
    when at_clock is not null and (coalesce(cardinality(on_days), 0) = 0 or not on_days <@ array[1, 2, 3, 4, 5, 6, 7])
      then 'Pick at least one day.'
    when at_clock is not null and public.reminder_zone(in_zone) is null
      then 'This device’s time zone isn’t known, so the time can’t be set.'
  end;
$$;

-- A repeating reminder's times: start_at, then every every_minutes after it. The last one up to `upto` (null: it
-- hasn't started yet), and the next one after `after_at`.
create or replace function public.reminder_last(start_at timestamptz, every_minutes int, upto timestamptz)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select case when start_at <= upto then
    start_at + make_interval(mins => every_minutes * floor(extract(epoch from upto - start_at) / (every_minutes * 60))::int)
  end;
$$;
create or replace function public.reminder_next(start_at timestamptz, every_minutes int, after_at timestamptz)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select case when start_at > after_at then start_at
    else start_at + make_interval(mins => every_minutes * (floor(extract(epoch from after_at - start_at) / (every_minutes * 60))::int + 1))
  end;
$$;
-- A daily reminder's times: at_clock on on_days, by the clock in in_zone, from the day the task starts (null: any day).
-- later: the first one after `near`; otherwise the last one up to `near`. (A time zone this database doesn't know any
-- more: null, rather than an error that would keep the whole bell from loading.)
create or replace function public.reminder_day_time(at_clock time, on_days int[], in_zone text, starts timestamptz,
                                                    near timestamptz, later boolean)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  first_day date;
  near_day date;
  hit timestamptz;
begin
  first_day := (starts at time zone in_zone)::date;
  near_day := (near at time zone in_zone)::date;
  if later then
    near_day := greatest(near_day, first_day);
    select x.at into hit
    from generate_series(0, 8) as n
    cross join lateral (select near_day + n as day) d
    cross join lateral (select (d.day + at_clock) at time zone in_zone as at) x
    where extract(isodow from d.day)::int = any (on_days) and x.at > near
    order by x.at
    limit 1;
  else
    select x.at into hit
    from generate_series(0, 8) as n
    cross join lateral (select near_day - n as day) d
    cross join lateral (select (d.day + at_clock) at time zone in_zone as at) x
    where extract(isodow from d.day)::int = any (on_days) and x.at <= near and (first_day is null or d.day >= first_day)
    order by x.at desc
    limit 1;
  end if;
  return hit;
exception when invalid_parameter_value then
  return null;
end;
$$;

-- Your reminders, on your own tasks, with when each goes off (fires_at; null: "before it's due" on a task with
-- no due date, or a repeating one past its task's due date), the soonest first. A repeating one: its next time,
-- how often (repeat_every) or on which days (daily_at, daily_days, zone), the due date it stops at (repeat_until; none for
-- a daily one on a task that repeats), and for a daily one the day it starts (repeat_from). Set times more than a week old
-- are cleared away first, and repeating ones a week after their task's due date (not on a task that repeats: its next one
-- has them again).
drop function if exists public.my_reminders();
create function public.my_reminders()
returns table (id uuid, task_id uuid, remind_at timestamptz, before_due int, fires_at timestamptz, created_at timestamptz,
               repeat_every int, repeat_until timestamptz, daily_at time, daily_days int[], zone text, repeat_from timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  delete from public.task_reminders r using public.tasks t
  where r.user_id = me and r.repeat_every is null and r.daily_at is null and r.remind_at < now() - interval '7 days'
    and t.id = r.task_id and (t.repeat is null or r.snoozed);
  delete from public.task_reminders r using public.tasks t
  where r.user_id = me and (r.repeat_every is not null or r.daily_at is not null)
    and t.id = r.task_id and t.repeat is null and t.due_date < now() - interval '7 days';
  return query
    select r.id, r.task_id, r.remind_at, r.before_due,
           case
             when again.at is null and r.repeat_every is null and r.daily_at is null
               then coalesce(r.remind_at, t.due_date - make_interval(mins => r.before_due))
             when stops.at is null or again.at <= stops.at then again.at
           end,
           r.created_at, r.repeat_every, stops.at,
           r.daily_at, r.daily_days, r.zone, case when r.daily_at is not null then t.start_date end
    from public.task_reminders r
    join public.tasks t on t.id = r.task_id
    cross join lateral (select case
      when r.repeat_every is not null then public.reminder_next(r.remind_at, r.repeat_every, now())
      -- (created_at: on a task that repeats, from when on it's about this one.)
      when r.daily_at is not null
        then public.reminder_day_time(r.daily_at, r.daily_days, r.zone, t.start_date, greatest(now(), r.created_at), true)
    end as at) again
    cross join lateral (select case
      when r.repeat_every is not null or (r.daily_at is not null and t.repeat is null) then t.due_date
    end as at) stops
    where r.user_id = me and t.user_id = me and t.team_id is null
      and not (r.snoozed and r.remind_at <= now()) -- (went off: done with)
    order by 5 nulls last, r.created_at, r.id;
end;
$$;

-- Adds a reminder to one of your own tasks: at a set time, minutes before it's due, every so many minutes (the
-- first time that long from now), or at a time on the clock on some days (neither if the first time is after the task is
-- due; the latter does go on a task that repeats). One it already has: nothing changes. Returns the reminder's id.
drop function if exists public.add_reminder(uuid, timestamptz, int);
drop function if exists public.add_reminder(uuid, timestamptz, int, int);
drop function if exists public.add_reminder(uuid, timestamptz, int, int, time, int[], text);
create function public.add_reminder(task uuid, at_time timestamptz default null, minutes_before int default null,
                                    every_minutes int default null, at_clock time default null, on_days int[] default null,
                                    in_zone text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  problem text := public.reminder_problem(at_time, minutes_before, every_minutes, at_clock, on_days, in_zone);
  its_days int[] := case when at_clock is not null then (select array_agg(distinct d order by d) from unnest(on_days) d) end;
  its_zone text := case when at_clock is not null then public.reminder_zone(in_zone) end;
  first_at timestamptz;
  its public.tasks;
  found_id uuid;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  select * into its from public.tasks t where t.id = task and t.user_id = me and t.team_id is null;
  if its.id is null then
    raise exception 'That task isn’t there any more.';
  end if;
  if problem is not null then
    raise exception '%', problem;
  end if;
  first_at := case
    when at_clock is not null then public.reminder_day_time(at_clock, its_days, its_zone, its.start_date, now(), true)
    else coalesce(at_time, date_trunc('second', now()) + make_interval(mins => every_minutes)) end;
  for i in 1..2 loop
    select r.id into found_id from public.task_reminders r
    where r.task_id = task
      and ((r.remind_at = at_time and r.repeat_every is null and r.daily_at is null) or r.before_due = minutes_before
           or r.repeat_every = every_minutes or (r.daily_at = at_clock and r.daily_days = its_days and r.zone = its_zone));
    exit when i = 2; -- (added at the same moment on another device)
    if found_id is not null then
      return found_id; -- it has that one already
    end if;
    if (every_minutes is not null or (at_clock is not null and its.repeat is null)) and its.due_date < first_at then
      raise exception 'It would first go off after the task is due: pick %.',
        case when at_clock is null then 'a shorter time' else 'another time or day' end;
    end if;
    if (select count(*) from public.task_reminders r where r.task_id = task) >= 10 then
      raise exception 'A task can have up to 10 reminders.';
    end if;
    insert into public.task_reminders (task_id, user_id, remind_at, before_due, repeat_every, daily_at, daily_days, zone)
    values (task, me, case when minutes_before is null then first_at end, minutes_before, every_minutes, at_clock, its_days, its_zone)
    on conflict do nothing
    returning id into found_id;
    exit when found_id is not null;
  end loop;
  perform public.tell_about_reminders(me);
  return found_id;
end;
$$;

-- Removes one of your reminders (one that's gone already: nothing happens).
drop function if exists public.remove_reminder(uuid);
create function public.remove_reminder(reminder uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  delete from public.task_reminders r where r.id = reminder and r.user_id = me;
  if found then
    perform public.tell_about_reminders(me);
  end if;
end;
$$;

-- "Add to all my tasks": the reminder goes on each of your unfinished tasks that has room for it (fewer than 10);
-- one "before it's due" only on those with a due date still ahead, and a repeating or daily one only where it first
-- goes off by the due date. (On a task that repeats, a daily one and one "before it's due" always have a next time.)
-- Tasks that have it already stay as they are. Returns how many tasks got it.
drop function if exists public.apply_reminder_to_all(timestamptz, int);
drop function if exists public.apply_reminder_to_all(timestamptz, int, int);
drop function if exists public.apply_reminder_to_all(timestamptz, int, int, time, int[], text);
create function public.apply_reminder_to_all(at_time timestamptz default null, minutes_before int default null,
                                             every_minutes int default null, at_clock time default null,
                                             on_days int[] default null, in_zone text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  problem text := public.reminder_problem(at_time, minutes_before, every_minutes, at_clock, on_days, in_zone);
  its_days int[] := case when at_clock is not null then (select array_agg(distinct d order by d) from unnest(on_days) d) end;
  its_zone text := case when at_clock is not null then public.reminder_zone(in_zone) end;
  first_at timestamptz := coalesce(at_time, date_trunc('second', now()) + make_interval(mins => every_minutes));
  added int;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if problem is not null then
    raise exception '%', problem;
  end if;
  with added_rows as (
    insert into public.task_reminders (task_id, user_id, remind_at, before_due, repeat_every, daily_at, daily_days, zone)
    select t.id, me, case when minutes_before is null then f.at end, minutes_before, every_minutes, at_clock, its_days, its_zone
    from public.tasks t
    cross join lateral (select case
      when at_clock is not null then public.reminder_day_time(at_clock, its_days, its_zone, t.start_date, now(), true)
      else first_at end as at) f
    where t.user_id = me and t.team_id is null and t.status <> 'done'
      and (minutes_before is null or t.due_date > now() or t.repeat is not null)
      and (num_nonnulls(every_minutes, at_clock) = 0 or t.due_date is null or t.due_date >= f.at
           or (at_clock is not null and t.repeat is not null))
      and (select count(*) from public.task_reminders r where r.task_id = t.id) < 10
    on conflict do nothing
    returning 1
  )
  select count(*)::int into added from added_rows;
  if added > 0 then
    perform public.tell_about_reminders(me);
  end if;
  return added;
end;
$$;

-- Snooze: the reminder (its notification) goes off again in a while. It's marked read; a set time that just went
-- off moves (a "before it's due" one stays: it belongs to the due date; and on a task that repeats, a set time stays too,
-- for the next ones). Returns when it goes off again.
drop function if exists public.snooze_reminder(uuid, int);
create function public.snooze_reminder(notification uuid, minutes int)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  task uuid;
  fired timestamptz;
  again timestamptz := date_trunc('second', now()) + make_interval(mins => minutes);
  repeating boolean;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if minutes is null or minutes not between 1 and 10080 then
    raise exception 'Snooze for a week at most.';
  end if;
  select n.task_id, n.remind_for into task, fired
  from public.notifications n
  where n.id = notification and n.user_id = me and n.kind = 'reminder';
  select t.repeat is not null into repeating from public.tasks t where t.id = task and t.user_id = me and t.team_id is null;
  if repeating is null then
    raise exception 'That task isn’t there any more.';
  end if;
  update public.notifications n set read_at = now() where n.id = notification and n.read_at is null;
  delete from public.task_reminders r
  where r.task_id = task and r.remind_at = fired and r.repeat_every is null and r.daily_at is null
    and (r.snoozed or not repeating);
  if not repeating and (select count(*) from public.task_reminders r where r.task_id = task) >= 10 then
    raise exception 'A task can have up to 10 reminders.';
  end if;
  insert into public.task_reminders (task_id, user_id, remind_at, snoozed) values (task, me, again, repeating)
  on conflict do nothing;
  perform public.tell_about_reminders(me);
  begin
    perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
  exception when others then
    null;
  end;
  return again;
end;
$$;

-- Stop, on a repeating reminder's box: the task's repeating reminders go, and their line in the bell is marked read.
-- daily: only the daily ones (true), or only the others (false). Returns how many stopped.
drop function if exists public.stop_repeating_reminders(uuid);
drop function if exists public.stop_repeating_reminders(uuid, boolean);
create function public.stop_repeating_reminders(task uuid, daily boolean default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  stopped int;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  delete from public.task_reminders r
  where r.task_id = task and r.user_id = me
    and ((r.repeat_every is not null and daily is not true) or (r.daily_at is not null and daily is not false));
  get diagnostics stopped = row_count;
  update public.notifications n set read_at = now()
  where n.user_id = me and n.task_id = task and n.kind = 'reminder' and n.repeat_every is not null and n.read_at is null
    and (daily is null or (n.repeat_days is not null) = daily);
  if stopped > 0 then
    perform public.tell_about_reminders(me);
  end if;
  begin
    perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || me::text, true);
  exception when others then
    null;
  end;
  return stopped;
end;
$$;

-- A task with reminders gets a new due or start date, is finished (or not any more), or starts or stops repeating: your
-- other open apps set their timers again.
create or replace function public.tasks_tell_reminders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.team_id is null
     and (new.due_date is distinct from old.due_date or new.status is distinct from old.status
          or new.start_date is distinct from old.start_date or new.repeat is distinct from old.repeat)
     and exists (select 1 from public.task_reminders r where r.task_id = new.id) then
    perform public.tell_about_reminders(new.user_id);
  end if;
  return null;
end;
$$;

drop trigger if exists tasks_tell_reminders on public.tasks;
create trigger tasks_tell_reminders
  after update of due_date, start_date, status, repeat on public.tasks
  for each row execute function public.tasks_tell_reminders();

revoke execute on function public.tell_about_reminders(uuid), public.reminder_zone(text),
  public.reminder_problem(timestamptz, int, int, time, int[], text),
  public.reminder_last(timestamptz, int, timestamptz), public.reminder_next(timestamptz, int, timestamptz),
  public.reminder_day_time(time, int[], text, timestamptz, timestamptz, boolean),
  public.tasks_tell_reminders() from public, anon, authenticated;
revoke execute on function public.my_reminders(), public.add_reminder(uuid, timestamptz, int, int, time, int[], text),
  public.remove_reminder(uuid), public.apply_reminder_to_all(timestamptz, int, int, time, int[], text),
  public.snooze_reminder(uuid, int), public.stop_repeating_reminders(uuid, boolean)
  from public, anon;
grant execute on function public.my_reminders(), public.add_reminder(uuid, timestamptz, int, int, time, int[], text),
  public.remove_reminder(uuid), public.apply_reminder_to_all(timestamptz, int, int, time, int[], text),
  public.snooze_reminder(uuid, int), public.stop_repeating_reminders(uuid, boolean)
  to authenticated;

-- ───────────────────────────────────────────── Tasks that repeat (Personal mode) ─────
-- "Every Saturday" (asked for by the user, 2 Jan 2027). It's one task all the time, with how it repeats in `repeat`:
--   unit ('day', 'week', 'month', 'year') and every (1 to 365): every 2 weeks;
--   days (weeks: [1, 4], 1 Monday … 7 Sunday) or day (months and years: the 31st is a shorter month's last day);
--   zone: whose clock and calendar count; times: how often it was ticked;
--   on: the day it was planned for, while you've moved this one to another day; last: the dates of the one ticked last.
-- Ticked, the app (src/utils/repeat.ts) gives it its next dates, and adds a finished copy of it with the dates it had. The
-- copy's id is the task's own, with the due date in place of its last part: sent twice, it's still one copy.

create or replace function public.task_repeat_ok(rule jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  return coalesce(
    jsonb_typeof(rule) = 'object' and length(rule::text) < 1000
    and rule->>'unit' in ('day', 'week', 'month', 'year')
    and (rule->>'every')::int between 1 and 365
    and (rule->>'times')::int >= 0
    and rule->>'zone' ~ '^[A-Za-z][A-Za-z0-9_+/-]{1,63}$'
    and case rule->>'unit'
      when 'day' then true
      when 'week' then jsonb_array_length(rule->'days') between 1 and 7 and rule->'days' <@ '[1, 2, 3, 4, 5, 6, 7]'
      else (rule->>'day')::int between 1 and 31 end
    and (rule->>'on' is null or (rule->>'on' ~ '^\d{4}-\d\d-\d\d$' and (rule->>'on')::date is not null)),
    false);
exception when others then
  return false; -- (something in it isn't a number, or a date)
end;
$$;
alter table public.tasks drop constraint if exists tasks_repeat_check;
alter table public.tasks add constraint tasks_repeat_check
  check (repeat is null or (team_id is null and due_date is not null and public.task_repeat_ok(repeat)));

-- The day one of them is planned for: its due date's, by the clock where it was set, unless you moved this one.
create or replace function public.repeat_day(rule jsonb, due timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select coalesce((rule->>'on')::date, (due at time zone coalesce(public.reminder_zone(rule->>'zone'), 'UTC'))::date);
$$;

-- It comes on the day before too: every day, or from Monday to Friday (but on a Monday). Then "due soon" says nothing new.
create or replace function public.repeats_daily(rule jsonb, due timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case rule->>'unit'
    when 'day' then rule->>'every' = '1'
    when 'week' then rule->'days' @> to_jsonb((extract(isodow from public.repeat_day(rule, due))::int + 5) % 7 + 1)
    else false end;
$$;

-- One is ticked, or that's taken back: `times` goes up or down, and its dates change with it. Its reminders go along, by as
-- many days, at the same time on the clock. (The ones "before it's due" do that by themselves, and daily ones have no date.)
-- From now on they count for this one (created_at): a time that has passed doesn't go off, nor one for the one you've just
-- done. What the bell said about that one is read, and its snoozed reminders go. Of its finished copies, the newest 60 stay.
create or replace function public.tasks_next_turn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  forward boolean;
  days int;
  its_zone text;
  moving public.task_reminders[];
begin
  if old.repeat is null or new.repeat is null or old.due_date is null or new.due_date is null
     or old.repeat->>'times' = new.repeat->>'times' then
    return null;
  end if;
  forward := (new.repeat->>'times')::int > (old.repeat->>'times')::int;
  days := public.repeat_day(new.repeat, new.due_date) - public.repeat_day(old.repeat, old.due_date);
  its_zone := coalesce(public.reminder_zone(new.repeat->>'zone'), 'UTC');

  -- (Taken out, and put in again with the new times: one by one, one could land on the time of another that's still to move.)
  with gone as (
    delete from public.task_reminders r where r.task_id = new.id and r.remind_at is not null and r.daily_at is null returning r
  )
  select array_agg(gone.r) into moving from gone;
  insert into public.task_reminders (id, task_id, user_id, remind_at, repeat_every)
  select m.id, m.task_id, m.user_id, (m.remind_at at time zone its_zone + make_interval(days => days)) at time zone its_zone, m.repeat_every
  from unnest(moving) m
  where not m.snoozed
  on conflict do nothing;
  update public.task_reminders r
  set created_at = case when forward then greatest(now(), old.due_date) else now() end
  where r.task_id = new.id;

  if forward then
    update public.notifications n set read_at = now()
    where n.user_id = new.user_id and n.task_id = new.id and n.read_at is null and n.kind in ('reminder', 'due_soon', 'overdue');
    if found then
      begin
        perform realtime.send(jsonb_build_object('read', true), 'notification', 'tasks:' || new.user_id::text, true);
      exception when others then
        null; -- Realtime isn't there: the app loads them again when you come back to it
      end;
    end if;
    delete from public.tasks t where t.id in (
      select x.id from public.tasks x
      where x.user_id = new.user_id and x.team_id is null and x.status = 'done' and x.repeat is null
        and x.id <> new.id and left(x.id::text, 24) = left(new.id::text, 24)
      order by x.completed_at desc, x.id desc offset 60
    );
  end if;
  return null;
exception when others then
  raise warning 'tasks_next_turn: %', sqlerrm; -- (its reminders stay as they were; the tick itself counts)
  return null;
end;
$$;

drop trigger if exists tasks_next_turn on public.tasks;
create trigger tasks_next_turn
  after update of repeat on public.tasks
  for each row execute function public.tasks_next_turn();

revoke execute on function public.repeat_day(jsonb, timestamptz), public.repeats_daily(jsonb, timestamptz),
  public.tasks_next_turn() from public, anon, authenticated;
revoke execute on function public.task_repeat_ok(jsonb) from public, anon;
grant execute on function public.task_repeat_ok(jsonb) to authenticated; -- (the check on the table runs as whoever saves)

-- ───────────────────────────────────────────── Chat extras (Team mode, step 8) ─────
-- In task chats and personal chats alike (asked for by the user, 22 Dec 2026):
--   • "Seen": your messages get ✓ once they're sent and a blue ✓✓ once the other person has read them (had the chat
--     open on their screen after it came: seen_at in task_chat_reads and dm_reads). task_chat() and dm_messages() say
--     so with each of your messages, and read_task_chat() / read_dm() tell you live ('chat_seen'). Settings → Privacy
--     can switch it off (chat_settings): then nobody sees when you've read something, and you don't see it for them.
--   • "typing…": while someone writes, the other person sees three dots under the messages. Nothing is saved: the
--     functions below only pass it on ('chat_typing'), and the dots go by themselves after a few seconds.
--   • Reactions: 👍 ❤️ 😂 😮 😢 🙏 under a message, any of them (one of each a person). Live: 'chat_reaction', with the
--     message's reactions as they are now.
--   • Editing: your own typed messages, for 15 minutes after you sent them; "edited" shows by the time. Live:
--     'chat_edited'. A notification that showed the old text shows the new one.
-- The tables and columns are up with the chat tables (task_message_reactions, dm_message_reactions, chat_settings,
-- edited_at, seen_at), so the chat functions there can use them.

-- Settings → Privacy: whether you show when you've read messages ("Seen").
create or replace function public.chat_privacy()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.shows_seen((select auth.uid()));
$$;

-- Saves it. Returns what was saved.
create or replace function public.set_chat_privacy(show_seen boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  saved boolean := coalesce(set_chat_privacy.show_seen, true);
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  insert into public.chat_settings as s (user_id, show_seen) values (me, saved)
  on conflict (user_id) do update set show_seen = excluded.show_seen, updated_at = now();
  return saved;
end;
$$;

-- "typing…" in a task's chat: tells the other person (the owner, or the member doing it) that you're writing (typing
-- false: you stopped, e.g. you emptied the box). Nothing is saved. Not your chat, or nobody there: nothing happens.
create or replace function public.task_chat_typing(task uuid, typing boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_role text := public.task_chat_role(task);
  t record;
  person uuid;
begin
  if my_role is null then
    return;
  end if;
  select tk.user_id, tk.assignee_id, tk.team_id into t from public.tasks tk where tk.id = task;
  person := case when my_role = 'owner' then t.assignee_id else t.user_id end;
  if person is null or person = me
     or not exists (select 1 from public.team_members m where m.team_id = t.team_id and m.user_id = person) then
    return;
  end if;
  begin
    perform realtime.send(jsonb_build_object('task_id', task, 'user_id', me, 'typing', coalesce(typing, true)),
                          'chat_typing', 'tasks:' || person::text, true);
  exception when others then
    null; -- Realtime isn't there: no dots, nothing else changes
  end;
end;
$$;

-- "typing…" in a personal chat, the same way (only while you're in a team together).
create or replace function public.dm_typing(chat uuid, typing boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  other uuid;
begin
  if not public.dm_is_mine(chat) then
    return;
  end if;
  other := public.dm_other(chat);
  if other is null or not public.shares_team_with(other) then
    return;
  end if;
  begin
    perform realtime.send(jsonb_build_object('chat_id', chat, 'user_id', me, 'typing', coalesce(typing, true)),
                          'chat_typing', 'tasks:' || other::text, true);
  exception when others then
    null;
  end;
end;
$$;

-- Who hears about a change to a task chat message, live: the owner, the member whose conversation it's in, and the
-- person doing the task now if they can read that conversation.
create or replace function public.task_message_audience(message uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p) filter (where p is not null), '{}')
  from public.task_messages m
  join public.tasks t on t.id = m.task_id
  cross join lateral unnest(array[
    t.user_id, m.member_id,
    case when public.task_chat_is_open_to(m.task_id, t.assignee_id, m.member_id) then t.assignee_id end
  ]) as p
  where m.id = message;
$$;

-- Deletes messages in one task's chat (asked by the user 26 Dec 2026): just for you (anyone's), or for everyone (only
-- your own typed ones; a file goes with remove_task_file, and its line with it). All of them, or none if one can't be.
-- For everyone, the others' "new messages" are counted again without them (none left: that notification goes), and
-- one they've read that showed the text doesn't any more. Whoever is told hears it live ('task_message_deleted';
-- just_me: only you stopped seeing them).
drop function if exists public.delete_task_messages(uuid[], boolean);
create function public.delete_task_messages(messages uuid[], for_everyone boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  m public.task_messages;
  task uuid;
  my_role text;
  gone uuid[] := '{}';
  told uuid[] := '{}';
  person uuid;
  their_read timestamptz;
  left_count int;
  newest text;
  newest_from uuid;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if coalesce(cardinality(messages), 0) > 500 then
    raise exception 'That’s a lot at once. Pick 500 messages or fewer.';
  end if;
  for m in select * from public.task_messages x where x.id = any (messages) for update loop
    if task is null then
      task := m.task_id;
      my_role := public.task_chat_role(task);
    elsif task <> m.task_id then
      raise exception 'Pick messages from one chat.';
    end if;
    if my_role is null or (my_role <> 'owner' and not public.task_chat_is_open_to(task, me, m.member_id)) then
      raise exception 'This message isn’t in a chat of yours any more.';
    end if;
    if not coalesce(for_everyone, false) then
      insert into public.task_message_hides (message_id, user_id) values (m.id, me) on conflict do nothing;
      gone := gone || m.id;
      continue;
    end if;
    if m.sender_id is distinct from me then
      raise exception 'Only the person who sent a message can delete it for everyone.';
    end if;
    if m.kind = 'file' then
      raise exception 'Delete the file itself: its message goes with it.';
    end if;
    continue when m.deleted_at is not null; -- deleted already
    told := array(select distinct p from unnest(told || public.task_message_audience(m.id)) as p);
    update public.task_messages x set deleted_at = now(), body = '' where x.id = m.id;
    delete from public.task_message_reactions r where r.message_id = m.id;
    update public.notifications n set body = null
    where n.task_id = task and n.kind = 'chat' and n.actor_id = me and n.read_at is not null and n.body = left(m.body, 160);
    gone := gone || m.id;
  end loop;
  if cardinality(gone) = 0 then
    return; -- gone already
  end if;

  if not coalesce(for_everyone, false) then
    begin
      perform realtime.send(jsonb_build_object('task_id', task, 'ids', to_jsonb(gone), 'just_me', true),
                            'task_message_deleted', 'tasks:' || me::text, true);
    exception when others then
      null; -- Realtime isn't there: your other devices see it when they load the chat again
    end;
    return;
  end if;

  foreach person in array told loop
    if person <> me then
      their_read := greatest(
        coalesce((select r.last_read_at from public.task_chat_reads r where r.task_id = task and r.user_id = person), '-infinity'),
        coalesce((select max(n.read_at) from public.notifications n
                  where n.user_id = person and n.kind = 'chat' and n.task_id = task), '-infinity'));
      -- What's still new for them: the same messages task_messages_notify() told them about.
      select count(*)::int,
             (array_agg(case when x.kind = 'file' then '📎 ' || x.body else x.body end order by x.created_at desc, x.id desc))[1],
             (array_agg(x.sender_id order by x.created_at desc, x.id desc))[1]
      into left_count, newest, newest_from
      from public.task_messages x
      join public.tasks t on t.id = x.task_id
      where x.task_id = task and x.sender_id is distinct from person and x.deleted_at is null and x.created_at > their_read
        and (x.kind <> 'file' or x.file_id is not null)
        and (t.user_id = person or x.member_id = person);
      if left_count = 0 then
        delete from public.notifications n
        where n.user_id = person and n.kind = 'chat' and n.task_id = task and n.read_at is null;
      else
        update public.notifications n
        set times = left_count, body = left(newest, 160), actor_id = newest_from,
            actor_name = coalesce((select p.name from public.profiles p where p.id = newest_from), n.actor_name)
        where n.user_id = person and n.kind = 'chat' and n.task_id = task and n.read_at is null;
      end if;
    end if;
    begin
      perform realtime.send(jsonb_build_object('task_id', task, 'ids', to_jsonb(gone)),
                            'task_message_deleted', 'tasks:' || person::text, true);
      if person <> me then
        perform realtime.send(jsonb_build_object('kind', 'chat'), 'notification', 'tasks:' || person::text, true);
      end if;
    exception when others then
      null; -- Realtime isn't there: they see it when they load the chat again
    end;
  end loop;
end;
$$;
revoke execute on function public.delete_task_messages(uuid[], boolean) from public, anon;
grant execute on function public.delete_task_messages(uuid[], boolean) to authenticated;

-- Adds one of your reactions to a task chat message you can read (adding false: takes it off). Returns the
-- message's reactions now (null: none).
drop function if exists public.react_to_task_message(uuid, text, boolean);
create function public.react_to_task_message(message uuid, reaction text, adding boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  m public.task_messages;
  my_role text;
  now_on jsonb;
  person uuid;
begin
  select * into m from public.task_messages x where x.id = message;
  if found then
    my_role := public.task_chat_role(m.task_id);
  end if;
  if my_role is null or (my_role <> 'owner' and not public.task_chat_is_open_to(m.task_id, me, m.member_id)) then
    raise exception 'This message isn’t in a chat of yours any more.';
  end if;
  if m.deleted_at is not null then
    raise exception 'This message was deleted.';
  end if;
  if not coalesce(public.chat_reaction_ok(reaction), false) then
    raise exception 'Pick one of the reactions.';
  end if;
  if coalesce(adding, true) then
    -- A brake on runaway pressing: 60 a minute is plenty for a person.
    if (select count(*) from public.task_message_reactions r
        where r.user_id = me and r.created_at > now() - interval '1 minute') >= 60 then
      raise exception 'That’s a lot of reactions in one minute. Wait a moment, then try again.';
    end if;
    insert into public.task_message_reactions (message_id, user_id, emoji) values (message, me, reaction)
    on conflict do nothing;
  else
    delete from public.task_message_reactions r where r.message_id = message and r.user_id = me and r.emoji = reaction;
  end if;
  now_on := public.task_message_reactions_of(message);
  foreach person in array public.task_message_audience(message) loop
    begin
      perform realtime.send(jsonb_build_object('task_id', m.task_id, 'id', message, 'reactions', coalesce(now_on, '[]'::jsonb)),
                            'chat_reaction', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: they see it when they open the chat again
    end;
  end loop;
  return now_on;
end;
$$;

-- The same in a personal chat (only while you're in a team together, and not on a deleted message).
drop function if exists public.react_to_dm_message(uuid, text, boolean);
create function public.react_to_dm_message(message uuid, reaction text, adding boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  m public.dm_messages;
  now_on jsonb;
  person uuid;
begin
  select * into m from public.dm_messages x where x.id = message;
  if not found or not public.dm_is_mine(m.chat_id) or not public.dm_shown(m.id, m.chat_id, m.created_at) then
    raise exception 'This message isn’t in a chat of yours any more.';
  end if;
  if m.deleted_at is not null then
    raise exception 'This message was deleted.';
  end if;
  perform public.dm_check_write(m.chat_id);
  if not coalesce(public.chat_reaction_ok(reaction), false) then
    raise exception 'Pick one of the reactions.';
  end if;
  if coalesce(adding, true) then
    if (select count(*) from public.dm_message_reactions r
        where r.user_id = me and r.created_at > now() - interval '1 minute') >= 60 then
      raise exception 'That’s a lot of reactions in one minute. Wait a moment, then try again.';
    end if;
    insert into public.dm_message_reactions (message_id, user_id, emoji) values (message, me, reaction)
    on conflict do nothing;
  else
    delete from public.dm_message_reactions r where r.message_id = message and r.user_id = me and r.emoji = reaction;
  end if;
  now_on := public.dm_message_reactions_of(message);
  for person in
    select p from public.dm_chats c cross join lateral unnest(array[c.user_a, c.user_b]) as p
    where c.id = m.chat_id and p is not null
  loop
    begin
      perform realtime.send(jsonb_build_object('chat_id', m.chat_id, 'id', message, 'reactions', coalesce(now_on, '[]'::jsonb)),
                            'chat_reaction', 'tasks:' || person::text, true);
    exception when others then
      null;
    end;
  end loop;
  return now_on;
end;
$$;

-- Stops with the reason when a message can't be changed to `new_text`: it isn't yours, it's a file, it's too late
-- (15 minutes after sending it, and half a minute more for a slow connection), or the text is empty or too long.
create or replace function public.check_chat_edit(sender uuid, kind text, sent_at timestamptz, new_text text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if sender is distinct from (select auth.uid()) then
    raise exception 'You can only change your own messages.';
  end if;
  if kind is distinct from 'text' then
    raise exception 'A file can’t be changed.';
  end if;
  if sent_at < now() - interval '15 minutes 30 seconds' then
    raise exception 'A message can only be changed for 15 minutes after it’s sent.';
  end if;
  if new_text = '' then
    raise exception 'Write something first.';
  end if;
  if char_length(new_text) > 2000 then
    raise exception 'That message is too long. Keep it under 2,000 characters.';
  end if;
end;
$$;

-- Changes one of your typed messages in a task's chat, for 15 minutes after you sent it. Returns it as saved
-- (spaces at the start and end trimmed; edited_at: when). The same text again changes nothing.
drop function if exists public.edit_task_message(uuid, text);
create function public.edit_task_message(message uuid, new_text text)
returns table (id uuid, body text, edited_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  m public.task_messages;
  clean text := regexp_replace(coalesce(new_text, ''), '^\s+|\s+$', '', 'g');
  changed_at timestamptz := now();
  told uuid[];
  person uuid;
begin
  select * into m from public.task_messages x where x.id = message;
  if not found or public.task_chat_role(m.task_id) is null then
    raise exception 'This message isn’t in a chat of yours any more.';
  end if;
  if m.deleted_at is not null then
    raise exception 'This message was deleted.';
  end if;
  perform public.check_chat_edit(m.sender_id, m.kind, m.created_at, clean);
  if clean = m.body then
    return query select m.id, m.body, m.edited_at;
    return;
  end if;
  update public.task_messages x set body = clean, edited_at = changed_at where x.id = message;
  -- A notification that showed the old text (yours, on this task) shows the new one.
  with changed as (
    update public.notifications n set body = left(clean, 160)
    where n.task_id = m.task_id and n.kind = 'chat' and n.actor_id = me and n.body = left(m.body, 160)
    returning n.user_id
  )
  select coalesce(array_agg(distinct c.user_id), '{}') into told from changed c;
  foreach person in array public.task_message_audience(message) loop
    begin
      perform realtime.send(jsonb_build_object('task_id', m.task_id, 'id', message, 'body', clean, 'edited_at', changed_at),
                            'chat_edited', 'tasks:' || person::text, true);
    exception when others then
      null; -- Realtime isn't there: they see it when they open the chat again
    end;
  end loop;
  foreach person in array told loop
    begin
      perform realtime.send(jsonb_build_object('changed', true), 'notification', 'tasks:' || person::text, true);
    exception when others then
      null;
    end;
  end loop;
  return query select m.id, clean, changed_at;
end;
$$;

-- The same in a personal chat (only while you're in a team together, and not a deleted message).
drop function if exists public.edit_dm_message(uuid, text);
create function public.edit_dm_message(message uuid, new_text text)
returns table (id uuid, body text, edited_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  m public.dm_messages;
  clean text := regexp_replace(coalesce(new_text, ''), '^\s+|\s+$', '', 'g');
  changed_at timestamptz := now();
  other uuid;
  bell_changed boolean;
  person uuid;
begin
  select * into m from public.dm_messages x where x.id = message;
  if not found or not public.dm_is_mine(m.chat_id) or not public.dm_shown(m.id, m.chat_id, m.created_at) then
    raise exception 'This message isn’t in a chat of yours any more.';
  end if;
  if m.deleted_at is not null then
    raise exception 'This message was deleted.';
  end if;
  perform public.check_chat_edit(m.sender_id, m.kind, m.created_at, clean);
  perform public.dm_check_write(m.chat_id);
  if clean = m.body then
    return query select m.id, m.body, m.edited_at;
    return;
  end if;
  update public.dm_messages x set body = clean, edited_at = changed_at where x.id = message;
  other := public.dm_other(m.chat_id);
  update public.notifications n set body = left(clean, 160)
  where n.user_id = other and n.kind = 'dm' and n.dm_chat_id = m.chat_id and n.body = left(m.body, 160);
  bell_changed := found;
  foreach person in array array[me, other] loop
    continue when person is null;
    begin
      perform realtime.send(jsonb_build_object('chat_id', m.chat_id, 'id', message, 'body', clean, 'edited_at', changed_at),
                            'chat_edited', 'tasks:' || person::text, true);
      perform realtime.send(jsonb_build_object('chat', m.chat_id), 'dm_changed', 'tasks:' || person::text, true);
      if person = other and bell_changed then
        perform realtime.send(jsonb_build_object('changed', true), 'notification', 'tasks:' || person::text, true);
      end if;
    exception when others then
      null; -- Realtime isn't there: they see it when they open the chat again
    end;
  end loop;
  return query select m.id, clean, changed_at;
end;
$$;

revoke execute on function public.task_message_audience(uuid), public.check_chat_edit(uuid, text, timestamptz, text)
  from public, anon, authenticated;
revoke execute on function public.chat_privacy(), public.set_chat_privacy(boolean),
  public.task_chat_typing(uuid, boolean), public.dm_typing(uuid, boolean),
  public.react_to_task_message(uuid, text, boolean), public.react_to_dm_message(uuid, text, boolean),
  public.edit_task_message(uuid, text), public.edit_dm_message(uuid, text)
  from public, anon;
grant execute on function public.chat_privacy(), public.set_chat_privacy(boolean),
  public.task_chat_typing(uuid, boolean), public.dm_typing(uuid, boolean),
  public.react_to_task_message(uuid, text, boolean), public.react_to_dm_message(uuid, text, boolean),
  public.edit_task_message(uuid, text), public.edit_dm_message(uuid, text)
  to authenticated;

-- ───────────────────────────────────────────── Pop-ups with the app closed (web push) ─────
-- What the bell tells you can also pop up on your phone or computer, also while Your Tasky is closed. Each device
-- turns it on for itself (Settings → Notifications → "Pop-ups on this device"): the browser gives it an address at
-- its push service (Google's for Chrome and Android, Apple's for Safari and iPhones, Mozilla's for Firefox,
-- Microsoft's for Edge) and two keys, and the app saves them here as one of your devices (push_devices).
-- When a notification is written for you (or one that adds up, like "3 new messages", comes back to the top), the
-- database asks the sender to pop it up on your devices: a small function on Vercel (api/push.ts), which signs it
-- with the app's key, encrypts it so only that browser can read it, and hands it to the push service. pg_net makes
-- that call once the change is saved, without waiting for the answer. The device writes the words itself
-- (public/sw.js), so dates are in its own time zone.
-- The reminders the bell makes by itself (due soon, overdue, your own reminders) are made every minute by a pg_cron
-- job for the people with pop-ups on, so they pop up on time with the app closed too.
-- The sender's address and its password (secret) are set once, in the SQL Editor (set_push_sender; see README.md):
-- they're never in this file, which anyone can read. Until then (or without pg_net) nothing is sent, and the rest of
-- the app works as before. The app never reads these tables directly, only through the functions below.

-- pg_net (to call the sender) and pg_cron (the every-minute job) come with Supabase, switched off at first.
do $$
begin
  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then
    begin
      create extension if not exists pg_net;
    exception when others then
      raise notice 'pg_net isn’t there (%): pop-ups can’t go out. Turn it on in Database → Extensions.', sqlerrm;
    end;
  end;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron isn’t there (%): reminders pop up only while the app is open. Turn it on in Database → Extensions.', sqlerrm;
  end;
end;
$$;

create table if not exists public.push_devices (
  endpoint   text primary key, -- the device's address at its push service
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null,    -- its public key, to encrypt for it…
  auth       text not null,    -- …and its secret
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), -- saved again each time the app opens there
  tested_at  timestamptz       -- the last "Send a test"
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);

-- The sender: one line, set with set_push_sender() below.
create table if not exists public.push_sender (
  id         int primary key default 1 check (id = 1),
  url        text not null, -- https://<the live site>/api/push
  secret     text not null, -- the same as PUSH_SECRET on Vercel
  updated_at timestamptz not null default now()
);

alter table public.push_devices enable row level security;
alter table public.push_sender enable row level security;
revoke all on public.push_devices, public.push_sender from anon, authenticated;

-- Sets the sender (or changes it): its address, and its secret. Only from the SQL Editor (the app can't call it):
--   select public.set_push_sender('https://your-tasky.vercel.app/api/push', '<the PUSH_SECRET you put on Vercel>');
create or replace function public.set_push_sender(sender_url text, sender_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if sender_url is null or sender_url !~ '^https://[^/]+/' then
    raise exception 'The sender’s address starts with https:// (for example https://your-tasky.vercel.app/api/push).';
  end if;
  if sender_secret is null or length(sender_secret) < 32 then
    raise exception 'The secret must be at least 32 characters long (the same as PUSH_SECRET on Vercel).';
  end if;
  insert into public.push_sender as s (id, url, secret) values (1, sender_url, sender_secret)
  on conflict (id) do update set url = excluded.url, secret = excluded.secret, updated_at = now();
end;
$$;

-- The push services a device's address may be at (the sender only takes these too).
create or replace function public.push_service_ok(device text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(length(device) <= 1000
    and device ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/',
    false);
$$;

-- Whether pop-ups can go out: the sender is set, and pg_net is there to call it.
create or replace function public.push_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.push_sender)
     and exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'net' and p.proname = 'http_post');
$$;

-- Asks the sender to pop `payload` up on `person`'s devices (or only on `device`). Returns whether it asked: not if
-- pop-ups aren't set up, or they have no device. topic: at the push service, a newer pop-up with the same topic
-- takes the place of one the device hasn't got yet (one that adds up: only the newest arrives).
create or replace function public.push_post(person uuid, payload jsonb, topic text default null,
                                            urgency text default 'normal', device text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  sender record;
  devices jsonb;
begin
  if not public.push_ready() then
    return false;
  end if;
  select jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth)
                   order by d.updated_at desc)
  into devices
  from public.push_devices d
  where d.user_id = person and (device is null or d.endpoint = device);
  if devices is null then
    return false;
  end if;
  select s.url, s.secret into sender from public.push_sender s where s.id = 1;
  perform net.http_post(
    url := sender.url,
    body := jsonb_build_object('to', devices, 'payload', payload, 'topic', topic, 'urgency', urgency, 'ttl', 86400),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || sender.secret),
    timeout_milliseconds := 10000
  );
  return true;
end;
$$;

-- What a notification's pop-up is about. The device writes the words (public/sw.js): the same as the bell's.
-- due: the task's due date (a reminder's pop-up says when it's due).
create or replace function public.push_payload(n public.notifications)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', n.id, 'kind', n.kind, 'actor', n.actor_name, 'task', left(n.task_title, 200), 'team', n.team_name,
    'body', n.body, 'times', n.times, 'at', n.remind_for,
    'due', (select t.due_date from public.tasks t where t.id = n.task_id)
  );
$$;

-- Pops a notification up: a new one, or one that adds up coming back to the top, unread ("3 new messages", a
-- repeating reminder). Not one that's read or cleared, nor "due soon" on a task that changed in the last 10
-- minutes (it was just made, given or moved: you know it's due). A pop-up that can't go out never stops the
-- notification, nor what made it (a message, a task…).
create or replace function public.notifications_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.read_at is not null or new.cleared_at is not null then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.created_at <= old.created_at then
    return null; -- read, cleared, renamed…: nothing new to tell
  end if;
  if not exists (select 1 from public.push_devices d where d.user_id = new.user_id) then
    return null; -- no device with pop-ups on
  end if;
  if new.kind = 'due_soon' and exists (
    select 1 from public.tasks t where t.id = new.task_id and t.updated_at > now() - interval '10 minutes'
  ) then
    return null;
  end if;
  perform public.push_post(
    new.user_id, public.push_payload(new), replace(new.id::text, '-', ''),
    case when new.kind in ('chat', 'dm', 'reminder', 'due_soon', 'overdue', 'task_given', 'task_submitted', 'task_sent_back')
         then 'high' else 'normal' end);
  return null;
exception when others then
  raise warning 'Pop-up not sent: %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push
  after insert or update on public.notifications
  for each row execute function public.notifications_push();

-- "Pop-ups on this device" turned on (and again each time the app opens there, in case its address changed): saves
-- the device as one of yours. One that was someone else's (they logged out without turning it off, then you logged
-- in) becomes yours. Up to 10 devices each: one more, and the one saved longest ago goes. Returns whether pop-ups can
-- go out yet (false: the sender isn't set up).
create or replace function public.save_push_device(device text, key_p256dh text, key_auth text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if not public.push_service_ok(device) then
    raise exception 'This browser’s push service isn’t one Your Tasky knows.';
  end if;
  if coalesce(key_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}=*$' or coalesce(key_auth, '') !~ '^[A-Za-z0-9_-]{16,44}=*$' then
    raise exception 'This browser’s keys don’t look right. Try turning pop-ups on again.';
  end if;
  insert into public.push_devices as d (endpoint, user_id, p256dh, auth)
  values (device, me, key_p256dh, key_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now();
  delete from public.push_devices d
  where d.user_id = me and d.endpoint in (
    select x.endpoint from public.push_devices x where x.user_id = me
    order by x.updated_at desc, x.created_at desc
    offset 10
  );
  return public.push_ready();
end;
$$;

-- "Pop-ups on this device" turned off, or logging out there: the device is forgotten (only one of yours).
create or replace function public.remove_push_device(device text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  delete from public.push_devices d where d.endpoint = device and d.user_id = me;
end;
$$;

-- "Log out everywhere": none of your devices gets pop-ups any more (a lost phone neither). Returns how many went.
create or replace function public.remove_all_push_devices()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  gone int;
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  delete from public.push_devices d where d.user_id = me;
  get diagnostics gone = row_count;
  return gone;
end;
$$;

-- "Send a test" in Settings: a pop-up on this device only (it shows even while the app is open), every 10 seconds at
-- most. Says what isn't set up yet, if something isn't.
create or replace function public.test_push_device(device text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.';
  end if;
  if not exists (select 1 from public.push_sender) then
    raise exception 'Pop-ups aren’t set up yet: the sender is missing in the database (see “Pop-ups with the app closed” in README.md).';
  end if;
  if not public.push_ready() then
    raise exception 'Pop-ups aren’t set up yet: pg_net is off in Supabase (Database → Extensions).';
  end if;
  update public.push_devices d set tested_at = now()
  where d.endpoint = device and d.user_id = me and (d.tested_at is null or d.tested_at < now() - interval '10 seconds');
  if not found then
    if exists (select 1 from public.push_devices d where d.endpoint = device and d.user_id = me) then
      raise exception 'Wait a few seconds before sending another test.';
    end if;
    raise exception 'Pop-ups aren’t on for this device any more. Turn them on again.';
  end if;
  perform public.push_post(me, jsonb_build_object('kind', 'test'), null, 'high', device);
end;
$$;

-- The sender: these devices' addresses are gone at their push service (the browser dropped them, or its data was
-- cleared): forget them. Needs the sender's secret, so nobody else can.
create or replace function public.push_gone(sender_secret text, devices text[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone int;
begin
  if sender_secret is null or not exists (select 1 from public.push_sender s where s.secret = sender_secret) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  delete from public.push_devices d where d.endpoint = any (devices);
  get diagnostics gone = row_count;
  return gone;
end;
$$;

-- Every minute (the job below): the reminders that are due, for everyone with pop-ups on, so they pop up on time.
-- (For everyone else they're made when the app opens, as before.) Returns how many people it made them for.
create or replace function public.make_due_notifications_now()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid;
  people int := 0;
begin
  for person in select distinct d.user_id from public.push_devices d loop
    begin
      perform public.make_due_notifications(person);
      people := people + 1;
    exception when others then
      raise warning 'Reminders for % weren’t made: %', person, sqlerrm;
    end;
  end loop;
  return people;
end;
$$;

revoke execute on function public.set_push_sender(text, text), public.push_service_ok(text), public.push_ready(),
  public.push_post(uuid, jsonb, text, text, text), public.push_payload(public.notifications),
  public.notifications_push(), public.make_due_notifications_now()
  from public, anon, authenticated;
revoke execute on function public.save_push_device(text, text, text), public.remove_push_device(text),
  public.remove_all_push_devices(), public.test_push_device(text) from public, anon;
grant execute on function public.save_push_device(text, text, text), public.remove_push_device(text),
  public.remove_all_push_devices(), public.test_push_device(text) to authenticated;
revoke execute on function public.push_gone(text, text[]) from public;
grant execute on function public.push_gone(text, text[]) to anon, authenticated;

-- The job: every minute, the reminders that are due (above); once a day, pg_cron's own log of the runs is trimmed to
-- the last 3 days. Running this file again changes nothing (a job with the same name is replaced).
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron isn’t on, so reminders pop up only while the app is open. Turn it on in Database → Extensions, then run this file again.';
    return;
  end if;
  perform cron.schedule('your-tasky-due-notifications', '* * * * *', 'select public.make_due_notifications_now()');
  perform cron.schedule('your-tasky-tidy-cron-log', '17 3 * * *',
                        $job$delete from cron.job_run_details where end_time < now() - interval '3 days'$job$);
exception when others then
  raise notice 'The every-minute job couldn’t be set up: %', sqlerrm;
end;
$$;

-- ───────────────────────────────────────────── When the app breaks ─────
-- Asked by the user 26 Dec 2026. When a mistake in the code stops the app for someone, they see "Something went wrong"
-- with a Reload button, and the app sends a short note here (src/services/appErrors.ts): what broke, the page, the
-- browser. Never what people wrote. The same problem again only adds to its count. Whoever runs the app gets a line in
-- the bell. More about it is in this table (Table Editor → app_errors); it's deleted 30 days after it last happened.
-- Say once, in the SQL Editor, which account that is (its email in Your Tasky):
--   select public.set_app_owner('you@example.com');
create table if not exists public.app_errors (
  id         uuid primary key default gen_random_uuid(),
  key        text not null unique, -- the same problem on the same page
  what       text not null,
  page       text not null,
  browser    text not null, -- the last one it happened in
  code_lines text not null default '',
  times      int not null default 1,
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  told_at    timestamptz -- when it last came to the bell
);
create table if not exists public.app_owner (
  id      int primary key default 1 check (id = 1),
  user_id uuid not null references auth.users (id) on delete cascade
);
alter table public.app_errors enable row level security;
alter table public.app_owner enable row level security;
revoke all on public.app_errors, public.app_owner from anon, authenticated;
-- A problem's line in the bell goes with it.
alter table public.notifications add column if not exists app_error_id uuid references public.app_errors (id) on delete cascade;
create index if not exists notifications_app_error_idx on public.notifications (app_error_id) where app_error_id is not null;

create or replace function public.set_app_owner(account_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid;
begin
  select u.id into person from auth.users u where lower(u.email) = lower(btrim(account_email));
  if person is null then
    raise exception 'No account in Your Tasky has that email.';
  end if;
  insert into public.app_owner as o (id, user_id) values (1, person) on conflict (id) do update set user_id = excluded.user_id;
  return 'Done: notes about the app breaking go to this account’s bell.';
end;
$$;
revoke execute on function public.set_app_owner(text) from public, anon, authenticated; -- only from the SQL Editor

-- From the app, logged in or not (the log-in page can break too), so with brakes: short texts, and at most 30 new
-- problems an hour. A problem comes to the bell at most once an hour; in between, its count goes up.
create or replace function public.report_app_error(what text, page text, browser text, code_lines text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  w text := left(btrim(coalesce(report_app_error.what, '')), 300);
  p text := left(btrim(coalesce(report_app_error.page, '')), 100);
  b text := left(btrim(coalesce(report_app_error.browser, '')), 60);
  k text;
  err public.app_errors;
  boss uuid;
begin
  if w = '' then
    return;
  end if;
  k := md5(w || ' @ ' || p);
  delete from public.app_errors e where e.last_at < now() - interval '30 days';
  update public.app_errors e set times = e.times + 1, last_at = now(), browser = b where e.key = k returning e.* into err;
  if not found then
    if (select count(*) from public.app_errors e where e.first_at > now() - interval '1 hour') >= 30 then
      return;
    end if;
    insert into public.app_errors as e (key, what, page, browser, code_lines)
    values (k, w, p, b, left(coalesce(report_app_error.code_lines, ''), 1500))
    on conflict (key) do update set times = e.times + 1, last_at = now()
    returning e.* into err;
  end if;

  select o.user_id into boss from public.app_owner o;
  if boss is null then
    return;
  end if;
  update public.notifications n set times = n.times + 1
  where n.app_error_id = err.id and n.user_id = boss and n.read_at is null;
  if found or err.told_at > now() - interval '1 hour' then
    return;
  end if;
  -- (team_name is what the bell shows after the time: here, the page and the browser.)
  insert into public.notifications (user_id, kind, team_name, body, app_error_id)
  values (boss, 'app_error', err.page || ' · ' || err.browser, left(err.what, 160), err.id);
  update public.app_errors e set told_at = now() where e.id = err.id;
  begin
    perform realtime.send(jsonb_build_object('kind', 'app_error'), 'notification', 'tasks:' || boss::text, true);
  exception when others then
    null; -- Realtime isn't there: the bell shows it when the app loads it again
  end;
end;
$$;
revoke execute on function public.report_app_error(text, text, text, text) from public;
grant execute on function public.report_app_error(text, text, text, text) to anon, authenticated;

-- Every day: the ones older than 30 days go, also when nothing new is reported.
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('your-tasky-tidy-app-errors', '23 3 * * *',
                          $job$delete from public.app_errors where last_at < now() - interval '30 days'$job$);
  end if;
exception when others then
  raise notice 'The daily clean-up of app errors couldn’t be set up: %', sqlerrm;
end;
$$;

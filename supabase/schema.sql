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

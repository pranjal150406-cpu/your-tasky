// Team mode: teams, members and invite links, in Supabase (see the Teams part of supabase/schema.sql).
// Team mode needs cloud accounts, so with no Supabase keys `teamService` is null.
// The database checks every rule (only the owner sees the link, removes people…);
// the app only shows or hides the buttons.
import type { InvitePreview, Team, TeamInvite, TeamMember, TeamRole } from '../types';
import { signOutDeletedAccount } from './auth';
import { supabase } from './supabase';

type Client = NonNullable<typeof supabase>;

/** The longest team name (the database allows the same). */
export const TEAM_NAME_MAX = 60;
/** The most people a team can have (the database checks the same). */
export const TEAM_PEOPLE_MAX = 50;

/** The address friends open to join: https://your-tasky.vercel.app/join/k7m2qx9d4p */
export function inviteUrl(code: string): string {
  return `${window.location.origin}/join/${code}`;
}

/** Turns a Supabase error into a message for people. Also used by services/teamTasks.ts. */
export function fail(error: { message: string; code?: string }, client: Client): never {
  // P0001: one of our own messages from schema.sql ("This invite link is switched off…"), already in plain words.
  if (error.code === 'P0001') throw new Error(error.message);
  // The function or table isn't there: schema.sql hasn't been run since Team mode step 2.
  if (error.code === 'PGRST202' || error.code === 'PGRST205' || error.code === '42883' || error.code === '42P01') {
    throw new Error('Team mode isn’t set up in the database yet. Run supabase/schema.sql in Supabase’s SQL Editor.');
  }
  // The account was deleted while still logged in here.
  if (error.code === '23503') {
    void signOutDeletedAccount(client);
    throw new Error('This account no longer exists, so you’ve been logged out.');
  }
  if (/fetch/i.test(error.message)) {
    throw new Error('Can’t reach the server. Check your internet connection and try again.');
  }
  throw new Error(`Something went wrong: ${error.message}`);
}

interface TeamRow {
  id: string;
  name: string;
  owner_id: string;
  owner_name: string;
  role: TeamRole;
  member_count: number;
  created_at: string;
}

interface MemberRow {
  user_id: string;
  name: string;
  role: TeamRole;
  joined_at: string;
}

interface PreviewRow {
  team_id: string | null;
  team_name: string | null;
  owner_name: string | null;
  member_count: number | null;
  enabled: boolean;
  joined: boolean;
}

function cloudTeams(client: Client) {
  return {
    /** The teams you're in (yours and friends'), oldest first. */
    async listMine(): Promise<Team[]> {
      const { data, error } = await client.rpc('my_teams');
      if (error) fail(error, client);
      return ((data ?? []) as TeamRow[]).map((r) => ({
        id: r.id,
        name: r.name,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        role: r.role,
        memberCount: r.member_count,
        createdAt: r.created_at,
      }));
    },

    /** Makes a team with you as its owner, and its invite link. Resolves to the new team's id. */
    async create(name: string): Promise<string> {
      const { data, error } = await client.rpc('create_team', { team_name: name.trim() });
      if (error) fail(error, client);
      return data as string;
    },

    async rename(teamId: string, name: string): Promise<void> {
      const { data, error } = await client.from('teams').update({ name: name.trim() }).eq('id', teamId).select('id');
      if (error) fail(error, client);
      // The security rules quietly skip teams you don't own, so nothing comes back.
      if (!data?.length) throw new Error('Only the team owner can rename the team.');
    },

    /** Deletes the team for everyone (owner only). */
    async remove(teamId: string): Promise<void> {
      const { data, error } = await client.from('teams').delete().eq('id', teamId).select('id');
      if (error) fail(error, client);
      if (!data?.length) throw new Error('Only the team owner can delete the team.');
    },

    /** Everyone in the team: the owner first, then in the order they joined. */
    async members(teamId: string): Promise<TeamMember[]> {
      const { data, error } = await client.rpc('team_member_list', { team: teamId });
      if (error) fail(error, client);
      return ((data ?? []) as MemberRow[]).map((r) => ({
        userId: r.user_id,
        name: r.name,
        role: r.role,
        joinedAt: r.joined_at,
      }));
    },

    /**
     * Owner only: makes a member the team's owner (with its invite link and every task given in it).
     * You stay in the team as a member.
     */
    async handOver(teamId: string, userId: string): Promise<void> {
      const { error } = await client.rpc('hand_over_team', { team: teamId, new_owner: userId });
      if (error?.code === 'PGRST202' || error?.code === '42883') {
        throw new Error('Handing over teams isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
      }
      if (error) fail(error, client);
    },

    /** The owner removes someone, or you leave (pass your own id). */
    async removeMember(teamId: string, userId: string): Promise<void> {
      const { data, error } = await client
        .from('team_members')
        .delete()
        .eq('team_id', teamId)
        .eq('user_id', userId)
        .select('user_id');
      if (error) fail(error, client);
      if (!data?.length) throw new Error('That person isn’t in the team any more.');
    },

    /** The team's invite link. Only its owner gets one (null for everyone else). */
    async invite(teamId: string): Promise<TeamInvite | null> {
      const { data, error } = await client.from('team_invites').select('code, enabled').eq('team_id', teamId);
      if (error) fail(error, client);
      return (data?.[0] as TeamInvite | undefined) ?? null;
    },

    /** Switches the invite link on or off (owner only). */
    async setInviteEnabled(teamId: string, enabled: boolean): Promise<void> {
      const { data, error } = await client.from('team_invites').update({ enabled }).eq('team_id', teamId).select('enabled');
      if (error) fail(error, client);
      if (!data?.length) throw new Error('Only the team owner can change the invite link.');
    },

    /** Replaces the invite link with a new one (switched on); the old one stops working. Resolves to the new code. */
    async newInvite(teamId: string): Promise<string> {
      const { data, error } = await client.rpc('new_team_invite', { team: teamId });
      if (error) fail(error, client);
      return data as string;
    },

    /** What the invite page shows. Works before logging in. Null when no team has this link. */
    async preview(code: string): Promise<InvitePreview | null> {
      const { data, error } = await client.rpc('invite_preview', { invite_code: code });
      if (error) fail(error, client);
      const row = (data as PreviewRow[] | null)?.[0];
      if (!row) return null;
      return {
        teamId: row.team_id,
        teamName: row.team_name,
        ownerName: row.owner_name,
        memberCount: row.member_count ?? 0,
        enabled: row.enabled,
        joined: row.joined,
      };
    },

    /** Joins the team behind an invite link. Resolves to the team's id (also if you were already in it). */
    async join(code: string): Promise<string> {
      const { data, error } = await client.rpc('join_team', { invite_code: code });
      if (error) fail(error, client);
      return data as string;
    },
  };
}

export type TeamService = ReturnType<typeof cloudTeams>;

export const teamService: TeamService | null = supabase ? cloudTeams(supabase) : null;

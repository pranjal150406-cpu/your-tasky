import { useCallback, useEffect, useRef, useState } from 'react';
import { UnreachableError, whyNotLoaded } from '../services/internet';
import { read, write } from '../services/storage';
import { teamService } from '../services/teams';
import type { Team, TeamInvite, TeamMember } from '../types';
import { useKept } from './useKept';
import { useSteady } from './useShapes';

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/**
 * How many teams you were in the last time the app was open here, and whether one is yours. Only that is kept on the
 * device: while your teams load, the left bar and the Overview have the right shape already, and nothing jumps.
 */
export interface TeamsBefore {
  n: number;
  owns: boolean;
}
const BEFORE_KEY = 'teamsBefore.';
const teamsBefore = (userId: string): TeamsBefore | null => read<TeamsBefore | null>(BEFORE_KEY + userId, null);

/**
 * The teams you're in. Loads when the app opens, in Personal mode too (in the background), because
 * being in a team is what makes the app tell your teammates you're online. Loads again whenever you
 * come back to the tab, so a team you were added to or removed from shows up.
 * `teams` is null until the first load finishes (one that got no answer doesn't count: "no teams" would be wrong). With no
 * internet it's the list kept on this device (`onlyKept`).
 */
export function useTeams(userId: string) {
  const [before] = useState(() => teamsBefore(userId));
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0); // only the newest load may update the list

  const reload = useCallback(async () => {
    if (!teamService) return;
    const id = ++latest.current;
    try {
      const list = await teamService.listMine();
      if (id !== latest.current) return;
      setTeams(list);
      setError('');
      write(BEFORE_KEY + userId, { n: list.length, owns: list.some((t) => t.role === 'owner') } satisfies TeamsBefore);
    } catch (err) {
      const why = await whyNotLoaded(err, 'Couldn’t load your teams.');
      if (id !== latest.current) return;
      setError(why);
      setTeams((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, [userId]);

  useEffect(() => {
    if (!teamService) return;
    void reload();
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  const { list, onlyKept } = useKept(userId, 'teams', teams);
  return { teams: list, onlyKept, before, error, setError, reload };
}

/** One team's people, plus its invite link when you're the owner. Refreshes when you come back to the tab. */
export function useTeamDetails(teamId: string, isOwner: boolean) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [invite, setInvite] = useState<TeamInvite | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!teamService) return;
    const id = ++latest.current;
    try {
      const [people, link] = await Promise.all([
        teamService.members(teamId),
        isOwner ? teamService.invite(teamId) : Promise.resolve(null),
      ]);
      if (id !== latest.current) return;
      setMembers(people);
      setInvite(link);
      setError('');
    } catch (err) {
      if (id !== latest.current) return;
      setError(message(err, 'Couldn’t load this team.'));
      setMembers((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, [teamId, isOwner]);

  useEffect(() => {
    void reload();
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  return { members: useSteady(members), setMembers, invite: useSteady(invite), setInvite, error, setError, reload };
}

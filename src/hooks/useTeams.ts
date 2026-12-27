import { useCallback, useEffect, useRef, useState } from 'react';
import { UnreachableError } from '../services/internet';
import { teamService } from '../services/teams';
import type { Team, TeamInvite, TeamMember } from '../types';

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/**
 * The teams you're in. Loads when the app opens, in Personal mode too (in the background), because
 * being in a team is what makes the app tell your teammates you're online. Loads again whenever you
 * come back to the tab, so a team you were added to or removed from shows up.
 * `teams` is null until the first load finishes (one that got no answer doesn't count: "no teams" would be wrong).
 */
export function useTeams() {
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
    } catch (err) {
      if (id !== latest.current) return;
      setError(message(err, 'Couldn’t load your teams.'));
      setTeams((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, []);

  useEffect(() => {
    if (!teamService) return;
    void reload();
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  return { teams, error, setError, reload };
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

  return { members, setMembers, invite, setInvite, error, setError, reload };
}

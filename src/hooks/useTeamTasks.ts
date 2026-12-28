import { useCallback, useEffect, useRef, useState } from 'react';
import { dropUploads, onUploadDone } from '../services/fileUploads';
import { UnreachableError, whyNotLoaded } from '../services/internet';
import { taskFileService } from '../services/taskFiles';
import { teamTaskService, watchTeamTasks, type TeamTaskChanges } from '../services/teamTasks';
import type { TaskInput, TeamTask } from '../types';
import { useKept } from './useKept';
import { useSteady } from './useShapes';

/** Changes that come in quick succession (e.g. several tasks given at once) are loaded together. */
const RELOAD_DELAY_MS = 300;
/** How often a load also deletes, for real, the done tasks you deleted that nobody has any more. */
const SWEEP_EVERY_MS = 60_000;

/**
 * The owner: deletes for real the done tasks you deleted while the member still had them, once they've taken them
 * off their list too (or left the team). Their stored files go first. If it fails, the next sweep tries again.
 */
async function sweepDropped() {
  if (!teamTaskService) return;
  try {
    const ids = await teamTaskService.dropped();
    if (!ids.length) return;
    dropUploads(ids);
    await taskFileService?.removeStored({ taskIds: ids });
    await teamTaskService.removeMany(ids);
  } catch {
    // No connection, or someone was quicker: nothing to show, the next sweep tries again.
  }
}

/**
 * Your team tasks: the ones you gave (as a team owner) and the ones given to you, from every team.
 * Loads while you're in at least one team (`enabled`), in Personal mode too, so the counts in the sidebar
 * are ready when you switch. Stays up to date by itself: the database says when something changed
 * (live updates), and it loads again whenever you come back to the tab.
 * `tasks` is null until the first load finishes (one that got no answer doesn't count). With no internet it's the list
 * kept on this device, for the chats (`onlyKept`).
 */
export function useTeamTasks(userId: string, enabled: boolean) {
  const [tasks, setTasks] = useState<TeamTask[] | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0); // only the newest load may update the list
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastSweep = useRef(0);

  const reload = useCallback(async () => {
    if (!teamTaskService) return;
    const id = ++latest.current;
    try {
      const list = await teamTaskService.list();
      if (id !== latest.current) return;
      setTasks(list);
      setError('');
      if (Date.now() - lastSweep.current > SWEEP_EVERY_MS) {
        lastSweep.current = Date.now();
        void sweepDropped();
      }
    } catch (err) {
      const why = await whyNotLoaded(err, 'Couldn’t load the team tasks.');
      if (id !== latest.current) return;
      setError(why);
      setTasks((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, []);

  useEffect(() => {
    if (!enabled || !teamTaskService) {
      latest.current++; // a load still on its way is no longer wanted
      setTasks(null);
      return;
    }
    void reload();
    const reloadSoon = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), RELOAD_DELAY_MS);
    };
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    const stopWatching = watchTeamTasks(userId, reloadSoon);
    // One of your files has arrived: its task's card counts it at once. The load brings the database's own number.
    const stopUploads = onUploadDone((target) => {
      if (target.startsWith('dm:')) return; // (a personal chat's)
      setTasks((prev) => prev?.map((t) => (t.id === target ? { ...t, fileCount: t.fileCount + 1 } : t)) ?? prev);
      reloadSoon();
    });
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
      stopWatching();
      stopUploads();
    };
  }, [enabled, userId, reload]);

  /**
   * The owner gives a task to someone in the team. Resolves to its id. `given` hears the id before the load that
   * brings the task, so the page can be ready to point at it when it comes.
   */
  const give = useCallback(
    async (teamId: string, assigneeId: string, input: TaskInput, given?: (id: string) => void) => {
      const id = await teamTaskService!.give(teamId, assigneeId, input);
      given?.(id);
      await reload();
      return id;
    },
    [reload],
  );

  /**
   * The owner changes a task, or the member moves it along. A status change shows straight away;
   * if the database says no, the list goes back to how it was (from a fresh load) and the error is thrown.
   */
  const update = useCallback(
    async (id: string, changes: TeamTaskChanges) => {
      const { status } = changes;
      if (status) setTasks((prev) => prev?.map((t) => (t.id === id ? { ...t, status } : t)) ?? prev);
      try {
        await teamTaskService!.update(id, changes);
      } finally {
        await reload();
      }
    },
    [reload],
  );

  /**
   * Owner only. Its files go first: the database can't remove stored files by itself, and if they can't be
   * removed (no connection), the task stays, so nothing is left behind taking up space.
   * It goes from the list at once (it was hidden while its Undo showed: it mustn't flash back while this is on its
   * way); if the database says no, it comes back with the load after it (waited for: its message shows after it).
   */
  const remove = useCallback(
    async (id: string) => {
      setTasks((prev) => prev?.filter((t) => t.id !== id) ?? prev);
      try {
        dropUploads([id]);
        await taskFileService?.removeStored({ taskIds: [id] });
        await teamTaskService!.remove(id);
      } finally {
        await reload();
      }
    },
    [reload],
  );

  /**
   * The owner deletes done tasks they gave. The ones the member still has go off your list only; the others are
   * deleted for real, their stored files first. They go from the list at once (like `remove`).
   */
  const dropDone = useCallback(
    async (ids: string[]) => {
      const gone = new Set(ids);
      setTasks((prev) => prev?.filter((t) => !gone.has(t.id)) ?? prev);
      try {
        const rest = await teamTaskService!.dropDone(ids);
        if (rest.length) {
          dropUploads(rest);
          await taskFileService?.removeStored({ taskIds: rest });
          await teamTaskService!.removeMany(rest);
        }
      } finally {
        // Waited for, so if the database said no, its message shows after this load (which clears old errors).
        await reload();
      }
    },
    [reload],
  );

  /**
   * The member: takes done tasks given to them off their list (the owner keeps them). They go straight away;
   * the load after it brings back any the owner opened again meanwhile.
   */
  const hideDone = useCallback(
    async (ids: string[]) => {
      const gone = new Set(ids);
      setTasks((prev) => prev?.filter((t) => !gone.has(t.id)) ?? prev);
      try {
        await teamTaskService!.hideDone(ids);
      } finally {
        await reload();
      }
    },
    [reload],
  );

  const { list, onlyKept } = useKept(userId, 'tasks', tasks);
  return { tasks: useSteady(list), onlyKept, error, setError, reload, give, update, remove, dropDone, hideDone };
}

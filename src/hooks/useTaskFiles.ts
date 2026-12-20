import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getUploads, onUploadDone, subscribeUploads, type Upload } from '../services/fileUploads';
import { taskFileService } from '../services/taskFiles';
import { watchTaskFiles } from '../services/teamTasks';
import type { TaskFile } from '../types';

/** The files on their way to a task (or that failed), from any window. */
export function useUploads(taskId: string): Upload[] {
  const all = useSyncExternalStore(subscribeUploads, getUploads);
  return useMemo(() => all.filter((u) => u.taskId === taskId), [all, taskId]);
}

/**
 * A task's files, while its window is open: loaded on opening, again whenever they change (live, from anyone on
 * the task, or when one of your uploads finishes), and when you come back to the tab. `files` is null until loaded.
 */
export function useTaskFiles(taskId: string, userId: string) {
  const [files, setFiles] = useState<TaskFile[] | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0); // only the newest load may update the list

  const reload = useCallback(async () => {
    if (!taskFileService) return;
    const id = ++latest.current;
    try {
      const list = await taskFileService.list(taskId);
      if (id !== latest.current) return;
      setFiles(list);
      setError('');
    } catch (err) {
      if (id !== latest.current) return;
      setError(err instanceof Error ? err.message : 'Couldn’t load the files.');
      setFiles((prev) => prev ?? []);
    }
  }, [taskId]);

  useEffect(() => {
    setFiles(null);
    void reload();
    const stopLive = watchTaskFiles(userId, (id) => id === taskId && void reload(), () => void reload());
    const stopUploads = onUploadDone((id) => id === taskId && void reload());
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      latest.current++;
      stopLive();
      stopUploads();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [taskId, userId, reload]);

  /** Removes a file (it goes from the list straight away; if that fails, the error is thrown). */
  const remove = useCallback(
    async (file: TaskFile) => {
      await taskFileService!.remove(file);
      setFiles((prev) => prev?.filter((f) => f.id !== file.id) ?? prev);
      void reload();
    },
    [reload],
  );

  return { files, error, setError, reload, remove };
}

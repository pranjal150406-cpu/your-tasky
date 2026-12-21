import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { dmService } from '../services/dmChat';
import { dmTarget, getUploads, onUploadDone, subscribeUploads, type Upload } from '../services/fileUploads';
import { taskFileService } from '../services/taskFiles';
import { watchDms, watchTaskFiles } from '../services/teamTasks';
import type { DmFile, StoredFile, TaskFile } from '../types';

/** The files on their way to a task (its id) or a personal chat (dmTarget(chat id)), or that failed, from any window. */
export function useUploads(target: string): Upload[] {
  const all = useSyncExternalStore(subscribeUploads, getUploads);
  return useMemo(() => all.filter((u) => u.target === target), [all, target]);
}

/** Where a list of files comes from: a task's files, or a personal chat's. */
interface FileSource<F extends StoredFile> {
  available: boolean;
  load: (id: string) => Promise<F[]>;
  remove: (file: F) => Promise<void>;
  /** Listens for live changes: `changed` with the id (task or chat) whose files changed. Returns a stop function. */
  watch: (userId: string, changed: (id: string) => void, resync: () => void) => () => void;
}

const TASK_FILES: FileSource<TaskFile> = {
  available: Boolean(taskFileService),
  load: (taskId) => taskFileService!.list(taskId),
  remove: (file) => taskFileService!.remove(file),
  watch: watchTaskFiles,
};

const DM_FILES: FileSource<DmFile> = {
  available: Boolean(dmService),
  load: (chatId) => dmService!.files(chatId),
  remove: (file) => dmService!.removeFile(file),
  watch: (userId, changed, resync) => watchDms(userId, { onDmFiles: changed, onResync: resync }),
};

/**
 * A list of files, while it's on screen: loaded on opening, again whenever they change (live, from the other
 * people, or when one of your uploads finishes), and when you come back to the tab. `files` is null until loaded.
 */
function useFileList<F extends StoredFile>(source: FileSource<F>, id: string, uploadTarget: string, userId: string) {
  const [files, setFiles] = useState<F[] | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0); // only the newest load may update the list

  const reload = useCallback(async () => {
    if (!source.available) return;
    const n = ++latest.current;
    try {
      const list = await source.load(id);
      if (n !== latest.current) return;
      setFiles(list);
      setError('');
    } catch (err) {
      if (n !== latest.current) return;
      setError(err instanceof Error ? err.message : 'Couldn’t load the files.');
      setFiles((prev) => prev ?? []);
    }
  }, [source, id]);

  useEffect(() => {
    setFiles(null);
    void reload();
    const stopLive = source.watch(userId, (changed) => changed === id && void reload(), () => void reload());
    const stopUploads = onUploadDone((target) => target === uploadTarget && void reload());
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      latest.current++;
      stopLive();
      stopUploads();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [source, id, uploadTarget, userId, reload]);

  /** Removes a file (it goes from the list straight away; if that fails, the error is thrown). */
  const remove = useCallback(
    async (file: F) => {
      await source.remove(file);
      setFiles((prev) => prev?.filter((f) => f.id !== file.id) ?? prev);
      void reload();
    },
    [source, reload],
  );

  return { files, error, setError, reload, remove };
}

/** A task's files, while its window (or its chat's Files panel) is open. */
export function useTaskFiles(taskId: string, userId: string) {
  return useFileList(TASK_FILES, taskId, taskId, userId);
}

/** A personal chat's files, while its Files panel is open. */
export function useDmFiles(chatId: string, userId: string) {
  return useFileList(DM_FILES, chatId, dmTarget(chatId), userId);
}

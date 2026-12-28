import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { dmService } from '../services/dmChat';
import { dmTarget, getUploads, onUploadDone, subscribeUploads, type Upload } from '../services/fileUploads';
import { UnreachableError, whyNotLoaded } from '../services/internet';
import { taskFileService } from '../services/taskFiles';
import { watchDms, watchTaskFiles } from '../services/teamTasks';
import type { DmFile, StoredFile, TaskFile } from '../types';
import { useSteady } from './useShapes';

/**
 * The files on their way to a task (its id) or a personal chat (dmTarget(chat id)), or that failed, from any window.
 * `there`: the real files on show with them. Each upload goes in the very moment its real file is one of those, so a file
 * is never gone in between, nor there twice.
 */
export function useUploads(target: string, there?: readonly { id: string | null }[] | null): Upload[] {
  const all = useSyncExternalStore(subscribeUploads, getUploads);
  // These don't show again, also when you delete the real file right away. (Those that had arrived before this was
  // opened: it loads their real files anyway.)
  const [replaced] = useState(() => new Set(getUploads().filter((u) => u.arrived).map((u) => u.key)));
  const uploads = useMemo(() => {
    const ids = new Set(there?.map((f) => f.id));
    const isReplaced = (u: Upload) => replaced.has(u.key) || (u.fileId !== null && ids.has(u.fileId));
    return all.filter((u) => u.target === target && (u.error || !isReplaced(u)));
  }, [all, target, there, replaced]);
  useEffect(() => {
    for (const u of all) if (u.fileId !== null && there?.some((f) => f.id === u.fileId)) replaced.add(u.key);
  }, [all, there, replaced]);
  return uploads;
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
 * people, or when one of your uploads finishes), and when you come back to the tab. `files` is null until loaded (a load
 * that got no answer doesn't count).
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
      const why = await whyNotLoaded(err, 'Couldn’t load the files.');
      if (n !== latest.current) return;
      setError(why);
      setFiles((prev) => prev ?? (err instanceof UnreachableError ? null : []));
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

  return { files: useSteady(files), error, setError, reload, remove };
}

/** A task's files, while its window (or its chat's Files panel) is open. */
export function useTaskFiles(taskId: string, userId: string) {
  return useFileList(TASK_FILES, taskId, taskId, userId);
}

/** A personal chat's files, while its Files panel is open. */
export function useDmFiles(chatId: string, userId: string) {
  return useFileList(DM_FILES, chatId, dmTarget(chatId), userId);
}

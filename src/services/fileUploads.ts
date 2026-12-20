// Team mode: files on their way to a task. Kept here, outside React, so an upload carries on when you close the
// window you started it from (a 10 MB file takes a while on a phone), and every part of the page that shows it
// (the task window, its chat, its card) sees the same progress.
import { fileProblem, fitName } from '../utils/files';
import { taskFileService, type PlacedFile } from './taskFiles';

/** A file being uploaded, or one that failed. */
export interface Upload {
  key: string;
  taskId: string;
  name: string;
  size: number;
  /** Bytes sent so far. */
  loaded: number;
  /** Why it failed ('' while it's on its way). */
  error: string;
  /** Trying again may work (not for a file that can never go: the wrong type, too big). */
  canRetry: boolean;
}

interface Entry extends Upload {
  file: File;
  placed: PlacedFile | null;
  stored: boolean;
  abort: AbortController | null;
}

let entries: Entry[] = [];
let snapshot: Upload[] = [];
let nextKey = 0;
const subscribers = new Set<() => void>();
const doneListeners = new Set<(taskId: string) => void>();

/** Closing the tab while a file is still uploading would lose it: the browser asks first. */
function warnBeforeLeaving(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = '';
}
let warning = false;

function changed() {
  snapshot = entries.map((e) => ({
    key: e.key,
    taskId: e.taskId,
    name: e.name,
    size: e.size,
    loaded: e.loaded,
    error: e.error,
    canRetry: e.canRetry,
  }));
  const busy = entries.some((e) => !e.error);
  if (busy !== warning) {
    warning = busy;
    if (busy) window.addEventListener('beforeunload', warnBeforeLeaving);
    else window.removeEventListener('beforeunload', warnBeforeLeaving);
  }
  subscribers.forEach((s) => s());
}

const drop = (e: Entry) => {
  entries = entries.filter((x) => x !== e);
  changed();
};

async function run(e: Entry) {
  const service = taskFileService;
  if (!service) return;
  e.error = '';
  e.loaded = 0;
  e.abort = new AbortController();
  changed();
  const signal = e.abort.signal;
  try {
    if (!e.placed) e.placed = await service.start(e.taskId, e.name, e.size);
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (!e.stored) {
      let shown = 0;
      await service.put(
        e.placed,
        e.file,
        (loaded) => {
          e.loaded = loaded;
          // Each whole percent is enough to watch it move (and saves redrawing the page all the time).
          const pct = Math.floor((loaded / Math.max(e.size, 1)) * 100);
          if (pct !== shown) {
            shown = pct;
            changed();
          }
        },
        signal,
      );
      e.stored = true;
    }
    await service.finish(e.placed.id);
    drop(e);
    doneListeners.forEach((l) => l(e.taskId));
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return drop(e);
    e.error = err instanceof Error ? err.message : 'The upload didn’t work.';
    e.abort = null;
    changed();
  }
}

/** Starts uploading files to a task. Files that can't go (type, size) show straight away as failed. */
export function addFiles(taskId: string, files: File[]): void {
  if (!taskFileService) return;
  const started: Entry[] = [];
  for (const file of files) {
    const problem = fileProblem(file);
    const e: Entry = {
      key: `u${nextKey++}`,
      taskId,
      name: fitName(file.name) || 'file',
      size: file.size,
      loaded: 0,
      error: problem,
      canRetry: !problem,
      file,
      placed: null,
      stored: false,
      abort: null,
    };
    entries = [...entries, e];
    if (!problem) started.push(e);
  }
  changed();
  started.forEach((e) => void run(e));
}

/** Stops an upload, or forgets a failed one. */
export function cancelUpload(key: string): void {
  const e = entries.find((x) => x.key === key);
  if (!e) return;
  if (e.abort && !e.error) e.abort.abort(); // run() takes it away
  else drop(e);
}

/** Tries a failed upload again (from a new place, unless the file got there already). */
export function retryUpload(key: string): void {
  const e = entries.find((x) => x.key === key);
  if (!e || !e.error || !e.canRetry) return;
  if (!e.stored) e.placed = null;
  void run(e);
}

/** Tasks that are being deleted: stop their uploads. */
export function dropUploads(taskIds: string[]): void {
  const gone = new Set(taskIds);
  for (const e of entries.filter((x) => gone.has(x.taskId))) e.abort?.abort();
  entries = entries.filter((x) => !gone.has(x.taskId));
  changed();
}

/** For useSyncExternalStore. */
export function subscribeUploads(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}
export const getUploads = (): Upload[] => snapshot;

/** Calls `listener` with the task's id each time one of your files has finished uploading. */
export function onUploadDone(listener: (taskId: string) => void): () => void {
  doneListeners.add(listener);
  return () => doneListeners.delete(listener);
}

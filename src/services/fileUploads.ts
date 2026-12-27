// Team mode: files on their way to a task or a personal chat. Kept here, outside React, so an upload carries on
// when you close the window you started it from (a 10 MB file takes a while on a phone), and every part of the page
// that shows it (the task window, its chat, its card) sees the same progress.
import { fileProblem, fitName } from '../utils/files';
import { dmService } from './dmChat';
import { taskFileService, type FilePlace, type PlacedFile } from './taskFiles';

/** Where a personal chat's files go, for addFiles() and useUploads() (a task's is just its id). */
export const dmTarget = (chatId: string) => `dm:${chatId}`;

/** The three steps of an upload, for a task or a personal chat. */
interface Steps {
  start: (name: string, size: number) => Promise<PlacedFile>;
  put: (placed: PlacedFile, file: File, onProgress: (loaded: number) => void, signal: AbortSignal) => Promise<void>;
  finish: (fileId: string) => Promise<unknown>;
}

function stepsFor(target: string, place: FilePlace): Steps | null {
  if (target.startsWith('dm:')) {
    const chatId = target.slice(3);
    return dmService && taskFileService
      ? { start: (name, size) => dmService!.startFile(chatId, name, size), put: dmService.putFile, finish: dmService.finishFile }
      : null;
  }
  return taskFileService
    ? {
        start: (name, size) => taskFileService!.start(target, name, size),
        put: (placed, file, onProgress, signal) => taskFileService!.put(placed, file, onProgress, signal),
        finish: (fileId) => taskFileService!.finish(fileId, place),
      }
    : null;
}

/** A file being uploaded, one that has just arrived, or one that failed. */
export interface Upload {
  key: string;
  /** Where it goes: a task's id, or dmTarget(chat id) for a personal chat. */
  target: string;
  /** Where it was added: only files sent in the chat show in the chat. */
  place: FilePlace;
  /** Its id in the database, once it has one: the real file has the same. */
  fileId: string | null;
  name: string;
  size: number;
  /** Bytes sent so far. */
  loaded: number;
  /** It's there. It still shows until the real file does, in its place (useUploads). */
  arrived: boolean;
  /** Why it failed ('' while it's on its way). */
  error: string;
  /** Trying again may work (not for a file that can never go: the wrong type, too big). */
  canRetry: boolean;
}

interface Entry extends Omit<Upload, 'fileId'> {
  file: File;
  placed: PlacedFile | null;
  stored: boolean;
  abort: AbortController | null;
}

/** One that has arrived is forgotten after this long, also when the real file couldn't be loaded. */
const ARRIVED_MAX_MS = 10_000;

let entries: Entry[] = [];
let snapshot: Upload[] = [];
let nextKey = 0;
const subscribers = new Set<() => void>();
const doneListeners = new Set<(target: string) => void>();

/** Closing the tab while a file is still uploading would lose it: the browser asks first. */
function warnBeforeLeaving(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = '';
}
let warning = false;

function changed() {
  snapshot = entries.map((e) => ({
    key: e.key,
    target: e.target,
    place: e.place,
    fileId: e.placed?.id ?? null,
    name: e.name,
    size: e.size,
    loaded: e.loaded,
    arrived: e.arrived,
    error: e.error,
    canRetry: e.canRetry,
  }));
  const busy = entries.some((e) => !e.error && !e.arrived);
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
  const service = stepsFor(e.target, e.place);
  if (!service) return;
  e.error = '';
  e.loaded = 0;
  e.abort = new AbortController();
  changed();
  const signal = e.abort.signal;
  try {
    if (!e.placed) {
      e.placed = await service.start(e.name, e.size);
      changed(); // (its id: the real file can be on the page before the answer below)
    }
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
    // The chat and the Files panel load the real file now. Until they have it "Uploading" stays, or the file would be
    // gone for a moment.
    e.arrived = true;
    e.abort = null;
    changed();
    doneListeners.forEach((l) => l(e.target));
    setTimeout(() => drop(e), ARRIVED_MAX_MS);
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return drop(e);
    e.error = err instanceof Error ? err.message : 'The upload didn’t work.';
    e.abort = null;
    changed();
  }
}

/**
 * Starts uploading files to a task (its id) or a personal chat (dmTarget(chat id)). Files that can't go (type, size)
 * show straight away as failed. `place`: where they were added (a personal chat's always show in it).
 */
export function addFiles(target: string, files: File[], place: FilePlace): void {
  if (!stepsFor(target, place)) return;
  const started: Entry[] = [];
  for (const file of files) {
    const problem = fileProblem(file);
    const e: Entry = {
      key: `u${nextKey++}`,
      target,
      place,
      name: fitName(file.name) || 'file',
      size: file.size,
      loaded: 0,
      arrived: false,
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
  if (!e || e.arrived) return; // (too late to stop it)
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
  for (const e of entries.filter((x) => gone.has(x.target))) e.abort?.abort();
  entries = entries.filter((x) => !gone.has(x.target));
  changed();
}

/** For useSyncExternalStore. */
export function subscribeUploads(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}
export const getUploads = (): Upload[] => snapshot;

/** Calls `listener` with where it went (a task's id, or dmTarget(chat id)) each time one of your files has finished uploading. */
export function onUploadDone(listener: (target: string) => void): () => void {
  doneListeners.add(listener);
  return () => doneListeners.delete(listener);
}

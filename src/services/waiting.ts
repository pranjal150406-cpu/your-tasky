// Changes to your own tasks made with no internet (asked by the user 28 Dec 2026). They wait here, on this device, and
// are sent once there's internet again, also when the app was closed in between. Until then the list shows them on top
// of what the server last said (withWaiting).
//
// There's one entry for each task, not one for each press: ticked and unticked again is one change. Only the fields that
// changed are sent, so a new name from your phone and a new date from your laptop both stay; for the same field, the
// change that arrives last wins. A task deleted on another device stays deleted.
import type { Task, TaskInput } from '../types';
import { answerOrOffline, hasInternet, mayStillSend, UnreachableError } from './internet';
import { newId, read, remove, write } from './storage';
import { supabase } from './supabase';
import { TaskGoneError, taskService } from './tasks';
import { sendMessages, waitingMessages } from './waitingMessages';

export interface Waiting {
  /** The task's id (a new task has its id from the start, so sending it twice can't make two). */
  id: string;
  /** A new one with each change: what's changed again while it's being sent waits on. */
  n: string;
  /** Its name, for messages. */
  title: string;
  /** A new task, as it is now. */
  made: Task | null;
  /** The fields that changed (not for a new task: they're in `made`). */
  change: Partial<TaskInput>;
  deleted: boolean;
  /** A new task that was sent, but no answer came: the server may have it. */
  tried?: boolean;
  /** The finished copy of a repeating task: it's part of that task's tick, so it doesn't count as a change of its own. */
  copy?: boolean;
  /** When the last change was made (ISO), and when it was ticked. */
  at: string;
  doneAt?: string;
}

const KEY = 'waiting.';
/** Logging out waits this long at most for messages that are on their way. */
const MESSAGES_MS = 10_000;
const listeners = new Set<() => void>();

export function loadWaiting(userId: string): Waiting[] {
  const list = read<Waiting[] | null>(KEY + userId, null);
  return Array.isArray(list) ? list : [];
}

function save(userId: string, list: Waiting[]): void {
  try {
    if (list.length) write(KEY + userId, list);
    else remove(KEY + userId);
  } catch {
    throw new Error('This browser has no room to keep that until you’re back online, so it isn’t saved.');
  }
  listeners.forEach((listener) => listener());
}

/** Calls back when the list changes: here (`false`), or in another tab (`true`). Returns how to stop. */
export function onWaitingChange(userId: string, listener: (otherTab: boolean) => void): () => void {
  const here = () => listener(false);
  const there = (e: StorageEvent) => e.key === `tm.${KEY}${userId}` && listener(true);
  listeners.add(here);
  window.addEventListener('storage', there);
  return () => {
    listeners.delete(here);
    window.removeEventListener('storage', there);
  };
}

/** Nobody is logged in here any more: the next person at this device shouldn't find them. */
export function forgetWaiting(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`tm.${KEY}`)) localStorage.removeItem(key);
  } catch {
    // Storage is off: then nothing was kept either.
  }
}

/** A task with these fields changed. `doneAt`: when it was ticked. */
export function changed(task: Task, change: Partial<TaskInput>, doneAt = new Date().toISOString()): Task {
  const next: Task = { ...task, ...change };
  if (change.status !== undefined) next.completedAt = change.status === 'done' ? (task.completedAt ?? doneAt) : null;
  return next;
}

const inputOf = ({ title, description, status, priority, startDate, dueDate, repeat = null }: Task): TaskInput => ({
  title,
  description,
  status,
  priority,
  startDate,
  dueDate,
  repeat,
});

/** How many changes wait, as you'd count them. */
export const countOf = (waiting: Waiting[]): number => waiting.filter((w) => !w.copy).length;

// ------------------------------------------------------------ to the list ----

/** `tried`: it was sent, but no answer came. `copy`: the finished copy of a repeating task. */
export function addMade(userId: string, id: string, input: TaskInput, tried: boolean, copy = false): Task {
  const at = new Date().toISOString();
  const made: Task = { ...input, id, userId, completedAt: input.status === 'done' ? at : null, createdAt: at, updatedAt: at };
  const list = loadWaiting(userId);
  const others = list.filter((w) => w.id !== id); // (a copy has the same id each time: taken back and ticked again, the server may have it)
  save(userId, [
    ...others,
    { id, n: newId(), title: made.title, made, change: {}, deleted: false, tried: tried || others.length < list.length, at, ...(copy && { copy }) },
  ]);
  return made;
}

/** `task`: as it is now (what's the same as before isn't a change). */
export function addChange(userId: string, task: Task, change: Partial<TaskInput>, sentBefore = false): void {
  const list = loadWaiting(userId);
  const old = list.find((w) => w.id === task.id);
  if (old?.deleted) return;
  const fields = sentBefore
    ? change // (the page shows it already, so it looks the same)
    : (Object.fromEntries(Object.entries(change).filter(([k, v]) => v !== task[k as keyof TaskInput])) as Partial<TaskInput>);
  if (!Object.keys(fields).length) return;
  const at = new Date().toISOString();
  const next: Waiting = {
    id: task.id,
    n: newId(),
    title: fields.title ?? task.title,
    made: old?.made ? { ...changed(old.made, fields, at), updatedAt: at } : null,
    change: old?.made ? {} : { ...old?.change, ...fields },
    deleted: false,
    tried: old?.tried,
    at,
    doneAt: fields.status === 'done' ? at : old?.doneAt,
    ...(old?.copy && { copy: true }),
  };
  save(userId, old ? list.map((w) => (w === old ? next : w)) : [...list, next]);
}

/** `copy`: a repeating task's tick is taken back, and its finished copy goes. */
export function addDeleted(userId: string, tasks: Pick<Task, 'id' | 'title'>[], copy = false): void {
  const list = loadWaiting(userId);
  const ids = new Set(tasks.map((t) => t.id));
  const at = new Date().toISOString();
  const never = new Set(list.filter((w) => ids.has(w.id) && w.made && !w.tried).map((w) => w.id)); // (the server never had them)
  save(userId, [
    ...list.filter((w) => !ids.has(w.id)),
    ...tasks
      .filter((t) => !never.has(t.id))
      .map(({ id, title }): Waiting => ({ id, n: newId(), title, made: null, change: {}, deleted: true, at, ...(copy && { copy }) })),
  ]);
}

/** What the server last said, with what waits here on top. The same list if nothing waits. */
export function withWaiting(tasks: Task[], waiting: Waiting[]): Task[] {
  if (!waiting.length) return tasks;
  const byId = new Map(waiting.map((w) => [w.id, w]));
  const list: Task[] = [];
  for (const task of tasks) {
    const w = byId.get(task.id);
    byId.delete(task.id);
    if (!w) list.push(task);
    else if (!w.deleted) list.push({ ...changed(task, w.made ? inputOf(w.made) : w.change, w.doneAt ?? w.at), updatedAt: w.at });
  }
  for (const w of byId.values()) if (w.made) list.push(w.made);
  return list;
}

// --------------------------------------------------------- to the server ----

export interface SendResult {
  /** How many tasks' changes arrived. */
  sent: number;
  /** What to tell: a task that was deleted elsewhere, or one the server didn't take (it stays here). */
  problems: string[];
}

/** It arrived: off the list. Changed again meanwhile? Then that waits on (a new task isn't new any more). */
function arrived(userId: string, sent: Waiting): void {
  const list = loadWaiting(userId);
  const now = list.find((w) => w.id === sent.id);
  if (!now) return;
  if (now.n === sent.n) save(userId, list.filter((w) => w !== now));
  else if (now.made) save(userId, list.map((w) => (w === now ? { ...now, made: null, change: inputOf(now.made!), tried: undefined } : w)));
}

const short = (title: string) => (title.length > 40 ? `${title.slice(0, 39).trimEnd()}…` : title);

async function sendAll(userId: string, onSent: (id: string, task: Task | null) => void): Promise<SendResult> {
  const result: SendResult = { sent: 0, problems: [] };
  const had = new Set<string>(); // (each once: one the server doesn't take is tried again next time)
  for (;;) {
    const left = loadWaiting(userId).filter((w) => !had.has(w.n));
    if (!left.length || !(await mayStillSend(userId))) return result;
    // The deleted ones in one go (Delete all completed), the others one by one, in the order they were first made.
    const deleted = left.filter((w) => w.deleted);
    const batch = deleted.length ? deleted : left.slice(0, 1);
    batch.forEach((w) => had.add(w.n));
    const w = batch[0];
    try {
      if (w.deleted) {
        await answerOrOffline(taskService.removeMany(batch.map((d) => d.id)));
        for (const d of batch) {
          onSent(d.id, null);
          arrived(userId, d);
        }
      } else {
        if (w.made && !w.tried) save(userId, loadWaiting(userId).map((x) => (x.id === w.id ? { ...x, tried: true } : x)));
        const task = await answerOrOffline(w.made ? taskService.create(userId, inputOf(w.made), w.id) : taskService.update(w.id, w.change));
        onSent(w.id, task);
        arrived(userId, w);
      }
      result.sent += countOf(batch);
    } catch (err) {
      if (err instanceof UnreachableError) return result; // the internet went again: the rest waits on
      if (err instanceof TaskGoneError) {
        onSent(w.id, null);
        save(userId, loadWaiting(userId).filter((x) => x.id !== w.id));
        result.problems.push(`“${short(w.title)}” was deleted on another device, so what you changed in it is gone too.`);
      } else {
        const why = err instanceof Error ? err.message : 'Something went wrong.';
        result.problems.push(`“${short(w.title)}” couldn’t be sent yet. It stays on this device, and is tried again. (${why})`);
      }
    }
  }
}

/**
 * Sends what waits. `onSent`: called for each just before it leaves the list, with the task as the server has it now
 * (null: it's gone). One tab at a time; if another one is at it, null (or, with `queue`, after it).
 */
export async function sendWaiting(userId: string, onSent: (id: string, task: Task | null) => void, queue = false): Promise<SendResult | null> {
  if (!supabase || !loadWaiting(userId).length) return null;
  if (!navigator.locks) return sendAll(userId, onSent);
  return navigator.locks.request(`tm.${KEY}${userId}`, { ifAvailable: !queue }, (lock) => (lock ? sendAll(userId, onSent) : null));
}

/**
 * Before logging out, which takes them off this device, and the messages that wait in your chats too: sends them, or asks.
 * False: stay logged in.
 */
export async function mayLogOut(userId: string): Promise<boolean> {
  const messages = () => waitingMessages(userId).filter((m) => !m.failed).length;
  if (hasInternet()) {
    await Promise.all([
      sendWaiting(userId, () => undefined, true).catch(() => null),
      messages() ? Promise.race([sendMessages(userId), new Promise((late) => setTimeout(late, MESSAGES_MS))]) : null,
    ]);
  }
  const left = loadWaiting(userId);
  const n = countOf(left) || left.length;
  const m = messages();
  if (!n && !m) return true;
  const what = [n === 1 ? 'a change you made' : n > 1 ? `${n} changes you made` : '', m === 1 ? 'a message you wrote' : m > 1 ? `${m} messages you wrote` : '']
    .filter(Boolean)
    .join(' and ');
  const one = n + m === 1;
  return window.confirm(
    `${what[0].toUpperCase()}${what.slice(1)} ${one ? 'hasn’t' : 'haven’t'} been sent yet. If you log out now, ${one ? 'it’s' : 'they’re'} lost. Log out anyway?\n\nTip: press Cancel, and log out once you’re back online.`,
  );
}

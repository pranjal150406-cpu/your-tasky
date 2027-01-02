// Team mode: tasks a team owner gives to a member (see "Team tasks" in supabase/schema.sql).
// They live in the same `tasks` table as personal tasks, with a team and the person doing it.
// The database checks every rule (only the owner gives tasks or marks them Done, the member only moves
// them along); the app only shows or hides the buttons.
import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from '@supabase/supabase-js';
import type { ChatLast, Priority, TaskInput, TaskStatus, TeamTask } from '../types';
import { supabase } from './supabase';
import { tooLong } from './tasks';
import { fail as teamFail } from './teams';

type Client = NonNullable<typeof supabase>;

/**
 * What the owner can change on a team task (the member only changes `status`).
 * `shareChat`: when giving it to someone else, let them read the chat so far.
 */
export type TeamTaskChanges = Partial<TaskInput> & { assigneeId?: string; shareChat?: boolean };

interface TeamTaskRow {
  id: string;
  team_id: string;
  team_name: string;
  owner_id: string;
  owner_name: string;
  assignee_id: string | null;
  assignee_name: string | null;
  assignee_in_team: boolean;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  start_date: string | null;
  due_date: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  /** Missing until schema.sql is run again for the chat (step 5). */
  chat_count?: number;
  chat_unread?: number;
  /** Missing until schema.sql is run again for files (step 4). */
  file_count?: number;
  file_share?: number;
  /** The chat's newest message (null: none). Missing until schema.sql is run again for the chat page. */
  chat_last_at?: string | null;
  chat_last_body?: string | null;
  chat_last_kind?: string | null;
  chat_last_sender_id?: string | null;
  chat_last_sender_name?: string | null;
}

function chatLastOf(r: TeamTaskRow): ChatLast | null | undefined {
  if (!('chat_last_at' in r)) return undefined; // the database is older than the chat page
  if (!r.chat_last_at) return null;
  return {
    at: iso(r.chat_last_at)!,
    body: r.chat_last_body ?? '',
    kind: r.chat_last_kind === 'file' || r.chat_last_kind === 'deleted' ? r.chat_last_kind : 'text',
    senderId: r.chat_last_sender_id ?? null,
    senderName: r.chat_last_sender_name ?? 'Someone',
  };
}

// Postgres sends "2026-12-05T06:00:00+00:00"; the app compares dates as ISO strings, so normalise.
const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

function fromRow(r: TeamTaskRow): TeamTask {
  return {
    id: r.id,
    userId: r.owner_id,
    teamId: r.team_id,
    teamName: r.team_name,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    assigneeId: r.assignee_id,
    assigneeName: r.assignee_name,
    assigneeInTeam: r.assignee_in_team,
    title: r.title,
    description: r.description,
    status: r.status,
    priority: r.priority,
    startDate: iso(r.start_date),
    dueDate: iso(r.due_date),
    repeat: null, // (only your own tasks repeat)
    submittedAt: iso(r.submitted_at),
    completedAt: iso(r.completed_at),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    chatCount: r.chat_count ?? 0,
    chatUnread: r.chat_unread ?? 0,
    fileCount: r.file_count ?? 0,
    fileShare: r.file_share ?? 0,
    chatLast: chatLastOf(r),
  };
}

function toRow(changes: TeamTaskChanges): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (changes.title !== undefined) row.title = changes.title;
  if (changes.description !== undefined) row.description = changes.description;
  if (changes.status !== undefined) row.status = changes.status;
  if (changes.priority !== undefined) row.priority = changes.priority;
  if (changes.startDate !== undefined) row.start_date = changes.startDate;
  if (changes.dueDate !== undefined) row.due_date = changes.dueDate;
  if (changes.assigneeId !== undefined) row.assignee_id = changes.assigneeId;
  return row;
}

function fail(error: { message: string; code?: string }, client: Client): never {
  const long = tooLong(error);
  if (long) throw new Error(long);
  // The function or columns aren't there: schema.sql hasn't been run since Team mode step 3.
  if (error.code === 'PGRST202' || error.code === 'PGRST204' || error.code === '42703' || error.code === '42883') {
    throw new Error('Giving tasks isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
  }
  return teamFail(error, client);
}

function cloudTeamTasks(client: Client) {
  return {
    /** The team tasks you gave and the ones given to you, oldest first, with the names to show. */
    async list(): Promise<TeamTask[]> {
      const { data, error } = await client.rpc('team_tasks');
      if (error) fail(error, client);
      return ((data ?? []) as TeamTaskRow[]).map(fromRow);
    },

    /** The owner gives a task to a member of the team. It starts at To do. Resolves to the new task's id. */
    async give(teamId: string, assigneeId: string, input: TaskInput): Promise<string> {
      const { data, error } = await client
        .from('tasks')
        // No status: a new team task always starts at To do.
        .insert({ ...toRow({ ...input, status: undefined }), team_id: teamId, assignee_id: assigneeId })
        .select('id');
      if (error) fail(error, client);
      const id = (data as { id: string }[] | null)?.[0]?.id;
      if (!id) throw new Error('The task wasn’t saved. Try again.');
      return id;
    },

    /** The owner changes anything; the member only the status. */
    async update(id: string, changes: TeamTaskChanges): Promise<void> {
      // Giving it to someone else with the chat so far: share first, while the database still knows who
      // does it now (what that person can read is what gets shared).
      if (changes.assigneeId && changes.shareChat) {
        const shared = await client.rpc('share_task_chat', { task: id, viewer: changes.assigneeId });
        if (shared.error) {
          if (shared.error.code === 'PGRST202') {
            throw new Error('Chat isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
          }
          fail(shared.error, client);
        }
      }
      const { data, error } = await client.from('tasks').update(toRow(changes)).eq('id', id).select('id');
      if (error) fail(error, client);
      // The security rules quietly skip tasks you can't change any more (deleted, or you left the team).
      if (!data?.length) throw new Error('This task isn’t there any more. It may have been deleted, or you’re no longer in the team.');
    },

    /** Owner only. */
    async remove(id: string): Promise<void> {
      const { data, error } = await client.from('tasks').delete().eq('id', id).select('id');
      if (error) fail(error, client);
      if (!data?.length) throw new Error('Only the team owner can delete this task.');
    },

    /** Owner only: deletes several tasks at once ("Delete all" next to Done). Resolves to how many went. */
    async removeMany(ids: string[]): Promise<number> {
      let gone = 0;
      // The ids go in the web address, so send them 100 at a time (a long list could make it too long).
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.from('tasks').delete().in('id', ids.slice(i, i + 100)).select('id');
        if (error) fail(error, client);
        gone += data?.length ?? 0;
      }
      if (ids.length && !gone) throw new Error('Only the team owner can delete these tasks.');
      return gone;
    },

    /**
     * The member: takes done tasks given to them off their own list ("Remove from my list", "Clear all").
     * The owner keeps them. Resolves to how many went (tasks no longer done are skipped).
     */
    async hideDone(ids: string[]): Promise<number> {
      const { data, error } = await client.rpc('hide_done_tasks', { task_ids: ids });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('Removing done tasks from your list isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
        }
        fail(error, client);
      }
      return Number(data ?? 0);
    },

    /**
     * The owner deletes done tasks they gave. One the member who did it still has only goes off your list: they keep
     * it until they take it off theirs too (asked by the user 22 Dec 2026). Resolves to the others, which nobody else
     * has, for removeMany to delete for real (after their stored files).
     */
    async dropDone(ids: string[]): Promise<string[]> {
      const { data, error } = await client.rpc('drop_done_tasks', { task_ids: ids });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('Deleting done tasks isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
        }
        fail(error, client);
      }
      return (data ?? []) as string[];
    },

    /** The owner: done tasks you deleted that nobody has any more (the member took them off their list too). */
    async dropped(): Promise<string[]> {
      const { data, error } = await client.rpc('dropped_tasks');
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return []; // the database is from before this
        fail(error, client);
      }
      return (data ?? []) as string[];
    },
  };
}

export type TeamTaskService = ReturnType<typeof cloudTeamTasks>;

/** Team tasks need cloud accounts, so with no Supabase keys this is null. */
export const teamTaskService: TeamTaskService | null = supabase ? cloudTeamTasks(supabase) : null;

/*
 * Live updates. When a team task you're on is given, changed or deleted, the database sends a short
 * "tasks_changed" message to your own private channel, 'tasks:<your id>' (only you can listen to it).
 * The message only says that something changed; the app then loads the tasks again.
 * A new chat message comes down the same channel as a "task_message", with the whole message in it:
 * an open chat shows it straight away, and the task lists load again (for the unread numbers).
 * "task_message_deleted" says which ones were deleted (for everyone, or just for you on another device).
 * A file added to or removed from a task comes as "task_files_changed", with the task's id: its open
 * window loads the files again, and the task lists their numbers.
 * Personal chats use the same channel: "dm_message" (the whole message), "dm_changed" (read on another of your
 * devices), "dm_files_changed" (with the chat's id), "dm_message_deleted" (a message deleted: for everyone, or just
 * for you on another device) and "dm_chat_deleted" (you deleted a whole chat on another device).
 * Chat extras, in both kinds of chat: "chat_seen" (the other person read your messages), "chat_typing", "chat_reaction"
 * (a message's reactions as they are now) and "chat_edited" (a message's new text).
 *
 * One channel for the whole page, shared and counted here (outside React), because Supabase hands back
 * the same channel object for the same name: React's double start-up in development must not open and
 * close it twice. A channel nobody needs stays open a few seconds, in case the page wants it straight back.
 */

/** What a part of the page wants to hear from the channel. */
interface Listener {
  /** A team task changed, or a chat message came (load the tasks again). */
  onChange?: () => void;
  /** A chat message came (the raw message from the database; services/taskChat.ts reads it). */
  onMessage?: (payload: Record<string, unknown>) => void;
  /** Messages in a task's chat were deleted ({ task_id, ids, just_me }). */
  onMessagesDeleted?: (payload: Record<string, unknown>) => void;
  /** A task's files changed (its id). */
  onFiles?: (taskId: string) => void;
  /** Your notifications changed (a new one, or read on another device). */
  onNotify?: () => void;
  /** A personal chat message came (the raw message; services/dmChat.ts reads it). */
  onDm?: (payload: Record<string, unknown>) => void;
  /** A personal chat was read on another of your devices, or its files changed (its id): load the chats again. */
  onDmChanged?: (chatId: string) => void;
  /** A personal chat's files changed (its id). */
  onDmFiles?: (chatId: string) => void;
  /** A personal chat's message was deleted ({ chat_id, id, just_me }). */
  onDmDeleted?: (payload: Record<string, unknown>) => void;
  /** You deleted a whole personal chat (on another device): its id. */
  onDmGone?: (chatId: string) => void;
  /** Your reminders changed (added, removed, snoozed, or a task with reminders got a new due date or was finished). */
  onReminders?: () => void;
  /** Chat extras, in either kind of chat: 'chat_seen', 'chat_typing', 'chat_reaction', 'chat_edited' (utils/chat.ts reads them). */
  onChatEvent?: (event: string, payload: Record<string, unknown>) => void;
  /** Back after a break (lost connection, closed channel): something may have been missed. */
  onResync?: () => void;
}
const KEEP_OPEN_MS = 5000;
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 60 * 1000;

let channel: RealtimeChannel | null = null;
let channelUser: string | null = null;
let users = 0;
let joinedBefore = false;
let failedBefore = false;
let joinedAt = 0;
let retries = 0;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let closing: Promise<unknown> | null = null;
const listeners = new Set<Listener>();

const tellListeners = () => listeners.forEach((l) => l.onChange?.());

function connect(userId: string) {
  const ch = supabase!.channel(`tasks:${userId}`, { config: { private: true } });
  channel = ch;
  ch.on('broadcast', { event: 'tasks_changed' }, tellListeners);
  ch.on('broadcast', { event: 'task_message' }, ({ payload }) => {
    listeners.forEach((l) => l.onMessage?.(payload as Record<string, unknown>));
    tellListeners();
  });
  ch.on('broadcast', { event: 'task_message_deleted' }, ({ payload }) => {
    listeners.forEach((l) => l.onMessagesDeleted?.((payload ?? {}) as Record<string, unknown>));
    tellListeners(); // (the unread numbers, and the newest message in the list of chats)
  });
  ch.on('broadcast', { event: 'task_files_changed' }, ({ payload }) => {
    const taskId = (payload as { task?: unknown } | undefined)?.task;
    if (typeof taskId === 'string') listeners.forEach((l) => l.onFiles?.(taskId));
    tellListeners();
  });
  ch.on('broadcast', { event: 'notification' }, () => listeners.forEach((l) => l.onNotify?.()));
  // Personal chats (step 6): a new message, read on another device, files added or removed.
  const chatOf = (payload: unknown) => (payload as { chat?: unknown } | undefined)?.chat;
  ch.on('broadcast', { event: 'dm_message' }, ({ payload }) => {
    listeners.forEach((l) => l.onDm?.(payload as Record<string, unknown>));
  });
  ch.on('broadcast', { event: 'dm_changed' }, ({ payload }) => {
    const chatId = chatOf(payload);
    if (typeof chatId === 'string') listeners.forEach((l) => l.onDmChanged?.(chatId));
  });
  ch.on('broadcast', { event: 'dm_files_changed' }, ({ payload }) => {
    const chatId = chatOf(payload);
    if (typeof chatId !== 'string') return;
    listeners.forEach((l) => {
      l.onDmFiles?.(chatId);
      l.onDmChanged?.(chatId);
    });
  });
  ch.on('broadcast', { event: 'dm_message_deleted' }, ({ payload }) => {
    listeners.forEach((l) => l.onDmDeleted?.(payload as Record<string, unknown>));
  });
  ch.on('broadcast', { event: 'dm_chat_deleted' }, ({ payload }) => {
    const chatId = chatOf(payload);
    if (typeof chatId !== 'string') return;
    listeners.forEach((l) => {
      l.onDmGone?.(chatId);
      l.onDmChanged?.(chatId);
    });
  });
  // Reminders (Personal mode): load them again, and set the timer for the next one.
  ch.on('broadcast', { event: 'reminders_changed' }, () => listeners.forEach((l) => l.onReminders?.()));
  // Chat extras (step 8): seen, typing, reactions, a message changed. A changed task chat message may be the newest
  // one, which the list of chats shows, so the tasks load again too (a personal chat's list hears 'dm_changed').
  for (const event of ['chat_seen', 'chat_typing', 'chat_reaction', 'chat_edited']) {
    ch.on('broadcast', { event }, ({ payload }) => {
      const data = (payload ?? {}) as Record<string, unknown>;
      listeners.forEach((l) => l.onChatEvent?.(event, data));
      if (event === 'chat_edited' && typeof data.task_id === 'string') tellListeners();
    });
  }
  ch.subscribe((status, err) => {
    if (channel !== ch) return;
    if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
      // Back after a break (lost connection, closed channel), or there at last (the app was opened without internet):
      // changes may have been missed, so load again.
      if (joinedBefore || failedBefore) {
        tellListeners();
        listeners.forEach((l) => l.onResync?.());
      }
      joinedBefore = true;
      failedBefore = false;
      joinedAt = Date.now();
      return;
    }
    failedBefore = true;
    if (status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR && /unauthori[sz]ed|permission/i.test(err?.message ?? '')) {
      // Supabase said no: the rules aren't in the database yet. Retrying won't help (the next page load tries again);
      // the page still loads the tasks again whenever you come back to it.
      channel = null;
      void supabase!.removeChannel(ch);
      return;
    }
    if (status === REALTIME_SUBSCRIBE_STATES.CLOSED) {
      // Closed from Supabase's side (our own closes never get here), e.g. the login ran out before it could be
      // renewed. It won't come back by itself, so open a fresh one in a moment (waiting longer each time).
      channel = null;
      if (Date.now() - joinedAt > RETRY_MAX_MS) retries = 0; // it had been fine for a while
      const wait = Math.min(RETRY_FIRST_MS * 2 ** retries, RETRY_MAX_MS);
      retries++;
      retryTimer = setTimeout(() => {
        if (!channel && users > 0 && channelUser === userId) connect(userId);
      }, wait);
    }
    // A lost connection or a slow join (CHANNEL_ERROR, TIMED_OUT) comes back on its own: Supabase retries.
  });
}

function stop() {
  clearTimeout(closeTimer);
  clearTimeout(retryTimer);
  const ch = channel;
  channel = null;
  channelUser = null;
  joinedBefore = false;
  failedBefore = false;
  retries = 0;
  if (ch) {
    const done: Promise<unknown> = supabase!.removeChannel(ch).finally(() => {
      if (closing === done) closing = null;
    });
    closing = done;
  }
}

/** Calls `onChange` whenever one of your team tasks changes (on any device). Returns a function that stops it. */
export function watchTeamTasks(userId: string, onChange: () => void): () => void {
  return watchChannel(userId, { onChange });
}

/**
 * Calls `onMessage` with each new chat message on your team tasks (yours too, from your other devices),
 * and `onResync` when the connection is back after a break. Returns a function that stops it.
 */
export function watchTaskMessages(
  userId: string,
  onMessage: (payload: Record<string, unknown>) => void,
  onResync: () => void,
): () => void {
  return watchChannel(userId, { onMessage, onResync });
}

/** Calls `onDeleted` when messages in a task's chat were deleted. Returns a function that stops it. */
export function watchDeletedMessages(userId: string, onDeleted: (payload: Record<string, unknown>) => void): () => void {
  return watchChannel(userId, { onMessagesDeleted: onDeleted });
}

/**
 * Calls `onFiles` with a task's id whenever its files change (added or removed, by anyone on it), and `onResync`
 * when the connection is back after a break. Returns a function that stops it.
 */
export function watchTaskFiles(userId: string, onFiles: (taskId: string) => void, onResync: () => void): () => void {
  return watchChannel(userId, { onFiles, onResync });
}

/**
 * Calls `onNotify` whenever your notifications change (a new one, or read on another device), and `onResync`
 * when the connection is back after a break. Returns a function that stops it.
 */
export function watchNotifications(userId: string, onNotify: () => void, onResync: () => void): () => void {
  return watchChannel(userId, { onNotify, onResync });
}

/**
 * Personal chats, live: `onDm` with each new message (yours too, from your other devices), `onDmChanged` when a
 * chat was read on another device or its files changed, `onDmFiles` when its files changed, `onDmDeleted` when a
 * message was deleted, `onDmGone` when you deleted a whole chat on another device, and `onResync` when the
 * connection is back after a break. Returns a function that stops it.
 */
export function watchDms(
  userId: string,
  handlers: Pick<Listener, 'onDm' | 'onDmChanged' | 'onDmFiles' | 'onDmDeleted' | 'onDmGone' | 'onResync'>,
): () => void {
  return watchChannel(userId, { ...handlers });
}

/** Your reminders, live: `onReminders` when they changed on any of your devices. Returns a function that stops it. */
export function watchReminders(userId: string, onReminders: () => void, onResync: () => void): () => void {
  return watchChannel(userId, { onReminders, onResync });
}

/**
 * Chat extras, live (any chat: the caller picks its own): someone read your messages, is typing, reacted, or changed
 * a message. Returns a function that stops it.
 */
export function watchChatEvents(userId: string, onChatEvent: (event: string, payload: Record<string, unknown>) => void): () => void {
  return watchChannel(userId, { onChatEvent });
}

function watchChannel(userId: string, listener: Listener): () => void {
  if (!supabase) return () => {};
  listeners.add(listener);
  users++;
  clearTimeout(closeTimer);
  if (channelUser !== userId) {
    if (channelUser) stop(); // someone else logged in on this page
    channelUser = userId;
    // If the old channel with this name is still closing, wait for it: Supabase would hand it back.
    const start = () => {
      if (channelUser === userId && users > 0 && !channel) connect(userId);
    };
    if (closing) void closing.then(start, start);
    else start();
  }
  return () => {
    listeners.delete(listener);
    users = Math.max(0, users - 1);
    if (users > 0) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (users === 0) stop();
    }, KEEP_OPEN_MS);
  };
}

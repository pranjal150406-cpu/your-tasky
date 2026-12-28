// Team mode: the chat on each team task, between the team owner and the member doing it
// (see "Task chat" in supabase/schema.sql). The database decides who may read and write what;
// these are just the calls. New messages arrive live through the channel in services/teamTasks.ts.
import type { ChatMessage, Reaction } from '../types';
import { EXTRAS_MISSING, reactionsFrom } from '../utils/chat';
import { supabase } from './supabase';
import { fail as teamFail } from './teams';
import { watchTaskMessages } from './teamTasks';

type Client = NonNullable<typeof supabase>;

/** How many messages one load brings (the newest first; "Show earlier messages" loads the ones before). */
export const CHAT_PAGE = 50;
/** The longest message the database takes. */
export const CHAT_MAX = 2000;

interface MessageRow {
  id: string;
  task_id?: string;
  member_id: string;
  member_name: string;
  sender_id: string | null;
  sender_name: string;
  body: string;
  created_at: string;
  member_sees: boolean;
  /** Missing until schema.sql is run again for files (step 4): then every message is typed text. */
  kind?: 'text' | 'file';
  file_id?: string | null;
  file_path?: string | null;
  file_mime?: string | null;
  file_size?: number | string | null;
  /** Chat extras (step 8; missing until schema.sql is run again): your message was read, when it was changed, reactions. */
  seen?: boolean | null;
  edited_at?: string | null;
  reactions?: unknown;
  /** Its sender deleted it for everyone (missing until schema.sql is run again: 26 Dec 2026). */
  deleted?: boolean | null;
}

function fromRow(r: MessageRow, taskId: string): ChatMessage {
  return {
    id: r.id,
    taskId: r.task_id ?? taskId,
    memberId: r.member_id,
    memberName: r.member_name,
    senderId: r.sender_id,
    senderName: r.sender_name,
    body: r.body,
    // Postgres sends "2026-12-19T06:00:00.123456+00:00"; the app compares times as ISO strings, so normalise.
    createdAt: new Date(r.created_at).toISOString(),
    memberSees: r.member_sees,
    // "Ann added report.pdf": the text is the file's name; no file any more once it was removed.
    file:
      r.kind === 'file'
        ? {
            id: r.file_id ?? null,
            path: r.file_path ?? null,
            name: r.body,
            mime: r.file_mime ?? null,
            size: r.file_size == null ? null : Number(r.file_size),
          }
        : null,
    seen: r.seen === true,
    editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
    reactions: reactionsFrom(r.reactions),
    deleted: r.deleted === true,
  };
}

/** Messages deleted (the database's 'task_message_deleted'): for everyone, or just for you (on another device). */
export function deletedFromEvent(payload: Record<string, unknown>): { taskId: string; ids: string[]; justMe: boolean } | null {
  const { task_id: taskId, ids, just_me: justMe } = payload;
  if (typeof taskId !== 'string' || !Array.isArray(ids)) return null;
  return { taskId, ids: ids.filter((id): id is string => typeof id === 'string'), justMe: justMe === true };
}

/** A message that came in live (the database's 'task_message'), or null if it doesn't look like one. */
export function messageFromEvent(payload: Record<string, unknown>): ChatMessage | null {
  const r = payload as Partial<MessageRow>;
  if (typeof r.id !== 'string' || typeof r.task_id !== 'string' || typeof r.body !== 'string' || typeof r.created_at !== 'string') {
    return null;
  }
  return fromRow(
    {
      id: r.id,
      member_id: r.member_id ?? '',
      member_name: r.member_name ?? 'Someone',
      sender_id: r.sender_id ?? null,
      sender_name: r.sender_name ?? 'Someone',
      body: r.body,
      created_at: r.created_at,
      member_sees: r.member_sees ?? true,
      kind: r.kind,
      file_id: r.file_id,
      file_path: r.file_path,
      file_mime: r.file_mime,
      file_size: r.file_size,
    },
    r.task_id,
  );
}

function fail(error: { message: string; code?: string }, client: Client): never {
  // The functions aren't there: schema.sql hasn't been run since the chat was added (Team mode step 5).
  if (error.code === 'PGRST202' || error.code === '42883') {
    throw new Error('Chat isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
  }
  return teamFail(error, client);
}

/** The function isn't in the database (schema.sql not run again since it came). */
const missing = (error: { code?: string }) => error.code === 'PGRST202' || error.code === '42883';

/** Reactions and editing need schema.sql run again (since chat extras, step 8). */
function failExtras(error: { message: string; code?: string }, client: Client): never {
  if (missing(error)) throw new Error(EXTRAS_MISSING);
  return teamFail(error, client);
}

function cloudTaskChat(client: Client) {
  return {
    /**
     * A task's messages, oldest first: the newest CHAT_PAGE of them, or the ones before `olderThan`
     * (the id of the oldest message you have). `more`: there are older ones still.
     */
    async list(taskId: string, olderThan?: string): Promise<{ messages: ChatMessage[]; more: boolean }> {
      const { data, error } = await client.rpc('task_chat', { task: taskId, older_than: olderThan ?? null, max_rows: CHAT_PAGE });
      if (error) fail(error, client);
      const rows = (data ?? []) as MessageRow[];
      return { messages: rows.map((r) => fromRow(r, taskId)).reverse(), more: rows.length === CHAT_PAGE };
    },

    /** Sends a message; resolves to it as saved (the database trims spaces at the start and end). */
    async send(taskId: string, body: string, signal: AbortSignal): Promise<{ id: string; body: string; createdAt: string }> {
      const { data, error } = await client.rpc('send_task_message', { task: taskId, message: body }).abortSignal(signal);
      if (error) fail(error, client);
      const row = (data as { id: string; body: string; created_at: string }[] | null)?.[0];
      if (!row) throw new Error('The message wasn’t saved. Try again.');
      return { id: row.id, body: row.body, createdAt: new Date(row.created_at).toISOString() };
    },

    /**
     * Deletes messages of one task's chat: just for you (anyone's), or for everyone (your own typed ones: "This message
     * was deleted" shows instead). All of them, or none. A file sent goes with taskFileService.remove().
     */
    async deleteMessages(messageIds: string[], forEveryone: boolean): Promise<void> {
      const { error } = await client.rpc('delete_task_messages', { messages: messageIds, for_everyone: forEveryone });
      if (!error) return;
      if (missing(error)) {
        throw new Error('Deleting messages in task chats isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
      }
      teamFail(error, client);
    },

    /** Marks the chat read up to now (your unread number for it goes to 0, on all your devices). */
    async markRead(taskId: string): Promise<void> {
      const { error } = await client.rpc('read_task_chat', { task: taskId });
      if (error) fail(error, client);
    },

    /** Adds one of your reactions to a message (adding false: takes it off). Resolves to its reactions now. */
    async react(messageId: string, emoji: string, adding: boolean): Promise<Reaction[]> {
      const { data, error } = await client.rpc('react_to_task_message', { message: messageId, reaction: emoji, adding });
      if (error) failExtras(error, client);
      return reactionsFrom(data);
    },

    /** Changes one of your messages (up to 15 minutes after sending it). Resolves to it as saved. */
    async edit(messageId: string, body: string): Promise<{ body: string; editedAt: string | null }> {
      const { data, error } = await client.rpc('edit_task_message', { message: messageId, new_text: body });
      if (error) failExtras(error, client);
      const row = (data as { body: string; edited_at: string | null }[] | null)?.[0];
      if (!row) throw new Error('The message wasn’t changed. Try again.');
      return { body: row.body, editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null };
    },

    /**
     * Tells the other person you're writing (typing false: you stopped). Nothing is saved and a failure doesn't
     * matter; resolves to false only when the database can't do it at all (then the app stops trying).
     */
    async typing(taskId: string, typing: boolean): Promise<boolean> {
      const { error } = await client.rpc('task_chat_typing', { task: taskId, typing });
      return !error || !missing(error);
    },
  };
}

export type TaskChatService = ReturnType<typeof cloudTaskChat>;

/** Chat needs cloud accounts, so with no Supabase keys this is null. */
export const taskChatService: TaskChatService | null = supabase ? cloudTaskChat(supabase) : null;

/** New messages on one task as they arrive, and a nudge when the connection is back after a break. */
export function watchChat(userId: string, taskId: string, onMessage: (m: ChatMessage) => void, onResync: () => void) {
  return watchTaskMessages(
    userId,
    (payload) => {
      const m = messageFromEvent(payload);
      if (m && m.taskId === taskId) onMessage(m);
    },
    onResync,
  );
}

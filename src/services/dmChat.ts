// Team mode: personal chats between two people who are in a team together (see "Personal chats" in
// supabase/schema.sql). Only the two of them can read a chat: the database checks that on every call, these are
// just the calls. New messages arrive live through the channel in services/teamTasks.ts ('dm_message').
// Files go in the same private bucket as task files, so uploading and opening them works the same way.
import type { ChatLast, DmChat, DmFile, DmMessage, DmPerson, Reaction } from '../types';
import { EXTRAS_MISSING, reactionsFrom } from '../utils/chat';
import { supabase } from './supabase';
import { CHAT_PAGE } from './taskChat';
import { taskFileService, type PlacedFile } from './taskFiles';
import { fail as teamFail } from './teams';

type Client = NonNullable<typeof supabase>;

/** The database hasn't got personal chats yet (schema.sql not run again since step 6). */
export class DmMissingError extends Error {
  constructor() {
    super('Personal chats aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
    this.name = 'DmMissingError';
  }
}

function fail(error: { message: string; code?: string }, client: Client): never {
  if (error.code === 'PGRST202' || error.code === '42883') throw new DmMissingError();
  return teamFail(error, client);
}

/** Deleting needs schema.sql run again (since personal chats got deleting). */
const DELETE_MISSING = 'Deleting in chats isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';
function failDelete(error: { message: string; code?: string }, client: Client): never {
  if (error.code === 'PGRST202' || error.code === '42883') throw new Error(DELETE_MISSING);
  return teamFail(error, client);
}

/** Reactions and editing need schema.sql run again (since chat extras, step 8). */
function failExtras(error: { message: string; code?: string }, client: Client): never {
  if (error.code === 'PGRST202' || error.code === '42883') throw new Error(EXTRAS_MISSING);
  return teamFail(error, client);
}

// Postgres sends "2026-12-21T06:00:00.123456+00:00"; the app compares times as ISO strings, so normalise.
const iso = (v: string) => new Date(v).toISOString();

interface ChatRow {
  id: string;
  other_id: string | null;
  other_name: string;
  other_gone: boolean;
  can_write: boolean;
  teams: string | null;
  last_at: string | null;
  last_body: string | null;
  last_kind: string | null;
  last_sender_id: string | null;
  last_sender_name: string | null;
  unread: number;
  file_count: number;
  created_at: string;
}

function chatFromRow(r: ChatRow): DmChat {
  const last: ChatLast | null = r.last_at
    ? {
        at: iso(r.last_at),
        body: r.last_body ?? '',
        kind: r.last_kind === 'file' || r.last_kind === 'deleted' ? r.last_kind : 'text',
        senderId: r.last_sender_id,
        senderName: r.last_sender_name ?? 'Someone',
      }
    : null;
  return {
    id: r.id,
    otherId: r.other_id,
    otherName: r.other_name,
    otherGone: Boolean(r.other_gone),
    canWrite: Boolean(r.can_write),
    teams: r.teams,
    last,
    unread: Number(r.unread) || 0,
    fileCount: Number(r.file_count) || 0,
    createdAt: iso(r.created_at),
  };
}

interface MessageRow {
  id: string;
  chat_id: string;
  sender_id: string | null;
  sender_name: string;
  body: string;
  created_at: string;
  kind: string;
  file_id: string | null;
  file_path: string | null;
  file_mime: string | null;
  file_size: number | string | null;
  /** Deleted for everyone by its sender (missing before schema.sql had deleting). */
  deleted?: boolean | null;
  /** Chat extras (step 8; missing until schema.sql is run again): your message was read, when it was changed, reactions. */
  seen?: boolean | null;
  edited_at?: string | null;
  reactions?: unknown;
}

function messageFromRow(r: MessageRow): DmMessage {
  const deleted = Boolean(r.deleted);
  return {
    id: r.id,
    chatId: r.chat_id,
    senderId: r.sender_id,
    senderName: r.sender_name,
    body: deleted ? '' : r.body,
    createdAt: iso(r.created_at),
    // A file sent: the text is its name; no file any more once its sender removed it.
    file:
      r.kind === 'file' && !deleted
        ? { id: r.file_id, path: r.file_path, name: r.body, mime: r.file_mime, size: r.file_size == null ? null : Number(r.file_size) }
        : null,
    ...(deleted ? { deleted } : {}),
    seen: r.seen === true,
    editedAt: r.edited_at && !deleted ? iso(r.edited_at) : null,
    reactions: deleted ? [] : reactionsFrom(r.reactions),
  };
}

/** A message deleted (the database's 'dm_message_deleted'): for everyone, or just for you (on another device). */
export function dmDeletedFromEvent(payload: Record<string, unknown>): { chatId: string; id: string; justMe: boolean } | null {
  const { chat_id: chatId, id, just_me: justMe } = payload as { chat_id?: unknown; id?: unknown; just_me?: unknown };
  if (typeof chatId !== 'string' || typeof id !== 'string') return null;
  return { chatId, id, justMe: justMe === true };
}

/** A message that came in live (the database's 'dm_message'), or null if it doesn't look like one. */
export function dmMessageFromEvent(payload: Record<string, unknown>): DmMessage | null {
  const r = payload as Partial<MessageRow>;
  if (typeof r.id !== 'string' || typeof r.chat_id !== 'string' || typeof r.body !== 'string' || typeof r.created_at !== 'string') {
    return null;
  }
  return messageFromRow({
    id: r.id,
    chat_id: r.chat_id,
    sender_id: r.sender_id ?? null,
    sender_name: r.sender_name ?? 'Someone',
    body: r.body,
    created_at: r.created_at,
    kind: r.kind ?? 'text',
    file_id: r.file_id ?? null,
    file_path: r.file_path ?? null,
    file_mime: r.file_mime ?? null,
    file_size: r.file_size ?? null,
  });
}

interface FileRow {
  id: string;
  path: string;
  name: string;
  mime: string;
  size: number | string;
  uploaded_by: string | null;
  uploader_name: string;
  added_at: string;
  can_remove: boolean;
}

function cloudDms(client: Client) {
  /** Removes a file you sent: from Storage first, then the database forgets it (its line isn't shown any more). */
  async function removeFile(file: Pick<DmFile, 'id' | 'path'>): Promise<void> {
    await taskFileService!.unstore(file.path);
    const { error } = await client.rpc('remove_dm_file', { file: file.id });
    if (error) fail(error, client);
  }

  return {
    /** Your chats, newest message first. */
    async chats(): Promise<DmChat[]> {
      const { data, error } = await client.rpc('my_dm_chats');
      if (error) fail(error, client);
      return ((data ?? []) as ChatRow[]).map(chatFromRow);
    },

    /** Everyone in a team with you (for "New chat"), by name. */
    async people(): Promise<DmPerson[]> {
      const { data, error } = await client.rpc('dm_people');
      if (error) fail(error, client);
      return ((data ?? []) as { id: string; name: string; teams: string; chat_id: string | null }[]).map((r) => ({
        id: r.id,
        name: r.name,
        teams: r.teams,
        chatId: r.chat_id,
      }));
    },

    /** Your chat with someone: the one you have, or a new one. Resolves to its id. */
    async start(personId: string): Promise<string> {
      const { data, error } = await client.rpc('start_dm', { person: personId });
      if (error) fail(error, client);
      if (typeof data !== 'string') throw new Error('The chat couldn’t be opened. Try again.');
      return data;
    },

    /** A chat's messages, oldest first: the newest CHAT_PAGE, or the ones before `olderThan`. `more`: older ones left. */
    async list(chatId: string, olderThan?: string): Promise<{ messages: DmMessage[]; more: boolean }> {
      const { data, error } = await client.rpc('dm_messages', { chat: chatId, older_than: olderThan ?? null, max_rows: CHAT_PAGE });
      if (error) fail(error, client);
      const rows = (data ?? []) as MessageRow[];
      return { messages: rows.map(messageFromRow).reverse(), more: rows.length === CHAT_PAGE };
    },

    /** Sends a message; resolves to it as saved (the database trims spaces at the start and end). */
    async send(chatId: string, body: string, signal: AbortSignal): Promise<{ id: string; body: string; createdAt: string }> {
      const { data, error } = await client.rpc('send_dm', { chat: chatId, message: body }).abortSignal(signal);
      if (error) fail(error, client);
      const row = (data as { id: string; body: string; created_at: string }[] | null)?.[0];
      if (!row) throw new Error('The message wasn’t saved. Try again.');
      return { id: row.id, body: row.body, createdAt: iso(row.created_at) };
    },

    /** Marks the chat read up to now (its number goes, on all your devices, and its notification too). */
    async markRead(chatId: string): Promise<void> {
      const { error } = await client.rpc('read_dm', { chat: chatId });
      if (error) fail(error, client);
    },

    /** The chat's files, oldest first. */
    async files(chatId: string): Promise<DmFile[]> {
      const { data, error } = await client.rpc('dm_files', { chat: chatId });
      if (error) fail(error, client);
      return ((data ?? []) as FileRow[]).map((r) => ({
        id: r.id,
        chatId,
        path: r.path,
        name: r.name,
        mime: r.mime,
        size: Number(r.size),
        uploadedBy: r.uploaded_by,
        uploaderName: r.uploader_name,
        addedAt: iso(r.added_at),
        canRemove: Boolean(r.can_remove),
      }));
    },

    /** Sending a file, step 1: checks it (type, size, limits) and makes its place. */
    async startFile(chatId: string, name: string, size: number): Promise<PlacedFile> {
      const { data, error } = await client.rpc('new_dm_file', { chat: chatId, file_name: name, file_size: size });
      if (error) fail(error, client);
      const row = (data as PlacedFile[] | null)?.[0];
      if (!row) throw new Error('The file couldn’t be sent. Try again.');
      return row;
    },

    /** Step 2: the upload itself (the same as a task's file). */
    putFile(placed: PlacedFile, file: File, onProgress: (loaded: number) => void, signal: AbortSignal): Promise<void> {
      return taskFileService!.put(placed, file, onProgress, signal, 'You can’t send files in this chat any more.');
    },

    /** Step 3: the file is there, so it shows in the chat. */
    async finishFile(fileId: string): Promise<{ messageId: string; createdAt: string } | null> {
      const { data, error } = await client.rpc('dm_file_added', { file: fileId });
      if (error) fail(error, client);
      const row = (data as { message_id: string; created_at: string }[] | null)?.[0];
      return row ? { messageId: row.message_id, createdAt: iso(row.created_at) } : null;
    },

    removeFile,

    /**
     * Deletes the whole chat, only for you: it goes from your list, with its messages and files up to now. The other
     * person keeps theirs; a new message brings it back to your list with only what comes after.
     */
    async deleteChat(chatId: string): Promise<void> {
      const { error } = await client.rpc('delete_dm_chat', { chat: chatId });
      if (error) failDelete(error, client);
    },

    /**
     * Deletes one message: just for you (any message), or for everyone (one of yours: "This message was deleted"
     * shows instead). A file you sent is removed from Storage first, the same as removing it from the Files panel.
     */
    async deleteMessage(message: Pick<DmMessage, 'id' | 'file'>, forEveryone: boolean): Promise<void> {
      if (forEveryone && message.file?.id && message.file.path) {
        await removeFile({ id: message.file.id, path: message.file.path });
      }
      const { error } = await client.rpc('delete_dm_message', { message: message.id, for_everyone: forEveryone });
      if (error) failDelete(error, client);
    },

    /** Adds one of your reactions to a message (adding false: takes it off). Resolves to its reactions now. */
    async react(messageId: string, emoji: string, adding: boolean): Promise<Reaction[]> {
      const { data, error } = await client.rpc('react_to_dm_message', { message: messageId, reaction: emoji, adding });
      if (error) failExtras(error, client);
      return reactionsFrom(data);
    },

    /** Changes one of your messages (up to 15 minutes after sending it). Resolves to it as saved. */
    async edit(messageId: string, body: string): Promise<{ body: string; editedAt: string | null }> {
      const { data, error } = await client.rpc('edit_dm_message', { message: messageId, new_text: body });
      if (error) failExtras(error, client);
      const row = (data as { body: string; edited_at: string | null }[] | null)?.[0];
      if (!row) throw new Error('The message wasn’t changed. Try again.');
      return { body: row.body, editedAt: row.edited_at ? iso(row.edited_at) : null };
    },

    /** Tells the other person you're writing (or stopped). Resolves to false only when the database can't at all. */
    async typing(chatId: string, typing: boolean): Promise<boolean> {
      const { error } = await client.rpc('dm_typing', { chat: chatId, typing });
      return !error || !(error.code === 'PGRST202' || error.code === '42883');
    },
  };
}

export type DmService = ReturnType<typeof cloudDms>;

/** Chats need cloud accounts, so with no Supabase keys this is null. */
export const dmService: DmService | null = supabase ? cloudDms(supabase) : null;

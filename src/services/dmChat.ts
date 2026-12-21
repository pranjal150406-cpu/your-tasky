// Team mode: personal chats between two people who are in a team together (see "Personal chats" in
// supabase/schema.sql). Only the two of them can read a chat: the database checks that on every call, these are
// just the calls. New messages arrive live through the channel in services/teamTasks.ts ('dm_message').
// Files go in the same private bucket as task files, so uploading and opening them works the same way.
import type { ChatLast, DmChat, DmFile, DmMessage, DmPerson } from '../types';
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
        kind: r.last_kind === 'file' ? 'file' : 'text',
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
}

function messageFromRow(r: MessageRow): DmMessage {
  return {
    id: r.id,
    chatId: r.chat_id,
    senderId: r.sender_id,
    senderName: r.sender_name,
    body: r.body,
    createdAt: iso(r.created_at),
    // A file sent: the text is its name; no file any more once its sender removed it.
    file:
      r.kind === 'file'
        ? { id: r.file_id, path: r.file_path, name: r.body, mime: r.file_mime, size: r.file_size == null ? null : Number(r.file_size) }
        : null,
  };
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
    async send(chatId: string, body: string): Promise<{ id: string; body: string; createdAt: string }> {
      const { data, error } = await client.rpc('send_dm', { chat: chatId, message: body });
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

    /** Removes a file you sent: from Storage first, then the database forgets it (its line stays, marked removed). */
    async removeFile(file: Pick<DmFile, 'id' | 'path'>): Promise<void> {
      await taskFileService!.unstore(file.path);
      const { error } = await client.rpc('remove_dm_file', { file: file.id });
      if (error) fail(error, client);
    },
  };
}

export type DmService = ReturnType<typeof cloudDms>;

/** Chats need cloud accounts, so with no Supabase keys this is null. */
export const dmService: DmService | null = supabase ? cloudDms(supabase) : null;

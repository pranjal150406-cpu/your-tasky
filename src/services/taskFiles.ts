// Team mode: files on team tasks (see "Files on tasks" in supabase/schema.sql). The files are in a private
// Supabase Storage bucket; the database decides who may add, open or remove each one, these are just the calls.
// An upload takes three steps: start() makes its place (and checks the type, size and limits), put() sends the
// file there (reporting progress), finish() shows it to the people on the task
// (with a line in the chat, if it was sent there).
import type { TaskFile } from '../types';
import { FILE_TYPES_TEXT } from '../utils/files';
import { gotNoAnswer } from './internet';
import { supabase, supabaseKey, supabaseUrl } from './supabase';
import { fail as teamFail } from './teams';

type Client = NonNullable<typeof supabase>;

const BUCKET = 'task-files';
/** How long a link to open or download a file works. */
const LINK_SECONDS = 10 * 60;
const NOT_SET_UP = 'Files aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';
const OFFLINE = 'Can’t reach the server. Check your internet connection and try again.';

/**
 * Where a file was added: the task's chat (it shows there and in Files), its Files section, or the window for giving
 * a new task (these two: only in Files).
 */
export type FilePlace = 'chat' | 'files' | 'new_task';

/** Where a file goes: made by start(). */
export interface PlacedFile {
  id: string;
  path: string;
  mime: string;
}

interface FileRow {
  id: string;
  path: string;
  name: string;
  mime: string;
  size: number | string;
  from_owner: boolean;
  member_id: string | null;
  uploaded_by: string | null;
  uploader_name: string;
  added_at: string;
  can_remove: boolean;
  member_sees: boolean;
}

function fromRow(r: FileRow, taskId: string): TaskFile {
  return {
    id: r.id,
    taskId,
    path: r.path,
    name: r.name,
    mime: r.mime,
    size: Number(r.size),
    fromOwner: r.from_owner,
    memberId: r.member_id,
    uploadedBy: r.uploaded_by,
    uploaderName: r.uploader_name,
    addedAt: new Date(r.added_at).toISOString(),
    canRemove: r.can_remove,
    memberSees: r.member_sees,
  };
}

/** The database functions aren't there: schema.sql hasn't been run since files were added (Team mode step 4). */
const missing = (code?: string) => code === 'PGRST202' || code === '42883';

function fail(error: { message: string; code?: string }, client: Client): never {
  if (missing(error.code)) throw new Error(NOT_SET_UP);
  return teamFail(error, client);
}

/** What Storage said, in plain words. */
function storageProblem(status: number, body: { error?: string; message?: string }, denied: string): string {
  const text = `${body.error ?? ''} ${body.message ?? ''}`;
  if (status === 413 || /maximum allowed size|too large/i.test(text)) return 'It’s bigger than 10 MB, the most a file can be.';
  if (status === 415 || /mime type|invalid_mime/i.test(text)) return `Only ${FILE_TYPES_TEXT} can be added.`;
  if (/bucket not found/i.test(text)) return NOT_SET_UP;
  if (/quota/i.test(text)) return 'There’s no room left for files in this app. Ask its owner to make some.';
  if (status === 401 || status === 403 || /row-level security|unauthori[sz]ed/i.test(text)) return denied;
  return `The upload didn’t work (${body.message || body.error || `error ${status}`}).`;
}

function cloudTaskFiles(client: Client) {
  /** Takes a stored file out of Storage (personal chats' files too: they're in the same bucket). */
  async function unstore(path: string): Promise<void> {
    const { error } = await client.storage.from(BUCKET).remove([path]);
    if (error) throw new Error(gotNoAnswer(error.message) ? OFFLINE : `The file couldn’t be removed (${error.message}).`);
  }

  return {
    /** A task's files that you can see, oldest first. */
    async list(taskId: string): Promise<TaskFile[]> {
      const { data, error } = await client.rpc('task_files', { task: taskId });
      if (error) fail(error, client);
      return ((data ?? []) as FileRow[]).map((r) => fromRow(r, taskId));
    },

    /** Step 1: checks the file (type, size, the task's limits) and makes its place. */
    async start(taskId: string, name: string, size: number): Promise<PlacedFile> {
      const { data, error } = await client.rpc('new_task_file', { task: taskId, file_name: name, file_size: size });
      if (error) fail(error, client);
      const row = (data as PlacedFile[] | null)?.[0];
      if (!row) throw new Error('The file couldn’t be added. Try again.');
      return row;
    },

    /**
     * Step 2: sends the file to its place, calling onProgress with the bytes sent so far.
     * (Not through supabase-js: it can't report progress, which matters for 10 MB on a phone.)
     * `denied`: what to say when Storage says no (personal chats say it their own way).
     */
    async put(
      placed: PlacedFile,
      file: File,
      onProgress: (loaded: number) => void,
      signal: AbortSignal,
      denied = 'You can’t add files to this task any more. It may have been deleted or finished.',
    ): Promise<void> {
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('You’re logged out. Log in again, then add the file.');
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${supabaseUrl}/storage/v1/object/${BUCKET}/${placed.path}`);
        xhr.setRequestHeader('authorization', `Bearer ${token}`);
        xhr.setRequestHeader('apikey', supabaseKey);
        xhr.setRequestHeader('x-upsert', 'false');
        xhr.setRequestHeader('cache-control', 'max-age=3600');
        xhr.setRequestHeader('content-type', placed.mime);
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) return resolve();
          let body: { error?: string; message?: string; statusCode?: string } = {};
          try {
            body = JSON.parse(xhr.responseText);
          } catch {
            // not JSON: the status says enough
          }
          // Already there: an earlier try got through, only its answer was lost. Nobody else can use this place.
          if (xhr.status === 409 || /already exists|duplicate/i.test(`${body.error} ${body.message}`)) return resolve();
          reject(new Error(storageProblem(Number(body.statusCode) || xhr.status, body, denied)));
        };
        xhr.onerror = () => reject(new Error('The upload stopped. Check your internet connection and try again.'));
        xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
        if (signal.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(file);
      });
    },

    /** Step 3: shows the file to the people on the task. Resolves to its chat line (null without one). */
    async finish(fileId: string, place: FilePlace): Promise<{ messageId: string; createdAt: string } | null> {
      const plain = { file: fileId }; // without a place, it goes in the chat too
      let { data, error } = await client.rpc('task_file_added', place === 'chat' ? plain : { ...plain, place });
      // The database is from before places (schema.sql hasn't been run since): the file still goes up, with a chat line.
      if (error && missing(error.code) && place !== 'chat') ({ data, error } = await client.rpc('task_file_added', plain));
      if (error) fail(error, client);
      const row = (data as { message_id: string; created_at: string }[] | null)?.[0];
      return row ? { messageId: row.message_id, createdAt: new Date(row.created_at).toISOString() } : null;
    },

    /** Removes a file: from Storage first, then the database forgets it (its line in the chat isn't shown any more). */
    async remove(file: Pick<TaskFile, 'id' | 'path'>): Promise<void> {
      await unstore(file.path);
      const forget = await client.rpc('remove_task_file', { file: file.id });
      if (forget.error) fail(forget.error, client);
    },

    unstore,

    /** A link to the file that works for 10 minutes. With `download`, it downloads under that name instead of opening. */
    async url(path: string, download?: string): Promise<string> {
      const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS, download ? { download } : undefined);
      if (error || !data) {
        const why = error?.message ?? '';
        if (gotNoAnswer(why)) throw new Error(OFFLINE);
        if (/not found/i.test(why)) throw new Error('This file isn’t there any more. It may have been removed.');
        throw new Error(`The file couldn’t be opened (${why || 'no link'}).`);
      }
      return data.signedUrl;
    },

    /**
     * Owner only, just before deleting tasks or a team: removes their stored files (the database can't).
     * If that fails, nothing should be deleted, so it throws.
     */
    async removeStored(of: { taskIds?: string[]; teamId?: string }): Promise<void> {
      const { data, error } = await client.rpc('task_file_paths', { task_ids: of.taskIds ?? null, team: of.teamId ?? null });
      if (error) {
        if (missing(error.code)) return; // the database is from before files: there are none
        fail(error, client);
      }
      const paths = ((data ?? []) as { path: string }[]).map((r) => r.path);
      for (let i = 0; i < paths.length; i += 100) {
        const { error: removeError } = await client.storage.from(BUCKET).remove(paths.slice(i, i + 100));
        if (removeError) {
          throw new Error(gotNoAnswer(removeError.message) ? OFFLINE : `The files couldn’t be removed, so nothing was deleted (${removeError.message}).`);
        }
      }
    },
  };
}

export type TaskFileService = ReturnType<typeof cloudTaskFiles>;

/** Files need cloud accounts, so with no Supabase keys this is null. */
export const taskFileService: TaskFileService | null = supabase ? cloudTaskFiles(supabase) : null;

import { Download, Link2, Paperclip, RotateCw, Trash2, X } from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useDmFiles, useTaskFiles, useUploads } from '../hooks/useTaskFiles';
import { addFiles, cancelUpload, dmTarget, retryUpload, type Upload } from '../services/fileUploads';
import type { DmChat, StoredFile, TaskFile, TeamTask, User } from '../types';
import { formatDateTime } from '../utils/dates';
import { FILE_ACCEPT, FILE_TYPES_TEXT, fileProblem, formatSize, previewOf } from '../utils/files';
import { linksIn } from '../utils/links';
import { downloadFile, FileIcon, useFileOpener } from './FileViewer';

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const TOUCH = '(hover: none) and (pointer: coarse)';
/** The most files a task holds (the database says the same). */
const TASK_FILES_MAX = 30;
/** …and a personal chat. */
const DM_FILES_MAX = 100;

/**
 * Files dragged in from the computer: `over` while they're above the area, `props` go on it.
 * An area inside another one (the Files panel inside the chat) keeps the drag to itself, so a file
 * dropped there is added once, not by both.
 */
export function useFileDrop(enabled: boolean, onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0); // entering a child counts as entering again
  const withFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const props = enabled
    ? {
        onDragEnter: (e: DragEvent) => {
          if (!withFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          depth.current++;
          setOver(true);
        },
        onDragOver: (e: DragEvent) => {
          if (!withFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
        },
        onDragLeave: (e: DragEvent) => {
          if (!withFiles(e)) return;
          e.stopPropagation();
          depth.current = Math.max(0, depth.current - 1);
          if (!depth.current) setOver(false);
        },
        onDrop: (e: DragEvent) => {
          if (!withFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          depth.current = 0;
          setOver(false);
          onFiles(Array.from(e.dataTransfer.files));
        },
      }
    : {};
  return { over: enabled && over, props };
}

/** The hidden file picker behind an "Add files" button. */
function Picker({ onFiles, inputRef }: { onFiles: (files: File[]) => void; inputRef: RefObject<HTMLInputElement | null> }) {
  return (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept={FILE_ACCEPT}
      hidden
      onChange={(e) => {
        const list = Array.from(e.target.files ?? []);
        e.target.value = ''; // so the same file can be picked again
        if (list.length) onFiles(list);
      }}
    />
  );
}

/** How far an upload is, 0–100. */
export const percentOf = (u: Upload) => Math.min(100, Math.round((u.loaded / Math.max(u.size, 1)) * 100));

/** A file on its way (with a bar), or one that failed (why, Try again, Remove). */
function UploadRow({ upload }: { upload: Upload }) {
  const pct = percentOf(upload);
  return (
    <li className={`file-row upload-row ${upload.error ? 'failed' : ''}`}>
      <FileIcon mime={null} name={upload.name} />
      <div className="file-main">
        <span className="file-name-text" title={upload.name}>{upload.name}</span>
        {upload.error ? (
          <span className="file-error" role="alert">Not added. {upload.error}</span>
        ) : (
          <>
            <span className="file-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${upload.name}`}>
              <span style={{ width: `${pct}%` }} />
            </span>
            <span className="file-meta">Uploading · {pct}% of {formatSize(upload.size)}</span>
          </>
        )}
      </div>
      <div className="file-actions">
        {upload.error && upload.canRetry && (
          <button type="button" className="icon-btn" onClick={() => retryUpload(upload.key)} title="Try again" aria-label={`Try again: ${upload.name}`}>
            <RotateCw size={16} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={() => cancelUpload(upload.key)}
          title={upload.error ? 'Take it off the list' : 'Stop uploading'}
          aria-label={upload.error ? `Take ${upload.name} off the list` : `Stop uploading ${upload.name}`}
        >
          <X size={16} />
        </button>
      </div>
    </li>
  );
}

interface PanelProps<F extends StoredFile> {
  /** For the heading's id (a task's or a chat's id). */
  id: string;
  /** You (your own files say "You"). */
  userId: string;
  /** The files (null while loading), and removing one. */
  list: { files: F[] | null; error: string; setError: (e: string) => void; remove: (file: F) => Promise<void> };
  uploads: Upload[];
  canAdd: boolean;
  /** No room for more (the button is off, with `fullTitle` saying why). */
  full: boolean;
  fullTitle: string;
  onAdd: (files: File[]) => void;
  /** The question before removing one. */
  confirmText: (file: F) => string;
  /** Something to add after a file's size and date. */
  note?: (file: F) => ReactNode;
  /** In the chat's panel: an ✕ that closes it. */
  onClose?: () => void;
  /** The files in parts, instead of one list. */
  groups?: FileGroup<F>[];
}

/** One part of the files in a task's window: "What you need", "Your work". */
interface FileGroup<F> {
  title: string;
  has: (file: F) => boolean;
  /** Links from the task's text, listed after the files. */
  links?: { label: string; href: string }[];
  /** New files go here: it has the "Add files" button, and shows the uploads. */
  adds: boolean;
  empty: string;
}

/**
 * A list of files: open, download, add (button, or drop them here on a computer), remove. A task's files
 * (TaskFiles below) and a personal chat's (DmFiles) look and work the same.
 */
function FilesPanel<F extends StoredFile>({ id, userId, list, uploads, canAdd, full, fullTitle, onAdd, confirmText, note, onClose, groups }: PanelProps<F>) {
  const { files, error, setError, remove } = list;
  const opener = useFileOpener();
  const inputRef = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const touch = useMediaQuery(TOUCH);
  const add = (picked: File[]) => {
    setError('');
    onAdd(picked);
  };
  const drop = useFileDrop(canAdd, add);

  async function removeFile(file: F) {
    if (!window.confirm(confirmText(file))) return;
    setError('');
    setRemoving(file.id);
    try {
      await remove(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The file couldn’t be removed.');
    } finally {
      setRemoving(null);
    }
  }

  function download(file: F) {
    setError('');
    downloadFile(file).catch((err: unknown) => setError(err instanceof Error ? err.message : 'The file couldn’t be downloaded.'));
  }

  const count = files?.length ?? 0;

  const row = (f: F) => (
      <li key={f.id} className={`file-row ${removing === f.id ? 'removing' : ''}`}>
        <FileIcon mime={f.mime} name={f.name} />
        <div className="file-main">
          <button
            type="button"
            className="file-name"
            onClick={() => opener.open(f)}
            title={previewOf(f.mime) ? `Open ${f.name}` : `Download ${f.name} (it can’t be shown here)`}
          >
            {f.name}
          </button>
          <span className="file-meta">
            {f.uploadedBy === userId ? 'You' : f.uploaderName} · {formatSize(f.size)} · {formatDateTime(f.addedAt)}
            {note?.(f)}
          </span>
        </div>
        <div className="file-actions">
          <button type="button" className="icon-btn" onClick={() => download(f)} title="Download" aria-label={`Download ${f.name}`}>
            <Download size={16} />
          </button>
          {f.canRemove && (
            <button
              type="button"
              className="icon-btn danger"
              onClick={() => void removeFile(f)}
              disabled={removing === f.id}
              title="Remove"
              aria-label={`Remove ${f.name}`}
            >
              {removing === f.id ? <span className="btn-spinner" /> : <Trash2 size={16} />}
            </button>
          )}
        </div>
      </li>
  );

  // In parts (a task's window): each with its heading and count, new files going to the one that `adds`.
  if (groups) {
    return (
      <section className={`task-files in-groups ${drop.over ? 'drop-over' : ''}`} aria-label="Files" {...drop.props}>
        {groups.map((g) => {
          const mine = files?.filter(g.has) ?? [];
          const coming = g.adds ? uploads : [];
          const links = g.links ?? [];
          return (
            <div key={g.title} className="task-files">
              <div className="task-files-head">
                <h3 className="label">
                  {g.title}
                  {files !== null && <span className="task-files-count">{mine.length + links.length}</span>}
                </h3>
                {canAdd && g.adds && (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => inputRef.current?.click()}
                      disabled={full}
                      title={full ? fullTitle : `${FILE_TYPES_TEXT}, up to 10 MB each`}
                    >
                      <Paperclip size={14} />
                      <span>Add files</span>
                    </button>
                    <Picker inputRef={inputRef} onFiles={add} />
                  </>
                )}
              </div>
              {files === null ? (
                <div className="task-files-loading">
                  <span className="btn-spinner" />
                </div>
              ) : mine.length || coming.length || links.length ? (
                <ul className="file-list">
                  {mine.map(row)}
                  {coming.map((u) => (
                    <UploadRow key={u.key} upload={u} />
                  ))}
                  {links.map((l) => (
                    <li key={l.href} className="file-row">
                      <span className="file-icon" aria-hidden="true">
                        <Link2 size={17} />
                      </span>
                      <div className="file-main">
                        <a className="file-name" href={l.href} target="_blank" rel="noopener noreferrer" title={l.href}>
                          {l.label}
                        </a>
                        <span className="file-meta">Link in the text</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="task-files-empty">{g.empty}</p>
              )}
            </div>
          );
        })}
        {drop.over && <div className="drop-hint" aria-hidden="true">Drop to add</div>}
        {(error || opener.error) && <p className="form-error">{error || opener.error}</p>}
        {opener.viewer}
      </section>
    );
  }
  return (
    <section className={`task-files ${drop.over ? 'drop-over' : ''}`} aria-labelledby={`files-${id}`} {...drop.props}>
      <div className="task-files-head">
        <h3 id={`files-${id}`} className="label">
          Files
          {count > 0 && <span className="task-files-count">{count}</span>}
        </h3>
        {canAdd && (
          <>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => inputRef.current?.click()}
              disabled={full}
              title={full ? fullTitle : `${FILE_TYPES_TEXT}, up to 10 MB each`}
            >
              <Paperclip size={14} />
              <span>Add files</span>
            </button>
            <Picker inputRef={inputRef} onFiles={add} />
          </>
        )}
        {onClose && (
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the files" title="Close (Esc)">
            <X size={18} />
          </button>
        )}
      </div>

      {files === null ? (
        <div className="task-files-loading">
          <span className="btn-spinner" />
        </div>
      ) : count || uploads.length ? (
        <ul className="file-list">
          {files.map(row)}
          {uploads.map((u) => (
            <UploadRow key={u.key} upload={u} />
          ))}
        </ul>
      ) : (
        <p className="task-files-empty">
          {canAdd
            ? `No files yet. ${touch ? '' : 'Drop them here, or press Add files. '}${FILE_TYPES_TEXT}, up to 10 MB each.`
            : 'No files.'}
        </p>
      )}

      {drop.over && <div className="drop-hint" aria-hidden="true">Drop to add</div>}
      {(error || opener.error) && <p className="form-error">{error || opener.error}</p>}
      {opener.viewer}
    </section>
  );
}

/**
 * A team task's files, in its window (the owner's and the member's) and in the chat's Files panel. Uploads carry
 * on if the window is closed; they show here and on the card (one sent in the chat, there too). `onClose`: in the chat's panel, an ✕.
 */
export default function TaskFiles({ task, user, onClose, groups }: { task: TeamTask; user: User; onClose?: () => void; groups?: FileGroup<TaskFile>[] }) {
  const list = useTaskFiles(task.id, user.id);
  const uploads = useUploads(task.id);
  const isOwner = task.ownerId === user.id;
  const doer = task.assigneeId && task.assigneeName ? firstName(task.assigneeName) : '';
  return (
      <FilesPanel
        id={task.id}
        userId={user.id}
        list={list}
        uploads={uploads}
        // The member adds files until the owner marks the task Done; the owner always can.
        canAdd={isOwner || task.status !== 'done'}
        full={(list.files?.length ?? 0) + uploads.filter((u) => !u.error).length >= TASK_FILES_MAX}
        fullTitle={`A task holds ${TASK_FILES_MAX} files at most`}
        onAdd={(picked) => addFiles(task.id, picked, 'files')}
        confirmText={(file) => {
          const whose = isOwner && !file.fromOwner && file.uploadedBy !== user.id ? ` It’s ${file.uploaderName}’s work.` : '';
          return `Remove “${file.name}”?${whose}\n\nNobody on the task will see it any more. This can’t be undone.`;
        }}
        // The owner's list: an earlier member's work that the person doing the task now can't see.
        note={(file) => isOwner && doer && !file.memberSees && <span className="file-hidden"> · {doer} can’t see this</span>}
        onClose={onClose}
        groups={groups}
      />
  );
}

/**
 * The right side of a task's window: its files in two parts, with the links from its text. The member sees what they
 * need first, then their own work; the owner the work first, then what they gave (asked by the user 26 Dec 2026).
 */
export function TaskWindowFiles({ task, user }: { task: TeamTask; user: User }) {
  const links = linksIn(task.description);
  const open = task.status !== 'done';
  if (task.ownerId !== user.id) {
    // (Files passed on from who did the task before are something you need, not your work.)
    const mine = (f: TaskFile) => !f.fromOwner && f.memberId === user.id;
    return (
      <TaskFiles
        task={task}
        user={user}
        groups={[
          { title: 'What you need', has: (f) => !mine(f), links, adds: false, empty: 'No files or links with this task.' },
          { title: 'Your work', has: mine, adds: true, empty: open ? 'Nothing here yet. Add your files, then press Submit.' : 'No files.' },
        ]}
      />
    );
  }
  return (
    <TaskFiles
      task={task}
      user={user}
      groups={[
        { title: task.assigneeName ? `${firstName(task.assigneeName)}’s work` : 'Work handed in', has: (f) => !f.fromOwner, adds: false, empty: 'No files handed in yet.' },
        { title: 'What you gave', has: (f) => f.fromOwner, links, adds: true, empty: 'No files or links yet.' },
      ]}
    />
  );
}

/** A personal chat's files, in its Files panel: both of you add them; only whoever sent one removes it. */
export function DmFiles({ chat, user, onClose }: { chat: DmChat; user: User; onClose?: () => void }) {
  const list = useDmFiles(chat.id, user.id);
  const uploads = useUploads(dmTarget(chat.id));
  return (
      <FilesPanel
        id={chat.id}
        userId={user.id}
        list={list}
        uploads={uploads}
        canAdd={chat.canWrite}
        full={(list.files?.length ?? 0) + uploads.filter((u) => !u.error).length >= DM_FILES_MAX}
        fullTitle={`A chat holds ${DM_FILES_MAX} files at most. Remove one you sent to send another.`}
        onAdd={(picked) => addFiles(dmTarget(chat.id), picked, 'chat')}
        confirmText={(file) => `Remove “${file.name}”?\n\n${firstName(chat.otherName)} won’t see it any more. This can’t be undone.`}
        onClose={onClose}
      />
  );
}

/**
 * Files picked while giving a new task (it doesn't exist yet, so they can't upload yet): they upload as soon as
 * the task is given, and show on its card while they go.
 */
export function StagedFiles({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const touch = useMediaQuery(TOUCH);

  function add(list: File[]) {
    const bad = list.filter((f) => fileProblem(f));
    setProblem(bad.map((f) => `“${f.name}”: ${fileProblem(f)}`).join(' '));
    const room = TASK_FILES_MAX - files.length;
    onChange([...files, ...list.filter((f) => !fileProblem(f)).slice(0, Math.max(room, 0))]);
  }
  const drop = useFileDrop(true, add);

  return (
    <section className={`task-files ${drop.over ? 'drop-over' : ''}`} aria-labelledby="staged-files" {...drop.props}>
      <div className="task-files-head">
        <h3 id="staged-files" className="label">
          Files <span className="optional">(optional)</span>
        </h3>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => inputRef.current?.click()} disabled={files.length >= TASK_FILES_MAX}>
          <Paperclip size={14} />
          <span>Add files</span>
        </button>
        <Picker inputRef={inputRef} onFiles={add} />
      </div>
      {files.length ? (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${f.lastModified}-${i}`} className="file-row">
              <FileIcon mime={null} name={f.name} />
              <div className="file-main">
                <span className="file-name-text" title={f.name}>{f.name}</span>
                <span className="file-meta">{formatSize(f.size)} · uploads when you give the task</span>
              </div>
              <div className="file-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onChange(files.filter((_, j) => j !== i))}
                  title="Take it off"
                  aria-label={`Take ${f.name} off`}
                >
                  <X size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="task-files-empty">
          Instructions, examples, anything that helps. {touch ? '' : 'Drop them here, or press Add files. '}
          {FILE_TYPES_TEXT}, up to 10 MB each.
        </p>
      )}
      {drop.over && <div className="drop-hint" aria-hidden="true">Drop to add</div>}
      {problem && <p className="form-error">{problem}</p>}
    </section>
  );
}

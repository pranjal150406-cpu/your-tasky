import { Download, Link2, ListChecks, Paperclip, RotateCw, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import { useBackCloses } from '../hooks/useBackCloses';
import { useInternet } from '../hooks/useInternet';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useDmFiles, useTaskFiles, useUploads } from '../hooks/useTaskFiles';
import { addFiles, cancelUpload, dmTarget, retryUpload, type Upload } from '../services/fileUploads';
import type { DmChat, StoredFile, TaskFile, TeamTask, User } from '../types';
import { formatDateTime } from '../utils/dates';
import { FILE_ACCEPT, FILE_TYPES_TEXT, fileProblem, formatSize, previewOf } from '../utils/files';
import { linksIn } from '../utils/links';
import ConfirmWindow from './ConfirmWindow';
import { fetchAhead, fetchSoon } from '../services/pictures';
import { downloadFile, FileIcon, useFileOpener } from './FileViewer';
import { FilesSkeleton } from './Skeletons';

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
          disabled={upload.arrived}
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
  /** How many there are, as far as the page knows: that many shapes stand there while they load. */
  expected: number;
  uploads: Upload[];
  canAdd: boolean;
  /** No room for more (the button is off, with `fullTitle` saying why). */
  full: boolean;
  fullTitle: string;
  onAdd: (files: File[]) => void;
  /** What deleting these means, in the question before it (under their names). */
  confirmText: (files: F[]) => string;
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
function FilesPanel<F extends StoredFile>({ id, userId, list, expected, uploads, canAdd, full, fullTitle, onAdd, confirmText, note, onClose, groups }: PanelProps<F>) {
  const { files, error, setError, remove } = list;
  const opener = useFileOpener();
  // Its pictures are fetched while you look at the list, so they open at once.
  useEffect(() => (files?.length ? fetchAhead(files) : undefined), [files]);
  const inputRef = useRef<HTMLInputElement>(null);
  // Selecting several to delete (asked by the user 26 Dec 2026): in which part of the list ('' when it isn't in parts),
  // and the ones ticked. Null: not selecting.
  const [picking, setPicking] = useState<{ part: string; ids: ReadonlySet<string> } | null>(null);
  // The question before deleting, about these; the ones already gone when it's tried again after a failure.
  const [asking, setAsking] = useState<F[] | null>(null);
  const gone = useRef(new Set<string>());
  const closeAsking = useRef<(() => boolean) | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  useBackCloses(`deleteFiles${useId()}`, asking !== null, () => {
    if (closeAsking.current) return closeAsking.current();
    setAsking(null);
    return true;
  });
  // Esc closes the question, or stops selecting: not the window or the chat these files are in.
  useEffect(() => {
    if (!asking && !picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const top = [...document.querySelectorAll('.modal-overlay')].at(-1);
      if (!asking && top && !top.contains(sectionRef.current)) return; // a window over them has it
      e.stopPropagation();
      if (asking) closeAsking.current?.();
      else setPicking(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [asking, picking]);
  const touch = useMediaQuery(TOUCH);
  const offline = !useInternet();
  /** Says so instead, without internet. */
  const needsInternet = (what: string) => {
    setError(offline ? `You’re offline. ${what} needs internet.` : '');
    return offline;
  };
  const pick = () => needsInternet('Adding a file') || inputRef.current?.click();
  const add = (picked: File[]) => needsInternet('Adding a file') || onAdd(picked);
  const drop = useFileDrop(canAdd, add);
  /** They haven't been loaded yet: shapes, or without internet why there are none. */
  const notHere = (n: number) =>
    offline ? <p className="task-files-empty">These files aren’t on this device. They come once you’re back online.</p> : !error && <FilesSkeleton n={n} />;

  function ask(which: F[]) {
    if (needsInternet('Deleting a file')) return;
    gone.current.clear();
    setAsking(which);
  }
  /** A few at a time. If one can't be deleted the window says why, and Delete tries only what's left. */
  async function removeAsked() {
    const left = (asking ?? []).filter((f) => !gone.current.has(f.id));
    let failed: unknown = null;
    for (let i = 0; i < left.length; i += 4) {
      const done = await Promise.allSettled(left.slice(i, i + 4).map((f) => remove(f).then(() => gone.current.add(f.id))));
      failed ??= done.find((d) => d.status === 'rejected')?.reason ?? null;
    }
    if (failed) throw failed;
    setPicking(null);
  }

  /** "Select", next to Add files: only where there are at least two you may delete. */
  const selectButton = (part: string, list: F[]) =>
    list.filter((f) => f.canRemove).length > 1 && (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicking({ part, ids: new Set() })} title="Select files to delete">
        <ListChecks size={14} />
        <span>Select</span>
      </button>
    );
  /** While selecting, in place of the heading: all or none, Delete, Cancel. */
  const selectBar = (part: string, list: F[]) => {
    const can = list.filter((f) => f.canRemove);
    const ticked = can.filter((f) => picking?.ids.has(f.id));
    const all = can.length > 0 && ticked.length === can.length;
    return (
      <div className="task-files-head files-select-bar">
        <label className="files-select-all">
          <input
            type="checkbox"
            autoFocus
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = ticked.length > 0 && !all;
            }}
            onChange={() => setPicking({ part, ids: new Set(all ? [] : can.map((f) => f.id)) })}
          />
          <span>Select all</span>
        </label>
        <button type="button" className="btn btn-danger btn-sm" onClick={() => ask(ticked)} disabled={!ticked.length}>
          <Trash2 size={14} />
          <span>Delete{ticked.length ? ` ${ticked.length}` : ''}</span>
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicking(null)}>
          Cancel
        </button>
      </div>
    );
  };
  const question = asking && (
    <ConfirmWindow
      icon={<Trash2 size={18} />}
      title={asking.length > 1 ? `Delete ${asking.length} files?` : 'Delete this file?'}
      confirmLabel="Delete"
      confirmIcon={<Trash2 size={16} />}
      onConfirm={removeAsked}
      onClose={() => setAsking(null)}
      closeRef={closeAsking}
    >
      <ul className="delete-files">
        {asking.map((f) => (
          <li key={f.id}>{f.name}</li>
        ))}
      </ul>
      {confirmText(asking)}
    </ConfirmWindow>
  );

  function download(file: F) {
    setError('');
    downloadFile(file).catch((err: unknown) => setError(err instanceof Error ? err.message : 'The file couldn’t be downloaded.'));
  }

  const count = files?.length ?? 0;

  // While selecting: the whole row is its tick box (someone else's file can't be ticked).
  const pickRow = (f: F, part: string) => (
    <li key={f.id}>
      <label className={`file-row picking ${f.canRemove ? '' : 'off'}`} title={f.canRemove ? undefined : 'Only the person who added it can delete it'}>
        <input
          type="checkbox"
          checked={Boolean(picking?.ids.has(f.id))}
          disabled={!f.canRemove}
          onChange={(e) => {
            const ids = new Set(picking?.ids);
            if (e.target.checked) ids.add(f.id);
            else ids.delete(f.id);
            setPicking({ part, ids });
          }}
        />
        <FileIcon mime={f.mime} name={f.name} />
        <span className="file-main">
          <span className="file-name-text">{f.name}</span>
          <span className="file-meta">
            {f.uploadedBy === userId ? 'You' : f.uploaderName} · {formatSize(f.size)}
          </span>
        </span>
      </label>
    </li>
  );
  const row = (f: F) => (
      <li key={f.id} className="file-row">
        <FileIcon mime={f.mime} name={f.name} />
        <div className="file-main">
          <button
            type="button"
            className="file-name"
            onClick={() => opener.open(f)}
            onPointerEnter={() => fetchSoon(f)}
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
              onClick={() => ask([f])}
              title="Delete"
              aria-label={`Delete ${f.name}`}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </li>
  );

  // In parts (a task's window): each with its heading and count, new files going to the one that `adds`.
  if (groups) {
    return (
      <section className={`task-files in-groups ${drop.over ? 'drop-over' : ''}`} aria-label="Files" ref={sectionRef} {...drop.props}>
        {groups.map((g) => {
          const mine = files?.filter(g.has) ?? [];
          const coming = g.adds ? uploads : [];
          const links = g.links ?? [];
          return (
            <div key={g.title} className="task-files">
              {picking?.part === g.title && selectBar(g.title, mine)}
              <div className="task-files-head" hidden={picking?.part === g.title}>
                <h3 className="label">
                  {g.title}
                  {files !== null && <span className="task-files-count">{mine.length + links.length}</span>}
                </h3>
                {selectButton(g.title, mine)}
                {canAdd && g.adds && (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={pick}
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
              {files === null && expected > 0 ? (
                notHere(Math.min(Math.ceil(expected / groups.length), 3))
              ) : mine.length || coming.length || links.length ? (
                <ul className="file-list">
                  {mine.map((f) => (picking?.part === g.title ? pickRow(f, g.title) : row(f)))}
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
      {question}
      </section>
    );
  }
  return (
    <section className={`task-files ${drop.over ? 'drop-over' : ''}`} aria-labelledby={`files-${id}`} ref={sectionRef} {...drop.props}>
      {picking && selectBar('', files ?? [])}
      <div className="task-files-head" hidden={picking !== null}>
        <h3 id={`files-${id}`} className="label">
          Files
          {count > 0 && <span className="task-files-count">{count}</span>}
        </h3>
        {selectButton('', files ?? [])}
        {canAdd && (
          <>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={pick}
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

      {files === null && expected > 0 ? (
        notHere(Math.min(expected, 5))
      ) : count || uploads.length ? (
        <ul className="file-list">
          {files?.map((f) => (picking ? pickRow(f, '') : row(f)))}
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
      {question}
    </section>
  );
}

/**
 * A team task's files, in its window (the owner's and the member's) and in the chat's Files panel. Uploads carry
 * on if the window is closed; they show here and on the card (one sent in the chat, there too). `onClose`: in the chat's panel, an ✕.
 */
export default function TaskFiles({ task, user, onClose, groups }: { task: TeamTask; user: User; onClose?: () => void; groups?: FileGroup<TaskFile>[] }) {
  const list = useTaskFiles(task.id, user.id);
  const uploads = useUploads(task.id, list.files);
  const isOwner = task.ownerId === user.id;
  const doer = task.assigneeId && task.assigneeName ? firstName(task.assigneeName) : '';
  return (
      <FilesPanel
        id={task.id}
        userId={user.id}
        list={list}
        expected={task.fileCount}
        uploads={uploads}
        // The member adds files until the owner marks the task Done; the owner always can.
        canAdd={isOwner || task.status !== 'done'}
        full={(list.files?.length ?? 0) + uploads.filter((u) => !u.error).length >= TASK_FILES_MAX}
        fullTitle={`A task holds ${TASK_FILES_MAX} files at most`}
        onAdd={(picked) => addFiles(task.id, picked, 'files')}
        confirmText={(gone) => {
          const work = isOwner ? gone.find((f) => !f.fromOwner && f.uploadedBy !== user.id) : undefined;
          const whose = !work ? '' : gone.length > 1 ? `Work from ${work.uploaderName} is among them. ` : `It’s ${work.uploaderName}’s work. `;
          return `${whose}Nobody on the task will see ${gone.length > 1 ? 'them' : 'it'} any more. This can’t be undone.`;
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
  const uploads = useUploads(dmTarget(chat.id), list.files);
  return (
      <FilesPanel
        id={chat.id}
        userId={user.id}
        list={list}
        expected={chat.fileCount}
        uploads={uploads}
        canAdd={chat.canWrite}
        full={(list.files?.length ?? 0) + uploads.filter((u) => !u.error).length >= DM_FILES_MAX}
        fullTitle={`A chat holds ${DM_FILES_MAX} files at most. Remove one you sent to send another.`}
        onAdd={(picked) => addFiles(dmTarget(chat.id), picked, 'chat')}
        confirmText={(gone) => `${firstName(chat.otherName)} won’t see ${gone.length > 1 ? 'them' : 'it'} any more. This can’t be undone.`}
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

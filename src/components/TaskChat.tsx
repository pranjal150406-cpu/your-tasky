import { ArrowDown, ArrowLeft, Clock, Files, MessageCircle, Paperclip, RotateCw, SendHorizontal, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useOnline } from '../hooks/usePresence';
import { useScrollLock } from '../hooks/useScrollLock';
import { useTaskChat } from '../hooks/useTaskChat';
import { useUploads } from '../hooks/useTaskFiles';
import { addFiles, cancelUpload, retryUpload } from '../services/fileUploads';
import { CHAT_MAX } from '../services/taskChat';
import type { ChatFile, ChatMessage, TeamTask, User } from '../types';
import { startOfDay } from '../utils/dates';
import { FILE_ACCEPT, FILE_TYPES_TEXT, formatSize, previewOf } from '../utils/files';
import Avatar from './Avatar';
import { FileIcon, useFileOpener } from './FileViewer';
import TaskFiles, { percentOf, useFileDrop } from './TaskFiles';
import ThemeToggle from './ThemeToggle';

interface Props {
  task: TeamTask;
  user: User;
  /** Back to the tasks (the ← in the header, or Esc). */
  onClose: () => void;
  /** After the chat is marked read (the page loads the task lists again, so the numbers go). */
  onRead?: () => void;
  /** Opens the task's window (pressing the task's name under the person's). */
  onOpenTask?: () => void;
}

/** What you were typing, per task, so closing the window by accident doesn't lose it (until the page reloads). */
const drafts = new Map<string, string>();

/** Messages from the same person this close together share one name label. */
const GROUP_GAP_MS = 5 * 60 * 1000;
/** The counter shows once a message gets this long. */
const COUNTER_FROM = CHAT_MAX - 200;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday", "Monday" (this past week), else "15 Dec" (and the year if it isn't this year). */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay().getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** The text of a message, with web links you can press. */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/**
 * A team task's chat: the owner and the member doing it. Opens from the chat button on the task's card, on the
 * chat page (ChatPage.tsx: the list of chats on its left on computers, the whole screen on phones).
 * New messages show up live. The Files button in the header shows every file on the task.
 */
export default function TaskChat({ task, user, onClose, onRead, onOpenTask }: Props) {
  useScrollLock(); // the page under the chat doesn't scroll
  const { messages, pending, loading, loadingOlder, more, error, loadOlder, send, retry, discard } = useTaskChat(task, user, onRead);
  const uploads = useUploads(task.id);
  const opener = useFileOpener();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => drafts.get(task.id) ?? '');
  const [newBelow, setNewBelow] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false); // the Files panel
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const lastSeen = useRef<string | null>(null); // the last message (or "sending" bubble) on screen
  const keepFromBottom = useRef<number | null>(null); // set while older messages load in above
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');

  // Who's on the other side.
  const isOwner = task.ownerId === user.id;
  const otherId = isOwner ? task.assigneeId : task.ownerId;
  const otherName = isOwner ? (task.assigneeName ?? (task.assigneeId ? 'Someone' : 'Nobody')) : task.ownerName;
  // The green dot (only for someone still in the team: Supabase won't tell you about anyone else).
  const watchId = isOwner && !task.assigneeInTeam ? null : otherId;
  const online = useOnline(watchId ? [watchId] : []).has(watchId ?? '');
  // The owner can't write when nobody can read it: the person left the team, or their account is gone.
  const closedNote = !isOwner
    ? ''
    : !task.assigneeId
      ? 'Nobody is doing this task now (their account was deleted). Give it to someone to chat with them.'
      : !task.assigneeInTeam
        ? `${otherName} left the team, so they can’t read this chat. Give the task to someone else to chat with them.`
        : '';
  // Files from the chat too (📎, or dropped on it): the owner always, the member until the task is Done.
  const canAttach = !closedNote && (isOwner || task.status !== 'done');
  const attach = (files: File[]) => addFiles(task.id, files);
  const drop = useFileDrop(canAttach, attach);

  // Esc: closes the Files panel if it's open, else the chat. A window opened over the chat (the task's) closes first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-overlay')) return;
      if (filesOpen) setFilesOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, filesOpen]);

  useEffect(() => {
    if (draft) drafts.set(task.id, draft);
    else drafts.delete(task.id);
  }, [task.id, draft]);

  // The box grows with what you type, up to a few lines (then it scrolls).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft]);

  // Where to scroll when messages change: to the bottom on opening, after you send, or when something new comes
  // while you're already at the bottom; if you've scrolled up to read, a "New message" button shows instead.
  // When older messages load in above, the ones you were reading stay where they were.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || loading) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
      return;
    }
    const last = uploads.length
      ? `u:${uploads[uploads.length - 1].key}`
      : pending.length
        ? `p:${pending[pending.length - 1].key}`
        : (messages[messages.length - 1]?.id ?? null);
    if (last === lastSeen.current) return;
    const first = lastSeen.current === null;
    lastSeen.current = last;
    const lastMine = uploads.length > 0 || pending.length > 0 || messages[messages.length - 1]?.senderId === user.id;
    if (first || atBottom.current || lastMine) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
      setNewBelow(false);
    } else {
      setNewBelow(true);
    }
  }, [messages, pending, uploads, loading, user.id]);

  // Computers: the cursor goes straight into the message box. (Not on phones: the keyboard would cover the chat.)
  useEffect(() => {
    if (!touch && !closedNote) inputRef.current?.focus();
  }, [touch, closedNote]);

  function onScroll() {
    const el = bodyRef.current!;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setNewBelow(false);
  }

  function toBottom() {
    const el = bodyRef.current!;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setNewBelow(false);
  }

  function submit() {
    if (!draft.trim() || draft.length > CHAT_MAX) return;
    send(draft);
    setDraft('');
    inputRef.current?.focus();
  }

  function showOlder() {
    const el = bodyRef.current!;
    keepFromBottom.current = el.scrollHeight - el.scrollTop;
    void loadOlder();
  }

  // Older conversations (with whoever did the task before) get a heading, so it's clear who said what to whom.
  const doer = task.assigneeId;
  const doerFirst = firstName(task.assigneeName ?? 'They');
  const ownerFirst = firstName(task.ownerName);
  const showThreads = messages.some((m) => m.memberId !== doer);
  function threadLabel(m: ChatMessage): string {
    if (!isOwner) return m.memberId === user.id ? 'Your chat' : `Earlier chat with ${m.memberName}`;
    if (m.memberId === doer) return `Chat with ${m.memberName}`;
    const seen = !doer ? '' : m.memberSees ? ` · ${doerFirst} can see this` : ` · ${doerFirst} can’t see this`;
    return `Chat with ${m.memberName}${seen}`;
  }

  const items: ReactNode[] = [];
  messages.forEach((m, i) => {
    const prev = messages[i - 1];
    const newDay = !prev || startOfDay(new Date(prev.createdAt)).getTime() !== startOfDay(new Date(m.createdAt)).getTime();
    const newThread = showThreads && (!prev || prev.memberId !== m.memberId);
    const mine = m.senderId === user.id;
    const sameRun =
      prev && !newDay && !newThread && prev.senderId === m.senderId &&
      new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_GAP_MS;
    items.push(
      <Fragment key={m.id}>
        {newDay && (
          <div className="chat-day" role="separator">
            <span>{dayLabel(m.createdAt)}</span>
          </div>
        )}
        {newThread && (
          <div className={`chat-thread ${m.memberSees || !isOwner ? '' : 'hidden-from-doer'}`} role="separator">
            {threadLabel(m)}
          </div>
        )}
        <div className={`chat-msg ${mine ? 'mine' : 'theirs'} ${sameRun ? 'run' : ''}`}>
          {!mine && !sameRun && <span className="chat-name">{m.senderName}</span>}
          <div className={`chat-bubble ${m.file ? 'chat-file-bubble' : ''}`}>
            {m.file ? <ChatFileCard file={m.file} onOpen={opener.open} /> : <span className="chat-text">{withLinks(m.body)}</span>}
            <time className="chat-time" dateTime={m.createdAt} title={new Date(m.createdAt).toLocaleString()}>
              {timeOf(m.createdAt)}
            </time>
          </div>
        </div>
      </Fragment>,
    );
  });

  const tooLong = draft.length > CHAT_MAX;

  return (
    <section className={`chat-pane ${drop.over ? 'drop-over' : ''}`} aria-labelledby="chat-title" {...drop.props}>
      <header className="chat-header">
        {/* Phones (and narrow windows, where the list of chats doesn't fit): the way back to the tasks. */}
        <button type="button" className="icon-btn chat-back" onClick={onClose} aria-label="Back to the tasks" title="Back to the tasks (Esc)">
          <ArrowLeft size={20} />
        </button>
        <span className="avatar-wrap">
          <Avatar name={otherName} />
          {online && <span className="online-dot" title="Online" />}
        </span>
        <div className="chat-head-text">
          <h2 id="chat-title">{otherName}</h2>
          <p className="chat-head-sub">
            {online && <span className="chat-online">Online · </span>}
            {onOpenTask ? (
              <button type="button" className="chat-head-task" onClick={onOpenTask} title={`Open the task: ${task.title}`}>
                {task.title}
              </button>
            ) : (
              <span title={task.title}>{task.title}</span>
            )}
          </p>
        </div>
        <button
          type="button"
          className={`chat-files-btn ${filesOpen ? 'active' : ''}`}
          onClick={() => setFilesOpen((v) => !v)}
          aria-expanded={filesOpen}
          aria-label={`Files in this task${task.fileCount ? ` (${task.fileCount})` : ''}`}
          title="Every file in this task"
        >
          <Files size={17} />
          <span className="chat-files-label">Files</span>
          {task.fileCount > 0 && <span className="chat-files-count">{task.fileCount}</span>}
        </button>
        <ThemeToggle className="chat-theme" />
      </header>

      {/* Messages and the box to write in; the Files panel opens over them, on the right. */}
      <div className="chat-main">
        <div className="chat-body" ref={bodyRef} onScroll={onScroll} aria-live="polite" aria-busy={loading}>
          {loading ? (
            <div className="center"><div className="spinner" /></div>
          ) : (
            <>
              {more && (
                <button type="button" className="btn btn-ghost btn-sm chat-older" onClick={showOlder} disabled={loadingOlder}>
                  {loadingOlder ? <span className="btn-spinner" /> : null}
                  Show earlier messages
                </button>
              )}
              {!messages.length && !pending.length && !uploads.length && !error && (
                <div className="chat-empty">
                  <MessageCircle size={30} strokeWidth={1.5} />
                  <p>No messages yet.</p>
                  <p className="muted">
                    {closedNote
                      ? 'Nobody can read this chat right now.'
                      : isOwner
                        ? `Anything to add about this task? Write to ${firstName(otherName)} here.`
                        : `Questions about this task? Ask ${ownerFirst} here.`}
                  </p>
                </div>
              )}
              {items}
              {pending.map((p) => (
                <div key={p.key} className={`chat-msg mine ${p.failed ? 'failed' : 'sending'}`}>
                  <div className="chat-bubble">
                    <span className="chat-text">{p.body}</span>
                    <span className="chat-time" title={p.failed ? 'Not sent' : 'Sending…'}>
                      {p.failed ? '!' : <Clock size={11} />}
                    </span>
                  </div>
                  {p.failed && (
                    <div className="chat-failed" role="alert">
                      <span>Not sent. {p.failed}</span>
                      <button type="button" className="link-btn" onClick={() => retry(p.key)}>
                        <RotateCw size={12} /> Try again
                      </button>
                      <button type="button" className="link-btn" onClick={() => discard(p.key)}>
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {/* Your files on their way (from here, the task window or the Give window), or that failed. */}
              {uploads.map((u) => (
                <div key={u.key} className={`chat-msg mine chat-upload ${u.error ? 'failed' : 'sending'}`}>
                  <div className="chat-bubble chat-file-bubble">
                    <span className="chat-file">
                      <FileIcon mime={null} name={u.name} size={20} />
                      <span className="chat-file-text">
                        <span className="chat-file-name">{u.name}</span>
                        <span className="chat-file-size">{u.error ? formatSize(u.size) : `Uploading · ${percentOf(u)}%`}</span>
                      </span>
                    </span>
                    {!u.error && (
                      <span className="file-progress" role="progressbar" aria-valuenow={percentOf(u)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${u.name}`}>
                        <span style={{ width: `${percentOf(u)}%` }} />
                      </span>
                    )}
                  </div>
                  {u.error ? (
                    <div className="chat-failed" role="alert">
                      <span>Not added. {u.error}</span>
                      {u.canRetry && (
                        <button type="button" className="link-btn" onClick={() => retryUpload(u.key)}>
                          <RotateCw size={12} /> Try again
                        </button>
                      )}
                      <button type="button" className="link-btn" onClick={() => cancelUpload(u.key)}>
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="link-btn chat-upload-stop" onClick={() => cancelUpload(u.key)}>
                      Stop
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {error && <p className="form-error chat-error">{error}</p>}
          {opener.error && <p className="form-error chat-error">{opener.error}</p>}
        </div>
        {drop.over && <div className="drop-hint chat-drop-hint" aria-hidden="true">Drop to send to {firstName(otherName)}</div>}
        {opener.viewer}

        {newBelow && (
          <button type="button" className="chat-new-below" onClick={toBottom}>
            <ArrowDown size={14} /> New message
          </button>
        )}

        {closedNote ? (
          <p className="chat-closed">{closedNote}</p>
        ) : (
          <form
            className="chat-compose"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {canAttach && (
              <>
                <button
                  type="button"
                  className="icon-btn chat-attach"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Add files"
                  title={`Add files: ${FILE_TYPES_TEXT}, up to 10 MB each`}
                >
                  <Paperclip size={19} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={FILE_ACCEPT}
                  hidden
                  onChange={(e) => {
                    const list = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (list.length) attach(list);
                  }}
                />
              </>
            )}
            <div className="chat-input-wrap">
              <textarea
                ref={inputRef}
                className={`input chat-input ${tooLong ? 'invalid' : ''}`}
                rows={1}
                placeholder="Write a message…"
                aria-label={`Message to ${otherName}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Computers: Enter sends, Shift+Enter starts a new line. Phones: Enter is a new line (the button sends).
                  if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
              {draft.length >= COUNTER_FROM && (
                <span className={`chat-counter ${tooLong ? 'over' : ''}`}>
                  {draft.length.toLocaleString()} / {CHAT_MAX.toLocaleString()}
                </span>
              )}
            </div>
            <button
              type="submit"
              className="btn btn-primary chat-send"
              disabled={!draft.trim() || tooLong}
              aria-label="Send"
              title={touch ? 'Send' : 'Send (Enter) · Shift+Enter for a new line'}
            >
              <SendHorizontal size={18} />
            </button>
          </form>
        )}

        {filesOpen && (
          <div className="chat-files-panel">
            <TaskFiles task={task} user={user} onClose={() => setFilesOpen(false)} />
          </div>
        )}
      </div>
    </section>
  );
}

/** A file in the chat ("Ann added report.pdf"): press it to open it (or download it); "Removed" once it's gone. */
function ChatFileCard({ file, onOpen }: { file: ChatFile; onOpen: (f: { path: string; name: string; mime: string | null; size: number | null }) => void }) {
  if (!file.id || !file.path) {
    return (
      <span className="chat-file removed">
        <FileIcon mime={file.mime} name={file.name} size={20} />
        <span className="chat-file-text">
          <span className="chat-file-name">{file.name}</span>
          <span className="chat-file-size">Removed</span>
        </span>
      </span>
    );
  }
  const path = file.path;
  return (
    <button
      type="button"
      className="chat-file"
      onClick={() => onOpen({ path, name: file.name, mime: file.mime, size: file.size })}
      title={previewOf(file.mime) ? `Open ${file.name}` : `Download ${file.name} (it can’t be shown here)`}
    >
      <FileIcon mime={file.mime} name={file.name} size={20} />
      <span className="chat-file-text">
        <span className="chat-file-name">{file.name}</span>
        <span className="chat-file-size">{file.size != null ? formatSize(file.size) : 'File'}</span>
      </span>
    </button>
  );
}

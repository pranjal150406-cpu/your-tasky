import { ArrowDown, Clock, MessageCircle, RotateCw, SendHorizontal, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useOnline } from '../hooks/usePresence';
import { useScrollLock } from '../hooks/useScrollLock';
import { useTaskChat } from '../hooks/useTaskChat';
import { CHAT_MAX } from '../services/taskChat';
import type { ChatMessage, TeamTask, User } from '../types';
import { startOfDay } from '../utils/dates';
import Avatar from './Avatar';

interface Props {
  task: TeamTask;
  user: User;
  onClose: () => void;
  /** After the chat is marked read (the page loads the task lists again, so the numbers go). */
  onRead?: () => void;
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
 * A team task's chat: the owner and the member doing it. Opens from the chat button on the task's card.
 * New messages show up live; on phones the window fills the screen.
 */
export default function TaskChat({ task, user, onClose, onRead }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const { messages, pending, loading, loadingOlder, more, error, loadOlder, send, retry, discard } = useTaskChat(task, user, onRead);
  const [draft, setDraft] = useState(() => drafts.get(task.id) ?? '');
  const [newBelow, setNewBelow] = useState(false);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
    const last = pending.length ? `p:${pending[pending.length - 1].key}` : (messages[messages.length - 1]?.id ?? null);
    if (last === lastSeen.current) return;
    const first = lastSeen.current === null;
    lastSeen.current = last;
    const lastMine = pending.length > 0 || messages[messages.length - 1]?.senderId === user.id;
    if (first || atBottom.current || lastMine) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
      setNewBelow(false);
    } else {
      setNewBelow(true);
    }
  }, [messages, pending, loading, user.id]);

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
          <div className="chat-bubble">
            <span className="chat-text">{withLinks(m.body)}</span>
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
    <div className="modal-overlay chat-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal chat-modal" role="dialog" aria-modal="true" aria-labelledby="chat-title">
        <header className="modal-header chat-header">
          <span className="avatar-wrap">
            <Avatar name={otherName} />
            {online && <span className="online-dot" title="Online" />}
          </span>
          <div className="chat-head-text">
            <h2 id="chat-title">{otherName}</h2>
            <p className="chat-head-sub" title={task.title}>
              {online && <span className="chat-online">Online · </span>}
              {task.title}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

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
              {!messages.length && !pending.length && !error && (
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
            </>
          )}
          {error && <p className="form-error chat-error">{error}</p>}
        </div>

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
      </div>
    </div>
  );
}

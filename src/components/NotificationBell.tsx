import { AlarmClock, ArrowLeft, ArrowRight, Bell, CircleAlert, Send, Settings2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { Notifications } from '../hooks/useNotifications';
import { useNow } from '../hooks/useNow';
import type { AppNotification } from '../types';
import { dueWhen, timeAgo } from '../utils/dates';
import { targetOf, waitingText } from '../utils/notifications';
import Avatar from './Avatar';

/** What a notification says. Names and titles are in bold. */
function describe(n: AppNotification): ReactNode {
  const who = <b>{n.actorName ?? 'Someone'}</b>;
  const task = <b>{n.taskTitle ?? 'a task'}</b>;
  const team = <b>{n.teamName ?? 'a team'}</b>;
  const due = n.remindFor ? dueWhen(n.remindFor) : '';
  switch (n.kind) {
    case 'task_given':
      return <>{who} gave you a task: {task}{due && <>, due {due}</>}</>;
    case 'task_taken':
      return <>{who} gave {task} to someone else</>;
    case 'task_deleted':
      return <>{who} deleted {task}</>;
    case 'task_started':
      return <>{who} started {task}</>;
    case 'task_submitted':
      return <>{who} handed in {task}: it’s waiting for your check</>;
    case 'task_unsubmitted':
      return <>{who} took {task} back to work on it more</>;
    case 'task_done':
      return <>{who} marked {task} Done</>;
    case 'task_sent_back':
      return <>{who} sent {task} back to you: it needs more work</>;
    case 'task_reopened':
      return <>{who} opened {task} again</>;
    case 'task_due_changed':
      return due ? <>{who} moved the due date of {task} to {due}</> : <>{who} took the due date off {task}</>;
    case 'task_edited':
      return <>{who} changed {task}{n.times > 1 && ` (${n.times} changes)`}</>;
    case 'chat': {
      const body = n.body ?? '';
      const said = body.startsWith('📎') ? body : `“${body}”`;
      const first = (n.actorName ?? 'Someone').split(' ')[0];
      return n.times > 1 ? <>{n.times} new messages on {task} · {first}: {said}</> : <>{who} on {task}: {said}</>;
    }
    case 'dm': {
      // A personal chat: "Ann: “See you at 4”", or "3 new messages from Ann: …"
      const body = n.body ?? '';
      const said = body.startsWith('📎') ? body : `“${body}”`;
      return n.times > 1 ? <>{n.times} new messages from {who}: {said}</> : <>{who} wrote to you: {said}</>;
    }
    case 'due_soon':
      return <>{task} is due {due}</>;
    case 'overdue':
      return n.actorName ? <>{task} ({n.actorName}) is overdue: it was due {due}</> : <>{task} is overdue: it was due {due}</>;
    case 'reminder':
      return <>Reminder: {task}</>;
    case 'member_joined':
      return <>{who} joined {team}</>;
    case 'member_left':
      return <>{who} left {team}</>;
    case 'removed':
      return <>{who} removed you from {team}</>;
    case 'team_handed_over':
      return <>{who} handed {team} over to you: you own it now</>;
    case 'team_new_owner':
      return <>{team} has a new owner: <b>{n.body ?? 'someone else'}</b></>;
    case 'team_renamed':
      return <>{who} renamed <b>{n.body ?? 'a team'}</b> to {team}</>;
    case 'team_deleted':
      return <>{who} deleted the team {team}</>;
    default:
      return <>Something changed</>;
  }
}

/** The picture on the left: the person who did it, or a clock for reminders. */
function Picture({ n }: { n: AppNotification }) {
  if (n.kind === 'due_soon' || n.kind === 'reminder') {
    return (
      <span className="notif-icon soon" aria-hidden="true">
        <AlarmClock size={17} />
      </span>
    );
  }
  if (n.kind === 'overdue') {
    return (
      <span className="notif-icon late" aria-hidden="true">
        <CircleAlert size={17} />
      </span>
    );
  }
  return <Avatar name={n.actorName ?? '?'} />;
}

/** "5 min ago · Study group" (the team, when the sentence doesn't already say it). */
function footer(n: AppNotification, now: number): string {
  const when = timeAgo(n.createdAt, now);
  const teamInText = ['member_joined', 'member_left', 'removed', 'team_handed_over', 'team_new_owner', 'team_renamed', 'team_deleted'].includes(n.kind);
  if (teamInText) return when;
  if (n.taskPersonal) return `${when} · Personal`;
  if (n.kind === 'dm') return `${when} · Personal chat`;
  return n.teamName ? `${when} · ${n.teamName}` : when;
}

interface Props {
  notes: Notifications;
  /** Pressing a notification that leads somewhere (the page opens it). */
  onPick: (n: AppNotification) => void;
  /** Settings, in the current mode (the gear goes to its Notifications part). */
  settingsPath: string;
  /**
   * The tasks you gave that wait for your check (handed in). While there are any, the bell blinks red, and the
   * newest hand-in of each stands out in the list (a box with "Check it"). Both stop once you've checked them.
   */
  waiting: ReadonlySet<string>;
}

/**
 * The bell next to "Your Tasky" in the sidebar, with the number of notifications you haven't read.
 * Pressing it opens the list beside the sidebar (on phones: the whole screen). What's new when you open it is
 * marked read straight away (the number goes), but stays highlighted until you close the list.
 */
export default function NotificationBell({ notes, onPick, settingsPath, waiting }: Props) {
  const { items, unread, error, missing, markRead } = notes;
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const now = useNow();

  const close = (focusBell = false) => {
    setOpen(false);
    setFresh(new Set());
    if (focusBell) button.current?.focus();
  };

  // While the list is open, everything in it counts as seen.
  useEffect(() => {
    if (!open || !items) return;
    const ids = items.filter((n) => !n.read).map((n) => n.id);
    if (!ids.length) return;
    setFresh((prev) => new Set([...prev, ...ids]));
    markRead(ids);
  }, [open, items, markRead]);

  // Closes on Esc, and on a press anywhere outside it.
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-overlay, .viewer-overlay')) return;
      e.stopPropagation();
      close(true);
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || button.current?.contains(t)) return;
      close();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const pick = (n: AppNotification) => {
    close();
    onPick(n);
  };

  let content: ReactNode;
  if (missing) {
    content = <p className="notif-note">Notifications aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.</p>;
  } else if (items === null) {
    content = (
      <div className="notif-loading">
        <span className="spinner" />
      </div>
    );
  } else if (!items.length) {
    content = error ? (
      <p className="notif-note">{error}</p>
    ) : (
      <div className="notif-empty">
        <span className="notif-empty-icon" aria-hidden="true">
          <Bell size={22} />
        </span>
        <p className="notif-empty-title">Nothing here yet</p>
        <p className="notif-empty-text">You’ll see here when someone gives you a task, hands one in or writes to you, and when tasks are due.</p>
      </div>
    );
  } else {
    // The newest hand-in of each task that still waits for your check (an older one was sent back since).
    const standOut = new Set<string>();
    const seen = new Set<string>();
    for (const n of items) {
      if (n.kind !== 'task_submitted' || !n.taskId || !waiting.has(n.taskId) || seen.has(n.taskId)) continue;
      seen.add(n.taskId);
      standOut.add(n.id);
    }
    content = (
      <>
        {error && <p className="notif-note">{error}</p>}
        <ul className="notif-list">
          {items.map((n) => {
            const isNew = fresh.has(n.id) || !n.read;
            const waits = standOut.has(n.id);
            const inner = (
              <>
                {waits ? (
                  <span className="notif-pic">
                    <Picture n={n} />
                    <span className="notif-badge" aria-hidden="true">
                      <Send size={10} strokeWidth={2.6} />
                    </span>
                  </span>
                ) : (
                  <Picture n={n} />
                )}
                <span className="notif-text">
                  <span className="notif-says">{describe(n)}</span>
                  <span className="notif-when">{footer(n, now.getTime())}</span>
                  {/* Only a look: the whole notification is the button (it goes to the task's card). */}
                  {waits && (
                    <span className="btn btn-primary btn-sm notif-check">
                      Check it <ArrowRight size={14} />
                    </span>
                  )}
                </span>
                {isNew && <span className="notif-dot" role="img" aria-label="New" />}
              </>
            );
            return (
              <li key={n.id}>
                {targetOf(n) ? (
                  <button type="button" className={`notif-item ${isNew ? 'new' : ''} ${waits ? 'waiting' : ''}`} onClick={() => pick(n)}>
                    {inner}
                  </button>
                ) : (
                  <div className={`notif-item ${isNew ? 'new' : ''}`}>{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      </>
    );
  }

  const label = [unread ? `Notifications: ${unread} new` : 'Notifications', waiting.size ? waitingText(waiting.size) : ''].filter(Boolean).join(' · ');
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`bell-btn ${open ? 'active' : ''} ${waiting.size ? 'waiting' : ''}`}
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="bell-count" aria-hidden="true">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <div ref={panel} className="notif-panel" role="dialog" aria-labelledby={titleId} tabIndex={-1}>
            <header className="notif-head">
              <button type="button" className="icon-btn notif-back" onClick={() => close(true)} aria-label="Close the notifications">
                <ArrowLeft size={20} />
              </button>
              <h2 id={titleId}>Notifications</h2>
              <Link to={`${settingsPath}#notifications`} className="icon-btn" onClick={() => close()} title="Notification settings" aria-label="Notification settings">
                <Settings2 size={18} />
              </Link>
            </header>
            <div className="notif-body">{content}</div>
          </div>,
          document.body,
        )}
    </>
  );
}

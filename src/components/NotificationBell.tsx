import { ArrowLeft, Bell, Check, Funnel, Settings2, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useBackCloses } from '../hooks/useBackCloses';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { sweepAway, useNotificationMotion } from '../hooks/useNotificationMotion';
import type { Notifications } from '../hooks/useNotifications';
import { useNow } from '../hooks/useNow';
import { useSteady } from '../hooks/useShapes';
import { PHONE } from '../services/lastPage';
import type { AppNotification } from '../types';
import { dueWhen, timeAgo } from '../utils/dates';
import { NOTIFICATION_FILTERS, waitingText, type NotificationFilter } from '../utils/notifications';
import { hint } from './MenuTip';
import NotificationList from './NotificationList';
import { NotificationsSkeleton } from './Skeletons';

/**
 * What a notification says, in a sentence: what screen readers read out (you see it in short, in its box:
 * NotificationList), and the same words as its pop-up (public/sw.js: change both together).
 */
function describe(n: AppNotification, waits: boolean): ReactNode {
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
      return waits ? <>{who} handed in {task}: it’s waiting for your check</> : <>{who} handed in {task}</>;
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
      // A personal chat: "Ann: “See you at 4”", or "3 new messages from Ann: …" (no text once that message was deleted).
      const body = n.body ?? '';
      if (!body) return n.times > 1 ? <>{n.times} new messages from {who}</> : <>{who} wrote to you</>;
      const said = body.startsWith('📎') ? body : `“${body}”`;
      return n.times > 1 ? <>{n.times} new messages from {who}: {said}</> : <>{who} wrote to you: {said}</>;
    }
    case 'due_soon':
      return <>{task} is due {due}</>;
    case 'overdue':
      return n.actorName ? <>{task} ({n.actorName}) is overdue: it was due {due}</> : <>{task} is overdue: it was due {due}</>;
    case 'reminder':
      // A repeating one is one line that counts: "Reminder: Water the plants · 3 times".
      return n.times > 1 ? <>Reminder: {task} · {n.times} times</> : <>Reminder: {task}</>;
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
    case 'app_error': // only for whoever runs the app
      return <><b>The app broke for someone</b>{n.times > 1 && ` · ${n.times} times`}: {n.body}</>;
    default:
      return <>Something changed</>;
  }
}

/** "5 min ago · Study group" (the team, when the sentence doesn't already say it). */
function footer(n: AppNotification, now: number): string {
  const when = timeAgo(n.createdAt, now);
  const teamInText = ['member_joined', 'member_left', 'removed', 'team_handed_over', 'team_new_owner', 'team_renamed', 'team_deleted'].includes(n.kind);
  if (teamInText) return when;
  if (n.taskPersonal) return `${when} · Personal`;
  if (n.kind === 'dm') return `${when} · Personal chat`;
  return n.teamName ? `${when} · ${n.teamName}` : when; // (app_error: the page and the browser are there)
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
  /** Asked before something is cleared: false says it can't be now (no internet; the page says so). */
  mayClear: () => boolean;
  /** In the open phone menu: the gear's page takes the menu's step in the history (see useBackCloses). */
  replace?: boolean;
  /** It's in the small menu (only icons). */
  small?: boolean;
}

/**
 * The bell next to "Your Tasky" in the sidebar, with the number of notifications you haven't read.
 * Pressing it opens the list beside the sidebar (on phones: the whole screen). What's new when you open it is
 * marked read straight away (the number goes), but stays highlighted until you close the list.
 * At the top: a filter (All, Tasks, Chats, Reminders, Teams & people) and a bin that clears what's shown. What's
 * cleared, all or one, goes at once, with "… cleared · Undo" at the bottom of the list for a few seconds (the page's
 * note), instead of asking first.
 */
export default function NotificationBell({ notes, onPick, settingsPath, waiting, mayClear, replace = false, small }: Props) {
  const { unread, error, missing, markRead, clear, cleared } = notes;
  const items = useSteady(notes.items);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false); // a cleared one is sliding away: room for the note is made meanwhile
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const funnel = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const menuId = useId();
  const now = useNow();
  const menuOpenRef = useRef(menuOpen);
  useEffect(() => {
    menuOpenRef.current = menuOpen;
  }, [menuOpen]);

  const choice = NOTIFICATION_FILTERS.find((c) => c.id === filter)!;
  const kindsOf = (id: NotificationFilter) => NOTIFICATION_FILTERS.find((c) => c.id === id)!.kinds;
  const inFilter = (n: AppNotification, id: NotificationFilter) => {
    const kinds = kindsOf(id);
    return !kinds || kinds.includes(n.kind);
  };
  const shown = (items ?? []).filter((n) => inFilter(n, filter));
  useNotificationMotion(panel, open ? shown.map((n) => n.id) : null, filter);

  const close = (focusBell = false) => {
    setOpen(false);
    setFresh(new Set());
    setMenuOpen(false);
    setFilter('all'); // it opens on All again
    if (focusBell) button.current?.focus();
  };

  const closeMenu = (focusFunnel = true) => {
    setMenuOpen(false);
    if (focusFunnel) funnel.current?.focus();
  };

  // On phones the list covers everything: Back closes the filter's menu, then the list, and then what's under it.
  const phone = useMediaQuery(PHONE);
  useBackCloses('bell', open && phone, () => {
    if (menuOpenRef.current) {
      closeMenu();
      return false;
    }
    close(true);
    return true;
  });

  // The filter's menu: the picked choice gets the focus; arrows move, Esc closes it (not the list).
  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [menuOpen]);
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const all = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  };

  // Clear on one, and the bin (what's shown: all, or the filter's kind). They slide away, then they're off the list.
  const startClear = () => {
    if (!mayClear()) return false;
    setLeaving(true);
    return true;
  };
  const endClear = (gone: AppNotification[], sweep?: { kinds: string[] | null }) => {
    setLeaving(false);
    clear(gone, sweep);
    panel.current?.focus();
  };
  const clearShown = () => {
    if (shown.length && startClear()) sweepAway(panel.current!, () => endClear(shown, { kinds: choice.kinds }));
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
      if (menuOpenRef.current) closeMenu();
      else close(true);
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (menuOpenRef.current && !menu.current?.contains(t) && !funnel.current?.contains(t)) setMenuOpen(false);
      if (panel.current?.contains(t) || button.current?.contains(t) || t.closest('.toast-area')) return; // (Undo)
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
  } else if (items === null && !error) {
    content = <NotificationsSkeleton />;
  } else if (!items?.length) {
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
  } else if (!shown.length) {
    content = (
      <div className="notif-empty">
        <span className="notif-empty-icon" aria-hidden="true">
          <Funnel size={20} />
        </span>
        <p className="notif-empty-title">No {choice.what} notifications</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter('all')}>
          Show all
        </button>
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
        <NotificationList
          shown={shown}
          now={now}
          isNew={(n) => fresh.has(n.id) || !n.read}
          standOut={standOut}
          describe={(n, waits) => (
            <>
              {describe(n, waits)} {footer(n, now.getTime())}
            </>
          )}
          onPick={pick}
          startClear={startClear}
          onClear={(n) => endClear([n])}
        />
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
        {...hint(label, small)}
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
          <div ref={panel} className={`notif-panel ${menuOpen ? 'menu-open' : ''} ${cleared || leaving ? 'has-note' : ''}`} role="dialog" aria-labelledby={titleId} tabIndex={-1}>
            <header className="notif-head">
              <button type="button" className="icon-btn notif-back" onClick={() => close(true)} aria-label="Close the notifications">
                <ArrowLeft size={20} />
              </button>
              <h2 id={titleId}>Notifications</h2>
              {items && items.length > 0 && (
                <>
                  <button
                    ref={funnel}
                    type="button"
                    className={`icon-btn notif-filter ${filter !== 'all' || menuOpen ? 'on' : ''}`}
                    onClick={() => (menuOpen ? closeMenu(false) : setMenuOpen(true))}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-controls={menuOpen ? menuId : undefined}
                    aria-label={`Show: ${choice.label}`}
                    title={filter === 'all' ? 'Show only some' : `Showing: ${choice.label}`}
                  >
                    <Funnel size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn notif-clear"
                    onClick={clearShown}
                    disabled={!shown.length}
                    aria-label={filter === 'all' ? 'Clear all' : `Clear the ${choice.what} notifications`}
                    title={filter === 'all' ? 'Clear all' : `Clear the ${choice.what} notifications`}
                  >
                    <Trash2 size={17} />
                  </button>
                </>
              )}
              <Link
                to={`${settingsPath}#notifications`}
                replace={replace}
                className="icon-btn"
                onClick={() => {
                  close();
                  // Settings is open already: the address may not change, so go to that part here (Settings review #7).
                  document.getElementById('notifications')?.scrollIntoView({ block: 'start' });
                }}
                title="Notification settings"
                aria-label="Notification settings"
              >
                <Settings2 size={18} />
              </Link>
            </header>
            {menuOpen && (
              <div ref={menu} id={menuId} className="notif-menu" role="menu" aria-label="Show" onKeyDown={onMenuKey}>
                {NOTIFICATION_FILTERS.map((c) => {
                  const count = (items ?? []).filter((n) => inFilter(n, c.id)).length;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={filter === c.id}
                      className={filter === c.id ? 'on' : ''}
                      onClick={() => {
                        setFilter(c.id);
                        closeMenu();
                      }}
                    >
                      <span className="notif-menu-check" aria-hidden="true">{filter === c.id && <Check size={15} />}</span>
                      <span>{c.label}</span>
                      <small>{count}</small>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="notif-body">{content}</div>
          </div>,
          document.body,
        )}
    </>
  );
}

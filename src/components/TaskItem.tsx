import { AlarmClock, CalendarClock, Check, CircleCheckBig, Flag, Pencil, Play, Repeat, Trash2 } from 'lucide-react';
import { memo, useRef, type CSSProperties, type ReactNode } from 'react';
import { PRIORITY_LABELS, STATUS_LABELS } from '../constants';
import { useFlashCard } from '../hooks/useFlashCard';
import { useFollows } from '../hooks/useShapes';
import type { Reminder, Task } from '../types';
import { dayFromToday, formatDate, formatDateTime } from '../utils/dates';
import type { Beside } from '../utils/dayPages';
import { nextReminder, reminderText, repeats } from '../utils/reminders';
import { repeatText } from '../utils/repeat';
import { isOverdue } from '../utils/taskFilters';
import TaskText from './TaskText';

interface Props {
  task: Task;
  /** Current time (refreshed every minute), so a task turns overdue live. */
  now?: Date;
  /**
   * On the line of Today, Upcoming, Overdue and Completed (DayLine): the time that stands beside the card, so the card
   * doesn't say it again (screen readers still hear it there). `at`: its place on the page (DEALT at most).
   */
  beside?: Beside;
  at?: number;
  /** Sorted by newest: when it was added shows on the card. */
  showAdded?: boolean;
  /** What its buttons do. Always the same functions (`cardButtons` in TasksPage), or the card is drawn again for nothing. */
  onToggle: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  /** Pointed at from a notification: scroll to this card and make it glow (a new number each time; 0 = no). */
  flash?: number;
  /** Its reminders (without them: no ⏰ button, e.g. with no database). The next one to come shows on the card. */
  reminders?: Reminder[];
  /** The ⏰ button: opens or closes `remindersPanel`. */
  onReminders?: (task: Task) => void;
  /** The reminders pop-over, while it's open (it hangs from the card). It gets the button back to focus. */
  remindersPanel?: (button: HTMLButtonElement | null) => ReactNode;
}

function TaskItem({ task, now, beside, at = 0, showAdded = false, onToggle, onEdit, onDelete, flash = 0, reminders, onReminders, remindersPanel }: Props) {
  const done = task.status === 'done';
  const overdue = isOverdue(task, now);
  // Due today: the card glows in its priority's colour; tomorrow: softer (like Team cards; late and done cards have their own looks).
  const soon = beside || done || overdue || !task.dueDate ? null : dayFromToday(task.dueDate, now);
  const ref = useFlashCard<HTMLLIElement>(flash);
  const follows = useFollows(); // it takes the place of a shape: it fills up, instead of coming in from nothing
  const bell = useRef<HTMLButtonElement>(null);
  const next = done ? null : nextReminder(reminders, (now ?? new Date()).getTime());
  const panel = remindersPanel?.(bell.current);

  return (
    <li
      ref={ref}
      data-id={task.id} // (for moving the cards: useListMotion)
      data-turn={task.repeat?.times || undefined}
      className={`task ${follows ? 'from-shape' : ''} ${beside ? 'on-line' : ''} ${done ? 'is-done' : ''} ${overdue ? 'is-overdue' : ''} ${soon ? `due-${soon}` : ''} ${flash ? 'flash' : ''} ${panel ? 'reminders-open' : ''} priority-edge-${task.priority}`}
      style={beside && ({ '--at': at } as CSSProperties)}
    >
      {beside && (
        <span className={`when ${beside.late ? 'late' : ''}`} aria-hidden="true">
          {beside.time && (
            <b>
              {beside.before && <small>{beside.before}</small>}
              {beside.time}
              {beside.after && <small>{beside.after}</small>}
            </b>
          )}
          {beside.more && <span>{beside.more}</span>}
        </span>
      )}
      <button
        className={`check ${done ? 'checked' : ''}`}
        onClick={() => onToggle(task)}
        aria-label={done ? 'Mark as not done' : 'Mark as done'}
      >
        {done && <Check size={13} strokeWidth={3} />}
      </button>

      <div
        className="task-body"
        role="button"
        tabIndex={0}
        onClick={() => onEdit(task)}
        onKeyDown={(e) => {
          // Like a button: Enter or Space. preventDefault, or the rest of this key press reaches the window that
          // has just opened (its first box) and saves it at once.
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onEdit(task);
          }
        }}
      >
        <TaskText title={task.title} description={task.description} lines={2} />

        <div className="task-meta">
          {/* (Phones: there's no room for it beside the card.) */}
          {beside?.more && (
            <span className={`when-more ${beside.late ? 'late' : ''}`} aria-hidden="true">
              {beside.more}
            </span>
          )}
          <span className={`badge priority-${task.priority}`}>
            <Flag size={11} />
            {PRIORITY_LABELS[task.priority]}
          </span>
          {/* (Not "To do": nearly every card would say it. Nor "Done" on Completed, where the line says it.) */}
          {task.status !== 'todo' && !(beside && done) && <span className={`badge status-${task.status}`}>{STATUS_LABELS[task.status]}</span>}
          {task.startDate && (
            <span className="meta">
              <Play size={12} />
              Starts {formatDateTime(task.startDate)}
            </span>
          )}
          {task.dueDate && (
            <span className={`meta ${overdue ? 'overdue' : ''} ${soon ? 'due-chip' : ''} ${beside ? 'sr-only' : ''}`}>
              <CalendarClock size={12} />
              {overdue ? 'Overdue · ' : 'Due '}
              {formatDateTime(task.dueDate)}
            </span>
          )}
          {/* (Only a task that repeats has this sign; every reminder has the clock.) */}
          {task.repeat && task.dueDate && (
            <span className="meta" title="It repeats: ticked, it comes again">
              <Repeat size={12} />
              {repeatText(task.repeat, task.dueDate)}
            </span>
          )}
          {next && (
            <span
              className="meta reminder-meta"
              title={`Next reminder: ${formatDateTime(next.at)}${repeats(next.reminder) ? ` (${reminderText(next.reminder).replace(/^Every/, 'every')})` : ''}`}
            >
              <AlarmClock size={12} />
              {formatDateTime(next.at)}
            </span>
          )}
          {task.completedAt && (
            <span className={`meta completed ${beside ? 'sr-only' : ''}`}>
              <CircleCheckBig size={12} />
              Completed {formatDateTime(task.completedAt)}
            </span>
          )}
          {showAdded && <span className="meta">Added {formatDate(task.createdAt)}</span>}
        </div>
      </div>

      <div className="task-actions">
        {/* (A finished task's reminders don't go off: no ⏰ on it, unless it still has some to remove.) */}
        {reminders && onReminders && (!done || reminders.length > 0) && (
          <button
            ref={bell}
            type="button"
            className={`icon-btn reminders-btn ${reminders.length ? 'has' : ''}`}
            onClick={() => onReminders(task)}
            title={reminders.length ? `Reminders (${reminders.length})` : 'Add a reminder'}
            aria-label={reminders.length ? `Reminders (${reminders.length})` : 'Add a reminder'}
            aria-expanded={Boolean(panel)}
            data-reminders-toggle=""
          >
            <AlarmClock size={16} />
          </button>
        )}
        <button className="icon-btn" onClick={() => onEdit(task)} title="Edit">
          <Pencil size={16} />
        </button>
        <button className="icon-btn danger" onClick={() => onDelete(task)} title="Delete">
          <Trash2 size={16} />
        </button>
      </div>
      {panel}
    </li>
  );
}

const alike = <T extends object>(a: T, b: T) => {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
};
/**
 * A card is only drawn again when something on it is different: at a tick that's one card, not the whole list (on a slow
 * phone, drawing 50 took longer than all the rest). `beside` is made anew each time, so what's in it counts.
 */
export default memo(TaskItem, ({ beside: a, ...before }, { beside: b, ...after }) => alike(before, after) && (a === b || Boolean(a && b && alike(a, b))));

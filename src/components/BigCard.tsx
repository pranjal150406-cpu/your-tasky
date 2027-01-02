import { AlarmClock, Check, CircleDashed, Flag, Repeat, Text } from 'lucide-react';
import { memo, type CSSProperties } from 'react';
import { PRIORITY_LABELS } from '../constants';
import { useFlashCard } from '../hooks/useFlashCard';
import { useFollows } from '../hooks/useShapes';
import type { Reminder, Task } from '../types';
import { clockTime, dayFromToday, dayShort, formatDateTime, inSentence, lateBy, timeLeft } from '../utils/dates';
import type { DayView } from '../utils/dayPages';
import { nextReminder } from '../utils/reminders';
import { repeatText } from '../utils/repeat';
import { isOverdue } from '../utils/taskFilters';

interface Props {
  task: Task;
  view: DayView;
  now: Date;
  /** Its place on the page (DEALT at most): the first ones come in one after the other as it opens. */
  at: number;
  /** Always the same functions, like TaskItem's. */
  onToggle: (task: Task) => void;
  onOpen: (task: Task) => void;
  /** Pointed at from a notification (a new number each time; 0 = no). */
  flash: number;
  reminders?: Reminder[];
}

/** How crooked a card lies (degrees): always the same for the same task. */
function tiltOf(id: string): number {
  let sum = 0;
  for (const c of id) sum = (sum * 31 + c.charCodeAt(0)) % 997;
  return (sum % 2 ? 1 : -1) * (0.5 + (sum % 5) * 0.14);
}

/**
 * A task as a big card in its priority's colour, with the time in big letters (the look "cards" of Today, Upcoming,
 * Overdue and Completed; picked by the user 27 Dec 2026). Its plate lies a little crooked, like the Overview's boxes;
 * the words on it stay straight, so they stay sharp. Pressing it opens the task: edit, delete and reminders are there.
 */
function BigCard({ task, view, now, at, onToggle, onOpen, flash, reminders }: Props) {
  const ref = useFlashCard<HTMLLIElement>(flash);
  const follows = useFollows();
  const done = task.status === 'done';
  const late = isOverdue(task, now);
  const when = view === 'completed' ? task.completedAt : task.dueDate;
  const next = done ? null : nextReminder(reminders, now.getTime());
  // On Today every card is due today: how long is left says more. (A late one has its stamp for that.)
  const day = !when ? 'Some time ago' : view === 'today' && !late ? timeLeft(when, now) : dayShort(when, now);
  const top = view === 'completed' ? `Done ${inSentence(day)}` : day;

  return (
    <li
      ref={ref}
      data-id={task.id} // (for moving the cards: useListMotion)
      data-turn={task.repeat?.times || undefined}
      className={`big-card ${follows ? 'from-shape' : ''} big-${task.priority} ${done ? 'is-done' : ''} ${flash ? 'flash' : ''}`}
      style={{ '--tilt': `${tiltOf(task.id)}deg`, '--at': at } as CSSProperties}
    >
      <span className="big-plate" aria-hidden="true" />
      <div
        className="task-body"
        role="button"
        tabIndex={0}
        onClick={() => onOpen(task)}
        onKeyDown={(e) => {
          // (As on the other cards: or this key press reaches the window that has just opened.)
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen(task);
          }
        }}
      >
        <span className="big-top">
          <span>{top}</span>
          {late && <span className="big-stamp">{lateBy(task.dueDate!, now)} late</span>}
        </span>
        {when && <span className="big-time">{clockTime(when)}</span>}
        <span className="big-name">
          <span className="task-title">{task.title}</span>
        </span>
        <span className="big-foot">
          <span>
            <Flag size={12} strokeWidth={2.4} />
            {PRIORITY_LABELS[task.priority]}
          </span>
          {task.status === 'in_progress' && (
            <span>
              <CircleDashed size={12} strokeWidth={2.4} />
              In progress
            </span>
          )}
          {task.repeat && task.dueDate && (
            <span title="It repeats: ticked, it comes again">
              <Repeat size={12} strokeWidth={2.4} />
              {repeatText(task.repeat, task.dueDate)}
            </span>
          )}
          {next && (
            <span title={`Next reminder: ${formatDateTime(next.at)}`}>
              <AlarmClock size={12} strokeWidth={2.4} />
              {dayFromToday(next.at, now) === 'today' ? clockTime(next.at) : formatDateTime(next.at)}
            </span>
          )}
          {task.description && (
            <span title="It has details">
              <Text size={13} strokeWidth={2.4} aria-label="Has details" />
            </span>
          )}
        </span>
      </div>
      <button className={`check ${done ? 'checked' : ''}`} onClick={() => onToggle(task)} aria-label={done ? 'Mark as not done' : 'Mark as done'}>
        {done && <Check size={13} strokeWidth={3} />}
      </button>
    </li>
  );
}

/** (Drawn again only when something on it is different: see TaskItem.) */
export default memo(BigCard);

// Reminders (Personal mode) that have gone off: a box in the bottom corner for each (the newest on top), until you
// close it, open the task, snooze it (one every few hours: stop it), or mark the task done. They're the bell's 'reminder'
// notifications that you haven't read yet, so closing one here (or opening the bell) clears it on all your devices.
// A repeating one comes back each time it goes off, until it's stopped. A daily one ("Start studying", 8:00) hasn't got
// "Done": that would finish the task, and tomorrow there'd be no reminder. It has "Got it". (On a task that repeats it
// has "Done": the next one gets its reminder too.)
import { AlarmClock, BellOff, Check, ChevronDown, Repeat, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppNotification, Task } from '../types';
import { dueLine, reminderAlertKey, repeatText, SNOOZE_MINUTES, spanText } from '../utils/reminders';

/** How many boxes show at once (the rest are in the bell). */
const SHOW_MAX = 3;

interface Props {
  /** The reminders that went off and are still unread, newest first. */
  alerts: AppNotification[];
  /** Your own tasks (for their due dates). */
  tasks: Task[];
  now: Date;
  onOpen: (n: AppNotification) => void;
  onSnooze: (n: AppNotification, minutes: number) => void;
  /** A repeating one: stop it (the task's repeating reminders go). */
  onStop: (n: AppNotification) => void;
  onDone: (n: AppNotification) => void;
  onClose: (n: AppNotification) => void;
}

export default function ReminderAlerts({ alerts, tasks, now, onOpen, onSnooze, onStop, onDone, onClose }: Props) {
  if (!alerts.length) return null;
  const more = alerts.length - SHOW_MAX;
  return (
    <div className="reminder-alerts" role="region" aria-label="Reminders" aria-live="polite">
      {alerts.slice(0, SHOW_MAX).map((n) => (
        <Alert
          key={reminderAlertKey(n)}
          n={n}
          task={tasks.find((t) => t.id === n.taskId) ?? null}
          now={now.getTime()}
          onOpen={() => onOpen(n)}
          onSnooze={(m) => onSnooze(n, m)}
          onStop={() => onStop(n)}
          onDone={() => onDone(n)}
          onClose={() => onClose(n)}
        />
      ))}
      {more > 0 && (
        <p className="reminder-alerts-more">
          {more} more reminder{more === 1 ? '' : 's'} in the bell
        </p>
      )}
    </div>
  );
}

interface AlertProps {
  n: AppNotification;
  task: Task | null;
  now: number;
  onOpen: () => void;
  onSnooze: (minutes: number) => void;
  onStop: () => void;
  onDone: () => void;
  onClose: () => void;
}

function Alert({ n, task, now, onOpen, onSnooze, onStop, onDone, onClose }: AlertProps) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const title = task?.title ?? n.taskTitle ?? 'A task';
  const at = n.remindFor ? new Date(n.remindFor).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  const again = repeatText(n); // "every hour", "every day"
  const daily = n.repeatDays !== null;
  const gotIt = daily && !task?.repeat;
  const due = task?.dueDate ?? null;

  // The snooze list closes with Esc or a press outside it.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenu(false);
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  return (
    <section className="reminder-alert" aria-label={`Reminder: ${title}`}>
      <div className="reminder-alert-top">
        {again ? <Repeat size={14} aria-hidden="true" /> : <AlarmClock size={14} aria-hidden="true" />}
        <span>
          Reminder{at && <span className="reminder-alert-at"> · {at}</span>}
          {again && <span className="reminder-alert-at"> · {again}</span>}
        </span>
        <button
          type="button"
          className="icon-btn reminder-alert-x"
          onClick={onClose}
          aria-label={`Close the reminder for ${title}`}
          title={again ? 'Close (it comes back next time)' : 'Close'}
        >
          <X size={16} />
        </button>
      </div>
      <p className="reminder-alert-title">{title}</p>
      {(due || !daily) && <p className="reminder-alert-when">{dueLine(due, now)}</p>}
      <div className="reminder-alert-actions">
        <button type="button" className="btn btn-primary" onClick={onOpen}>
          Open
        </button>
        {again && !daily ? (
          <button type="button" className="btn btn-ghost reminder-stop-btn" onClick={onStop} title={`Stop reminding you ${again}`}>
            <BellOff size={14} />
            Stop
          </button>
        ) : (
          <div className="reminder-snooze" ref={menuRef}>
            <button type="button" className="btn btn-ghost" onClick={() => onSnooze(SNOOZE_MINUTES[0])}>
              Snooze {spanText(SNOOZE_MINUTES[0])}
            </button>
            <button
              type="button"
              className="btn btn-ghost reminder-snooze-more"
              onClick={() => setMenu((m) => !m)}
              aria-label="Snooze for longer"
              aria-expanded={menu}
              aria-haspopup="menu"
            >
              <ChevronDown size={15} />
            </button>
            {menu && (
              <ul className="reminder-snooze-menu" role="menu" aria-label="Snooze for">
                {SNOOZE_MINUTES.map((m) => (
                  <li key={m} role="none">
                    <button type="button" role="menuitem" onClick={() => onSnooze(m)} autoFocus={m === SNOOZE_MINUTES[0]}>
                      {spanText(m)}
                    </button>
                  </li>
                ))}
                {daily && (
                  <li role="none" className="reminder-snooze-stop">
                    <button type="button" role="menuitem" onClick={onStop}>
                      <BellOff size={14} aria-hidden="true" />
                      Stop this reminder
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
        <button
          type="button"
          className="btn btn-ghost reminder-done-btn"
          onClick={gotIt ? onClose : onDone}
          title={gotIt ? 'Close it: it comes back on its next day' : undefined}
        >
          <Check size={14} />
          {gotIt ? 'Got it' : 'Done'}
        </button>
      </div>
    </section>
  );
}

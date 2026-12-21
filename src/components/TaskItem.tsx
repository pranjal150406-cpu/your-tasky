import { CalendarClock, Check, CircleCheckBig, Flag, Pencil, Play, Trash2 } from 'lucide-react';
import { PRIORITY_LABELS, STATUS_LABELS } from '../constants';
import { useFlashCard } from '../hooks/useFlashCard';
import type { Task } from '../types';
import { formatDate, formatDateTime } from '../utils/dates';
import { isOverdue } from '../utils/taskFilters';

interface Props {
  task: Task;
  /** Current time (refreshed every minute), so a task turns overdue live. */
  now?: Date;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Pointed at from a notification: scroll to this card and make it glow (a new number each time; 0 = no). */
  flash?: number;
}

export default function TaskItem({ task, now, onToggle, onEdit, onDelete, flash = 0 }: Props) {
  const done = task.status === 'done';
  const overdue = isOverdue(task, now);
  const ref = useFlashCard<HTMLLIElement>(flash);

  return (
    <li ref={ref} className={`task ${done ? 'is-done' : ''} ${overdue ? 'is-overdue' : ''} ${flash ? 'flash' : ''} priority-edge-${task.priority}`}>
      <button
        className={`check ${done ? 'checked' : ''}`}
        onClick={onToggle}
        aria-label={done ? 'Mark as not done' : 'Mark as done'}
      >
        {done && <Check size={13} strokeWidth={3} />}
      </button>

      <div
        className="task-body"
        role="button"
        tabIndex={0}
        onClick={onEdit}
        onKeyDown={(e) => {
          // Like a button: Enter or Space. preventDefault, or the rest of this key press reaches the window that
          // has just opened (its first box) and saves it at once.
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onEdit();
          }
        }}
      >
        <span className="task-title">{task.title}</span>
        {task.description && <p className="task-desc">{task.description}</p>}

        <div className="task-meta">
          <span className={`badge priority-${task.priority}`}>
            <Flag size={11} />
            {PRIORITY_LABELS[task.priority]}
          </span>
          <span className={`badge status-${task.status}`}>{STATUS_LABELS[task.status]}</span>
          {task.startDate && (
            <span className="meta">
              <Play size={12} />
              Starts {formatDateTime(task.startDate)}
            </span>
          )}
          {task.dueDate && (
            <span className={`meta ${overdue ? 'overdue' : ''}`}>
              <CalendarClock size={12} />
              {overdue ? 'Overdue · ' : 'Due '}
              {formatDateTime(task.dueDate)}
            </span>
          )}
          {task.completedAt && (
            <span className="meta completed">
              <CircleCheckBig size={12} />
              Completed {formatDateTime(task.completedAt)}
            </span>
          )}
          <span className="meta subtle">Added {formatDate(task.createdAt)}</span>
        </div>
      </div>

      <div className="task-actions">
        <button className="icon-btn" onClick={onEdit} title="Edit">
          <Pencil size={16} />
        </button>
        <button className="icon-btn danger" onClick={onDelete} title="Delete">
          <Trash2 size={16} />
        </button>
      </div>
    </li>
  );
}

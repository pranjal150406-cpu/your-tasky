import { Check, ChevronDown, ChevronUp, CircleCheckBig, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef } from 'react';
import { useFlashCard, type CardFlash } from '../hooks/useFlashCard';
import type { Task } from '../types';
import { finishedWhen } from '../utils/dates';

/** This many show until you press "Show all". */
export const DONE_SHOWN = 3;
/** With more than this many open, there's a "Show less" under them too: the one at the top is out of sight by then. */
const LONG = 8;

interface RowProps {
  task: Task;
  now: Date;
  onUntick: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Pointed at from a notification (0: no). */
  flash: number;
}

/** A finished task in one line: its tick (press it: not done after all), its name (opens it), and when you finished it. */
function DoneRow({ task, now, onUntick, onEdit, onDelete, flash }: RowProps) {
  const ref = useFlashCard<HTMLLIElement>(flash);
  const when = task.completedAt ? finishedWhen(task.completedAt, now) : null;
  return (
    <li ref={ref} className={`finished-row ${flash ? 'flash' : ''}`} data-move={`finished-${task.id}`}>
      <button type="button" className="check" onClick={onUntick} title="Not done after all" aria-label={`Mark “${task.title}” as not done`}>
        <Check size={12} strokeWidth={3.2} />
      </button>
      <button type="button" className="finished-name" onClick={onEdit} title={task.title}>
        {task.title}
      </button>
      {when && (
        <time dateTime={task.completedAt!}>
          <span className="sr-only">Finished </span>
          <span className="finished-long">{when.long}</span>
          <span className="finished-short">{when.short}</span>
        </time>
      )}
      <button type="button" className="icon-btn danger finished-bin" onClick={onDelete} title="Delete" aria-label={`Delete “${task.title}”`}>
        <Trash2 size={15} />
      </button>
    </li>
  );
}

interface Props {
  /** The finished ones, in the order they show. */
  tasks: Task[];
  now: Date;
  /** "Show all" was pressed. */
  open: boolean;
  onOpen: (open: boolean) => void;
  /** They all show anyway: you're searching, or filtering. */
  all: boolean;
  onUntick: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  flash: CardFlash | null;
}

/**
 * All tasks: the finished ones, in a green box of their own under the open ones, so nobody takes them for something to
 * do. The newest three, and "Show all" (asked by the user 1 Jan 2027; the look was picked from three pictures).
 * It's made of pieces with a background each (data-move): they move with the cards (useListMotion).
 */
export default function DoneBox({ tasks, now, open, onOpen, all, onUntick, onEdit, onDelete, flash }: Props) {
  const title = useId();
  const head = useRef<HTMLDivElement>(null);
  const more = tasks.length > DONE_SHOWN && !all;
  const shown = all || open ? tasks : tasks.slice(0, DONE_SHOWN);
  const button = (
    <button type="button" className="finished-more" aria-expanded={open} onClick={() => onOpen(!open)}>
      {open ? 'Show less' : 'Show all'}
      {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
    </button>
  );
  // "Show less" from under a long list: the box's top is where you are then, not somewhere further up.
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current && !open && head.current && head.current.getBoundingClientRect().top < 0) head.current.scrollIntoView({ block: 'start' });
    wasOpen.current = open;
  }, [open]);
  return (
    <section className="finished-box" aria-labelledby={title}>
      <div className="finished-head" data-move="finished-head" ref={head}>
        <h2 id={title}>
          <CircleCheckBig size={19} aria-hidden="true" />
          Done <small>{tasks.length}</small>
        </h2>
        {more && button}
      </div>
      <ul>
        {shown.map((task) => (
          <DoneRow
            key={task.id}
            task={task}
            now={now}
            onUntick={() => onUntick(task)}
            onEdit={() => onEdit(task)}
            onDelete={() => onDelete(task)}
            flash={flash?.id === task.id ? flash.n : 0}
          />
        ))}
      </ul>
      {more && open && tasks.length > LONG && (
        <div className="finished-end" data-move="finished-end">
          {button}
        </div>
      )}
    </section>
  );
}

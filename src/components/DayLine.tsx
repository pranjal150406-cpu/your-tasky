import { useMemo, type ReactElement } from 'react';
import { useFollows } from '../hooks/useShapes';
import type { Task } from '../types';
import { clockTime } from '../utils/dates';
import { besideTask, byDay, DEALT, type Beside, type DayView } from '../utils/dayPages';
import { isOverdue } from '../utils/taskFilters';

interface Props {
  view: DayView;
  /** The ones to show, in their order. */
  tasks: Task[];
  /** They're in the order of time. Then each day has its heading, and on Today there's "Now". */
  byTime: boolean;
  now: Date;
  /** Draws a task's card. `at`: its place on the page (0 is the first; DEALT for all after that, so they stay as they are when one goes). */
  card: (task: Task, beside: Beside, at: number) => ReactElement;
}

/**
 * The tasks of Today, Upcoming, Overdue or Completed under the coloured top, on a line that runs down the page (picked
 * by the user 27 Dec 2026). They're on it like beads on a string: the circle you tick is on the line, the time stands
 * beside it. A day is a small calendar sheet on the line; "Now" comes after what's late and before what's next.
 */
export default function DayLine({ view, tasks, byTime, now, card }: Props) {
  const days = useMemo(() => (byTime && view !== 'today' ? byDay(tasks, view, now) : null), [byTime, view, tasks, now]);
  const from = useFollows() ? 'from-shape' : '';
  const draw = (task: Task, at: number) => card(task, besideTask(task, view, now, days !== null), Math.min(at, DEALT));

  if (days) {
    return (
      <>
        <i className={`day-line from-day ${from}`} data-move="line" aria-hidden="true" />
        {days.map(({ key, day, name, tasks: its, from }) => (
          <section key={key} className="day-group">
            <h2 className={`day-heading ${from}`} data-move={`day-${key}`}>
              <span className="day-leaf" aria-hidden="true">
                {day ? (
                  <>
                    <small>{day.toLocaleDateString(undefined, { weekday: 'short' })}</small>
                    {day.getDate()}
                  </>
                ) : (
                  '…'
                )}
              </span>
              {name}
            </h2>
            <ul className="task-list">{its.map((task, i) => draw(task, from + i))}</ul>
          </section>
        ))}
      </>
    );
  }

  const cards = tasks.map(draw);
  const late = tasks.filter((t) => isOverdue(t, now)).length;
  const showNow = byTime && view === 'today';
  if (showNow) {
    cards.splice(
      late, // (what's late comes first)
      0,
      <li key="now" className="day-now" data-move="now">
        <b>{clockTime(now.toISOString())}</b>
        <i aria-hidden="true" />
        Now
      </li>,
    );
  }
  return (
    <>
      {/* (data-move: when the last task goes, the line fades with it. See useListMotion.) */}
      <i className={`day-line ${showNow && !late ? 'from-now' : ''} ${from}`} data-move="line" aria-hidden="true" />
      <ul className="task-list">{cards}</ul>
    </>
  );
}

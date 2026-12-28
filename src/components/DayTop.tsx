import type { CSSProperties, ReactNode } from 'react';
import { useFollows } from '../hooks/useShapes';
import type { Task } from '../types';
import { daysAway, dueWhen, lateBy } from '../utils/dates';
import { doneToday, pageLine, sevenDays, type DayView, type WeekDay } from '../utils/dayPages';
import { isOverdue, matchesView, shortName, sortTasks } from '../utils/taskFilters';
import OverviewIcon, { type OverviewIconKind } from './OverviewIcons';
import { WordsSoon } from './Skeletons';

interface Props {
  view: DayView;
  /** The page's name. */
  title: string;
  /** All your tasks: what the top says is about the whole page, whatever you search for. */
  tasks: Task[];
  now: Date;
  /** They're on their way: bars stand where the words about them will be. */
  loading?: boolean;
  /** They never were on this device: what stands there meanwhile. */
  waiting?: string;
  /** Goes to a task's card (a day was pressed). Nothing for a task that isn't shown now: it says so. */
  goTo: (task: Task) => (() => void) | undefined;
}

const PICTURES: Record<DayView, OverviewIconKind> = { today: 'today', upcoming: 'plan', overdue: 'late', completed: 'cup' };

const weekday = (at: Date, length: 'short' | 'long') => at.toLocaleDateString(undefined, { weekday: length });
const tasksText = (n: number) => `${n} task${n === 1 ? '' : 's'}`;

/** One day of the seven: a button to its first task, if that's on the page now. */
function Day({ className, label, onPress, children }: { className: string; label: string; onPress?: () => void; children: ReactNode }) {
  const inside = (
    <>
      <span className="sr-only">{label}</span>
      <span className="day-inside" aria-hidden="true">
        {children}
      </span>
    </>
  );
  return (
    <li>
      {onPress ? (
        <button type="button" className={className} onClick={onPress} title={label}>
          {inside}
        </button>
      ) : (
        <span className={className} title={label}>
          {inside}
        </span>
      )}
    </li>
  );
}

/** Today's work as a ring that fills up with every tick. Empty while the tasks are on their way. */
function Ring({ done, all }: { done: number; all: number }) {
  if (!all) {
    return (
      <svg className="day-ring" viewBox="0 0 92 92" fill="none" aria-hidden="true">
        <circle cx="46" cy="46" r="37" />
      </svg>
    );
  }
  return (
    <svg className="day-ring" viewBox="0 0 92 92" fill="none" role="img" aria-label={`${done} of ${all} done`}>
      <circle cx="46" cy="46" r="37" />
      {done > 0 && <circle className="day-ring-done" cx="46" cy="46" r="37" pathLength={1} strokeDasharray={`${done / all} 1`} transform="rotate(-90 46 46)" />}
      <text className={all > 9 ? 'long' : ''} x="46" y="49">
        {done} of {all}
      </text>
      <text className="small" x="46" y="63">
        done
      </text>
    </svg>
  );
}

/** `known`: the tasks are there. Without them it only names the days ("Monday: nothing" might not be true). */
interface WeekProps {
  week: WeekDay[];
  known: boolean;
  goTo: Props['goTo'];
}

/** The next seven days, with a dot for each task (at most three). */
function NextDays({ week, known, goTo }: WeekProps) {
  return (
    <ul className="day-week">
      {week.map(({ at, tasks }) => (
        <Day
          key={at.getTime()}
          className={`day-box ${tasks.length ? '' : 'free'}`}
          label={`${at.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${known ? `: ${tasks.length ? tasksText(tasks.length) : 'nothing'}` : ''}`}
          onPress={tasks[0] && goTo(sortTasks(tasks, 'due')[0])}
        >
          <span>{weekday(at, 'short')}</span>
          <b>{at.getDate()}</b>
          <span className="day-dots">
            {tasks.slice(0, 3).map((t) => (
              <i key={t.id} />
            ))}
          </span>
        </Day>
      ))}
    </ul>
  );
}

/** What you finished on each of the last seven days. The best one stands out, with its number. */
function LastDays({ week, known, goTo, best }: WeekProps & { best: WeekDay | null }) {
  const most = Math.max(1, ...week.map((d) => d.tasks.length));
  return (
    <ul className="day-week bars">
      {week.map((day) => {
        const n = day.tasks.length;
        return (
          <Day
            key={day.at.getTime()}
            className={`day-bar ${n ? '' : 'none'} ${day === best ? 'best' : ''}`}
            label={`${weekday(day.at, 'long')}${known ? `: ${n || 'nothing'} finished` : ''}`}
            onPress={n ? goTo(sortTasks(day.tasks, 'finished')[0]) : undefined}
          >
            <span className="day-column" style={{ '--part': n / most } as CSSProperties}>
              {day === best && <b>{n}</b>}
              <i />
            </span>
            <span>{weekday(day.at, 'short')}</span>
          </Day>
        );
      })}
    </ul>
  );
}

/**
 * The coloured top of Today, Upcoming, Overdue and Completed, over their list (picked by the user 27 Dec 2026): the
 * page's name and picture in its own colour, what's going on there, and a small chart on the right (on phones under
 * it): a ring for today's work, the next seven days, how late the oldest one is, or what you finished this week.
 */
export default function DayTop({ view, title, tasks, now, loading = false, waiting, goTo }: Props) {
  const follows = useFollows(); // (another page's shapes stood here until now: then it's there at once, as they are)
  const known = !loading && waiting === undefined;
  const here = known ? tasks.filter((t) => matchesView(t, view, now)) : [];
  let line: ReactNode = loading ? <WordsSoon w={13} label="Loading your tasks…" /> : (waiting ?? pageLine(view, tasks, now));
  let more: ReactNode = loading ? <WordsSoon w={10} /> : null;
  let side: ReactNode = null;

  if (view === 'today') {
    const done = doneToday(tasks, now);
    const late = tasks.filter((t) => isOverdue(t, now)).length;
    if (known || loading) line = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    if (known) {
      if (here.length + late)
        more = (
          <>
            {here.length > 0 && `${here.length} left${late ? ' · ' : ''}`}
            {late > 0 && <b>{late} overdue</b>}
          </>
        );
      if (here.length + done) side = <Ring done={done} all={here.length + done} />;
    } else if (loading) side = <Ring done={0} all={0} />;
  } else if (view === 'upcoming') {
    const next = sortTasks(here, 'due')[0];
    if (next) {
      more = `Next: ${shortName(next.title, 34)} · ${dueWhen(next.dueDate!)}`;
    }
    side = <NextDays week={sevenDays(here, view, now)} known={known} goTo={goTo} />;
  } else if (view === 'overdue') {
    const oldest = sortTasks(here, 'due')[0];
    if (oldest) {
      const one = here.length === 1;
      const late = lateBy(oldest.dueDate!, now);
      line = `${tasksText(here.length)} ${one ? 'is' : 'are'} waiting for you`;
      more = (
        <>
          <span className="day-wide">{one ? 'Do it, or give it a new date' : 'Do them, or give them a new date'}</span>
          <span className="day-narrow">{one ? `It’s ${late} late` : `The oldest one is ${late} late`}</span>
        </>
      );
      side = (
        <p className="day-oldest day-wide">
          <b>{late}</b>
          {one ? 'late' : 'the oldest one'}
        </p>
      );
    }
  } else {
    const week = sevenDays(here, view, now);
    // The best day: from two finished tasks on; of two that are as good, the later one.
    const best = week.reduce<WeekDay | null>((b, d) => (d.tasks.length >= Math.max(2, b?.tasks.length ?? 0) ? d : b), null);
    if (best) {
      const away = daysAway(best.at.toISOString(), now);
      more = `Your best day: ${away === 0 ? 'today' : away === -1 ? 'yesterday' : weekday(best.at, 'long')}, with ${best.tasks.length}`;
    }
    side = <LastDays week={week} known={known} goTo={goTo} best={best} />;
  }

  return (
    <section className={`day-top ${side ? `with-${view}` : ''} ${follows ? 'at-once' : ''}`} aria-labelledby="day-title">
      <span className="day-pic" aria-hidden="true">
        <OverviewIcon kind={PICTURES[view]} day={now.getDate()} />
      </span>
      <div className="day-words">
        <h1 id="day-title">{title}</h1>
        <p>{line}</p>
        {more && <p className="day-more">{more}</p>}
      </div>
      {side}
    </section>
  );
}

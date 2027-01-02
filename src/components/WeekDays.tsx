import { EVERY_DAY, WEEK } from '../utils/reminders';

interface Props {
  /** The ones that are on: 1 Monday … 7 Sunday. */
  days: number[];
  onChange: (days: number[]) => void;
}

/** Seven buttons, Monday to Sunday, each on or off: for a daily reminder, and for a task that repeats. */
export default function WeekDays({ days, onChange }: Props) {
  return (
    <div className="remind-days" role="group" aria-label="On which days">
      {WEEK.map((w) => {
        const on = days.includes(w.day);
        return (
          <button
            key={w.day}
            type="button"
            className={on ? 'on' : ''}
            aria-pressed={on}
            aria-label={w.name}
            onClick={() => onChange(EVERY_DAY.filter((d) => (d === w.day ? !on : days.includes(d))))}
          >
            {w.short}
          </button>
        );
      })}
    </div>
  );
}

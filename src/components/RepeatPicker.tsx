// A task's window: whether it repeats, and how. It has a row of its own, between "When" and "Remind me" (picked by the
// user 2 Jan 2027 from three pictures). What's picked here is saved with the task, like everything else in the window.
import { X } from 'lucide-react';
import { useRef } from 'react';
import { useNow } from '../hooks/useNow';
import type { Repeat, RepeatRule, RepeatUnit, Task } from '../types';
import { dayShort, inSentence } from '../utils/dates';
import { dayParts, EVERY_MOST, nextDue, nth, repeatFor, repeatRuleText } from '../utils/repeat';
import WeekDays from './WeekDays';

const KINDS = [
  { key: 'day', label: 'Every day' },
  { key: 'week', label: 'Every week' },
  { key: 'month', label: 'Every month' },
  { key: 'custom', label: 'Custom' },
] as const;
const UNITS: RepeatUnit[] = ['day', 'week', 'month', 'year'];
/** 31: a shorter month's last day. */
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/** What's set in the row so far. */
export interface RepeatPick {
  /** null: it doesn't repeat. */
  kind: (typeof KINDS)[number]['key'] | null;
  /** Custom: every how many, and of what. */
  every: string;
  unit: RepeatUnit;
  /** On which days of the week, and on which day of the month. null: on the due date's own (until you pick). */
  days: number[] | null;
  day: number | null;
}
export const NO_REPEAT: RepeatPick = { kind: null, every: '2', unit: 'week', days: null, day: null };

/** What a saved one looks like in the row. */
export function pickOf(repeat: Repeat | null | undefined): RepeatPick {
  if (!repeat) return NO_REPEAT;
  const { unit, every, days = null, day = null } = repeat;
  if (every === 1 && unit !== 'year') return { ...NO_REPEAT, kind: unit, days, day };
  return { kind: 'custom', every: String(every), unit, days, day };
}

/** Reads the row, for a task that's due at `due` (ISO): when it comes again, or why it can't yet. */
export function readRepeat(pick: RepeatPick, due: string | null): { rule: RepeatRule | null; problem: string } {
  const not = (problem: string) => ({ rule: null, problem });
  const is = (rule: RepeatRule) => ({ rule, problem: '' });
  if (!pick.kind) return not('');
  if (!due) return not('Pick when the first one is due.');
  const custom = pick.kind === 'custom';
  const every = custom ? Number(pick.every) : 1;
  if (custom && !(pick.every.trim() && Number.isInteger(every) && every >= 1 && every <= EVERY_MOST)) return not(`Type a number from 1 to ${EVERY_MOST}.`);
  const unit = pick.kind === 'custom' ? pick.unit : pick.kind;
  const its = dayParts(due);
  if (unit === 'day') return is({ unit, every });
  if (unit !== 'week') return is({ unit, every, day: pick.day ?? its.day });
  const days = pick.days ?? [its.weekday];
  return days.length ? is({ unit, every, days }) : not('Pick at least one day.');
}

interface Props {
  pick: RepeatPick;
  onPick: (pick: RepeatPick) => void;
  /** The due date set in the window (ISO). */
  due: string | null;
  /** The task as it was saved (null: a new one). */
  task: Task | null;
}

export default function RepeatPicker({ pick, onPick, due, task }: Props) {
  const now = useNow();
  const part = useRef<HTMLDivElement>(null);
  const set = (some: Partial<RepeatPick>) => onPick({ ...pick, ...some });
  const { rule, problem } = readRepeat(pick, due);
  const its = due ? dayParts(due) : null;
  const unit = pick.kind === 'custom' ? pick.unit : pick.kind;
  const next = rule && nextDue(due!, repeatFor(rule, due!, task), now.getTime());

  return (
    <div className="window-reminders" ref={part}>
      <div className="remind-kinds" role="group" aria-label="How often it repeats">
        {KINDS.map((k) => (
          <button key={k.key} type="button" className={pick.kind === k.key ? 'active' : ''} aria-pressed={pick.kind === k.key} onClick={() => set({ kind: k.key })}>
            {k.label}
          </button>
        ))}
      </div>
      {pick.kind && (
        <div className="unfold">
          <div>
            {pick.kind === 'custom' && (
              <div className="reminder-custom">
                <span>Every</span>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={EVERY_MOST}
                  inputMode="numeric"
                  value={pick.every}
                  onChange={(e) => set({ every: e.target.value })}
                  aria-label="Every how many"
                />
                <select
                  className="select"
                  value={pick.unit}
                  onChange={(e) => {
                    const unit = e.target.value as RepeatUnit;
                    set(unit === 'year' ? { unit, day: null } : { unit }); // (a year: on its due date)
                  }}
                  aria-label="Days, weeks, months or years"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>{pick.every.trim() === '1' ? u : `${u}s`}</option>
                  ))}
                </select>
              </div>
            )}
            {unit === 'week' && <WeekDays days={pick.days ?? (its ? [its.weekday] : [])} onChange={(days) => set({ days })} />}
            {unit === 'month' && its && (
              <label className="reminder-custom">
                <span>On the</span>
                <select className="select" value={pick.day ?? its.day} onChange={(e) => set({ day: Number(e.target.value) })} aria-label="On which day of the month">
                  {DAYS.map((d) => (
                    <option key={d} value={d}>{d === 31 ? 'last day' : nth(d)}</option>
                  ))}
                </select>
                <span>of the month</span>
              </label>
            )}
            <div className="picked-row">
              <p className={`reminder-goes ${rule ? '' : 'not-yet'}`} aria-live="polite">
                {rule ? (
                  <>
                    <b>{repeatRuleText(rule, due!)}</b>. Next one: {inSentence(dayShort(next!, now))}
                  </>
                ) : (
                  problem
                )}
              </p>
              <button
                type="button"
                className="icon-btn picked-x"
                onClick={() => {
                  onPick(NO_REPEAT);
                  // (This button goes with it: the keyboard goes to the four above.)
                  part.current?.querySelector<HTMLElement>('.remind-kinds button')?.focus();
                }}
                title="Don’t repeat it"
                aria-label="Don’t repeat it"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

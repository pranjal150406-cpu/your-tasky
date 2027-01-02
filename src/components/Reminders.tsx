// Reminders (Personal mode): the parts that show and set them. On a card (the ⏰ button opens ReminderPopover:
// changes save straight away) and in a task's window (WindowReminders: changes save with the task). Four kinds: once,
// at a time on the clock every day or on some days, before it's due, and every so often (the first one that long after
// it's added).
import { AlarmClock, ChevronDown, Copy, Plus, Repeat, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNow } from '../hooks/useNow';
import { PHONE } from '../services/lastPage';
import type { Reminder, ReminderWhen, Task } from '../types';
import { dayShort, dueWhen, formatDateTime, inSentence, toInputValue } from '../utils/dates';
import { askForPopUps } from '../utils/browserPopUps';
import { noTap } from '../utils/dom';
import { deviceZone } from '../utils/zones';
import WeekDays from './WeekDays';
import {
  clockText,
  dailyNext,
  dailyText,
  EVERY_DAY,
  EVERY_MAX,
  EVERY_MIN,
  EVERY_MINUTES,
  EVERY_UNITS,
  everyText,
  firesAt,
  MAX_MINUTES,
  nextFire,
  QUICK_MINUTES,
  quickTimes,
  REMINDERS_MAX,
  reminderText,
  repeats,
  spanText,
  UNITS,
  untilText,
  whenText,
  type Unit,
} from '../utils/reminders';

const MISSING = 'Reminders aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

/** Asks what "Add to all my tasks…" would do, then does it. Resolves with how many tasks got it (null: cancelled). */
export type AddToAll = (when: ReminderWhen) => Promise<number | null>;

/** The same reminder (so it isn't added twice). One "every 1 hour" a task, whenever it started. */
const sameWhen = (a: ReminderWhen, b: Pick<Reminder, 'at' | 'beforeDue' | 'every' | 'daily'>) =>
  'every' in a
    ? b.every === a.every
    : 'daily' in a
    ? b.daily !== null && a.daily.days.join() === b.daily.days.join() && dailyNext(a.daily, Date.now(), null) === dailyNext(b.daily, Date.now(), null)
    : 'at' in a
      ? b.at !== null && !repeats(b) && Date.parse(a.at) === Date.parse(b.at)
      : b.beforeDue === a.beforeDue;
/** One that isn't saved yet, as if it were. */
const asSaved = (w: ReminderWhen) => ({
  at: 'at' in w ? w.at : null,
  beforeDue: 'beforeDue' in w ? w.beforeDue : null,
  every: 'every' in w ? w.every : null,
  daily: 'daily' in w ? w.daily : null,
});

/**
 * A reminder that goes off every so often stops at the task's due date. On a task that repeats (`again`), a daily one
 * doesn't: it goes on with the next one (and while this one is late).
 */
const stopsAt = (due: string | null, daily: boolean, again: boolean) => (again && daily ? null : due);

/** When a saved reminder's chip says it goes off. A repeating one: its next time (in the window: with the dates typed there). */
function chipFires(r: Reminder, now: number, typed?: Pick<Reminder, 'from' | 'until'>): string | null {
  if (!repeats(r)) return r.firesAt;
  const t = nextFire(typed ? { ...r, ...typed, firesAt: null } : r, now);
  return t === null ? null : new Date(t).toISOString();
}

// ─────────────────────────────────────────────────────────────── A chip ────

interface ChipProps {
  text: string;
  /** When it goes off (null: once the task has a due date). */
  fires: string | null;
  now: number;
  onRemove: () => void;
  busy?: boolean;
  /** A repeating one ("Every hour"): `fires` is its next time. */
  repeat?: boolean;
  /** The task repeats: each next one gets this reminder too. */
  again?: boolean;
}

/** One reminder: "⏰ 1 hour before it’s due ✕", "↻ Every day at 8:00 AM ✕". Dimmed once its time has passed, or while it has none. */
function ReminderChip({ text, fires, now, onRemove, busy, repeat, again }: ChipProps) {
  const past = fires !== null && Date.parse(fires) <= now;
  const over = past || fires === null;
  const title =
    over && again
      ? 'Goes off again with the task’s next one'
      : fires === null
        ? repeat
          ? 'Stopped: it goes off up to the task’s due date'
          : 'Goes off once the task has a due date'
        : `${past ? 'Went off' : repeat ? 'Next one' : 'Goes off'} ${formatDateTime(fires)}`;
  return (
    <li className={`reminder-chip ${over && !again ? 'dim' : ''}`} title={title}>
      {repeat ? <Repeat size={14} aria-hidden="true" /> : <AlarmClock size={14} aria-hidden="true" />}
      <span>{text}</span>
      <button type="button" className="reminder-chip-x" onClick={onRemove} disabled={busy} aria-label={`Remove the reminder: ${text}`}>
        <X size={13} />
      </button>
    </li>
  );
}

// ─────────────────────────────────────────────────────── Picking one ────

type Kind = 'once' | 'daily' | 'before' | 'every';
const KINDS: { key: Kind; label: string }[] = [
  { key: 'once', label: 'Once' },
  { key: 'daily', label: 'Every day' },
  { key: 'before', label: 'Before it’s due' },
  { key: 'every', label: 'Every few hours' },
];

/** A number of minutes as the box's number and unit: 180 → 3 hours. */
function asAmount(minutes: number): { amount: string; unit: Unit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: 'days' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: String(minutes / 60), unit: 'hours' };
  return { amount: String(minutes), unit: 'minutes' };
}

/** The next whole hour (at least 15 minutes ahead), for "Once" to start at. */
function nextHour(now: number): string {
  const d = new Date(now + 15 * 60_000);
  d.setMinutes(60, 0, 0);
  return toInputValue(d.toISOString());
}

/** What's set in the boxes so far. Each kind keeps its own, so you can look at another one and come back. */
export interface Picker {
  /** null: no reminder. */
  kind: Kind | null;
  /** Once: the date and time. */
  at: string;
  /** Every day: the time ("08:00"), and on which days. */
  clock: string;
  days: number[];
  /** Before it's due, and every few hours: how many minutes, hours or days. */
  amount: string;
  unit: Unit;
}
export const newPicker = (kind: Kind | null = null): Picker => ({
  kind,
  at: nextHour(Date.now()),
  clock: '08:00',
  days: EVERY_DAY,
  amount: '1',
  unit: 'hours',
});

/** What a picker stands for. */
interface Picked {
  /** The reminder, or null while it can't be one: `problem` says why. */
  when: ReminderWhen | null;
  problem: string;
  /** What it will do: "Every day at 8:00 AM", and then ", until the task is done. Next: tomorrow". */
  does: string;
  then: string;
}

/** Reads the boxes, for a task that's due at `due` and starts at `start` (ISO or null). `again`: a task that repeats. */
export function readPicker(p: Picker, due: string | null, start: string | null, now: number, again = false): Picked {
  const not = (problem: string): Picked => ({ when: null, problem, does: '', then: '' });
  const stops = due ? 'it’s due' : 'the task is done';
  const too = again ? '. Then the same for each next one' : '';
  if (p.kind === 'once') {
    const t = p.at ? new Date(p.at).getTime() : NaN;
    if (Number.isNaN(t)) return not('Pick a date and time.');
    if (t <= now) return not('That time has already passed.');
    if (t > now + 2 * 365 * 864e5) return not('That’s too far ahead: 2 years at most.');
    const at = new Date(t).toISOString();
    return { when: { at }, problem: '', does: formatDateTime(at), then: `, ${untilText(at, now)}${too}` };
  }
  if (p.kind === 'daily') {
    if (!/^\d\d:\d\d/.test(p.clock)) return not('Pick a time.');
    if (!p.days.length) return not('Pick at least one day.');
    const daily = { clock: p.clock.slice(0, 5), days: p.days, zone: deviceZone() };
    const first = firesAt({ daily }, stopsAt(due, true, again), now, start);
    if (!first) return not(`It’s due ${dueWhen(due!)}, before this would go off. Pick another time or day.`);
    const next = `Next: ${inSentence(dayShort(first, new Date(now)))}`;
    return { when: { daily }, problem: '', does: dailyText(daily), then: again ? `. ${next}` : `, until ${stops}. ${next}` };
  }
  const minutes = Number(p.amount) * (UNITS.find((u) => u.key === p.unit)?.minutes ?? 1);
  const good = p.amount.trim() !== '' && Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_MINUTES;
  if (p.kind === 'before') {
    if (!good) return not('Pick a number from the list, or type one (up to 60 days).');
    if (!due) return not('Give the task a due date first.');
    const at = firesAt({ beforeDue: minutes }, due)!;
    const text = reminderText({ at: null, beforeDue: minutes });
    if (Date.parse(at) <= now) {
      // (Too late for this one, not for the next ones.)
      if (again) return { when: { beforeDue: minutes }, problem: '', does: text, then: ', from the next one on' };
      return not(`That time has already passed: it’s due ${dueWhen(due)}.`);
    }
    return { when: { beforeDue: minutes }, problem: '', does: formatDateTime(at), then: `, ${text.replace(/^When/, 'when')}${too}` };
  }
  if (p.kind === 'every') {
    if (!good) return not('Pick a number from the list, or type one.');
    if (minutes < EVERY_MIN || minutes > EVERY_MAX) return not('Pick from every 5 minutes to every week (168 hours).');
    const first = firesAt({ every: minutes }, due, now); // (the first one counts from when it's added)
    if (!first) {
      return not(
        Date.parse(due!) <= now
          ? `It was due ${dueWhen(due!)}: a repeating reminder stops at the due date.`
          : `It would first go off after it’s due (${dueWhen(due!)}): pick a shorter time.`,
      );
    }
    return { when: { every: minutes }, problem: '', does: everyText(minutes), then: `, until ${stops}. First: ${dueWhen(first)}${too}` };
  }
  return not('');
}

interface KindsProps {
  picker: Picker;
  onChange: (picker: Picker) => void;
}

/** "Once", "Every day", "Before it's due", "Every few hours". */
function PickerKinds({ picker, onChange }: KindsProps) {
  const pick = (kind: Kind) => {
    // "Every few hours" takes minutes or hours: a number of days becomes hours.
    const days = kind === 'every' && picker.unit === 'days';
    onChange({ ...picker, kind, ...(days ? { amount: String((Number(picker.amount) || 1) * 24), unit: 'hours' as const } : {}) });
  };
  return (
    <div className="remind-kinds" role="group" aria-label="When to remind you">
      {KINDS.map((k) => (
        <button key={k.key} type="button" className={picker.kind === k.key ? 'active' : ''} aria-pressed={picker.kind === k.key} onClick={() => pick(k.key)}>
          {k.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The time of day, big, and as it's written everywhere else here ("8:00 AM"). The browser's own time box lies over it,
 * unseen: it brings its list (a clock on phones) and takes what's typed. By itself it may say 20:00 where the sentence
 * under it says 8:00 PM.
 */
function ClockBox({ clock, onChange, onKeyDown }: { clock: string; onChange: (clock: string) => void; onKeyDown: (e: ReactKeyboardEvent) => void }) {
  const [, digits, half] = (clock ? clockText(clock) : '--:--').match(/^([\d:.-]+)\s*(.*)$/) ?? [null, clockText(clock), ''];
  return (
    <span className="remind-clock">
      <span aria-hidden="true">
        {digits} {half && <small>{half}</small>}
      </span>
      <ChevronDown size={15} aria-hidden="true" />
      <input
        type="time"
        value={clock}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Backspace' || e.key === 'Delete') return e.preventDefault(); // (half a time can't be seen here)
          onKeyDown(e);
        }}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker(); // (not only from its small icon)
          } catch {
            // this browser has no list: you type it
          }
        }}
        aria-label="At what time"
      />
    </span>
  );
}

interface BoxesProps extends KindsProps {
  now: number;
  /** Enter in one of the boxes. */
  onEnter?: () => void;
}

/** The boxes of the kind that's picked. */
function PickerBoxes({ picker, onChange, now, onEnter }: BoxesProps) {
  const { kind } = picker;
  const set = (some: Partial<Picker>) => onChange({ ...picker, ...some });
  // Enter in a box adds it (and doesn't save the task's window around it).
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter' || !onEnter) return;
    e.preventDefault();
    onEnter();
  };
  if (!kind) return null;
  if (kind === 'once') {
    return (
      <div className="remind-once">
        <div className="chips">
          {quickTimes(new Date(now)).map((q) => {
            const value = toInputValue(q.at.toISOString());
            return (
              <button key={q.label} type="button" className={`chip ${picker.at === value ? 'on' : ''}`} aria-pressed={picker.at === value} onClick={() => set({ at: value })}>
                {q.label}
              </button>
            );
          })}
        </div>
        <input type="datetime-local" className="input reminder-at" value={picker.at} onChange={(e) => set({ at: e.target.value })} onKeyDown={onKeyDown} aria-label="Date and time" />
      </div>
    );
  }
  if (kind === 'daily') {
    return (
      <div className="remind-daily">
        <ClockBox clock={picker.clock} onChange={(clock) => set({ clock })} onKeyDown={onKeyDown} />
        <WeekDays days={picker.days} onChange={(days) => set({ days })} />
      </div>
    );
  }
  const every = kind === 'every';
  const minutes = Number(picker.amount) * (UNITS.find((u) => u.key === picker.unit)?.minutes ?? 1);
  return (
    <div className="remind-amount">
      <div className="chips">
        {(every ? EVERY_MINUTES : QUICK_MINUTES).map((m) => {
          const on = picker.amount.trim() !== '' && minutes === m;
          return (
            <button key={m} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(asAmount(m))}>
              {spanText(m)}
            </button>
          );
        })}
      </div>
      <div className="reminder-custom">
        <span>{every ? 'or every' : 'or'}</span>
        <input type="number" className="input" min={0} inputMode="numeric" value={picker.amount} onChange={(e) => set({ amount: e.target.value })} onKeyDown={onKeyDown} aria-label="How many" />
        <select className="select" value={picker.unit} onChange={(e) => set({ unit: e.target.value as Unit })} aria-label={every ? 'Minutes or hours' : 'Minutes, hours or days'}>
          {(every ? EVERY_UNITS : UNITS).map((u) => (
            <option key={u.key} value={u.key}>{u.label}</option>
          ))}
        </select>
        {!every && <span>before it’s due</span>}
      </div>
    </div>
  );
}

/** What the picked one will do, or what's missing. */
function PickedText({ got }: { got: Picked }) {
  return (
    <p className={`reminder-goes ${got.when ? '' : 'not-yet'}`} aria-live="polite">
      {got.when ? (
        <>
          <b>{got.does}</b>
          {got.then}
        </>
      ) : (
        got.problem
      )}
    </p>
  );
}

const addedText = (n: number) => (n === 0 ? 'Nothing changed: they all have it already.' : `Added to ${n} task${n === 1 ? '' : 's'}.`);

interface AdderProps {
  /** The task's dates. */
  due: string | null;
  start: string | null;
  /** It repeats. */
  again: boolean;
  /** How many reminders the task has (10 at most). */
  count: number;
  /** Adds it (resolves once it's added; a rejection's message shows in the box). */
  onAdd: (when: ReminderWhen) => Promise<void>;
  onAddToAll: AddToAll;
}

/** On a card: pick one, and Add. */
function ReminderAdder({ due, start, again, count, onAdd, onAddToAll }: AdderProps) {
  const now = useNow().getTime();
  const [picker, setPicker] = useState(() => newPicker(due ? 'before' : 'once'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const got = readPicker(picker, due, start, now, again);
  const full = count >= REMINDERS_MAX;

  /** Adds it here, or to all of them (that asks first). */
  async function add(to: 'this' | 'all') {
    const w = got.when;
    if (!w || busy || (to === 'this' && full)) return;
    void askForPopUps(); // the first time: may the browser show reminders while you're in another tab?
    setBusy(to === 'this');
    setError('');
    setDone('');
    try {
      const n = to === 'this' ? await onAdd(w) : await onAddToAll(w);
      if (typeof n === 'number') setDone(addedText(n));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="reminder-adder" role="group" aria-label="Add a reminder">
      <PickerKinds picker={picker} onChange={setPicker} />
      <PickerBoxes picker={picker} onChange={setPicker} now={now} onEnter={() => void add('this')} />
      {full ? <p className="reminder-goes">This task has 10 reminders: remove one to add another.</p> : <PickedText got={got} />}
      <div className="reminder-adder-buttons">
        <button type="button" className="btn btn-primary" onClick={() => void add('this')} disabled={!got.when || busy || full}>
          Add
        </button>
        <button type="button" className="btn btn-ghost reminder-all-btn" onClick={() => void add('all')} disabled={!got.when || busy}>
          <Copy size={14} />
          Add to all my tasks…
        </button>
      </div>
      {done && <p className="reminder-done" role="status">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

// ─────────────────────────────────────────── On a card: the ⏰ pop-over ────

interface PopoverProps {
  task: Task;
  reminders: Reminder[];
  missing: boolean;
  onAdd: (when: ReminderWhen) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onAddToAll: AddToAll;
  /** `byKey`: closed with Esc (the keyboard goes back to the ⏰ button). */
  onClose: (byKey: boolean) => void;
}

/** The ⏰ on a card: the task's reminders and the add box, right there. Changes save straight away. */
export function ReminderPopover({ task, reminders, missing, onAdd, onRemove, onAddToAll, onClose }: PopoverProps) {
  const now = useNow().getTime();
  const ref = useRef<HTMLDivElement>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const box = ref.current;
    box?.focus({ preventScroll: true });
    box?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // A press outside closes it (not on the ⏰ button: that toggles it; not in a window over it, like "Add to all").
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el || box?.contains(el) || el.closest('[data-reminders-toggle], .modal-overlay')) return;
      onCloseRef.current(false);
      // On phones that's all it does: its step for Back goes just now, and nothing else may open meanwhile.
      if (window.matchMedia(PHONE).matches) noTap(800);
    };
    // Esc closes it, also when the keyboard is nowhere in particular (say, after its ✕ button went with its chip).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCloseRef.current(true);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  async function remove(id: string) {
    setRemoving(id);
    setError('');
    try {
      await onRemove(id);
      // Its ✕ had the keyboard and is gone now: keep the keyboard in here.
      if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div
      ref={ref}
      className="reminder-popover"
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose(true);
      }}
    >
      <div className="reminder-popover-head">
        <AlarmClock size={16} aria-hidden="true" />
        <h3 id={titleId}>
          Reminders <span className="reminder-popover-task">· {task.title}</span>
        </h3>
        <button type="button" className="icon-btn" onClick={() => onClose(true)} aria-label="Close the reminders">
          <X size={16} />
        </button>
      </div>
      {missing ? (
        <p className="field-hint">{MISSING}</p>
      ) : (
        <>
          {reminders.length > 0 && (
            <ul className="reminder-chips" aria-label="This task’s reminders">
              {reminders.map((r) => (
                <ReminderChip
                  key={r.id}
                  text={reminderText(r)}
                  fires={chipFires(r, now)}
                  repeat={repeats(r)}
                  again={Boolean(task.repeat)}
                  now={now}
                  onRemove={() => void remove(r.id)}
                  busy={removing === r.id}
                />
              ))}
            </ul>
          )}
          {error && <p className="field-error">{error}</p>}
          <ReminderAdder due={task.dueDate} start={task.startDate} again={Boolean(task.repeat)} count={reminders.length} onAdd={onAdd} onAddToAll={onAddToAll} />
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────── In a task's window: saved with it ────

/** What changes in the window, saved with the task: reminders to add, and ids of saved ones to remove. */
export interface ReminderChanges {
  add: ReminderWhen[];
  remove: string[];
}
export const NO_CHANGES: ReminderChanges = { add: [], remove: [] };

interface WindowProps {
  /** The task's reminders as saved (none for a new task). */
  saved: Reminder[];
  missing: boolean;
  /** The dates typed so far (ISO, or null). */
  due: string | null;
  start: string | null;
  /** A task that isn't saved yet. */
  isNew: boolean;
  /** It's set to repeat. */
  again: boolean;
  changes: ReminderChanges;
  onChange: (changes: ReminderChanges) => void;
  /** The one being picked: it's saved with the task as it stands there, so there's no Add to forget. */
  picker: Picker;
  onPicker: (picker: Picker) => void;
  onAddToAll: AddToAll;
}

/** What's added with the window: the ones put aside ("Another reminder") and the one in the boxes, each once. */
export function toAdd(changes: ReminderChanges, picked: ReminderWhen | null): ReminderWhen[] {
  return picked && !changes.add.some((w) => sameWhen(picked, asSaved(w))) ? [...changes.add, picked] : changes.add;
}

/** The "Remind me" part of a task's window. Nothing is saved until the window is. */
export function WindowReminders({ saved, missing, due, start, isNew, again, changes, onChange, picker, onPicker, onAddToAll }: WindowProps) {
  const now = useNow().getTime();
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  // Its ✕ had the keyboard and is gone once pressed: then it goes to the kinds.
  const part = useRef<HTMLDivElement>(null);
  const toKinds = () => part.current?.querySelector<HTMLElement>('.remind-kinds button')?.focus();
  if (missing) return <span className="field-hint">{MISSING}</span>;

  const kept = saved.filter((r) => !changes.remove.includes(r.id));
  const count = kept.length + changes.add.length;
  const got = readPicker(picker, due, start, now, again);
  const w = got.when;
  const pick = (next: Picker) => {
    setDone('');
    setError('');
    onPicker(next);
  };
  async function addToAll() {
    if (!w) return;
    setDone('');
    setError('');
    try {
      const n = await onAddToAll(w);
      if (n === null) return;
      setDone(addedText(n));
      if (!isNew) onPicker(newPicker()); // (this one has it now too; a new task gets it once it's saved)
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="window-reminders" ref={part}>
      {count > 0 && (
        <ul className="reminder-chips" aria-label="This task’s reminders">
          {kept.map((r) => (
            <ReminderChip
              key={r.id}
              text={reminderText(r)}
              fires={repeats(r) ? chipFires(r, now, { from: start, until: stopsAt(due, r.daily !== null, again) }) : (r.at ?? firesAt({ beforeDue: r.beforeDue ?? 0 }, due))}
              repeat={repeats(r)}
              again={again}
              now={now}
              onRemove={() => onChange({ ...changes, remove: [...changes.remove, r.id] })}
            />
          ))}
          {changes.add.map((x, i) => (
            <ReminderChip
              key={`new-${i}`}
              text={whenText(x)}
              fires={firesAt(x, stopsAt(due, 'daily' in x, again), now, start)}
              repeat={'every' in x || 'daily' in x}
              again={again}
              now={now}
              onRemove={() => onChange({ ...changes, add: changes.add.filter((_, j) => j !== i) })}
            />
          ))}
        </ul>
      )}
      {count >= REMINDERS_MAX ? (
        <p className="reminder-goes">This task has 10 reminders: remove one to add another.</p>
      ) : (
        <>
          <PickerKinds picker={picker} onChange={pick} />
          {picker.kind && (
            <div className="unfold">
              <div>
                <PickerBoxes picker={picker} onChange={pick} now={now} />
                <div className="picked-row">
                  <PickedText got={got} />
                  <button
                    type="button"
                    className="icon-btn picked-x"
                    onClick={() => {
                      pick(newPicker());
                      toKinds();
                    }}
                    title="Take this reminder off"
                    aria-label="Take this reminder off"
                  >
                    <X size={15} />
                  </button>
                </div>
                {w && (
                  <div className="picked-more">
                    {count + 1 < REMINDERS_MAX && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          // This one is put aside, and the boxes are free for the next.
                          if (!kept.some((r) => sameWhen(w, r))) onChange({ ...changes, add: toAdd(changes, w) });
                          pick(newPicker());
                          toKinds();
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                        Another reminder
                      </button>
                    )}
                    <button type="button" className="link-btn" onClick={() => void addToAll()}>
                      <Copy size={13} aria-hidden="true" />
                      Add to all my tasks…
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {done && <p className="reminder-done" role="status">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

// ─────────────────────────────────────── "Add to all my tasks…": asks first ────

/** “A”, “A” and “B”, or “A”, “B” and 3 more. */
function names(list: Task[]): string {
  const q = list.slice(0, 2).map((t) => `“${t.title}”`);
  if (list.length <= 2) return q.join(' and ');
  return `${q.join(', ')} and ${list.length - 2} more`;
}
const are = (list: Task[], one: string, many: string) => (list.length === 1 ? one : many);

interface AllProps {
  when: ReminderWhen;
  /** Your own tasks. */
  tasks: Task[];
  byTask: ReadonlyMap<string, Reminder[]>;
  /** Adds it; resolves with how many tasks got it. */
  onConfirm: () => Promise<number>;
  onDone: (added: number | null) => void;
}

/** Says which tasks would get the reminder (and which are left out, and why) before adding it to them. */
export function AddToAllDialog({ when, tasks, byTask, onConfirm, onDone }: AllProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const titleId = useId();
  const before = 'beforeDue' in when;
  const again = 'every' in when || 'daily' in when;
  const now = Date.now();
  const open = tasks.filter((t) => t.status !== 'done');
  const has = (t: Task) => (byTask.get(t.id) ?? []).some((r) => sameWhen(when, r));
  const noDue = before ? open.filter((t) => !t.dueDate) : [];
  const overdue = before ? open.filter((t) => !t.repeat && t.dueDate && Date.parse(t.dueDate) <= now) : []; // (one that repeats has a next one)
  // A repeating one: left out where it would first go off after the task is due.
  const late = again ? open.filter((t) => t.dueDate && !firesAt(when, stopsAt(t.dueDate, 'daily' in when, Boolean(t.repeat)), now, t.startDate)) : [];
  const fits = open.filter((t) => !noDue.includes(t) && !overdue.includes(t) && !late.includes(t));
  const already = fits.filter(has);
  const full = fits.filter((t) => !has(t) && (byTask.get(t.id)?.length ?? 0) >= REMINDERS_MAX);
  const getting = fits.filter((t) => !has(t) && !full.includes(t));
  const what = whenText(when);

  // Esc closes this one only (not the task's window or the pop-over under it).
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onDoneRef.current(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      onDone(await onConfirm());
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-overlay add-all-overlay" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
      <div className="modal add-all" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="modal-header">
          <h2 id={titleId}>Add to all your tasks?</h2>
        </header>
        <div className="modal-body">
          {getting.length > 0 ? (
            <p className="add-all-main">
              “<b>{what}</b>” goes on <b>{getting.length}</b> of your unfinished tasks{getting.length <= 3 && <>: {names(getting)}</>}.
            </p>
          ) : (
            <p className="add-all-main">There’s no task to add “<b>{what}</b>” to.</p>
          )}
          <ul className="add-all-left-out field-hint">
            {already.length > 0 && <li>{names(already)} {are(already, 'has', 'have')} it already.</li>}
            {noDue.length > 0 && <li>{names(noDue)} {are(noDue, 'has', 'have')} no due date, so {are(noDue, 'it’s', 'they’re')} left out.</li>}
            {overdue.length > 0 && <li>{names(overdue)} {are(overdue, 'is', 'are')} overdue already, so {are(overdue, 'it’s', 'they’re')} left out.</li>}
            {late.length > 0 && (
              <li>
                {names(late)} {are(late, 'is', 'are')} due before it would first go off, so {are(late, 'it’s', 'they’re')} left out.
              </li>
            )}
            {full.length > 0 && <li>{names(full)} {are(full, 'has', 'have')} 10 reminders already.</li>}
            <li>Finished tasks are left out. New tasks start with none.</li>
          </ul>
          {error && <p className="form-error">{error}</p>}
        </div>
        <footer className="modal-footer">
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={() => onDone(null)} autoFocus={getting.length === 0}>
            {getting.length > 0 ? 'Cancel' : 'Close'}
          </button>
          {getting.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy} autoFocus>
              Add to {getting.length} task{getting.length === 1 ? '' : 's'}
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

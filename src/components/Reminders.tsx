// Reminders (Personal mode): the parts that show and set them. On a card (the ⏰ button opens ReminderPopover:
// changes save straight away) and in a task's window (WindowReminders: changes save with the task). Three kinds: at
// a time, before it's due, and every so often (repeating: the first one that long after it's added).
import { AlarmClock, Copy, Plus, Repeat, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNow } from '../hooks/useNow';
import { PHONE } from '../services/lastPage';
import type { Reminder, ReminderWhen, Task } from '../types';
import { dueWhen, formatDateTime, toInputValue } from '../utils/dates';
import { askForPopUps } from '../utils/browserPopUps';
import { noTap } from '../utils/dom';
import {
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
  spanText,
  UNITS,
  whenText,
  type Unit,
} from '../utils/reminders';

const MISSING = 'Reminders aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

/** Asks what "Add to all my tasks…" would do, then does it. Resolves with how many tasks got it (null: cancelled). */
export type AddToAll = (when: ReminderWhen) => Promise<number | null>;

/** The same reminder (so it isn't added twice). One "every 1 hour" a task, whenever it started. */
const sameWhen = (a: ReminderWhen, b: Pick<Reminder, 'at' | 'beforeDue' | 'every'>) =>
  'every' in a
    ? b.every === a.every
    : 'at' in a
      ? b.at !== null && !b.every && Date.parse(a.at) === Date.parse(b.at)
      : b.beforeDue === a.beforeDue;

/** When a saved reminder's chip says it goes off. A repeating one: its next time (up to `until`, the due date). */
function chipFires(r: Reminder, now: number, until = r.until): string | null {
  if (!r.every) return r.firesAt;
  const t = nextFire({ ...r, until }, now);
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
}

/** One reminder: "⏰ 1 hour before it’s due ✕", "↻ Every hour ✕". Dimmed once its time has passed, or while it has none. */
function ReminderChip({ text, fires, now, onRemove, busy, repeat }: ChipProps) {
  const past = fires !== null && Date.parse(fires) <= now;
  const title =
    fires === null
      ? repeat
        ? 'Stopped: it goes off up to the task’s due date'
        : 'Goes off once the task has a due date'
      : `${past ? 'Went off' : repeat ? 'Next one' : 'Goes off'} ${formatDateTime(fires)}`;
  return (
    <li className={`reminder-chip ${past || fires === null ? 'dim' : ''}`} title={title}>
      {repeat ? <Repeat size={14} aria-hidden="true" /> : <AlarmClock size={14} aria-hidden="true" />}
      <span>{text}</span>
      <button type="button" className="reminder-chip-x" onClick={onRemove} disabled={busy} aria-label={`Remove the reminder: ${text}`}>
        <X size={13} />
      </button>
    </li>
  );
}

// ─────────────────────────────────────────────────────── The add box ────

type Mode = 'at' | 'before' | 'every';
const MODES: { key: Mode; label: string }[] = [
  { key: 'at', label: 'At a time' },
  { key: 'before', label: 'Before it’s due' },
  { key: 'every', label: 'Every …' },
];

/** A number of minutes as the box's number and unit: 180 → 3 hours. */
function asAmount(minutes: number): { amount: string; unit: Unit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: 'days' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: String(minutes / 60), unit: 'hours' };
  return { amount: String(minutes), unit: 'minutes' };
}

/** The next whole hour (at least 15 minutes ahead), for "At a time" to start at. */
function nextHour(now: number): string {
  const d = new Date(now + 15 * 60_000);
  d.setMinutes(60, 0, 0);
  return toInputValue(d.toISOString());
}

interface AdderProps {
  /** The task's due date as it is now (in the window: what's typed so far). */
  due: string | null;
  /** How many reminders the task has (10 at most). */
  count: number;
  /** Adds it (resolves once it's added; a rejection's message shows in the box). */
  onAdd: (when: ReminderWhen) => Promise<void> | void;
  onAddToAll?: AddToAll;
  /** A Cancel button (the window's box closes). */
  onCancel?: () => void;
  /** Put the keyboard in it when it opens. */
  autoFocus?: boolean;
}

/** The box with the three kinds: at a time, before it's due, every so often. */
function ReminderAdder({ due, count, onAdd, onAddToAll, onCancel, autoFocus }: AdderProps) {
  const now = useNow().getTime();
  const [mode, setMode] = useState<Mode>(due ? 'before' : 'at');
  const [atValue, setAtValue] = useState(() => nextHour(Date.now()));
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState<Unit>('hours');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const minutes = Number(amount) * (UNITS.find((u) => u.key === unit)?.minutes ?? 1);
  const goodMinutes = amount.trim() !== '' && Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_MINUTES;
  // What would be added, or why it can't be (the Add button waits until it can).
  let when: ReminderWhen | null = null;
  let problem = '';
  let note = '';
  let then = '';
  if (mode === 'at') {
    const t = atValue ? new Date(atValue).getTime() : NaN;
    if (Number.isNaN(t)) problem = 'Pick a date and time.';
    else if (t <= now) problem = 'That time has already passed.';
    else if (t > now + 2 * 365 * 864e5) problem = 'That’s too far ahead: 2 years at most.';
    else when = { at: new Date(t).toISOString() };
  } else if (!goodMinutes) {
    problem = mode === 'every' ? 'Pick a number from the list, or type one.' : 'Pick a number from the list, or type one (up to 60 days).';
  } else if (mode === 'before') {
    if (!due) problem = 'Give the task a due date first.';
    else if (Date.parse(due) - minutes * 60_000 <= now) problem = `That time has already passed: it’s due ${dueWhen(due)}.`;
    else {
      when = { beforeDue: minutes };
      note = `due ${dueWhen(due)}`;
    }
  } else if (minutes < EVERY_MIN || minutes > EVERY_MAX) {
    problem = 'Pick from every 5 minutes to every week (168 hours).';
  } else if (due && now + minutes * 60_000 > Date.parse(due)) {
    problem =
      Date.parse(due) <= now
        ? `It was due ${dueWhen(due)}: a repeating reminder stops at the due date.`
        : `It would first go off after it’s due (${dueWhen(due)}): pick a shorter time.`;
  } else {
    // The first one counts from when it's added.
    when = { every: minutes };
    then = `, then ${everyText(minutes).toLowerCase()} ${due ? `until it’s due (${dueWhen(due)})` : 'until you stop it'}`;
  }
  const fires = when ? firesAt(when, due, now) : null;
  const full = count >= REMINDERS_MAX;
  const units = mode === 'every' ? EVERY_UNITS : UNITS;

  // "Every …" takes minutes or hours: a number of days becomes hours.
  const pickMode = (m: Mode) => {
    setMode(m);
    if (m === 'every' && unit === 'days') {
      setAmount(String((Number(amount) || 1) * 24));
      setUnit('hours');
    }
  };

  async function add() {
    const w = when;
    if (!w || busy || full) return;
    void askForPopUps(); // the first time: may the browser show reminders while you're in another tab?
    setBusy(true);
    setError('');
    setDone('');
    try {
      await onAdd(w);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function addToAll() {
    const w = when;
    if (!w || busy || !onAddToAll) return;
    void askForPopUps();
    setError('');
    setDone('');
    try {
      const n = await onAddToAll(w);
      if (n !== null) setDone(n === 0 ? 'Nothing changed: they all have it already.' : `Added to ${n} task${n === 1 ? '' : 's'}.`);
    } catch (err) {
      setError(errorText(err));
    }
  }

  // Enter in a box adds it (and doesn't save the task's window around it).
  const onEnter = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void add();
  };
  const pick = (m: number) => {
    const a = asAmount(m);
    setAmount(a.amount);
    setUnit(a.unit);
  };

  return (
    <div className="reminder-adder" role="group" aria-label="Add a reminder">
      <div className="segmented">
        {MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            className={mode === m.key ? 'active' : ''}
            aria-pressed={mode === m.key}
            onClick={() => pickMode(m.key)}
            autoFocus={autoFocus && mode === m.key}
          >
            {m.label}
          </button>
        ))}
      </div>

      {mode === 'at' ? (
        <>
          <div className="chips">
            {quickTimes(new Date(now)).map((q) => {
              const value = toInputValue(q.at.toISOString());
              return (
                <button key={q.label} type="button" className={`chip ${atValue === value ? 'on' : ''}`} aria-pressed={atValue === value} onClick={() => setAtValue(value)}>
                  {q.label}
                </button>
              );
            })}
          </div>
          <input
            type="datetime-local"
            className="input reminder-at"
            value={atValue}
            onChange={(e) => setAtValue(e.target.value)}
            onKeyDown={onEnter}
            aria-label="Date and time"
          />
        </>
      ) : (
        <>
          <div className="chips">
            {(mode === 'every' ? EVERY_MINUTES : QUICK_MINUTES).map((m) => (
              <button key={m} type="button" className={`chip ${goodMinutes && minutes === m ? 'on' : ''}`} aria-pressed={goodMinutes && minutes === m} onClick={() => pick(m)}>
                {spanText(m)}
              </button>
            ))}
          </div>
          <div className="reminder-custom">
            <span>{mode === 'every' ? 'or every' : 'or'}</span>
            <input
              type="number"
              className="input"
              min={0}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={onEnter}
              aria-label="How many"
            />
            <select
              className="select"
              value={unit}
              onChange={(e) => setUnit(e.target.value as Unit)}
              aria-label={mode === 'every' ? 'Minutes or hours' : 'Minutes, hours or days'}
            >
              {units.map((u) => (
                <option key={u.key} value={u.key}>{u.label}</option>
              ))}
            </select>
            {mode === 'before' && <span>before it’s due</span>}
          </div>
        </>
      )}

      <p className="reminder-goes" aria-live="polite">
        {full ? (
          'This task has 10 reminders: remove one to add another.'
        ) : fires ? (
          <>
            Goes off <b>{formatDateTime(fires)}</b>
            {note && ` (${note})`}
            {then}
          </>
        ) : (
          problem
        )}
      </p>

      <div className="reminder-adder-buttons">
        <button type="button" className="btn btn-primary" onClick={() => void add()} disabled={!when || busy || full}>
          Add
        </button>
        {onAddToAll && (
          <button type="button" className="btn btn-ghost reminder-all-btn" onClick={() => void addToAll()} disabled={!when || busy}>
            <Copy size={14} />
            Add to all my tasks…
          </button>
        )}
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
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
                  repeat={Boolean(r.every)}
                  now={now}
                  onRemove={() => void remove(r.id)}
                  busy={removing === r.id}
                />
              ))}
            </ul>
          )}
          {error && <p className="field-error">{error}</p>}
          <ReminderAdder due={task.dueDate} count={reminders.length} onAdd={onAdd} onAddToAll={onAddToAll} />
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
  /** The due date typed so far (ISO, or null). */
  due: string | null;
  /** A task that isn't saved yet: "Add to all" puts it on this one too, once it's saved. */
  isNew: boolean;
  changes: ReminderChanges;
  onChange: (changes: ReminderChanges) => void;
  onAddToAll: AddToAll;
}

/** The "Reminders" part of a task's window. Nothing is saved until the window is. */
export function WindowReminders({ saved, missing, due, isNew, changes, onChange, onAddToAll }: WindowProps) {
  const now = useNow().getTime();
  const [adding, setAdding] = useState(false);
  // Once the box closes, the keyboard goes back to "Add reminder" (the box had it).
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);
  const kept = saved.filter((r) => !changes.remove.includes(r.id));
  const count = kept.length + changes.add.length;
  const has = (w: ReminderWhen) => kept.some((r) => sameWhen(w, r)) || changes.add.some((a) => JSON.stringify(a) === JSON.stringify(w));
  const add = (w: ReminderWhen) => {
    if (has(w)) return;
    onChange({ ...changes, add: [...changes.add, w] });
  };

  return (
    <div className="field field-wide window-reminders">
      <span className="label">
        Reminders <span className="optional">(optional)</span>
      </span>
      {missing ? (
        <span className="field-hint">{MISSING}</span>
      ) : (
        <>
          <ul className="reminder-chips" aria-label="This task’s reminders">
            {kept.map((r) => (
              <ReminderChip
                key={r.id}
                text={reminderText(r)}
                fires={r.every ? chipFires(r, now, due) : (r.at ?? firesAt({ beforeDue: r.beforeDue ?? 0 }, due))}
                repeat={Boolean(r.every)}
                now={now}
                onRemove={() => onChange({ ...changes, remove: [...changes.remove, r.id] })}
              />
            ))}
            {changes.add.map((w, i) => (
              <ReminderChip
                key={`new-${i}`}
                text={whenText(w)}
                fires={firesAt(w, due, now)}
                repeat={'every' in w}
                now={now}
                onRemove={() => onChange({ ...changes, add: changes.add.filter((_, j) => j !== i) })}
              />
            ))}
            {!adding && (
              <li>
                <button ref={addButton} type="button" className="reminder-add-btn" onClick={() => setAdding(true)} disabled={count >= REMINDERS_MAX}>
                  <Plus size={14} />
                  Add reminder
                </button>
              </li>
            )}
          </ul>
          {adding && (
            <div
              onKeyDown={(e) => {
                // Esc closes the box first (not the whole window).
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setAdding(false);
              }}
            >
              <ReminderAdder
                due={due}
                count={count}
                onAdd={(w) => {
                  add(w);
                  setAdding(false);
                }}
                onAddToAll={async (w) => {
                  const n = await onAddToAll(w);
                  if (n !== null && isNew) add(w); // a new task gets it too, once it's saved
                  return n;
                }}
                onCancel={() => setAdding(false)}
                autoFocus
              />
            </div>
          )}
        </>
      )}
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
  const every = 'every' in when ? when.every : null;
  const now = Date.now();
  const open = tasks.filter((t) => t.status !== 'done');
  const has = (t: Task) => (byTask.get(t.id) ?? []).some((r) => sameWhen(when, r));
  const noDue = before ? open.filter((t) => !t.dueDate) : [];
  const overdue = before ? open.filter((t) => t.dueDate && Date.parse(t.dueDate) <= now) : [];
  // A repeating one: left out where it would first go off after the task is due.
  const late = every ? open.filter((t) => t.dueDate && Date.parse(t.dueDate) < now + every * 60_000) : [];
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

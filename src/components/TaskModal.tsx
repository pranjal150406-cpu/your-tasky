import { AlarmClock, CalendarDays, Check, ChevronDown, Circle, CircleDashed, ListChecks, Paperclip, Repeat, Undo2, UserRound, WifiOff, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS, TASK_DETAILS_MAX, TASK_TITLE_MAX } from '../constants';
import { useInternet } from '../hooks/useInternet';
import { teamService } from '../services/teams';
import type { Priority, Reminder, RepeatRule, Task, TaskInput, TaskStatus, Team, TeamMember } from '../types';
import { askForPopUps } from '../utils/browserPopUps';
import { atHour, dueWhen, formatDateTime, fromInputValue, toInputValue } from '../utils/dates';
import { reducedMotion } from '../utils/motion';
import { firstDue, repeatFor } from '../utils/repeat';
import { DAY_MS } from '../utils/zones';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';
import { newPicker, NO_CHANGES, readPicker, toAdd, WindowReminders, type AddToAll, type ReminderChanges } from './Reminders';
import RepeatPicker, { pickOf, readRepeat, type RepeatPick } from './RepeatPicker';
import SmoothHeight from './SmoothHeight';
import { StagedFiles } from './TaskFiles';

/** Team mode (the owner): the task goes to someone in one of your teams. */
export interface GiveTo {
  /** The teams you own. A new task can go to any of them; a task you already gave stays in its team. */
  teams: Team[];
  /** The team to start with (or the task's team). */
  teamId: string;
  /** Who does the task now (when editing one). */
  assigneeId?: string | null;
  /** Their name, in case they've left the team (then they're not in its member list). */
  assigneeName?: string | null;
  /** Chat messages the person doing it can read (offered to the next person when it changes hands). */
  chatCount?: number;
  /** The member's files the person doing it can see (offered with the chat). */
  fileShare?: number;
}

/** Who the task goes to, picked in the window. */
export interface GiveChoice {
  teamId: string;
  assigneeId: string;
  /** Giving it to someone else: let them read the chat and see the member's files so far. */
  shareChat?: boolean;
  /** A new task: files to upload once it's given. */
  files?: File[];
}

/** Personal mode: the task's reminders (the "Remind me" part, saved with the task). */
export interface WindowReminderProps {
  /** As saved (none for a new task). */
  saved: Reminder[];
  /** The database hasn't got reminders yet. */
  missing: boolean;
  onAddToAll: AddToAll;
}

interface Props {
  /** The task being edited, or null when creating a new one. */
  task: Task | null;
  /** Team mode: who to give it to. Without it, it's a personal task. */
  giveTo?: GiveTo;
  /** Personal mode: its reminders. */
  reminders?: WindowReminderProps;
  onClose: () => void;
  /** `reminderChanges`: the reminders added and removed in the window (with `reminders` only). */
  onSave: (input: TaskInput, give?: GiveChoice, reminderChanges?: ReminderChanges) => Promise<void>;
  /** The Delete button. Saying true: it's deleted, and the window closes (smoothly). */
  onDelete?: () => boolean | void;
  /** Editing a team task: its files (the Files section), under the details. */
  files?: ReactNode;
  /**
   * Gets the window's "close, but ask first if something was typed" (true: it closed), for Back (see useBackCloses:
   * the page closes the window when Back is pressed).
   */
  closeRef?: CloseRef;
}

/** A team's members (the owner can't give tasks to themselves). Loaded when the window opens or the team changes. */
function useMembersOf(teamId: string | null) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!teamId || !teamService) return;
    let active = true;
    setMembers(null);
    setError('');
    teamService.members(teamId).then(
      (people) => active && setMembers(people.filter((m) => m.role === 'member')),
      (err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Couldn’t load the people in this team.');
        setMembers([]);
      },
    );
    return () => {
      active = false;
    };
  }, [teamId]);
  return { members, error };
}

/**
 * How many characters are left, once it's close to the most the database takes (`near` before it); the box itself
 * stops there (maxLength), so a long paste is cut there too, and this says why (asked by the user 24 Dec 2026).
 */
function CharactersLeft({ length, max, near }: { length: number; max: number; near: number }) {
  const left = Math.max(0, max - length);
  if (left > near) return null;
  return (
    <span className="field-hint" aria-live="polite">
      {left === 0
        ? `That’s the most it can be (${max.toLocaleString()} characters).`
        : `${left.toLocaleString()} character${left === 1 ? '' : 's'} left`}
    </span>
  );
}

type Quick = 'today' | 'tomorrow' | 'week';

/** The quick date buttons. Each one starts right now. */
const QUICK: { key: Quick; label: string; hint: string }[] = [
  { key: 'today', label: 'Today', hint: 'Start now, due at 12 midnight tonight' },
  { key: 'tomorrow', label: 'Tomorrow', hint: 'Start now, due tomorrow at 9 AM' },
  { key: 'week', label: 'Next week', hint: 'Start now, due in 7 days at 9 AM' },
];

/** Start: right now (to the minute). Due: 12 midnight tonight (shown as 11:59 PM), or 9 AM tomorrow / in 7 days. */
function quickRange(option: Quick): { start: string; due: string } {
  const now = new Date();
  now.setSeconds(0, 0);
  let due: Date;
  if (option === 'today') {
    due = atHour(0, 23);
    due.setMinutes(59);
  } else {
    due = atHour(option === 'tomorrow' ? 1 : 7, 9);
  }
  return { start: toInputValue(now.toISOString()), due: toInputValue(due.toISOString()) };
}

/** The two date boxes. */
interface Dates {
  start: string;
  due: string;
}
const sameDates = (a: Dates, b: Dates) => a.start === b.start && a.due === b.due;
/** These dates, or as many days later that it's due on one of the days it repeats on. */
function onItsDays(dates: Dates, rule: RepeatRule): Dates {
  const due = toInputValue(firstDue(fromInputValue(dates.due)!, rule));
  if (due === dates.due || !dates.start) return { ...dates, due };
  const start = new Date(dates.start);
  start.setDate(start.getDate() + Math.round((Date.parse(due) - Date.parse(dates.due)) / DAY_MS));
  return { start: toInputValue(start.toISOString()), due };
}

/** The dates in a sentence: "Due tomorrow, 9:00 AM", and then ", starts now". */
function datesText(start: string, due: string): { says: string; then: string } {
  const from = fromInputValue(start);
  const to = fromInputValue(due);
  const starts = from && Math.abs(Date.parse(from) - Date.now()) < 90_000 ? 'starts now' : from ? `starts ${dueWhen(from)}` : '';
  if (to) return { says: `Due ${dueWhen(to)}`, then: starts && `, ${starts}` };
  return { says: starts.replace(/^s/, 'S'), then: ', with no due date' };
}

/** A text box that's as tall as its text. (Browsers that don't know `field-sizing` get it from here.) */
function GrowingText({ ref, value, ...props }: ComponentProps<'textarea'> & { ref?: React.Ref<HTMLTextAreaElement> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el || CSS.supports('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      rows={1}
      value={value}
      {...props}
      ref={(el) => {
        own.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
    />
  );
}

interface RowProps {
  look: 'who' | 'status' | 'when' | 'repeat' | 'remind' | 'files';
  icon: ReactNode;
  /** Without one: what's in it has its own. */
  title?: ReactNode;
  /** In grey after the title: "no date yet". */
  note?: string;
  /** Something's missing here: it stands out. */
  ask?: boolean;
  children: ReactNode;
}

/** A part of the window under the card: its sign in colour, its name, and what you set there. */
function Row({ look, icon, title, note, ask, children }: RowProps) {
  const id = `task-row-${look}`;
  const Body = look === 'when' ? SmoothHeight : 'div'; // (Repeat and Remind me do that themselves)
  return (
    <section className={`task-row look-${look} ${ask ? 'ask' : ''}`} aria-labelledby={title ? id : undefined}>
      <span className="task-row-sign" aria-hidden="true">{icon}</span>
      {title && (
        <h3 id={id}>
          {title}
          {note && <em> {note}</em>}
        </h3>
      )}
      <Body className="task-row-body">{children}</Body>
    </section>
  );
}

/** What keeps the task from being saved, found when you press the button: it's said, and goes once it's put right. */
interface Problem {
  at: 'title' | 'who' | 'when' | 'repeat' | 'remind' | 'more';
  text: string;
}

/**
 * A task's window: a new one, or editing one (yours, or one you give in a team). On top is a card in the colour of its
 * priority, where you type its name and details; under it what else there is to set (the look was picked by the user
 * 1 Jan 2027: "Colour card").
 */
export default function TaskModal({ task, giveTo, reminders, onClose, onSave, onDelete, files, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  // It fades and slides down as it closes, then `onClose` takes it away.
  const { closing, close } = useClosing(onClose);
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'todo');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [start, setStart] = useState(toInputValue(task?.startDate ?? null));
  const [due, setDue] = useState(toInputValue(task?.dueDate ?? null));
  // The date boxes ("Pick dates"): open on a task that has dates. The quick button that set them stays lit meanwhile.
  const [picking, setPicking] = useState(Boolean(start || due));
  const [quick, setQuick] = useState<({ key: Quick } & Dates) | null>(null);
  // Whether it repeats (your own tasks, not a finished one). It can move the dates ("every Monday", on a task due today):
  // `moved` is how you had set them, for when it's changed or taken off again.
  const [repeat, setRepeat] = useState(() => pickOf(task?.repeat));
  const [moved, setMoved] = useState<{ from: Dates; to: Dates } | null>(null);
  const mayRepeat = !giveTo && task?.status !== 'done';
  const repeating = mayRepeat && repeat.kind !== null;
  const [error, setError] = useState('');
  const [told, setTold] = useState<Problem['at'] | null>(null);
  const [saving, setSaving] = useState(false);
  // No internet: your own task is saved on this device and sent later (services/waiting.ts). Giving one in a team needs
  // internet: then Save and Delete wait for it, and what you typed stays.
  const offline = !useInternet();
  const locked = offline && Boolean(giveTo);
  const formRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  // Team mode: which team, and who does it.
  const [teamId, setTeamId] = useState(giveTo?.teamId ?? null);
  const [assigneeId, setAssigneeId] = useState(giveTo?.assigneeId ?? '');
  const { members, error: membersError } = useMembersOf(giveTo ? teamId : null);
  // Someone who left the team still shows as the one doing it, until the owner picks someone else.
  const leftName = giveTo?.assigneeId && members && !members.some((m) => m.userId === giveTo.assigneeId)
    ? `${giveTo.assigneeName ?? 'Someone'} (left the team)`
    : null;
  // Giving a task that has a chat or files to someone else: the owner picks whether they may see them (decided
  // 19 Dec 2026 for the chat; the member's files go with it, 20 Dec 2026). The owner's own files always go.
  const [shareChat, setShareChat] = useState(false);
  const chatCount = giveTo?.chatCount ?? 0;
  const fileShare = giveTo?.fileShare ?? 0;
  const newPerson = members?.find((m) => m.userId === assigneeId)?.name ?? 'They';
  const oldPerson = giveTo?.assigneeName ?? 'the person before';
  const offerShare = Boolean(
    task && giveTo?.assigneeId && assigneeId && assigneeId !== giveTo.assigneeId && (chatCount > 0 || fileShare > 0),
  );
  const shareWhat = [
    chatCount ? `${chatCount} message${chatCount === 1 ? '' : 's'}` : '',
    fileShare ? `${fileShare} file${fileShare === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' · ');
  // A new team task: files to upload once it's given.
  const [staged, setStaged] = useState<File[]>([]);
  // Reminders added and removed here, and the one in the boxes: saved with the task.
  const [reminderChanges, setReminderChanges] = useState<ReminderChanges>(NO_CHANGES);
  const [picker, setPicker] = useState(newPicker);

  // Something typed or picked that isn't saved yet: closing the window asks first (Esc, a tap outside it, ✕, Cancel,
  // Back), so it isn't lost by accident (asked by the user 24 Dec 2026). Saving doesn't ask.
  const typed = { title, description, status, priority, start, due, picking, repeat, moved, teamId, assigneeId, staged, reminderChanges, picker };
  const [opened] = useState(typed);
  const changed =
    title !== opened.title ||
    description !== opened.description ||
    status !== opened.status ||
    priority !== opened.priority ||
    start !== opened.start ||
    due !== opened.due ||
    (mayRepeat && JSON.stringify(repeat) !== JSON.stringify(opened.repeat)) ||
    teamId !== opened.teamId ||
    assigneeId !== opened.assigneeId ||
    shareChat ||
    staged.length > 0 ||
    picker.kind !== null ||
    reminderChanges.add.length > 0 ||
    reminderChanges.remove.length > 0;
  function requestClose(): boolean {
    if (closing) return true; // closing already (saved, say): nothing to ask
    const question = task
      ? 'Discard your changes?\n\nThe task stays as it was.'
      : 'Discard this task?\n\nWhat you’ve typed in it will be lost.';
    if (changed && !window.confirm(question)) return false;
    close();
    return true;
  }
  useCloseRef(closeRef, requestClose);

  // A new task: "Clear all" empties the window (it's as it was when it opened), and "Undo" brings everything back until
  // something new is typed (28 Dec 2026: the user had looked for that on the dates' own "Clear").
  const [cleared, setCleared] = useState<typeof typed | null>(null);
  const clearedAt = useRef(0);
  const [filled, setFilled] = useState(0); // (the files' and the reminders' part start afresh with it)
  const bodyRef = useRef<HTMLDivElement>(null);
  function clearOrUndo() {
    if (performance.now() - clearedAt.current < 500) return; // a double click isn't "Clear all" and then "Undo"
    clearedAt.current = performance.now();
    const next = changed ? opened : cleared!;
    setCleared(changed ? typed : null);
    setTitle(next.title);
    setDescription(next.description);
    setStatus(next.status);
    setPriority(next.priority);
    setStart(next.start);
    setDue(next.due);
    setPicking(next.picking);
    setRepeat(next.repeat);
    setMoved(next.moved);
    setTeamId(next.teamId);
    setAssigneeId(next.assigneeId);
    setStaged(next.staged);
    setReminderChanges(next.reminderChanges);
    setPicker(next.picker);
    setFilled((n) => n + 1);
    setTold(null);
    setError('');
    bodyRef.current?.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); // (so you see it's empty)
  }

  // A task is marked done with the tick on its card, so "Done" only shows here for a task that's
  // already done (to see it, or to undo it). A new task can't be done yet.
  // Team tasks: only the member submits; once they have, the owner can mark it Done (or send it back) here too.
  const statusOptions: TaskStatus[] = giveTo
    ? [
        'todo',
        'in_progress',
        ...(task?.status === 'submitted' ? (['submitted', 'done'] as const) : []),
        ...(task?.status === 'done' ? (['done'] as const) : []),
      ]
    : task?.status === 'done'
      ? STATUSES
      : STATUSES.filter((s) => s !== 'done');

  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && requestCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The keyboard starts in the name. A task you open on a phone is there to be looked at first: its keyboard would cover
  // half of it, so there it comes once you touch the name.
  useEffect(() => {
    if (task && window.matchMedia('(hover: none)').matches) return formRef.current?.focus({ preventScroll: true });
    const el = titleRef.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []); // (once, as it opens)

  const dates = { start: fromInputValue(start), due: fromInputValue(due) };
  const { rule, problem: noRule } = readRepeat(repeat, dates.due);
  /** What keeps it from being saved just now (the first thing, from top to bottom), and the reminders that go with it. */
  function check(): { problem: Problem | null; changes: ReminderChanges } {
    // (Offline the reminders' part is away. One picked before that still counts: the page says it wasn't saved.)
    const picked = !giveTo && !reminders?.missing && picker.kind ? readPicker(picker, dates.due, dates.start, Date.now(), repeating) : null;
    const changes = { ...reminderChanges, add: toAdd(reminderChanges, picked?.when ?? null) };
    const problem = (at: Problem['at'], text: string) => ({ problem: { at, text }, changes });
    if (!title.trim()) return problem('title', 'Type a name for your task here.');
    if (giveTo && !assigneeId) return problem('who', 'Pick who should do this task.');
    if (dates.start && dates.due && dates.due < dates.start) return problem('when', 'The due date can’t be before the start date.');
    if (repeating && !dates.due) return problem('when', 'A task that repeats needs a due date: pick when the first one is due.');
    if (repeating && !rule) return problem('repeat', noRule);
    if (reminders && picked && !picked.when) return problem('remind', `The reminder isn’t ready. ${picked.problem}`);
    if (reminders && changes.add.some((w) => 'at' in w && Date.parse(w.at) <= Date.now())) {
      return problem('remind', 'A new reminder’s time has passed: remove it, or pick another time.');
    }
    // Only a name doesn't say when or what (asked for by the user, 1 Jan 2027). In a team, someone is picked at least.
    if (!task && !giveTo && !description.trim() && !dates.start && !dates.due && !changes.add.length) {
      return problem('more', `A name alone isn’t enough. Add a date${reminders ? ', a reminder' : ''} or some details.`);
    }
    return { problem: null, changes };
  }
  const now = check().problem;
  const problem = now?.at === told ? now : null; // (what you were told, until it's put right)

  async function submit() {
    if (closing || saving || locked) return; // Enter pressed while it closes
    setError('');
    const { problem: first, changes } = check();
    setTold(first?.at ?? null);
    if (first) {
      const look = first.at === 'more' ? 'when' : first.at;
      const el = look === 'title' ? titleRef.current : formRef.current?.querySelector<HTMLElement>(`.look-${look} :is(button, select, input)`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    if (changes.add.length) void askForPopUps(); // the first time: may the browser show reminders while you're in another tab?
    setSaving(true);
    try {
      const again = repeating && rule && dates.due ? repeatFor(rule, dates.due, task) : null;
      await onSave(
        {
          title: title.trim(),
          description: description.trim(),
          status,
          priority,
          startDate: dates.start,
          dueDate: dates.due,
          repeat: mayRepeat ? again : (task?.repeat ?? null),
        },
        giveTo && teamId ? { teamId, assigneeId, shareChat: offerShare && shareChat, files: task ? undefined : staged } : undefined,
        giveTo ? undefined : changes,
      );
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setSaving(false);
    }
  }

  const when = datesText(start, due);
  const setDates = (next: Dates) => {
    setStart(next.start);
    setDue(next.due);
  };
  /** One of the quick dates. (For a task that repeats without "starts now": the next ones start on other days.) */
  function pickQuick(key: Quick) {
    const range = quickRange(key);
    const to = repeating ? { ...range, start: '' } : range;
    setDates(to);
    setQuick({ key, ...range });
    setMoved(repeating ? { from: range, to } : null);
  }
  /**
   * The repeat is picked, changed or taken off. The first one goes on one of its days: "every Monday" on a task due today
   * makes that Monday; with no date yet, it's today. Dates you set after that stay as you set them.
   */
  function pickRepeat(next: RepeatPick) {
    setRepeat(next);
    const from = moved && sameDates(moved.to, { start, due }) ? moved.from : { start, due };
    let to = from;
    if (next.kind) {
      if (!to.start && !to.due) {
        const today = quickRange('today');
        setQuick({ key: 'today', ...today });
        to = { start: '', due: today.due };
      } else if (!to.due) to = { ...to, due: `${to.start.slice(0, 10)}T23:59` };
      else if (quick && sameDates(quick, to)) to = { ...to, start: '' }; // (not "now": see pickQuick)
      const { rule: first } = readRepeat(next, fromInputValue(to.due));
      if (first) to = onItsDays(to, first);
    }
    setDates(to);
    setMoved(sameDates(from, to) ? null : { from, to });
  }

  return (
    <div className={`modal-overlay task-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <form
        ref={formRef}
        className="modal task-form"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        tabIndex={-1}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="modal-body" ref={bodyRef}>
          <header className={`task-card big-${priority}`}>
            <div className="task-card-top">
              <h2 id="task-modal-title">{task ? 'Edit task' : giveTo ? 'Give a task' : 'New task'}</h2>
              {!task && (changed || cleared) && (
                <button
                  type="button"
                  className="task-card-pill clear-all"
                  title={changed ? 'Empty this whole window' : 'Bring back what you cleared'}
                  onClick={clearOrUndo}
                  disabled={saving}
                >
                  {changed ? 'Clear all' : <><Undo2 size={14} strokeWidth={2.4} /> Undo</>}
                </button>
              )}
              {!task && <span className="sr-only" role="status">{cleared && !changed ? 'Everything is cleared.' : ''}</span>}
              <button type="button" className="task-card-x" onClick={requestClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <GrowingText
              ref={titleRef}
              className={`title-input ${title.length > 110 ? 'longer' : title.length > 45 ? 'long' : ''}`}
              placeholder="What needs to be done?"
              aria-label="Name"
              value={title}
              // One line of text, however long: it only wraps. Enter adds the task.
              onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, ' '))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void submit();
              }}
              enterKeyHint="done"
              aria-invalid={problem?.at === 'title'}
              maxLength={TASK_TITLE_MAX}
            />
            {problem?.at === 'title' && <span className="task-card-error" role="alert">{problem.text}</span>}
            <CharactersLeft length={title.length} max={TASK_TITLE_MAX} near={50} />
            <GrowingText
              className="details-input"
              placeholder="Details, links or steps (optional)"
              aria-label="Details"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={TASK_DETAILS_MAX}
            />
            <CharactersLeft length={description.length} max={TASK_DETAILS_MAX} near={500} />
            <div className="task-card-prio" role="group" aria-label="Priority">
              {PRIORITIES.map((p) => (
                <button type="button" key={p} className={`task-card-pill ${priority === p ? 'on' : ''}`} aria-pressed={priority === p} onClick={() => setPriority(p)}>
                  {priority === p && <Check size={14} strokeWidth={3} aria-hidden="true" />}
                  {PRIORITY_LABELS[p]}
                </button>
              ))}
            </div>
          </header>

          <div className="task-rows">
            {giveTo && (
              <Row look="who" icon={<UserRound size={19} />} title={<>Give to <span className="required">*</span></>} ask={problem?.at === 'who'}>
                <div className="give-to">
                  {/* Only a new task can go to another team; one you already gave stays in its team. */}
                  {!task && giveTo.teams.length > 1 && (
                    <select
                      className="select"
                      aria-label="Team"
                      value={teamId ?? ''}
                      onChange={(e) => {
                        setTeamId(e.target.value);
                        setAssigneeId('');
                      }}
                    >
                      {giveTo.teams.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  )}
                  <select
                    className={`select ${problem?.at === 'who' ? 'invalid' : ''}`}
                    aria-label="Give to"
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(e.target.value)}
                    disabled={!members || members.length === 0}
                    aria-invalid={problem?.at === 'who'}
                  >
                    <option value="" disabled>
                      {!members ? 'Loading…' : members.length === 0 ? 'Nobody in this team yet' : 'Choose a person'}
                    </option>
                    {leftName && <option value={giveTo.assigneeId!} disabled>{leftName}</option>}
                    {members?.map((m) => (
                      <option key={m.userId} value={m.userId}>{m.name}</option>
                    ))}
                  </select>
                </div>
                {membersError && <span className="field-error">{membersError}</span>}
                {members?.length === 0 && !membersError && (
                  <span className="field-hint">Invite people first: the invite link is on the team’s page.</span>
                )}
                {leftName && assigneeId === giveTo.assigneeId && (
                  <span className="field-hint">They left the team, so they can’t see it. Pick someone else to give it to.</span>
                )}
                {offerShare && (
                  <div className="share-chat">
                    <label className="switch">
                      <input type="checkbox" role="switch" checked={shareChat} onChange={(e) => setShareChat(e.target.checked)} />
                      <span className="switch-track" aria-hidden="true" />
                      <span>
                        Let {newPerson} see the chat and files so far ({shareWhat})
                      </span>
                    </label>
                    <span className="field-hint">
                      {shareChat
                        ? `${newPerson} will see what you and ${oldPerson} wrote and the files ${oldPerson} added, and carries on from there.`
                        : `${newPerson} starts with an empty chat and only your files. Nothing is deleted: your chat with ${oldPerson} and their files come back if you give the task back.`}
                    </span>
                  </div>
                )}
              </Row>
            )}

            {/* A new task starts at To do (your own: changed at the bottom; one you give: always). */}
            {task && (
              <Row look="status" icon={<ListChecks size={19} />} title="Status">
                <div className="segmented">
                  {statusOptions.map((s) => (
                    <button type="button" key={s} className={status === s ? `active status-${s}` : ''} aria-pressed={status === s} onClick={() => setStatus(s)}>
                      {STATUS_LABELS[s]}
                    </button>
                  ))}
                </div>
              </Row>
            )}

            <Row
              look="when"
              icon={<CalendarDays size={19} />}
              title="When"
              note={start || due ? undefined : 'no date yet'}
              ask={problem?.at === 'when' || problem?.at === 'more'}
            >
              <div className="chips">
                {QUICK.map((q) => {
                  const on = quick?.key === q.key && quick.due === due && (quick.start === start || (repeating && !start));
                  return (
                    <button
                      key={q.key}
                      type="button"
                      className={`chip ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      title={q.hint}
                      onClick={() => pickQuick(q.key)}
                    >
                      {q.label}
                    </button>
                  );
                })}
                <button type="button" className={`chip ${picking ? 'open' : ''}`} aria-expanded={picking} onClick={() => setPicking(!picking)}>
                  Pick dates
                </button>
              </div>
              {picking && (
                <div className="unfold">
                  <div className="field-grid">
                    <label className="field">
                      <span className="label">Starts</span>
                      <input type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
                    </label>
                    <label className="field">
                      <span className="label">Due</span>
                      <input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
                    </label>
                  </div>
                </div>
              )}
              {(start || due) && (
                <div className="picked-row">
                  <p className="reminder-goes"><b>{when.says}</b>{when.then}</p>
                  {/* Only the dates go: what you typed stays (asked by the user 24 Dec 2026). */}
                  <button
                    type="button"
                    className="icon-btn picked-x"
                    onClick={() => {
                      setDates({ start: '', due: '' });
                      formRef.current?.querySelector<HTMLElement>('.look-when .chip')?.focus();
                    }}
                    title="No date"
                    aria-label="No date: take the start and due dates off"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}
            </Row>

            {mayRepeat && (
              <Row look="repeat" icon={<Repeat size={19} />} title="Repeat" ask={problem?.at === 'repeat'}>
                <RepeatPicker pick={repeat} onPick={pickRepeat} due={dates.due} task={task} />
              </Row>
            )}

            {reminders && (
              <Row look="remind" icon={<AlarmClock size={19} />} title="Remind me" ask={problem?.at === 'remind' || problem?.at === 'more'}>
                <WindowReminders
                  key={filled}
                  saved={reminders.saved}
                  missing={reminders.missing}
                  due={dates.due}
                  start={dates.start}
                  isNew={!task}
                  again={repeating}
                  changes={reminderChanges}
                  onChange={setReminderChanges}
                  picker={picker}
                  onPicker={setPicker}
                  onAddToAll={reminders.onAddToAll}
                />
              </Row>
            )}

            {/* Team tasks: the task's files (editing), or files to send with it (giving a new one). */}
            {giveTo && (
              <Row look="files" icon={<Paperclip size={19} />}>
                {files ?? <StagedFiles key={filled} files={staged} onChange={setStaged} />}
              </Row>
            )}

            {task && (
              <dl className="timeline-info">
                <div><dt>Added</dt><dd>{formatDateTime(task.createdAt)}</dd></div>
                <div><dt>Last updated</dt><dd>{formatDateTime(task.updatedAt)}</dd></div>
                {task.completedAt && <div><dt>Completed</dt><dd>{formatDateTime(task.completedAt)}</dd></div>}
              </dl>
            )}

            {offline && (
              <p className="offline-note" role="status">
                <WifiOff size={16} aria-hidden="true" />
                {!locked
                  ? 'You’re offline. This is saved on this device, and sent once the internet is back. Reminders need internet.'
                  : !task || changed
                    ? 'You’re offline. Keep this window open: you can save it once the internet is back.'
                    : 'You’re offline. You can look at this task, and change it once the internet is back.'}
              </p>
            )}
          </div>
        </div>

        {/* Over the buttons, so you see it wherever you are in the window. */}
        {((problem && problem.at !== 'title') || (error && !locked)) && <p className="form-error task-form-error" role="alert">{problem?.text ?? error}</p>}

        <footer className="modal-footer">
          {task && onDelete && (
            <button type="button" className="btn btn-danger-ghost" onClick={() => onDelete() === true && close()} disabled={locked}>
              Delete
            </button>
          )}
          {!task && !giveTo && (
            <label className="task-status">
              {status === 'todo' ? <Circle size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
              <span aria-hidden="true">{STATUS_LABELS[status]}</span>
              <ChevronDown size={14} aria-hidden="true" />
              {/* (It lies over that, unseen: in small letters iPhones would zoom in on it.) */}
              <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)} aria-label="Status">
                {statusOptions.map((s) => (
                  <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                ))}
              </select>
            </label>
          )}
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={requestClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || locked}>
            {task ? 'Save changes' : giveTo ? 'Give task' : 'Add task'}
          </button>
        </footer>
      </form>
    </div>
  );
}

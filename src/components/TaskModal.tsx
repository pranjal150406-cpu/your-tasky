import { Clock, Undo2, WifiOff, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS, TASK_DETAILS_MAX, TASK_TITLE_MAX } from '../constants';
import { useInternet } from '../hooks/useInternet';
import { useNow } from '../hooks/useNow';
import { teamService } from '../services/teams';
import type { Priority, Reminder, Task, TaskInput, TaskStatus, Team, TeamMember } from '../types';
import { atHour, formatDateTime, fromInputValue, toInputValue } from '../utils/dates';
import { reducedMotion } from '../utils/motion';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';
import { NO_CHANGES, WindowReminders, type AddToAll, type ReminderChanges } from './Reminders';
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

/** Personal mode: the task's reminders (the "Reminders" part, saved with the task). */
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

/** The quick date buttons under the dates. Each one starts right now. */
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
  const [error, setError] = useState('');
  const [titleError, setTitleError] = useState(false);
  const [saving, setSaving] = useState(false);
  // No internet: your own task is saved on this device and sent later (services/waiting.ts). Giving one in a team needs
  // internet: then Save and Delete wait for it, and what you typed stays.
  const offline = !useInternet();
  const locked = offline && Boolean(giveTo);
  const titleRef = useRef<HTMLInputElement>(null);
  const now = useNow();
  // Team mode: which team, and who does it.
  const [teamId, setTeamId] = useState(giveTo?.teamId ?? null);
  const [assigneeId, setAssigneeId] = useState(giveTo?.assigneeId ?? '');
  const [assigneeError, setAssigneeError] = useState(false);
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
  // Reminders added and removed here: saved with the task.
  const [reminderChanges, setReminderChanges] = useState<ReminderChanges>(NO_CHANGES);

  // Something typed or picked that isn't saved yet: closing the window asks first (Esc, a tap outside it, ✕, Cancel,
  // Back), so it isn't lost by accident (asked by the user 24 Dec 2026). Saving doesn't ask.
  const typed = { title, description, status, priority, start, due, teamId, assigneeId, staged, reminderChanges };
  const [opened] = useState(typed);
  const changed =
    title !== opened.title ||
    description !== opened.description ||
    status !== opened.status ||
    priority !== opened.priority ||
    start !== opened.start ||
    due !== opened.due ||
    teamId !== opened.teamId ||
    assigneeId !== opened.assigneeId ||
    shareChat ||
    staged.length > 0 ||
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
    setTeamId(next.teamId);
    setAssigneeId(next.assigneeId);
    setStaged(next.staged);
    setReminderChanges(next.reminderChanges);
    setFilled((n) => n + 1);
    setTitleError(false);
    setAssigneeError(false);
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
  // A task someone has just been given always starts at To do, so a new team task has no Status field.
  const showStatus = !(giveTo && !task);

  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && requestCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function submit() {
    if (closing || locked) return; // Enter pressed while it closes
    setError('');
    if (!title.trim()) {
      setTitleError(true);
      titleRef.current?.focus();
      return;
    }
    if (giveTo && !assigneeId) {
      setAssigneeError(true);
      return;
    }
    if (start && due && new Date(due) < new Date(start)) {
      return setError('The due date can’t be before the start date.');
    }
    if (reminderChanges.add.some((w) => 'at' in w && Date.parse(w.at) <= Date.now())) {
      return setError('A new reminder’s time has passed: remove it, or pick another time.');
    }
    setSaving(true);
    try {
      await onSave(
        {
          title: title.trim(),
          description: description.trim(),
          status,
          priority,
          startDate: fromInputValue(start),
          dueDate: fromInputValue(due),
        },
        giveTo && teamId ? { teamId, assigneeId, shareChat: offerShare && shareChat, files: task ? undefined : staged } : undefined,
        giveTo ? undefined : reminderChanges,
      );
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setSaving(false);
    }
  }

  return (
    <div className={`modal-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header className="modal-header">
          {task ? (
            <h2 id="task-modal-title">Edit task</h2>
          ) : (
            <h2 id="task-modal-title" className="modal-clock" aria-label="New task">
              <Clock size={17} />
              <span>{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}</span>
              <span className="modal-clock-time">
                {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
              </span>
            </h2>
          )}
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body" ref={bodyRef}>
          {giveTo && (
            <div className="field-grid give-to">
              {/* Only a new task can go to another team; one you already gave stays in its team. */}
              {!task && giveTo.teams.length > 1 && (
                <label className="field">
                  <span className="label">Team</span>
                  <select
                    className="select"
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
                </label>
              )}
              <label className="field">
                <span className="label">
                  Give to <span className="required">*</span>
                </span>
                <select
                  className={`select ${assigneeError ? 'invalid' : ''}`}
                  value={assigneeId}
                  onChange={(e) => {
                    setAssigneeId(e.target.value);
                    setAssigneeError(false);
                  }}
                  disabled={!members || members.length === 0}
                  aria-invalid={assigneeError}
                  autoFocus={!task}
                >
                  <option value="" disabled>
                    {!members ? 'Loading…' : members.length === 0 ? 'Nobody in this team yet' : 'Choose a person'}
                  </option>
                  {leftName && <option value={giveTo.assigneeId!} disabled>{leftName}</option>}
                  {members?.map((m) => (
                    <option key={m.userId} value={m.userId}>{m.name}</option>
                  ))}
                </select>
                {assigneeError && <span className="field-error">Pick who should do this task.</span>}
                {membersError && <span className="field-error">{membersError}</span>}
                {members?.length === 0 && !membersError && (
                  <span className="field-hint">Invite people first: the invite link is on the team’s page.</span>
                )}
                {leftName && assigneeId === giveTo.assigneeId && (
                  <span className="field-hint">They left the team, so they can’t see it. Pick someone else to give it to.</span>
                )}
              </label>
            </div>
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

          <label className="field">
            <span className="label">
              Title <span className="required">*</span>
            </span>
            <input
              ref={titleRef}
              className={`input title-input ${titleError ? 'invalid' : ''}`}
              placeholder="What needs to be done?"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError(false);
              }}
              aria-invalid={titleError}
              autoFocus={!giveTo || Boolean(task)}
              maxLength={TASK_TITLE_MAX}
            />
            {titleError && <span className="field-error">Please type a title for your task here.</span>}
            <CharactersLeft length={title.length} max={TASK_TITLE_MAX} near={50} />
          </label>
          <label className="field">
            <span className="label">
              Details <span className="optional">(optional)</span>
            </span>
            <textarea
              className="input"
              placeholder="Any notes, links or steps"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={TASK_DETAILS_MAX}
            />
            <CharactersLeft length={description.length} max={TASK_DETAILS_MAX} near={500} />
          </label>

          {/* Team tasks: the task's files (editing), or files to send with it (giving a new one). */}
          {files}
          {giveTo && !task && <StagedFiles key={filled} files={staged} onChange={setStaged} />}

          <div className="field-grid">
            {showStatus && (
              <div className="field">
                <span className="label">Status</span>
                <div className="segmented">
                  {statusOptions.map((s) => (
                    <button
                      type="button"
                      key={s}
                      className={status === s ? `active status-${s}` : ''}
                      aria-pressed={status === s}
                      onClick={() => setStatus(s)}
                    >
                      {STATUS_LABELS[s]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* With no Status field (a new team task), Priority takes the whole row, so the two dates sit side by side. */}
            <div className={`field ${showStatus ? '' : 'field-wide'}`}>
              <span className="label">Priority</span>
              <div className="segmented">
                {PRIORITIES.map((p) => (
                  <button
                    type="button"
                    key={p}
                    className={priority === p ? `active priority-${p}` : ''}
                    aria-pressed={priority === p}
                    onClick={() => setPriority(p)}
                  >
                    {PRIORITY_LABELS[p]}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span className="label">Start date <span className="optional">(optional)</span></span>
              <input type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>

            <label className="field">
              <span className="label">Due date <span className="optional">(optional)</span></span>
              <input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>

            <div className="chips">
              {QUICK.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  className="chip"
                  title={q.hint}
                  onClick={() => {
                    const range = quickRange(q.key);
                    setStart(range.start);
                    setDue(range.due);
                  }}
                >
                  {q.label}
                </button>
              ))}
              {/* Only the dates go: what you typed stays (asked by the user 24 Dec 2026). It was a red "Clear" until 28 Dec
                  2026, which looked as if it emptied the whole window: that's "Clear all", at the bottom. */}
              <button
                type="button"
                className="chip"
                title="Take the start and due dates off"
                onClick={() => {
                  setStart('');
                  setDue('');
                }}
                disabled={!start && !due}
              >
                No date
              </button>
            </div>
          </div>

          {reminders && (
            <WindowReminders
              key={filled}
              saved={reminders.saved}
              missing={reminders.missing}
              due={fromInputValue(due)}
              isNew={!task}
              changes={reminderChanges}
              onChange={setReminderChanges}
              onAddToAll={reminders.onAddToAll}
            />
          )}

          {task && (
            <dl className="timeline-info">
              <div><dt>Added</dt><dd>{formatDateTime(task.createdAt)}</dd></div>
              <div><dt>Last updated</dt><dd>{formatDateTime(task.updatedAt)}</dd></div>
              {task.completedAt && <div><dt>Completed</dt><dd>{formatDateTime(task.completedAt)}</dd></div>}
            </dl>
          )}

          {error && !locked && <p className="form-error">{error}</p>}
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

        <footer className="modal-footer">
          {task && onDelete && (
            <button type="button" className="btn btn-danger-ghost" onClick={() => onDelete() === true && close()} disabled={locked}>
              Delete
            </button>
          )}
          {!task && (changed || cleared) && (
            <button
              type="button"
              className={`btn clear-all ${changed ? 'btn-danger-ghost' : 'btn-ghost'}`}
              title={changed ? 'Empty this whole window' : 'Bring back what you cleared'}
              onClick={clearOrUndo}
              disabled={saving}
            >
              {changed ? 'Clear all' : <><Undo2 size={16} /> Undo</>}
            </button>
          )}
          {!task && <span className="sr-only" role="status">{cleared && !changed ? 'Everything is cleared.' : ''}</span>}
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

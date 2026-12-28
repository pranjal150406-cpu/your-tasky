import { ChevronDown, ChevronUp, ClipboardList, ListFilter, ListX, Plus, Search, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CardFlash } from '../hooks/useFlashCard';
import { useListMotion, type PrepareMove } from '../hooks/useListMotion';
import type { Priority, TaskStatus, TeamTask } from '../types';
import { isWaiting, sortTeamTasks, teamTaskState } from '../utils/teamTasks';
import FilterMenu from './FilterMenu';
import PriorityFilter from './PriorityFilter';
import { TeamTasksSkeleton } from './Skeletons';
import TeamTaskItem from './TeamTaskItem';

/** How many open tasks show before "Show all N tasks". */
const SHOW_FIRST = 3;

/** The status filter: where a task stands (overdue and handed in count as their own). */
type StatusPick = 'any' | 'todo' | 'in_progress' | 'waiting' | 'overdue' | 'done';

interface Props {
  /** null while loading. */
  tasks: TeamTask[] | null;
  /** Your id: you're the owner of the tasks you gave, the member on the ones given to you. */
  userId: string;
  now: Date;
  /** Where the page's heading doesn't say it already (a team's page). */
  title?: ReactNode;
  /** Shown when there are no tasks at all. */
  empty: ReactNode;
  /** Show which team each task is from. */
  showTeam?: boolean;
  /** Where you can give a task: opens its window. A card for it ends a short list, or stands in for an empty one. */
  onGive?: () => void;
  onOpen: (task: TeamTask) => void;
  /** "Show more" or the files on a card: opens the task's window. */
  onDetails: (task: TeamTask) => void;
  /** Opens a task's chat. */
  onChat: (task: TeamTask) => void;
  /** The task whose chat is open (its unread number shows 0). */
  chatTaskId: string | null;
  onStatus: (task: TeamTask, status: TaskStatus) => void;
  onDelete: (task: TeamTask) => void;
  /** The owner: deletes all the done tasks they gave in this list (the button at the end of the "Done" row). */
  onDeleteDone?: (tasks: TeamTask[]) => void;
  /**
   * The member: takes done tasks given to them off their own list (the owner keeps them): one from its card,
   * or all of them ("Clear all" at the end of the "Done" row).
   */
  onHideDone?: (tasks: TeamTask[]) => void;
  /** The task to point at (after pressing a notification, or giving it): its card scrolls into view and glows. */
  flash?: CardFlash | null;
  /**
   * The lists on the page that move their cards (Team pages review #6): this one puts itself in while it's there, so
   * the page can tell it just before a change it makes (a tick, a delete…), and the cards glide instead of jumping.
   */
  motion?: Set<PrepareMove>;
}

/** A dashed card that gives a task: after the last one while there are only a few, or where there are none yet. */
function GiveCard({ first, onGive }: { first?: boolean; onGive: () => void }) {
  return (
    <button type="button" className="give-card" data-move="give" onClick={onGive}>
      <span className="give-card-plus" aria-hidden="true">
        <Plus size={21} strokeWidth={2.4} />
      </span>
      <span>
        <strong>{first ? 'Give your first task' : 'Give another task'}</strong>
        <small>Pick a person, say what to do and by when</small>
      </span>
    </button>
  );
}

/**
 * Team tasks: the open ones first (in the order that needs you most), the first 3 and "Show all N tasks", then "Done"
 * folded away. Above them, always: search, and filters for the person, status and priority (like your own tasks page).
 * "Delete all" / "Clear all" next to Done act on the done tasks shown.
 */
export default function TeamTaskList({ tasks, userId, now, title, empty, showTeam, onGive, onOpen, onDetails, onChat, chatTaskId, onStatus, onDelete, onDeleteDone, onHideDone, flash, motion }: Props) {
  const [showDone, setShowDone] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [person, setPerson] = useState('any');
  const [status, setStatus] = useState<StatusPick>('any');
  const [priority, setPriority] = useState<Priority | 'any'>('any');
  const viewerOf = (t: TeamTask) => (t.ownerId === userId ? 'owner' : 'member');
  // A list holds either tasks you gave or tasks given to you (a team page shows one or the other), so sort for that.
  const viewer = tasks?.length && tasks.every((t) => t.ownerId === userId) ? 'owner' : 'member';
  const sorted = tasks ? sortTeamTasks(tasks, viewer, now) : [];

  // The other person on a task: who does it (tasks you gave), or who gave it (tasks given to you).
  const personOf = (t: TeamTask) =>
    viewerOf(t) === 'owner'
      ? { id: t.assigneeId ?? 'nobody', name: t.assigneeName ?? (t.assigneeId ? 'Someone' : 'Nobody') }
      : { id: t.ownerId, name: t.ownerName };
  const people = [...new Map(sorted.map((t) => [personOf(t).id, personOf(t).name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  // Each word you search for can be anywhere, in any order: the name, the details, the other person's name (and the
  // team's, where the cards show it). "cal problem" finds Cal's "Solve the problem set" (Team pages review #7).
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const passes = (t: TeamTask) => {
    if (words.length) {
      const text = [t.title, t.description, personOf(t).name, showTeam ? t.teamName : ''].join('\n').toLowerCase();
      if (!words.every((w) => text.includes(w))) return false;
    }
    if (person !== 'any' && personOf(t).id !== person) return false;
    if (priority !== 'any' && t.priority !== priority) return false;
    if (status === 'any') return true;
    const state = teamTaskState(t, now);
    return status === 'waiting' ? isWaiting(state) : state === status;
  };
  const filtersOn = words.length > 0 || person !== 'any' || status !== 'any' || priority !== 'any';
  const clearFilters = () => {
    setSearch('');
    setPerson('any');
    setStatus('any');
    setPriority('any');
  };
  const shown = sorted.filter(passes);
  const open = shown.filter((t) => t.status !== 'done');
  const done = shown.filter((t) => t.status === 'done');
  const openCount = sorted.filter((t) => t.status !== 'done').length;
  // A task pointed at that's under "Show all" (a notification, or one just given) unfolds the list in the same moment
  // it comes (so it comes in with the others making room); the effect below keeps it unfolded after the glow.
  const flashId = flash && sorted.some((t) => t.id === flash.id) ? flash.id : null;
  const flashFolded = Boolean(flashId) && open.findIndex((t) => t.id === flashId) >= SHOW_FIRST;
  const allShown = showAll || flashFolded;
  const visibleOpen = allShown ? open : open.slice(0, SHOW_FIRST);

  // Picking "Done" as the status: unfold the done tasks (that's all there is to see).
  useEffect(() => {
    if (status === 'done') setShowDone(true);
  }, [status]);

  // A task pointed at: make sure its card shows (filters off if they hide it; "Show all" if it's under it).
  useEffect(() => {
    if (!flashId) return;
    const task = sorted.find((t) => t.id === flashId)!;
    const hidden = !passes(task);
    if (hidden) clearFilters();
    const openNow = hidden ? sorted.filter((t) => t.status !== 'done') : open;
    if (task.status !== 'done' && openNow.indexOf(task) >= SHOW_FIRST) setShowAll(true);
    // Only when a new notification is pressed (flash.n), not on every change of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashId, flash?.n]);
  const doneByYou = done.filter((t) => t.ownerId === userId); // only the owner who gave a task can delete it
  const doneForYou = done.filter((t) => t.ownerId !== userId && t.assigneeId === userId); // you can take these off your list

  // A done task pointed at from a notification: unfold "Done", so its card shows.
  const flashDone = Boolean(flash && sorted.some((t) => t.id === flash.id && t.status === 'done'));
  useEffect(() => {
    if (flashDone) setShowDone(true);
  }, [flashDone, flash?.n]);

  // The cards move instead of jumping (like your own tasks page): this list's part of the page, the box the copies
  // of leaving cards slide away in, and the cards still on the list that don't show (under "Show all", folded "Done").
  const area = useRef<HTMLDivElement>(null);
  const ghosts = useRef<HTMLDivElement>(null);
  const folded = useRef<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    // (Before useListMotion's own, which runs after it: the cards move once the page shows the change.)
    folded.current = new Set([...open.slice(visibleOpen.length), ...(showDone ? [] : done)].map((t) => t.id));
  });
  const prepare = useListMotion(area, ghosts, folded);
  useEffect(() => {
    if (!motion) return;
    motion.add(prepare);
    return () => void motion.delete(prepare);
  }, [motion, prepare]);

  const item = (t: TeamTask) => (
    <TeamTaskItem
      key={t.id}
      task={t}
      now={now}
      viewer={viewerOf(t)}
      showTeam={showTeam}
      onOpen={() => onOpen(t)}
      onDetails={() => onDetails(t)}
      onChat={() => onChat(t)}
      unread={t.id === chatTaskId ? 0 : t.chatUnread}
      onStatus={(status) => onStatus(t, status)}
      onDelete={viewerOf(t) === 'owner' ? () => onDelete(t) : undefined}
      onHide={onHideDone && doneForYou.includes(t) ? () => onHideDone([t]) : undefined}
      flash={flash?.id === t.id ? flash.n : 0}
    />
  );

  return (
    <section className="team-tasks" aria-label="Tasks">
      {title && (
        <h2 className="team-card-title">
          {title}
          {tasks && <span className="team-count" title={`${openCount} open`}>{openCount}</span>}
        </h2>
      )}

      {!tasks ? (
        <TeamTasksSkeleton filters={onDeleteDone ? 3 : 2} fits={!title} />
      ) : tasks.length === 0 ? (
        onGive ? (
          <GiveCard first onGive={onGive} />
        ) : (
          <div className="team-tasks-empty">
            <ClipboardList size={28} strokeWidth={1.5} />
            <div>{empty}</div>
          </div>
        )
      ) : (
        <>
          {/* Like your own tasks page: on small screens the filters shrink to icons, and hide while you search. */}
          <div className={`toolbar team-toolbar ${searching ? 'searching' : ''}`}>
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search tasks"
                aria-label="Search tasks"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={() => setSearching(true)}
                onBlur={() => setSearching(false)}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onMouseDown={(e) => e.preventDefault() /* keep focus in the search box */}
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="toolbar-group">
              {people.length > 1 && (
                <FilterMenu
                  label={viewer === 'owner' ? 'Filter by person' : 'Filter by who gave it'}
                  icon={<UserRound size={18} />}
                  value={person}
                  active={person !== 'any'}
                  onChange={setPerson}
                  options={[
                    { value: 'any', label: viewer === 'owner' ? 'Everyone' : 'From anyone' },
                    ...people.map(([id, name]) => ({ value: id, label: viewer === 'owner' ? name : `From ${name}` })),
                  ]}
                />
              )}
              <FilterMenu<StatusPick>
                label="Filter by status"
                icon={<ListFilter size={18} />}
                value={status}
                active={status !== 'any'}
                onChange={setStatus}
                options={[
                  { value: 'any', label: 'Any status' },
                  { value: 'todo', label: 'To do' },
                  { value: 'in_progress', label: 'In progress' },
                  { value: 'waiting', label: viewer === 'owner' ? 'Waiting for your check' : 'Handed in' },
                  { value: 'overdue', label: 'Overdue' },
                  { value: 'done', label: 'Done' },
                ]}
              />
              <PriorityFilter value={priority} onChange={setPriority} />
            </div>
          </div>

          {/* The cards (and the rows between them) move here; copies of leaving ones slide away in .task-ghosts. */}
          <div className="task-area" ref={area}>
            {open.length > 0 ? (
              <>
                <ul className="task-list">{visibleOpen.map(item)}</ul>
                {open.length > SHOW_FIRST && (
                  <div className="show-all-row" data-move="show-all">
                    <button type="button" className="btn btn-ghost btn-sm show-all" onClick={() => setShowAll(!allShown)} aria-expanded={allShown}>
                      {allShown ? (
                        <>Show fewer <ChevronUp size={15} /></>
                      ) : (
                        <>Show all {open.length} tasks <ChevronDown size={15} /></>
                      )}
                    </button>
                  </div>
                )}
              </>
            ) : filtersOn ? (
              <p className="team-empty-note" data-move="none-match">
                {done.length ? 'No open tasks match.' : 'No tasks match.'}{' '}
                <button type="button" className="link-btn" onClick={clearFilters}>Clear the filters</button>
              </p>
            ) : (
              <p className="team-empty-note" data-move="all-done">All done. Nothing open right now.</p>
            )}
            {onGive && !filtersOn && open.length < SHOW_FIRST && <GiveCard onGive={onGive} />}
            {done.length > 0 && (
              <>
                <div className="done-head" data-move="done-head">
                  <button
                    type="button"
                    className={`done-toggle ${showDone ? 'open' : ''}`}
                    onClick={() => setShowDone((v) => !v)}
                    aria-expanded={showDone}
                  >
                    <ChevronDown size={16} />
                    <span>Done</span>
                    <span className="team-count">{done.length}</span>
                  </button>
                  {onDeleteDone && doneByYou.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-danger-ghost btn-sm done-delete"
                      onClick={() => onDeleteDone(doneByYou)}
                      title={`Delete all ${doneByYou.length} done task${doneByYou.length === 1 ? '' : 's'}`}
                    >
                      <Trash2 size={14} />
                      <span>Delete all</span>
                    </button>
                  )}
                  {onHideDone && doneForYou.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm done-clear"
                      onClick={() => onHideDone(doneForYou)}
                      title={`Take all ${doneForYou.length} done task${doneForYou.length === 1 ? '' : 's'} off your list (the people who gave them keep them)`}
                    >
                      <ListX size={14} />
                      <span>Clear all</span>
                    </button>
                  )}
                </div>
                {showDone && <ul className="task-list">{done.map(item)}</ul>}
              </>
            )}
            <div className="task-ghosts" ref={ghosts} aria-hidden="true" />
          </div>
        </>
      )}
    </section>
  );
}

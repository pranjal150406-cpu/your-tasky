import { ChevronDown, ClipboardList, ListX, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { CardFlash } from '../hooks/useFlashCard';
import type { TaskStatus, TeamTask } from '../types';
import { sortTeamTasks } from '../utils/teamTasks';
import TeamTaskItem from './TeamTaskItem';

interface Props {
  /** null while loading. */
  tasks: TeamTask[] | null;
  /** Your id: you're the owner of the tasks you gave, the member on the ones given to you. */
  userId: string;
  now: Date;
  title: ReactNode;
  /** Shown when there are no tasks at all. */
  empty: ReactNode;
  /** Show which team each task is from. */
  showTeam?: boolean;
  /** A button next to the title (e.g. "Give a task"). */
  action?: ReactNode;
  onOpen: (task: TeamTask) => void;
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
  /** The task to point at (after pressing a notification): its card scrolls into view and glows. */
  flash?: CardFlash | null;
}

/** A card with team tasks: the open ones first (in the order that needs you most), then "Done" folded away. */
export default function TeamTaskList({ tasks, userId, now, title, empty, showTeam, action, onOpen, onChat, chatTaskId, onStatus, onDelete, onDeleteDone, onHideDone, flash }: Props) {
  const [showDone, setShowDone] = useState(false);
  const viewerOf = (t: TeamTask) => (t.ownerId === userId ? 'owner' : 'member');
  // A list holds either tasks you gave or tasks given to you (a team page shows one or the other), so sort for that.
  const viewer = tasks?.length && tasks.every((t) => t.ownerId === userId) ? 'owner' : 'member';
  const sorted = tasks ? sortTeamTasks(tasks, viewer, now) : [];
  const open = sorted.filter((t) => t.status !== 'done');
  const done = sorted.filter((t) => t.status === 'done');
  const doneByYou = done.filter((t) => t.ownerId === userId); // only the owner who gave a task can delete it
  const doneForYou = done.filter((t) => t.ownerId !== userId && t.assigneeId === userId); // you can take these off your list

  // A done task pointed at from a notification: unfold "Done", so its card shows.
  const flashDone = Boolean(flash && done.some((t) => t.id === flash.id));
  useEffect(() => {
    if (flashDone) setShowDone(true);
  }, [flashDone, flash?.n]);

  const item = (t: TeamTask) => (
    <TeamTaskItem
      key={t.id}
      task={t}
      now={now}
      viewer={viewerOf(t)}
      showTeam={showTeam}
      onOpen={() => onOpen(t)}
      onChat={() => onChat(t)}
      unread={t.id === chatTaskId ? 0 : t.chatUnread}
      onStatus={(status) => onStatus(t, status)}
      onDelete={viewerOf(t) === 'owner' ? () => onDelete(t) : undefined}
      onHide={onHideDone && doneForYou.includes(t) ? () => onHideDone([t]) : undefined}
      flash={flash?.id === t.id ? flash.n : 0}
    />
  );

  return (
    <section className="team-card team-tasks" aria-label="Tasks">
      <div className="people-head">
        <h2 className="team-card-title">
          {title}
          {tasks && <span className="team-count" title={`${open.length} open`}>{open.length}</span>}
        </h2>
        {action}
      </div>

      {!tasks ? (
        <div className="center"><div className="spinner" /></div>
      ) : tasks.length === 0 ? (
        <div className="team-tasks-empty">
          <ClipboardList size={28} strokeWidth={1.5} />
          <div>{empty}</div>
        </div>
      ) : (
        <>
          {open.length > 0 ? (
            <ul className="task-list">{open.map(item)}</ul>
          ) : (
            <p className="team-empty-note">All done. Nothing open right now.</p>
          )}
          {done.length > 0 && (
            <>
              <div className="done-head">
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
        </>
      )}
    </section>
  );
}

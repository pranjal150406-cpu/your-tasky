import { ChevronDown, ClipboardList } from 'lucide-react';
import { useState, type ReactNode } from 'react';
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
  onStatus: (task: TeamTask, status: TaskStatus) => void;
  onDelete: (task: TeamTask) => void;
}

/** A card with team tasks: the open ones first (in the order that needs you most), then "Done" folded away. */
export default function TeamTaskList({ tasks, userId, now, title, empty, showTeam, action, onOpen, onStatus, onDelete }: Props) {
  const [showDone, setShowDone] = useState(false);
  const viewerOf = (t: TeamTask) => (t.ownerId === userId ? 'owner' : 'member');
  // A list holds either tasks you gave or tasks given to you (a team page shows one or the other), so sort for that.
  const viewer = tasks?.length && tasks.every((t) => t.ownerId === userId) ? 'owner' : 'member';
  const sorted = tasks ? sortTeamTasks(tasks, viewer, now) : [];
  const open = sorted.filter((t) => t.status !== 'done');
  const done = sorted.filter((t) => t.status === 'done');

  const item = (t: TeamTask) => (
    <TeamTaskItem
      key={t.id}
      task={t}
      now={now}
      viewer={viewerOf(t)}
      showTeam={showTeam}
      onOpen={() => onOpen(t)}
      onStatus={(status) => onStatus(t, status)}
      onDelete={viewerOf(t) === 'owner' ? () => onDelete(t) : undefined}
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
              {showDone && <ul className="task-list">{done.map(item)}</ul>}
            </>
          )}
        </>
      )}
    </section>
  );
}

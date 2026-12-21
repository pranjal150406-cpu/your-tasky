import { ArrowLeft, CircleCheck } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import type { TeamTask, User } from '../types';
import { startOfDay } from '../utils/dates';
import Avatar from './Avatar';
import TaskChat from './TaskChat';

interface Props {
  /** The open chat's task. */
  task: TeamTask;
  /** The chats to list: the tasks of the page the chat was opened from (a team, "Given to me", "Tasks I gave"). */
  tasks: TeamTask[];
  /** That page's name, under "Chats". */
  where: string;
  user: User;
  /** Another chat pressed in the list. */
  onPick: (task: TeamTask) => void;
  /** Back to the tasks. */
  onClose: () => void;
  onRead?: () => void;
  onOpenTask?: () => void;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** When the newest message came: the time today, then "Yesterday", the weekday this past week, else "15 Dec". */
function whenLabel(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay().getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/**
 * The chat page: the chat takes the place of the page (the sidebar stays). On computers the list of chats is on
 * its left (newest message first, like WhatsApp), to go from one chat to the next; on phones, and in windows too
 * narrow for both, only the chat shows, filling the screen.
 */
export default function ChatPage({ task, tasks, where, user, onPick, onClose, onRead, onOpenTask }: Props) {
  // Finished tasks nobody wrote about stay out of the list (the open one always shows).
  const rows = useMemo(() => {
    const list = tasks.filter((t) => t.id === task.id || t.chatLast !== null || t.status !== 'done');
    if (!list.some((t) => t.id === task.id)) list.push(task);
    return list.sort(
      (a, b) => (b.chatLast?.at ?? '').localeCompare(a.chatLast?.at ?? '') || b.createdAt.localeCompare(a.createdAt),
    );
  }, [tasks, task]);

  // The open chat's row in view (a long list, opened from a task far down).
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [task.id]);

  return (
    <div className="chat-page">
      <aside className="chat-list" aria-label="Chats">
        <header className="chat-list-head">
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Back to the tasks" title="Back to the tasks (Esc)">
            <ArrowLeft size={20} />
          </button>
          <div className="chat-list-title">
            <h2>Chats</h2>
            <p title={where}>{where}</p>
          </div>
        </header>
        <ul className="chat-list-items">
          {rows.map((t) => {
            const active = t.id === task.id;
            const other = t.ownerId === user.id ? (t.assigneeName ?? 'Someone') : t.ownerName;
            const last = t.chatLast;
            const unread = active ? 0 : t.chatUnread;
            const preview =
              last === undefined
                ? other // the database is older than the chat page: no newest message to show
                : !last
                  ? `${firstName(other)} · No messages yet`
                  : `${last.senderId === user.id ? 'You' : firstName(last.senderName)}: ${last.kind === 'file' ? `📎 ${last.body}` : last.body}`;
            return (
              <li key={t.id}>
                <button
                  ref={active ? activeRef : undefined}
                  type="button"
                  className={`chat-row ${active ? 'active' : ''} ${unread ? 'unread' : ''}`}
                  onClick={() => !active && onPick(t)}
                  aria-current={active ? 'true' : undefined}
                  title={`${t.title} · ${other}`}
                >
                  <Avatar name={other} />
                  <span className="chat-row-text">
                    <span className="chat-row-title">
                      {t.status === 'done' && <CircleCheck size={14} className="chat-row-done" aria-label="Done" />}
                      <span>{t.title}</span>
                    </span>
                    <span className="chat-row-last">{preview}</span>
                  </span>
                  <span className="chat-row-meta">
                    {last && <time dateTime={last.at}>{whenLabel(last.at)}</time>}
                    {unread > 0 && (
                      <span className="chat-row-count" aria-label={`${unread} new`}>
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <TaskChat key={task.id} task={task} user={user} onClose={onClose} onRead={onRead} onOpenTask={onOpenTask} />
    </div>
  );
}

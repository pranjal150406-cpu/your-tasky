import { CircleAlert, CircleCheckBig, Clock, MessageCircle, Send, X, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DmChat, TeamTask, User } from '../types';
import { dueWhen, timeAgo } from '../utils/dates';
import { chatPartner, dueSoon, isWaiting, teamTaskState } from '../utils/teamTasks';

/** How many of the most urgent show before "Show all". */
const SHOW_FIRST = 3;

type Kind = 'check' | 'late' | 'today' | 'chat';
const BOXES: { kind: Kind; label: string; icon: LucideIcon }[] = [
  { kind: 'check', label: 'To check', icon: Send },
  { kind: 'late', label: 'Overdue', icon: CircleAlert },
  { kind: 'today', label: 'Due today', icon: Clock },
  { kind: 'chat', label: 'New messages', icon: MessageCircle },
];

interface Item {
  key: string;
  kind: Kind;
  title: string;
  text: string;
  /** What it counts for in its box: a chat, its new messages. */
  n: number;
  button: string;
  open: () => void;
}

interface Props {
  user: User;
  /** Tasks you gave and tasks given to you; null while loading. */
  tasks: TeamTask[] | null;
  /** Your personal chats (null: not loaded, or not set up). */
  chats: DmChat[] | null;
  now: Date;
  /** Goes to the task's card on its team's page (it has the buttons: Mark done, Send back, Submit…). */
  onTask: (task: TeamTask) => void;
  onTaskChat: (task: TeamTask) => void;
  onChat: (chat: DmChat) => void;
}

/**
 * The top of the Team Overview (picked by the user 26 Dec 2026, option C): four boxes that count what needs you, and
 * the 3 most urgent, each with its button. Pressing a box shows only those, all of them. With nothing waiting, one line.
 */
export default function TeamWaiting({ user, tasks, chats, now, onTask, onTaskChat, onChat }: Props) {
  const [picked, setPicked] = useState<Kind | null>(null);
  const [all, setAll] = useState(false);

  const items = useMemo(() => {
    const list = tasks ?? [];
    const mine = (t: TeamTask) => t.assigneeId === user.id;
    const who = (t: TeamTask) => (mine(t) ? 'You' : (t.assigneeName ?? 'Nobody'));
    const from = (kind: Kind, task: TeamTask, text: string, button: string): Item => ({
      key: `${kind}-${task.id}`, kind, title: task.title, text, n: 1, button, open: () => onTask(task),
    });
    // Handed in to you: whoever has waited longest first.
    const check = list
      .filter((t) => t.ownerId === user.id && isWaiting(teamTaskState(t, now)))
      .sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''))
      .map((t) => from('check', t, `${who(t)} handed it in${t.submittedAt ? ` · ${timeAgo(t.submittedAt, now.getTime())}` : ''}`, 'Check it'));
    // Late, and due today: your own first, then by due date.
    const byDue = (a: TeamTask, b: TeamTask) => Number(mine(b)) - Number(mine(a)) || (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
    const late = list
      .filter((t) => teamTaskState(t, now) === 'overdue')
      .sort(byDue)
      .map((t) => from('late', t, `${who(t)} · was due ${dueWhen(t.dueDate!)}`, 'Open'));
    const today = list
      .filter((t) => dueSoon(t, now) === 'today')
      .sort(byDue)
      .map((t) => from('today', t, `${who(t)} · due ${dueWhen(t.dueDate!)}`, 'Open'));
    // New messages, the newest chat first: a person's name, or on a task, its name.
    const said = (n: number, last: TeamTask['chatLast']) =>
      `${n} new message${n === 1 ? '' : 's'}${last && last.senderId !== user.id && last.body ? `: “${last.body}”` : ''}`;
    const chat = [
      ...(chats ?? []).filter((c) => c.unread > 0).map((c) => ({
        at: c.last?.at ?? '',
        item: { key: `dm-${c.id}`, kind: 'chat' as const, title: c.otherName, text: said(c.unread, c.last), n: c.unread, button: 'Read', open: () => onChat(c) },
      })),
      ...list.filter((t) => t.chatUnread > 0).map((t) => ({
        at: t.chatLast?.at ?? '',
        item: {
          key: `chat-${t.id}`, kind: 'chat' as const, title: t.title, n: t.chatUnread, button: 'Read', open: () => onTaskChat(t),
          text: `${chatPartner(t, user.id).name} · ${said(t.chatUnread, t.chatLast)}`,
        },
      })),
    ].sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.item);
    return [...check, ...late, ...today, ...chat];
  }, [tasks, chats, now, user.id, onTask, onTaskChat, onChat]);

  const loading = tasks === null;
  if (!loading && items.length === 0) {
    return (
      <p className="wait-none">
        <CircleCheckBig size={18} aria-hidden="true" /> Nothing waiting for you.
      </p>
    );
  }
  const countOf = (kind: Kind) => items.reduce((n, i) => n + (i.kind === kind ? i.n : 0), 0);
  // (The last one of its kind was just done: back to the most urgent.)
  const only = picked && countOf(picked) > 0 ? picked : null;
  const list = only ? items.filter((i) => i.kind === only) : items;
  const shown = only || all ? list : list.slice(0, SHOW_FIRST);

  return (
    <>
      <div className="wait-boxes" role="group" aria-label="What needs you">
        {BOXES.map(({ kind, label, icon: Icon }) => {
          const n = countOf(kind);
          return (
            <button
              key={kind}
              type="button"
              className={`wait-box wait-${kind}`}
              disabled={n === 0}
              aria-pressed={only === kind}
              onClick={() => setPicked(only === kind ? null : kind)}
              title={n === 0 ? undefined : only === kind ? 'Show everything again' : `Show only: ${label}`}
            >
              <span className="wait-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <strong>{loading ? '–' : n}</strong>
              <span className="wait-label">{label}</span>
            </button>
          );
        })}
      </div>
      {!loading && (
        <section className="team-card wait-card" aria-labelledby="wait-title">
          <h2 id="wait-title" className="team-card-title">
            {only ? BOXES.find((b) => b.kind === only)!.label : 'Waiting for you'} <span className="team-count">{only ? countOf(only) : list.length}</span>
            {only && (
              <button type="button" className="btn btn-ghost btn-sm wait-clear" onClick={() => setPicked(null)}>
                <X size={14} />
                <span>Show everything</span>
              </button>
            )}
          </h2>
          <ul className="wait-list">
            {shown.map((i) => {
              const Icon = BOXES.find((b) => b.kind === i.kind)!.icon;
              return (
                <li key={i.key} className={`wait-row wait-${i.kind}`}>
                  <span className="wait-icon" aria-hidden="true">
                    <Icon size={15} />
                  </span>
                  <span className="wait-text">
                    <strong title={i.title}>{i.title}</strong>
                    <span title={i.text}>{i.text}</span>
                  </span>
                  <button type="button" className={`btn btn-sm ${i.kind === 'check' ? 'btn-primary' : 'btn-ghost'}`} onClick={i.open} aria-label={`${i.button}: ${i.title}`}>
                    {i.button}
                  </button>
                </li>
              );
            })}
          </ul>
          {!only && list.length > SHOW_FIRST && (
            <button type="button" className="btn btn-ghost btn-sm wait-more" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? 'Show fewer' : `Show all ${list.length}`}
            </button>
          )}
        </section>
      )}
    </>
  );
}

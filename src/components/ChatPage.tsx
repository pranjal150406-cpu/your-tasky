import { ArrowLeft, CircleCheck, Flag, MessageCircle, Paperclip, Plus, Search, UsersRound, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useBoxWidth } from '../hooks/useBoxWidth';
import { useOnline } from '../hooks/usePresence';
import { useRowMotion } from '../hooks/useRowMotion';
import { PRIORITY_LABELS } from '../constants';
import { dmService } from '../services/dmChat';
import type { DmChat as DmChatInfo, DmMessage, DmPerson, Priority, TaskStatus, TeamTask, User } from '../types';
import { startOfDay } from '../utils/dates';
import { reducedMotion } from '../utils/motion';
import { chatPartner } from '../utils/teamTasks';
import Avatar from './Avatar';
import BoxEdge from './BoxEdge';
import { firstName } from './ChatView';
import DmChat from './DmChat';
import TaskChat from './TaskChat';
import ThemeToggle from './ThemeToggle';

/** The chat that's open on the page. */
export type OpenChat = { kind: 'task'; task: TeamTask } | { kind: 'dm'; chat: DmChatInfo } | null;

type Tab = 'people' | 'tasks';

/** The search box shows once one of the lists is longer than this. */
const SEARCH_FROM = 5;

/** The list's width on computers: its right edge can be dragged (asked by the user 27 Dec 2026). */
const LIST = { min: 88, normal: 320, max: 460 };
/** What the open chat keeps next to it, with the gaps (the same in styles.css: `.chat-list`). */
const CHAT_ROOM_PX = 440;
/** Thinner than this, the list is only pictures with the names under them (styles.css, "The list made thin"). */
const THIN_PX = 180;

interface Props {
  /** The open chat (none: only the list, on the Chats page). */
  open: OpenChat;
  /** The task chats to list: the tasks of the page the chat was opened from, or all of them on the Chats page. */
  tasks: TeamTask[];
  /** Where those tasks are from (under "Chats" on the Tasks tab). */
  where: string;
  /** The tasks are from several teams: each row says which. */
  showTeam: boolean;
  /** Your personal chats (null while loading). */
  dms: DmChatInfo[] | null;
  /** Why they couldn't load, or a chat couldn't be opened. */
  dmError: string;
  user: User;
  onPickTask: (task: TeamTask) => void;
  onPickDm: (chat: DmChatInfo) => void;
  /** "New chat": opens your chat with this person (a new one if you have none). Throws why it couldn't. */
  onStartDm: (personId: string) => Promise<void>;
  /** Closes the open chat (the ← in its header, or Esc). */
  onCloseChat: () => void;
  /** What that ← says. */
  closeChatLabel: string;
  /** Leaves the chat page (the ← at the top of the list). */
  onLeave: () => void;
  leaveLabel: string;
  onTaskRead?: () => void;
  onDmRead?: () => void;
  /** Deletes in personal chats, with Undo (useChatDeletes): what's deleted, and why one didn't work. */
  deletedMessages: ReadonlyMap<string, boolean>;
  onDeleteMessage: (m: DmMessage, forEveryone: boolean) => void;
  /** The 🗑 in a personal chat: deletes it, only for you. */
  onDeleteDm: (chat: DmChatInfo) => void;
  deleteError: string;
  onOpenTask?: () => void;
  /** The open task's next step, pressed in its chat. */
  onTaskStatus: (task: TeamTask, status: TaskStatus) => Promise<void>;
}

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

/** The small pop of a red number that went up (picked by the user 26 Dec 2026, from a GIF). */
const POP: Keyframe[] = [
  { transform: 'scale(1)', easing: 'ease-out' },
  { transform: 'scale(1.34)', offset: 0.4, easing: 'ease-in-out' },
  { transform: 'scale(0.95)', offset: 0.75, easing: 'ease-out' },
  { transform: 'scale(1)' },
];

/**
 * The red number on a row or a tab. It pops when a new message makes it go up. `unread`: every message you haven't read
 * there, the open chat's too (they aren't in `n`): leaving a chat can bring its number back for a moment, and that's
 * not a new message. `ready` is false until the chats are loaded.
 */
function Count({ n, unread, ready = true, className = 'chat-row-count' }: { n: number; unread: number; ready?: boolean; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const before = useRef<{ n: number; unread: number } | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = ready ? { n, unread } : null;
    if (was && n > was.n && unread > was.unread && !reducedMotion()) ref.current?.animate(POP, 330);
  }, [n, unread, ready]);
  if (!n) return null;
  return (
    <span ref={ref} className={className} aria-label={`${n} new`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** The rows of one of the lists (`view`: the search and the filter they're shown with). */
function Rows({ view, children }: { view: string; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  useRowMotion(list, view);
  return (
    <ul ref={list} className="chat-list-items">
      {children}
    </ul>
  );
}

/** A chat's newest message, on one line: who wrote it, then what. */
function LastMessage({ who, text, file }: { who: string | null; text: string; file: boolean }) {
  return (
    <span className="chat-row-said">
      <span className="chat-row-last chat-row-newest">
        {who && <span className="chat-row-who">{who}:</span>}
        {file && <Paperclip size={13} strokeWidth={2.2} aria-label="File" />}
        <span className="chat-row-words">{text}</span>
      </span>
    </span>
  );
}

/**
 * The chat page (picked 21 Dec 2026: two tabs, People | Tasks). The chat takes the place of the page (the sidebar
 * stays). On computers the list of chats is on its left, newest message first, like WhatsApp: your personal chats
 * with people in your teams, or the chats on tasks. On phones, and in windows too narrow for both, either the list
 * or the open chat fills the screen.
 */
export default function ChatPage(props: Props) {
  const { open, tasks, where, showTeam, dms, dmError, user, onPickTask, onPickDm, onStartDm, onCloseChat, closeChatLabel, onLeave, leaveLabel } = props;
  const openKind: Tab | null = open?.kind === 'dm' ? 'people' : open?.kind === 'task' ? 'tasks' : null;
  const [tab, setTab] = useState<Tab>(openKind ?? 'people');
  // Another chat opened (from a notification, a card…): show its tab.
  const [tabFor, setTabFor] = useState(openKind);
  if (openKind !== tabFor) {
    setTabFor(openKind);
    if (openKind) setTab(openKind);
  }
  const [picking, setPicking] = useState(false); // "New chat"

  const listRef = useRef<HTMLElement>(null);
  const list = useBoxWidth({
    key: 'chatListWidth',
    cssVar: '--list-width',
    el: () => listRef.current!,
    boxes: () => [listRef.current!],
    min: LIST.min,
    normal: LIST.normal,
    most: () => Math.min(LIST.max, listRef.current!.parentElement!.clientWidth - CHAT_ROOM_PX),
  });
  const [thin, setThin] = useState(false);
  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => setThin(contentRect.width > 0 && contentRect.width < THIN_PX));
    watch.observe(listRef.current!);
    return () => watch.disconnect();
  }, []);

  // Finished tasks nobody wrote about stay out of the list (the open one always shows).
  const openTask = open?.kind === 'task' ? open.task : null;
  const taskRows = useMemo(() => {
    const list = tasks.filter((t) => t.id === openTask?.id || t.chatLast !== null || t.status !== 'done');
    if (openTask && !list.some((t) => t.id === openTask.id)) list.push(openTask);
    return list.sort(
      (a, b) => (b.chatLast?.at ?? '').localeCompare(a.chatLast?.at ?? '') || b.createdAt.localeCompare(a.createdAt),
    );
  }, [tasks, openTask]);
  // Telling task chats apart by priority (picked by the user 22 Dec 2026): a filter under the tabs (All, High, Medium,
  // Low) and, while it's on All, a tag on each row. Each row is a box in its priority's colour (styles.css).
  const [prioPicked, setPrio] = useState<Priority | 'all'>('all');
  const prio = thin ? 'all' : prioPicked; // (no filter or search box in the thin list: it always has every chat)
  // A chat the filter hides was opened (from a notification, a card…): show them all again, so its row is there.
  const [prioFor, setPrioFor] = useState(openTask?.id);
  if (openTask?.id !== prioFor) {
    setPrioFor(openTask?.id);
    if (openTask && prioPicked !== 'all' && openTask.priority !== prioPicked) setPrio('all');
  }
  // The search box over both lists (Chats page review #5): each word can be anywhere, in any order, in the task's
  // name, the person's or the team's.
  const [query, setQuery] = useState('');
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  const words = thin ? [] : typed;
  const found = (...texts: (string | null)[]) => {
    const text = texts.join('\n').toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const foundTasks = words.length ? taskRows.filter((t) => found(t.title, chatPartner(t, user.id).name, t.teamName)) : taskRows;
  const prioCounts = { all: foundTasks.length, high: 0, medium: 0, low: 0 };
  for (const t of foundTasks) prioCounts[t.priority]++;
  const shownTaskRows = prio === 'all' ? foundTasks : foundTasks.filter((t) => t.priority === prio);
  const openDm = open?.kind === 'dm' ? open.chat : null;
  const dmRows = useMemo(() => {
    const list = dms ?? [];
    return openDm && !list.some((c) => c.id === openDm.id) ? [openDm, ...list] : list;
  }, [dms, openDm]);
  const shownDmRows = words.length ? dmRows.filter((c) => found(c.otherName, c.teams)) : dmRows;
  // A chat the search hides was opened (from a notification…): the search goes, so its row is there.
  const openRow = openTask?.id ?? openDm?.id;
  const [searchFor, setSearchFor] = useState(openRow);
  if (openRow !== searchFor) {
    setSearchFor(openRow);
    if (openRow && typed.length && (thin || ![...foundTasks, ...shownDmRows].some((r) => r.id === openRow))) setQuery('');
  }
  const canSearch = words.length > 0 || query !== '' || dmRows.length > SEARCH_FROM || taskRows.length > SEARCH_FROM;
  const nothingFound = (
    <div className="chat-list-empty">
      <Search size={28} strokeWidth={1.5} />
      <p>No chats match “{query.trim()}”.</p>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQuery('')}>
        Clear search
      </button>
    </div>
  );

  // The numbers on the tabs: new messages (not counting the open chat: you're reading it).
  const peopleUnread = dmRows.reduce((n, c) => n + c.unread, 0);
  const peopleNew = peopleUnread - (dmRows.find((c) => c.id === openDm?.id)?.unread ?? 0);
  const tasksUnread = taskRows.reduce((n, t) => n + t.chatUnread, 0);
  const tasksNew = tasksUnread - (taskRows.find((t) => t.id === openTask?.id)?.chatUnread ?? 0);
  // Green dots for the people you can still write to.
  const online = useOnline(dmRows.filter((c) => c.canWrite && c.otherId).map((c) => c.otherId!));

  // The open chat's row in view (a long list, opened from a task far down).
  const activeRef = useRef<HTMLButtonElement>(null);
  const openId = openTask?.id ?? openDm?.id;
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [openId, tab]);

  // Only the list (the Chats page with no chat open): Esc leaves it, unless something on top has it.
  useEffect(() => {
    if (open || picking) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-overlay, .notif-panel')) return;
      onLeave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, picking, onLeave]);

  return (
    <div className={`chat-page ${open ? '' : 'nothing-open'}`}>
      <aside ref={listRef} className="chat-list" aria-label="Chats">
        <header className="chat-list-head">
          <button type="button" className="icon-btn" onClick={onLeave} aria-label={leaveLabel} title={`${leaveLabel}${open ? '' : ' (Esc)'}`}>
            <ArrowLeft size={20} />
          </button>
          <div className="chat-list-title">
            <h2>Chats</h2>
            <p title={tab === 'people' ? 'People in your teams' : where}>{tab === 'people' ? 'People in your teams' : where}</p>
          </div>
          {dmService && (
            <button
              type="button"
              className={`icon-btn chat-new-btn ${picking ? 'active' : ''}`}
              onClick={() => setPicking((v) => !v)}
              aria-expanded={picking}
              aria-label="New chat"
              title="New chat with someone in your teams"
            >
              <Plus size={20} />
            </button>
          )}
        </header>

        {picking ? (
          <NewChat
            onCancel={() => setPicking(false)}
            onPick={async (person) => {
              await onStartDm(person.id);
              setPicking(false);
              setTab('people');
            }}
          />
        ) : (
          <>
            <div className={`segmented chat-tabs ${tab === 'tasks' ? 'on-tasks' : ''}`} role="tablist" aria-label="Which chats">
              <button
                type="button"
                role="tab"
                id="chat-tab-people"
                aria-selected={tab === 'people'}
                aria-controls="chat-tab-panel"
                className={tab === 'people' ? 'active' : ''}
                onClick={() => setTab('people')}
              >
                People
                <Count n={peopleNew} unread={peopleUnread} ready={dms !== null} className="chat-tab-count" />
              </button>
              <button
                type="button"
                role="tab"
                id="chat-tab-tasks"
                aria-selected={tab === 'tasks'}
                aria-controls="chat-tab-panel"
                className={tab === 'tasks' ? 'active' : ''}
                onClick={() => setTab('tasks')}
              >
                Tasks
                <Count n={tasksNew} unread={tasksUnread} ready={tasks.length > 0} className="chat-tab-count" />
              </button>
            </div>
            {canSearch && (
              <label className="search chat-search">
                <Search size={16} />
                <input
                  placeholder={tab === 'people' ? 'Search people' : 'Search tasks, people or teams'}
                  aria-label="Search chats"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    // Esc empties it (not the chat page's own Esc, which leaves the page).
                    if (e.key !== 'Escape' || !query) return;
                    e.stopPropagation();
                    setQuery('');
                  }}
                />
                {query && (
                  <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Clear search" title="Clear search (Esc)">
                    <X size={13} strokeWidth={2.5} />
                  </button>
                )}
              </label>
            )}
            <div id="chat-tab-panel" role="tabpanel" aria-labelledby={`chat-tab-${tab}`} className="chat-tab-panel">
              {tab === 'people' ? (
                dms === null && !dmError ? (
                  <div className="center"><div className="spinner" /></div>
                ) : (
                  <>
                    {dmError && <p className="form-error chat-list-error">{dmError}</p>}
                    {dmRows.length === 0 && !dmError ? (
                      <div className="chat-list-empty">
                        <MessageCircle size={30} strokeWidth={1.5} />
                        <p>No chats with people yet.</p>
                        <p className="muted">Chat with anyone in your teams: only the two of you can read it.</p>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicking(true)}>
                          <Plus size={15} />
                          <span>New chat</span>
                        </button>
                      </div>
                    ) : shownDmRows.length === 0 && words.length > 0 ? (
                      nothingFound
                    ) : (
                      <Rows view={words.join(' ')}>
                        {shownDmRows.map((c) => {
                          const active = c.id === openDm?.id;
                          const unread = active ? 0 : c.unread;
                          const last = c.last;
                          const mine = last?.senderId === user.id;
                          const isOnline = Boolean(c.otherId && online.has(c.otherId));
                          return (
                            <li key={c.id}>
                              <button
                                ref={active ? activeRef : undefined}
                                type="button"
                                className={`chat-row person ${active ? 'active' : ''} ${unread ? 'unread' : ''}`}
                                onClick={() => !active && onPickDm(c)}
                                aria-current={active ? 'true' : undefined}
                                title={c.teams ? `${c.otherName} · ${c.teams}` : c.otherName}
                              >
                                <span className="avatar-wrap">
                                  <Avatar name={c.otherName} />
                                  {isOnline && <span className="online-dot" aria-label="Online" />}
                                </span>
                                <span className="chat-row-text">
                                  <span className="chat-row-title">
                                    <span>{c.otherName}</span>
                                  </span>
                                  {last && last.kind !== 'deleted' ? (
                                    // (No name on theirs: it's the row's own.)
                                    <LastMessage who={mine ? 'You' : null} text={last.body} file={last.kind === 'file'} />
                                  ) : (
                                    <span className="chat-row-last none">
                                      {!last ? 'No messages yet' : mine ? 'You deleted a message' : 'A message was deleted'}
                                    </span>
                                  )}
                                </span>
                                <span className="chat-row-meta">
                                  {last && <time dateTime={last.at}>{whenLabel(last.at)}</time>}
                                  <Count n={unread} unread={c.unread} />
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </Rows>
                    )}
                  </>
                )
              ) : taskRows.length === 0 ? (
                <div className="chat-list-empty">
                  <MessageCircle size={30} strokeWidth={1.5} />
                  <p>No task chats here.</p>
                  <p className="muted">Every task given in a team has a chat: press 💬 on its card.</p>
                </div>
              ) : (
                <>
                  <div className="segmented chat-prio-filter" role="group" aria-label="Show the chats of one priority">
                    {(['all', 'high', 'medium', 'low'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        className={prio === k ? `active ${k === 'all' ? '' : `priority-${k}`}` : ''}
                        aria-pressed={prio === k}
                        disabled={k !== 'all' && prio !== k && prioCounts[k] === 0}
                        onClick={() => setPrio(k)}
                        title={k === 'all' ? 'Every task chat' : `Only the ${PRIORITY_LABELS[k]} priority tasks`}
                      >
                        {k === 'all' ? 'All' : PRIORITY_LABELS[k]} <span className="chat-prio-n">{prioCounts[k]}</span>
                      </button>
                    ))}
                  </div>
                  {foundTasks.length === 0 && words.length > 0 ? (
                    nothingFound
                  ) : shownTaskRows.length === 0 ? (
                    <div className="chat-list-empty">
                      <Flag size={28} strokeWidth={1.5} />
                      <p>No {prio === 'all' ? '' : `${PRIORITY_LABELS[prio]} priority `}chats here.</p>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPrio('all')}>
                        Show all
                      </button>
                    </div>
                  ) : (
                    <Rows view={[where, prio, ...words].join(' ')}>
                      {shownTaskRows.map((t) => {
                        const active = t.id === openTask?.id;
                        const other = chatPartner(t, user.id).name;
                        const last = t.chatLast;
                        const unread = active ? 0 : t.chatUnread;
                        // With a filter on, the filter already says which priority.
                        const tag = prio === 'all' && (
                          <span className={`badge priority-${t.priority} chat-row-prio`}>
                            <Flag size={11} strokeWidth={2.4} />
                            {PRIORITY_LABELS[t.priority]}
                          </span>
                        );
                        return (
                          <li key={t.id}>
                            <button
                              ref={active ? activeRef : undefined}
                              type="button"
                              className={`chat-row prio-${t.priority} ${active ? 'active' : ''} ${unread ? 'unread' : ''}`}
                              onClick={() => !active && onPickTask(t)}
                              aria-current={active ? 'true' : undefined}
                              title={`${t.title} · ${other}${showTeam ? ` · ${t.teamName}` : ''} · ${PRIORITY_LABELS[t.priority]} priority`}
                            >
                              <Avatar name={other} />
                              {/* The time is on the name's line, the number and the priority tag on the message's: the name
                                  gets the whole width (next to the name, the number cut it short). */}
                              <span className="chat-row-text">
                                <span className="chat-row-line">
                                  <span className="chat-row-title">
                                    {t.status === 'done' && <CircleCheck size={14} className="chat-row-done" aria-label="Done" />}
                                    <span>{t.title}</span>
                                  </span>
                                  {last && (
                                    <span className="chat-row-meta">
                                      <time dateTime={last.at}>{whenLabel(last.at)}</time>
                                    </span>
                                  )}
                                </span>
                                <span className="chat-row-line">
                                  {last?.kind === 'deleted' ? (
                                    <span className="chat-row-last none">
                                      {last.senderId === user.id ? 'You deleted a message' : 'A message was deleted'}
                                    </span>
                                  ) : last ? (
                                    <LastMessage who={last.senderId === user.id ? 'You' : firstName(last.senderName)} text={last.body} file={last.kind === 'file'} />
                                  ) : (
                                    // (undefined: the database is older than the chat page, so there's no newest message to show.)
                                    <span className={`chat-row-last ${last === null ? 'none' : ''}`}>{last === null ? 'No messages yet' : other}</span>
                                  )}
                                  <Count n={unread} unread={t.chatUnread} />
                                  {!showTeam && tag}
                                </span>
                                {showTeam && (
                                  <span className="chat-row-line">
                                    <span className="chat-row-team">
                                      <UsersRound size={12} aria-hidden="true" />
                                      <span>{t.teamName}</span>
                                    </span>
                                    {tag}
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </Rows>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </aside>
      <BoxEdge
        className="chat-list-edge"
        label="Width of the list of chats"
        title="Drag to make the list thinner or wider. Double-click: only the pictures, or back to normal"
        width={list.width}
        min={LIST.min}
        max={LIST.max}
        now={list.now}
        onResize={list.resize}
        onToggle={() => list.glideTo(list.now() === LIST.normal ? LIST.min : LIST.normal)}
      />

      {open?.kind === 'task' ? (
        <TaskChat
          key={open.task.id}
          task={open.task}
          user={user}
          onClose={onCloseChat}
          backLabel={closeChatLabel}
          onRead={props.onTaskRead}
          onOpenTask={props.onOpenTask}
          onStatus={(status) => props.onTaskStatus(open.task, status)}
        />
      ) : open?.kind === 'dm' ? (
        <DmChat
          key={open.chat.id}
          chat={open.chat}
          user={user}
          onClose={onCloseChat}
          backLabel={closeChatLabel}
          onRead={props.onDmRead}
          deleted={props.deletedMessages}
          onDeleteMessage={props.onDeleteMessage}
          onDelete={() => props.onDeleteDm(open.chat)}
          deleteError={props.deleteError}
        />
      ) : (
        <section className="chat-none" aria-label="No chat open">
          <ThemeToggle className="chat-none-theme" />
          <MessageCircle size={42} strokeWidth={1.4} />
          <p>Pick a chat, or press + to start one with someone in your teams.</p>
        </section>
      )}
    </div>
  );
}

/** "New chat": everyone in a team with you, to pick from (with a search box once there are a few). */
function NewChat({ onPick, onCancel }: { onPick: (person: DmPerson) => Promise<void>; onCancel: () => void }) {
  const [people, setPeople] = useState<DmPerson[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    dmService!.people().then(
      (list) => live && setPeople(list),
      (err: unknown) => {
        if (!live) return;
        setError(err instanceof Error ? err.message : 'Couldn’t load the people in your teams.');
        setPeople([]);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  // The keyboard lands in the search box, or on the first person.
  useEffect(() => {
    if (!people) return;
    const search = searchRef.current?.offsetParent ? searchRef.current : null; // (not in the thin list)
    (search ?? boxRef.current?.querySelector<HTMLButtonElement>('.chat-row'))?.focus({ preventScroll: true });
  }, [people]);

  async function pick(person: DmPerson) {
    setBusy(person.id);
    setError('');
    try {
      await onPick(person);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The chat couldn’t be opened.');
      setBusy(null);
    }
  }

  // Esc closes this list (not the chat behind it).
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onCancel();
  };

  const q = query.trim().toLowerCase();
  const shown = (people ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.teams.toLowerCase().includes(q));
  return (
    <div className="chat-new" ref={boxRef} onKeyDown={onKeyDown}>
      <div className="chat-new-head">
        <h3>New chat</h3>
        <button type="button" className="icon-btn" onClick={onCancel} aria-label="Close New chat" title="Close (Esc)">
          <X size={18} />
        </button>
      </div>
      {people && people.length > 5 && (
        <label className="search chat-new-search">
          <Search size={16} />
          <input ref={searchRef} placeholder="Search people" aria-label="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      {error && <p className="form-error chat-list-error">{error}</p>}
      {people === null ? (
        <div className="center"><div className="spinner" /></div>
      ) : people.length === 0 && !error ? (
        <div className="chat-list-empty">
          <MessageCircle size={30} strokeWidth={1.5} />
          <p>Nobody to chat with yet.</p>
          <p className="muted">You can chat with anyone in a team with you. Invite friends to a team, then come back here.</p>
        </div>
      ) : (
        <ul className="chat-list-items" aria-label="People in your teams">
          {shown.map((p) => (
            <li key={p.id}>
              <button type="button" className="chat-row" onClick={() => void pick(p)} disabled={busy !== null} title={`Chat with ${p.name}`}>
                <Avatar name={p.name} />
                <span className="chat-row-text">
                  <span className="chat-row-title">
                    <span>{p.name}</span>
                  </span>
                  <span className="chat-row-last">{p.teams}</span>
                </span>
                {busy === p.id && <span className="btn-spinner" />}
              </button>
            </li>
          ))}
          {q && shown.length === 0 && <li className="chat-new-none">Nobody called “{query.trim()}” in your teams.</li>}
        </ul>
      )}
    </div>
  );
}

import { ArrowLeft, Files, Link2, Paperclip, Plus, Search, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useShapes, waitFor } from '../hooks/useShapes';
import { clockTime } from '../utils/dates';
import type { DayView } from '../utils/dayPages';
import ThemeToggle from './ThemeToggle';

// The shapes a page shows while it's still loading (asked by the user 28 Dec 2026, for slow internet; before, a circle
// turned there). They're made of the real thing's own boxes and classes, with a bar where words will be: so they have
// the colours of the page you're on (Personal, Team, Today…) by themselves, and nothing jumps once the real thing is
// there. They come in after a second, so with normal internet nobody sees them, and a soft light goes over them
// (styles.css, "While it loads"). If it takes more than two seconds, Tasky comes and waits with you (TaskyWaits.tsx).

/** The further down, the paler: how many there will be isn't known yet. */
const pale = (i: number, step = 0.13): CSSProperties => ({ opacity: Math.max(0.15, 1 - i * step) });
const times = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i);

/** A place for words: a bar, `w` long in the size of the letters around it. It stands in a line, as high as theirs. */
const Bar = ({ w }: { w: number }) => (
  <span className="sk-words">
    <i className="sk-bar" style={{ width: `${w}em` }} />
  </span>
);

/** The same by itself, in a page's heading: "7 open tasks" isn't known yet. `label`: for screen readers. */
export function WordsSoon({ w, label }: { w: number; label?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useShapes(box);
  return (
    <span ref={box} className="sk-words sk-alone">
      <i className="sk-bar" style={{ width: `${w}em` }} aria-hidden="true" />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

/** A button that's known already, but can't be pressed yet: pale. */
export function ButtonSoon({ text }: { text: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useShapes(box);
  return (
    <span ref={box} className="btn btn-primary sk-soon" aria-hidden="true">
      <Plus size={18} />
      <span>{text}</span>
    </span>
  );
}

interface SkeletonProps {
  /** For screen readers: what is loading. */
  label: string;
  className?: string;
  /** Only as much of it as fits in the window: a page that isn't there yet has nothing to scroll to. */
  fits?: boolean;
  /** It lies over the box that comes after it, and is as high as that one. */
  over?: boolean;
  /** What they stand for is there: they fade away. */
  going?: boolean;
  /** Nothing more of the same comes after them: the next shapes are for another chat or team, and wait a second of their own. */
  own?: boolean;
  /** What Tasky says is on its way ("Your tasks are"), and what he stands on: in the shapes, or beside them. */
  coming?: string;
  on?: string;
  children: ReactNode;
}

function Skeleton({ label, className = '', fits = false, over = false, going = false, own = false, coming, on = '', children }: SkeletonProps) {
  const box = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLElement>(null);
  const since = useShapes(box, going, own);
  useLayoutEffect(() => {
    const el = box.current!;
    if (fits) {
      // Down to the window's edge (its last 16 px are the room for the shadows), over the page's own empty space there.
      el.style.maxHeight = `${Math.max(150, window.innerHeight - 16 - el.getBoundingClientRect().top)}px`;
      const more = document.documentElement.scrollHeight - window.innerHeight;
      if (more > 0) el.style.marginBottom = `${-more}px`;
    }
    // All the lights on a page go over it together, and go on where they are when one page's shapes follow another's.
    for (const run of light.current!.getAnimations({ subtree: true })) run.startTime = 0;
    if (!over) return;
    // As high as the box under it, also when that one gets shorter: someone starts to write, and the phone's keyboard opens.
    const sizes = new ResizeObserver(([under]) => {
      el.style.height = `${under.borderBoxSize[0].blockSize}px`;
    });
    sizes.observe(el.nextElementSibling!);
    return () => sizes.disconnect();
  }, [fits, over]);
  useLayoutEffect(() => {
    const stand = coming && !going && (box.current!.querySelector(on) ?? box.current!.parentElement!.querySelector(on));
    return stand ? waitFor({ on: stand, says: coming, rank: over ? 2 : stand.closest('.chat-page') ? 1 : 0, since: since.current }) : undefined;
  }, [coming, on, over, going, since]);
  return (
    <div ref={box} className={`skeleton ${className} ${going ? 'going' : ''}`} role="status">
      <span className="sr-only">{label}</span>
      <div className="sk-shapes" aria-hidden="true">
        {children}
      </div>
      <i ref={light} className="sk-light" aria-hidden="true" />
    </div>
  );
}

const Face = ({ className = '' }: { className?: string }) => <span className={`avatar sk-face ${className}`} />;

// ────────────────────────────────────────────────────────────── Personal ────

const NAMES = [15, 21, 12, 18, 14, 20, 16, 11];

/** A task's words on its card: its name, and the small pills under it. */
function TaskWords({ i }: { i: number }) {
  return (
    <div className="task-body">
      <div className="task-name">
        <span className="task-title">
          <Bar w={NAMES[i % NAMES.length]} />
        </span>
      </div>
      <div className="task-meta">
        <span className="badge">
          <Bar w={3.6} />
        </span>
        <span className="meta">
          <Bar w={i % 2 ? 8 : 10} />
        </span>
      </div>
    </div>
  );
}

const YOUR_TASKS = 'Your tasks are';

/** All tasks. */
export function TasksSkeleton() {
  return (
    <Skeleton label="Loading your tasks…" fits coming={YOUR_TASKS} on=".task">
      <ul className="task-list">
        {times(8).map((i) => (
          <li key={i} className="task" style={pale(i)}>
            <span className="check" />
            <TaskWords i={i} />
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}

/** Today, Upcoming, Overdue and Completed: the tasks on their line, or as big cards. */
export function DaySkeleton({ view, look }: { view: DayView; look: 'list' | 'cards' }) {
  if (look === 'cards') {
    return (
      <Skeleton label="Loading your tasks…" fits coming={YOUR_TASKS} on=".big-card">
        <ul className="task-list big-cards">
          {times(12).map((i) => (
            <li key={i} className="big-card" style={{ ...pale(i, 0.08), '--tilt': `${(i % 2 ? 1 : -1) * (0.5 + (i % 3) * 0.3)}deg` } as CSSProperties}>
              <span className="big-plate" />
              <div className="task-body">
                <span className="big-top">
                  <Bar w={6} />
                </span>
                <span className="big-time">
                  <Bar w={3.4} />
                </span>
                <span className="big-name">
                  <Bar w={i % 3 ? 9 : 12} />
                </span>
                <span className="big-foot">
                  <Bar w={4.5} />
                </span>
              </div>
              <span className="check" />
            </li>
          ))}
        </ul>
      </Skeleton>
    );
  }
  const rows = (from: number, n: number, first?: ReactNode) => (
    <ul className="task-list">
      {first}
      {times(n).map((i) => (
        <li key={i} className="task on-line" style={pale(from + i, 0.12)}>
          <span className="when">
            <b>
              <Bar w={2.8} />
            </b>
            {view === 'today' && (
              <span>
                <Bar w={4} />
              </span>
            )}
          </span>
          <span className="check" />
          <TaskWords i={from + i} />
        </li>
      ))}
    </ul>
  );
  if (view === 'today') {
    return (
      <Skeleton label="Loading your tasks…" fits coming={YOUR_TASKS} on=".task">
        <i className="day-line from-now" />
        {rows(
          0,
          7,
          <li className="day-now">
            <b>{clockTime(new Date().toISOString())}</b>
            <i />
            Now
          </li>,
        )}
      </Skeleton>
    );
  }
  const each = view === 'overdue' ? 1 : 2; // tasks on a day
  return (
    <Skeleton label="Loading your tasks…" fits coming={YOUR_TASKS} on=".task">
      <i className="day-line from-day" />
      {[0, 1, 2, 3].map((day) => day * each).map((from) => (
        <section key={from} className="day-group">
          <h2 className="day-heading" style={pale(from, 0.12)}>
            <span className="day-leaf" />
            <Bar w={from ? 6 : 8} />
          </h2>
          {rows(from, each)}
        </section>
      ))}
    </Skeleton>
  );
}

// ────────────────────────────────────────────────────────────────── Team ────

const THE_TASKS = 'The tasks are'; // (everyone's, on a team's page)
const THE_MEMBERS = 'The members are';

/** Team's task cards, with the row of search and filters over them. `filters`: how many there will be. */
export function TeamTasksSkeleton({ filters = 2, fits = true }: { filters?: number; fits?: boolean }) {
  return (
    <Skeleton label="Loading the tasks…" fits={fits} coming={fits ? YOUR_TASKS : THE_TASKS} on=".task">
      <TeamToolbar filters={filters} />
      <TeamCards />
    </Skeleton>
  );
}

const TeamToolbar = ({ filters }: { filters: number }) => (
  <div className="toolbar team-toolbar">
    <div className="search">
      <Search size={16} />
      <Bar w={6} />
    </div>
    <div className="toolbar-group">
      {times(filters).map((i) => (
        <span key={i} className="filter" />
      ))}
    </div>
  </div>
);

/** (Three: that many show before "Show all".) */
const TeamCards = () => (
  <ul className="task-list">
    {times(3).map((i) => (
      <li key={i} className="task team-task" style={pale(i, 0.2)}>
        <div className="task-top">
          <div className="task-body">
            <Face className="task-face" />
            <div className="task-words">
              <div className="task-text">
                <div className="task-name">
                  <span className="task-title">
                    <Bar w={NAMES[(i + 1) % NAMES.length] - 3} />
                  </span>
                </div>
                <p className="task-desc">
                  <Bar w={i % 2 ? 17 : 24} />
                </p>
              </div>
              <div className="task-meta">
                <span className="meta person">
                  <Bar w={i % 2 ? 6 : 5} />
                </span>
                <span className="badge">
                  <Bar w={4} />
                </span>
                <span className="meta">
                  <Bar w={7} />
                </span>
              </div>
            </div>
          </div>
          <div className="task-side">
            <span className="chat-btn" />
          </div>
        </div>
        <div className="task-foot">
          <ol className="steps" style={{ '--at': 0 } as CSSProperties}>
            {[3, 4, 4.5, 3].map((w, step) => (
              <li key={step}>
                <span className="step-dot" />
                <span>
                  <Bar w={w} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      </li>
    ))}
  </ul>
);

/** People, one under the other: a team's members. `page`: they have a page of their own. */
export function MembersSkeleton({ n = 3, page = false }: { n?: number; page?: boolean }) {
  return (
    <Skeleton label="Loading the members…" own coming={page ? THE_MEMBERS : undefined} on=".member-row">
      <Members n={n} />
    </Skeleton>
  );
}

const Members = ({ n }: { n: number }) => (
  <ul className="member-list">
    {times(n).map((i) => (
      <li key={i} className="member-row" style={pale(i, 0.1)}>
        <Face />
        <div className="member-info">
          <strong>
            <Bar w={i % 2 ? 6 : 8} />
          </strong>
          <span className="muted">
            <Bar w={7} />
          </span>
        </div>
      </li>
    ))}
  </ul>
);

/** A team's page, before it's known which teams you're in. */
export function TeamPageSkeleton({ members = false }: { members?: boolean }) {
  return (
    <Skeleton label="Loading the team…" className="team-home" fits coming={members ? THE_MEMBERS : THE_TASKS} on={members ? '.member-row' : '.task'}>
      {members ? (
        <section className="team-card">
          <div className="people-head">
            <h2 className="team-card-title">
              <Bar w={6} />
            </h2>
          </div>
          <Members n={6} />
        </section>
      ) : (
        <section className="team-tasks">
          <h2 className="team-card-title">
            <Bar w={6} />
          </h2>
          <TeamToolbar filters={2} />
          <TeamCards />
        </section>
      )}
    </Skeleton>
  );
}

/** The Overview's "Waiting for you", under its four boxes. */
export function WaitingSkeleton() {
  return (
    <section className="team-card wait-card">
      <h2 className="team-card-title">Waiting for you</h2>
      <Skeleton label="Loading what’s waiting for you…" coming="Your teams are" on=".wait-row">
        <ul className="wait-list">
          {times(3).map((i) => (
            <li key={i} className="wait-row" style={pale(i, 0.2)}>
              <Face />
              <span className="wait-text">
                <strong>
                  <Bar w={i % 2 ? 9 : 12} />
                </strong>
                <span>
                  <Bar w={i % 2 ? 16 : 12} />
                </span>
              </span>
              <span className="btn btn-ghost btn-sm">
                <Bar w={3} />
              </span>
            </li>
          ))}
        </ul>
      </Skeleton>
    </section>
  );
}

/** The Overview's "Your teams": as many as there were the last time. */
export function TeamsSkeleton({ n }: { n: number }) {
  return (
    <section className="team-card">
      <h2 className="team-card-title">Your teams</h2>
      <Skeleton label="Loading your teams…">
        <ul className="team-grid">
          {times(n).map((i) => (
            <li key={i}>
              <span className="team-tile">
                <span className="team-badge" />
                <span className="team-tile-info">
                  <strong>
                    <Bar w={i % 2 ? 6 : 8} />
                  </strong>
                  <span className="muted">
                    <Bar w={9} />
                  </span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Skeleton>
    </section>
  );
}

/** The invite link's card on a team's page (it comes with the members). */
export function InviteSkeleton() {
  return (
    <section className="team-card invite-card">
      <h2 className="team-card-title">
        <Link2 size={17} />
        <span>Invite people</span>
      </h2>
      <Skeleton label="Loading the invite link…" own>
        <p className="invite-intro muted">
          <Bar w={26} />
        </p>
        <div className="invite-row">
          <span className="input invite-input" />
          <span className="btn btn-ghost">
            <Bar w={5} />
          </span>
        </div>
        <div className="invite-controls">
          <span className="switch">
            <span className="switch-track" />
            <Bar w={4} />
          </span>
          <span className="btn btn-ghost btn-sm">
            <Bar w={5} />
          </span>
        </div>
      </Skeleton>
    </section>
  );
}

/** In the left bar: your teams, as many as there were the last time. */
export function TeamRowsSkeleton({ n }: { n: number }) {
  return (
    <Skeleton label="Loading your teams…" className="nav team-nav">
      {times(n).map((i) => (
        <span key={i} className="nav-item">
          <span className="team-dot" />
          <span className="team-nav-name">
            <Bar w={i % 2 ? 6 : 8} />
          </span>
        </span>
      ))}
    </Skeleton>
  );
}

// ───────────────────────────────────────────────────────────────── Chats ────

/** The list of chats: with people, or on tasks (`showTeam`: with the team on a line of its own). */
export function ChatRowsSkeleton({ tasks = false, showTeam = false }: { tasks?: boolean; showTeam?: boolean }) {
  return (
    <Skeleton label="Loading your chats…" className="sk-rows" coming="Your chats are" on=".chat-row">
      {tasks && (
        <div className="segmented chat-prio-filter">
          {[2, 4, 5, 3.5].map((w, i) => (
            <button key={i} type="button" tabIndex={-1}>
              <Bar w={w} />
            </button>
          ))}
        </div>
      )}
      <ul className={`chat-list-items ${tasks ? 'sk-boxes' : ''}`}>
        {times(12).map((i) => (
          <li key={i} style={pale(i, 0.085)}>
            <span className={`chat-row ${tasks ? 'sk-box' : 'person'}`}>
              <span className="avatar-wrap">
                <Face />
              </span>
              <span className="chat-row-text">
                <span className="chat-row-title">
                  <Bar w={i % 2 ? 6 : 8} />
                </span>
                <span className="chat-row-last">
                  <Bar w={[11, 14, 9][i % 3]} />
                </span>
                {tasks && showTeam && (
                  <span className="chat-row-team">
                    <Bar w={6} />
                  </span>
                )}
              </span>
              <span className="chat-row-meta">
                <Bar w={3.4} />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}

/** Who writes, and how long each line is: the newest first, as a chat opens at its end. */
const TALK: { mine?: boolean; run?: boolean; lines: number[] }[] = [
  { mine: true, run: true, lines: [9] },
  { mine: true, lines: [17, 11] },
  { run: true, lines: [13] },
  { lines: [7] },
  { mine: true, lines: [12] },
  { run: true, lines: [19, 16, 8] },
  { lines: [10] },
  { mine: true, run: true, lines: [6] },
  { mine: true, lines: [15] },
];

/** How long they take to go, once the messages are there (the same in styles.css: `.sk-chat`). */
export const SHAPES_GO_MS = 260;

/**
 * An opened chat whose messages are on their way (the user's own example: "opens someone's chat and it still does not
 * load"). It stands before the box with the messages, and lies over it: so it can fade away (`going`) while they slide in.
 */
export function MessagesSkeleton({ going = false }: { going?: boolean }) {
  return (
    <Skeleton label="Loading the messages…" className="sk-chat" over going={going} own coming="Your messages are" on=".chat-compose">
      {times(Math.ceil(window.innerHeight / 45)) // (as many as fit)
        .map((i) => {
          const { mine, run, lines } = TALK[i % TALK.length];
          return (
            <div key={i} className={`chat-msg ${mine ? 'mine' : 'theirs'} ${run ? 'run' : ''}`} style={pale(i, 0.055)}>
              <div className="chat-bubble">
                <span className="chat-text">
                  {lines.map((w, line) => (
                    <span key={line} className="sk-line">
                      <Bar w={w} />
                    </span>
                  ))}
                </span>
                <span className="chat-time">
                  <Bar w={2.6} />
                </span>
              </div>
            </div>
          );
        })
        .reverse()}
    </Skeleton>
  );
}

/** A chat opened by its link (or the page loaded again with a chat open): it isn't known yet with whom it is. `task`: it's a task's chat. */
export function ChatSkeleton({ task, onBack, backLabel }: { task: boolean; onBack: () => void; backLabel: string }) {
  const box = useRef<HTMLElement>(null);
  useShapes(box); // (the bars at its top)
  return (
    <section ref={box} className="chat-pane sk-pane" aria-label="Loading the chat">
      <header className="chat-header">
        <button type="button" className="icon-btn chat-back" onClick={onBack} aria-label={backLabel} title={backLabel}>
          <ArrowLeft size={20} />
        </button>
        <Face />
        <div className="chat-head-text">
          <h2>
            <Bar w={8} />
          </h2>
          <p className="chat-head-sub">
            <Bar w={12} />
          </p>
        </div>
        {!task && (
          <span className="icon-btn chat-delete-btn" aria-hidden="true">
            <Trash2 size={17} />
          </span>
        )}
        <span className="chat-files-btn" aria-hidden="true">
          <Files size={17} />
          <span className="chat-files-label">Files</span>
        </span>
        <ThemeToggle className="chat-theme" />
      </header>
      {task && (
        <div className="chat-status" aria-hidden="true">
          <span className="badge">
            <Bar w={5} />
          </span>
          <span className="meta">
            <Bar w={10} />
          </span>
        </div>
      )}
      <div className="chat-main">
        <MessagesSkeleton />
        <div className="chat-body" />
        <div className="chat-compose" aria-hidden="true">
          <span className="icon-btn chat-attach">
            <Paperclip size={19} />
          </span>
          <span className="input sk-input" />
          <span className="btn btn-primary chat-send" />
        </div>
      </div>
    </section>
  );
}

/** New chat: the people in your teams. */
export function PeopleSkeleton() {
  return (
    <Skeleton label="Loading the people in your teams…">
      <ul>
        {times(4).map((i) => (
          <li key={i} className="new-chat-row" style={pale(i, 0.18)}>
            <Face />
            <span className="new-chat-who">
              <b>
                <Bar w={i % 2 ? 6 : 8} />
              </b>
              <small>
                <Bar w={i % 2 ? 10 : 7} />
              </small>
            </span>
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}

// ────────────────────────────────────────────────────────── Small places ────

/** The bell's list. */
export function NotificationsSkeleton() {
  return (
    <Skeleton label="Loading your notifications…" className="sk-notes">
      <div className="notif-days">
        <section>
          <h3 className="notif-day">
            <Bar w={4} />
          </h3>
          <ul className="notif-list">
            {times(6).map((i) => (
              <li key={i} className="notif" style={pale(i)}>
                <span className="notif-item">
                  <Face />
                  <span className="notif-text">
                    <span className="notif-top">
                      <Bar w={8} />
                    </span>
                    <span className="notif-says">
                      <Bar w={i % 2 ? 12 : 15} />
                    </span>
                    <span className="notif-more">
                      <Bar w={i % 2 ? 16 : 11} />
                    </span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Skeleton>
  );
}

/** The files of a task or a chat. */
export function FilesSkeleton({ n = 2 }: { n?: number }) {
  return (
    <Skeleton label="Loading the files…">
      <ul className="file-list">
        {times(n).map((i) => (
          <li key={i} className="file-row" style={pale(i, 0.2)}>
            <span className="file-icon" />
            <span className="file-main">
              <span className="file-name-text">
                <Bar w={i % 2 ? 8 : 11} />
              </span>
              <span className="file-meta">
                <Bar w={9} />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}

/** Settings: a switch, while it isn't known whether it's on (what it's for stands beside it already). */
export function SwitchSkeleton() {
  return (
    <span className="sk-switch">
      <span className="sr-only">Loading…</span>
      <span className="switch-track" aria-hidden="true" />
    </span>
  );
}

/** Settings, "Delete account": what it asks for depends on whether you own a team. */
export function DeleteSkeleton() {
  return (
    <Skeleton label="Loading…" className="settings-form">
      <div className="field">
        <span className="label">
          <Bar w={11} />
        </span>
        <div className="settings-inline">
          <span className="input" />
          <span className="btn btn-ghost">
            <Bar w={9} />
          </span>
        </div>
      </div>
    </Skeleton>
  );
}

/** An invite: the team it's for, and the ways to join it (someone who isn't logged in has more of them). */
export function JoinSkeleton({ loggedIn }: { loggedIn: boolean }) {
  return (
    <Skeleton label="Loading the invite…" className="join-form sk-join">
      <div className="join-hero">
        <span className="team-badge team-badge-lg" />
        <p className="muted">
          <Bar w={13} />
        </p>
        <h2>
          <Bar w={8} />
        </h2>
        <p className="join-meta">
          <Bar w={9} />
        </p>
      </div>
      {!loggedIn && (
        <>
          <span className="btn btn-block btn-google">
            <Bar w={8} />
          </span>
          <div className="join-auth-row">
            <span className="btn btn-ghost">
              <Bar w={4} />
            </span>
            <span className="btn btn-ghost">
              <Bar w={4} />
            </span>
          </div>
          <div className="auth-divider">
            <Bar w={8} />
          </div>
        </>
      )}
      <div className="field">
        <span className="label">
          <Bar w={5} />
        </span>
        <span className="input">
          <Bar w={7} />
        </span>
        <p className="field-hint">
          <Bar w={22} />
        </p>
      </div>
      <span className="btn btn-primary btn-block auth-submit">
        <Bar w={5} />
      </span>
      <p className="auth-hint">
        <Bar w={17} />
        <br />
        <Bar w={9} />
      </p>
    </Skeleton>
  );
}

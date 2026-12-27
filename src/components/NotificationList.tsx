import {
  AlarmClock, ArrowRight, ArrowRightLeft, Bell, CalendarClock, Check, CircleAlert, ClipboardList, Crown, MessageCircle,
  MessagesSquare, Pencil, Play, RotateCcw, Send, Trash2, TriangleAlert, Undo2, UserMinus, UserPlus, type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { slideAway } from '../hooks/useNotificationMotion';
import type { AppNotification } from '../types';
import { clockTime, dueWhen, startOfDay, timeAgo } from '../utils/dates';
import { GLIDE, reducedMotion } from '../utils/motion';
import { targetOf } from '../utils/notifications';
import Avatar from './Avatar';

/** What a notification's box shows. Only what it's about: who did it is the logo (the user, 27 Dec 2026). */
interface Face {
  /** The box's colour (`data-look` in styles.css). */
  look: 'chat' | 'task' | 'done' | 'soon' | 'late' | 'people';
  Icon: LucideIcon;
  /** "Chat", "New task", "Overdue". */
  kind: string;
  /** The message, the task's name, the person who joined. */
  says: string;
  /** Smaller, under it: the team, the date, how many. */
  more?: string;
  /** The logo of who did it is on the left, and their name comes out of it. Without: the icon, in a circle. */
  logo?: boolean;
}

const line = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const quoted = (body: string) => (body.startsWith('📎') ? body : `“${body}”`);
const messages = (n: number) => (n > 1 ? `${n} new messages` : 'New message');

function faceOf(n: AppNotification, waits: boolean): Face {
  const team = n.taskPersonal ? null : n.teamName;
  const due = n.remindFor ? dueWhen(n.remindFor) : '';
  const times = n.times > 1;
  const task = (kind: string, Icon: LucideIcon, more?: string | false, look: Face['look'] = 'task'): Face => ({
    look, Icon, kind, says: n.taskTitle ?? 'A task', more: line(team, more), logo: true,
  });
  const teams = (kind: string, Icon: LucideIcon, says: string, more?: string | null): Face => ({
    look: 'people', Icon, kind, says, more: more ?? undefined, logo: true,
  });
  switch (n.kind) {
    case 'task_given':
      return task('New task', ClipboardList, due && `due ${due}`);
    case 'task_taken':
      return task('Given to someone else', ArrowRightLeft);
    case 'task_deleted':
      return task('Deleted', Trash2);
    case 'task_started':
      return task('Started', Play);
    case 'task_submitted':
      return task(waits ? 'To check' : 'Handed in', Send);
    case 'task_unsubmitted':
      return task('Taken back', Undo2, 'to work on it more');
    case 'task_done':
      return task('Done', Check, '', 'done');
    case 'task_sent_back':
      return task('Sent back to you', Undo2, 'it needs more work', 'soon');
    case 'task_reopened':
      return task('Opened again', RotateCcw);
    case 'task_due_changed':
      return task(due ? 'New due date' : 'No due date any more', CalendarClock, due && `due ${due}`);
    case 'task_edited':
      return task('Changed', Pencil, times && `${n.times} changes`);
    case 'chat':
      return { look: 'chat', Icon: MessagesSquare, kind: 'Task chat', says: n.body ? quoted(n.body) : messages(n.times), more: line(n.taskTitle, times && n.body && messages(n.times)), logo: true };
    case 'dm':
      return { look: 'chat', Icon: MessageCircle, kind: 'Chat', says: n.body ? quoted(n.body) : messages(n.times), more: n.body && times ? messages(n.times) : undefined, logo: true };
    case 'due_soon':
      return { look: 'soon', Icon: AlarmClock, kind: 'Due soon', says: n.taskTitle ?? 'A task', more: line(capital(due), team) };
    case 'overdue': // (of a task you gave: with who does it)
      return { look: 'late', Icon: CircleAlert, kind: 'Overdue', says: n.taskTitle ?? 'A task', more: line(n.actorName, `${n.actorName ? 'it' : 'It'} was due ${due}`, team) };
    case 'reminder': // (a repeating one is one line that counts)
      return { look: 'soon', Icon: AlarmClock, kind: 'Reminder', says: n.taskTitle ?? 'A task', more: times ? `${n.times} times` : undefined };
    case 'member_joined':
      return { ...teams('New in the team', UserPlus, n.actorName ?? 'Someone', n.teamName), logo: false };
    case 'member_left':
      return { ...teams('Left the team', UserMinus, n.actorName ?? 'Someone', n.teamName), logo: false };
    case 'team_new_owner':
      return { ...teams('New owner', Crown, n.body ?? 'Someone else', n.teamName), logo: false };
    case 'removed':
      return teams('Removed', UserMinus, `You’re not in ${n.teamName ?? 'a team'} any more`);
    case 'team_handed_over':
      return teams('You own it now', Crown, n.teamName ?? 'A team', 'Handed over to you');
    case 'team_renamed':
      return teams('New name', Pencil, n.teamName ?? 'A team', n.body && `It was ${n.body}`);
    case 'team_deleted':
      return teams('Team deleted', Trash2, n.teamName ?? 'A team');
    case 'app_error': // only for whoever runs the app (the page and the browser are in the team's place)
      return { look: 'late', Icon: TriangleAlert, kind: 'The app broke for someone', says: n.body ?? '', more: line(times && `${n.times} times`, n.teamName) };
    default:
      return { look: 'task', Icon: Bell, kind: 'Something changed', says: n.taskTitle ?? n.teamName ?? '' };
  }
}

/** A click this soon after the mouse came to the right part of a box still opens it: Clear wasn't there to see yet. */
const CLEAR_READY_MS = 200;
/** Phones: pushed this far (of its width) to the left, or flicked this fast (px a ms), a box goes as the finger lets go. */
const FAR = 0.38;
const FLICK = 0.35;
/** Phones: how long a name stays out after a touch on the logo. */
const NAME_MS = 2200;
/** Phones: how many names come out as the list opens (as many as fit on a screen; the ones further down stay in). */
const WAVE = 14;

interface BoxProps {
  n: AppNotification;
  /** All of it in a sentence, for screen readers. */
  sentence: ReactNode;
  now: Date;
  isNew: boolean;
  /** A hand-in that waits for your check: gold; red (late) from the next day on. */
  waits: boolean;
  late: boolean;
  /** Its place in the list (phones: the names come out one after the other). */
  at: number;
  onOpen?: () => void;
  /** False: it can't be cleared now (no internet), so it stays. */
  onClear: (row: HTMLElement, to: 'left' | 'right', withMouse?: boolean) => boolean;
  /** One was cleared just now: a click before Clear is there again was meant for Clear, so it doesn't open this one. */
  justCleared: () => boolean;
}

/**
 * One notification: a box in its kind's colour (full of it while it's new, pale once you've seen it). On the left the
 * logo of who did it; point at the box and their name slides out of the logo (phones: when the list opens, and when
 * you touch the logo). Clear comes in on its right part while the mouse is there; on phones you push the box to the
 * left. All of this was picked by the user, 27 Dec 2026, from pictures and films.
 */
function NotificationBox({ n, sentence, now, isNew, waits, late, at, onOpen, onClear, justCleared }: BoxProps) {
  const row = useRef<HTMLLIElement>(null);
  const face = faceOf(n, waits);
  const { Icon } = face;
  const time = dayOf(n.createdAt, now) === 'Yesterday' ? clockTime(n.createdAt) : timeAgo(n.createdAt, now.getTime());

  const [wave] = useState(at < WAVE); // (not again when the ones above it go)
  // The name, after a touch on the logo.
  const [named, setNamed] = useState(false);
  useEffect(() => {
    if (!named) return;
    const back = setTimeout(() => setNamed(false), NAME_MS);
    return () => clearTimeout(back);
  }, [named]);

  // Pushing it to the left with a finger. Up and down still scrolls the list (touch-action in styles.css).
  // `data-push`: 'on' (Clear shows behind it), 'far' (it goes when the finger lets go).
  const push = useRef<{ x: number; y: number; dx: number; on: boolean; path: { x: number; t: number }[] } | null>(null);
  const pushedAt = useRef(0); // (the end of a push isn't a press on the box)
  const box = () => row.current!.querySelector<HTMLElement>('.notif-item')!;
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    push.current = { x: e.clientX, y: e.clientY, dx: 0, on: false, path: [] };
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = push.current;
    if (!p || !e.isPrimary) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dx > 0 || Math.abs(dy) > Math.abs(dx)) {
        push.current = null; // (scrolling, or to the right: nothing there)
        return;
      }
      p.on = true;
      p.x = e.clientX; // it starts to move from here, without a jump
      row.current!.dataset.push = 'on';
      return;
    }
    p.dx = Math.min(0, dx);
    p.path = [...p.path.filter((q) => e.timeStamp - q.t < 90), { x: e.clientX, t: e.timeStamp }];
    box().style.transform = `translateX(${p.dx}px)`;
    row.current!.dataset.push = -p.dx > row.current!.offsetWidth * FAR ? 'far' : 'on';
  };
  const onPointerEnd = (e: PointerEvent) => {
    const p = push.current;
    push.current = null;
    if (!p?.on) return;
    pushedAt.current = e.timeStamp;
    const first = p.path[0];
    const speed = first && e.timeStamp > first.t ? (e.clientX - first.x) / (e.timeStamp - first.t) : 0; // px a ms
    const goes = e.type === 'pointerup' && (-p.dx > row.current!.offsetWidth * FAR || (speed < -FLICK && p.dx < -36));
    if (goes && onClear(row.current!, 'left')) return;
    // Back to its place.
    const from = box().style.transform;
    box().style.transform = '';
    const done = () => delete row.current?.dataset.push;
    if (!from || reducedMotion()) done();
    else box().animate([{ transform: from }, { transform: 'none' }], { duration: 280, easing: GLIDE }).finished.then(done, done);
  };

  const cameAt = useRef(0);
  const kind = (
    <span className="notif-kind">
      {face.logo && <Icon size={13} strokeWidth={2.3} />}
      {face.kind}
    </span>
  );
  const inner = (
    <>
      <span className="sr-only">
        {isNew && 'New: '}
        {sentence}
      </span>
      {face.logo ? (
        <Avatar name={n.actorName ?? '?'} />
      ) : (
        <span className="notif-icon" aria-hidden="true">
          <Icon size={18} />
        </span>
      )}
      <span className="notif-text" aria-hidden="true">
        <span className="notif-top">
          <span className="notif-line">
            {face.logo ? (
              <span className="notif-who">
                <b>{n.actorName ?? 'Someone'}</b>
                {kind}
              </span>
            ) : (
              kind
            )}
          </span>
          <span className="notif-when">{time}</span>
        </span>
        <span className="notif-says">{face.says}</span>
        {face.more && <span className="notif-more">{face.more}</span>}
        {/* Only a look: the whole notification is the button (it goes to the task's card). */}
        {waits && (
          <span className="btn btn-primary btn-sm notif-check">
            Check it <ArrowRight size={14} />
          </span>
        )}
      </span>
    </>
  );
  const itemClass = `notif-item ${isNew ? 'new' : ''} ${waits ? 'waiting' : ''} ${late ? 'late' : ''}`;
  return (
    <li
      ref={row}
      className={`notif ${wave ? 'wave' : ''} ${named ? 'named' : ''} ${late ? 'late' : ''}`}
      data-id={n.id}
      data-look={face.look}
      style={{ '--at': Math.min(at, 8) } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (e.timeStamp - pushedAt.current < 400) e.stopPropagation();
        // Phones: a touch on the logo brings the name out again, instead of opening it.
        else if (face.logo && matchMedia('(hover: none)').matches && (e.target as Element).closest('.avatar')) {
          e.stopPropagation();
          setNamed(true);
        }
      }}
    >
      <span className="notif-behind" aria-hidden="true">
        <Trash2 size={20} />
        Clear
      </span>
      {onOpen ? (
        <button type="button" className={itemClass} onClick={onOpen}>
          {inner}
        </button>
      ) : (
        <div className={itemClass}>{inner}</div>
      )}
      <button
        type="button"
        className="notif-x"
        aria-label="Clear this notification"
        onPointerEnter={() => (cameAt.current = performance.now())}
        onClick={(e) => {
          const withMouse = e.detail > 0; // (0: the keyboard, or a screen reader)
          if (withMouse && performance.now() - cameAt.current < CLEAR_READY_MS) {
            if (!justCleared()) onOpen?.();
          } else onClear(row.current!, 'right', withMouse);
        }}
      >
        <span>
          <Trash2 size={19} />
          Clear
        </span>
      </button>
    </li>
  );
}

type Day = 'Today' | 'Yesterday' | 'Earlier';
function dayOf(iso: string, now: Date): Day {
  const at = new Date(iso);
  const day = startOfDay(now);
  if (at >= day) return 'Today';
  day.setDate(day.getDate() - 1);
  return at >= day ? 'Yesterday' : 'Earlier';
}

interface Props {
  shown: AppNotification[];
  now: Date;
  /** Still new to you: not read yet, or read by opening this list just now. */
  isNew: (n: AppNotification) => boolean;
  /** The hand-ins that stand out: they wait for your check. */
  standOut: ReadonlySet<string>;
  /** A notification in a sentence, with when and where: "Ann started Slides 5 min ago · Study group". */
  describe: (n: AppNotification, waits: boolean) => ReactNode;
  onPick: (n: AppNotification) => void;
  /** Called before one slides away: false says it can't be cleared now (no internet). `onClear` comes once it's gone. */
  startClear: () => boolean;
  onClear: (n: AppNotification) => void;
}

/** After a Clear with the mouse, the next box slides under it: no presses for a moment, so a double click clears one. */
const QUIET_MS = 600;
/** This many boxes are drawn first, and more as you scroll down: all 100 at once make a slow phone stutter as it opens. */
const FIRST = 20;
const MORE = 30;
/** Phones: whether this device has seen that a box can be pushed away. */
const SHOWN_KEY = 'tm.notifications.pushShown';

/** The notifications, by day. */
export default function NotificationList({ shown, now, isNew, standOut, describe, onPick, startClear, onClear }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const [quiet, setQuiet] = useState(false);
  const clearedAt = useRef(-Infinity);
  useEffect(() => {
    if (!quiet) return;
    const over = setTimeout(() => setQuiet(false), QUIET_MS);
    return () => clearTimeout(over);
  }, [quiet]);
  const clear = (n: AppNotification, row: HTMLElement, to: 'left' | 'right', withMouse = false) => {
    if (!startClear()) return false;
    if (withMouse) {
      clearedAt.current = performance.now();
      setQuiet(true);
    }
    slideAway(row, to, () => onClear(n));
    return true;
  };

  // Phones, the first time only: once the names are back in, the first box moves a little by itself and shows what's
  // behind it (nothing else says that you can push them).
  useEffect(() => {
    if (!matchMedia('(hover: none)').matches || reducedMotion() || localStorage.getItem(SHOWN_KEY)) return;
    const box = list.current;
    let moves: Animation | undefined;
    const stop = () => {
      clearTimeout(soon);
      moves?.cancel();
    };
    const soon = setTimeout(() => {
      const row = box?.querySelector<HTMLElement>('.notif');
      if (!row) return;
      localStorage.setItem(SHOWN_KEY, '1');
      row.dataset.push = 'on';
      const aside = { transform: 'translateX(-84px)' };
      moves = row.querySelector('.notif-item')!.animate([{ transform: 'none' }, { ...aside, offset: 0.3 }, { ...aside, offset: 0.7 }, { transform: 'none' }], { duration: 1300, easing: 'ease-in-out' });
      const done = () => delete row.dataset.push;
      moves.finished.then(done, done);
    }, 2700);
    box?.addEventListener('pointerdown', stop, { once: true }); // (you're doing something yourself)
    return () => {
      box?.removeEventListener('pointerdown', stop);
      stop();
    };
  }, []);

  const [drawn, setDrawn] = useState(FIRST);
  const end = useRef<HTMLDivElement>(null);
  const more = shown.length > drawn;
  useEffect(() => {
    if (!more) return;
    const root = end.current!.closest('.notif-body');
    const near = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && setDrawn((n) => n + MORE), { root, rootMargin: '600px' });
    near.observe(end.current!);
    return () => near.disconnect();
  }, [more, drawn]);

  const days: { day: Day; items: AppNotification[] }[] = [];
  for (const n of shown.slice(0, drawn)) {
    const day = dayOf(n.createdAt, now);
    if (days.at(-1)?.day === day) days.at(-1)!.items.push(n);
    else days.push({ day, items: [n] });
  }
  let at = 0;
  return (
    <div ref={list} className={`notif-days ${quiet ? 'quiet' : ''}`} onClickCapture={(e) => quiet && e.detail && e.stopPropagation()}>
      {days.map(({ day, items }) => (
        <section key={day}>
          <h3 className="notif-day">{day}</h3>
          <ul className="notif-list">
            {items.map((n) => {
              const waits = standOut.has(n.id);
              return (
                <NotificationBox
                  key={n.id}
                  n={n}
                  sentence={describe(n, waits)}
                  now={now}
                  isNew={isNew(n)}
                  waits={waits}
                  late={waits && day !== 'Today'}
                  at={at++}
                  onOpen={targetOf(n) ? () => onPick(n) : undefined}
                  onClear={(row, to, withMouse) => clear(n, row, to, withMouse)}
                  justCleared={() => performance.now() - clearedAt.current < 1500}
                />
              );
            })}
          </ul>
        </section>
      ))}
      {more && <div ref={end} />}
    </div>
  );
}

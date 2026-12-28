import { useEffect, useRef, useState } from 'react';
import type { Mode } from '../components/ModeSwitch';
import { againOffered, isNewcomer, rememberTour, tourMemory } from '../services/tour';
import type { User } from '../types';
import { notesFor, type TourNote } from '../utils/tourNotes';

/** The tour that's on. (Which note he's at, only Tour.tsx knows: the page has nothing to draw again for each one.) */
export interface TourRun {
  notes: TourNote[];
  /** What he says first, before the first note. */
  hello: string;
  /** Where he comes from: the button that was pressed for him, or null: out of the logo. */
  from: { x: number; y: number } | null;
  /** It's over, and he's on his way home. `done`: all the notes were read. */
  leaving: 'done' | 'ended' | null;
}

interface Options {
  user: User;
  mode: Mode;
  /** The page with the buttons is there, and the phone's menu is closed: he can come. */
  ready: boolean;
  /** Which page it is: another one may have other buttons. */
  page: string;
  /** Personal: no tasks yet (null while they load). Someone who has some knows the way. */
  empty: boolean | null;
  /** A window that the tour's own buttons open is open (New task, Give a task, New team). */
  windowOpen: boolean;
  /** A new task is just landing on the page. */
  landing: boolean;
  now: Date;
}

/** How long the page has been still before he comes (ms): by himself, and when he was called. */
const BY_HIMSELF = 900;
const CALLED = 350;
/** Called, but his page doesn't come (no internet): forgotten after this. */
const FORGET = 10_000;
/** Anything else that's open over the page. */
const OPEN = '.modal-overlay, .notif-panel, .reminder-popover, .filter-menu, .add-all';

/**
 * When the tour comes (asked by the user 27 Dec 2026, picked from pictures the day after): by itself for new people, the
 * first time they open Personal and the first time they open Team, and whenever someone presses "Take the tour again".
 * What it looks like is in components/Tour.tsx, what Tasky says in utils/tourNotes.ts.
 */
export function useTour({ user, mode, ready, page, empty, windowOpen, landing, now }: Options) {
  const [run, setRun] = useState<TourRun | null>(null);
  // "Take the tour again" was pressed: it begins once its page is there.
  const [called, setCalled] = useState<TourRun['from']>(null);
  // With no tasks when the app opened: still new here, also if they add one before he comes.
  const [startedEmpty, setStartedEmpty] = useState<boolean | null>(empty);
  if (startedEmpty === null && empty !== null) setStartedEmpty(empty);

  const firstName = user.name.split(' ')[0];
  const name = !user.name || user.name === 'Guest' ? '' : ` ${firstName}`;
  const memory = tourMemory(user.id);
  /** These notes won't come by themselves again. */
  const remember = (ids: string[], since?: number) => {
    const before = tourMemory(user.id);
    rememberTour(user.id, { seen: [...new Set([...before.seen, ...ids])], since: since ?? before.since });
  };

  /** false: something is open over the page. */
  const begin = useRef<() => boolean>(() => true);
  useEffect(() => {
    begin.current = () => {
      if (document.querySelector(OPEN)) return false;
      const again = called !== null;
      const notes = notesFor(mode, memory.seen, again);
      // (By itself, Personal's begins at "New task", which is only on All tasks.)
      if (!notes.length || (!again && mode === 'personal' && notes[0].id !== 'add')) return true;
      const hello = again
        ? `**Here I am again${name && `,${name}`}!**`
        : mode === 'personal'
          ? `**Hi${name}, I’m Tasky!**`
          : memory.seen.includes('first-team')
            ? '**You’re in a team now!**'
            : '**This is Team!**';
      setCalled(null);
      if (!again) remember([], Date.now());
      setRun({ notes, hello, from: called, leaving: null });
      return true;
    };
  });

  const wanted = called !== null || (isNewcomer(user.createdAt, now.getTime()) && (mode === 'team' || startedEmpty === true));
  const waits = ready && !windowOpen && wanted && run === null;
  useEffect(() => {
    if (!waits) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // In a tab nobody is looking at, he waits until they come back to it.
    const come = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => begin.current() || come(), called ? CALLED : BY_HIMSELF);
    };
    come();
    document.addEventListener('visibilitychange', come);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', come);
    };
  }, [waits, called, page]);
  useEffect(() => {
    if (!called) return;
    const forget = setTimeout(() => setCalled(null), FORGET);
    return () => clearTimeout(forget);
  }, [called]);

  // The lit button was pressed, and its window opened: he waits until it's closed, and a new task was seen landing.
  const [waiting, setWaiting] = useState(false);
  const isOn = run !== null;
  useEffect(() => {
    if (windowOpen) return setWaiting(isOn);
    const free = setTimeout(() => setWaiting(false), landing ? 1700 : 150);
    return () => clearTimeout(free);
  }, [windowOpen, isOn]); // (`landing` as it is when the window closes)

  return {
    run,
    waiting: windowOpen || waiting,
    /** "Take the tour again" is in the left bar. */
    offered: againOffered(memory, now.getTime()),
    /** Calls him, from the button that was pressed. (The page he starts on has to be opened too.) */
    call: (button: Element) => {
      const box = button.getBoundingClientRect();
      setCalled({ x: box.left + Math.min(box.width / 2, 20), y: box.top + box.height / 2 });
    },
    /** He's at this note. */
    shown: (note: TourNote) => remember([note.id]),
    /** The end, or ended before it: then the notes that were left don't come by themselves either. */
    leave: (how: 'done' | 'ended') => {
      if (!run || run.leaving) return;
      remember(run.notes.map((n) => n.id));
      setRun({ ...run, leaving: how });
    },
    /** He's home. */
    gone: () => setRun(null),
  };
}

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

/**
 * The shapes come in after this long. Most things are there sooner, and then nobody sees them: on the screen for a blink
 * only, they flicker (the user saw that in the chats, 28 Dec 2026; it was 0.2 s until then).
 */
const COME_MS = 1000;
/** … and once they're there, they stay for at least this long. */
const STAY_MS = 500;

// Every box of shapes on the page (components/Skeletons.tsx) has a clock of its own: a chat you open waits its own second,
// also while the page behind it is still loading. Only what comes right after something else (your teams are there, and now
// a team's tasks load) goes on with that one's clock: for whoever looks at the page, it's one wait.
const waiting = new Set<{ since: number }>();
let last = { since: 0, until: -1000 }; // the one that ended last

/** There are shapes to be seen on the page, or there were until just now. */
export const shapesSeen = () => {
  const now = performance.now();
  return [...waiting].some((w) => now - w.since > COME_MS) || (now - last.until < 100 && last.until - last.since > COME_MS);
};

/** For the real thing: true if it takes the place of shapes. Then it doesn't come in from nothing (styles.css: `from-shape`, `at-once`). */
export const useFollows = (): boolean => useState(shapesSeen)[0];

/**
 * For a box of shapes: when they come in (`--sk-wait` in styles.css). If their second is over already, as they follow
 * others, that's at once: coming in once more, the page would blink. `going`: what they stand for is there now. `own`: the
 * next shapes will be for something else (another chat), so they wait their own second, unless you saw these. Gives back
 * when the wait began.
 */
export function useShapes(box: RefObject<HTMLElement | null>, going = false, own = false): RefObject<number> {
  const since = useRef(0);
  useLayoutEffect(() => {
    if (going) return;
    const now = performance.now();
    since.current = now - last.until < 100 ? last.since : now;
    const wait = { since: since.current };
    waiting.add(wait);
    box.current!.style.setProperty('--sk-wait', `${Math.round(wait.since + COME_MS - now)}ms`);
    return () => {
      waiting.delete(wait);
      const until = performance.now();
      if (!own || until - wait.since > COME_MS) last = { since: wait.since, until };
    };
  }, [box, going, own]);
  return since;
}

/**
 * What has loaded (null: it's still on its way). If its shapes have only just come in, they stay a moment longer (STAY_MS):
 * gone after a blink, they'd flicker. Everything on the page is there at the same moment then.
 */
export function useSteady<T>(loaded: T | null): T | null {
  const here = loaded !== null;
  const [was, setWas] = useState(here);
  const [stay, setStay] = useState(0);
  if (here !== was) {
    setWas(here);
    // (Several waits: the one that began last is in front, like a chat over its page.)
    const seen = waiting.size ? performance.now() - Math.max(...[...waiting].map((w) => w.since)) - COME_MS : 0;
    setStay(here && seen > 0 ? Math.max(0, STAY_MS - seen) : 0);
  }
  useEffect(() => {
    if (!stay) return;
    const over = setTimeout(() => setStay(0), stay);
    return () => clearTimeout(over);
  }, [stay]);
  return stay ? null : loaded;
}

/** For a small word instead of shapes, like "Updating…": true once `busy` has lasted for a second, and then for half a second at least. */
export function useSlow(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (busy === slow) return;
    const change = () => {
      since.current = performance.now();
      setSlow(busy);
    };
    const soon = setTimeout(change, busy ? COME_MS : Math.max(0, since.current + STAY_MS - performance.now()));
    return () => clearTimeout(soon);
  }, [busy, slow]);
  return slow;
}

// ─────────────────────────────────────── What Tasky waits for with you ────

/** Something that's on its way (components/TaskyWaits.tsx: if it takes long, he comes). */
export interface Wait {
  /** What he stands on, at its right end. */
  on: Element;
  /** What's coming, as he says it: "Your tasks are" (… on their way). */
  says: string;
  /** Several at once: the one in front goes first. 2: the messages of an opened chat, 1: the list of chats, 0: the page (it may lie under those). */
  rank: number;
  since: number;
}

let waits: Wait[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const listen = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** This is on its way, until the function it gives back is called. */
export function waitFor(wait: Wait): () => void {
  waits = [...waits, wait];
  tell();
  return () => {
    waits = waits.filter((w) => w !== wait);
    tell();
  };
}

export const useWait = (): Wait | null => useSyncExternalStore(listen, () => waits.reduce<Wait | null>((a, b) => (a && a.rank >= b.rank ? a : b), null));

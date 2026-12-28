import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

/** The shapes come in after this long (styles.css, `sk-in`): what loads faster never shows them. */
const COME_MS = 200;

// The shapes on the screen (components/Skeletons.tsx): how many, since when, and when the last ones went.
let many = 0;
let since = 0;
let until = 0;

/** There are shapes on the screen, or there were until just now. */
export const shapesSeen = () => performance.now() - since > COME_MS && (many > 0 || performance.now() - until < 100);

/** For the real thing: true if it takes the place of shapes. Then it doesn't come in from nothing (styles.css: `from-shape`, `at-once`). */
export const useFollows = (): boolean => useState(shapesSeen)[0];

/**
 * For shapes: true if they follow others. (Your teams are there, and now a team's tasks load.) Then they're there at once:
 * coming in once more, the page would blink.
 */
export function useShapes(): boolean {
  const [follow] = useState(shapesSeen);
  useLayoutEffect(() => {
    if (many++ === 0 && !follow) since = performance.now();
    return () => {
      if (--many === 0) until = performance.now();
    };
  }, [follow]);
  return follow;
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
let before = { since: 0, until: -1000 };
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const listen = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** This is on its way, until the function it gives back is called. */
export function waitFor(what: Omit<Wait, 'since'>): () => void {
  const now = performance.now();
  // Right after something else that was on its way (your teams are there, and now their tasks load): it's one wait.
  const wait = { ...what, since: now - before.until < 100 ? before.since : now };
  waits = [...waits, wait];
  tell();
  return () => {
    waits = waits.filter((w) => w !== wait);
    before = { since: wait.since, until: performance.now() };
    tell();
  };
}

export const useWait = (): Wait | null => useSyncExternalStore(listen, () => waits.reduce<Wait | null>((a, b) => (a && a.rank >= b.rank ? a : b), null));

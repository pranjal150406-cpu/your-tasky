import { read, write } from './storage';

/**
 * What this browser remembers about the tour for each person who logs in here: which notes they've seen, and since when.
 * Only here, not in the database: on another phone or computer the buttons are in other places, so there it may come once
 * more (as long as they have no tasks yet).
 */
export interface TourMemory {
  seen: string[];
  /** When it last came by itself (ms). null: it never has. */
  since: number | null;
}

const NOTHING: TourMemory = { seen: [], since: null };
/** Without a place to keep things (some private windows), it's remembered until the page is closed. */
let kept: Record<string, TourMemory> | null = null;
const everyone = () => (kept ??= read<Record<string, TourMemory>>('tour', {}));

export const tourMemory = (userId: string): TourMemory => ({ ...NOTHING, ...everyone()[userId] });

export function rememberTour(userId: string, memory: TourMemory): void {
  // The last few people who used this browser are enough.
  const others = Object.entries(everyone()).filter(([id]) => id !== userId);
  kept = Object.fromEntries([...others.slice(-4), [userId, memory]]);
  try {
    write('tour', kept);
  } catch {
    // no room, or storage is blocked
  }
}

const DAY = 24 * 60 * 60 * 1000;
/** "Take the tour again" is in the left bar for some days (asked by the user 28 Dec 2026). After that: in Settings. */
export const againOffered = (memory: TourMemory, now: number) => memory.since !== null && now - memory.since < 7 * DAY;
/** New here: the account is less than a month old. Everyone else knows the app, and finds the tour in Settings. */
export const isNewcomer = (createdAt: string, now: number) => now - Date.parse(createdAt) < 30 * DAY;

// How far you've looked at the files in each task's chat, kept in this browser: files the other person sent after it
// are new (a bigger button in the chat, until you open Files). Per account and per device.
import { read, write } from './storage';

/** `since`: when this browser started keeping track. Files from before aren't new. */
interface Seen {
  since: string;
  chats: Record<string, string>;
}

const keyOf = (userId: string) => `filesSeen.${userId}`;
/** Plenty: the chats looked at longest ago are forgotten first (their files then count from `since`). */
const KEEP = 300;

function save(userId: string, seen: Seen) {
  try {
    write(keyOf(userId), seen);
  } catch {
    // The browser's storage is full or off: the files are new again next time.
  }
}

/** Files newer than this are new to you. */
export function loadFilesSeen(userId: string, chat: string): string {
  let seen = read<Seen | null>(keyOf(userId), null);
  if (!seen?.since) save(userId, (seen = { since: new Date().toISOString(), chats: {} }));
  return seen.chats[chat] ?? seen.since;
}

/** You've looked at the files up to `at` (when the newest one came). Read fresh: another tab may have saved meanwhile. */
export function saveFilesSeen(userId: string, chat: string, at: string): void {
  const seen = read<Seen | null>(keyOf(userId), null) ?? { since: at, chats: {} };
  const chats = Object.entries({ ...seen.chats, [chat]: at }).sort((a, b) => b[1].localeCompare(a[1])).slice(0, KEEP);
  save(userId, { ...seen, chats: Object.fromEntries(chats) });
}

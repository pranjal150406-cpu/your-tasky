// What you were typing in each chat, kept in this browser, so a refresh (or closing the app) doesn't lose it
// (Chats page review #4). Per account; gone when you send it, when you log out, and after 30 days.
import { read, remove, write } from './storage';

type Drafts = Record<string, { text: string; at: number }>;

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const keyOf = (userId: string) => `drafts.${userId}`;

export const loadDraft = (userId: string, chat: string): string => read<Drafts>(keyOf(userId), {})[chat]?.text ?? '';

/** Keeps it ('' forgets it). Read fresh each time: another tab may have saved one meanwhile. */
export function saveDraft(userId: string, chat: string, text: string): void {
  const all = read<Drafts>(keyOf(userId), {});
  if (text === (all[chat]?.text ?? '')) return;
  const now = Date.now();
  const rest = Object.fromEntries(Object.entries(all).filter(([k, d]) => k !== chat && now - d.at < KEEP_MS));
  if (text) rest[chat] = { text, at: now };
  try {
    if (Object.keys(rest).length) write(keyOf(userId), rest);
    else remove(keyOf(userId));
  } catch {
    // The browser's storage is full or off: it's still in the box, only a refresh would lose it.
  }
}

/** Logging out: the next person at this computer shouldn't find them. */
export const forgetDrafts = (userId: string): void => remove(keyOf(userId));

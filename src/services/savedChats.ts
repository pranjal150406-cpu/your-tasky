// Your chats on this device, so they're there without internet too, also after a refresh (asked by the user 28 Dec 2026:
// with the network off, the chats were gone). Your teams, the lists of chats, and the newest messages of the chats that
// openedChats.ts keeps. Like the copy of your tasks (savedTasks.ts), all of it goes once nobody is logged in here
// (AuthContext): the next person at this computer shouldn't find them.
import type { ChatLine, DmChat, Team, TeamTask } from '../types';
import type { Messages } from '../utils/chat';
import { read, remove, whenFull, writeIfRoom } from './storage';
import { supabase } from './supabase';

/** The lists: your teams, the tasks given in them (each has a chat), and your personal chats. */
export interface SavedLists {
  teams: Team[];
  tasks: TeamTask[];
  dms: DmChat[];
}

const LIST = 'savedList.';
const CHAT = 'savedChat.';
/**
 * How much there can be, in characters: a browser gives a site room for some 2.5 to 5 million, the tasks take up to one of
 * them, and the login needs some too. Of a very long chat fewer messages are kept, and when there are too many chats, the
 * ones that were kept the longest ago go.
 */
const LIST_LENGTH = 200_000;
const CHAT_LENGTH = 60_000;
const CHATS_LENGTH = 800_000;
const CHATS_MOST = 30;
/** Written this long after the last change: a burst of messages is one. (And before the page goes.) */
const LATER_MS = 500;

const listKey = (userId: string, which: keyof SavedLists) => `${LIST}${userId}.${which}`;
const chatKey = (userId: string, chat: string) => `${CHAT}${userId}.${chat}`;

export interface SavedChat<M extends ChatLine = ChatLine> extends Messages<M> {
  /** When it was as the server has it (ms). First, so it can be read without the rest: see chatsHere. */
  at: number;
}

// ─────────────────────────────────────────────────────── on this device ────

const keysOf = (start: string): string[] => {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(`tm.${start}`));
  } catch {
    return []; // storage is off
  }
};

/** The kept chats, the one that was kept the longest ago first. */
function chatsHere(): { key: string; at: number; length: number }[] {
  return keysOf(CHAT)
    .map((key) => {
      const text = localStorage.getItem(key) ?? '';
      return { key, at: Number(/^\{"at":(\d+)/.exec(text.slice(0, 30))?.[1] ?? 0), length: text.length };
    })
    .sort((a, b) => a.at - b.at);
}

/** Whatever has to be written while there's no room left: a chat goes for it. */
whenFull((key) => {
  const [oldest] = chatsHere().filter((chat) => chat.key !== key);
  if (oldest) localStorage.removeItem(oldest.key);
  return Boolean(oldest);
});

const later = new Map<string, () => unknown>();
let timer: ReturnType<typeof setTimeout> | undefined;

function writeNow(): void {
  clearTimeout(timer);
  timer = undefined;
  const all = [...later];
  later.clear();
  for (const [key, value] of all) writeIfRoom(key, value());
  if (!all.some(([key]) => key.startsWith(CHAT))) return;
  const chats = chatsHere();
  for (let length = chats.reduce((sum, chat) => sum + chat.length, 0); chats.length > CHATS_MOST || length > CHATS_LENGTH; ) {
    const { key, length: free } = chats.shift()!;
    localStorage.removeItem(key);
    length -= free;
  }
}

function writeSoon(key: string, value: () => unknown): void {
  if (!supabase) return;
  later.set(key, value);
  timer ??= setTimeout(writeNow, LATER_MS);
}

if (supabase) {
  window.addEventListener('pagehide', writeNow);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && writeNow());
}

/** As much of a list as there's room for: first the ones that are newest (`at`). In the same order as before. */
function fitting<T>(list: T[], room: number, at: (one: T) => string): T[] {
  if (JSON.stringify(list).length <= room) return list;
  const keep = new Set<T>();
  for (const one of [...list].sort((a, b) => at(b).localeCompare(at(a)))) {
    room -= JSON.stringify(one).length + 1;
    if (room < 0) break;
    keep.add(one);
  }
  return list.filter((one) => keep.has(one));
}

// ───────────────────────────────────────────────────────────── the lists ────

export function savedList<K extends keyof SavedLists>(userId: string, which: K): SavedLists[K] | null {
  const list = read<SavedLists[K] | null>(listKey(userId, which), null);
  return Array.isArray(list) ? list : null;
}

const newestIn = (one: Team | TeamTask | DmChat): string => ('chatLast' in one ? one.chatLast?.at : 'last' in one ? one.last?.at : null) ?? one.createdAt;

export function saveList<K extends keyof SavedLists>(userId: string, which: K, list: SavedLists[K]): void {
  writeSoon(listKey(userId, which), () => fitting<Team | TeamTask | DmChat>(list, LIST_LENGTH, newestIn));
}

// ───────────────────────────────────────────────────────────── the chats ────

/** `chat`: "task <id>" or "dm <id>". */
export function savedChat<M extends ChatLine>(userId: string, chat: string): SavedChat<M> | null {
  const key = chatKey(userId, chat);
  const saved = (later.get(key)?.() ?? read<SavedChat<M> | null>(key, null)) as SavedChat<M> | null;
  return saved && Array.isArray(saved.messages) ? { at: Number(saved.at) || 0, messages: saved.messages, more: Boolean(saved.more) } : null;
}

export function saveChat(userId: string, chat: string, { at, messages, more }: SavedChat): void {
  writeSoon(chatKey(userId, chat), (): SavedChat => {
    const newest = fitting(messages, CHAT_LENGTH, (m) => m.createdAt);
    return { at, more: more || newest.length < messages.length, messages: newest };
  });
}

export function dropSavedChat(userId: string, chat: string): void {
  const key = chatKey(userId, chat);
  later.delete(key);
  try {
    remove(key);
  } catch {
    // Storage is off: then nothing was kept either.
  }
}

/** Which chats of theirs are here ("task <id>" or "dm <id>"). */
export const savedChatsOf = (userId: string): string[] => keysOf(chatKey(userId, '')).map((key) => key.slice(`tm.${chatKey(userId, '')}`.length));

/** All of it goes: every account's, but this one's. */
export function forgetSavedChats(but?: string): void {
  const goes = (key: string) => !but || !(key.startsWith(`${LIST}${but}.`) || key.startsWith(`${CHAT}${but}.`));
  for (const key of [...later.keys()]) if (goes(key)) later.delete(key);
  for (const key of [...keysOf(LIST), ...keysOf(CHAT)]) if (goes(key.slice('tm.'.length))) localStorage.removeItem(key);
}

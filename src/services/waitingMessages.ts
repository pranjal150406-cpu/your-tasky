// Messages you wrote in a chat that the server doesn't have yet (asked by the user 28 Dec 2026: writing without internet).
// Every message is noted here, on this device, before it's sent. So none is lost: not when there's no internet, not when
// the chat is closed, and not when the app is. They go one after the other, in each chat in the order you wrote them, and
// with no internet they wait and go by themselves once there is some again.
//
// No message goes twice, though the server can't tell two sendings of the same one apart: when one was sent and no answer
// came, the chat's newest messages are loaded first, to see if it's there.
import type { ChatLine } from '../types';
import type { Messages } from '../utils/chat';
import { dmService } from './dmChat';
import { answerOrOffline, hasInternet, mayStillSend, onInternetChange, UnreachableError } from './internet';
import { newId, read, remove, writeIfRoom } from './storage';
import { taskChatService } from './taskChat';

export type ChatKind = 'task' | 'dm';

export interface WaitingMessage {
  key: string;
  kind: ChatKind;
  /** Whose chat: the task's id, or the personal chat's. */
  chat: string;
  body: string;
  /** When you wrote it (ISO). */
  at: string;
  /** It had to wait: there was no internet, or no answer came. */
  held?: boolean;
  /** It was sent, but no answer came: the server may have it. */
  tried?: boolean;
  /** When the newest message before it was sent, by the server's clock ('': there was none; undefined: not known). */
  after?: string;
  /** The server said no, and why. It only goes again when you say so. */
  failed: string | null;
}

/** A message as the server has it. */
export interface SentMessage {
  id: string;
  body: string;
  createdAt: string;
}

const KEY = 'waitingMessages.';
/** No answer within this long counts as none. */
const ANSWER_MS = 20_000;
/** One that isn't there when it's looked for may still be on its way: once more after this. */
const LOOK_AGAIN_MS = 2_000;
/** There is internet, but no answer came: tried again after this long, and then longer each time. */
const AGAIN_MS = 2_000;
const AGAIN_MOST_MS = 30_000;
/** The database takes 30 messages a minute. */
const TOO_MANY = /in one minute/;
const TOO_MANY_MS = 15_000;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// ─────────────────────────────────────────────────────────────── the list ────

/** All of them, if this browser has no room for them (or its storage is off): then they wait as long as the app is open. */
let onlyHere: { userId: string; list: WaitingMessage[] } | null = null;
const listeners = new Set<() => void>();
const sentListeners = new Set<(m: WaitingMessage, saved: SentMessage) => void>();
/** The ids of those that arrived since the app was opened: with the same words written twice, each is only taken for one. */
const known = new Set<string>();

export function waitingMessages(userId: string): WaitingMessage[] {
  if (onlyHere?.userId === userId) return onlyHere.list;
  const list = read<WaitingMessage[] | null>(KEY + userId, null);
  return Array.isArray(list) ? list : [];
}

function save(userId: string, list: WaitingMessage[]): void {
  onlyHere = null;
  if (list.length) {
    if (!writeIfRoom(KEY + userId, list)) onlyHere = { userId, list };
  } else {
    try {
      remove(KEY + userId);
    } catch {
      // Storage is off: then there was nothing in it either.
    }
  }
  listeners.forEach((listener) => listener());
}

/** Calls back when the list changes: here (`false`), or in another tab (`true`). Returns how to stop. */
export function onWaitingMessages(userId: string, listener: (otherTab: boolean) => void): () => void {
  const here = () => listener(false);
  const there = (e: StorageEvent) => e.key === `tm.${KEY}${userId}` && listener(true);
  listeners.add(here);
  window.addEventListener('storage', there);
  return () => {
    listeners.delete(here);
    window.removeEventListener('storage', there);
  };
}

/** Calls back when the server has one, just before it leaves the list. Returns how to stop. */
export function onMessageSent(listener: (m: WaitingMessage, saved: SentMessage) => void): () => void {
  sentListeners.add(listener);
  return () => void sentListeners.delete(listener);
}

/** `after`: when the newest message in the chat was sent, if that's known (see WaitingMessage). */
export function writeMessage(userId: string, kind: ChatKind, chat: string, body: string, after?: string): void {
  const message: WaitingMessage = { key: newId(), kind, chat, body, at: new Date().toISOString(), held: !hasInternet(), after, failed: null };
  save(userId, [...waitingMessages(userId), message]);
  void sendMessages(userId);
}

/** False: it isn't in the list any more. */
function change(userId: string, key: string, to: Partial<WaitingMessage>): boolean {
  const list = waitingMessages(userId);
  if (!list.some((m) => m.key === key)) return false;
  save(userId, list.map((m) => (m.key === key ? { ...m, ...to } : m)));
  return true;
}

/** "Try again", for one the server didn't take. */
export function sendAgain(userId: string, key: string): void {
  change(userId, key, { failed: null });
  void sendMessages(userId);
}

export function dropMessage(userId: string, key: string): void {
  save(userId, waitingMessages(userId).filter((m) => m.key !== key));
}

/** The server has it: the open chat shows it as sent, and it leaves the list (unless another tab was quicker). */
function arrived(userId: string, message: WaitingMessage, saved: SentMessage): void {
  if (known.has(saved.id)) return; // (it was heard live before the answer came)
  known.add(saved.id);
  sentListeners.forEach((listener) => listener(message, saved));
  const list = waitingMessages(userId);
  if (!list.some((m) => m.key === message.key)) return;
  const next = (m: WaitingMessage) =>
    m.kind === message.kind && m.chat === message.chat && m.after !== undefined && m.after < saved.createdAt ? { ...m, after: saved.createdAt } : m;
  save(userId, list.filter((m) => m.key !== message.key).map(next));
}

/** A message of yours came in live: if it's one of these, the server has it (also when its answer never comes). */
export function heardMine(userId: string, kind: ChatKind, chat: string, saved: SentMessage): void {
  if (known.has(saved.id)) return;
  const it = waitingMessages(userId).find((m) => m.kind === kind && m.chat === chat && m.tried && !m.failed && m.body === saved.body.trim());
  if (it) arrived(userId, it, saved);
}

/** Nobody is logged in here any more (`but`: only this account's stay). */
export function forgetWaitingMessages(but?: string): void {
  onlyHere = null;
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`tm.${KEY}`) && key !== `tm.${KEY}${but}`) localStorage.removeItem(key);
  } catch {
    // Storage is off: then nothing was kept either.
  }
}

// ─────────────────────────────────────────────────────────── to the server ────

interface ChatService {
  list: (chat: string, olderThan?: string) => Promise<Messages<ChatLine>>;
  send: (chat: string, body: string, signal: AbortSignal) => Promise<SentMessage>;
}
const serviceOf = (kind: ChatKind): ChatService => (kind === 'dm' ? dmService! : taskChatService!);

/** The answer, or an UnreachableError when there's no internet or it takes too long. */
async function answer<T>(asked: Promise<T>): Promise<T> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const never = new Promise<never>((_, reject) => {
    late = setTimeout(() => reject(new UnreachableError()), ANSWER_MS);
  });
  return Promise.race([answerOrOffline(asked), never]).finally(() => clearTimeout(late));
}

/** One that was sent before without an answer: is it there? */
async function find(userId: string, m: WaitingMessage): Promise<SentMessage | null> {
  let older: string | undefined;
  for (let pages = 0; pages < 5; pages++) {
    const { messages, more } = await answer(serviceOf(m.kind).list(m.chat, older));
    const it = messages.find((x) => x.senderId === userId && !known.has(x.id) && !x.file && !x.deleted && x.createdAt > m.after! && x.body.trim() === m.body);
    if (it) return it;
    if (!more || messages[0].createdAt <= m.after!) return null;
    older = messages[0].id;
  }
  return null;
}

/** Sends one. Null: you took it off the list meanwhile. */
async function sendOne(userId: string, m: WaitingMessage): Promise<SentMessage | null> {
  const service = serviceOf(m.kind);
  const after = m.after ?? (await answer(service.list(m.chat))).messages.at(-1)?.createdAt ?? '';
  if (!change(userId, m.key, { tried: true, after })) return null;
  const stop = new AbortController();
  try {
    return await answer(service.send(m.chat, m.body, stop.signal));
  } catch (err) {
    if (err instanceof UnreachableError) stop.abort(); // (it's looked for before it goes again: it mustn't arrive after that)
    throw err;
  }
}

/** Sends what waits in one chat. Gives back when to try again (ms), if some of it has to wait. */
async function sendChat(userId: string, kind: ChatKind, chat: string): Promise<number | null> {
  for (;;) {
    const m = waitingMessages(userId).find((w) => w.kind === kind && w.chat === chat && !w.failed);
    if (!m) return null;
    if (!(await mayStillSend(userId))) return hasInternet() ? nextTry : null;
    try {
      let saved = m.tried ? await find(userId, m) : null;
      if (!saved && m.tried) {
        await wait(LOOK_AGAIN_MS);
        saved = await find(userId, m);
      }
      saved ??= await sendOne(userId, m);
      if (saved) arrived(userId, m, saved);
      nextTry = AGAIN_MS;
    } catch (err) {
      if (err instanceof UnreachableError) {
        if (!change(userId, m.key, { held: true })) continue; // (it was heard live meanwhile, or taken back)
        return nextTry;
      }
      const why = err instanceof Error ? err.message : 'Something went wrong.';
      if (TOO_MANY.test(why)) {
        change(userId, m.key, { held: true, tried: false });
        return TOO_MANY_MS;
      }
      change(userId, m.key, { failed: why, tried: why.startsWith('Something went wrong') }); // (then it may be there after all)
    }
  }
}

let nextTry = AGAIN_MS;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The chats that are being sent to. `again`: something new came for it meanwhile. */
const busy = new Map<string, { done?: Promise<void>; again: boolean }>();

/** Sends what waits. Resolves once all that can go now has gone. */
export async function sendMessages(userId: string): Promise<void> {
  if (!hasInternet()) return;
  const chats = new Map(waitingMessages(userId).filter((m) => !m.failed).map((m) => [`${userId}.${m.kind} ${m.chat}`, m]));
  await Promise.all(
    [...chats].map(([name, { kind, chat }]) => {
      const now = busy.get(name);
      if (now) {
        now.again = true;
        return now.done;
      }
      const job: { done?: Promise<void>; again: boolean } = { again: false };
      const send = () => sendChat(userId, kind, chat);
      const run = async () => {
        // One tab at a time. (If the browser can't, or something breaks: later once more.)
        const later = await (navigator.locks ? navigator.locks.request(`tm.${KEY}${name}`, send) : send()).catch(() => AGAIN_MOST_MS);
        busy.delete(name);
        if (later !== null) {
          clearTimeout(timer);
          timer = setTimeout(() => void sendMessages(userId), later);
          nextTry = Math.min(nextTry * 2, AGAIN_MOST_MS);
        } else if (job.again) await sendMessages(userId);
      };
      busy.set(name, job);
      job.done = run();
      return job.done;
    }),
  );
}

/** Sends what waits: now, when there's internet again, when you come back to the app, and what another tab left. Returns how to stop. */
export function keepSending(userId: string): () => void {
  const go = () => void sendMessages(userId);
  const onVisible = () => document.visibilityState === 'visible' && go();
  const stops = [
    onInternetChange(() => {
      nextTry = AGAIN_MS;
      go();
    }),
    onWaitingMessages(userId, (otherTab) => otherTab && go()),
  ];
  document.addEventListener('visibilitychange', onVisible);
  go();
  return () => {
    stops.forEach((stop) => stop());
    document.removeEventListener('visibilitychange', onVisible);
    clearTimeout(timer);
  };
}

// Whether the app can reach its server. The browser's own answer (navigator.onLine) only says that there's a network, not
// that it leads anywhere (a café's Wi-Fi before you've pressed OK on its page, a phone in a lift), so this really asks.
// With no internet, Personal shows the tasks kept on this device (services/savedTasks.ts), and what you change waits there
// to be sent (services/waiting.ts). In Team the chats are there (services/savedChats.ts), and what you write waits too
// (services/waitingMessages.ts); its other pages show two islands (components/OfflineTeam.tsx). Asked by the user 27 and 28 Dec 2026.
import { loginIsFresh, savedLogin, supabase, supabaseUrl } from './supabase';

/** No answer within this long counts as none. */
const ANSWER_MS = 6_000;
/** Before the page changes, it asks once more after this: a phone going from Wi-Fi to mobile data is back by then. */
const GAP_MS = 3_000;
/** With no internet: how often it asks again (while the app is on the screen). */
const EVERY_MS = 5_000;
/** A request got no answer while there is internet: everything is loaded again, at most this often. */
const AGAIN_MS = 30_000;

/** With no cloud accounts everything is in this browser, so there's nothing to reach. */
let online = !supabase || navigator.onLine;
/** The server has answered since the app opened. */
let answered = false;
let checking: Promise<void> | null = null;
let next: ReturnType<typeof setTimeout> | undefined;
let again: ReturnType<typeof setTimeout> | undefined;
let lastAgain = 0;
const listeners = new Set<() => void>();

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export const hasInternet = (): boolean => online;

/** Calls back when it changes. Returns how to stop. (On the page: hooks/useInternet.ts.) */
export function onInternetChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * The login may have run out meanwhile. It's renewed first: without one, the database takes you for a stranger and
 * answers "no tasks". (After a try that failed, supabase-js waits a minute with the next: not when there's internet again.)
 */
async function loginWorks(): Promise<boolean> {
  if (!savedLogin() || loginIsFresh()) return true; // nobody is logged in here, or there's nothing to renew yet
  (supabase!.auth as unknown as { lastRefreshFailure: unknown }).lastRefreshFailure = null;
  const works = supabase!.auth.getSession().then(
    ({ data }) => Boolean(data.session) || !savedLogin(), // (gone: it was ended elsewhere, which is an answer too)
    () => false,
  );
  return Promise.race([works, wait(ANSWER_MS).then(() => false)]);
}

/** Asks the server. Any answer will do, also a "no": it's there. */
async function reachable(): Promise<boolean> {
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    await fetch(`${supabaseUrl}/auth/v1/health`, { mode: 'no-cors', cache: 'no-store', signal: stop.signal });
  } catch {
    return false;
  } finally {
    clearTimeout(late);
  }
  return loginWorks();
}

/** Everything on the page loads again, as when you come back to the tab: the hooks listen for that already. */
function loadAgain() {
  lastAgain = Date.now();
  document.dispatchEvent(new Event('visibilitychange'));
}

async function look() {
  let here = await reachable();
  if (!here && online && answered) {
    await wait(GAP_MS);
    here = await reachable();
  }
  if (here) answered = true;
  clearTimeout(next);
  if (!here) next = setTimeout(() => document.visibilityState === 'visible' && void checkInternet(), EVERY_MS);
  if (here === online) return;
  online = here;
  listeners.forEach((listener) => listener());
  if (online) loadAgain();
}

/** Has a look now (one at a time). Resolves once hasInternet() is right. */
export function checkInternet(): Promise<void> {
  if (!supabase) return Promise.resolve();
  checking ??= look().finally(() => {
    checking = null;
  });
  return checking;
}

if (supabase) {
  window.addEventListener('online', () => void checkInternet());
  window.addEventListener('offline', () => void checkInternet());
  document.addEventListener('visibilitychange', () => {
    if (!online && document.visibilityState === 'visible') void checkInternet();
  });
  void checkInternet();
}

/** Resolves when there's no internet, or after `ms`: for not waiting on an answer that won't come. */
export function noInternetOrAfter(ms: number): Promise<void> {
  return new Promise((done) => {
    const finish = () => {
      stop();
      clearTimeout(timer);
      done();
    };
    const stop = onInternetChange(() => !online && finish());
    const timer = setTimeout(finish, ms);
    if (!online) finish();
  });
}

/** What browsers say when a request got no answer: "Failed to fetch", "NetworkError…", and in Safari "Load failed". */
export const gotNoAnswer = (message: string): boolean => /fetch|load failed|network|internet connection|hostname/i.test(message);

/** A request got no answer (as opposed to: the server said no). */
export class UnreachableError extends Error {
  constructor() {
    super('Can’t reach the server. Check your internet connection and try again.');
    this.name = 'UnreachableError';
  }
}

/**
 * The answer, or an UnreachableError as soon as it's clear that there's no internet: a browser itself waits for minutes.
 * `slow`: after this long without an answer, it has a look.
 */
export function answerOrOffline<T>(answer: Promise<T>, slow = 4_000): Promise<T> {
  let stop = () => {};
  const timer = setTimeout(() => void checkInternet(), slow);
  const gone = new Promise<never>((_, reject) => {
    stop = onInternetChange(() => !online && reject(new UnreachableError()));
  });
  return Promise.race([answer, gone]).finally(() => {
    clearTimeout(timer);
    stop();
  });
}

/**
 * Still the same person's login, and one the server takes: may something that waited be sent? (Without it, the server would
 * answer as to a stranger.)
 */
export async function mayStillSend(userId: string): Promise<boolean> {
  if (!online || savedLogin()?.user.id !== userId) return false;
  if (loginIsFresh()) return true;
  return answerOrOffline(supabase!.auth.getSession()).then(({ data }) => Boolean(data.session), () => false);
}

/** What to say when something couldn't be loaded. With no internet that's nothing: the page says so itself. */
export async function whyNotLoaded(err: unknown, otherwise: string): Promise<string> {
  if (err instanceof UnreachableError) {
    await checkInternet();
    if (!online) return '';
  }
  return err instanceof Error ? err.message : otherwise;
}

/**
 * The error to throw for a request that got no answer. It also has a look whether there's internet at all: if there is,
 * it was only for a moment, and what failed is loaded again.
 */
export function unreachable(): UnreachableError {
  void checkInternet().then(() => {
    clearTimeout(again);
    if (online) again = setTimeout(loadAgain, Math.max(0, lastAgain + AGAIN_MS - Date.now()));
  });
  return new UnreachableError();
}

import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

/*
 * Online status (the green dot in Team mode), over Supabase Realtime "presence".
 *
 * Everyone has a private channel of their own, 'user:<their id>'. While you have the app open and on
 * screen, your app says "I'm here" in your channel; your teammates' apps listen in to show the dot.
 * Only you can speak in your channel, and only people in a team with you can listen (the rules are at
 * the end of supabase/schema.sql).
 *
 * Why one channel per person and not one per team: Supabase's free plan allows 5 "I'm here / gone"
 * messages per 30 seconds per connection, and saying it once in your own channel covers all your teams.
 *
 * Channels are shared and counted here, outside React, because Supabase hands back the *same* channel
 * object for the same name. Two parts of the page (or React's double start-up in development) must not
 * each open and close it on their own.
 */

/** After this long out of sight (another tab, minimised window, locked phone), you show as offline. */
export const AWAY_AFTER_MS = 2 * 60 * 1000;
/** A channel nobody needs stays open this long, so moving between pages doesn't close and reopen it. */
const KEEP_OPEN_MS = 5000;
/** If Supabase closes a channel from its side, open a fresh one after this long (doubling each time, up to a minute). */
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 60 * 1000;

interface Entry {
  /** null before it's opened, after Supabase refused it, or while waiting to open a fresh one. */
  channel: RealtimeChannel | null;
  /** How many parts of the page need this person's status. */
  users: number;
  /** The channel is joined right now. */
  joined: boolean;
  /** When it last joined (to tell a channel that was fine for a while from one that keeps getting closed). */
  joinedAt: number;
  /** Someone (any tab or device of this person) is there. */
  online: boolean;
  /** Fresh channels opened in a row after Supabase closed one. */
  retries: number;
  closeTimer?: ReturnType<typeof setTimeout>;
  retryTimer?: ReturnType<typeof setTimeout>;
}

const entries = new Map<string, Entry>(); // by person (user id)
const closing = new Map<string, Promise<unknown>>(); // channels on their way out, by person
const listeners = new Set<() => void>();
let onlineIds: ReadonlySet<string> = new Set();

let myId: string | null = null; // who this tab says is here
let saidHere = false; // the server has our "I'm here" right now
let awayTimer: ReturnType<typeof setTimeout> | undefined;
let warned = false;

/** Rebuilds the set of online people, and tells the page only if it changed. */
function publish() {
  const next = new Set([...entries].filter(([, e]) => e.online).map(([id]) => id));
  if (next.size === onlineIds.size && [...next].every((id) => onlineIds.has(id))) return;
  onlineIds = next;
  listeners.forEach((listener) => listener());
}

/** Supabase said no (the rules aren't there yet, or this person is no longer a teammate). */
function isRefusal(err?: Error) {
  return /unauthori[sz]ed|permission/i.test(err?.message ?? '');
}

function open(id: string) {
  const existing = entries.get(id);
  if (existing) {
    existing.users++;
    clearTimeout(existing.closeTimer);
    return;
  }
  const entry: Entry = { channel: null, users: 1, joined: false, joinedAt: 0, online: false, retries: 0 };
  entries.set(id, entry);
  // If an older channel with this name is still closing, wait for it: Supabase would hand it back.
  const start = () => entries.get(id) === entry && connect(id, entry);
  const pending = closing.get(id);
  if (pending) void pending.then(start, start);
  else start();
}

function connect(id: string, entry: Entry) {
  const channel = supabase!.channel(`user:${id}`, { config: { private: true, presence: { key: id } } });
  entry.channel = channel;
  channel
    .on('presence', { event: 'sync' }, () => {
      entry.online = Object.keys(channel.presenceState()).length > 0;
      publish();
    })
    .subscribe((status, err) => {
      if (entries.get(id) !== entry || entry.channel !== channel) return;
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        entry.joined = true;
        entry.joinedAt = Date.now();
        if (id === myId) {
          saidHere = false; // a fresh join (also after a reconnect) starts with nothing on the server
          sayHere();
        }
        return;
      }
      // Lost, refused or closed: we don't know any more, so no dot. A lost connection comes back on its own
      // (Supabase retries); the two cases below need us.
      entry.joined = false;
      entry.online = false;
      if (id === myId) saidHere = false;
      publish();
      if (status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR && isRefusal(err)) {
        // Retrying won't help until the database rules change, so stop (the next page load tries again).
        // (No message when it was refused after being closed: that's someone who is no longer a teammate.)
        if (!warned && entry.users > 0 && entry.retries === 0) {
          warned = true;
          console.warn(
            `Online status: Supabase Realtime refused a channel (${err?.message}). ` +
              'If the green dots never show, run supabase/schema.sql again in the Supabase SQL Editor.',
          );
        }
        entry.channel = null;
        void supabase!.removeChannel(channel);
      } else if (status === REALTIME_SUBSCRIBE_STATES.CLOSED) {
        // Supabase closed it from its side (our own closes never get here), for example because the login
        // ran out before it could be renewed. It won't come back by itself, so open a fresh one in a moment.
        // If the rules now say no (no longer teammates), that one is refused, above, and it stops there.
        entry.channel = null;
        if (Date.now() - entry.joinedAt > RETRY_MAX_MS) entry.retries = 0; // it had been fine for a while
        const wait = Math.min(RETRY_FIRST_MS * 2 ** entry.retries, RETRY_MAX_MS);
        entry.retries++;
        entry.retryTimer = setTimeout(() => {
          if (entries.get(id) === entry && !entry.channel) connect(id, entry);
        }, wait);
      }
    });
}

function close(id: string) {
  const entry = entries.get(id);
  if (!entry) return;
  entry.users = Math.max(0, entry.users - 1);
  if (entry.users > 0) return;
  clearTimeout(entry.closeTimer);
  entry.closeTimer = setTimeout(() => {
    if (entries.get(id) !== entry || entry.users > 0) return;
    entries.delete(id);
    clearTimeout(entry.retryTimer);
    publish();
    if (entry.channel) {
      const done: Promise<unknown> = supabase!.removeChannel(entry.channel).finally(() => {
        if (closing.get(id) === done) closing.delete(id);
      });
      closing.set(id, done);
    }
  }, KEEP_OPEN_MS);
}

/** "I'm here", once the channel is joined and the page is on screen. */
function sayHere() {
  const entry = myId ? entries.get(myId) : undefined;
  const channel = entry?.channel;
  if (!channel || !entry.joined || saidHere || document.visibilityState !== 'visible') return;
  saidHere = true;
  void channel.track({ online_at: new Date().toISOString() }).then(
    (result) => {
      if (result !== 'ok') saidHere = false; // try again next time the page comes on screen
    },
    () => {
      saidHere = false;
    },
  );
}

/** "I'm gone" (the page has been out of sight for a while, or you logged out). */
function sayAway() {
  const channel = myId ? entries.get(myId)?.channel : null;
  if (!channel || !saidHere) return;
  saidHere = false;
  void channel.untrack().catch(() => {});
}

function onVisibilityChange() {
  clearTimeout(awayTimer);
  if (document.visibilityState === 'visible') sayHere();
  else awayTimer = setTimeout(sayAway, AWAY_AFTER_MS);
}

/** Tells your teammates you're online while this page is open. Returns a function that stops it. */
export function announceOnline(userId: string): () => void {
  if (!supabase) return () => {};
  myId = userId;
  open(userId);
  document.addEventListener('visibilitychange', onVisibilityChange);
  sayHere(); // the channel may already be joined (it can be open for showing your own dot)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    clearTimeout(awayTimer);
    sayAway();
    if (myId === userId) myId = null;
    close(userId);
  };
}

/** Starts listening to these people's channels. Returns a function that stops it. */
export function watchOnline(userIds: string[]): () => void {
  if (!supabase) return () => {};
  const unique = [...new Set(userIds)];
  unique.forEach(open);
  return () => unique.forEach(close);
}

export function subscribeOnline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The people who are online right now, among everyone being watched. Same object until it changes. */
export function getOnlineIds(): ReadonlySet<string> {
  return onlineIds;
}

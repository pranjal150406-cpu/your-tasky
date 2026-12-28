// Team mode, for both kinds of chat (a task's chat and a personal chat): putting messages together, and chat extras
// (step 8): the reactions there are, how long a message can be changed, and reading what the database sends about them.
import type { ChatLine, Reaction } from '../types';

/** A chat's messages, as far as they're here, oldest first. `more`: there are older ones. */
export interface Messages<M extends ChatLine> {
  messages: M[];
  more: boolean;
}

/** Puts messages in time order (and drops repeats: a message can come back from the server and live). */
export function merge<M extends ChatLine>(a: M[], b: M[]): M[] {
  const byId = new Map<string, M>();
  for (const m of [...a, ...b]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
}

/** The same message, with nothing changed in it? (One read from the device again is another object.) */
const isSame = (a: ChatLine | undefined, b: ChatLine) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The newest messages, as the server has them (`page`), take the place of what's there now. `before`: what was there when
 * they were asked for. One that came in or changed since then stays as it is here: the answer is older. One that was there,
 * but isn't in the answer, was deleted. Older ones than the answer's stay only if it goes on from them: else some in
 * between are missing (more than a page came in), and nobody would see that. Nothing new: the same object, so the page
 * isn't drawn again.
 */
export function withNewest<M extends ChatLine>(now: Messages<M>, page: Messages<M>, before: M[]): Messages<M> {
  const had = new Map(before.map((m) => [m.id, m]));
  const got = new Set(page.messages.map((m) => m.id));
  const from = page.messages[0]?.createdAt ?? '';
  const goesOn = page.more && had.has(page.messages[0].id);
  const isOlder = (m: M) => !got.has(m.id) && m.createdAt <= from;
  const stay = now.messages.filter((m) => (isOlder(m) ? goesOn : got.has(m.id) ? !isSame(had.get(m.id), m) : !had.has(m.id)));
  const newest = page.messages.map((m) => {
    const was = had.get(m.id);
    return was && isSame(was, m) ? was : m;
  });
  const messages = merge(newest, stay);
  const more = stay.some(isOlder) ? now.more : page.more;
  const same = more === now.more && messages.length === now.messages.length && messages.every((m, i) => m === now.messages[i]);
  return same ? now : { messages, more };
}

/** How a message deleted for everyone shows: no text, no file, no reactions. */
export const asDeleted = <M extends ChatLine>(m: M): M => ({ ...m, body: '', file: null, deleted: true, reactions: [], editedAt: null });

/** Messages without these: gone (`justMe`: deleted just for you), or "This message was deleted" (for everyone). */
export const withoutThese = <M extends ChatLine>(list: M[], ids: string[], justMe: boolean): M[] =>
  justMe ? list.filter((m) => !ids.includes(m.id)) : list.map((m) => (ids.includes(m.id) ? asDeleted(m) : m));

/** True when `readerId` reading the chat means they've seen your message `m` (in a task's chat: the other one in its conversation). */
export type SeenBy<M extends ChatLine> = (m: M, readerId: string) => boolean;

/** Your messages, marked seen as far as each reader has read (`upTo`: their id, and until when). */
export function withSeen<M extends ChatLine>(list: M[], userId: string, upTo: ReadonlyMap<string, string>, seenBy: SeenBy<M>): M[] {
  const seen = (m: M) => [...upTo].some(([reader, at]) => m.createdAt <= at && seenBy(m, reader));
  let changed = false;
  const next = list.map((m) => {
    if (m.senderId !== userId || m.seen || m.deleted || !seen(m)) return m;
    changed = true;
    return { ...m, seen: true };
  });
  return changed ? next : list;
}

/** The reactions, in the order the bar shows them. The database takes only these (chat_reaction_ok() in schema.sql). */
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

/** What each reaction says, for its button's label. */
export const REACTION_NAMES: Record<string, string> = {
  '👍': 'Thumbs up',
  '❤️': 'Heart',
  '😂': 'Laughing',
  '😮': 'Surprised',
  '😢': 'Sad',
  '🙏': 'Thank you',
};

/** Your own messages can be changed for this long after sending them (the database allows half a minute more). */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;

/** The database hasn't got chat extras yet (schema.sql not run again since step 8). */
export const EXTRAS_MISSING =
  'Reactions and editing aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';

/** True when you can still change this message: yours, typed (not a file), not deleted, sent less than 15 minutes ago. */
export function canEditLine(m: ChatLine, userId: string, now = Date.now()): boolean {
  return m.senderId === userId && !m.deleted && !m.file && now - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS;
}

/** Reactions as the database sends them ([{ emoji, users: [{ id, name }] }], or null for none), checked. */
export function reactionsFrom(value: unknown): Reaction[] {
  if (!Array.isArray(value)) return [];
  const list: Reaction[] = [];
  for (const item of value) {
    const { emoji, users } = (item ?? {}) as { emoji?: unknown; users?: unknown };
    if (typeof emoji !== 'string' || !Array.isArray(users)) continue;
    const people = users
      .map((u) => (u ?? {}) as { id?: unknown; name?: unknown })
      .filter((u): u is { id: string; name?: unknown } => typeof u.id === 'string')
      .map((u) => ({ id: u.id, name: typeof u.name === 'string' ? u.name : 'Someone' }));
    if (people.length) list.push({ emoji, users: people });
  }
  return list;
}

/** True when you reacted with this emoji. */
export const reactedWith = (list: Reaction[] | undefined, emoji: string, userId: string) =>
  Boolean(list?.some((r) => r.emoji === emoji && r.users.some((u) => u.id === userId)));

/** The list with your reaction added or taken off: what shows straight away, before the database answers. */
export function withReaction(list: Reaction[], emoji: string, me: { id: string; name: string }, adding: boolean): Reaction[] {
  if (!adding) {
    return list
      .map((r) => (r.emoji === emoji ? { ...r, users: r.users.filter((u) => u.id !== me.id) } : r))
      .filter((r) => r.users.length > 0);
  }
  const at = list.findIndex((r) => r.emoji === emoji);
  if (at === -1) return [...list, { emoji, users: [me] }];
  if (list[at].users.some((u) => u.id === me.id)) return list;
  return list.map((r, i) => (i === at ? { ...r, users: [...r.users, me] } : r));
}

/** Who reacted, for its button: "You", "Mamba", "You and Mamba", "You, Ann and Bo". */
export function reactorsText(r: Reaction, userId: string): string {
  const names = [...r.users.filter((u) => u.id === userId).map(() => 'You'), ...r.users.filter((u) => u.id !== userId).map((u) => u.name)];
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What the database says live about a chat (the 'chat_seen', 'chat_typing', 'chat_reaction', 'chat_edited' events). */
export type ChatEvent = { kind: 'task' | 'dm'; chatId: string } & (
  | { type: 'seen'; reader: string; upTo: string }
  | { type: 'typing'; userId: string; typing: boolean }
  | { type: 'reaction'; id: string; reactions: Reaction[] }
  | { type: 'edited'; id: string; body: string; editedAt: string | null }
);

/** Messages after one of them got a reaction or a new text (from the live news). */
export function withChange<M extends ChatLine>(list: M[], e: ChatEvent): M[] {
  if (e.type !== 'reaction' && e.type !== 'edited') return list;
  const change = e.type === 'reaction' ? () => ({ reactions: e.reactions }) : (m: M) => ({ body: e.body, editedAt: e.editedAt ?? m.editedAt });
  return list.map((m) => (m.id === e.id && !m.deleted ? { ...m, ...change(m) } : m));
}

const isoOrNull = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/** One of those events read (`chatId`: the task's id in a task's chat, else the personal chat's), or null if it doesn't look like one. */
export function chatEventFrom(event: string, payload: Record<string, unknown>): ChatEvent | null {
  const where =
    typeof payload.task_id === 'string'
      ? { kind: 'task' as const, chatId: payload.task_id }
      : typeof payload.chat_id === 'string'
        ? { kind: 'dm' as const, chatId: payload.chat_id }
        : null;
  if (!where) return null;
  if (event === 'chat_seen') {
    const upTo = isoOrNull(payload.up_to);
    return typeof payload.reader === 'string' && upTo ? { ...where, type: 'seen', reader: payload.reader, upTo } : null;
  }
  if (event === 'chat_typing') {
    return typeof payload.user_id === 'string' ? { ...where, type: 'typing', userId: payload.user_id, typing: payload.typing !== false } : null;
  }
  if (event === 'chat_reaction') {
    return typeof payload.id === 'string' ? { ...where, type: 'reaction', id: payload.id, reactions: reactionsFrom(payload.reactions) } : null;
  }
  if (event === 'chat_edited') {
    return typeof payload.id === 'string' && typeof payload.body === 'string'
      ? { ...where, type: 'edited', id: payload.id, body: payload.body, editedAt: isoOrNull(payload.edited_at) }
      : null;
  }
  return null;
}

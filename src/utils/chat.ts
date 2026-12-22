// Team mode, chat extras (step 8): the reactions there are, how long a message can be changed, and reading what the
// database sends about them. Used by both kinds of chat (a task's chat and a personal chat).
import type { ChatLine, Reaction } from '../types';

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

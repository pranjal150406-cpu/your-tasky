// The bell: your notifications (see "Notifications" in supabase/schema.sql). The database writes them when
// something happens (a task given to you, handed in, a new message…) and makes the due-date reminders when the
// list loads. These are just the calls; new ones are announced live through the channel in services/teamTasks.ts.
import type { AppNotification, NotificationGroup, NotificationKind } from '../types';
import { supabase } from './supabase';
import { fail as teamFail } from './teams';

type Client = NonNullable<typeof supabase>;

/** How many the bell loads (the newest; the database keeps up to 200). The filter picks from these. */
export const NOTIFICATIONS_PAGE = 100;

/** The database hasn't got the notifications part yet (schema.sql not run again since step 7). */
export class NotificationsMissingError extends Error {
  constructor() {
    super('Notifications aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
    this.name = 'NotificationsMissingError';
  }
}

interface NotificationRow {
  id: string;
  kind: NotificationKind;
  actor_id: string | null;
  actor_name: string | null;
  team_id: string | null;
  team_name: string | null;
  task_id: string | null;
  task_title: string | null;
  body: string | null;
  times: number;
  remind_for: string | null;
  created_at: string;
  read_at: string | null;
  task_open: boolean;
  task_personal: boolean;
  team_open: boolean;
  unread: number;
  /** Missing until schema.sql is run again for personal chats (step 6). */
  dm_chat_id?: string | null;
  dm_open?: boolean;
  /** Missing until schema.sql is run again for repeating reminders (and for daily ones). */
  repeat_every?: number | null;
  repeat_days?: number[] | null;
}

const iso = (t: string | null) => (t ? new Date(t).toISOString() : null);

function fromRow(r: NotificationRow): AppNotification {
  return {
    id: r.id,
    kind: r.kind,
    actorId: r.actor_id,
    actorName: r.actor_name,
    teamId: r.team_id,
    teamName: r.team_name,
    taskId: r.task_id,
    taskTitle: r.task_title,
    body: r.body,
    times: Number(r.times) || 1,
    remindFor: iso(r.remind_for),
    createdAt: new Date(r.created_at).toISOString(),
    read: Boolean(r.read_at),
    taskOpen: Boolean(r.task_open),
    taskPersonal: Boolean(r.task_personal),
    teamOpen: Boolean(r.team_open),
    dmChatId: r.dm_chat_id ?? null,
    dmOpen: Boolean(r.dm_open),
    repeatEvery: r.repeat_every ?? null,
    repeatDays: r.repeat_days ?? null,
  };
}

function fail(error: { message: string; code?: string }, client: Client): never {
  // The functions aren't there: schema.sql hasn't been run since notifications were added (Team mode step 7).
  if (error.code === 'PGRST202' || error.code === '42883') throw new NotificationsMissingError();
  return teamFail(error, client);
}

function cloudNotifications(client: Client) {
  return {
    /** Your newest notifications, newest first, and how many you haven't read (of all of them, not only these). */
    async list(): Promise<{ items: AppNotification[]; unread: number }> {
      const { data, error } = await client.rpc('my_notifications', { max_rows: NOTIFICATIONS_PAGE });
      if (error) fail(error, client);
      const rows = (data ?? []) as NotificationRow[];
      return { items: rows.map(fromRow), unread: rows.length ? Number(rows[0].unread) || 0 : 0 };
    },

    /** Marks these read (or all of yours, with no list). Your other open apps hear about it. */
    async markRead(ids?: string[]): Promise<void> {
      if (ids && !ids.length) return;
      const { error } = await client.rpc('read_notifications', { ids: ids ?? null });
      if (error) fail(error, client);
    },

    /**
     * Clears notifications off your list: these (`ids`), or all of these kinds (`kinds`; none: every kind) up to
     * `upTo` (the newest one you saw: one that came in meanwhile stays). Resolves to how many went.
     */
    async clear(what: { ids?: string[]; kinds?: string[] | null; upTo?: string | null }): Promise<number> {
      const { data, error } = await client.rpc('clear_notifications', {
        ids: what.ids ?? null,
        kinds: what.kinds ?? null,
        up_to: what.upTo ?? null,
      });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('Clearing notifications isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
        }
        fail(error, client);
      }
      return Number(data ?? 0);
    },

    /** The groups you switched off in Settings. */
    async switchedOff(): Promise<NotificationGroup[]> {
      const { data, error } = await client.rpc('notification_prefs');
      if (error) fail(error, client);
      return (data ?? []) as NotificationGroup[];
    },

    /** Saves the whole list of groups to switch off. Resolves to what was saved. */
    async setSwitchedOff(groups: NotificationGroup[]): Promise<NotificationGroup[]> {
      const { data, error } = await client.rpc('set_notification_prefs', { groups });
      if (error) fail(error, client);
      return (data ?? []) as NotificationGroup[];
    },
  };
}

export type NotificationService = ReturnType<typeof cloudNotifications>;

/** Notifications need cloud accounts, so with no Supabase keys this is null (and there's no bell). */
export const notificationService: NotificationService | null = supabase ? cloudNotifications(supabase) : null;

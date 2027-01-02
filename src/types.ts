export type Priority = 'low' | 'medium' | 'high';
/** 'submitted' is only for team tasks: the member has finished and the owner still has to check it. */
export type TaskStatus = 'todo' | 'in_progress' | 'submitted' | 'done';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** A guest: signed in with one click, no email or password yet. */
  isGuest: boolean;
  /** Logs in with an email and password (signed up that way). */
  hasPassword: boolean;
  /** Logs in with Google. */
  usesGoogle: boolean;
}

export interface Task {
  id: string;
  userId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  /** When work on the task is planned to begin (ISO string). */
  startDate: string | null;
  /** When the task should be finished (ISO string). */
  dueDate: string | null;
  /** It repeats: "every Saturday" (your own tasks only, and only with a due date). */
  repeat: Repeat | null;
  /** When the task was actually marked done (ISO string). */
  completedAt: string | null;
  /** When the task was given / added (ISO string). */
  createdAt: string;
  updatedAt: string;
}

/** The fields a user can edit on a task. */
export type TaskInput = Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'startDate' | 'dueDate' | 'repeat'>;

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';

/** When a task comes again: "every Saturday", "every 2 months on the 5th". */
export interface RepeatRule {
  unit: RepeatUnit;
  /** Every how many of them (1 to 365). */
  every: number;
  /** Weeks: on which days (1 Monday … 7 Sunday), in order. */
  days?: number[];
  /** Months and years: on which day of the month. A month without it: its last day (so 31 is always the last one). */
  day?: number;
}

/**
 * How a task repeats. It's one task all the time: ticked, it moves on to its next date, and a finished copy of it stays
 * (utils/repeat.ts). Saved with the task (see "Tasks that repeat" in supabase/schema.sql).
 */
export interface Repeat extends RepeatRule {
  /** The time zone whose clock and calendar count ("Asia/Kolkata"). */
  zone: string;
  /** How many times it was ticked. When this changes, the database moves the task's reminders along. */
  times: number;
  /** The day it was planned for ("2027-01-09"), while this one is on another day (you moved it). */
  on?: string;
  /** The dates of the one that was ticked last: it can go back to them. */
  last?: { start: string | null; due: string; on?: string };
}

/**
 * Team mode: a task a team owner gave to a member. `userId` is the owner (who gave it).
 * The owner edits everything; the member only moves it along: To do → In progress → Submitted.
 * Only the owner marks it Done (or sends it back).
 */
export interface TeamTask extends Task {
  teamId: string;
  teamName: string;
  ownerId: string;
  ownerName: string;
  /** Who does it. null if their account was deleted. */
  assigneeId: string | null;
  /** null when it can't be known (their account was deleted, or they left and share no team with you). */
  assigneeName: string | null;
  /** False once the person doing it has left the team (the owner can give it to someone else). */
  assigneeInTeam: boolean;
  /** When the member last handed it in. Kept once it's Done, so "submitted late" is still known. */
  submittedAt: string | null;
  /** Chat messages the person doing it can read (the owner may share them when giving the task to someone else). */
  chatCount: number;
  /** Chat messages you haven't read yet (the number on the card's chat button). */
  chatUnread: number;
  /** Files on the task that you can see (the 📎 number on its card). */
  fileCount: number;
  /** The member's files the person doing it can see (passed on with "…see the chat and files so far"). */
  fileShare: number;
  /**
   * The newest chat message you can read (the chat page's list shows it). null when there's none, and undefined
   * while the database is older than the chat page (schema.sql not run again yet).
   */
  chatLast?: ChatLast | null;
}

/** A task's newest chat message, in short. */
export interface ChatLast {
  at: string;
  /** The start of the text (a file's name for a file line; empty for a deleted one). */
  body: string;
  /** deleted: its sender deleted it for everyone. */
  kind: 'text' | 'file' | 'deleted';
  senderId: string | null;
  senderName: string;
}

/** A file in Supabase Storage that you can open: on a team task, or in a personal chat. */
export interface StoredFile {
  id: string;
  /** Where it is in the storage bucket. */
  path: string;
  name: string;
  mime: string;
  size: number;
  /** null once their account is deleted. */
  uploadedBy: string | null;
  uploaderName: string;
  addedAt: string;
  /** You may remove it. */
  canRemove: boolean;
}

/** Team mode: a file on a team task (only the people on the task can open it). */
export interface TaskFile extends StoredFile {
  taskId: string;
  /** The owner's file (it goes with the task), not a member's work. */
  fromOwner: boolean;
  /** A member's file: whose work it is. */
  memberId: string | null;
  /** The person doing the task now can see it (the owner's list marks the ones they can't). */
  memberSees: boolean;
}

/** Team mode: a file sent in a personal chat (only the two people in it can open it; only its sender removes it). */
export interface DmFile extends StoredFile {
  chatId: string;
}

/** The file a chat line is about ("Ann added report.pdf"). */
export interface ChatFile {
  /** null once the file was removed (then the line isn't shown). */
  id: string | null;
  path: string | null;
  name: string;
  mime: string | null;
  size: number | null;
}

/** A message in a chat: a task's chat or a personal one. */
export interface ChatLine {
  id: string;
  /** null once the sender's account is deleted. */
  senderId: string | null;
  senderName: string;
  body: string;
  createdAt: string;
  /** A file sent (then `body` is its name), not a typed message. */
  file: ChatFile | null;
  /** Its sender deleted it for everyone (no text or file any more: "This message was deleted"). */
  deleted?: boolean;
  /** Your own messages: the other person has read it (a blue ✓✓; otherwise ✓). Not known before schema.sql has chat extras. */
  seen?: boolean;
  /** When its sender changed it ("edited" shows by the time). */
  editedAt?: string | null;
  /** The emoji under it, each with who put it there. */
  reactions?: Reaction[];
}

/** Team mode: an emoji reaction under a chat message, and who reacted with it (in the order they did). */
export interface Reaction {
  emoji: string;
  users: { id: string; name: string }[];
}

/**
 * Team mode: a message in a task's chat. Each one belongs to the conversation between the owner and one
 * member (`memberId`): whoever was doing the task when it was written.
 */
export interface ChatMessage extends ChatLine {
  taskId: string;
  /** Whose conversation it's in: the member doing the task when it was written. */
  memberId: string;
  memberName: string;
  /** The person doing the task now can read it (the owner's window marks older conversations they can't). */
  memberSees: boolean;
}

/** Team mode: a message in a personal chat. */
export interface DmMessage extends ChatLine {
  chatId: string;
}

/**
 * Team mode: a personal chat between you and someone in a team with you (only the two of you can read it).
 * It stays when you're no longer in a team together, but read-only (`canWrite` false).
 */
export interface DmChat {
  id: string;
  /** The other person (null once their account is deleted: then `otherName` is "Someone"). */
  otherId: string | null;
  otherName: string;
  otherGone: boolean;
  /** You're in a team together, so you can write to them. */
  canWrite: boolean;
  /** The teams you share ("Book club, Study group"); null when none. */
  teams: string | null;
  /** The newest message (null: none yet). */
  last: ChatLast | null;
  /** Their messages you haven't read. */
  unread: number;
  fileCount: number;
  createdAt: string;
}

/** Someone you can start a personal chat with (in a team with you), and your chat with them if there is one. */
export interface DmPerson {
  id: string;
  name: string;
  teams: string;
  chatId: string | null;
}

/** Team mode: the owner made the team and gives the tasks; members joined with the invite link. */
export type TeamRole = 'owner' | 'member';

/** A team you're in. */
export interface Team {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  /** Your role in this team. */
  role: TeamRole;
  memberCount: number;
  createdAt: string;
}

export interface TeamMember {
  userId: string;
  /** The name they chose (never their email). */
  name: string;
  role: TeamRole;
  joinedAt: string;
}

/** The team's invite link (only its owner can see it). */
export interface TeamInvite {
  code: string;
  /** Switched off: nobody new can join with it. */
  enabled: boolean;
}

/** What an invite link's page shows before joining. Team details are null for a switched-off link. */
export interface InvitePreview {
  teamId: string | null;
  teamName: string | null;
  ownerName: string | null;
  memberCount: number;
  enabled: boolean;
  /** You're already in this team. */
  joined: boolean;
}

/** What a notification is about (see "Notifications" in supabase/schema.sql). */
export type NotificationKind =
  | 'task_given'
  | 'task_taken'
  | 'task_deleted'
  | 'task_started'
  | 'task_submitted'
  | 'task_unsubmitted'
  | 'task_done'
  | 'task_sent_back'
  | 'task_reopened'
  | 'task_due_changed'
  | 'task_edited'
  | 'chat'
  | 'dm'
  | 'due_soon'
  | 'overdue'
  | 'reminder'
  | 'member_joined'
  | 'member_left'
  | 'removed'
  | 'team_handed_over'
  | 'team_new_owner'
  | 'team_renamed'
  | 'team_deleted'
  | 'app_error';

/** One line in the bell's list. (Not called Notification: that's the browser's own pop-up notifications.) */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** Who did it (null for reminders, and once their account is deleted). */
  actorId: string | null;
  actorName: string | null;
  teamId: string | null;
  teamName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  /** The start of a chat message ("📎 name" for a file), a team's old name, or its new owner's name. */
  body: string | null;
  /** Chat: how many new messages; task_edited: how many changes; a repeating reminder: how often it went off. */
  times: number;
  /** The due date it's about (reminders, a new due date, a task given); for your own reminders: when it went off. */
  remindFor: string | null;
  createdAt: string;
  read: boolean;
  /** The app can open the task (it's still yours, or given to you, and you're in its team). */
  taskOpen: boolean;
  /** …and it's one of your own tasks (Personal mode). */
  taskPersonal: boolean;
  /** You're in the team it's about. */
  teamOpen: boolean;
  /** A personal chat's "new messages": the chat (null for every other kind). */
  dmChatId: string | null;
  /** …and you can open it. */
  dmOpen: boolean;
  /** A repeating reminder's line: how often it repeats, in minutes (null for every other one). */
  repeatEvery: number | null;
  /** …and a daily one's days (1 Monday … 7 Sunday). */
  repeatDays: number[] | null;
}

/** At a time on the clock, every day or on some days: "8:00 from Monday to Friday". */
export interface Daily {
  /** "08:00". */
  clock: string;
  /** 1 Monday … 7 Sunday: at least one, in order. */
  days: number[];
  /** The time zone it was set in ("Asia/Kolkata"): it's 8:00 there. */
  zone: string;
}

/** A reminder on one of your own tasks (Personal mode; see "Reminders" in supabase/schema.sql). */
export interface Reminder {
  id: string;
  taskId: string;
  /** A set time (ISO)… */
  at: string | null;
  /** …or this many minutes before the task is due (0: when it's due). */
  beforeDue: number | null;
  /** When it goes off (ISO; null: "before it's due" on a task with no due date, or a repeating one past its task's
   * due date). A repeating one: the next time, when the list was loaded (utils/reminders nextFire works it out). */
  firesAt: string | null;
  /** A repeating one: again every this many minutes after `at` (its first time)… */
  every: number | null;
  /** …or a daily one… */
  daily: Daily | null;
  /** …from the day its task starts (ISO; null: at once; daily ones only)… */
  from: string | null;
  /** …up to the task's due date (ISO; null: no due date, or a daily one on a task that repeats: that one goes on). */
  until: string | null;
  /** From when on it counts: when it was set, or the last one of a repeating task was due. */
  createdAt: string;
}

/** A new reminder: a set time, minutes before the due date, every so many minutes (the first time that long after
 * it's added), or at a time on the clock on some days. */
export type ReminderWhen = { at: string } | { beforeDue: number } | { every: number } | { daily: Daily };

/** A switch in Settings → Notifications (see notification_group() in supabase/schema.sql). */
export type NotificationGroup = 'given' | 'progress' | 'checked' | 'changes' | 'chat' | 'dm' | 'due_soon' | 'overdue' | 'people' | 'teams';

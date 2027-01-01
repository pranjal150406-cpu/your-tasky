const pad = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 24 * 60 * 60 * 1000;
const NEAR_DAYS = ['Yesterday', 'Today', 'Tomorrow'];

// The ways a day or a time is written. (The browser writes them in the person's own language.)
const TIME = { hour: 'numeric', minute: '2-digit' } as const;
const DAY = { month: 'short', day: 'numeric' } as const;
const DAY_YEAR = { ...DAY, year: 'numeric' } as const;
const WEEKDAY = { weekday: 'long' } as const;
const WEEKDAY_SHORT = { weekday: 'short' } as const;
const WEEKDAY_DAY = { weekday: 'short', month: 'short', day: 'numeric' } as const;
const WHOLE_DAY = { weekday: 'long', month: 'long', day: 'numeric' } as const;
const WHOLE_DAY_YEAR = { ...WHOLE_DAY, year: 'numeric' } as const;

const writers = new Map<Intl.DateTimeFormatOptions, Intl.DateTimeFormat>();
let writersFrom = 0;
/**
 * A date or a time in one of these ways. What writes it takes the browser longer to make than all the rest of a task's
 * card, so it's made once for all cards, not once for each (as toLocaleDateString does). After a minute it's made
 * again: by then the phone may be in another time zone.
 */
function written(d: Date, how: Intl.DateTimeFormatOptions): string {
  if (Number.isNaN(d.getTime())) return d.toLocaleDateString(); // ("Invalid Date", in the browser's own words)
  const now = Date.now();
  if (Math.abs(now - writersFrom) > 60_000) {
    writers.clear();
    writersFrom = now;
  }
  let writer = writers.get(how);
  if (!writer) {
    writer = new Intl.DateTimeFormat(undefined, how);
    writers.set(how, writer);
  }
  return writer.format(d);
}

export function startOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Whole days from today to a date: 0 is today, 1 tomorrow, -3 three days ago. */
export function daysAway(iso: string, now: Date = new Date()): number {
  // (rounded: a day with a clock change is 23 or 25 hours long)
  return Math.round((startOfDay(new Date(iso)).getTime() - startOfDay(now).getTime()) / DAY_MS);
}

/** Which day a date is on, counted from today: 'today', 'tomorrow', or null (any other day). */
export function dayFromToday(iso: string, now: Date = new Date()): 'today' | 'tomorrow' | null {
  const days = daysAway(iso, now);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : null;
}

/** ISO string -> value for <input type="datetime-local"> (local time). */
export function toInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value -> ISO string. */
export function fromInputValue(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  const days = daysAway(iso);
  if (days >= -1 && days <= 1) return NEAR_DAYS[days + 1];
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return written(d, sameYear ? DAY : DAY_YEAR);
}

/** "5:00 PM". */
export const clockTime = (iso: string): string => written(new Date(iso), TIME);

/** "5:00" and what stands after it ("PM") or, in some languages, before it ("下午"), to write that smaller. "17:00" has neither. */
export function clockParts(iso: string): { before: string; time: string; after: string } {
  const all = clockTime(iso);
  // (\p{Nd}: a digit in any script)
  const [, before, time, after] = /^(\P{Nd}*?)\s*(\p{Nd}.*\p{Nd})\s*(\P{Nd}*)$/u.exec(all) ?? [all, '', all, ''];
  return { before, time, after };
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)}, ${clockTime(iso)}`;
}

/** A date at a given local hour, `daysFromToday` days from now. */
export function atHour(daysFromToday: number, hour: number): Date {
  const d = startOfDay();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(hour);
  return d;
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** How long ago, for notifications: "Just now", "5 min ago", "3 h ago", "Yesterday", "Mon", "15 Dec". */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  const mins = Math.floor((now - d.getTime()) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const days = Math.round((startOfDay(new Date(now)).getTime() - startOfDay(d).getTime()) / DAY_MS);
  if (days <= 0 || mins < 6 * 60) return `${Math.floor(mins / 60)} h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return written(d, WEEKDAY_SHORT);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return written(d, sameYear ? DAY : DAY_YEAR);
}

/** A day inside a sentence: "today", "yesterday", but "Friday" and "Dec 26". */
export const inSentence = (day: string): string => (/^(Today|Tomorrow|Yesterday|Some)\b/.test(day) ? day[0].toLowerCase() + day.slice(1) : day);

/** A due date inside a sentence: "today, 5:00 pm", "tomorrow, 9:00 am", "26 Dec, 9:00 am". */
export const dueWhen = (iso: string): string => inSentence(formatDateTime(iso));

/** A moment that has been, inside a sentence: "5:42 pm" (today), "yesterday, 5:42 pm", "24 Dec, 5:42 pm". */
export const pastWhen = (ms: number): string => dueWhen(new Date(ms).toISOString()).replace(/^today, /, '');

/** When a task was finished: "today, 5:42 PM", "yesterday, 6:00 PM", "Dec 28". And shorter: "5:42 PM", "yesterday", "Dec 28". */
export function finishedWhen(iso: string, now: Date = new Date()): { long: string; short: string } {
  const days = daysAway(iso, now);
  if (days === 0) return { long: `today, ${clockTime(iso)}`, short: clockTime(iso) };
  if (days === -1) return { long: `yesterday, ${clockTime(iso)}`, short: 'yesterday' };
  const d = new Date(iso);
  // The year only where it needs saying: not for a day in December, a week ago.
  const year = days < -90 && d.getFullYear() !== now.getFullYear();
  const day = written(d, year ? DAY_YEAR : DAY);
  return { long: day, short: day };
}

/** The same, but while it's not long ago: "5 minutes ago", "2 hours ago". */
export function agoOrWhen(ms: number, now: number = Date.now()): string {
  const mins = Math.max(1, Math.floor((now - ms) / 60_000));
  const ago = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'} ago`;
  return mins < 60 ? ago(mins, 'minute') : mins < 6 * 60 ? ago(Math.floor(mins / 60), 'hour') : pastWhen(ms);
}

/** A day as a heading over its tasks: "Tomorrow", "Wednesday, December 30". */
export function dayHeading(iso: string, now: Date = new Date()): string {
  const days = daysAway(iso, now);
  if (days >= -1 && days <= 1) return NEAR_DAYS[days + 1];
  const d = new Date(iso);
  // The year only where it needs saying: not for a day in January, a week from now.
  const year = Math.abs(days) > 90 && d.getFullYear() !== now.getFullYear();
  return written(d, year ? WHOLE_DAY_YEAR : WHOLE_DAY);
}

/** The day on a big card, or beside the line: "Tomorrow", "Wednesday" (at most a week away), "Tue, Jan 12". */
export function dayShort(iso: string, now: Date = new Date()): string {
  const days = daysAway(iso, now);
  if (days >= -1 && days <= 1) return NEAR_DAYS[days + 1];
  const d = new Date(iso);
  if (Math.abs(days) < 7) return written(d, WEEKDAY);
  const sameYear = d.getFullYear() === now.getFullYear() || Math.abs(days) <= 90;
  return written(d, sameYear ? WEEKDAY_DAY : DAY_YEAR);
}

/** How long: "20 min", "1 h 40 min", "7 h" (from 3 hours on, whole hours). */
function hoursText(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  if (min < 60) return `${min} min`;
  if (min >= 180) return `${Math.round(min / 60)} h`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

/** Until a time later today: "in 1 h 40 min". */
export const timeLeft = (iso: string, now: Date): string => `in ${hoursText(new Date(iso).getTime() - now.getTime())}`;

/** How late a task is: "5 h" (it was due earlier today), "1 day", "3 days". */
export function lateBy(iso: string, now: Date): string {
  const days = -daysAway(iso, now);
  if (days < 1) return hoursText(now.getTime() - new Date(iso).getTime());
  return days === 1 ? '1 day' : `${days} days`;
}

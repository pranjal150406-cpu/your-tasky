const pad = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Which day a date is on, counted from today: 'today', 'tomorrow', or null (any other day). */
export function dayFromToday(iso: string, now: Date = new Date()): 'today' | 'tomorrow' | null {
  // Whole days between the two dates (rounded: a day with a clock change is 23 or 25 hours long).
  const days = Math.round((startOfDay(new Date(iso)).getTime() - startOfDay(now).getTime()) / DAY_MS);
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

function dayDiff(d: Date): number {
  return Math.round((startOfDay(d).getTime() - startOfDay().getTime()) / DAY_MS);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  const diff = dayDiff(d);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** "5:00 PM". */
export const clockTime = (iso: string): string => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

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
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** A due date inside a sentence: "today, 5:00 pm", "tomorrow, 9:00 am", "26 Dec, 9:00 am". */
export function dueWhen(iso: string): string {
  const s = formatDateTime(iso);
  return /^(Today|Tomorrow|Yesterday)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
}

/** A moment that has been, inside a sentence: "5:42 pm" (today), "yesterday, 5:42 pm", "24 Dec, 5:42 pm". */
export const pastWhen = (ms: number): string => dueWhen(new Date(ms).toISOString()).replace(/^today, /, '');

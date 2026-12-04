const pad = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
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

export function formatDateTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${formatDate(iso)}, ${time}`;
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

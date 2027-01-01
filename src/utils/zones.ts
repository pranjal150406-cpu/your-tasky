// What the clock shows in a time zone, for daily reminders: 8:00 stays 8:00 there, also when the clocks change, and for
// someone who's on a journey. (`local` below is what a clock shows, written as if it were UTC.)

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The time zone this device is in: "Asia/Kolkata". */
export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const clocks = new Map<string, Intl.DateTimeFormat>();
function clockOf(zone: string): Intl.DateTimeFormat {
  let clock = clocks.get(zone);
  if (!clock) {
    const parts = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' } as const;
    try {
      clock = new Intl.DateTimeFormat('en-US', { ...parts, timeZone: zone });
    } catch {
      clock = new Intl.DateTimeFormat('en-US', parts); // a zone this browser doesn't know: this device's own
    }
    clocks.set(zone, clock);
  }
  return clock;
}

/** How far the clock in `zone` is ahead of UTC at `t`, in ms. */
export function clockAhead(t: number, zone: string): number {
  const at: Record<string, number> = {};
  for (const { type, value } of clockOf(zone).formatToParts(t)) at[type] = Number(value);
  return Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second) - Math.floor(t / 1000) * 1000;
}

/**
 * When the clock in `zone` shows `local`. As the database does it: a time that comes twice (the clocks go back) is the
 * second one, and one that's skipped (they go forward) is as much later.
 */
export function fromClock(local: number, zone: string): number {
  const after = clockAhead(local + DAY_MS, zone);
  const t = local - after;
  return clockAhead(t, zone) === after ? t : local - clockAhead(local - DAY_MS, zone);
}

/** Which day of the week a clock's day is: 1 Monday … 7 Sunday. */
export const dayOfWeek = (local: number): number => new Date(local).getUTCDay() || 7;

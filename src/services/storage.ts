// Thin wrapper around localStorage. When we move to a real backend,
// only the services in this folder need to change — the UI stays the same.
const PREFIX = 'tm.';

export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Lets something less important go when there's no room left (services/savedChats.ts: a chat). False: there's nothing. */
let makeRoom = (_key: string): boolean => false;
export function whenFull(free: (key: string) => boolean): void {
  makeRoom = free;
}

/** Throws if there's no room for it, or the browser's storage is off. */
export function write<T>(key: string, value: T): void {
  const text = JSON.stringify(value);
  for (;;) {
    try {
      localStorage.setItem(PREFIX + key, text);
      return;
    } catch (err) {
      if (!makeRoom(PREFIX + key)) throw err;
    }
  }
}

/** False instead. */
export function writeIfRoom<T>(key: string, value: T): boolean {
  try {
    write(key, value);
    return true;
  } catch {
    return false;
  }
}

export function remove(key: string): void {
  localStorage.removeItem(PREFIX + key);
}

export const newId = (): string => crypto.randomUUID();

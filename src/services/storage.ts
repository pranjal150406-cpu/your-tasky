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

export function write<T>(key: string, value: T): void {
  localStorage.setItem(PREFIX + key, JSON.stringify(value));
}

export function remove(key: string): void {
  localStorage.removeItem(PREFIX + key);
}

export const newId = (): string => crypto.randomUUID();

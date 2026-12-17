// Remembers an invite link while someone who isn't logged in goes off to log in, sign up or use Google,
// so the app can bring them back to it afterwards (App.tsx). Kept in localStorage, not sessionStorage,
// because Google sends them back in the same tab but an email link can open in a new one.
// It's forgotten after a day, so an old, abandoned invite doesn't pop up weeks later.

const KEY = 'tm.pendingInvite';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PendingInvite {
  code: string;
  /** The team's name, for the "log in to join …" note on the log-in page. */
  teamName: string;
}

export function savePendingInvite(invite: PendingInvite): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...invite, savedAt: Date.now() }));
  } catch {
    // Storage blocked (e.g. some private windows): they can still open the link again after logging in.
  }
}

export function getPendingInvite(): PendingInvite | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingInvite> & { savedAt?: number };
    if (typeof value.code !== 'string' || !value.code || Date.now() - (value.savedAt ?? 0) > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return { code: value.code, teamName: typeof value.teamName === 'string' ? value.teamName : '' };
  } catch {
    return null;
  }
}

export function clearPendingInvite(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

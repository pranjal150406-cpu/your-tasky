import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authService, savedUser } from '../services/auth';
import { forgetDrafts } from '../services/drafts';
import { openedChatsOf } from '../services/openedChats';
import { dropDeviceHere, forgetDeviceOnLogOut } from '../services/push';
import { forgetSavedChats } from '../services/savedChats';
import { forgetSavedTasks } from '../services/savedTasks';
import { forgetWaiting } from '../services/waiting';
import { forgetWaitingMessages } from '../services/waitingMessages';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  /** The server hasn't said yet who's logged in. (On the app's own pages `user` is there already: see opensAtOnce.) */
  loading: boolean;
  /** True after the user opened a password-reset link, until they save a new password. */
  passwordRecovery: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  /** 'check_email' means the account was made but the user must click the link we emailed. */
  signUp: (name: string, email: string, password: string) => Promise<'signed_in' | 'check_email'>;
  signInWithGoogle: () => Promise<void>;
  /** One click, no email: opens the app with a guest account (named `name`, else "Guest"). */
  signInAsGuest: (name?: string) => Promise<void>;
  /** Guest → normal account (same tasks). 'check_email' = they must open the link we emailed first. */
  saveGuestAccount: (name: string, email: string, password: string) => Promise<'saved' | 'check_email'>;
  /** Changes the name shown in the app and to teammates. */
  updateName: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  /** Settings: checks the current password, then sets the new one. */
  changePassword: (current: string, next: string) => Promise<void>;
  /** Logs out on every phone and computer, this one too. */
  signOutEverywhere: () => Promise<void>;
  /** Deletes the account for good (refused while it owns a team), then logs out. */
  deleteAccount: () => Promise<void>;
}

// Who opened a password-reset link in this tab: kept through a refresh of /reset-password, dropped anywhere else (so
// it doesn't pull someone who left that page back to it) and once the tab is closed.
const RECOVERY_KEY = 'tm.passwordRecovery';

function savedRecovery(): string | null {
  try {
    if (window.location.pathname !== '/reset-password') sessionStorage.removeItem(RECOVERY_KEY);
    return sessionStorage.getItem(RECOVERY_KEY);
  } catch {
    return null; // storage blocked: a refresh needs a new link
  }
}

/**
 * The app's own pages open at once, with the login kept in this browser, and the server is asked meanwhile (asked by the
 * user 28 Dec 2026: on slow internet that took seconds). If it says that the login has ended, the log-in page comes. Not
 * with a login on its way in the address: that may be someone else's.
 */
function opensAtOnce(): boolean {
  const { pathname, search, hash } = window.location;
  return /^\/(settings|team(\/.*)?)?$/.test(pathname) && !/[?#&](code|access_token|token_hash)=/.test(search + hash);
}

const sameUser = (a: User | null, b: User | null) =>
  a?.id === b?.id && a?.name === b?.name && a?.email === b?.email && a?.isGuest === b?.isGuest && a?.hasPassword === b?.hasPassword && a?.usesGoogle === b?.usesGoogle;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => (opensAtOnce() ? savedUser() : null));
  const [loading, setLoading] = useState(true);
  const [recoveryFor, setRecoveryFor] = useState(savedRecovery); // that person's id
  const passwordRecovery = Boolean(user && recoveryFor === user.id);
  const keepRecovery = (id: string | null) => {
    setRecoveryFor(id);
    try {
      if (id) sessionStorage.setItem(RECOVERY_KEY, id);
      else sessionStorage.removeItem(RECOVERY_KEY);
    } catch {
      // storage blocked: it works until the page is refreshed
    }
  };

  useEffect(() => {
    // Keeps the same object when nothing changed, so token refreshes don't re-render the app.
    const itIs = (u: User | null) => setUser((prev) => (sameUser(prev, u) ? prev : u));
    authService.getCurrentUser().then((u) => {
      itIs(u);
      setLoading(false);
    });
    // Picks up logins from the email link and log-outs in other tabs.
    // Re-check when the user comes back to the tab, in case the account was deleted meanwhile.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void authService.getCurrentUser();
    };
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = authService.onChange((u, recovery) => {
      itIs(u);
      if (recovery && u) keepRecovery(u.id);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, []);

  // Nobody is logged in here (any more): the copies of the tasks and the chats that are on this device go, and so do changes
  // and messages that still waited to be sent. Here, and not with each way of logging out below, as it also happens from
  // another tab, or from another device.
  useEffect(() => {
    if (loading || user) return;
    forgetSavedTasks();
    forgetWaiting();
    forgetSavedChats();
    forgetWaitingMessages();
  }, [loading, user]);
  // The chats are theirs alone: someone else logged in here doesn't find them.
  const userId = user?.id ?? null;
  useEffect(() => {
    openedChatsOf(userId);
    if (!userId) return;
    forgetSavedChats(userId);
    forgetWaitingMessages(userId);
  }, [userId]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      passwordRecovery,
      signIn: async (email, password) => setUser(await authService.signIn(email, password)),
      signUp: async (name, email, password) => {
        const u = await authService.signUp(name, email, password);
        if (!u) return 'check_email';
        setUser(u);
        return 'signed_in';
      },
      signInWithGoogle: () => authService.signInWithGoogle(),
      signInAsGuest: async (name) => setUser(await authService.signInAsGuest(name)),
      saveGuestAccount: async (name, email, password) => {
        const result = await authService.saveGuestAccount(name, email, password);
        if (result === 'saved') setUser(await authService.getCurrentUser());
        return result;
      },
      updateName: async (name) => setUser(await authService.updateName(name)),
      // Logging out also stops this device's pop-ups for the account (everywhere: every device's).
      signOut: async () => {
        await forgetDeviceOnLogOut();
        await authService.signOut();
        if (user) forgetDrafts(user.id);
        setUser(null);
      },
      sendPasswordReset: (email) => authService.sendPasswordReset(email),
      updatePassword: async (password) => {
        await authService.updatePassword(password);
        keepRecovery(null);
      },
      changePassword: (current, next) => authService.changePassword(current, next),
      signOutEverywhere: async () => {
        // The others first: with no connection it stops here, with nothing changed. Turning the pop-ups off (which only
        // works while logged in) came first before, so they went off while you stayed logged in (Settings review #3).
        await authService.signOutOthers();
        await forgetDeviceOnLogOut(true);
        await authService.signOutEverywhere();
        if (user) forgetDrafts(user.id);
        setUser(null);
      },
      deleteAccount: async () => {
        await authService.deleteAccount();
        if (user) forgetDrafts(user.id);
        await dropDeviceHere(); // the database forgot its devices with the account
        setUser(null);
      },
    }),
    [user, loading, passwordRecovery],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

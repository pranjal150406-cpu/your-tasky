// Authentication. Two versions behind one interface:
// - cloud: real accounts with Supabase (used when the keys are set in .env.local)
// - local: accounts saved in this browser only (not real security; the fallback)
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { NAME_MAX } from '../constants';
import type { User } from '../types';
import { askGoogle, canAskGoogle, googleAnswer } from './google';
import { gotNoAnswer, hasInternet, noInternetOrAfter } from './internet';
import { dropDeviceHere } from './push';
import { newId, read, remove, write } from './storage';
import { dropSavedLogin, savedLogin, setRedirectError, supabase } from './supabase';

export type AuthErrorCode = 'no_account' | 'wrong_password' | 'email_taken' | 'email_not_confirmed' | 'logged_out';

export class AuthError extends Error {
  constructor(
    message: string,
    public code: AuthErrorCode | null = null,
  ) {
    super(message);
  }
}

interface AuthService {
  /** Resolves to the new user, or null when they must confirm their email first. */
  signUp(name: string, email: string, password: string): Promise<User | null>;
  signIn(email: string, password: string): Promise<User>;
  /** Leaves the app for Google's sign-in page, which brings the user back (services/google.ts). */
  signInWithGoogle(): Promise<void>;
  /**
   * Lets someone in with one click: a guest account with no email or password.
   * `name` (from an invite page) is what their teammates will see; without one they're "Guest".
   */
  signInAsGuest(name?: string): Promise<User>;
  /**
   * Turns the logged-in guest into a normal account, keeping all their tasks.
   * 'check_email' means Supabase first wants them to open a link it emailed.
   */
  saveGuestAccount(name: string, email: string, password: string): Promise<'saved' | 'check_email'>;
  /** Changes the name shown in the app and to teammates. Resolves to the updated user. */
  updateName(name: string): Promise<User>;
  signOut(): Promise<void>;
  getCurrentUser(): Promise<User | null>;
  /** Emails a link that opens /reset-password. Succeeds even when no account has that email. */
  sendPasswordReset(email: string): Promise<void>;
  /** Sets a new password for the logged-in user (e.g. after opening the reset link, or adding one to a Google login). */
  updatePassword(password: string): Promise<void>;
  /** Settings: checks the current password first, then sets the new one. */
  changePassword(current: string, next: string): Promise<void>;
  /** Logs out on every other device; this one stays logged in. */
  signOutOthers(): Promise<void>;
  /** Logs out on every device (this one too). */
  signOutEverywhere(): Promise<void>;
  /** Deletes the account for good (refused while it owns a team), then logs out. */
  deleteAccount(): Promise<void>;
  /**
   * Calls back when the user logs in or out elsewhere (e.g. email link, other tab). Returns an unsubscribe.
   * `passwordRecovery` is true when they just opened a password-reset link.
   */
  onChange(callback: (user: User | null, passwordRecovery: boolean) => void): () => void;
}

// ---------------------------------------------------------------- local ----

interface StoredUser extends Omit<User, 'isGuest' | 'hasPassword' | 'usesGoogle'> {
  passwordHash: string;
  salt: string;
}

const USERS_KEY = 'users';
const SESSION_KEY = 'session';

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(salt + password);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toPublicUser({ id, name, email, createdAt }: StoredUser): User {
  return { id, name, email, createdAt, isGuest: false, hasPassword: true, usesGoogle: false };
}

/** The logged-in browser-only account, with every saved account (to change or remove it). */
function localSession(): { users: StoredUser[]; user: StoredUser } {
  const session = read<{ userId: string } | null>(SESSION_KEY, null);
  const users = read<StoredUser[]>(USERS_KEY, []);
  const user = users.find((u) => u.id === session?.userId);
  if (!user) throw new AuthError('Please log in again.');
  return { users, user };
}

const localAuth: AuthService = {
  async signUp(name, email, password) {
    const users = read<StoredUser[]>(USERS_KEY, []);
    const normalizedEmail = email.trim().toLowerCase();
    if (users.some((u) => u.email === normalizedEmail)) {
      throw new AuthError('An account with this email already exists.', 'email_taken');
    }
    const salt = newId();
    const user: StoredUser = {
      id: newId(),
      name: name.trim(),
      email: normalizedEmail,
      createdAt: new Date().toISOString(),
      salt,
      passwordHash: await hashPassword(password, salt),
    };
    write(USERS_KEY, [...users, user]);
    write(SESSION_KEY, { userId: user.id });
    return toPublicUser(user);
  },

  async signIn(email, password) {
    const users = read<StoredUser[]>(USERS_KEY, []);
    const user = users.find((u) => u.email === email.trim().toLowerCase());
    // Local-only accounts, so telling the user which part is wrong is safe and helpful.
    if (!user) {
      throw new AuthError('No account found with this email on this device.', 'no_account');
    }
    if ((await hashPassword(password, user.salt)) !== user.passwordHash) {
      throw new AuthError('Incorrect password. Please try again.', 'wrong_password');
    }
    write(SESSION_KEY, { userId: user.id });
    return toPublicUser(user);
  },

  async signInWithGoogle() {
    throw new AuthError('Google sign-in needs cloud accounts.');
  },

  async signInAsGuest() {
    throw new AuthError('Guest access needs cloud accounts.');
  },

  async saveGuestAccount() {
    throw new AuthError('Guest access needs cloud accounts.');
  },

  async updateName(name) {
    const { users, user } = localSession();
    user.name = name.trim();
    write(USERS_KEY, users);
    return toPublicUser(user);
  },

  async signOut() {
    remove(SESSION_KEY);
  },

  async getCurrentUser() {
    const session = read<{ userId: string } | null>(SESSION_KEY, null);
    if (!session) return null;
    const user = read<StoredUser[]>(USERS_KEY, []).find((u) => u.id === session.userId);
    return user ? toPublicUser(user) : null;
  },

  async sendPasswordReset() {
    throw new AuthError('Password reset needs cloud accounts. Browser-only accounts can’t receive emails.');
  },

  async updatePassword() {
    throw new AuthError('Password reset needs cloud accounts. Browser-only accounts can’t receive emails.');
  },

  async changePassword(current, next) {
    const { users, user } = localSession();
    if ((await hashPassword(current, user.salt)) !== user.passwordHash) {
      throw new AuthError('That isn’t your current password.', 'wrong_password');
    }
    user.salt = newId();
    user.passwordHash = await hashPassword(next, user.salt);
    write(USERS_KEY, users);
  },

  async signOutOthers() {
    // Browser-only accounts have no other devices.
  },

  async signOutEverywhere() {
    remove(SESSION_KEY); // browser-only accounts are only ever logged in here
  },

  async deleteAccount() {
    const { users, user } = localSession();
    write(USERS_KEY, users.filter((u) => u.id !== user.id));
    write('tasks', read<{ userId: string }[]>('tasks', []).filter((t) => t.userId !== user.id));
    remove(SESSION_KEY);
  },

  onChange() {
    return () => {};
  },
};

// ---------------------------------------------------------------- cloud ----

/**
 * The name to show. Same order as the database's profile_name() in supabase/schema.sql:
 * - display_name: the name chosen in Your Tasky. A key of our own, because Google rewrites
 *   `name` and `full_name` with the Google account's name on every Google log-in;
 * - name / full_name: from sign-up or Google;
 * - otherwise the start of the email.
 */
function displayName(meta: Record<string, unknown> | undefined, email: string): string {
  for (const key of ['display_name', 'name', 'full_name']) {
    const value = meta?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, NAME_MAX);
  }
  return email.split('@')[0] || 'Guest';
}

function fromSupabaseUser(u: SupabaseUser): User {
  const email = u.email ?? '';
  const isGuest = u.is_anonymous ?? false;
  // How they log in: 'email' (email + password) and/or 'google'.
  const providers: unknown[] = Array.isArray(u.app_metadata?.providers) ? u.app_metadata.providers : [u.app_metadata?.provider];
  return {
    id: u.id,
    name: displayName(u.user_metadata, email),
    email,
    createdAt: u.created_at,
    isGuest,
    hasPassword: !isGuest && providers.includes('email'),
    usesGoogle: !isGuest && providers.includes('google'),
  };
}

/** Whose login is kept in this browser: what there is to go by until the server has answered (or with no internet). */
export function savedUser(): User | null {
  const login = savedLogin();
  return login && fromSupabaseUser(login.user);
}

/** The app opens without the server's word on the login after this long (a connection that's there, but goes nowhere). */
const LOGIN_WAIT_MS = 6_000;
/** The answer, or null when there's no internet or it takes too long. */
const ifItComes = <T>(answer: Promise<T>): Promise<T | null> => Promise.race([answer, noInternetOrAfter(LOGIN_WAIT_MS).then(() => null)]);

/** The login has ended on the server (it ran out, "Log out everywhere", the account was deleted). */
const LOGGED_OUT_CODES = ['session_not_found', 'session_expired', 'refresh_token_not_found', 'bad_jwt', 'no_authorization', 'user_not_found'];

/** Turns Supabase's error codes into friendly messages. */
function friendlyError(err: { code?: string; message: string; name?: string }): AuthError {
  switch (err.code) {
    case 'invalid_credentials':
      // Supabase deliberately doesn't say whether the email or the password was wrong.
      return new AuthError('Email or password is incorrect.', 'wrong_password');
    case 'email_not_confirmed':
      return new AuthError('Please confirm your email first: open the link we sent you, then log in.', 'email_not_confirmed');
    case 'user_already_exists':
    case 'email_exists':
      return new AuthError('An account with this email already exists.', 'email_taken');
    case 'same_password':
      return new AuthError('Your new password must be different from your old one.');
    case 'weak_password':
      return new AuthError('That password is too easy to guess. Try a longer one with numbers or symbols.');
    case 'over_email_send_rate_limit': {
      // Either "wait N seconds" (one email per minute per address) or the project's hourly email limit.
      const seconds = /(\d+) seconds?/.exec(err.message)?.[1];
      return new AuthError(
        seconds
          ? `Please wait ${seconds} seconds before asking for another email.`
          : 'We’ve sent too many emails in the last hour. Please try again a bit later.',
      );
    }
    case 'over_request_rate_limit':
      return new AuthError('Too many attempts. Please wait a minute and try again.');
    case 'email_address_invalid':
      return new AuthError('That email address can’t be used. Please check it and try again.');
    case 'signup_disabled':
      return new AuthError('New sign-ups are turned off right now.');
    case 'anonymous_provider_disabled':
      return new AuthError('Guest access is turned off right now. Please sign up or log in instead.');
    case 'reauthentication_needed':
      return new AuthError('For safety, please log out and in again, then change your password.');
  }
  if (err.name === 'AuthSessionMissingError' || LOGGED_OUT_CODES.includes(err.code ?? '')) {
    return new AuthError('You’re not logged in any more. Please log in again.', 'logged_out');
  }
  if (err.name === 'AuthRetryableFetchError') {
    return new AuthError('Can’t reach the server. Check your internet connection and try again.');
  }
  return new AuthError(err.message || 'Something went wrong.');
}

const SIGNED_OUT_REASON_KEY = 'signedOutReason';

/** Logs out on this device only and leaves a note for the log-in page to explain why. */
export async function signOutDeletedAccount(
  client: NonNullable<typeof supabase>,
  reason = 'This account no longer exists, so you’ve been logged out.',
): Promise<void> {
  sessionStorage.setItem(SIGNED_OUT_REASON_KEY, reason);
  await dropDeviceHere(); // its pop-ups for the account stop here too
  await client.auth.signOut({ scope: 'local' });
}

const ENDED_ELSEWHERE = 'You’ve been logged out on this device (for example with “Log out everywhere”). Please log in again.';

/** Why the user was logged out automatically, if they were ('' otherwise). */
export function getSignedOutReason(): string {
  return sessionStorage.getItem(SIGNED_OUT_REASON_KEY) ?? '';
}

export function clearSignedOutReason(): void {
  sessionStorage.removeItem(SIGNED_OUT_REASON_KEY);
}

/** Back from Google: Supabase checks its answer, and logs them in. If it can't, the log-in page says why. */
async function logInWithGoogle(client: NonNullable<typeof supabase>, answer: NonNullable<typeof googleAnswer>): Promise<void> {
  const failed = (why: string) => setRedirectError(`Google sign-in didn’t finish: ${why}`);
  if (answer.token === null) return failed('it took too long, or was started in another browser. Please try again.');
  const login = client.auth.signInWithIdToken({ provider: 'google', token: answer.token, nonce: answer.nonce });
  const done = await Promise.race([login, noInternetOrAfter(GOOGLE_WAIT_MS).then(() => null)]);
  if (!done || done.error?.name === 'AuthRetryableFetchError') failed('can’t reach the server. Check your internet connection and try again.');
  else if (done.error) failed(`${done.error.code === 'signup_disabled' ? friendlyError(done.error).message : done.error.message} Please try again.`.replace(/([^.!?]) Please/, '$1. Please'));
}
const GOOGLE_WAIT_MS = 15_000;

function cloudAuth(client: NonNullable<typeof supabase>): AuthService {
  const backFromGoogle = googleAnswer && logInWithGoogle(client, googleAnswer);
  return {
    async signUp(name, email, password) {
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { name: name.trim() }, emailRedirectTo: `${window.location.origin}/` },
      });
      if (error) throw friendlyError(error);
      // With email confirmation on, an already-registered email comes back with no identities.
      if (data.user && data.user.identities?.length === 0) {
        throw new AuthError('An account with this email already exists.', 'email_taken');
      }
      return data.session && data.user ? fromSupabaseUser(data.user) : null;
    },

    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw friendlyError(error);
      return fromSupabaseUser(data.user);
    },

    async signInWithGoogle() {
      if (canAskGoogle()) return askGoogle();
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        // select_account: always let people pick which Google account to use.
        options: { redirectTo: `${window.location.origin}/`, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw friendlyError(error);
    },

    async signInAsGuest(name) {
      const chosen = name?.trim().slice(0, NAME_MAX);
      const { data, error } = await client.auth.signInAnonymously({
        options: { data: chosen ? { name: 'Guest', display_name: chosen } : { name: 'Guest' } },
      });
      if (error) throw friendlyError(error);
      if (!data.user) throw new AuthError('Something went wrong. Please try again.');
      return fromSupabaseUser(data.user);
    },

    async saveGuestAccount(name, email, password) {
      // Same user id as before, so every task the guest made stays theirs.
      // display_name too, so it replaces a name they may have picked while still a guest.
      const { data, error } = await client.auth.updateUser({
        email: email.trim(),
        password,
        data: { name: name.trim(), display_name: name.trim() },
      });
      if (error) throw friendlyError(error);
      // With "Confirm email" off the email is set straight away; with it on, Supabase emails a link first.
      return data.user.email ? 'saved' : 'check_email';
    },

    async updateName(name) {
      // The database copies it into the user's profile (supabase/schema.sql), which is what teammates see.
      const { data, error } = await client.auth.updateUser({ data: { display_name: name.trim() } });
      if (error) throw friendlyError(error);
      return fromSupabaseUser(data.user);
    },

    async signOut() {
      const answer = hasInternet() ? await ifItComes(client.auth.signOut()) : null;
      if (answer && !answer.error) return;
      // No internet, so the server can't be told, and supabase-js keeps the login then: the app would open logged in
      // again, with your tasks. Out of this browser with it, and the other tabs hear of it.
      dropSavedLogin();
      void client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    },

    async getCurrentUser() {
      await backFromGoogle; // (they're on their way in: the spinner stays until then)
      // No internet: the login kept in this browser will do, so the app opens (services/internet.ts asks again and again;
      // once there's internet, this runs again and the server has its say).
      if (!hasInternet()) return savedUser();
      const kept = savedLogin();
      const login = await ifItComes(client.auth.getSession());
      // (None, but still kept here: it ran out and couldn't be renewed just now. Really gone: then this is null too.)
      if (!login?.data.session) {
        // It had run out, and the server doesn't renew it: it was ended meanwhile.
        if (login && kept && !savedLogin()) await signOutDeletedAccount(client, ENDED_ELSEWHERE);
        return savedUser();
      }
      const { data } = login;
      // The saved login can outlive the account (e.g. it was deleted on the server), so ask the server too.
      const answer = await ifItComes(client.auth.getUser());
      if (!answer) return savedUser();
      const { data: server, error } = answer;
      if (error?.code === 'user_not_found') {
        await signOutDeletedAccount(client);
        return null;
      }
      // The login itself was ended elsewhere ("Log out everywhere" on another device). Supabase answers
      // `session_not_found`, which supabase-js turns into this error (and forgets the login by itself).
      if (error?.code === 'session_not_found' || error?.name === 'AuthSessionMissingError') {
        await signOutDeletedAccount(client, ENDED_ELSEWHERE);
        return null;
      }
      const saved = fromSupabaseUser(data.session.user);
      // Any other error (e.g. offline): keep the saved login so the app still opens.
      if (error || !server.user) return saved;
      // Changed on another device (your name, say): the saved login still has the old one, for up to an hour. Renewing
      // it brings the new one, and tells the app (onChange below) also when you just came back to the tab.
      const now = fromSupabaseUser(server.user);
      const same = now.name === saved.name && now.email === saved.email && now.hasPassword === saved.hasPassword && now.usesGoogle === saved.usesGoogle && now.isGuest === saved.isGuest;
      if (same) return saved;
      await client.auth.refreshSession(); // (it doesn't throw; not renewed: what the server said still shows)
      return now;
    },

    async sendPasswordReset(email) {
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw friendlyError(error);
    },

    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw friendlyError(error);
    },

    async changePassword(current, next) {
      // Supabase only checks the current password if a project setting asks for it, so check it here:
      // logging in with it again only works when it's right (and it's the same account, same id).
      const { data } = await client.auth.getSession();
      const email = data.session?.user.email;
      if (!email) throw new AuthError('Please log in again.');
      const check = await client.auth.signInWithPassword({ email, password: current });
      if (check.error) {
        if (check.error.code === 'invalid_credentials') {
          throw new AuthError('That isn’t your current password.', 'wrong_password');
        }
        throw friendlyError(check.error);
      }
      const { error } = await client.auth.updateUser({ password: next });
      if (error) throw friendlyError(error);
    },

    async signOutOthers() {
      const { error } = await client.auth.signOut({ scope: 'others' });
      if (error) throw friendlyError(error);
    },

    async signOutEverywhere() {
      // Ends every login of this account (other phones and computers too), then this one.
      const { error } = await client.auth.signOut({ scope: 'global' });
      if (error) throw friendlyError(error);
    },

    async deleteAccount() {
      // Personal chats whose other person is gone already: nobody is left in them after this, so the database erases
      // them. Their files are in Storage, where only the app can remove them. (No such function: an older database.)
      const last = await client.rpc('my_last_dm_files');
      const paths = ((last.data ?? []) as { path: string }[]).map((f) => f.path);
      for (let i = 0; i < paths.length; i += 100) {
        const removed = await client.storage.from('task-files').remove(paths.slice(i, i + 100));
        if (removed.error) throw new AuthError('Your account wasn’t deleted: the files in your old chats couldn’t be removed. Try again in a moment.');
      }
      const { error } = await client.rpc('delete_my_account');
      if (error) {
        if (error.code === 'P0001') throw new AuthError(error.message); // our own message, e.g. "You still own a team…"
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new AuthError('Deleting accounts isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
        }
        if (gotNoAnswer(error.message)) {
          throw new AuthError('Can’t reach the server. Check your internet connection and try again.');
        }
        throw new AuthError(`Something went wrong: ${error.message}`);
      }
      // The account (and with it this login) is gone on the server: forget it here too.
      await signOutDeletedAccount(client, 'Your account has been deleted. Thanks for trying Your Tasky.');
    },

    onChange(callback) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        // Called from inside Supabase's lock: defer so our own calls don't deadlock.
        // (As the app opens with no internet and a login that ran out, it says there's none: savedUser knows better.)
        setTimeout(
          () => callback(session ? fromSupabaseUser(session.user) : event === 'SIGNED_OUT' ? null : savedUser(), event === 'PASSWORD_RECOVERY'),
          0,
        );
      });
      return () => data.subscription.unsubscribe();
    },
  };
}

export const authService: AuthService = supabase ? cloudAuth(supabase) : localAuth;

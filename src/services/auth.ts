// Local (on-device) authentication for the first version.
// NOTE: this is not real security — accounts live in this browser only.
// Phase 2 of the roadmap replaces this file with a real auth provider.
import type { User } from '../types';
import { newId, read, remove, write } from './storage';

interface StoredUser extends User {
  passwordHash: string;
  salt: string;
}

const USERS_KEY = 'users';
const SESSION_KEY = 'session';

export type AuthErrorCode = 'no_account' | 'wrong_password' | 'email_taken';

export class AuthError extends Error {
  constructor(
    message: string,
    public code: AuthErrorCode,
  ) {
    super(message);
  }
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(salt + password);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toPublicUser({ id, name, email, createdAt }: StoredUser): User {
  return { id, name, email, createdAt };
}

export const authService = {
  async signUp(name: string, email: string, password: string): Promise<User> {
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

  async signIn(email: string, password: string): Promise<User> {
    const users = read<StoredUser[]>(USERS_KEY, []);
    const user = users.find((u) => u.email === email.trim().toLowerCase());
    // Local-only accounts, so telling the user which part is wrong is safe and helpful.
    // (A real backend should keep these messages vague.)
    if (!user) {
      throw new AuthError('No account found with this email on this device.', 'no_account');
    }
    if ((await hashPassword(password, user.salt)) !== user.passwordHash) {
      throw new AuthError('Incorrect password. Please try again.', 'wrong_password');
    }
    write(SESSION_KEY, { userId: user.id });
    return toPublicUser(user);
  },

  async signOut(): Promise<void> {
    remove(SESSION_KEY);
  },

  async getCurrentUser(): Promise<User | null> {
    const session = read<{ userId: string } | null>(SESSION_KEY, null);
    if (!session) return null;
    const user = read<StoredUser[]>(USERS_KEY, []).find((u) => u.id === session.userId);
    return user ? toPublicUser(user) : null;
  },
};

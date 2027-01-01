// Connection to Supabase (cloud accounts + database).
// If the keys are missing from .env.local, `supabase` is null and the app
// falls back to saving everything in this browser (localStorage).
import { createClient, type Session } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined;

/** Where the login is kept in this browser (the name supabase-js gives it by itself, so older logins stay). */
const loginKey = url && key ? `sb-${new URL(url).hostname.split('.')[0]}-auth-token` : '';

/**
 * The page is closing, reloading or out of sight (a phone may stop it any moment): what it still sends then goes on
 * without it (`keepalive`). Otherwise what you deleted just before would come back: it's only sent once its Undo is
 * over, or when the page goes (hooks/useUndoDelete.ts). Browsers do this for small requests only.
 */
let closing = false;
window.addEventListener('pagehide', () => (closing = true), true);
window.addEventListener('pageshow', () => (closing = false));
const send: typeof fetch = (input, init) => {
  const small = init?.body == null || (typeof init.body === 'string' && init.body.length < 50_000);
  return fetch(input, small && (closing || document.visibilityState === 'hidden') ? { ...init, keepalive: true } : init);
};

export const supabase = url && key ? createClient(url, key, { auth: { storageKey: loginKey }, global: { fetch: send } }) : null;

/**
 * The login kept in this browser, read straight from there. A login runs out after an hour and is then renewed; with no
 * internet that can't be done, and supabase-js says nobody is logged in, though it's still here (services/internet.ts).
 */
export function savedLogin(): Session | null {
  try {
    const login = JSON.parse(localStorage.getItem(loginKey) ?? 'null') as Session | null;
    return login?.refresh_token && login.user ? login : null;
  } catch {
    return null;
  }
}

/** It can be used as it is. With less than two minutes left it's renewed first (supabase-js does that at 90 seconds). */
export function loginIsFresh(): boolean {
  const ends = savedLogin()?.expires_at;
  return Boolean(ends && ends * 1000 - Date.now() > 120_000);
}

/** Takes it out of this browser (logging out with no internet: supabase-js would leave it there). */
export function dropSavedLogin(): void {
  localStorage.removeItem(loginKey);
}

/** The project's address and public key, for the one request supabase-js can't make: an upload that reports progress. */
export const supabaseUrl = url?.replace(/\/+$/, '') ?? '';
export const supabaseKey = key ?? '';

/** True when accounts and tasks live in the cloud. */
export const isCloud = supabase !== null;

/**
 * When a sign-in from outside the app fails, Supabase says why in the address bar:
 * "?error=access_denied" when someone cancels Google sign-in, "#error_code=otp_expired"
 * for an old or already-used email link. Read it once on load, turn it into plain words,
 * and tidy the address bar so a reload doesn't show it again.
 */
function takeRedirectError(): string {
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const get = (name: string) => search.get(name) || hash.get(name) || '';
  const error = get('error');
  const code = get('error_code');
  const description = get('error_description');
  if (!error && !code && !description) return '';

  for (const name of ['error', 'error_code', 'error_description']) search.delete(name);
  const query = search.toString();
  window.history.replaceState(window.history.state, '', window.location.pathname + (query ? `?${query}` : ''));

  if (code === 'otp_expired' || /email link/i.test(description)) {
    return 'That email link has expired or was already used. Please ask for a new one.';
  }
  if (error === 'access_denied' || code === 'access_denied' || /denied|cancel/i.test(description)) {
    return 'Google sign-in was cancelled, so you’re not logged in.';
  }
  return `Sign-in didn’t finish: ${description || error || code}.`;
}

let redirectError = takeRedirectError();

/** Why a Google sign-in or email link just failed ('' if it didn't). */
export function getRedirectError(): string {
  return redirectError;
}

export function clearRedirectError(): void {
  redirectError = '';
}

/** Google's answer came, but it couldn't log them in (services/auth.ts). */
export function setRedirectError(text: string): void {
  redirectError = text;
}

// Connection to Supabase (cloud accounts + database).
// If the keys are missing from .env.local, `supabase` is null and the app
// falls back to saving everything in this browser (localStorage).
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined;

export const supabase = url && key ? createClient(url, key) : null;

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

// Logging in with Google, without going by way of Supabase. Google's page names the address it sends people back to, and by
// way of Supabase that was the database's ("Sign in to ybvz….supabase.co": noticed by a friend of the user, 1 Jan 2027). So
// the app asks Google itself, and Google comes back to the app with an ID token: a note, signed by Google, that says who
// they are. Supabase checks it and logs them in (services/auth.ts). It's OpenID Connect's "implicit" way: no server of ours
// is needed, and nothing secret is in here.
import { read, remove, write } from './storage';

/** The app at Google (Google Cloud, project "Your Tasky"). Not a secret: every browser that logs in sends it. */
const CLIENT_ID = '511958304761-o5q9js4petq851iqjbkabrftmo3mjf51.apps.googleusercontent.com';
/**
 * Google only comes back to addresses on its list ("Authorized redirect URIs" there): BACK on these two. On any other (a
 * preview on Vercel, say) it still goes by way of Supabase.
 */
const KNOWN = ['https://your-tasky.vercel.app', 'http://localhost:5173'];
const BACK = '/login/google';

/** Asked, and not answered yet. */
interface Asked {
  /** Sent along, and it has to come back: so nobody can send you to the app with a login of theirs. */
  state: string;
  /** Only its hash is sent, and Google puts that in the ID token: so a token that was seen somewhere is of no use. */
  nonce: string;
  at: number;
}
const KEY = 'googleLogin';
/** Nobody takes longer than this to log in. */
const GOOD_FOR_MS = 20 * 60_000;
const stillGood = () => read<Asked[]>(KEY, []).filter((a) => Date.now() - a.at < GOOD_FOR_MS);

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export const canAskGoogle = () => KNOWN.includes(window.location.origin);

/** Leaves for Google's page. */
export async function askGoogle(): Promise<void> {
  const asked: Asked = { state: random(), nonce: random(), at: Date.now() };
  const nonce = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(asked.nonce))));
  // (A few at once: another tab, or Back and pressed again.)
  write(KEY, [...stillGood().slice(-4), asked]);
  const ask = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: window.location.origin + BACK,
    response_type: 'id_token',
    scope: 'openid email profile',
    prompt: 'select_account', // always let people pick which Google account to use
    state: asked.state,
    nonce,
  });
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${ask}`);
}

/** What Google came back with: who they are (`token`), or nothing we asked for (null). */
export type GoogleAnswer = { token: string; nonce: string } | { token: null };

/**
 * Read once, as the app opens, and out of the address bar at once: whoever has it could log in with it for a moment. ("No",
 * as when they pressed Cancel, stays there: takeRedirectError in services/supabase.ts reads it.)
 */
function takeAnswer(): GoogleAnswer | null {
  if (window.location.pathname !== BACK) return null;
  const answer = new URLSearchParams(window.location.hash.slice(1));
  const token = answer.get('id_token');
  window.history.replaceState(window.history.state, '', `/login${token ? '' : window.location.hash}`);
  if (!token) return null;
  const all = stillGood();
  const asked = all.find((a) => a.state === answer.get('state'));
  const rest = all.filter((a) => a !== asked);
  if (rest.length) write(KEY, rest);
  else remove(KEY);
  return asked ? { token, nonce: asked.nonce } : { token: null };
}
export const googleAnswer = takeAnswer();

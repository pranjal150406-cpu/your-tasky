// When the app breaks for someone, it tells the database in a short note, which puts a line in the bell of whoever runs
// the app ("When the app breaks" in supabase/schema.sql). Only what broke, on which page, in which browser: never what
// people wrote. (Asked by the user 26 Dec 2026.)
import { supabase } from './supabase';

/** What went wrong, without anything that could be someone's: quoted text (some errors quote it), emails, ids, addresses. */
export function cleanText(text: string): string {
  return text
    .replace(/; visit https:\/\/react\.dev.*/, '') // (React's own long hint: the number says it all)
    .replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, '"…"')
    .replace(/[^\s@"'(]+@[^\s@"')]+\.[^\s@"')]+/g, '(email)')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '(id)')
    .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s:)]*/g, '$1');
}

/** The page, without which team or invite it was: "/team/…/members", "/join/…". */
export const pageOf = (path: string) => path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '…').replace(/^\/join\/.+/, '/join/…');

/** "Chrome on Android": enough to try it in the same one. */
export function browserOf(ua: string): string {
  const browser = /Edg/.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'a browser';
  const system = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS/.test(ua) ? 'Mac' : /Linux|CrOS/.test(ua) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

/** Each problem once while the page is open, and a few at most: something that fails again and again stays one note. */
const told = new Set<string>();
const TELL_MAX = 5;

/** Sends the note. Never fails itself: the app is in trouble already. */
export function reportAppError(error: unknown): void {
  try {
    if (!supabase) return;
    const e = error instanceof Error ? error : new Error(String(error));
    const what = cleanText(`${e.name}: ${e.message}`).slice(0, 300);
    if (told.has(what) || told.size >= TELL_MAX) return;
    told.add(what);
    // Where in the code: the lines under the message (which may quote something).
    const lines = (e.stack ?? '').replace(e.message, '').split('\n').filter((l) => /^\s*at .*:\d+|@https?:/.test(l)).slice(0, 8).join('\n');
    void supabase
      .rpc('report_app_error', {
        what,
        page: pageOf(window.location.pathname),
        browser: browserOf(navigator.userAgent),
        code_lines: cleanText(lines).slice(0, 1500),
      })
      .then(() => {}, () => {}); // (an older database, or no internet)
  } catch {
    // Nothing more to do.
  }
}

/** Errors that don't take the page away (a button that did nothing), from the app's own code: not from an extension. */
export function watchAppErrors(): void {
  window.addEventListener('error', (e) => {
    if (e.error && e.filename.startsWith(window.location.origin)) reportAppError(e.error);
  });
}

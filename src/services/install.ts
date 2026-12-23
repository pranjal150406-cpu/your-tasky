// Installing Your Tasky as an app (on a phone's Home Screen, or with the apps of a computer), from the "Install app"
// button in the sidebar. The app can be installed because of public/manifest.webmanifest and its icons.
//
// Chrome, Edge and Samsung Internet (on Android and on computers) say when it can be installed, with a
// `beforeinstallprompt` event. It's kept here, so the button can open the browser's own install window later.
// iPhones and iPads never let a page ask: there the button shows how to do it yourself (Share → Add to Home Screen).
// Other browsers (Firefox, Safari on a Mac) get no button: their own menu can still do it.
//
// Imported first thing in main.tsx: the browser can send the event before the app has drawn anything.

/** The event Chrome sends (not in TypeScript's own list of events yet). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/**
 * ask: the browser can install it, with its own window · apple: an iPhone or iPad in the browser, so the button shows
 * the steps · none: no button (already installed, opened as the app, or a browser that can't be asked).
 */
export type InstallWay = 'ask' | 'apple' | 'none';

let offer: InstallPromptEvent | null = null;
let justInstalled = false;
const changes = new EventTarget();
const changed = () => changes.dispatchEvent(new Event('change'));

/** Opened as the installed app (from the Home Screen, or the computer's apps), not in a browser tab. */
function opensAsApp(): boolean {
  const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
  return (
    modes.some((m) => matchMedia(`(display-mode: ${m})`).matches) || (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** An iPhone, iPod or iPad (newer iPads say "Macintosh", but a Mac has no touch screen). */
function isAppleTouch(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Not e.preventDefault(): the browser's own "Install" banner and menu stay as they were. This only keeps the event.
    offer = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    justInstalled = true;
    changed();
  });
  // Opened as the app meanwhile (some browsers switch over in the same tab).
  matchMedia('(display-mode: standalone)').addEventListener?.('change', changed);
}

/** How the "Install app" button works on this device right now. */
export function installWay(): InstallWay {
  if (typeof window === 'undefined' || justInstalled || opensAsApp()) return 'none';
  if (offer) return 'ask';
  return isAppleTouch() ? 'apple' : 'none';
}

/** Calls `then` whenever installWay() may have changed. Returns how to stop. */
export function onInstallChange(then: () => void): () => void {
  changes.addEventListener('change', then);
  return () => changes.removeEventListener('change', then);
}

/**
 * Opens the browser's install window (call it from a press). The browser lets a page ask only once, so the button
 * goes away either way; the browser may offer again on a later visit. Resolves to what the person chose.
 */
export async function installApp(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = offer;
  if (!event) return 'unavailable';
  offer = null;
  changed();
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  } catch {
    return 'unavailable';
  }
}

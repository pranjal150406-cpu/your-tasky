// The browser's own pop-ups (the Notification API), for a reminder that goes off while you're in another tab or
// app. The browser asks you once whether Your Tasky may show them. They need the app to be open somewhere (a tab
// in the background is enough). Where pop-ups with the app closed are on (services/push.ts), those come instead.

/** on: allowed · off: not asked yet · blocked: you said no (only the browser's settings change that) · none: this
 * browser can't (most phones, unless the app is added to the home screen). */
export type PopUpState = 'on' | 'off' | 'blocked' | 'none';

export function popUpState(): PopUpState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'none';
  if (Notification.permission === 'granted') return 'on';
  if (Notification.permission === 'denied') return 'blocked';
  return 'off';
}

/** Asks the browser for pop-ups (only works from a click or key press). Returns how it went. */
export async function askForPopUps(): Promise<PopUpState> {
  if (popUpState() !== 'off') return popUpState();
  try {
    await Notification.requestPermission();
  } catch {
    // Very old browsers only take a callback; nothing to do then.
  }
  return popUpState();
}

/**
 * Shows a pop-up (if they're allowed). Pressing it brings the app's tab to the front and calls `onClick`.
 * Returns whether it showed. (Phones only show them from a service worker: there it doesn't, and the box in the
 * corner and the bell still have it.)
 */
export function popUp(title: string, body: string, tag: string, onClick: () => void): boolean {
  if (popUpState() !== 'on') return false;
  try {
    const shown = new Notification(title, { body, tag });
    shown.onclick = () => {
      window.focus();
      shown.close();
      onClick();
    };
    return true;
  } catch {
    return false;
  }
}

// Which reminders this browser has already popped up for, so a reload (or a second tab) doesn't show them again.
const POPPED_KEY = 'tm.reminders.popped';
const POPPED_MAX = 100;

function poppedList(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(POPPED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Marks a reminder (its notification's id) as seen by this browser. Returns false if it was already. */
export function firstTimeSeen(id: string): boolean {
  const list = poppedList();
  if (list.includes(id)) return false;
  try {
    localStorage.setItem(POPPED_KEY, JSON.stringify([...list, id].slice(-POPPED_MAX)));
  } catch {
    // Storage full or off: it may pop up again after a reload, that's all.
  }
  return true;
}

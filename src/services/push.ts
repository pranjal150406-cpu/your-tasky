// Pop-ups with the app closed ("web push"), on this device. Turning them on asks the browser for its permission, and
// for an address at its push service (Google's for Chrome and Android, Apple's for Safari and iPhones, Mozilla's for
// Firefox, Microsoft's for Edge), which the database keeps as one of your devices (save_push_device in
// supabase/schema.sql). From then on, what the bell tells you is also sent there (by api/push.ts), and the service
// worker (public/sw.js) pops it up, also while the app is closed. Each device turns it on for itself.
import { supabase } from './supabase';

type Client = NonNullable<typeof supabase>;

/** The app's public key (VAPID): the sender signs with its other half. Without it, there are no pop-ups here. */
const PUBLIC_KEY = ((import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '').trim();
/** This browser's pop-ups are on for this account: its id, the device's address, and whether they could go out then. */
const SAVED_KEY = 'tm.push';
/** Logging out waits this long at most to forget the device (offline: it logs out anyway). */
const FORGET_WAIT_MS = 3000;

/**
 * on: this device gets them · off: it can, once turned on · blocked: the browser was told no (only its settings
 * change that) · home-screen: an iPhone or iPad, where they need the app on the Home Screen first · none: this
 * browser can't.
 */
export type PushState = 'on' | 'off' | 'blocked' | 'home-screen' | 'none';

/** The database hasn't got pop-ups yet (schema.sql not run again since they came). */
export class PushMissingError extends Error {
  constructor() {
    super('Pop-ups aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
    this.name = 'PushMissingError';
  }
}

interface Saved {
  user: string;
  endpoint: string;
  ready: boolean;
}

function readSaved(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as Partial<Saved> | null;
    return v && typeof v.user === 'string' && typeof v.endpoint === 'string' ? { user: v.user, endpoint: v.endpoint, ready: v.ready !== false } : null;
  } catch {
    return null;
  }
}

/** Says when that changes here (see onPushChange). */
const changes = new EventTarget();

function writeSaved(saved: Saved | null): void {
  try {
    if (saved) localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
    else localStorage.removeItem(SAVED_KEY);
  } catch {
    // Storage off: it's saved again the next time the app opens.
  }
  changes.dispatchEvent(new Event('change'));
}

/**
 * Calls `then` whenever pop-ups change on this device: turned on or off, or saved again as the app opened (by then
 * the sender may be ready). Returns how to stop.
 */
export function onPushChange(then: () => void): () => void {
  changes.addEventListener('change', then);
  return () => changes.removeEventListener('change', then);
}

/** Whether this browser can get pop-ups with the app closed. */
export function canPush(): boolean {
  return (
    typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  );
}

/** An iPhone or iPad in the browser, not opened from the Home Screen: there they only work once it's added to it. */
function needsHomeScreen(): boolean {
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const fromHomeScreen = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return apple && !fromHomeScreen;
}

const cannot = (): PushState => (needsHomeScreen() ? 'home-screen' : 'none');

/** The key as bytes, the way the browser takes it. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Whether the device's address was made for the app's key as it is now (a new key needs a new address). */
function sameKey(sub: PushSubscription): boolean {
  const key = sub.options?.applicationServerKey;
  if (!key) return true; // the browser doesn't say
  const a = new Uint8Array(key);
  const b = keyBytes(PUBLIC_KEY);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function fail(error: { message: string; code?: string }): never {
  // The functions aren't there: schema.sql hasn't been run since pop-ups came.
  if (error.code === 'PGRST202' || error.code === '42883') throw new PushMissingError();
  if (/fetch/i.test(error.message)) throw new Error('Can’t reach the server. Check your internet connection and try again.');
  throw new Error(error.message);
}

/** The service worker: put in (or updated, when public/sw.js changed), then ready. */
async function worker(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function current(): Promise<PushSubscription | null> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

/** This device's address for the app's key: the one it has, or a new one. */
async function address(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  return sub ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) });
}

function cloudPush(client: Client) {
  /** Saves the device as one of yours. Resolves to whether pop-ups can go out yet (the sender is set up). */
  async function save(sub: PushSubscription): Promise<boolean> {
    const keys = sub.toJSON().keys ?? {};
    const { data, error } = await client.rpc('save_push_device', { device: sub.endpoint, key_p256dh: keys.p256dh ?? '', key_auth: keys.auth ?? '' });
    if (error) fail(error);
    return data !== false;
  }

  async function remove(rpc: 'remove_push_device' | 'remove_all_push_devices', sub: PushSubscription | null): Promise<void> {
    try {
      const { error } = await (rpc === 'remove_push_device' ? client.rpc(rpc, { device: sub?.endpoint ?? '' }) : client.rpc(rpc));
      if (error) fail(error);
    } finally {
      await sub?.unsubscribe().catch(() => false);
    }
  }

  return {
    /** How it is on this device, for this account. */
    async state(userId: string): Promise<PushState> {
      if (!canPush()) return cannot();
      if (Notification.permission === 'denied') return 'blocked';
      if (Notification.permission !== 'granted') return 'off';
      const saved = readSaved();
      const sub = await current();
      return sub && saved?.user === userId && saved.endpoint === sub.endpoint ? 'on' : 'off';
    },

    /** Whether pop-ups could go out when this device was last saved (false: the sender isn't set up yet). */
    ready(): boolean {
      return readSaved()?.ready ?? true;
    },

    /** Turns them on (call it from a press: the browser asks first). Resolves to how it is then. */
    async turnOn(userId: string): Promise<{ state: PushState; ready: boolean }> {
      if (!canPush()) return { state: cannot(), ready: false };
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') return { state: permission === 'denied' ? 'blocked' : 'off', ready: false };
      const sub = await address(await worker());
      const ready = await save(sub);
      writeSaved({ user: userId, endpoint: sub.endpoint, ready });
      return { state: 'on', ready };
    },

    /** Turns them off on this device: the database forgets it, and so does the browser. */
    async turnOff(): Promise<void> {
      writeSaved(null);
      const sub = await current();
      if (sub) await remove('remove_push_device', sub);
    },

    /** "Log out everywhere": no device gets your pop-ups any more (a lost phone neither). */
    async turnOffEverywhere(): Promise<void> {
      writeSaved(null);
      await remove('remove_all_push_devices', await current());
    },

    /** "Send a test": a pop-up on this device, all the way through (the database, the sender, the push service). */
    async test(): Promise<void> {
      const sub = await current();
      if (!sub) throw new Error('Pop-ups aren’t on for this device any more. Turn them on again.');
      const { error } = await client.rpc('test_push_device', { device: sub.endpoint });
      if (error) fail(error);
    },

    /**
     * When the app opens: with pop-ups on here for this account, the service worker is updated (if it changed) and
     * the device saved again (its address can change, or the database may have forgotten it). Allowed no more in the
     * browser's settings: it's off.
     */
    async refresh(userId: string): Promise<void> {
      const saved = readSaved();
      if (!canPush() || saved?.user !== userId) return;
      if (Notification.permission !== 'granted') {
        writeSaved(null);
        return;
      }
      const sub = await address(await worker());
      const ready = await save(sub);
      writeSaved({ user: userId, endpoint: sub.endpoint, ready });
    },
  };
}

export type PushService = ReturnType<typeof cloudPush>;

/** Pop-ups need cloud accounts and the app's key; without either this is null (Settings has the older row then). */
export const pushService: PushService | null = supabase && PUBLIC_KEY ? cloudPush(supabase) : null;

/** This device gets pop-ups for this account, and they can go out: then the app doesn't pop reminders up itself. */
export function popUpsComeByPush(userId: string): boolean {
  const saved = readSaved();
  return Boolean(pushService && canPush() && saved?.user === userId && saved.ready && Notification.permission === 'granted');
}

/** Closes this device's pop-ups for these notifications (with no list: all): read in the app, they're done. */
export async function closePopUps(ids?: string[]): Promise<void> {
  if (!canPush() || (ids && !ids.length)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    for (const shown of (await reg?.getNotifications()) ?? []) {
      const id = (shown.data as { id?: unknown } | null)?.id;
      if (typeof id === 'string' && (!ids || ids.includes(id))) shown.close();
    }
  } catch {
    // Nothing to close.
  }
}

/** Listens for what the service worker says (a pop-up pressed, a test that came). Returns how to stop. */
function onWorkerMessage(type: string, then: (id?: string) => void): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const onMessage = (e: MessageEvent) => {
    const m = e.data as { type?: unknown; id?: unknown } | null;
    if (m?.type === type) then(typeof m.id === 'string' ? m.id : undefined);
  };
  navigator.serviceWorker.addEventListener('message', onMessage);
  return () => navigator.serviceWorker.removeEventListener('message', onMessage);
}

/** One of this device's pop-ups was pressed while the app was open: `open` gets its notification's id. */
export function onPopUpPressed(open: (id: string) => void): () => void {
  return onWorkerMessage('open-notification', (id) => id && open(id));
}

/** A test pop-up came to this device ("Send a test" in Settings). */
export function onTestPopUp(came: () => void): () => void {
  return onWorkerMessage('push-test', came);
}

/** Before logging out here: this device stops getting the account's pop-ups (the next person's don't mix in). */
export async function forgetDeviceOnLogOut(everywhere = false): Promise<void> {
  if (!pushService || (!everywhere && !readSaved())) return;
  const off = everywhere ? pushService.turnOffEverywhere() : pushService.turnOff();
  await Promise.race([off.catch(() => undefined), new Promise((wait) => setTimeout(wait, FORGET_WAIT_MS))]);
}

/** Logged out without a word to the database (the account was deleted, or ended elsewhere): forget it here. */
export async function dropDeviceHere(): Promise<void> {
  if (!readSaved()) return;
  writeSaved(null);
  await (await current())?.unsubscribe().catch(() => false);
}

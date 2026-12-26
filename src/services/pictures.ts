// Pictures open at once: they're fetched before you press them (when a list of files opens), and what's shown is a
// copy no bigger than the screen, because unpacking a phone's 12-megapixel photo is slow too. Download still gives the
// original. The copies are only in this page's memory: they go when it closes, or when you log out.
import { previewOf } from '../utils/files';
import { supabase } from './supabase';
import { taskFileService } from './taskFiles';

interface Picture {
  path: string;
  mime: string | null;
  size?: number | null;
}

/** The most copies kept (the ones used longest ago go first). */
const KEEP = 24;
/** Fetched ahead when a list opens: the newest ones, up to this many and this much. */
const AHEAD = 8;
const AHEAD_BYTES = 25 * 1024 * 1024;
/** Phones without word on their connection (iPhones don't say): fewer, it may be mobile data. */
const AHEAD_PHONE = 2;
/** How many are fetched ahead at the same time. */
const AT_ONCE = 2;
/** Smaller files than this are shown as they are. */
const SMALL = 400 * 1024;

const ready = new Map<string, string>(); // path → the copy's address in this page
const loading = new Map<string, { promise: Promise<string>; stop: AbortController; ahead: boolean }>();
let queue: Picture[] = [];
let era = 0; // goes up when you log out: what was still on its way isn't kept

/** The longest side a picture needs on this screen. */
const longestSide = () => Math.min(2560, Math.ceil(Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1)));

/** A copy that fits the screen; the picture itself if it's small already, moves (GIF), or can't be made smaller here. */
async function fitted(blob: Blob, mime: string | null): Promise<Blob> {
  if (blob.size < SMALL || mime === 'image/gif') return blob;
  try {
    const whole = await createImageBitmap(blob);
    const scale = longestSide() / Math.max(whole.width, whole.height);
    if (scale >= 1) {
      whole.close();
      return blob;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(whole.width * scale);
    canvas.height = Math.round(whole.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(whole, 0, 0, canvas.width, canvas.height);
    whole.close();
    // (PNG and WebP can be see-through: they stay WebP. A browser that can't make WebP gives a PNG.)
    const copy = await new Promise<Blob | null>((done) => canvas.toBlob(done, mime === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.88));
    return copy && copy.size < blob.size ? copy : blob;
  } catch {
    return blob;
  }
}

async function fetchPicture(p: Picture, signal: AbortSignal): Promise<string> {
  const started = era;
  const link = await taskFileService!.url(p.path);
  const res = await fetch(link, { signal });
  if (!res.ok) throw new Error(res.status === 404 || res.status === 400 ? 'This file isn’t there any more. It may have been removed.' : 'The file couldn’t be opened.');
  const url = URL.createObjectURL(await fitted(await res.blob(), p.mime));
  if (signal.aborted || started !== era) {
    URL.revokeObjectURL(url);
    throw new DOMException('Stopped', 'AbortError');
  }
  ready.set(p.path, url);
  for (const [path, old] of ready) {
    if (ready.size <= KEEP) break;
    ready.delete(path);
    URL.revokeObjectURL(old); // (one on screen stays: it's drawn already)
  }
  return url;
}

function start(p: Picture, ahead: boolean): Promise<string> {
  const stop = new AbortController();
  const promise = fetchPicture(p, stop.signal).finally(() => {
    if (loading.get(p.path)?.promise === promise) loading.delete(p.path);
    pump();
  });
  loading.set(p.path, { promise, stop, ahead });
  return promise;
}

/** Fetches the next ones ahead, while nobody is waiting for a picture they pressed. */
function pump() {
  if ([...loading.values()].some((l) => !l.ahead)) return;
  while (queue.length && loading.size < AT_ONCE) {
    const p = queue.shift()!;
    if (!ready.has(p.path) && !loading.has(p.path)) start(p, true).catch(() => {}); // (pressed, it's tried again)
  }
}

/** The picture if it's here already (then it shows at once), else null. */
export function readyPicture(path: string): string | null {
  const url = ready.get(path) ?? null;
  if (url) {
    ready.delete(path); // used just now: it goes last
    ready.set(path, url);
  }
  return url;
}

/** The picture, for someone who pressed it: the ones being fetched ahead make way for it. */
export function loadPicture(p: Picture): Promise<string> {
  const here = readyPicture(p.path);
  if (here) return Promise.resolve(here);
  const going = loading.get(p.path);
  if (going) going.ahead = false;
  for (const [path, l] of loading) {
    if (!l.ahead) continue;
    l.stop.abort();
    loading.delete(path);
  }
  return going ? going.promise : start(p, false);
}

/** How many to fetch ahead here: none when data costs money or the connection is slow. */
function howManyAhead(): number {
  const net = (navigator as { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection;
  if (net?.saveData || net?.type === 'cellular' || (net?.effectiveType && net.effectiveType !== '4g')) return 0;
  const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;
  return phone && net?.type !== 'wifi' ? AHEAD_PHONE : AHEAD;
}

/** A list of files opened: its newest pictures are fetched, two at a time. Returns what stops it (the list closed). */
export function fetchAhead(files: Picture[]): () => void {
  if (!taskFileService) return () => {};
  let left = AHEAD_BYTES;
  const mine = files
    .filter((f) => previewOf(f.mime) === 'image')
    .slice(-howManyAhead() || files.length) // (the newest are last)
    .slice(0, howManyAhead())
    .reverse()
    .filter((f) => (left -= f.size ?? 0) >= 0);
  queue = mine;
  pump();
  return () => {
    if (queue === mine) queue = [];
  };
}

/** Pointed at (or a finger on it): it's fetched first. */
export function fetchSoon(p: Picture): void {
  if (!taskFileService || previewOf(p.mime) !== 'image' || ready.has(p.path) || loading.has(p.path)) return;
  if (howManyAhead() === 0) return;
  start(p, true).catch(() => {});
}

supabase?.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  era++;
  queue = [];
  loading.forEach((l) => l.stop.abort());
  loading.clear();
  ready.forEach((url) => URL.revokeObjectURL(url));
  ready.clear();
});

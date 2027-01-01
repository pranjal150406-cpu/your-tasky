// Your Tasky's service worker, a small program the browser keeps beside the app. It does two things:
//
// 1. The app opens with no internet. It keeps a copy of the app's own files on this device (see "The app with no
//    internet" below). With internet the app always loads from the server, so everyone has the newest version.
// 2. Pop-ups while the app is closed ("push notifications"), and the app opens at the right place when you press one.
//    The database decides when something pops up (see "Pop-ups with the app closed" in supabase/schema.sql), the sender
//    (api/push.ts) delivers it through the browser's push service, and this writes the words, so dates are in this
//    device's own time zone. They're the bell's words (describe() in src/components/NotificationBell.tsx), split into
//    a title and a line: change both together.

const ICON = '/icons/icon-192.png';
const BADGE = '/icons/badge-96.png'; // the small one in Android's status bar (only its shape shows)

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(keepNewest().catch(() => undefined)); // (no internet just now: the next time the app opens, then)
  // What goes to another server (the database) doesn't come by here at all. That's quicker, and in Chrome a closing
  // page's last request (deleting what still waited for its Undo) could get lost on the way through here.
  const { hostname, port } = self.location;
  const others = { condition: { not: { urlPattern: { hostname, port } } }, source: 'network' };
  Promise.resolve(event.addRoutes && event.addRoutes(others)).catch(() => undefined); // (not in every browser)
});
self.addEventListener('activate', (event) => {
  // The browser asks for the page while this program is still starting, so opening the app takes no longer than without it.
  const early = self.registration.navigationPreload;
  event.waitUntil(Promise.all([self.clients.claim(), early && early.enable()]));
});

// ─── The app with no internet ───
// Kept on this device: the app's page, and the code and styles that page names (their names change with each version).
// Your tasks aren't in here: the app keeps those itself (src/services/savedTasks.ts).
const KEPT = 'app';
/** The server's page is waited for this long, then the kept one opens (a connection that's there, but goes nowhere). */
const PAGE_WAIT_MS = 4000;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') openPage(event);
  else if (pathname.startsWith('/assets/')) event.respondWith(file(request));
});

/** The app is opened, or loaded again: the server's page, which is then kept too, or else the kept one. */
function openPage(event) {
  const fresh = Promise.resolve(event.preloadResponse)
    .catch(() => undefined)
    .then((early) => early || fetch(event.request))
    .then((page) => ({ page, copy: isPage(page) ? page.clone() : null }));
  event.waitUntil(fresh.then(({ copy }) => copy && keep(copy)).catch(() => undefined));
  event.respondWith(serverOrKept(fresh));
}

async function serverOrKept(fresh) {
  const answer = await Promise.race([fresh, new Promise((late) => setTimeout(late, PAGE_WAIT_MS))]).catch(() => undefined);
  if (answer && answer.page.status < 500) return answer.page;
  // Every address of the app is the same page, so the one kept page opens them all.
  return (await keptHere('/')) || (await fresh).page; // (nothing kept yet: the browser says itself that there's no internet)
}

/** Its name changes when it does, so a kept one is always the right one. */
async function file(request) {
  return (await keptHere(request)) || fetch(request);
}

/** Nothing, where the browser's storage is off or broken: then the app loads from the server, as if this weren't here. */
async function keptHere(what) {
  try {
    return await (await caches.open(KEPT)).match(what, { ignoreVary: true });
  } catch {
    return undefined;
  }
}

const isPage = (res) => res.ok && !res.redirected && (res.headers.get('content-type') || '').includes('text/html');

async function keepNewest() {
  const page = await fetch('/', { cache: 'no-store' });
  if (isPage(page)) await keep(page);
}

/** One at a time: two versions at once could throw away each other's files. */
let keeping = Promise.resolve();
function keep(page) {
  keeping = keeping.catch(() => undefined).then(() => keepPage(page));
  return keeping;
}

/** Keeps the page with the files it names. All or nothing: the version before stays until this one is complete. */
async function keepPage(page) {
  const html = await page.clone().text();
  const names = [...new Set(html.match(/\/assets\/[\w.-]+/g) || [])];
  if (!names.length) return; // (not the app's page as it's built: while developing, say)
  const kept = await caches.open(KEPT);
  const missing = [];
  for (const name of names) if (!(await kept.match(name, { ignoreVary: true }))) missing.push(name);
  const files = await Promise.all(missing.map((name) => fetch(name)));
  // A file that's gone (a newer version came in between) gets the app's page as an answer: not that one, then.
  if (files.some((res) => !res.ok || isPage(res))) return;
  await Promise.all(files.map((res, i) => kept.put(missing[i], res)));
  await kept.put('/', page);
  for (const request of await kept.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/' && !names.includes(pathname)) await kept.delete(request);
  }
}

// ─── Pop-ups with the app closed ───

self.addEventListener('push', (event) => {
  event.waitUntil(showPopUp(event.data));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openApp(event.notification.data && event.notification.data.id));
});

async function showPopUp(data) {
  let p = {};
  try {
    p = (data && data.json()) || {};
  } catch {
    p = {};
  }
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (p.kind === 'test') {
    for (const w of windows) w.postMessage({ type: 'push-test' }); // Settings says it came
  } else if (windows.some((w) => w.focused && w.visibilityState === 'visible') && !(await onApple())) {
    // You're in the app on this device: it shows it itself (the bell, a reminder's box in the corner). Apple's
    // devices are the exception: they stop pop-ups for an app that doesn't show each one, so there it shows anyway.
    return;
  }
  const { title, body } = words(p, Date.now());
  await self.registration.showNotification(title, {
    body,
    icon: ICON,
    badge: BADGE,
    // One pop-up per notification: "3 new messages" takes the place of "2 new messages" (and still rings).
    tag: tagOf(p),
    renotify: true,
    requireInteraction: p.kind === 'reminder', // a reminder stays on screen until you deal with it
    timestamp: Date.now(),
    data: { id: p.kind === 'test' ? null : p.id || null },
  });
}

/** Whether this device gets its pop-ups from Apple (Safari on a Mac, an iPhone or iPad). */
async function onApple() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    return Boolean(sub && sub.endpoint.startsWith('https://web.push.apple.com/'));
  } catch {
    return false;
  }
}

/** A reminder's tag is the same as the app's own pop-up for it (reminderAlertKey), so the two never both show. */
function tagOf(p) {
  if (p.kind === 'test') return 'test';
  if (p.kind === 'reminder') return `${p.id}@${p.at ? new Date(p.at).toISOString() : ''}`;
  return p.id || 'your-tasky';
}

/** Pressing a pop-up: to the app (the one that's open, if it is), which opens what it's about. */
async function openApp(id) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const app = windows.find((w) => w.focused) || windows[0];
  if (app) {
    try {
      await app.focus();
    } catch {
      // Some browsers don't let it come to the front: the message still opens the right place.
    }
    if (id) app.postMessage({ type: 'open-notification', id });
    return;
  }
  await self.clients.openWindow(id ? `/?notification=${encodeURIComponent(id)}` : '/');
}

// ─── The words (src/utils/dates.ts and src/utils/reminders.ts, the same rules) ───
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(iso, now) {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

const clockTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** "today, 5:00 pm", "tomorrow, 9:00 am", "26 Dec, 9:00 am". */
function dueWhen(iso, now) {
  const s = `${formatDate(iso, now)}, ${clockTime(iso)}`;
  return /^(Today|Tomorrow|Yesterday)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "in 25 min", "in 2 hours", "in 3 days", "now", or null once it's passed. */
function untilText(iso, now) {
  const mins = Math.round((Date.parse(iso) - now) / 60000);
  if (mins < 0) return null;
  if (mins < 1) return 'now';
  if (mins < 60) return `in ${mins} min`;
  if (mins < 36 * 60) return `in ${plural(Math.round(mins / 60), 'hour')}`;
  return `in ${plural(Math.round(mins / 1440), 'day')}`;
}

/** "Due today, 10:00 pm · in 1 hour", "Overdue: it was due today, 6:00 pm"; with no due date, the time the reminder was for. */
function dueLine(due, now, at) {
  if (!due) return at ? `Your reminder for ${clockTime(at)}` : 'No due date';
  const until = untilText(due, now);
  return until ? `Due ${dueWhen(due, now)} · ${until}` : `Overdue: it was due ${dueWhen(due, now)}`;
}

/** A pop-up's title and line, for what the database sent (p). */
function words(p, now) {
  const who = p.actor || 'Someone';
  const task = p.task || 'A task';
  const team = p.team || 'A team';
  const times = Number(p.times) || 1;
  const due = p.at ? dueWhen(p.at, now) : '';
  const line = (title, body) => ({ title, body });
  switch (p.kind) {
    case 'test':
      return line('Your Tasky', 'Pop-ups work on this device.');
    case 'task_given':
      return line(`${who} gave you a task`, due ? `${task}, due ${due}` : task);
    case 'task_taken':
      return line(task, `${who} gave it to someone else`);
    case 'task_deleted':
      return line(task, `${who} deleted it`);
    case 'task_started':
      return line(task, `${who} started it`);
    case 'task_submitted':
      return line(task, `${who} handed it in: it’s waiting for your check`);
    case 'task_unsubmitted':
      return line(task, `${who} took it back to work on it more`);
    case 'task_done':
      return line(task, `${who} marked it Done`);
    case 'task_sent_back':
      return line(task, `${who} sent it back to you: it needs more work`);
    case 'task_reopened':
      return line(task, `${who} opened it again`);
    case 'task_due_changed':
      return line(task, due ? `${who} moved the due date to ${due}` : `${who} took the due date off`);
    case 'task_edited':
      return line(task, times > 1 ? `${who} changed it (${times} changes)` : `${who} changed it`);
    case 'chat':
      return line(times > 1 ? `${task} · ${times} new messages` : task, `${who.split(' ')[0]}: ${p.body || 'a new message'}`);
    case 'dm':
      return line(times > 1 ? `${who} · ${times} new messages` : who, p.body || (times > 1 ? 'New messages' : 'New message'));
    case 'due_soon':
      return line(task, p.at ? dueLine(p.at, now) : 'Due soon');
    case 'overdue':
      return line(p.actor ? `${task} (${p.actor})` : task, due ? `Overdue: it was due ${due}` : 'Overdue');
    case 'reminder':
      return line(`⏰ ${task}`, dueLine(p.due || null, now, p.at));
    case 'member_joined':
      return line(team, `${who} joined`);
    case 'member_left':
      return line(team, `${who} left`);
    case 'removed':
      return line(team, `${who} removed you from it`);
    case 'team_handed_over':
      return line(team, `${who} handed it over to you: you own it now`);
    case 'team_new_owner':
      return line(team, `It has a new owner: ${p.body || 'someone else'}`);
    case 'team_renamed':
      return line(team, `${who} renamed it (it was “${p.body || 'a team'}”)`);
    case 'team_deleted':
      return line(team, `${who} deleted the team`);
    case 'app_error':
      return line('The app broke for someone', [p.body, p.team].filter(Boolean).join(' · '));
    default:
      return line('Your Tasky', 'Something changed');
  }
}

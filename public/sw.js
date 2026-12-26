// Your Tasky's service worker: it shows the pop-ups that come while the app is closed ("push notifications"), and
// opens the app at the right place when you press one. The database decides when something pops up (see "Pop-ups
// with the app closed" in supabase/schema.sql), the sender (api/push.ts) delivers it through the browser's push
// service, and this writes the words, so dates are in this device's own time zone. They're the bell's words
// (describe() in src/components/NotificationBell.tsx), split into a title and a line: change both together.
// It caches nothing: the app always loads from the server, as before.

const ICON = '/icons/icon-192.png';
const BADGE = '/icons/badge-96.png'; // the small one in Android's status bar (only its shape shows)

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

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

/** "today, 5:00 pm", "tomorrow, 9:00 am", "26 Dec, 9:00 am". */
function dueWhen(iso, now) {
  const time = new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const s = `${formatDate(iso, now)}, ${time}`;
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

/** "Due today, 10:00 pm · in 1 hour", "Overdue: it was due today, 6:00 pm", "No due date". */
function dueLine(due, now) {
  if (!due) return 'No due date';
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
      return line(`⏰ ${task}`, dueLine(p.due || null, now));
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

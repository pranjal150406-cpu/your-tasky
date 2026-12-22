// The sender of pop-ups with the app closed ("web push"), a Vercel Function at /api/push.
// The database calls it when something should pop up (see "Pop-ups with the app closed" in supabase/schema.sql),
// with the person's devices and what it's about. For each device, web-push signs the message with the app's key
// (VAPID: the push service knows it's from Your Tasky) and encrypts it with the device's keys (only that browser can
// read it), then hands it to the device's push service (Google's, Apple's, Mozilla's or Microsoft's), which delivers
// it, also while the app is closed. The device's service worker (public/sw.js) shows it.
// A device that's gone at its push service (404 or 410: the browser dropped it) is forgotten in the database.
//
// Set on Vercel (Project → Settings → Environment Variables), see "Pop-ups with the app closed" in README.md:
//   VITE_VAPID_PUBLIC_KEY  the app's public key (the app uses it too, to turn pop-ups on)
//   VAPID_PRIVATE_KEY      its private key: only here, never in the app or the code
//   PUSH_SECRET            the password the database sends with each call (set_push_sender in schema.sql)
// It also uses VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (there already) to forget gone devices.
import { timingSafeEqual } from 'node:crypto';
import webpush, { type RequestOptions } from 'web-push';

interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** What the database sends: the devices, and what to show (the service worker writes the words). */
interface Job {
  to?: unknown;
  payload?: unknown;
  topic?: unknown;
  urgency?: unknown;
  ttl?: unknown;
}

/** The push services a device's address may be at (the database only saves these, too). */
const PUSH_SERVICE =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;
const URGENCIES = ['very-low', 'low', 'normal', 'high'] as const;
/** A pop-up's message may be about 4 KB once encrypted: what the database sends is far smaller. */
const PAYLOAD_MAX = 3000;
/** One person's devices (the database keeps 10 at most). */
const DEVICES_MAX = 20;

const json = (body: unknown, status = 200) => Response.json(body, { status });

function settings() {
  const env = process.env;
  const site = env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://your-tasky.vercel.app';
  return {
    secret: env.PUSH_SECRET ?? '',
    publicKey: env.VITE_VAPID_PUBLIC_KEY ?? '',
    privateKey: env.VAPID_PRIVATE_KEY ?? '',
    // Who sends them: the push services may contact this address if something's wrong. The site, not an email.
    subject: env.VAPID_SUBJECT || site,
    supabaseUrl: (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, ''),
    supabaseKey: env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '',
  };
}

/** Compares the password without giving away, by how long it takes, how much of it was right. */
function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isDevice(d: unknown): d is Device {
  if (!d || typeof d !== 'object') return false;
  const { endpoint, p256dh, auth } = d as Record<string, unknown>;
  return (
    typeof endpoint === 'string' && endpoint.length <= 1000 && PUSH_SERVICE.test(endpoint) &&
    typeof p256dh === 'string' && /^[A-Za-z0-9_-]{80,100}=*$/.test(p256dh) &&
    typeof auth === 'string' && /^[A-Za-z0-9_-]{16,44}=*$/.test(auth)
  );
}

/** Tells the database these devices are gone (push_gone, with the same password). */
async function forget(endpoints: string[], s: ReturnType<typeof settings>): Promise<void> {
  if (!s.supabaseUrl || !s.supabaseKey) return;
  const headers: Record<string, string> = { apikey: s.supabaseKey, 'Content-Type': 'application/json' };
  // An old-style key is a token too; a new publishable key (sb_publishable_…) only goes in `apikey`.
  if (!s.supabaseKey.startsWith('sb_')) headers.Authorization = `Bearer ${s.supabaseKey}`;
  try {
    const res = await fetch(`${s.supabaseUrl}/rest/v1/rpc/push_gone`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ sender_secret: s.secret, devices: endpoints }),
    });
    if (!res.ok) console.error(`Couldn’t forget ${endpoints.length} gone device(s): ${res.status} ${await res.text()}`);
  } catch (err) {
    console.error(`Couldn’t forget ${endpoints.length} gone device(s): ${err instanceof Error ? err.message : err}`);
  }
}

/** Open /api/push in a browser to see whether the sender is set up (it never shows the keys themselves). */
export function GET(): Response {
  const s = settings();
  const missing = [
    !s.publicKey && 'VITE_VAPID_PUBLIC_KEY',
    !s.privateKey && 'VAPID_PRIVATE_KEY',
    !s.secret && 'PUSH_SECRET',
    !s.supabaseUrl && 'VITE_SUPABASE_URL',
    !s.supabaseKey && 'VITE_SUPABASE_PUBLISHABLE_KEY',
  ].filter(Boolean);
  return json({ sender: 'Your Tasky pop-ups', ready: missing.length === 0, missing });
}

export async function POST(request: Request): Promise<Response> {
  const s = settings();
  if (!s.secret || !s.publicKey || !s.privateKey) {
    return json({ error: 'The sender isn’t set up: its environment variables are missing on Vercel.' }, 503);
  }
  if (!sameSecret(request.headers.get('authorization') ?? '', `Bearer ${s.secret}`)) {
    return json({ error: 'Not allowed.' }, 401);
  }

  let job: Job;
  try {
    job = (await request.json()) as Job;
  } catch {
    return json({ error: 'That isn’t JSON.' }, 400);
  }
  const devices = (Array.isArray(job.to) ? job.to : []).filter(isDevice).slice(0, DEVICES_MAX);
  const payload = JSON.stringify(job.payload ?? {});
  if (payload.length > PAYLOAD_MAX) return json({ error: 'That’s too long for a pop-up.' }, 413);
  if (!devices.length) return json({ sent: 0, gone: 0, failed: 0 });

  const options: RequestOptions = {
    vapidDetails: { subject: s.subject, publicKey: s.publicKey, privateKey: s.privateKey },
    // How long the push service keeps it for a device that's off (a day at most).
    TTL: typeof job.ttl === 'number' && job.ttl >= 0 ? Math.min(Math.floor(job.ttl), 86400) : 86400,
    urgency: URGENCIES.find((u) => u === job.urgency) ?? 'normal',
    // A newer one with the same topic replaces one the device hasn't got yet ("3 new messages": only the newest).
    topic: typeof job.topic === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(job.topic) ? job.topic : undefined,
    timeout: 8000,
  };

  const gone: string[] = [];
  let sent = 0;
  await Promise.all(
    devices.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, options);
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(d.endpoint);
        else console.error(`A pop-up to ${new URL(d.endpoint).host} didn’t go: ${status ?? (err instanceof Error ? err.message : err)}`);
      }
    }),
  );
  if (gone.length) await forget(gone, s);
  return json({ sent, gone: gone.length, failed: devices.length - sent - gone.length });
}

# Your Tasky

A day-to-day task manager. Web app first, mobile app later. See [ROADMAP.md](ROADMAP.md) for the plan.

## Run it

```bash
npm install      # first time only
npm run dev      # start the dev server, then open the printed URL (usually http://localhost:5173)
npm run build    # production build into dist/
```

## Project structure

```
src/
  types.ts            Task & User data models
  constants.ts        App name, labels for status/priority
  services/           Data layer (auth + tasks): Supabase when keys are set, else this browser
  context/            Auth and theme (light/dark) state
  hooks/useTasks.ts   Loads and changes the current user's tasks
  services/google.ts  "Continue with Google": asks Google who you are, and takes its answer
  services/internet.ts, savedTasks.ts, savedChats.ts   Is there internet, and the copies of your tasks and chats (there without it, too)
  utils/              Date formatting, view filters and sorting
  components/         Sidebar, TaskItem, TaskModal, Logo
  pages/              AuthPage (login/sign up), TasksPage (main app)
  styles.css          Design tokens + all styles
api/push.ts           The sender of pop-ups with the app closed (a Vercel Function)
public/
  sw.js               The service worker: opens the app without internet, and shows those pop-ups
  manifest.webmanifest, icons/   The app's name and icons, for "Add to Home Screen"
```

## Cloud accounts (Supabase)

Without any setup, accounts and tasks are saved in this browser only. To turn on real accounts and cloud sync:

1. Create a free project at [supabase.com](https://supabase.com) (Dashboard → **New project**).
2. In the project, open **SQL Editor → New query**, paste everything from [supabase/schema.sql](supabase/schema.sql) and press **Run**. This creates the `tasks`, `profiles` and Team mode tables (`teams`, `team_members`, `team_invites`), the rules that keep each user's data private, the rules for team tasks (who gives them, who moves them along, who marks them Done), the rules for the live channels (the green "online" dots, and the live updates of team tasks), and the two Settings functions: handing a team over to a member, and deleting your own account. Whenever `schema.sql` changes, run the whole file again: it is safe to re-run and keeps your data.
3. Open **Realtime → Settings** and switch off **Allow public access to channels**, then save. The app only uses private channels (for the green "online" dots and live team task updates), so nothing breaks, and nobody can get around the rules from step 2.
4. Open **Authentication → URL Configuration** and set **Site URL** to `http://localhost:5173` (add your real website address later when it goes live). This is where the "confirm your email" link sends people.
5. Copy `.env.example` to a new file called `.env.local` and fill in:
   - `VITE_SUPABASE_URL`: the Project URL (**Project Settings → Data API**)
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: the publishable key (**Project Settings → API Keys**)
6. Restart `npm run dev`. The login page now says your tasks are saved in the cloud.

`.env.local` is ignored by git. The publishable key is designed to be public in the browser; never put the **secret** (service role) key in this app.

> Accounts made in browser-only mode are not moved to the cloud: sign up again once Supabase is connected.

### Continue with Google

One-time setup, in [Google Cloud](https://console.cloud.google.com) and Supabase. How it works is in [ARCHITECTURE.md](ARCHITECTURE.md), part 9.

1. In Google Cloud, open **Google Auth Platform → Clients** and make a client of the type **Web application**. Under **Authorized redirect URIs** add all of these:
   - `https://<your site>/login/google` and `http://localhost:5173/login/google`: here Google brings people back to the app
   - `https://<your project>.supabase.co/auth/v1/callback`: for every other address, like a preview on Vercel
2. In Supabase, open **Authentication → Sign In / Providers → Google**, switch it on, and fill in the client's ID and its secret.
3. Put the client's ID and your site's address into [src/services/google.ts](src/services/google.ts) (`CLIENT_ID` and `KNOWN`). The ID isn't a secret. The client's **secret** only goes to Supabase.

If Google says `redirect_uri_mismatch`, the address isn't on its list, letter for letter. A new one can take a few minutes until it works.

## Without internet

**Personal** opens without internet: you see your tasks from the last time this device was online, with a thin bar at the top that says so. You can add, edit, tick off and delete tasks too: the changes wait on your device, and are sent once the app is open with internet again. (Reminders need internet.) **Team** needs internet, and says that with a small picture. Nothing to set up. Each device has to open the app once with internet first, and logging out takes the copy off the device (with changes that aren't sent yet, it asks first).

To try it on your computer: `npm run build`, then `npm run preview`, open the address it prints and log in. Now stop the preview (Ctrl+C) and switch off your Wi-Fi, and load the page again: it still opens. (Not with `npm run dev`: there the files change all the time, so nothing is kept.) How it works is in [ARCHITECTURE.md](ARCHITECTURE.md), part 7.

## Pop-ups with the app closed

Optional. Without it everything works as before: the bell, and reminders popping up while the app is open in a tab. With it, what the bell tells you also pops up on your phone or computer while Your Tasky is closed, like a chat app. Each device turns it on for itself, in **Settings → Notifications → This device**.

How it works: when the database adds a notification (to the bell), it asks the **sender** ([api/push.ts](api/push.ts), a Vercel Function) to deliver it. The sender signs it with the app's private key and hands it to the device's push service (Google's for Chrome and Android, Apple's for Safari and iPhones, Mozilla's for Firefox, Microsoft's for Edge), encrypted so that only the device can read it. The push service wakes the device, and the service worker ([public/sw.js](public/sw.js)) shows the pop-up. Reminders and "due soon" are checked every minute by a job in the database (pg_cron).

One-time setup:

1. **Make the keys.** `npx web-push generate-vapid-keys` prints a public and a private key. Also make a secret for the sender, any random text of 32 characters or more: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
2. **Locally**, add to `.env.local`: `VITE_VAPID_PUBLIC_KEY=` the public key (only `VITE_` variables go into the app, and this key is meant to be public). The private key and the secret may go there too, as `VAPID_PRIVATE_KEY=` and `PUSH_SECRET=`. `.env.local` is ignored by git; never put either of those two anywhere else in the project.
3. **On Vercel**, open the project → **Settings → Environment Variables** and add `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `PUSH_SECRET` (the last two marked **Sensitive**), for Production and Preview. The sender also uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, which are there already. Then **Deployments → the newest → ⋯ → Redeploy**: new variables only reach a new deployment.
4. **Check the sender**: open `https://<your site>/api/push`. It should say `"ready": true`. If not, `missing` lists what Vercel doesn't have yet.
5. **In Supabase**, run [supabase/schema.sql](supabase/schema.sql) again (SQL Editor). It turns on the `pg_net` and `pg_cron` extensions; if it says it couldn't, turn them on in **Database → Extensions** and run it once more. Then, in a new query, tell the database where the sender is, with the same secret as `PUSH_SECRET`:

   ```sql
   select public.set_push_sender('https://<your site>/api/push', '<the secret>');
   ```

6. **On each phone or computer**: Settings → Notifications → This device → turn on **Pop-ups, also with the app closed**, then press **Send a test**. On an iPhone or iPad (iOS 16.4 or later): open the site in Safari → **Share → Add to Home Screen**, open Your Tasky from the Home Screen, and turn it on there.

If the test doesn't come:

- The device may not let the browser show notifications: Windows → Settings → System → Notifications; Mac → System Settings → Notifications; Android → Settings → Apps → Chrome → Notifications. Do Not Disturb and Focus modes hide them too.
- In Supabase's SQL Editor, `select status_code, content from net._http_response order by created desc limit 5;` shows the sender's last answers: `200` is fine, `401` means `PUSH_SECRET` on Vercel and the secret given to `set_push_sender` differ, `503` means Vercel's variables are missing (or the deployment is older than them).

New keys later? Change them on Vercel and in `.env.local`, then redeploy: each device picks up the new key by itself the next time the app opens on it.

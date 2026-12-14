# Your Tasky — Roadmap

The plan for building a full task manager: **website first, mobile app after**.
Time estimates are rough and assume part-time work. Features you ask for along the way get slotted into the right phase.

Legend: ✅ done · 🔜 next · ⬜ planned

---

## ✅ Phase 1 — Foundation (web MVP)  *(current)*
The basic framework everything else builds on.

- ✅ Project setup: React + Vite + TypeScript
- ✅ Login / Sign up screens with validation, show/hide password
- ✅ Tasks: create, edit, delete, mark done
- ✅ Task timeline fields: **added (given) date**, **start date**, **due (end) date**, **completed date**, last updated
- ✅ Priority (Low / Medium / High) and Status (To do / In progress / Done)
- ✅ Smart views: All, Today, Upcoming, Overdue, Completed (with counts)
- ✅ Search, filter by status/priority, sort by due date / priority / newest
- ✅ Light & dark mode, responsive layout (desktop + phone browser)
- ✅ Keyboard shortcut: `N` = new task
- ✅ Data layer split into `src/services/` so the storage can be swapped without touching the UI

**Design & polish added along the way (4 Dec 2026)**
- ✅ Renamed to **Your Tasky**; centered, animated login page with sliding Log in / Sign up tabs and password strength meter
- ✅ "Aurora" theme (ink-indigo sidebar, lavender→peach canvas, violet→pink brand gradient)
- ✅ Light/dark switch with circle-reveal animation
- ✅ Tick logo hides/shows the sidebar (remembered after refresh)
- ✅ Compact one-line toolbar on small screens; filters hide while searching
- ✅ New-task form shows the live day & time; "Today" = start now, due 11:59 PM
- ✅ Priority-coloured speed-line pattern on task cards; round edit/delete buttons on hover
- ✅ Overdue tasks pulse slowly in light red, updating live every minute
- ✅ Git repository with a commit per change

**Ideas noted for later:** theme picker in settings · keyboard shortcut to hide sidebar · overdue browser notifications · categories/tags · dashboard

> Limitation for now: accounts and tasks are saved in **this browser only** (localStorage). Phase 2 fixes that.

## 🔜 Phase 2 — Real accounts & cloud sync  *(~1–2 weeks, started 5 Dec 2026)*
- ✅ Backend chosen: **Supabase** (Postgres + auth, free tier)
- ✅ Real sign up / log in with email verification ("check your email" message)
- ✅ Tasks stored in the cloud → same tasks on every device (refreshes when you come back to the tab)
- ✅ Row-level security (each user only sees their own data) — `supabase/schema.sql`
- ✅ Falls back to browser-only mode until the Supabase keys are added
- ✅ Supabase project connected and tested: sign up + email confirmation, cloud tasks, two-account privacy test (14/14 passed)
- ✅ **Forgot password** / reset by email (tested 15 Dec 2026: email sent through Gmail, link opened on a phone, password changed)
- ✅ "Continue with Google" sign-in (Google app in Testing mode: add friends as test users until we publish it)
- ✅ Log in / sign up polish (12 Dec 2026): each box checks itself as you type (green tick, "passwords match", hints), Caps Lock warning, Google button shown straight away with an account picker, clear messages when Google is cancelled or an email link has expired, "Check your inbox" screen with an Open Gmail button, no zoom-in on phones
- ✅ **Continue as guest** (14 Dec 2026): one click, no email. A guest's tasks are saved in the cloud; a banner offers "Save account" (add name, email, password) and keeps every task. Guests are warned before logging out. Tested on the live site with Supabase "Allow anonymous sign-ins" on
  - Before a public launch: turn on CAPTCHA for sign-ins so bots can't create piles of guest accounts
- ⬜ Move tasks from browser-only mode into the cloud account
- ⬜ Profile & settings page (name, password change, delete account)
- ⬜ Live updates between open devices (Supabase Realtime)

## ⬜ Phase 3 — Organizing tasks  *(~1–2 weeks)*
- Projects / lists (e.g. Work, Personal, Study)
- Tags / labels with colors
- Subtasks & checklists inside a task
- Recurring tasks (daily, weekly, custom)
- Notes and attachments (files/links)

## ⬜ Phase 4 — Productivity views  *(~2 weeks)*
- Dashboard: today's progress, completed this week, overdue count, streaks
- Calendar view (month / week)
- Kanban board (drag tasks between To do / In progress / Done)
- Timeline view (start → due bars, Gantt-style)
- Drag-and-drop reordering

## ⬜ Phase 5 — Reminders & notifications  *(~1 week)*
- Reminder time per task
- Browser push notifications
- Email reminders / daily summary ("Your day at a glance")

## ⬜ Phase 6 — Quality & polish  *(~1 week)*
- Automated tests (Vitest for logic, Playwright for flows)
- Accessibility pass (keyboard, screen readers, contrast)
- Installable PWA + offline support
- Undo for delete / complete, toasts
- Onboarding for new users

## ⬜ Phase 7 — Launch the website  *(~2–3 days)*
- ✅ Deploy on Vercel — live at https://your-tasky.vercel.app (auto-deploys on every push to `main`; done early, 2026-12-07)
- Custom domain
- ✅ Custom email sending set up with Gmail (15 Dec 2026); move to Brevo / Resend before a real public launch (Gmail is meant for personal mail, ~500 emails a day)
- Turn "Confirm email" back on
- Error monitoring and basic analytics
- Privacy policy & terms (then publish the Google sign-in app so anyone can use it, not just test users)
- **Admin panel** at `/admin`, only for the owner: user & task counts, sign-ups over time, list of users, delete/help an account
  - Locked by the database itself (admin role + security rules), not just a hidden page
  - Account actions run in a small server function, so the Supabase service key never ships in the website
  - Until then, the Supabase dashboard is the admin panel

## ⬜ Phase 8 — Mobile app  *(~3–4 weeks)*
- **React Native + Expo** (reuses our TypeScript types, services and logic)
- Same account and data as the website (via the Phase 2 backend)
- Native push notifications, home-screen widget, quick-add
- Publish to Google Play and the App Store

## ⬜ Phase 9 — Later ideas
- Share lists / assign tasks to other people (collaboration)
- Natural-language quick add ("Call mom tomorrow 6pm #personal !high")
- AI helper: break big tasks into steps, plan my day
- Google Calendar sync, time tracking / Pomodoro timer

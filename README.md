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
  utils/              Date formatting, view filters and sorting
  components/         Sidebar, TaskItem, TaskModal, Logo
  pages/              AuthPage (login/sign up), TasksPage (main app)
  styles.css          Design tokens + all styles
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

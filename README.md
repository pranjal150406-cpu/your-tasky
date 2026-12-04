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
  services/           Data layer (auth + tasks). Swap these for a real backend later.
  context/            Auth and theme (light/dark) state
  hooks/useTasks.ts   Loads and changes the current user's tasks
  utils/              Date formatting, view filters and sorting
  components/         Sidebar, TaskItem, TaskModal, Logo
  pages/              AuthPage (login/sign up), TasksPage (main app)
  styles.css          Design tokens + all styles
```

> For now, accounts and tasks are stored in the browser (localStorage) on this device only.

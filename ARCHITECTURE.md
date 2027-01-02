# How Your Tasky is built

A beginner-friendly tour of the app: what each part does, where it lives, and how the parts work together.

Written in December 2026. The links point at exact lines, and those can drift a little as the code changes: if a link lands a few lines off, the thing it names is close by.

## 1. The big picture: a restaurant

Think of Your Tasky as a restaurant:

| In the restaurant | In Your Tasky | Where in the code |
|---|---|---|
| The dining room: tables and menus you see | The screens and buttons | [src/pages/](src/pages/), [src/components/](src/components/) |
| The waiter's notepad: what's on your table right now | What the app remembers while it's open | [src/hooks/](src/hooks/), [src/context/](src/context/) |
| The waiters, the only staff allowed into the kitchen | The code that talks to the outside | [src/services/](src/services/) |
| The doorman who checks your membership card | Logging in | Supabase Auth |
| The kitchen and pantry | The database where everything is kept | Supabase (Postgres) |
| The house rules on the kitchen wall ("only serve each guest their own order") | Tables and safety rules | [supabase/schema.sql](supabase/schema.sql) |
| The kitchen loudspeaker ("your teammate just handed in a task!") | Live updates | Supabase Realtime |
| The building the restaurant rents | Where the website lives | Vercel |
| A buzzer that still goes off after you've left | Pop-ups while the app is closed | [api/push.ts](api/push.ts) + [public/sw.js](public/sw.js) |
| A photo of your order in your pocket, for when the restaurant is closed | Your personal tasks and your chats without internet | [savedTasks.ts](src/services/savedTasks.ts) + [savedChats.ts](src/services/savedChats.ts) + [public/sw.js](public/sw.js) |

There's one extra case. If no kitchen is connected (no Supabase keys in .env.local), the waiters write orders in their own notebook instead: the browser's localStorage. That's "browser-only mode".

**The key idea: each layer only talks to the layer next to it.** Screens never talk to the database. They ask hooks, hooks ask services, and services ask Supabase. If you ever change kitchens, only the waiters need retraining.

## 2. Tech stack

| Tool | What it does here |
|---|---|
| **React 19** | Builds the screen out of small pieces called components. When data changes, React redraws only what changed. |
| **TypeScript** | JavaScript with labels on data ("a Task has a title, a status…"). It catches mistakes before the app runs. |
| **Vite** | `npm run dev` runs the app on your computer and reloads it when you save. `npm run build` packs it into dist/ for the web. |
| **React Router** | Reads the address bar and picks what to show: `/` for Personal, `/team/...` for Team mode, `/settings`, `/join/<code>` for invites. |
| **Plain CSS** | All the styling is in one file, [styles.css](src/styles.css), including light/dark and the teal Team colours. |
| **lucide-react** | The icons. |
| **Supabase** | A ready-made backend: **Auth** (email, Google, guest), **Postgres database**, **Storage** (uploaded files) and **Realtime** (live updates, green online dots). The app reaches it through the `@supabase/supabase-js` library. |
| **pg_cron + pg_net** | Two add-ons inside the database. pg_cron is a clock that runs a job every minute (reminders, "due soon"). pg_net lets the database call a web address (the pop-up sender). |
| **Vercel** | Hosts the website. Each push to `main` on GitHub rebuilds it and puts it live on your-tasky.vercel.app. It also runs api/push.ts as a small server function. |
| **web-push** | The library api/push.ts uses to sign and lock pop-up messages. |
| **PWA (service worker + manifest)** | Lets you install the app on a phone's home screen, opens it without internet, and shows pop-ups when the app is closed. |

## 3. Folder by folder

**The top level**
- [index.html](index.html): the one HTML page. It's nearly empty, and React fills in `<div id="root">`. A tiny script also picks the right colours before anything shows.
- [package.json](package.json): the list of libraries plus the `dev` and `build` commands.
- [vercel.json](vercel.json): one rule. Every address except `/api/...` goes to index.html, so React Router can handle it.
- .env.local: your private settings (Supabase address and key, push keys). Git never saves it. [.env.example](.env.example) shows the names.
- [README.md](README.md) has the setup steps, and [ROADMAP.md](ROADMAP.md) has the plan and what's done.
- dist/ and node_modules/ are made by tools. Never edit them.

**[src/](src/): the app itself**
- [main.tsx](src/main.tsx): the front door. It starts React and wraps the app in Theme, Auth and Router. These "providers" are things every page can reach.
- [App.tsx](src/App.tsx): the traffic controller. It lists the addresses and which page each one shows. If you're not logged in, you go to the login page.
- [types.ts](src/types.ts) describes the shape of the data (Task, Team, User…). [constants.ts](src/constants.ts) holds fixed values like labels and the 500-character name limit.

**[src/pages/](src/pages/): whole screens**
- [TasksPage.tsx](src/pages/TasksPage.tsx) is **the most important file** (about 2,000 lines). After login, almost everything is drawn here: Personal tasks, Team pages, Chats and Settings. It's one page on purpose: switching between Personal and Team keeps the sidebar and the loaded tasks.
- The other pages: [AuthPage.tsx](src/pages/AuthPage.tsx) (log in / sign up), [JoinPage.tsx](src/pages/JoinPage.tsx) (invite links), and the forgot-password and reset-password pages.

**[src/components/](src/components/): the pieces screens are made of**
- [TaskModal.tsx](src/components/TaskModal.tsx) is the "New task / Edit task" window: a card in the priority's colour, where you type the name and the details, and under it who, when, whether it comes again ([RepeatPicker.tsx](src/components/RepeatPicker.tsx), section 11) and the reminders ([Reminders.tsx](src/components/Reminders.tsx)). [TaskItem.tsx](src/components/TaskItem.tsx) is one personal task card. TeamTaskItem and TeamTaskList are the Team versions. [TaskText.tsx](src/components/TaskText.tsx) is the name and details on both kinds of card ("Show more"), and [TeamTaskDetails.tsx](src/components/TeamTaskDetails.tsx) is the window with all of a team task and its files. [FilterMenu.tsx](src/components/FilterMenu.tsx) is the frosted-glass filter menu over both lists ([PriorityFilter.tsx](src/components/PriorityFilter.tsx) is the priority one).
- Also: Sidebar (its icon for Today, a calendar with the day’s number, is drawn by us: [TodayIcon.tsx](src/components/TodayIcon.tsx)), ModeSwitch (the Personal/Team switch), TeamPage, ChatPage + ChatView, NotificationBell with [NotificationList.tsx](src/components/NotificationList.tsx) (its coloured boxes), SettingsPage, Reminders, and Toast (the Undo note at the bottom).
- On All tasks the finished ones are in a green box of their own under the open ones: [DoneBox.tsx](src/components/DoneBox.tsx). It shows the newest three, and "Show all" opens the rest.
- In a task's window a row slides to its new height when something in it opens, changes or closes: [SmoothHeight.tsx](src/components/SmoothHeight.tsx). The browser can't slide to a height it works out by itself, so this measures the box right before React changes it and right after, and slides between the two numbers. It's a class, because only a class is told "right before" (`getSnapshotBeforeUpdate`).
- Two things keep long lists quick. A card is only drawn again when something on it changed (`memo` in TaskItem and BigCard), so its buttons always get the same functions (`cardButtons` in TasksPage). And in [styles.css](src/styles.css) a rule with `:has()` never ends in `*` or only in `:not(…)`: with one of those, Chrome works out the whole page again whenever anything comes or goes.
- Today, Upcoming, Overdue and Completed have a colour and two looks of their own: [DayTop.tsx](src/components/DayTop.tsx) is the coloured top and [DayLine.tsx](src/components/DayLine.tsx) the line under it with the tasks on it, [BigCard.tsx](src/components/BigCard.tsx) is a task as a big colour card, [LookSwitch.tsx](src/components/LookSwitch.tsx) is the switch between the two, and [NothingHere.tsx](src/components/NothingHere.tsx) is the drawing on an empty page. TasksPage writes the page and the look on the outermost box (`data-page`, `data-look`); from these, styles.css gives the sky behind the big cards and the left bar their colours (“The sky, and the left bar”). They're registered as colours there (`@property`), so on a computer the browser can melt one page's into the next. The last part of styles.css is for dark mode: it makes every button's box lighter than what's behind it (`--btn-face`, `--btn-edge`).
- Without internet: [OfflineBar.tsx](src/components/OfflineBar.tsx) is the thin bar at the top, and [OfflineTeam.tsx](src/components/OfflineTeam.tsx) is the picture on Team's pages (all but the chats), with the two islands and the plane.
- While something loads: [Skeletons.tsx](src/components/Skeletons.tsx) has the pale shapes (a “skeleton”) that stand on a page until its tasks, chats or people are there. They're made of the real cards' own boxes, so they have the page's colours by themselves, and nothing jumps when the real ones come. They wait a second before they come, as most things are there sooner, and shapes that are there for a blink only flicker. Once they're there, they stay for at least half a second: `useSteady` in [useShapes.ts](src/hooks/useShapes.ts) holds back what has just loaded for that long. If it takes more than two seconds, [TaskyWaits.tsx](src/components/TaskyWaits.tsx) lets Tasky wait with you: he peeks over the first card (in a chat: over the box you write in), hops onto it, and says what's on its way. He hears it from the shapes: each one can say what it's waiting for (`waitFor`, also in useShapes.ts).
- On phones, the top of a page turns into a small bar while you scroll down. [PhoneBar.tsx](src/components/PhoneBar.tsx) is the bar’s back. [phoneTop.ts](src/utils/phoneTop.ts) measures once where the picture, the name and the buttons stand, and works out how each of them looks at every place of the page. The browser itself plays that along with your finger (a “scroll timeline”), so it stays smooth while the app is busy. What stays at the top is `position: sticky` in styles.css (“Phones: the top turns into a small bar”).
- On phones, a finger from right to left goes to the next page, and from left to right brings the left bar. [usePageSwipe.ts](src/hooks/usePageSwipe.ts) follows the finger and moves the page with it; up and down it leaves to the browser (`touch-action` in styles.css). [turnPage.ts](src/utils/turnPage.ts) slides the next page in: the browser takes a picture of the old one, and moves that and the new page side by side (a “view transition”, like the circle when you switch between light and dark).
- Where Back leads on a phone is in [usePhoneBack.ts](src/hooks/usePhoneBack.ts). The browser remembers every step you make, and Back goes through them one by one. On a phone the app keeps that list as short as [All tasks, this page, what’s open over it], so there are no old pages to come back to. It puts the list right a moment after each page change, without anything moving on the screen.
- The tour for new people: [Tasky.tsx](src/components/Tasky.tsx) is the logo with eyes, arms and legs, and [Tour.tsx](src/components/Tour.tsx) is what happens on the screen: the haze with a hole where the light is, his hops and his speech bubble. It looks for each button on the page by itself, so the buttons know nothing about the tour. What he says is in [tourNotes.ts](src/utils/tourNotes.ts), one line per note: to add one, add a line there.

**[src/hooks/](src/hooks/): the memory and behaviour behind the screens**

A hook is a reusable bundle of "remember this, and here's how to change it."
- [useTasks.ts](src/hooks/useTasks.ts) holds your personal task list, loads it, and offers `createTask`, `updateTask` and `deleteTasks`. It starts with the copy kept on your device, so your tasks are there at once (section 7).
- useTeams, useTeamTasks, useTaskChat, useDmChats, useNotifications and useReminders do the same job for the other features.
- useInternet says whether there's internet, so any screen can ask.
- For the chats without internet (section 7): useKept gives the lists that are kept on this device, useKeptChats keeps the newest chats ready, useWaitingMessages sends what you wrote, and useReadLater tells the server what you've read.
- Some only help the screen: useClosing (windows fade out), useListMotion and useNotificationMotion (cards and notifications slide), useUndoDelete, useBackCloses (the phone's Back button closes a window), usePhoneBack (and then goes to All tasks), usePageSwipe (a finger goes to the next page, or brings the left bar), useTour (when the tour comes, and when it's over), useShapes (when pale shapes come and go, so they never flicker, and cards that take their place fill up; and what Tasky waits for with you).

**[src/context/](src/context/): things the whole app shares**
- AuthContext knows who is logged in. ThemeContext knows light or dark.

**[src/services/](src/services/): the only code that talks to the outside**
- [supabase.ts](src/services/supabase.ts) opens the one connection to Supabase. If there are no keys, it's `null` and the app uses browser-only mode.
- [tasks.ts](src/services/tasks.ts) saves and loads personal tasks. It has two versions with the same functions, one for the cloud and one for localStorage.
- The rest, one per feature:
  - auth.ts: log in, guest, password, delete account. google.ts: "Continue with Google" (section 9)
  - teams.ts and teamTasks.ts
  - taskChat.ts and dmChat.ts: chats. openedChats.ts: the ones you know, so they're there at once. savedChats.ts: the same on this device. waitingMessages.ts: what you wrote, until the server has it (all in section 7)
  - taskFiles.ts and fileUploads.ts: files
  - notifications.ts, reminders.ts
  - presence.ts: the green online dots
  - push.ts, install.ts
  - internet.ts: is the server really there? savedTasks.ts, savedChats.ts and keepApp.ts: what's kept on this device for when it isn't
  - tour.ts: which notes of the tour each person has seen, on this device
  - lastPage.ts: the list you were on, its order and look, and the menu's width, so the app opens where you left it
  - storage.ts: a tiny wrapper around localStorage

**[src/utils/](src/utils/): small helper functions that remember nothing**
- [taskFilters.ts](src/utils/taskFilters.ts) decides which list a task belongs to (Today, Upcoming, Overdue…) and sorts tasks. [dayPages.ts](src/utils/dayPages.ts) puts them under their days, says what stands beside each one on the line, and counts them for the coloured tops. dates.ts writes dates in friendly words. reminders.ts works out when a reminder goes off and says it in words, repeat.ts works out when a task that repeats comes again (section 11), and zones.ts knows what the clock on the wall shows in any time zone (section 10). Fun ones: confetti.ts, circleReveal.ts (the theme-switch animation) and taskyHop.ts (how Tasky hops; tourPlace.ts finds him a place where he covers nothing you should see).

**[api/push.ts](api/push.ts)**: the only server code in the project. It's a Vercel Function: the database tells it "send this pop-up", and it passes the message to Google, Apple and the others.

**[public/](public/)**: copied to the website as-is. sw.js is the service worker, a small program the browser keeps beside the app: it opens the app without internet, shows pop-ups, and opens the app when you tap one. manifest.webmanifest and icons/ give the name and icon for "Add to Home Screen".

**[supabase/schema.sql](supabase/schema.sql)**: the whole database in one file (about 5,000 lines): tables, rules, automatic actions and functions. You run it in Supabase's SQL Editor, and running it again is safe.

**[scripts/chat-lines.mjs](scripts/chat-lines.mjs)**: a small tool that made a line pattern for the chat list. It isn't part of the running app.

## 4. The database (schema.sql)

A **table** is like a spreadsheet, with rows and columns. Most tables have a column that **points at a row in another table**. For example, `tasks.user_id` points at the account that owns the task.

Two phrases come up a lot:
- **`on delete cascade`** means "if the thing I point at is deleted, delete me too." Delete an account, and its tasks go with it.
- **`on delete set null`** means "keep me, but forget who it was." A chat message stays after its sender deletes their account.

Here's every table as a family tree. An indented table belongs to the one above it:

```
auth.users                 every account (made by Supabase itself, not by schema.sql)
│
├─ profiles                the name teammates see (filled in automatically)
│
├─ teams                   owner_id → the account that owns it
│  ├─ team_members         who is in which team
│  └─ team_invites         the team's one invite code
│
├─ tasks                   user_id → owner;  team_id → teams (empty = personal)
│  │                       repeat → when it comes again (personal tasks only)
│  │                       assignee_id → who must do it (team tasks only)
│  ├─ task_messages        the task's chat
│  │  └─ task_message_reactions
│  ├─ task_chat_reads      how far each person has read (unread counts, ✓✓)
│  ├─ task_chat_shares     "let the new person see the old chat"
│  ├─ task_files           info about uploaded files (the files sit in Storage)
│  ├─ task_reminders       ⏰ reminders: once, before it's due, every few hours, or at a time every day
│  └─ task_hides           "remove from my list" for done team tasks
│
├─ dm_chats                a personal chat between two people (user_a, user_b)
│  ├─ dm_messages
│  │  ├─ dm_message_reactions
│  │  └─ dm_message_hides  "delete for me"
│  ├─ dm_files
│  └─ dm_reads
│
├─ notifications           the bell; can point at a team, a task or a chat
├─ notification_settings   which kinds of bell notification you switched off
├─ chat_settings           "show when I've read messages"
└─ push_devices            each phone or computer that gets pop-ups

push_sender                one row: the address of api/push.ts and its password
```

**The most important table is `tasks`, and it holds both kinds of task.** The columns decide which kind a row is:

| title | user_id (owner) | team_id | assignee_id | What it is |
|---|---|---|---|---|
| Buy milk | you | empty | empty | your personal task |
| Clean kitchen | Bea | Flat chores | you | a task Bea gave you in her team |

Its other columns are:
- `title` (1–500 characters) and `description`
- `status`: todo, in_progress, submitted or done
- `priority`: low, medium or high
- `start_date` and `due_date`
- automatic times: `created_at`, `completed_at`, `submitted_at`, `updated_at`

Besides tables, schema.sql holds four other kinds of thing:
1. **Rules (Row Level Security).** Each row has its own bouncer. For tasks the rule is: "you can read a task if you own it, or if it was given to you and you're still in that team" ([schema.sql:652](supabase/schema.sql#L652)). The database checks this itself, so even someone who edits the app's code in their browser gets refused.
2. **Triggers.** These run by themselves whenever a row changes. For example, `tasks_set_timestamps` ([schema.sql:32](supabase/schema.sql#L32)) stamps the times so every device agrees. Others create bell notifications or send live updates.
3. **Functions the app calls by name**, called RPCs. They work like ready-made orders: `create_team`, `join_team`, `team_tasks`, `send_task_message`, `my_notifications`… Most team and chat features use these instead of reading tables directly, so all the checks stay in one place.
4. **Storage and timed jobs.** The `task-files` bucket holds the actual files, and pg_cron runs a job every minute.

## 5. One action, end to end: adding a task

Let's follow "Buy milk, due tomorrow" from the click back to the screen.

**On the screen**
1. On All tasks you click **+ New task** ([TasksPage.tsx:1468](src/pages/TasksPage.tsx#L1468)) or you press **N** on any of your lists ([TasksPage.tsx:1016](src/pages/TasksPage.tsx#L1016)). That sets `modalTask` to `'new'`. React notices the change and draws the TaskModal window ([TasksPage.tsx:1811](src/pages/TasksPage.tsx#L1811)).
2. You type. The window keeps your text in its own memory (`useState`). Nothing has gone to the database yet.
3. You press **Add task**, and `submit()` runs ([TaskModal.tsx:402](src/components/TaskModal.tsx#L402)). First `check()` looks for the first thing that's wrong, from top to bottom: no name, a due date before the start date, a reminder that can't go off, or only a name and nothing else. If there's one, the window says it, and that place stands out until you've put it right. If all is well, the button greys out so you can't save twice. Then it calls `onSave` with a tidy object: `{ title: 'Buy milk', status: 'todo', priority: 'medium', dueDate: … }`.

**In the memory layer**
4. TasksPage gave the window that `onSave` function ([TasksPage.tsx:1831](src/pages/TasksPage.tsx#L1831)). For a new task, it gets the card animation ready, then calls `createTask(input)`.
5. `createTask` lives in [useTasks.ts:249](src/hooks/useTasks.ts#L249). It notes "a save is on its way", so a background reload can't hide your new task for a moment. Then it asks the service to save it.

**The waiter walks to the kitchen**
6. `taskService.create` runs ([tasks.ts:187](src/services/tasks.ts#L187)). It's the cloud version because your Supabase keys exist; that choice is made once, at [tasks.ts:212](src/services/tasks.ts#L212). It renames the fields to the database's style (`dueDate` becomes `due_date`), then runs:
   ```ts
   client.from('tasks').insert(row).select().single()
   ```
   In words: "add this row to tasks, then send me back the saved row."
7. supabase-js turns that into a web request (`POST …supabase.co/rest/v1/tasks`). It attaches your login token, which proves who you are.

**In the kitchen (Supabase)**
8. Supabase reads the token and knows it's you. Then the database:
   - gives the task a new random `id`, and sets `user_id` to you (`default auth.uid()`)
   - checks the house rules: the title is 1–500 characters, the status and priority are allowed values, and you may only add tasks for yourself (team tasks only in a team you own; [schema.sql:660](supabase/schema.sql#L660))
   - runs the trigger that stamps `created_at` and `updated_at`
   - saves the row and sends it back

**Back to the screen**
9. The service turns the row back into the app's shape (`fromRow`, [tasks.ts:104](src/services/tasks.ts#L104)). The hook adds it to the list: `setTasks(prev => [...prev, task])`.
10. Any reminders you set are saved next. Then the window fades out.
11. The list changed, so React redraws the page. TasksPage keeps only the tasks for the list you're on (Today, Upcoming…), sorts them ([TasksPage.tsx:983](src/pages/TasksPage.tsx#L983)), and draws one TaskItem card for each.
12. `landed()` ([TasksPage.tsx:1080](src/pages/TasksPage.tsx#L1080)) finishes the job:
    - If the task shows on this list, its card glows and the page scrolls to it.
    - If it doesn't (you're on Today and it's due tomorrow), a note says "Added to Upcoming (due …)" with a **Show** button.

**If something goes wrong:** `fail()` ([tasks.ts:147](src/services/tasks.ts#L147)) turns database error codes into plain words, like "Can't reach the server…". The error travels back up to the window, which shows it and turns Save back on. Your typed text is still there.

**Your other devices:** personal tasks aren't sent live. Your phone sees the new task the next time it reloads the list, when you switch back to the app or once a minute. Team tasks and chats are different: the database announces changes over Realtime, so other people see them right away.

**Browser-only mode:** with no keys, step 6 uses the local version instead. It adds the task to localStorage (under the key `tm.tasks`), and the kitchen is never visited.

## 6. How the parts connect

```
┌───────────────────────────────┐
│  VERCEL  (the building)       │
│  hosts the website files      │
└───────────────┬───────────────┘
                │  your browser downloads the app
                ▼
┌───────────────────────────────┐
│  YOUR BROWSER / PHONE         │
│                               │
│  pages/ + components/         │  ← what you see and click
│          │       ▲            │
│          ▼       │            │
│  hooks/ + context/            │  ← what the app remembers
│          │       ▲            │
│          ▼       │            │
│  services/                    │  ← the only code that talks outside
└──────────┬───────▲────────────┘
           │       │
    asks   │       │  answers, and live news (Realtime)
  (HTTPS)  │       │
           ▼       │
┌──────────────────┴────────────┐
│  SUPABASE  (the kitchen)      │
│  Auth       who you are       │
│  Database   tables + rules    │
│  Storage    uploaded files    │
│  Realtime   live updates      │
│  pg_cron    every-minute jobs │
└───────────────────────────────┘
```

Pop-ups with the app closed (the buzzer) take a different road:

```
something new for the bell (a hand-in, a chat message, a reminder…)
        │   the database calls out (pg_net)
        ▼
Vercel: api/push.ts        signs and locks the message
        │
        ▼
Push service               Google, Apple, Mozilla or Microsoft
        │                  wakes your device, even with the app closed
        ▼
public/sw.js               shows the pop-up; tapping it opens the app
```

## 7. When there's no internet, or it's slow

Personal works without internet: you see your tasks and can change them. In Team your chats do: you can read them, and write. Team's other pages need internet. Five things are on your device for that, and different parts look after them:

| What | Who keeps it | When it's renewed |
|---|---|---|
| The app itself (the page, its code and its styles) | The service worker, [public/sw.js](public/sw.js) | Each time you open the app with internet |
| Your personal tasks | [savedTasks.ts](src/services/savedTasks.ts), in the browser's storage | Each time the list loads or changes |
| What you changed meanwhile | [waiting.ts](src/services/waiting.ts), in the browser's storage | It goes once the server has it |
| Your chats: their lists, and the newest 50 messages of the chats you opened and of the 20 newest | [savedChats.ts](src/services/savedChats.ts), in the browser's storage | Half a second after something in them changes |
| What you wrote meanwhile | [waitingMessages.ts](src/services/waitingMessages.ts), in the browser's storage | It goes once the server has it |

**Opening the app**

Nothing waits for something it doesn't need:
1. **Who you are.** The login kept in your browser says whose page it is, so the page stands there at once ([AuthContext.tsx](src/context/AuthContext.tsx), `opensAtOnce`). The server is asked meanwhile. If it says the login has ended (you pressed "Log out everywhere" on another device), the log-in page comes, and the copy of your tasks goes.
2. **Your tasks.** useTasks shows the copy and loads the newest at the same time. Once they're there, only what's different changes: a card slides in or out, and the others stay where they are. If the copy is more than two minutes old and the newest take more than a second, a small note says so: "From 2 hours ago · updating…".
3. **You change something meanwhile.** It shows at once and is sent, as always. A list that comes while a change is on its way may not have it yet, so it isn't used; it's loaded once more, right after. Only the fields you changed are sent, so an old copy never writes over something newer.
4. **Team's pages don't start with a copy:** old steps could mislead you. (Without internet, the lists of chats are shown from one: see below.) There the pale shapes come after a second and stand until the real thing is there, and after two seconds Tasky waits with you.

**Opening a chat again**

A chat you know is there as soon as you tap it:
1. **What's kept.** The newest 50 messages of each chat you opened stay in the app's memory ([openedChats.ts](src/services/openedChats.ts)), and a copy of them on the device ([savedChats.ts](src/services/savedChats.ts)). Three seconds after the lists of chats have come, [useKeptChats.ts](src/hooks/useKeptChats.ts) also loads the 20 chats with the newest messages, quietly and one after the other. So they're there although you haven't opened them here yet. The next time it only asks for those with something new in them, and once a day for all 20, in case an older message was changed or deleted while the app was closed. All of it goes when you log out.
2. **It stays fresh.** The app hears live news from the database anyway: a new message, a reaction, one changed or deleted. openedChats listens too and puts it into the kept chats. If the connection breaks, some news may be lost. From then on the kept chats count as “behind” and get no new messages, so there's never a gap in them.
3. **You open it.** [useTaskChat.ts](src/hooks/useTaskChat.ts) shows the kept messages and asks for the newest at the same time. Then only what's different changes (`withNewest` in [chat.ts](src/utils/chat.ts)). If something is missing and takes more than a second, the top of the chat says “Updating…”.
4. **The last screen first.** [ChatView.tsx](src/components/ChatView.tsx) draws as many messages as fit on the screen, and the others right after, above them. So a long chat opens as fast as a short one, also on a slow phone.

**Opening the app without internet**
1. The browser asks the service worker for the page. The service worker always asks Vercel first, so with internet you get the newest version. It uses the kept page only if there's no answer (or none within 4 seconds).
2. The app starts and asks the server a tiny question: "are you there?" ([internet.ts](src/services/internet.ts)). It doesn't trust the browser's own word for it: a phone can be on a café's Wi-Fi that leads nowhere.
3. No answer? Then your tasks stay the copy, and TasksPage shows the bar with the time it was made. In Team mode, OfflineTeam takes the page's place, with a button to your chats.
4. While you're offline, it asks again every 5 seconds. As soon as there's an answer, everything loads again by itself.

**Changing tasks offline**
1. A change doesn't touch the copy. It goes on a waiting list with one entry for each task: a new task, the fields you changed, or "deleted". The page shows the copy with that list on top (`withWaiting`), so it's still there after a reload.
2. When there's internet again, the list of tasks loads first, and then [useTasks.ts](src/hooks/useTasks.ts) sends what waits. An entry only leaves the list once the server has answered.
3. A new task gets its id on your device. If the answer gets lost and it's sent again, the database sees the same id, so there's never a second one.
4. Two devices changed the same task? Only the fields you changed are sent, so a new name from one and a new date from the other both stay. For the same field, the change that arrives last wins. A task deleted on another device stays deleted, and the app says so.
5. A change that gets no answer while you seemed to be online goes on the same list, so it isn't lost.

The browser can't send anything while the app is closed: the changes go the next time you open it with internet. The database sets the times "Added" and "Completed" itself, so they become the moment of sending.

**Chats without internet**
1. **The lists.** [useKept.ts](src/hooks/useKept.ts) gives the page your teams, tasks and chats as they were kept on the device, until the server has said something. The page never draws a conclusion from them: only the server's own list can say "that task isn't there any more".
2. **Writing.** Every message is first noted on the device, also with internet, and then sent. So none is lost: not without internet, not when you close the chat, and not when you close the app. In each chat they go one after the other, in the order you wrote them. One that has to wait has a small clock, and goes by itself once there's internet, whichever page is open.
3. **Never twice.** Sometimes a message arrives, but the answer gets lost on its way back. To the server a second one would look like a new message. So before it goes again, the app loads the chat's newest messages and looks whether it's there.
4. **The red numbers.** Read a chat without internet, and its number goes at once. The server hears it when you're back online, but not if something newer has come in: that's still to be read ([useReadLater.ts](src/hooks/useReadLater.ts)).
5. Files, reactions, changing and deleting messages need internet, and say so when you try.

**A few details**
- Your login runs out after an hour and is then renewed on the server. Without internet that can't be done, so the app goes by the login that's kept in the browser, and renews it as soon as it can.
- If the connection drops for a second or two (Wi-Fi to mobile data), nothing changes on the page: it asks twice before it says you're offline.
- Logging out takes the copies (and what waits) off the device, also without internet, so the next person at that computer finds neither your tasks nor your chats. If something still waits to be sent, it asks you first.

## 8. How Undo works

Delete a task or clear a notification, and it leaves the screen at once. But the database hasn't heard about it yet.

1. [useUndoDelete.ts](src/hooks/useUndoDelete.ts) puts it on a small waiting list. The page hides what's on that list, and [Toast.tsx](src/components/Toast.tsx) shows the note with **Undo** for 6 seconds.
2. **Undo** only takes it off the waiting list, so it shows again. Nothing was sent, so nothing has to be repaired.
3. After the 6 seconds, the delete is really sent. If that fails, it comes back and a message says why.
4. It's also sent when another note takes its place, when you log out, and when you close or reload the page. For that last one, the browser is told to finish the request even if the page is gone (`keepalive`, in [supabase.ts](src/services/supabase.ts)).

Tasks wait one at a time: a new delete sends the one before. Notifications join: clear five, and one Undo brings back all five.

## 9. Logging in with Google

Google says who you are, and Supabase lets you in. The app carries the message from one to the other ([google.ts](src/services/google.ts)):

1. You press **Continue with Google**. The app makes two random numbers, keeps them in the browser, and sends you to Google's page with them.
2. You pick your account there. Google sends you back to the app, to `/login/google`, with an **ID token**: a short note that says who you are, signed by Google.
3. The app takes the token out of the address bar at once, and looks at the first number (the **state**): is this the answer to what this browser asked? If not, it isn't used. So nobody can send you a link that logs you in to *their* account.
4. [auth.ts](src/services/auth.ts) hands the token to Supabase (`signInWithIdToken`). Supabase checks Google's signature and the second number (the **nonce**), so a token that somebody copied is of no use. Then you're logged in, as with an email and a password.

This way of logging in is a standard called **OpenID Connect**. Until 1 January 2027 it went by way of Supabase, and Google's page said "Sign in to …supabase.co": Google names the address it sends people back to. Now that's the app's own. Google only goes back to addresses on its list (README, "Continue with Google"). On any other, like a preview on Vercel, the app still goes by way of Supabase.

## 10. A reminder every day at 8:00

Take "Start studying", Monday to Friday at 8:00. The database keeps only that: the time, the days and your **time zone** (`daily_at`, `daily_days` and `zone` in `task_reminders`). When it goes off next isn't saved; it's worked out whenever it's needed.

1. Every minute, pg_cron runs a job in the database (`make_due_notifications`). For each daily reminder it works out the last time it should have gone off (`reminder_day_time`).
2. If that's newer than the last time it did, a line goes into `notifications`. That one line is the bell, the box in the corner and the pop-up on your phone.
3. The next day the same line comes back, unread, instead of a second one. So the bell doesn't fill up.
4. The app works out the next time too, to write "Next: tomorrow" ([reminders.ts](src/utils/reminders.ts)). Both count by the clock on the wall, not in hours: "every 24 hours" would be an hour off once the clocks change in summer.
5. It's quiet before the day the task starts, after it's due, and while it's ticked done. (On a task that repeats it goes on until you tick it, and after the tick it's there for the next one.)

## 11. A task that comes again

Take "Gym", every Saturday at 18:00. There is **one** row in `tasks` that lives on, and its column `repeat` holds the rule: the days, and your time zone. (The 18:00 is simply its due date's.) The next ones aren't saved anywhere; the next date is worked out at the tick.

1. You tick it. `tickRepeat` in [TasksPage.tsx](src/pages/TasksPage.tsx) asks [repeat.ts](src/utils/repeat.ts) for the next date: the first of its days after this one that's still to come. Two weeks late gives one next date, not two.
2. The row gets the new dates and stays open. A **finished copy** of this one, without the rule, goes into the green box and Completed.
3. In the database a trigger (`tasks_next_turn`) notices that the row moved on: its reminders start again for the new date, what the bell said about the old one counts as read, and of each such task only the newest 60 finished copies stay.
4. Undo, or unticking the newest copy, puts back the dates from before (the rule remembers them in `last`) and takes the copy away.

Why the tick makes the next one, and not the clock: nothing piles up while you're away (you'd come back to ten times "Gym"), and it works without internet. What's sent are the new dates themselves, never "one further", and the copy's id is made from the task's id and the date (`finishedId`). So a tick that is sent twice, or on two devices, still counts once: it's **idempotent** (doing it again changes nothing).

# Your Tasky — Roadmap

The plan for building a full task manager: **website first, mobile app after**.
Time estimates are rough and assume part-time work. Features you ask for along the way get slotted into the right phase.

Legend: ✅ done · 🔜 next · 🟡 partly done / being tested · ⬜ planned

---

## ✅ Phase 1 — Foundation (web MVP)
The basic framework everything else builds on.

- ✅ Project setup: React + Vite + TypeScript
- ✅ Login / Sign up screens with validation, show/hide password
- ✅ Tasks: create, edit, delete, mark done
- ✅ Task timeline fields: **added (given) date**, **start date**, **due (end) date**, **completed date**, last updated
- ✅ Priority (Low / Medium / High) and Status (To do / In progress / Done)
- ✅ Smart views: All, Today, Upcoming, Overdue, Completed (with counts). Today = what is due today (since 21 Dec 2026: a task that only starts today and is due later is in Upcoming only)
- ✅ Search, filter by status/priority, sort by due date / priority / newest
- ✅ Light & dark mode, responsive layout (desktop + phone browser)
- ✅ Keyboard shortcut: `N` = new task
- ✅ Data layer split into `src/services/` so the storage can be swapped without touching the UI

**Design & polish added along the way (4 Dec 2026)**
- ✅ Renamed to **Your Tasky**; centered, animated login page with sliding Log in / Sign up tabs and password strength meter
- ✅ "Aurora" theme (ink-indigo sidebar, lavender→peach canvas, violet→pink brand gradient)
- ✅ Light/dark switch with circle-reveal animation
  - 17 Dec 2026: button moved to the **top-right corner** (same spot as on the log-in page; on phones right after the "+" button). Faster (0.45 s, moving from the first frame, no slow start). Going dark, the dark grows out of the button; going back to light it's the reverse, a **"curtain"**: the dark shrinks back into the button
- ✅ Tick logo hides/shows the sidebar (remembered after refresh)
- ✅ Compact one-line toolbar on small screens; filters hide while searching
- ✅ New-task form shows the live day & time; "Today" = start now, due 11:59 PM
- ✅ Priority-coloured speed-line pattern on task cards; round edit/delete buttons on hover
- ✅ Overdue tasks pulse slowly in light red, updating live every minute
- ✅ Git repository with a commit per change

**Ideas noted for later:** theme picker in settings · keyboard shortcut to hide sidebar · overdue browser notifications · categories/tags · dashboard

> Limitation for now: accounts and tasks are saved in **this browser only** (localStorage). Phase 2 fixes that.

## 🟡 Phase 2 — Real accounts & cloud sync  *(started 5 Dec 2026, mostly done)*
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
- ✅ Profile & settings (built 18 Dec 2026, `schema.sql` run the same day; tested on the live site 20 Dec 2026). A **Settings page** (your name at the bottom of the sidebar, with a gear; `/settings`, or `/team/settings` in Team mode so the colours stay) replaces the "Your profile" window:
  - **Profile**: your name (teammates see it), your email, and how you log in (email and password / Google / guest)
  - **Appearance**: Light / Dark / **Match my device** (follows the phone's or computer's own setting, also when it changes by itself). New visitors start on Match my device
  - **Password**: change it (the current one is checked first; "Forgot it? Email me a reset link"). Google accounts can add a password; guests get "Save account"
  - **Logged-in devices**: **Log out everywhere** (other devices are logged out the next time they open the app, with a note saying why)
  - **Delete account** (type DELETE): your personal tasks, your name and your place in your teams go; tasks a team owner gave you stay with them. Not while you own a team: **hand it over** to a member first (they become the owner, with the invite link and every task given in the team; you stay in as a member), or delete it (decided 18 Dec 2026). Settings lists the teams you own, each with an **Open team** link
  - **Hand over** (18 Dec 2026, picked from a preview): one button, in the "Team owner" box on the team's page (only once someone else is in the team), not one next to every member. It opens a window: pick the new owner, read "Only <name> can make you the owner again", press **Make <name> the owner**
- ⬜ Live updates between open devices (Supabase Realtime). Team mode needs this, so it gets built there

## 🔜 Phase 3 — Team mode  *(started 14 Dec 2026, ~4–6 weeks part-time)*
Give tasks to friends, they do them, you check them. Planned together on 14 Dec 2026.

**How it works**
- **Two modes**: a switch at the top of the sidebar, **Personal** (your own tasks, violet colours) and **Team** (teal colours).
- **Teams**: anyone can create a team and becomes its **owner**. You can be in several teams (your own, and friends' ones).
- **Invite link**: one link per team (decided 14 Dec 2026): the owner shares it (e.g. on WhatsApp), people join once, then get as many tasks as the owner gives. Whoever opens it joins as a **member**, with an account, with Google, or as a guest (guests are asked for a name first, so the owner knows who they are). The owner can switch the link off, make a new one, or remove a member.
- **Only the owner gives tasks**, each one to a member.
- **A task's life**: To do → In progress → **Submitted** ("I've finished, please check") → **Done**
  - The member moves it through To do / In progress / Submitted, adds files and chats. They can't change the title, details or due date, or delete it.
  - **Only the owner can mark it Done**, or send it back to In progress.
  - No due date: it stays open until the owner marks it Done.
  - Due date passed and not Done: it shows **Overdue**, unless the member submitted before the deadline: then it shows "Submitted · waiting for your check" (decided 14 Dec 2026). Submitted after the deadline shows "Submitted late".
- **Files**: PDFs, pictures, Word, Excel, PowerPoint and text files (up to 10 MB each) on a task, both the owner's instructions and the member's finished work. PDFs, pictures and text open in the app; only the people on that task can open them.
- **Chat**: a **task chat** (owner + the member doing it) and **personal chats** between any two people in the same team. Messages appear live, no refresh.
- **Notifications**: 🔔 bell with an unread count; later, emails for the important ones.

**Build steps** (each one is usable on its own)
1. ✅ Personal / Team switch + **profiles** (names that teammates can see) (15 Dec 2026)
   - Switch at the top of the sidebar: Personal lives at `/`, Team at `/team` (refresh and the Back button keep the mode). Team mode shows how it works and the name teammates will see; making a team comes in step 2
   - **Your profile** window (press your name at the bottom of the sidebar, or "Change name" in Team mode): change your name. A name picked here stays even if you log in with Google, which would otherwise put your Google name back
   - Database: a `profiles` table that fills itself in when someone signs up or changes their name. You can only see your own profile for now; step 2 lets teammates see each other's names. Set up in Supabase 15 Dec 2026
   - **Team colours** ("Lagoon": teal → blue, in light and dark) so you always know which mode you're in. Switching modes spreads the new colours out in a circle from the button, like the light/dark switch
2. ✅ Teams: create a team, invite link, join page, members list, remove a member (17 Dec 2026; tested on the live site: a friend joined with the invite link)
   - **New team** (sidebar, Team mode page): give it a name, you're its owner. Team mode lists your teams in the sidebar (👑 on the ones you own) and as tiles on its start page; each team has its own page at `/team/<id>`
   - **Invite link** (owner only): Copy link, Share (phone share sheet, e.g. WhatsApp), switch it on/off, or **New link** (the old one stops working, people already in stay). It sits near the bottom of the team page, under the people, so they come first (moved 17 Dec 2026)
   - **Invite page** `/join/<code>`: shows the team and who invited you, before logging in. Join with Google, log in / sign up (you come straight back to the invite), or **as a guest with your name**. Already in: "Open team". Switched off or replaced: a clear message (a switched-off link doesn't show the team's name)
   - **People**: names only (never emails). The **owner** has their own box on the left (big avatar, gold ring, crown); **Members** are listed on the right (on phones, the owner box is on top). The team page shows 3 members; with more, **See all N members** opens `/team/<id>/members` with everyone, one per line (members only). An order menu (Newest joined / Oldest joined / Name A–Z) works on both pages and is remembered on the device
   - The owner can remove someone (team page or members page); a member can **leave**. The owner can **rename** or **delete** the team
   - After logging in from an invite, people still press **Join team** once (decided 17 Dec 2026: lets them check their name first, and nobody joins by accident)
   - Limits: team names up to 60 characters, up to 20 teams you own, up to 50 people per team
   - Database: `teams`, `team_members`, `team_invites` + security rules (only the owner sees the link or removes people; you only see your own teams and your teammates' names). Tested before going live: 60 database checks on a copy of Postgres, and 52 browser checks with 4 people joining in different ways
   - ✅ **Online status** (17 Dec 2026; live and tested the same day: `schema.sql` run again, "Allow public access to channels" switched off in Supabase, and a friend's green dot showed on the live site): a **green dot** on the picture of everyone who has the app open (owner box, team page, members page), and **● Online** between "Joined…" and the remove button. On phones the member rows show only the dot; the owner box always shows "● Online"
     - You count as online whenever the app is open and you're in a team, in Personal mode too. Out of sight (another tab, phone locked) for **2 minutes** → offline; back → online straight away. With two tabs open you stay online until the last one closes or you log out
     - How it works: Supabase Realtime **Presence**. Each person has one private channel, `user:<id>`: only you can say you're online in yours, and only your teammates can listen to it (rules on `realtime.messages` in `schema.sql`). The app only listens to the people on screen, and people in no team never connect
     - Free plan: up to 200 people with the app open at the same time. Someone removed from a team can still see the dots until their login refreshes (up to an hour)
     - If Supabase closes a channel from its side (say the login ran out before it could be renewed), the app opens a fresh one a moment later; if the rules now say no (removed from the team), it stops there
     - Tested on a copy: 16 new database checks (76 in total) and 46 browser checks (two tabs, a hidden tab for 2 minutes, phones, logging out, channels closed by Supabase, a removed member, and the app before the new SQL is run: no dots, no endless retrying, one console message saying what to do)
3. ✅ Giving tasks (built 18 Dec 2026; `schema.sql` run in Supabase and tested live with a friend the same day: giving, Start, Submit, the live update on the owner's side, Mark done)
   - **Give a task** (owner): the button at the top of your team's page (or press **N**), or on "Tasks I gave". Pick who does it from the team's members, then title, details, priority and dates, like a personal task. Owning several teams? Pick the team too
   - **On the team page the tasks come first** (decided 18 Dec 2026), then the people, the invite link and Rename / Delete. The owner sees every task of the team, with who does it; a member sees the tasks given to them
   - **Sidebar (Team mode)**: **Given to me** (number = tasks you still have to do; red when one is overdue) and **Tasks I gave** (only if you own a team; number = tasks waiting for your check). Both list tasks from all your teams
   - **The member** moves a task along with one button on its card: **Start** (→ In progress), then **Submit** (→ Submitted). Their task window shows everything the owner wrote, read-only, and the status (they can take a submission back while it isn't checked)
   - **The owner** sees "Submitted · waiting for your check" (the card stands out), and presses **Mark done** or **Send back** (→ In progress). The tick on the card marks Done too. The owner can edit everything, give the task to someone else (it starts again at To do), or delete it
   - **Overdue**: due date passed and not handed in. Handed in before the due date never shows Overdue; after it shows **Submitted late**. Finished tasks fold away under **Done**. **Delete all** (owner, 18 Dec 2026) at the right end of the Done row, on the team page and on "Tasks I gave": deletes the done tasks you gave there, after asking once. Members don't see it
   - 🟡 **Remove from my list** (members, 21 Dec 2026, asked by the user after a phone test; `schema.sql` run in Supabase the same day, waiting for a live test). A member can't delete a task they were given (it's the owner's), but once it's done they can take it off their own list: a button on each done card (always in sight on phones), or **Clear all** at the right end of their Done row (team page and "Given to me"), after asking once. The owner keeps it, with its chat and files. It comes back if the owner opens it again or writes in its chat. Its unread notifications are marked read. Database: `task_hides` + `hide_done_tasks()`; `team_tasks()` leaves those out. Tested: 38 database checks (also on top of the live database) and 32 browser checks (computer and phone, live on a second device, coming back, the database before the new `schema.sql`)
   - 🟡 **The owner deletes a done task: the member keeps it** (22 Dec 2026, asked by the user; needs `schema.sql` run again, then a live test). Deleting a done task (✎ window, the card's bin, or **Delete all** in the Done row) used to delete it for the member who did it too. Now it only goes off the owner's list: the member keeps it, with its chat and files, until they take it off their list too. Then nobody has it, and the owner's app deletes it for real, its stored files first (when it loads the tasks, at most once a minute). It comes back to the owner if the member writes in its chat. A done task of someone who left the team (or deleted their account) is still deleted straight away, and so is a task that isn't done. Database: `drop_done_tasks()` and `dropped_tasks()`; `team_tasks()` now leaves out the owner's deleted ones too. Tested: 44 database checks (also on top of the live database's version) and 16 browser checks with Supabase faked
   - **3 tasks, then Show all** (21 Dec 2026, asked by the user, picked from pictures: C, a toolbar like Personal mode; nothing to run in Supabase). A list of open tasks (team page, "Given to me", "Tasks I gave") shows the 3 that need you most, then **Show all N tasks** opens the rest in place (**Show fewer** folds them again). Above it, always there: **search** (title, details and the person's name), **person** ("Everyone" or one member; on a member's list: who gave it, only when it's more than one person), **status** (To do, In progress, Waiting for your check / Handed in, Overdue, Done) and **priority**. A filter that's on lights up; nothing matches → "No tasks match. Clear the filters". The filters reach the Done row too (Delete all / Clear all then mean the done ones shown). Pressing a notification about a task further down, or hidden by a filter, opens the list and turns the filters off, so its card can glow. On phones the filters are small icons next to the search. Tested: 36 browser checks (computer, phone in dark mode, owner and member)
   - **Pressing a card opens its chat** (21 Dec 2026, asked by the user): anywhere on a team task's card (keyboard: Enter or Space) → the chat about it. The owner's **Edit** window opens only from **✎**. The task's window (for the member: what the owner wrote, read-only, with the status) opens from the task's name at the top of the chat; Esc closes it, then the chat. Tested: browser checks on a computer and phones, owner and member, the team page too
   - **Someone leaves or is removed** (decided 18 Dec 2026): their tasks stay in the team, marked "<name> · left the team", so the owner can give them to someone else. If they join again, the tasks still given to them come back
   - **Live**: a task given, changed or deleted shows up on the other person's screen straight away, no refresh. How: when a team task changes, the database sends a short "something changed" message (Supabase Realtime **broadcast**) to a private channel of each person on it, `tasks:<their id>`; their app then loads the tasks again. Only you can listen to your channel
   - Database: `tasks` gets `team_id`, `assignee_id`, `submitted_at` and the status **Submitted**; new rules (row level security + a check before every change) so only the owner gives, edits, marks Done or deletes, and the member only moves their own tasks along. Tested on a copy before going live: 70 new database checks (146 in total) and 78 browser checks (owner and members in separate browsers, live updates, overdue and late hand-ins, removing a member, phones), plus the live site with the old database (before `schema.sql` is run): Personal mode works as before, and Team pages say what to do
4. ✅ Files on tasks: upload, preview, download (built 20 Dec 2026; `schema.sql` run in Supabase the same day, tested live with a friend 21 Dec 2026)
   - **Where** (decided 20 Dec 2026: both): a **Files** part in the task window, for the owner and the member, and a **📎 button in the task chat**. A file sent in the chat is also listed in the task window, and the other way round. Files can also be dropped onto the window or the chat. The card shows **📎 N** (or "uploading 40%")
   - **Giving a task**: the Give window has **Add files** too; they upload as soon as the task is given
   - **Telling the other person** (decided 20 Dec 2026): each file added shows up in the chat as a file line (icon, name, size; press it to open), so it counts as a new message: the 💬 number and the dots light up, live
   - **Kinds** (decided 20 Dec 2026): PDFs, pictures (JPG, PNG, WebP, GIF, HEIC), Word, Excel (and CSV), PowerPoint and plain text, up to **10 MB** each. **Pictures, PDFs, text and CSV open in the app** (on phones a PDF opens in the phone's own viewer); Word, Excel, PowerPoint and iPhone HEIC photos (most browsers can't show those) download. Every file has a Download button
   - **Uploading** shows a progress bar with **Stop**. It carries on if you close the window (the browser asks before you close the tab). A failed one stays with **Try again** / **Remove**
   - **Who can do what**: the owner adds and removes files at any time. The member adds files while the task isn't Done, and can remove the ones they added (until it's Done). The member doing the task sees the owner's files and their own
   - **Giving the task to someone else** (decided 20 Dec 2026: same switch as the chat): it now reads **"Let <name> see the chat and files so far (N messages · M files)"**. Off: the new person sees only the owner's files (the owner's files always go with the task). The owner's list says which files the new person can't see
   - **Deleting** a task, "Delete all" done tasks, or a team removes their stored files first (the database can't delete stored files by itself); if that fails, nothing is deleted, so no file is left behind taking up space
   - Limits: 30 files per task, 20 uploads per person in 10 minutes, names up to 120 characters
   - Database: a private Storage bucket `task-files` (only the kinds above, 10 MB each), a `task_files` table, chat lines that can carry a file, and the functions `new_task_file`, `task_file_added`, `remove_task_file`, `task_files`, `task_file_paths`; `team_tasks()` also returns the file numbers. Uploads go in three steps: the database makes a place for the file and checks the rules, the browser sends the file straight to Storage (that's how the progress bar works), then the database marks it added and writes the chat line. Storage's own rules check, for every file, that the person may open, add or remove it. Tested on a copy: 111 database checks (Storage included) and 67 browser checks (owner and member, the Give window, stopping and failing uploads, the viewer, a member who can't add any more, handing over with and without the switch, deleting, phones, dark mode, and the live site's database before the new `schema.sql`: tasks still load, the Files part says to run it)
   - Good to know: the free Supabase plan has **1 GB** of file storage in total. Photos aren't shrunk before uploading. If a task is deleted straight in the Supabase dashboard (not in the app), its stored files stay behind
5. ✅ Task chat (live) (built 19 Dec 2026, before files: the user asked for chat first; `schema.sql` run in Supabase the same day, tested live with friends 20 Dec 2026)
   - **💬 on every team task card**, always in sight, for the owner and the member doing it. It opens the task's chat window (on phones it fills the screen). Messages show up on the other side straight away, no refresh; the header shows who you're talking to, with the green dot when they're online
   - **New messages**: the 💬 fills in and shows how many; a dot next to **Given to me** / **Tasks I gave** in the sidebar; and in Personal mode a dot on the **Team** side of the switch, so you notice from anywhere. Opening the chat clears them, on all your devices
   - **Writing**: Enter sends and Shift+Enter starts a new line on computers; on phones Enter is a new line and the button sends. Up to 2,000 characters (a counter shows near the end). Links can be pressed. A message that couldn't be sent stays in red with **Try again** / **Remove**. What you were typing is kept if you close the window
   - **Reading**: the newest 50 messages, then **Show earlier messages**. Lines for each day (Today, Yesterday, Monday, 15 Dec). Scrolled up when something comes in? A **New message ↓** button instead of jumping
   - **Giving the task to someone else** (decided 19 Dec 2026: the owner chooses each time): the task window shows **"Let <name> see the chat so far (N messages)"** (since step 4: "the chat and files so far"), off at first. Off: the new person starts with an empty chat. On: they see everything the person before could see. Nothing is deleted: if the task goes back to someone, their old chat comes back. The owner always sees every conversation, each under a line ("Chat with Ann · Ben can't see this")
   - ✅ **The chat page** (21 Dec 2026, the user picked it from pictures: "the team's chats on the left, the open one on the right", like WhatsApp; `schema.sql` run in Supabase and tested live with a friend the same day): the chat is no longer a pop-up window. It takes the place of the page, from the sidebar's edge to the right, and the sidebar stays. On its left, **Chats**: the tasks of the page you opened it from (a team, "Given to me" or "Tasks I gave"), newest message first, each with its newest message ("Ann: Room 4 is free"), the time and the new-message number; press one to switch. Finished tasks nobody wrote about are left out. **←** (or Esc, or the browser's Back button, or Android's back gesture) goes back to the tasks; the open chat is in the web address (`?chat=…`), so a refresh keeps it open. Pressing the task's name under the person's opens the task. Phones (and windows too narrow for the list): only the chat, filling the screen, with its own ←
   - **Files button** (21 Dec 2026, asked for by the user) in the chat's header, with how many: a panel on the right with every file on the task (the same list as the task window: open, download, add, remove; files can be dropped on it). Esc closes the panel first, then the chat
   - Database: `task_chat_last()` (the newest message you can read on a task) and `team_tasks()` returns it. Tested on a copy: 11 new database checks (81 in all) and 40 new browser checks (113 in all, plus the live site's database before the new `schema.sql`)
   - **Who can't write**: someone who left the team or isn't on the task can't read or write. If the person doing it left, the owner sees a note instead of the message box. A finished (Done) task's chat stays open
   - **Live** uses the same private channel as the task list (`tasks:<your id>`), so chat opens no extra connections. A brake of 30 messages a minute per person stops runaway sending
   - Database: `task_messages`, `task_chat_shares` (who may read an earlier conversation), `task_chat_reads` (when you last read each chat), and the functions `task_chat`, `send_task_message`, `read_task_chat`, `share_task_chat`; the app never touches the tables directly. `team_tasks()` now also returns each task's chat numbers. Tested on a copy: 70 database checks and 70 browser checks (three people, one on a phone; giving a task on with and without the chat; failed sends; a member who left; dark mode; and the live site's database before the new `schema.sql`: tasks still load, the chat says to run it)
6. 🟡 Personal chats between team members (built 21 Dec 2026; waiting for `schema.sql` to be run in Supabase and a live test). Chosen by the user from pictures: **one "Chats" page with two tabs, People | Tasks** (option C), **files too**, and **anyone in a team with you** (the owner and members, members with each other)
   - **Chats** in the sidebar (after "Given to me"), with the number of new messages: personal chats and task chats together. It opens the chat page (`/team/chats`) with **People | Tasks** at the top of the list, each with its own number. **People**: your chats, newest message first, with their newest message ("You: See you at 4"), the time, the number and the green dot. **Tasks**: the task chats, as before (all your teams here; from a team's page, that team's)
   - **Telling chats apart** (22 Dec 2026, asked by the user, picked from pictures: B + D, the user's own lattice pattern, Medium, boxes with a coloured shadow and edge; nothing to run in Supabase). Each chat in the list is its own box with a thin shadow and border in its task's **priority colour** (red High, amber Medium, teal Low; personal chats: the team teal), and, in the same colour, the user's line pattern (from a picture they sent): diagonal lines solid at the box's right edge and, a little, at its left edge behind the avatar, breaking into dashes and vanishing toward the middle (the left side ends where the name starts). The lines are drawn by `scripts/chat-lines.mjs`. (First the user's lattice pattern; swapped for these lines the same day, after more pictures.) Tasks tab: **All · High · Medium · Low** under the tabs, with how many; on All each row has its High/Medium/Low tag under the time (the new-message number moves next to the task's name), with a filter on the tags go (the filter already says it). Opening a chat the filter hides (from a notification or a card) turns it back to All. Tested: 21 browser checks (computer, dark mode, phone)
   - **Starting one**: **💬 next to each person** on a team's page and on "all members" (members also get **Chat** under the owner), or **+ → New chat** at the top of the list: everyone in a team with you, with the teams you share (a search box once there are more than 5). Two people have **one chat**, however many teams they share
   - **Only the two of you can read it**: a team's owner can't read the chats between its members. The other person sees the chat once you write something
   - Works like a task's chat: live, Enter sends, earlier messages, links, "New message ↓", what you were typing is kept, files from 📎 or dropped on it, a **Files** button with the chat's files (only whoever sent a file removes it; up to 100 per chat). The open chat is in the web address (`?dm=…`), so Back closes it and a refresh keeps it. Phones: the list, then the chat, each filling the screen, with ←
   - **When you're no longer in a team together**, the chat stays, **read-only** (a note says why), until you share a team again. If they delete their account, you keep the chat (their messages say "Someone")
   - **The bell**: "Ann wrote to you: “…”" (one per chat until you read it: "3 new messages from Ann"), pressing it opens the chat. A new switch in **Settings → Notifications**, under a new **Chats** heading: **Task chats** and **Personal chats** (10 switches now)
   - Database: `dm_chats`, `dm_messages`, `dm_files`, `dm_reads` (the app never touches them directly) and the functions `dm_people`, `start_dm`, `my_dm_chats`, `dm_messages`, `send_dm`, `read_dm`, `new_dm_file`, `dm_file_added`, `remove_dm_file`, `dm_files`; files go in the same private bucket as task files, under `dm/<chat>/`, with Storage rules of their own. The same brakes as task chats (30 messages a minute, 20 files in 10 minutes). Tested on a copy: 166 database checks (privacy, read-only after leaving, deleted accounts, files and Storage, the bell and its switch, running `schema.sql` on top of the live one) and 89 browser checks (four people, one on a phone; live messages and numbers; the bell; tabs; New chat; files; the owner can't read members' chats; Settings; dark mode; and the live site's database before the new `schema.sql`: the Chats page says to run it, task chats still work); the older checks all still pass
7. ✅ Notifications (21 Dec 2026; `schema.sql` run in Supabase and tested live with a friend the same day). Chosen by the user: the bell **in the sidebar next to "Your Tasky"** (option B from pictures), **every kind of notification, each with its own switch in Settings**, the bell only for now (no pop-ups), emails later
   - **🔔 next to "Your Tasky"**, in both modes, with a red number for the new ones. Pressing it opens the list beside the sidebar (on phones: the whole screen, with ←). What's new is marked read as soon as you look (the number goes, on all your devices) but stays highlighted until you close the list. Newest first, the newest 50, each with who did it, what, how long ago and the team. New ones arrive live
   - **Pressing one** goes to what it's about: the task's **card** on its team's page (it scrolls into view and glows for a moment, so Submit / Send back / Mark done are right there; a done one unfolds "Done"; changed from opening the task's window after the first live try, as the owner got the Edit window), the chat (for messages), your own task's card in Personal mode (for its reminders; the search and filters are cleared if they hid it), the team's members (someone joined or left), the team. Ones about something you can't open any more (a deleted task, a team you were removed from) just show
   - **What makes one** (never for what you did yourself): a task given to you, given to someone else, deleted; started, handed in, taken back (to the owner); marked Done, sent back, opened again; its due date or details changed (several edits make one, "3 changes"); new chat messages and files (one per task until you read it: "3 new messages on …"; reading the chat clears it); someone joining or leaving your team (to the owner); being removed; a team renamed, handed over (to you, or "has a new owner"), deleted
   - **Reminders**: **due soon** (within a day) for the tasks you do, **your own tasks too**, and **overdue** (up to a week late) for those and for the tasks you gave ("Book the hall (Mamba) is overdue"). Once per due date; one that no longer applies (done, handed in, new due date) goes quiet. They're made when the app loads (and every 5 minutes while it's open), so they need the app opened: emails (later) will cover the rest
   - **While the sidebar is out of sight**: a red dot on the tick (computers, sidebar tucked away) or on the menu button (phones)
   - ✅ **Hand-ins stand out** (21 Dec 2026, picked from pictures after the live test: option C, and bell option 3 made faster and red; tested live with a friend the same day): while a task you gave waits for your check, **the bell slowly fills with red and empties again** (every 1.6 s; not while its list is open; a steady red bell for people who turn off motion), and so does the dot on the tick / phone menu button. In the list, the newest hand-in of each such task is **a box with a "Check it" button** (and a small send badge on the picture). Both stop once you've checked it (Mark done or Send back), not just when you've seen it
   - 🟡 **Filter and clear** (21 Dec 2026, asked by the user, picked from pictures: option A; `schema.sql` run in Supabase the same day, waiting for a live test). At the top of the list: a **filter** button (a menu: All, Tasks, Chats, Reminders, Teams & people, with how many; the button lights up while one is picked; the list opens on All again) and a **bin** that clears what's shown (on a filter, only those: "Clear these 2 chat notifications?"; a notification that came in meanwhile stays). Each notification has a **✕** when you point at it (always on phones). Cleared ones are gone on your other devices too. The bell now loads your newest 100. Database: `clear_notifications()`; the reminders the list makes by itself ("due soon", "overdue", your own) are kept out of sight instead of deleted, so they don't come back, until they can't (a week after their time). Tested: 26 database checks (also on top of the live database) and 43 browser checks (computer and phone, live on both, the database before the new `schema.sql`)
   - **Settings → Notifications** (the bell's ⚙ goes straight there): 9 switches in three groups. Tasks: given to you, your work checked, changes to your tasks, work on tasks you gave, chat messages and files. Reminders: due soon, overdue. Teams: people joining and leaving, changes to your teams. Saved straight away, on every device. (Since step 6: 10 switches, with the chat ones under their own **Chats** heading: Task chats, Personal chats)
   - Database: `notifications` and `notification_settings` tables (the app never touches them directly), triggers on tasks, teams, team members, chat messages and chat reads, and the functions `my_notifications`, `read_notifications`, `notification_prefs`, `set_notification_prefs`. Old ones go by themselves: read ones after 60 days, anything past your newest 200. Clean-ups (a team or an account deleted) make none. Tested on a copy: 121 new database checks and 55 browser checks (three people, one on a phone; live numbers; every place a notification leads; the switches; dark mode; and the live site's database before the new `schema.sql`: the bell and Settings say to run it); the older checks all still pass
   - Later: **emails** for the important ones (and reminders while the app is closed), and maybe the browser's own pop-ups
8. ⬜ Chat extras: "typing…", "Seen", emoji reactions, edit / delete a message
   - **Online status** was moved up and built early (see step 2). Still to come here: **"Last seen"** (e.g. "seen 5 min ago"), with an option to hide it

**To discuss later**: file version history (keep v1 and v2 when work is uploaded again) · bigger team features (dashboard, workload view, …) only if a real need shows up while building

**Behind the scenes**: new database tables `profiles`, `teams`, `team_members`, `task_files`, `task_messages` (+ `task_chat_shares`, `task_chat_reads`), `notifications`, `dm_chats` (+ `dm_messages`, `dm_files`, `dm_reads`). Team tasks reuse the existing `tasks` table (plus a team and an assignee), so task cards and dates work the same in both modes. Every rule above (only the owner marks Done, people only see their own teams) is enforced by the database itself (RLS + triggers), not just by hiding buttons. Files live in a private Supabase Storage bucket; live chat uses Supabase Realtime, and the online dots use Realtime Presence on private channels.

## ⬜ Phase 4 — Organizing tasks  *(~1–2 weeks)*
- Projects / lists (e.g. Work, Personal, Study)
- Tags / labels with colors
- Subtasks & checklists inside a task
- Recurring tasks (daily, weekly, custom)
- Notes and attachments (files/links), reusing the file uploads from Team mode

## ⬜ Phase 5 — Productivity views  *(~2 weeks)*
- Dashboard: today's progress, completed this week, overdue count, streaks
- Calendar view (month / week)
- Kanban board (drag tasks between To do / In progress / Done)
- Timeline view (start → due bars, Gantt-style)
- Drag-and-drop reordering

## 🟡 Phase 6 — Reminders & notifications  *(started 21 Dec 2026; the bell itself came early, in Team mode step 7)*
- 🟡 **Your own reminders on your tasks** (Personal mode; built 21 Dec 2026, waiting for `schema.sql` to be run in Supabase and a live test). Chosen by the user: **at a time, before it's due, or in a while** (all three), **several on one task**, **"Add to all my tasks"** for the tasks you have now (new tasks start with none), and **while the app is open** first (pop-ups with the app closed come next). From pictures: **B, in the task's window and a ⏰ button on each card**, and **Open, Snooze and Done** on the box when one goes off
  - **⏰ on each card** (next to ✎ and 🗑): the task's reminders right there, without opening it, saved straight away. Three kinds: **At a time** (Today 6 pm / Tonight 9 pm / Tomorrow 9 am / Tomorrow 6 pm, or any date and time), **Before it's due** and **In a while** (10 min, 30 min, 1 hour, 3 hours, 1 day, or a number of your own in minutes, hours or days; up to 60 days). It says when it goes off ("Goes off Today, 9:00 pm (due today, 10:00 pm)"), and why not when it can't (no due date yet, already passed). Up to 10 on a task; ✕ removes one. A "before it's due" one moves with the due date. Finished tasks have no ⏰
  - **The card shows the next one** ("⏰ Today, 9:00 pm"), on all your devices (they hear about changes live)
  - **In the task's window**: a **Reminders** part under the dates ("+ Add reminder" opens the same box); saved with the task (Cancel drops them), new tasks too
  - **Add to all my tasks…** (in the box): first it says which tasks get it and which are left out, and why (no due date, overdue, has it already, has 10, finished), then "Add to 3 tasks", and the box says "Added to 3 tasks."
  - **When one goes off**: a box in the bottom corner (on every device where the app is open) with the task, when it's due, and **Open** (to its card, which glows), **Snooze** (10 min, or ▾ 30 min, 1 hour, 3 hours, 1 day), **Done** (finishes the task) and ✕. It stays until you do one of those, also after a reload; doing it on one device clears it on the others. Also in the bell ("Reminder: …"). While you're in another tab or app: **the browser's own pop-up** too (it asks once, on your first reminder). Several at once: up to 3 boxes, "2 more reminders in the bell"
  - **Settings → Notifications → Your reminders**: "Pop-ups from your browser": **Allow**, **On**, or **Blocked** (with how to allow them again); phones mostly can't show them (the box and the bell still do)
  - A reminder only goes off if its time came after it was set (so "1 day before" on a task due in 2 hours doesn't go off at once), and not for a finished task; one missed while the app was closed shows in the bell (up to a week later). Set times older than a week are cleared away
  - **Connections**: someone in no team connects live only while they have reminders (their devices then hear about changes at once); with none, the app just checks again every 5 minutes and when you come back to the tab, so people with no team and no reminders still open no live connection
  - Database: `task_reminders` (the app never touches it directly) and the functions `my_reminders`, `add_reminder`, `remove_reminder`, `apply_reminder_to_all`, `snooze_reminder`; the bell's `my_notifications` makes a `reminder` notification when one is due. Tested on a copy: 82 database checks (only your own tasks, the limits, going off once, moving with the due date, Add to all, Snooze, running `schema.sql` on top of the live one) and 87 browser checks (a computer and a phone; live on both, with no live connection before the first reminder; the window; going off, Snooze, Done, Open, ✕; the browser pop-up; Settings; and the live site's database before the new `schema.sql`: the ⏰ and the window say to run it); the older checks all still pass
- 🔜 **Pop-ups with the app closed** (browser push notifications: a service worker, and a job in Supabase that runs every minute and sends them; on iPhone only once the app is added to the Home Screen)
- Email reminders / daily summary ("Your day at a glance")

## ⬜ Phase 7 — Quality & polish  *(~1 week)*
- Automated tests (Vitest for logic, Playwright for flows)
- Accessibility pass (keyboard, screen readers, contrast)
- Installable PWA + offline support
- Undo for delete / complete, toasts
- Onboarding for new users

## ⬜ Phase 8 — Launch the website  *(~2–3 days)*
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

## ⬜ Phase 9 — Mobile app  *(~3–4 weeks)*
- **React Native + Expo** (reuses our TypeScript types, services and logic)
- Same account and data as the website (via the Phase 2 backend)
- Native push notifications, home-screen widget, quick-add
- Publish to Google Play and the App Store

## ⬜ Phase 10 — Later ideas
- Natural-language quick add ("Call mom tomorrow 6pm #personal !high")
- AI helper: break big tasks into steps, plan my day
- Google Calendar sync, time tracking / Pomodoro timer

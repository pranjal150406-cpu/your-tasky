import {
  ArrowUpDown, Check, ClipboardList, Inbox, LayoutGrid, ListChecks, ListFilter, Menu, MessageCircle, Plus, Search, Send, Trash2, UserRound,
  UsersRound, WifiOff, X,
} from 'lucide-react';
import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useMatch, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import BigCard from '../components/BigCard';
import BoxEdge from '../components/BoxEdge';
import ChatPage from '../components/ChatPage';
import ConfirmWindow from '../components/ConfirmWindow';
import DayLine from '../components/DayLine';
import DayTop from '../components/DayTop';
import FilterMenu from '../components/FilterMenu';
import GuestBanner from '../components/GuestBanner';
import LookSwitch from '../components/LookSwitch';
import { modeOf, type Mode } from '../components/ModeSwitch';
import DoneBox, { DONE_SHOWN } from '../components/DoneBox';
import NothingHere from '../components/NothingHere';
import NotificationBell from '../components/NotificationBell';
import OfflineBar from '../components/OfflineBar';
import OfflineTeam from '../components/OfflineTeam';
import PageBody from '../components/PageBody';
import PhoneBar from '../components/PhoneBar';
import PriorityFilter from '../components/PriorityFilter';
import ReminderAlerts from '../components/ReminderAlerts';
import { AddToAllDialog, ReminderPopover, type AddToAll, type ReminderChanges } from '../components/Reminders';
import SaveAccountModal from '../components/SaveAccountModal';
import SettingsPage from '../components/SettingsPage';
import Sidebar, { VIEWS, type PageIcon, type TeamTaskCounts } from '../components/Sidebar';
import { ButtonSoon, DaySkeleton, TasksSkeleton, TeamPageSkeleton, TeamTasksSkeleton, WordsSoon } from '../components/Skeletons';
import TaskFiles from '../components/TaskFiles';
import TaskItem from '../components/TaskItem';
import TaskModal, { type GiveChoice } from '../components/TaskModal';
import TeamHome from '../components/TeamHome';
import TeamWaiting from '../components/TeamWaiting';
import TeamTaskDetails from '../components/TeamTaskDetails';
import TeamTaskList from '../components/TeamTaskList';
import TeamMembersPage from '../components/TeamMembersPage';
import TeamNameModal from '../components/TeamNameModal';
import TeamPage from '../components/TeamPage';
import ThemeToggle from '../components/ThemeToggle';
import TaskyWaits from '../components/TaskyWaits';
import Toast, { type ToastNote } from '../components/Toast';
import Tour from '../components/Tour';
import TourAgain from '../components/TourAgain';
import { STATUSES, STATUS_LABELS } from '../constants';
import { useAuth } from '../context/AuthContext';
import { useDmChats } from '../hooks/useDmChats';
import { useKeptChats } from '../hooks/useKeptChats';
import { useReadLater } from '../hooks/useReadLater';
import { useWaitingMessages } from '../hooks/useWaitingMessages';
import type { CardFlash } from '../hooks/useFlashCard';
import { useInternet } from '../hooks/useInternet';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useNotifications } from '../hooks/useNotifications';
import { useNow } from '../hooks/useNow';
import { useReminders } from '../hooks/useReminders';
import { useScrollLock } from '../hooks/useScrollLock';
import { useAnnounceOnline } from '../hooks/usePresence';
import { FILES_STEP, NEW_CHAT_STEP, useBackCloses } from '../hooks/useBackCloses';
import { useBoxWidth } from '../hooks/useBoxWidth';
import { useChatDeletes } from '../hooks/useChatDeletes';
import { useListMotion, type ListChange, type PrepareMove } from '../hooks/useListMotion';
import { useTasks } from '../hooks/useTasks';
import { useTeamTasks } from '../hooks/useTeamTasks';
import { useTeams } from '../hooks/useTeams';
import { usePageSwipe } from '../hooks/usePageSwipe';
import { usePhoneBack } from '../hooks/usePhoneBack';
import { useTour } from '../hooks/useTour';
import { useUndoDelete } from '../hooks/useUndoDelete';
import { dmService } from '../services/dmChat';
import { write } from '../services/storage';
import { addFiles } from '../services/fileUploads';
import { checkInternet, hasInternet, UnreachableError } from '../services/internet';
import { keepMenuSmall, MENU, MENU_WIDTH, menuWasSmall, PHONE, savedLook, savedSort, savedView } from '../services/lastPage';
import { loadWaiting, mayLogOut } from '../services/waiting';
import { dropMessage } from '../services/waitingMessages';
import { notificationService } from '../services/notifications';
import { closePopUps, onPopUpPressed, popUpsComeByPush, pushService } from '../services/push';
import { reminderService } from '../services/reminders';
import type { TeamTaskChanges } from '../services/teamTasks';
import { teamService } from '../services/teams';
import type { AppNotification, DmChat, NotificationKind, Priority, Reminder, ReminderWhen, Task, TaskInput, TaskStatus, TeamTask, User } from '../types';
import { noteBeforeDone, statusBeforeDone } from '../utils/beforeDone';
import { firstTimeSeen, popUp } from '../utils/browserPopUps';
import { confetti } from '../utils/confetti';
import { agoOrWhen, dayShort, dueWhen, greeting, inSentence, pastWhen } from '../utils/dates';
import { DEALT, doneToday, pageLine, type Beside, type DayView, type Look } from '../utils/dayPages';
import { targetOf, waitingText } from '../utils/notifications';
import { dueLine, reminderAlertKey } from '../utils/reminders';
import { repeatingOf, tickRepeating, untickRepeating } from '../utils/repeat';
import { filtersStatus, isActive, matchesView, shortName, sortOptions, sortTasks, type SortKey, type View } from '../utils/taskFilters';
import { teamTaskState } from '../utils/teamTasks';
import type { TourNote } from '../utils/tourNotes';

/** How long the menu takes to get small or wide again (0.28s in styles.css), and a moment to be sure. */
const MENU_SLIDE_MS = 310;

/**
 * Team mode's open window: giving a new task, or one task (the owner edits it, the member sees it).
 * (A task's chat isn't a window: it's the chat page, in the web address as ?chat=<task id>.)
 */
type TeamWindow =
  | { kind: 'give'; teamId: string }
  // `opened`: the task as it was when the window opened, so saving only sends what the owner changed
  // (not, say, an older status, if the member submitted it in the meantime).
  | { kind: 'task'; id: string; opened: TeamTask }
  // All of a task, to read ("Show more" or the files on its card), for its owner and its member.
  | { kind: 'view'; id: string };

/**
 * Set on the history entry when the app opens a chat, so closing it can go Back (and not leave an extra entry).
 * `overList`: opened from the list on the Chats page (so leaving that page goes back past the list too).
 */
interface ChatState {
  chatOpened?: boolean;
  overList?: boolean;
  /** Its Files panel is open over it (phones): one step more. */
  [FILES_STEP]?: boolean;
}

/** What the owner changed in the task window. */
function teamChanges(opened: TeamTask, input: TaskInput, give?: GiveChoice): TeamTaskChanges {
  const { status, ...details } = input;
  const changes: TeamTaskChanges = { ...details };
  if (status !== opened.status) changes.status = status;
  if (give && give.assigneeId !== opened.assigneeId) {
    changes.assigneeId = give.assigneeId;
    if (give.shareChat) changes.shareChat = true;
  }
  return changes;
}

/**
 * How a team task's card moves when its status changes here: marked done, it's ticked and goes down to "Done"; opened
 * again, it comes back up; Start, Submit, Send back (or new dates in its window): it moves to its new place.
 */
const statusMove = (id: string, from: TaskStatus, to?: TaskStatus): ListChange =>
  to === 'done' ? { kind: 'tick', id } : to && from === 'done' ? { kind: 'untick', id } : { kind: 'reorder' };

/** How long "Deleted … · Undo" stays (and the task waits on the server, for Undo). */
const UNDO_MS = 6000;
/** How long "Added to Upcoming · Show" stays. */
const ADDED_MS = 6000;
/** A task that repeats, ticked twice this quickly: that's a double click, and not the next one too. */
const DOUBLE_MS = 700;
/** As many cards as fit in a big window. */
const FIRST_CARDS = 24;
/** (The same empty list each time: see `cardButtons`.) */
const NO_REMINDERS: Reminder[] = [];
/** Notifications about a task's date, and not about the task: with the next one, they're over. */
const ABOUT_ITS_DATE: NotificationKind[] = ['reminder', 'due_soon', 'overdue'];
/** A card's key. The next one of a task that repeats is a new card: the ticked one leaves the list, and it comes. */
const cardKey = (t: Task) => `${t.id} ${t.repeat?.times || ''}`;

export default function TasksPage({ user }: { user: User }) {
  const { loading: checkingLogin, signOut, updateName } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Personal mode lives at /, Team mode at /team, /team/<team id>, /team/to-me ("Given to me"),
  // /team/by-me ("Tasks I gave") and /team/chats ("Chats") (switched from the top of the sidebar).
  const mode: Mode = modeOf(location.pathname);
  const chatsPage = Boolean(useMatch('/team/chats'));
  const toMeMatch = useMatch('/team/to-me');
  const byMeMatch = useMatch('/team/by-me');
  const listPage = toMeMatch ? 'to-me' : byMeMatch ? 'by-me' : null;
  // Settings: /settings in Personal mode, /team/settings in Team mode (opened from your name in the sidebar).
  const personalSettings = useMatch('/settings');
  const teamSettings = useMatch('/team/settings');
  const onSettings = Boolean(personalSettings ?? teamSettings);
  const settingsPath = mode === 'team' ? '/team/settings' : '/settings';
  const teamPageMatch = useMatch('/team/:teamId');
  const membersPageMatch = useMatch('/team/:teamId/members'); // "See all … members"
  const teamId = listPage || onSettings || chatsPage ? null : ((teamPageMatch ?? membersPageMatch)?.params.teamId ?? null);
  // The cards move to their new places instead of jumping there (ticked, deleted, brought back, sorted, saved):
  // `moveCards` is called just before the list changes (useListMotion).
  const listArea = useRef<HTMLDivElement>(null);
  const listGhosts = useRef<HTMLDivElement>(null);
  const moveCards = useListMotion(listArea, listGhosts);
  // (The newest tasks came, and some are different: they only move while you're at the top of the page. Further down
  // you're reading, and the browser keeps your place.)
  const {
    tasks: allTasks,
    loading,
    onlyCopy,
    old,
    error,
    setError,
    savedAt,
    waiting: waitingChanges,
    sent,
    createTask,
    updateTask,
    addFinished,
    deleteTasks,
  } = useTasks(user.id, () => moveCards(window.scrollY < 60 ? { kind: 'news' } : null));
  // No internet (asked by the user 27 and 28 Dec 2026): Personal shows the tasks kept on this device, and what you change
  // waits there to be sent (useTasks). What does need internet (reminders, the bell) says so in the note at the bottom
  // instead (`locked`). In Team only the chats are there without it: see `teamAway`.
  const offline = !useInternet();
  const [lockedNote, setLockedNote] = useState<{ text: string; n: number } | null>(null); // (n: pressed again, its time starts again)
  const say = (text: string) => setLockedNote((l) => ({ text, n: (l?.n ?? 0) + 1 }));
  const locked = (what = 'That') => {
    if (offline) say(`You’re offline. ${what} needs internet.`);
    return offline;
  };
  useEffect(() => {
    if (!offline) setLockedNote(null);
  }, [offline]);
  const [sentSeen, setSentSeen] = useState(0); // (the last "Back online: 3 changes sent" that was shown)
  const showError = (err: unknown) => {
    const text = err instanceof Error ? err.message : 'Something went wrong.';
    setError(text);
    // With no internet the bar takes this message's place: then the note says it.
    if (err instanceof UnreachableError) void checkInternet().then(() => !hasInternet() && say('You’re offline. That needs internet.'));
    else if (!hasInternet()) say(text);
  };
  // Deleted tasks go at once, with "Deleted … · Undo" at the bottom (see handleDelete); for those few seconds they're
  // only hidden here, so `tasks` is the list without them.
  const deleting = useUndoDelete<Task>((list) => deleteTasks(list), showError);
  const tasks = useMemo(
    () => (deleting.hidden.size ? allTasks.filter((t) => !deleting.hidden.has(t.id)) : allTasks),
    [allTasks, deleting.hidden],
  );
  const { teams, onlyKept: teamsKept, before: teamsBefore, error: teamsError, setError: setTeamsError, reload: reloadTeams } = useTeams(user.id);
  const inTeams = Boolean(teams?.length) && !teamsKept; // (the lists below load once the server has said so)
  const noTeams = teams?.length === 0; // (then nothing of Team is loaded at all: no tasks, no chats)
  // In a team? Then tell your teammates you're online while the app is open (the green dot).
  useAnnounceOnline(user.id, inTeams);
  const currentTeam = teamId ? (teams?.find((t) => t.id === teamId) ?? null) : null;
  const ownedTeams = useMemo(() => teams?.filter((t) => t.role === 'owner') ?? [], [teams]);
  const [newTeamOpen, setNewTeamOpen] = useState(false);
  // Shows a failed toggle/delete (e.g. offline) in the banner instead of failing silently.
  const report = (p: Promise<unknown>) => p.catch(showError);
  /** The last task due today is ticked: a small burst of confetti from its card (asked by the user 24 Dec 2026, idea E). */
  const celebrate = (task: Task) => {
    if (counts.today !== 1 || !matchesView(task, 'today', now)) return;
    const box = document.querySelector(`.task-list > li[data-id="${task.id}"]`)?.getBoundingClientRect();
    confetti(box ? box.left + box.width / 2 : window.innerWidth / 2, box ? box.top + box.height / 2 : window.innerHeight / 3);
  };
  // The tick on a card (and Done on a reminder): unticking puts back what it was (In progress stays In progress).
  const setDone = (task: Task, done: boolean) => {
    if (done && task.repeat && task.dueDate) return tickRepeat(task);
    const repeating = done ? undefined : repeatingOf(tasks, task);
    if (repeating) return void report(takeBack(repeating, task, { ...untickRepeating(repeating), status: statusBeforeDone(task.id) }));
    if (done) {
      noteBeforeDone(task.id, task.status);
      celebrate(task);
    }
    moveCards({ kind: done ? 'tick' : 'untick', id: task.id });
    void report(updateTask(task.id, { status: done ? 'done' : statusBeforeDone(task.id) }));
    // Its daily reminder ("Start studying", 8:00) stops with it: said at the bottom, in case you only meant today.
    setTicked(null);
    if (done && reminders.byTask.get(task.id)?.some((r) => r.daily)) {
      oneNote();
      setTicked({ task, next: null, n: ++tickedCount.current });
    }
  };
  /** Ticked, and the note at the bottom says something about it: its daily reminder stops, or (`next`) it repeats. */
  const [ticked, setTicked] = useState<{ task: Task; next: { due: string; copy: Task } | null; n: number } | null>(null);
  const tickedCount = useRef(0);
  const lastRepeat = useRef({ id: '', at: 0 });
  // A task that repeats is ticked (utils/repeat.ts): it moves on to its next date, and a finished copy of it stays. The
  // note says when the next one is.
  const tickRepeat = (task: Task) => {
    const pressed = performance.now();
    if (lastRepeat.current.id === task.id && pressed - lastRepeat.current.at < DOUBLE_MS) return;
    lastRepeat.current = { id: task.id, at: pressed };
    const { change, finished } = tickRepeating(task);
    const copy: Task = { ...task, ...finished.input, id: finished.id };
    noteBeforeDone(copy.id, task.status);
    celebrate(task);
    moveCards({ kind: 'tick', id: task.id });
    const moved = updateTask(task.id, change);
    void report(addFinished(copy.id, finished.input));
    void report(
      moved.catch(async (err: unknown) => {
        await deleteTasks([copy], true).catch(() => undefined); // (it isn't ticked after all)
        throw err;
      }),
    );
    remindersFollow(task, moved);
    // What the bell and the box in the corner said about this one is done.
    const about = (notes.items ?? []).filter((n) => n.taskId === task.id && !n.read && ABOUT_ITS_DATE.includes(n.kind));
    about.forEach(handle);
    if (about.length && hasInternet()) notes.markRead(about.map((n) => n.id));
    oneNote();
    setTicked({ task, next: { due: change.dueDate!, copy }, n: ++tickedCount.current });
  };
  /** That tick is taken back: the task gets `change` (its dates from before), and its finished copy goes. */
  const takeBack = (task: Task, copy: Task, change: Partial<TaskInput>): Promise<unknown> => {
    setTicked(null);
    lastRepeat.current.id = ''; // (ticked again right away, it's meant)
    moveCards({ kind: 'untick', id: task.id });
    const back = updateTask(task.id, change);
    remindersFollow(task, back);
    return Promise.all([back, deleteTasks([copy], true)]);
  };
  /** A task that repeats got other dates: the database moves its reminders along, so they're loaded again after that. */
  const remindersFollow = (task: Task, change: Promise<unknown>) => {
    if (!reminders.byTask.has(task.id)) return;
    void change.then(
      () => (hasInternet() ? reminders.reload() : undefined),
      () => undefined,
    );
  };

  // Team tasks: the ones you gave and the ones given to you, from all your teams (kept up to date live).
  const {
    tasks: loadedTasks,
    onlyKept: tasksKept,
    error: teamTasksError,
    setError: setTeamTasksError,
    give,
    update: updateTeamTask,
    remove: removeTeamTask,
    dropDone: dropDoneTeamTasks,
    hideDone: hideDoneTeamTasks,
    reload: reloadTeamTasks,
  } = useTeamTasks(user.id, inTeams);
  // Personal chats (step 6): yours, with how many new messages (live while you're in a team).
  const {
    chats: loadedDms,
    onlyKept: dmsKept,
    error: dmError,
    reload: reloadDms,
    wasDeleted: dmWasDeleted,
    markDeleted: markDmDeleted,
  } = useDmChats(user.id, inTeams);
  // The chats are there without internet too (asked by the user 28 Dec 2026): these lists are then the ones kept on this
  // device, and so are the messages of the newest chats. What you write waits here until it's sent.
  const chatTaskId = mode === 'team' && !onSettings ? searchParams.get('chat') : null;
  const dmId = mode === 'team' && !onSettings && !chatTaskId ? searchParams.get('dm') : null;
  const chatLists = useMemo(() => (noTeams ? { tasks: null, dms: null } : { tasks: loadedTasks, dms: loadedDms }), [noTeams, loadedTasks, loadedDms]);
  const { tasks: allTeamTasks, dms: dmChats } = useReadLater(user.id, chatLists, !tasksKept && !dmsKept, chatTaskId ?? dmId, reloadTeamTasks, reloadDms);
  useKeptChats(user.id, tasksKept ? null : allTeamTasks, dmsKept ? null : dmChats, chatTaskId ?? dmId);
  const written = useWaitingMessages(user.id);
  const teamError = (err: unknown) => setTeamTasksError(err instanceof Error ? err.message : 'Something went wrong.');
  const reportTeam = (p: Promise<unknown>) => p.catch(teamError);
  // Team tasks deleted here go at once too, with "Deleted … · Undo" (Team pages review #5), instead of asking first.
  // Until the note's time is up they're only hidden; then the ones you gave that aren't done are deleted, the done
  // ones go from your list (the member who did it keeps it, asked by the user 22 Dec 2026), and done ones given to you
  // go from your own list (the owner keeps them).
  const teamDeleting = useUndoDelete<TeamTask>(async (list) => {
    const mine = list.filter((t) => t.ownerId === user.id);
    const open = mine.filter((t) => t.status !== 'done').map((t) => t.id);
    const done = mine.filter((t) => t.status === 'done').map((t) => t.id);
    const given = list.filter((t) => t.ownerId !== user.id).map((t) => t.id);
    await Promise.all([
      ...open.map((id) => removeTeamTask(id)),
      done.length ? dropDoneTeamTasks(done) : null,
      given.length ? hideDoneTeamTasks(given).then(() => void notes.reload()) : null, // their notifications were marked read
    ]);
  }, teamError);
  const teamTasks = useMemo(
    () => (allTeamTasks && teamDeleting.hidden.size ? allTeamTasks.filter((t) => !teamDeleting.hidden.has(t.id)) : allTeamTasks),
    [allTeamTasks, teamDeleting.hidden],
  );
  // The team lists on the page, whose cards move instead of jumping (Team pages review #6, like your own tasks):
  // each list puts itself in here, and `moveTeamCards` tells them all just before a change made here.
  const [teamMotion] = useState(() => new Set<PrepareMove>());
  const moveTeamCards = (change: ListChange | null) => teamMotion.forEach((prepare) => prepare(change));
  const [teamWindow, setTeamWindow] = useState<TeamWindow | null>(null);
  // (From all of them: the edit window's Delete hides its task, and the window still has it while it closes.)
  const windowTask = teamWindow?.kind === 'task' || teamWindow?.kind === 'view' ? (allTeamTasks?.find((t) => t.id === teamWindow.id) ?? null) : null;
  // After a change to a team on its page (someone removed, renamed, left, handed over), its tasks load again too:
  // the database tells the person removed, not your list, so their cards would still not say "left the team"
  // (Team pages review #4), and a renamed team's cards would keep the old name.
  const teamsChanged = async () => {
    await Promise.all([reloadTeams(), reloadTeamTasks()]);
  };

  const [dmNotice, setDmNotice] = useState('');
  // Deletes in them, with Undo. `dmChats` still has a chat that's waiting to be deleted; `chatDeletes.chats` doesn't.
  const chatDeletes = useChatDeletes(dmChats, reloadDms, markDmDeleted);

  // The chat page: open while the web address has ?chat=<task id> or ?dm=<chat id> (Team mode), so the browser's
  // Back button (and Android's back gesture) closes it, and a refresh keeps it open; and on the Chats page.
  const chatTask = chatTaskId ? (teamTasks?.find((t) => t.id === chatTaskId) ?? null) : null;
  const dmChat = dmId ? (dmChats?.find((c) => c.id === dmId) ?? null) : null;
  // Team with no internet: two islands take the page's place (components/OfflineTeam.tsx). Not of the chats, if they're on
  // this device: you can read them, and write.
  const chatsHere = Boolean(teamTasks || dmChats);
  const teamAway = offline && mode === 'team' && !onSettings && !chatTask && !dmChat && !(chatsPage && chatsHere);
  // A chat's own link opened, or the page loaded again with a chat open: the chat is still on its way. The chat page is
  // open already then, with shapes of a chat in it (on a phone it showed the list first, or the page behind it).
  const chatComing =
    !noTeams && !offline && (chatTaskId ? !chatTask && (!teamTasks || tasksKept) && !teamTasksError : Boolean(dmId && !dmChat && !dmError));
  const chatPageOpen = Boolean(chatTask || dmChat || ((chatsPage || chatComing) && !teamAway));
  const openChatParam = (param: 'chat' | 'dm', id: string) => {
    // From the list on the chat page: swap chats in place, so Back still goes straight back to the tasks.
    const switching = Boolean(chatTaskId || dmId);
    const state: ChatState = switching ? { ...(location.state as ChatState | null), [FILES_STEP]: undefined } : { chatOpened: true, overList: chatsPage };
    // Picked in the New chat box: that's a step in the history too, and the chat takes its place.
    const overBox = Boolean((window.history.state as { usr?: Record<string, unknown> | null } | null)?.usr?.[NEW_CHAT_STEP]);
    setDmNotice('');
    setSearchParams({ [param]: id }, { replace: switching || overBox, state });
  };
  const openChat = (task: TeamTask) => openChatParam('chat', task.id);
  const openDm = (chatId: string) => openChatParam('dm', chatId);
  const closeChat = () => {
    const state = location.state as ChatState | null;
    if (state?.chatOpened) navigate(state[FILES_STEP] ? -2 : -1);
    else setSearchParams({}, { replace: true }); // opened from a link or after a refresh: nothing to go back to
  };
  // The ← at the top of the chats list: away from the chat page (on the Chats page, back to where you were).
  const leaveChatPage = () => {
    setDmNotice('');
    if (!chatsPage) return closeChat();
    const state = location.state as ChatState | null;
    const steps = (chatTaskId || dmId) && state?.chatOpened && state.overList ? 2 : 1;
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) >= steps) navigate(-steps);
    else navigate('/team', { replace: true });
  };
  // Your chat with someone (a new one if you have none): from "New chat", or 💬 next to them on a team's page.
  const chatWith = async (personId: string) => {
    await chatDeletes.commit(); // your old chat with them, just deleted: gone before the new one starts
    const id = await dmService!.start(personId);
    await reloadDms(); // so it's in the list when it opens
    openDm(id);
  };
  // Tasks you delete yourself close their chat without the "isn't there any more" note.
  const deletedHere = useRef(new Set<string>());
  // The 🗑 in a personal chat: deleted only for you (the other person keeps theirs), so it closes and leaves your list.
  const deleteDm = (chat: DmChat) => {
    oneNote();
    chatDeletes.deleteChat(chat);
    closeChat();
  };
  /** The note at the bottom is for one thing at a time: what still waits there for its Undo is deleted for real now. */
  const oneNote = () => {
    setAdded(null);
    setTicked(null);
    void finishDeletes();
  };

  // The open task was deleted (by the owner, on another device) or you left the team: close its window or chat.
  useEffect(() => {
    if ((teamWindow?.kind === 'task' || teamWindow?.kind === 'view') && teamTasks && !tasksKept && !windowTask) {
      setTeamWindow(null);
      setTeamTasksError('That task isn’t there any more: it was deleted, or you’re no longer in its team.');
    }
  }, [teamWindow, teamTasks, tasksKept, windowTask, setTeamTasksError]);
  useEffect(() => {
    if (!chatTaskId || !teamTasks || tasksKept || chatTask) return; // (only the server's own list can say that it's gone)
    setSearchParams({}, { replace: true });
    if (!deletedHere.current.has(chatTaskId)) {
      setTeamTasksError('That task isn’t there any more: it was deleted, or you’re no longer in its team.');
    }
  }, [chatTaskId, chatTask, teamTasks, tasksKept, setSearchParams, setTeamTasksError]);
  // A personal chat that isn't in your list (it isn't yours, or the list is older than it): load the list again
  // once, and wait for it; if it's still not there, back to the Chats page, saying so.
  const [dmRecheck, setDmRecheck] = useState<{ id: string; done: boolean } | null>(null);
  useEffect(() => {
    if (!dmId) {
      if (dmRecheck) setDmRecheck(null);
      return;
    }
    if (dmChat) return setDmNotice(''); // one opened (also by Back, or from the bell): an old note goes
    if (!dmChats || dmsKept || offline) return; // (the server says it once you're back online)
    if (dmWasDeleted(dmId)) {
      // You deleted it (on another device, or an old link to it): back to the Chats page, nothing to say.
      navigate('/team/chats', { replace: true });
      return;
    }
    if (dmRecheck?.id !== dmId) {
      setDmRecheck({ id: dmId, done: false });
      void reloadDms().finally(() => setDmRecheck((r) => (r?.id === dmId ? { id: dmId, done: true } : r)));
      return;
    }
    if (!dmRecheck.done) return; // still loading
    setDmNotice('That chat isn’t open to you.');
    navigate('/team/chats', { replace: true });
  }, [dmId, dmChats, dmsKept, offline, dmChat, dmRecheck, reloadDms, navigate, dmWasDeleted]);
  // Once a chat is marked read, load the tasks (or the chats) again, so its number goes (also without live updates).
  const onChatRead = () => void reloadTeamTasks();
  const onDmRead = () => void reloadDms();

  // Your reminders (Personal mode): when one's time comes, the bell loads, and the database makes its notification.
  const loadBell = useRef<() => void>(() => undefined);
  const reminders = useReminders(user.id, () => loadBell.current(), inTeams);
  // The bell's notifications: live while you're in a team or have reminders (one handled on another device goes).
  const notes = useNotifications(user.id, inTeams || Boolean(reminders.list?.length));
  useEffect(() => {
    loadBell.current = () => void notes.reload();
  });
  // The ⏰ pop-over open on a card (its task's id).
  const [reminderFor, setReminderFor] = useState<string | null>(null);
  // "Add to all my tasks…": the question that's open, and who waits for the answer (how many got it, or null).
  const [askAll, setAskAll] = useState<{ when: ReminderWhen; answer: (n: number | null) => void } | null>(null);
  const addToAll: AddToAll = (when) => new Promise((answer) => setAskAll({ when, answer }));
  // The task card a notification points at: the page scrolls to it and it glows for a moment.
  const [flash, setFlash] = useState<CardFlash | null>(null);
  const pointAt = (id: string) => setFlash((f) => ({ id, n: (f?.n ?? 0) + 1 }));
  // Still loading (a task that was just given)? Its card glows once it comes; given up after 10 s (deleted meanwhile).
  const flashFound = Boolean(flash && (teamTasks?.some((t) => t.id === flash.id) || tasks.some((t) => t.id === flash.id)));
  useEffect(() => {
    if (!flash) return;
    const done = setTimeout(() => setFlash(null), flashFound ? 2600 : 10_000);
    return () => clearTimeout(done);
  }, [flash, flashFound]);

  const [view, setView] = useState<View>(savedView);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'any'>('any');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'any'>('any');
  const [sort, setSort] = useState<SortKey>(savedSort);
  const [look, setLook] = useState<Look>(savedLook);
  useEffect(() => write('view', view), [view]);
  useEffect(() => write('sort', sort), [sort]);
  useEffect(() => write('look', look), [look]);
  const [modalTask, setModalTask] = useState<Task | 'new' | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false); // phone drawer
  const [menuSmall, setMenuSmall] = useState(menuWasSmall); // desktop: only icons
  const [searchFocused, setSearchFocused] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false); // guest's "Save your account" window
  const isMobile = useMediaQuery(PHONE);
  useScrollLock(isMobile && sidebarOpen); // the page behind the phone menu doesn't scroll either
  // Phones: the menu is there from everywhere on a page (PhoneBar), and the page picked in it begins at its top. (Not
  // when you come back to a page with Back: then it's where it was. The browser does that, or `backTo`: usePhoneBack.)
  const how = useNavigationType();
  const pageBefore = useRef({ path: location.pathname, view });
  const backTo = useRef(0);
  useLayoutEffect(() => {
    const before = pageBefore.current;
    pageBefore.current = { path: location.pathname, view };
    if (isMobile && (before.view !== view || (before.path !== location.pathname && how !== 'POP'))) window.scrollTo(0, backTo.current);
    if (before.view !== view || how !== 'POP') backTo.current = 0;
  }, [location.pathname, view]); // (the rest is read as it is then)
  // Phones: Back goes to the mode's first page and from there out of the app, never through the pages before; and a
  // finger from right to left goes to the next page of the left bar, from left to right the bar itself comes (both asked
  // by the user 28 Dec 2026).
  const firstPage = mode === 'personal' ? '/' : '/team';
  const onFirstPage = !onSettings && (mode === 'personal' ? view === 'all' : location.pathname === '/team');
  const chatOver = Boolean(chatTaskId || dmId);
  const under = onFirstPage ? [] : membersPageMatch ? [firstPage, `/team/${teamId}`] : [firstPage];
  usePhoneBack({
    on: isMobile,
    under: chatOver ? [...under, location.pathname] : under,
    over: chatOver,
    toFirst: (top) => {
      if (onFirstPage) return;
      backTo.current = top;
      if (mode === 'personal') setView('all');
      else navigate('/team', { replace: true });
    },
  });
  // The pages in the order of the left bar.
  const pages: { id: View | string; label: string; icon: PageIcon }[] =
    mode === 'personal'
      ? VIEWS
      : [
          { id: '/team', label: 'Overview', icon: LayoutGrid },
          ...(teams?.length ? [{ id: '/team/to-me', label: 'Given to me', icon: Inbox }, { id: '/team/chats', label: 'Chats', icon: MessageCircle }] : []),
          ...(ownedTeams.length ? [{ id: '/team/by-me', label: 'Tasks I gave', icon: Send }] : []),
          ...(teams ?? []).map((t) => ({ id: `/team/${t.id}`, label: t.name, icon: UsersRound })),
        ];
  const pageAt = onSettings ? -1 : pages.findIndex((p) => p.id === (mode === 'personal' ? view : teamId ? `/team/${teamId}` : location.pathname));
  const nextPage = isMobile && pageAt >= 0 && pages.length > 1 ? pages[(pageAt + 1) % pages.length] : null;
  // Ticks every minute, so tasks turn overdue (and counts update) without a refresh.
  const now = useNow();
  // The tour: Tasky, the logo come alive, shows new people the buttons (hooks/useTour.ts).
  const tour = useTour({
    user,
    mode,
    ready: !loading && !offline && !onSettings && !chatPageOpen && !sidebarOpen && (mode === 'personal' || teams !== null),
    page: location.pathname + view,
    empty: loading ? null : allTasks.length === 0,
    windowOpen: modalTask !== null || teamWindow !== null || newTeamOpen,
    landing: flash !== null,
    now,
  });
  const shell = useRef<HTMLDivElement>(null);
  usePageSwipe(shell, {
    on: isMobile && !tour.run,
    next:
      nextPage &&
      (() => {
        if (mode === 'personal') setView(nextPage.id as View);
        else navigate(nextPage.id, { replace: !onFirstPage });
      }),
    menuOpen: sidebarOpen,
    openMenu: () => setSidebarOpen(true),
    closeMenu: () => setSidebarOpen(false),
  });
  // Back (the phone's back button or gesture) closes the task's window or the phone menu, not the page under it.
  // (The window asks first if something typed in it isn't saved: then it may stay open.)
  const closeTaskWindow = useRef<(() => boolean) | null>(null);
  useBackCloses('taskWindow', modalTask !== null, () => {
    if (closeTaskWindow.current) return closeTaskWindow.current();
    setModalTask(null);
    return true;
  });
  useBackCloses('tour', tour.run !== null && !tour.run.leaving, () => {
    tour.leave('ended');
    return true;
  });
  // (Opened for the tour, the menu is part of that: Back ends the tour.)
  useBackCloses('menu', sidebarOpen && !tour.run, () => {
    setSidebarOpen(false);
    return true;
  });
  // Team mode's windows too (Team pages review #1): giving or editing a task, a member's task, and New team.
  // Opened over a task's chat, Back closes the window and leaves the chat open.
  const closeTeamWindow = useRef<(() => boolean) | null>(null);
  useBackCloses('teamWindow', teamWindow !== null, () => {
    if (closeTeamWindow.current) return closeTeamWindow.current();
    setTeamWindow(null);
    return true;
  });
  // Left Settings (any way: the sidebar, Back, a notification) with a new name typed but not saved: ask about it then,
  // over the page you went to, instead of losing it without a word (Settings review #8).
  const nameDraft = useRef<string | null>(null);
  const keepNameDraft = (name: string | null) => {
    nameDraft.current = name;
  };
  const [unsavedName, setUnsavedName] = useState<string | null>(null);
  useEffect(() => {
    if (onSettings || !nameDraft.current) return;
    setUnsavedName(nameDraft.current);
    nameDraft.current = null;
  }, [onSettings]);
  const closeUnsavedName = useRef<(() => boolean) | null>(null);
  useBackCloses('unsavedName', unsavedName !== null, () => {
    if (closeUnsavedName.current) return closeUnsavedName.current();
    setUnsavedName(null);
    return true;
  });
  const closeNewTeam = useRef<(() => boolean) | null>(null);
  useBackCloses('newTeam', newTeamOpen, () => {
    if (closeNewTeam.current) return closeNewTeam.current();
    setNewTeamOpen(false);
    return true;
  });
  useBackCloses('saveAccount', savingAccount, () => {
    setSavingAccount(false);
    return true;
  });
  useBackCloses('reminders', isMobile && tasks.some((t) => t.id === reminderFor), () => {
    setReminderFor(null);
    return true;
  });
  useBackCloses('addToAll', askAll !== null, () => {
    askAll?.answer(null);
    setAskAll(null);
    return true;
  });

  useEffect(() => {
    keepMenuSmall(menuSmall);
  }, [menuSmall]);

  // Desktop: the menu's width, and making it small (or wide again). The page beside it glides along only while it slides
  // (`menu-sliding`): when you drag the menu's edge, the page has to stay with the mouse.
  const menu = useBoxWidth(MENU_WIDTH);
  const [menuSliding, setMenuSliding] = useState(false);
  const makeMenu = (small: boolean) => {
    setMenuSmall(small);
    if (small !== menuSmall) setMenuSliding(true);
  };
  useEffect(() => {
    if (!menuSliding) return;
    const done = setTimeout(() => setMenuSliding(false), MENU_SLIDE_MS);
    return () => clearTimeout(done);
  }, [menuSliding, menuSmall]);
  const resizeMenu = (wanted: number, done: boolean) => {
    makeMenu(wanted < MENU.snap);
    if (wanted >= MENU.snap) menu.resize(wanted, done);
  };
  // Dragged until it was small: with the tick, it gets back the width it had before that. (Only once it is small on the
  // page, or it would jump to that width first.)
  const { undo: undoMenuDrag } = menu;
  useLayoutEffect(() => {
    if (menuSmall) undoMenuDrag();
  }, [menuSmall]); // (undoMenuDrag is read as it is then)

  // Pressing the tick: close the drawer on phones, make the menu small or wide again on desktop.
  const pressTick = () => (isMobile ? setSidebarOpen(false) : makeMenu(!menuSmall));

  // A notification pressed in the bell: go to what it's about.
  const openNotification = (n: AppNotification) => {
    const target = targetOf(n);
    if (!target) return;
    // The phone menu or a window was open: the new page takes its step in the history (useBackCloses),
    // so Back from there doesn't bring them back.
    const replace = sidebarOpen || modalTask !== null || teamWindow !== null || newTeamOpen;
    setSidebarOpen(false);
    setModalTask(null);
    setTeamWindow(null);
    setNewTeamOpen(false);
    switch (target.to) {
      case 'chat':
        navigate(`/team/${target.teamId}?chat=${target.taskId}`, { replace, state: { chatOpened: true } satisfies ChatState });
        break;
      case 'task':
        // To the team's page, where the card has the buttons (Hand in, Mark done, Send back…), not its window.
        navigate(`/team/${target.teamId}`, { replace });
        pointAt(target.taskId);
        if (!teamTasks?.some((t) => t.id === target.taskId)) void reloadTeamTasks(); // just given: not loaded yet
        break;
      case 'personal-task':
        navigate('/', { replace });
        // Make sure its card shows: back to All tasks with no search or filters (unless it shows already).
        if (!visibleTasks.some((t) => t.id === target.taskId)) {
          setView('all');
          setSearch('');
          setStatusFilter('any');
          setPriorityFilter('any');
        }
        pointAt(target.taskId);
        break;
      case 'members':
        navigate(`/team/${target.teamId}/members`, { replace });
        break;
      case 'team':
        navigate(`/team/${target.teamId}`, { replace });
        break;
      case 'dm':
        navigate(`/team/chats?dm=${target.chatId}`, { replace, state: { chatOpened: true } satisfies ChatState });
        break;
    }
  };

  // Reminders that went off: the bell's unread 'reminder' notifications of the last day, for tasks still to do.
  // Each shows in a box in the corner until it's handled (closed, opened, snoozed, stopped, done: hidden at once,
  // then read). A repeating one's line comes back with a new time each time it goes off: a new box (reminderAlertKey).
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const handle = (n: AppNotification) => {
    setHandled((h) => new Set(h).add(reminderAlertKey(n)));
    void closePopUps([n.id]); // its pop-up on this device, if it has one
  };
  const unhandle = (n: AppNotification) =>
    setHandled((h) => {
      const left = new Set(h);
      left.delete(reminderAlertKey(n));
      return left;
    });
  const alerts = useMemo(() => {
    if (onlyCopy) return []; // (the task may be done already, on another device)
    const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
    return (notes.items ?? []).filter(
      (n) =>
        n.kind === 'reminder' &&
        !n.read &&
        !handled.has(reminderAlertKey(n)) &&
        n.remindFor &&
        Date.parse(n.remindFor) > dayAgo &&
        tasks.some((t) => t.id === n.taskId && t.status !== 'done'),
    );
  }, [notes.items, handled, tasks, onlyCopy, now]);
  const openReminder = (n: AppNotification) => {
    handle(n);
    notes.markRead([n.id]);
    openNotification(n);
  };
  const snoozeReminder = (n: AppNotification, minutes: number) => {
    handle(n);
    reminderService!.snooze(n.id, minutes).then(
      () => {
        void notes.reload();
        void reminders.reload();
      },
      (err: unknown) => {
        unhandle(n);
        setError(err instanceof Error ? err.message : 'Couldn’t snooze it.');
      },
    );
  };
  // Stop, on a repeating one: the task's repeating reminders go (and their line is read).
  const stopReminder = (n: AppNotification) => {
    handle(n);
    if (!n.taskId) return;
    // (A task with a daily one and one every few hours: only the kind this box is about.)
    const daily = n.repeatDays !== null;
    const both = reminders.byTask.get(n.taskId)?.some((r) => r.daily) ?? false;
    reminderService!.stopRepeating(n.taskId, daily || both ? daily : null).then(
      () => {
        void notes.reload();
        void reminders.reload();
      },
      (err: unknown) => {
        unhandle(n);
        setError(err instanceof Error ? err.message : 'Couldn’t stop it.');
      },
    );
  };
  const finishReminded = (n: AppNotification) => {
    if (locked()) return;
    const task = tasks.find((t) => t.id === n.taskId && t.status !== 'done');
    if (task?.repeat) return setDone(task, true); // (that handles all that was said about this one)
    handle(n);
    notes.markRead([n.id]);
    if (task) setDone(task, true);
  };
  // While you're in another tab or app, the browser's own pop-up too (if you allowed them). Once per reminder.
  // Not with pop-ups with the app closed on here: that one comes anyway (the same pop-up, from the service worker).
  const openReminderRef = useRef(openReminder);
  useEffect(() => {
    openReminderRef.current = openReminder;
  });
  useEffect(() => {
    for (const n of alerts) {
      const key = reminderAlertKey(n); // a repeating one pops up each time it goes off
      if (!firstTimeSeen(key) || (document.visibilityState === 'visible' && document.hasFocus()) || popUpsComeByPush(user.id)) continue;
      const task = tasks.find((t) => t.id === n.taskId);
      popUp(`⏰ ${task?.title ?? n.taskTitle ?? 'Reminder'}`, dueLine(task?.dueDate ?? null, Date.now(), n.remindFor), key, () => openReminderRef.current(n));
    }
  }, [alerts, tasks]);
  // Pop-ups with the app closed (services/push.ts): with them on here, the device is saved again as the app opens
  // (its address can change). Pressing one opens what it's about, like pressing it in the bell: the app was open
  // (the service worker says which), or it opened at /?notification=<id>. Once the bell has it, it opens (and is read).
  useEffect(() => {
    if (!checkingLogin) void pushService?.refresh(user.id).catch(() => undefined); // (not with a login that has ended)
  }, [user.id, checkingLogin]);
  const [pressed, setPressed] = useState<string | null>(null);
  const reloadBell = notes.reload;
  useEffect(() => onPopUpPressed((id) => void reloadBell().finally(() => setPressed(id))), [reloadBell]);
  const pressedInAddress = searchParams.get('notification');
  useEffect(() => {
    if (!pressedInAddress) return;
    setPressed(pressedInAddress);
    setSearchParams(
      (params) => {
        params.delete('notification');
        return params;
      },
      { replace: true },
    );
  }, [pressedInAddress, setSearchParams]);
  useEffect(() => {
    if (!pressed || !notes.items) return;
    setPressed(null);
    const n = notes.items.find((x) => x.id === pressed);
    if (!n) return; // cleared meanwhile (or someone else's: they logged out here)
    if (n.kind === 'reminder') openReminder(n);
    else {
      notes.markRead([n.id]);
      openNotification(n);
    }
  }, [pressed, notes.items]);

  // The ⏰ pop-over closes when you go to another page or mode.
  useEffect(() => setReminderFor(null), [mode, view, onSettings]);

  // The task's window saved: then the reminders added and removed in it. (If one doesn't save, the task has: say so
  // on the page, rather than in the window, where saving again would add a new task twice.)
  async function saveReminders(taskId: string, changes: ReminderChanges | undefined) {
    if (!reminderService || !changes || (!changes.add.length && !changes.remove.length)) return;
    if (!hasInternet() || loadWaiting(user.id).some((w) => w.id === taskId)) {
      // The task itself waits on this device: the server can't put a reminder on it yet.
      const text = 'The task is saved, but not its reminders: set them once you’re back online.';
      if (hasInternet()) setError(text);
      else say(text);
      return;
    }
    try {
      for (const id of changes.remove) await reminderService.remove(id);
      for (const when of changes.add) await reminderService.add(taskId, when);
    } catch (err) {
      setError(`The task is saved, but not all its reminders: ${err instanceof Error ? err.message : 'something went wrong.'}`);
    } finally {
      void reminders.reload();
    }
  }

  const toMeTasks = useMemo(() => teamTasks?.filter((t) => t.assigneeId === user.id && t.ownerId !== user.id) ?? null, [teamTasks, user.id]);
  const byMeTasks = useMemo(() => teamTasks?.filter((t) => t.ownerId === user.id) ?? null, [teamTasks, user.id]);
  const openByMe = (byMeTasks ?? []).filter((t) => t.status !== 'done').length;
  const teamLoading = !noTeams && !teamTasks; // ("Nothing to do right now" wouldn't be true yet)
  // Tasks you gave that were handed in and wait for your check: the bell blinks until you've checked them all.
  const waiting = useMemo(() => new Set((byMeTasks ?? []).filter((t) => t.status === 'submitted').map((t) => t.id)), [byMeTasks]);
  const teamCounts: TeamTaskCounts = useMemo(() => {
    const toDo = (toMeTasks ?? []).filter((t) => t.status === 'todo' || t.status === 'in_progress');
    // New chat messages (not counting the chat that's open: you're reading it).
    const unread = (list: TeamTask[] | null) => (list ?? []).reduce((n, t) => n + (t.id === chatTaskId ? 0 : t.chatUnread), 0);
    const unreadToMe = unread(toMeTasks);
    const unreadByMe = unread(byMeTasks);
    const unreadDms = (chatDeletes.chats ?? []).reduce((n, c) => n + (c.id === dmId ? 0 : c.unread), 0);
    return {
      toDo: toDo.length,
      overdue: toDo.some((t) => teamTaskState(t, now) === 'overdue'),
      waiting: (byMeTasks ?? []).filter((t) => t.status === 'submitted').length,
      ownsTeam: ownedTeams.length > 0,
      unreadToMe,
      unreadByMe,
      unreadDms,
      // "Chats" in the sidebar: every new message, in personal chats and on tasks.
      unreadChats: unreadDms + unread(teamTasks),
    };
  }, [toMeTasks, byMeTasks, teamTasks, chatDeletes.chats, ownedTeams.length, now, chatTaskId, dmId]);

  // Where "Give a task" (and the N key) gives one: the team page you own, or your first team on "Tasks I gave".
  const giveTeamId =
    currentTeam?.role === 'owner' && !membersPageMatch ? currentTeam.id : listPage === 'by-me' ? (ownedTeams[0]?.id ?? null) : null;
  const openGive = () => giveTeamId && setTeamWindow({ kind: 'give', teamId: giveTeamId });

  // "Take the tour again" (at the bottom of the left bar for some days, and in Settings): from the page it starts on.
  const tourAgain = (button: Element) => {
    tour.call(button);
    setSidebarOpen(false);
    if (mode === 'personal') setView('all');
    clearFilters();
    const start = mode === 'personal' ? '/' : currentTeam && !membersPageMatch ? location.pathname : '/team';
    if (location.pathname !== start || location.search) navigate(start, { replace: sidebarOpen });
    window.scrollTo(0, 0);
  };
  // The lit button itself, pressed during the tour: it does what it does, and Tasky goes on after it.
  const pressInTour = (press: TourNote['press']) => {
    if (offline) return;
    if (press === 'newTask') setModalTask('new');
    else if (press === 'give') openGive();
    else {
      tour.leave('ended'); // (he comes back for the new team's own buttons)
      setNewTeamOpen(true);
    }
  };

  // Delete, "Delete all" (the owner) and "Remove from my list" / "Clear all" (the member): gone at once, with Undo.
  const removeTeamTasks = (list: TeamTask[], text: string) => {
    oneNote();
    list.forEach((t) => deletedHere.current.add(t.id)); // its chat, if it's open, closes without "isn't there any more"
    moveTeamCards({ kind: 'delete' });
    teamDeleting.remove(list, text);
  };
  const deleteTeamTask = (task: TeamTask) => {
    const keeps = task.status === 'done' && task.assigneeInTeam && task.assigneeId !== null && task.assigneeId !== user.id;
    removeTeamTasks([task], `Deleted “${shortName(task.title)}”${keeps ? ' from your list' : ''}`);
  };
  const onDeleteDone = (done: TeamTask[]) =>
    removeTeamTasks(done, `Deleted ${done.length} done task${done.length === 1 ? '' : 's'} from your list`);
  const onHideDone = (done: TeamTask[]) =>
    removeTeamTasks(
      done,
      done.length === 1 ? `Removed “${shortName(done[0].title)}” from your list` : `Removed ${done.length} done tasks from your list`,
    );

  /** The same handlers for every team task list. */
  const teamListProps = {
    userId: user.id,
    now,
    onOpen: (task: TeamTask) => setTeamWindow({ kind: 'task', id: task.id, opened: task }),
    onDetails: (task: TeamTask) => setTeamWindow({ kind: 'view', id: task.id }),
    onChat: openChat,
    chatTaskId,
    onStatus: (task: TeamTask, status: TaskStatus) => {
      moveTeamCards(statusMove(task.id, task.status, status)); // (the status shows at once)
      void reportTeam(updateTeamTask(task.id, { status }));
    },
    onDelete: deleteTeamTask,
    onHideDone,
    flash,
    motion: teamMotion,
  };

  const counts = useMemo(() => {
    return Object.fromEntries(
      VIEWS.map((v) => [v.id, tasks.filter((t) => matchesView(t, v.id, now)).length]),
    ) as Record<View, number>;
  }, [tasks, now]);

  // Finished tasks that were due today: with none left to do, "All done for today 🎉" (instead of "0 tasks left").
  const allDoneToday = useMemo(() => counts.today === 0 && doneToday(tasks, now) > 0, [counts, tasks, now]);

  const showStatusFilter = filtersStatus(view);

  // What the search and the filters let through.
  const passes = useMemo(() => {
    // Each word you search for can be anywhere in the name or the details, in any order ("grandma trip" finds
    // "Call grandma" with "Ask about the trip" in its details; asked by the user 24 Dec 2026).
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (t: Task) => {
      const text = `${t.title}\n${t.description}`.toLowerCase();
      return (
        (!showStatusFilter || statusFilter === 'any' || t.status === statusFilter) &&
        (priorityFilter === 'any' || t.priority === priorityFilter) &&
        words.every((w) => text.includes(w))
      );
    };
  }, [search, statusFilter, showStatusFilter, priorityFilter]);
  // (On Completed, the order "by date" is by the day you finished them, the last one first.)
  const visibleTasks = useMemo(
    () => sortTasks(tasks.filter((t) => matchesView(t, view, now) && passes(t)), sort === 'due' && view === 'completed' ? 'finished' : sort),
    [tasks, view, passes, sort, now],
  );
  // All tasks: the open ones are cards, and the finished ones have a box of their own under them (DoneBox): the ones you
  // finished last on top, unless you picked another order.
  const [openOnes, doneOnes] = useMemo(() => {
    if (view !== 'all') return [visibleTasks, []];
    const done = visibleTasks.filter((t) => !isActive(t));
    return [visibleTasks.filter(isActive), sort === 'due' ? sortTasks(done, 'finished') : done];
  }, [visibleTasks, view, sort]);
  const [doneOpen, setDoneOpen] = useState(false); // ("Show all")
  // A long list that's there as the app opens (the copy kept on this device): the cards you can see come first, and the rest
  // right after. On a slow phone, 300 cards take two seconds, and until then the page would be empty.
  const [wholeList, setWholeList] = useState(false);
  useEffect(() => startTransition(() => setWholeList(true)), []);
  const listed = wholeList ? openOnes : openOnes.slice(0, FIRST_CARDS);
  // A notification pointed at a finished one that's folded away: they all show, so its row can glow.
  useEffect(() => {
    if (flash && doneOnes.findIndex((t) => t.id === flash.id) >= DONE_SHOWN) setDoneOpen(true);
  }, [flash, doneOnes]);
  // Today, Upcoming, Overdue and Completed have a colour and two looks of their own (asked by the user 27 Dec 2026).
  const dayPage: DayView | null = mode === 'personal' && !onSettings && view !== 'all' ? view : null;
  const dayTop = dayPage !== null && look === 'list'; // (the page's name is in it, not in the heading)

  // Press "N" anywhere (outside a text field) to add a task. In Team mode: to give one, where you can.
  useEffect(() => {
    if (onSettings || (mode !== 'personal' && !giveTeamId)) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
      // (The bell's list too: it lives in the sidebar, so it's looked for on the page.)
      const windowOpen =
        modalTask || savingAccount || newTeamOpen || teamWindow || chatPageOpen || tour.run || document.querySelector('.modal-overlay, .notif-panel, .reminder-popover, .add-all');
      if (!typing && !windowOpen && e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (mode !== 'personal' && locked()) return;
        if (mode === 'personal') setModalTask('new');
        else if (giveTeamId) setTeamWindow({ kind: 'give', teamId: giveTeamId });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onSettings, giveTeamId, modalTask, savingAccount, newTeamOpen, teamWindow, chatPageOpen, tour.run, offline]);

  // Something just deleted (its Undo still showing) is deleted first, while you're still logged in: before logging out,
  // here or everywhere, and before deleting the account.
  const finishDeletes = () => Promise.all([deleting.commit(), teamDeleting.commit(), chatDeletes.commit(), notes.finishClear()]);

  const beforeLogOutEverywhere = async () => {
    await finishDeletes();
    if (!(await mayLogOut(user.id))) throw new Error('You’re still logged in: some changes haven’t been sent yet.');
  };

  // A guest has no email or password, so once they log out there's no way back into their tasks.
  const handleSignOut = () => {
    if (
      user.isGuest &&
      !window.confirm('You’re using a guest account. If you log out, you can’t get back to these tasks. Log out anyway?\n\nTip: press Cancel, then “Save account” to keep them.')
    ) {
      return;
    }
    void finishDeletes()
      .catch(() => undefined)
      .then(() => mayLogOut(user.id)) // (changes made offline: sent first, or it asks)
      .then((yes) => (yes ? signOut() : undefined));
  };

  // Delete: gone at once, with "Deleted … · Undo" at the bottom for a few seconds, instead of asking "Are you sure?"
  // first (asked by the user 24 Dec 2026). The card's bin, the window's Delete button, and the Completed list's bin.
  const handleDelete = (task: Task) => {
    oneNote();
    moveCards({ kind: 'delete' });
    deleting.remove([task], `Deleted “${shortName(task.title)}”${task.repeat ? '. It won’t come again' : ''}`);
  };
  const handleDeleteCompleted = () => {
    const done = tasks.filter((task) => task.status === 'done');
    if (!done.length) return;
    oneNote();
    moveCards({ kind: 'delete' });
    deleting.remove(done, done.length === 1 ? 'Deleted 1 completed task' : `Deleted ${done.length} completed tasks`);
  };
  // Clearing a notification (or all, with the bin): with Undo in the same note.
  const mayClearNotes = () => {
    if (locked()) return false;
    setAdded(null);
    void deleting.commit();
    void teamDeleting.commit();
    void chatDeletes.commit();
    return true;
  };
  const { undo, commit } = deleting;
  // A new task that went to another list, or that the search or filters hide: a note says where it went, and Show
  // takes you there (asked by the user 24 Dec 2026, idea C of the animation preview). One that shows here glows.
  const [added, setAdded] = useState<{ task: Task; home: View; text: string; n: number } | null>(null);
  const addedCount = useRef(0);
  // Once the window has closed (Save: the window first fades away, then this).
  const afterClose = useRef<(() => void) | null>(null);
  const landed = (task: Task) => {
    const here = matchesView(task, view, now);
    if (here && passes(task)) {
      pointAt(task.id); // it shows: it glows where it landed (and the page scrolls to it)
      return;
    }
    moveCards(null); // (it isn't coming to this list)
    // The list it's on: the first of these that has it.
    const home: View = here ? view : (['overdue', 'today', 'upcoming'] as const).find((v) => matchesView(task, v, now)) ?? 'all';
    const label = VIEWS.find((v) => v.id === home)!.label;
    const text = here
      ? `Added, but ${searching && filtering ? 'your search and filters hide' : searching ? 'your search hides' : 'your filters hide'} it`
      : home === 'all'
        ? 'Added to All tasks (it has no due date)'
        : `Added to ${label} (${home === 'overdue' ? 'it was due' : 'due'} ${dueWhen(task.dueDate!)})`;
    oneNote();
    setAdded({ task, home, text, n: ++addedCount.current });
  };
  const showAdded = () => {
    if (!added) return;
    setAdded(null);
    setView(added.home);
    if (!passes(added.task)) clearFilters();
    pointAt(added.task.id);
  };
  // What you wrote in a chat without internet has been sent, or the server didn't take it. (In that chat you see it yourself.)
  const [writtenSeen, setWrittenSeen] = useState({ sent: 0, refused: 0 });
  const openName = chatTask ? `task ${chatTask.id}` : dmChat ? `dm ${dmChat.id}` : null;
  const refusedIn = written.refused && `${written.refused.message.kind} ${written.refused.message.chat}`;
  useEffect(() => {
    if (openName && written.sent) setWrittenSeen((s) => ({ ...s, sent: written.sent!.n }));
  }, [written.sent]); // (as it is then)
  useEffect(() => {
    if (openName && openName === refusedIn) setWrittenSeen((s) => ({ ...s, refused: written.refused!.n }));
  }, [written.refused, openName]);
  const refusedNote = (): ToastNote | null => {
    if (!written.refused || written.refused.n === writtenSeen.refused) return null;
    const { message, n } = written.refused;
    const { kind, chat, key, body, failed } = message;
    const there = kind === 'dm' ? dmChats?.some((c) => c.id === chat) : teamTasks?.some((t) => t.id === chat);
    const seen = () => {
      setWrittenSeen((s) => ({ ...s, refused: n }));
      if (!there) dropMessage(user.id, key); // (its chat is gone: nobody could find it again)
    };
    const show = () => {
      seen();
      navigate(kind === 'dm' ? `/team/chats?dm=${chat}` : `/team/chats?chat=${chat}`, { state: { chatOpened: true } satisfies ChatState });
    };
    return { key: `refused-${n}`, text: `“${shortName(body)}” wasn’t sent. ${failed}`, action: there ? 'Show' : 'OK', onAction: there ? show : seen, time: 2 * ADDED_MS, onTimeUp: seen };
  };
  const undoDelete = useCallback(() => {
    moveCards({ kind: 'restore' });
    undo();
  }, [moveCards, undo]);
  const { undo: undoTeam, commit: commitTeam, pending: teamPending } = teamDeleting;
  const undoTeamDelete = useCallback(() => {
    teamPending?.tasks.forEach((t) => deletedHere.current.delete(t.id));
    teamMotion.forEach((prepare) => prepare({ kind: 'restore' }));
    undoTeam();
  }, [teamPending, undoTeam, teamMotion]);
  const undoTick = () => {
    if (!ticked) return;
    const { task, next } = ticked;
    const { status, startDate, dueDate, repeat } = task; // (as it was before the tick)
    if (next) void report(takeBack(task, next.copy, { status, startDate, dueDate, repeat }));
    else setDone(task, false);
  };
  const tickedText = (task: Task, next?: string) =>
    `“${shortName(task.title)}” is done${next ? `. Next one: ${inSentence(dayShort(next, now))}` : ', so its daily reminder stops'}`;
  // The note at the bottom: Undo for a delete, or where a new task went (the Toast keeps its time by `key`).
  const pending = deleting.pending;
  const note: ToastNote | null = pending
    ? { key: `deleted-${pending.n}`, text: pending.text, action: 'Undo', onAction: undoDelete, time: UNDO_MS, onTimeUp: commit, bar: true, undoKey: true }
    : teamPending
      ? { key: `team-deleted-${teamPending.n}`, text: teamPending.text, action: 'Undo', onAction: undoTeamDelete, time: UNDO_MS, onTimeUp: commitTeam, bar: true, undoKey: true }
      : chatDeletes.pending
      ? { key: `chat-deleted-${chatDeletes.pending.n}`, text: chatDeletes.pending.text, action: 'Undo', onAction: chatDeletes.undo, time: UNDO_MS, onTimeUp: chatDeletes.commit, bar: true, undoKey: true }
      : notes.cleared
      ? { key: `cleared-${notes.cleared.n}`, text: notes.cleared.text, action: 'Undo', onAction: notes.undoClear, time: UNDO_MS, onTimeUp: notes.finishClear, bar: true, undoKey: true, near: '.notif-panel' }
      : lockedNote
      ? { key: `offline-${lockedNote.n}`, text: lockedNote.text, action: 'OK', onAction: () => setLockedNote(null), time: ADDED_MS, onTimeUp: () => setLockedNote(null), near: '.notif-panel' }
      : added
      ? { key: `added-${added.n}`, text: added.text, action: 'Show', onAction: showAdded, time: ADDED_MS, onTimeUp: () => setAdded(null) }
      : ticked
      ? { key: `ticked-${ticked.n}`, text: tickedText(ticked.task, ticked.next?.due), action: 'Undo', onAction: undoTick, time: ADDED_MS, onTimeUp: () => setTicked(null), undoKey: true }
      : refusedNote() ??
        (sent && sent.n !== sentSeen
      ? { key: `sent-${sent.n}`, text: `Back online: ${sent.count} change${sent.count === 1 ? '' : 's'} sent`, action: 'OK', onAction: () => setSentSeen(sent.n), time: ADDED_MS, onTimeUp: () => setSentSeen(sent.n) }
      : written.sent && written.sent.n !== writtenSeen.sent
      ? { key: `written-${written.sent.n}`, text: `Back online: ${written.sent.count} message${written.sent.count === 1 ? '' : 's'} sent`, action: 'OK', onAction: () => setWrittenSeen((s) => ({ ...s, sent: written.sent!.n })), time: ADDED_MS, onTimeUp: () => setWrittenSeen((s) => ({ ...s, sent: written.sent!.n })) }
      : old && mode === 'personal' && !onSettings
      ? { key: 'old', text: `From ${agoOrWhen(old.at)}${old.coming ? ' · updating…' : ''}` }
      : null);

  // No internet, and this device has never had your tasks.
  const nothingHere = offline && savedAt === null && !allTasks.length;
  // Opened with no internet: there's no copy of the reminders, and "none" would be wrong, so nothing is said about them.
  const remindersKnown = Boolean(reminderService) && !(offline && !reminders.list);
  const changesText = `${waitingChanges} change${waitingChanges === 1 ? '' : 's'}`;
  const messagesText = `${written.waiting} message${written.waiting === 1 ? '' : 's'}`;
  const currentView = VIEWS.find((v) => v.id === view)!;
  const activeCount = tasks.filter((t) => t.status !== 'done').length;
  const firstName = user.name.split(' ')[0];
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const searching = search.trim() !== '';
  const filtering = (showStatusFilter && statusFilter !== 'any') || priorityFilter !== 'any';
  const filtersActive = searching || filtering;
  // Today's list, empty because everything due today is finished.
  const celebrating = view === 'today' && !filtersActive && allDoneToday;
  // "No tasks match": one button takes the search and the filters away (not the list or the order).
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('any');
    setPriorityFilter('any');
  };
  // Phones: the bell is in the menu, so while that's closed, the menu button has a dot. What the dot stands for: new
  // notifications, and tasks waiting for your check (it blinks).
  const newNotes = [notes.unread ? `${notes.unread} new notification${notes.unread === 1 ? '' : 's'}` : '', waiting.size ? waitingText(waiting.size) : '']
    .filter(Boolean)
    .join(', ');
  const bellDot = (notes.unread > 0 || waiting.size > 0) && <span className={`bell-dot ${waiting.size ? 'waiting' : ''}`} aria-hidden="true" />;
  const onlyIcons = !isMobile && menuSmall;

  // What a page of tasks says while they aren't there: a bar where the words will be, or that they wait for the internet.
  const waitingFor = nothingHere ? 'Waiting for the internet' : loading ? <WordsSoon w={11} label="Loading your tasks…" /> : undefined;
  // Under the page's name, over the big cards (the coloured top has its own words).
  const dayLine = dayPage && (waitingFor ?? pageLine(dayPage, tasks, now));
  const dayLate = view === 'today' ? counts.overdue : 0;
  // What the buttons on a card do, as things are now. The cards themselves always get the same four functions, so a card
  // is only drawn again when something on it is different (TaskItem, BigCard).
  const onCard = useRef<Record<'toggle' | 'edit' | 'remove' | 'remind', (task: Task) => void>>(null);
  const [cardButtons] = useState(() => ({
    onToggle: (task: Task) => onCard.current?.toggle(task),
    onEdit: (task: Task) => onCard.current?.edit(task),
    onDelete: (task: Task) => onCard.current?.remove(task),
    onReminders: (task: Task) => onCard.current?.remind(task),
  }));
  useLayoutEffect(() => {
    onCard.current = {
      toggle: (task) => setDone(task, task.status !== 'done'),
      edit: setModalTask,
      remove: handleDelete,
      remind: (task) => void (locked('Setting a reminder') || setReminderFor((open) => (open === task.id ? null : task.id))),
    };
  });
  /** A task of yours on a list; `beside`, `at`: on the line of a page with a colour (DayLine). */
  const taskCard = (task: Task, beside?: Beside, at?: number) => (
    <TaskItem
      key={cardKey(task)}
      now={now}
      task={task}
      beside={beside}
      at={at}
      showAdded={sort === 'created'}
      {...cardButtons}
      flash={flash?.id === task.id ? flash.n : 0}
      reminders={remindersKnown ? (reminders.byTask.get(task.id) ?? NO_REMINDERS) : undefined}
      remindersPanel={
        reminderFor === task.id
          ? (button) => (
              <ReminderPopover
                task={task}
                reminders={reminders.byTask.get(task.id) ?? []}
                missing={reminders.missing}
                onAdd={async (when) => {
                  await reminderService!.add(task.id, when);
                  await reminders.reload();
                }}
                onRemove={async (id) => {
                  await reminderService!.remove(id);
                  await reminders.reload();
                }}
                onAddToAll={addToAll}
                onClose={(byKey) => {
                  setReminderFor(null);
                  if (byKey) button?.focus();
                }}
              />
            )
          : undefined
      }
    />
  );

  return (
    <div
      ref={shell}
      className={`app-shell ${onlyIcons ? 'menu-small' : ''} ${menuSliding ? 'menu-sliding' : ''} ${offline ? 'offline' : ''} ${offline && !teamAway ? 'has-offline-bar' : ''}`}
      // (Here and not on <main>: the sky behind the page and the left bar take the page's colours too.)
      data-page={dayPage ?? undefined}
      data-look={dayPage ? look : undefined}
      data-tour={tour.run ? (tour.run.from ? 'button' : 'logo') : undefined} // (Tasky is out of it: it's empty meanwhile)
    >
      <Sidebar
        user={user}
        mode={mode}
        view={view}
        counts={counts}
        teams={teams}
        teamsBefore={offline ? null : teamsBefore} // (without internet nothing is on its way)
        onNewTeam={() => setNewTeamOpen(true)}
        teamCounts={teamCounts}
        open={sidebarOpen}
        small={onlyIcons}
        onSettings={onSettings}
        settingsPath={settingsPath}
        onSelect={(v) => {
          setView(v);
          // From Settings, a Personal view takes you back to your tasks (in the phone menu's place in the history).
          if (onSettings) navigate('/', { replace: sidebarOpen });
        }}
        onClose={() => setSidebarOpen(false)}
        onTick={pressTick}
        onSignOut={handleSignOut}
        bell={notificationService ? <NotificationBell notes={notes} onPick={openNotification} settingsPath={settingsPath} waiting={waiting} mayClear={mayClearNotes} replace={sidebarOpen} small={onlyIcons} /> : undefined}
        tour={tour.offered && !offline ? <TourAgain onPress={tourAgain} small={onlyIcons} /> : undefined}
      />
      {!isMobile && (
        <BoxEdge
          className="menu-edge"
          label="Width of the menu"
          title={
            menuSmall
              ? 'Drag to make the menu wide again (or double-click)'
              : 'Drag to make the menu thinner or wider. Double-click: only its icons, or back to normal'
          }
          width={menuSmall ? MENU.small : menu.width}
          min={MENU.small}
          max={MENU.max}
          gap={[MENU.small, MENU.min]}
          now={() => (menuSmall ? MENU.small : menu.now())}
          onResize={resizeMenu}
          onToggle={() => {
            if (menuSmall) makeMenu(false);
            else if (menu.now() === MENU.normal) makeMenu(true);
            else menu.glideTo(MENU.normal);
          }}
        />
      )}

      {offline &&
        !teamAway &&
        (chatPageOpen && written.waiting > 0 ? (
          <OfflineBar short={`No internet · ${messagesText} waiting`}>No internet · {messagesText} waiting, sent when you’re back online</OfflineBar>
        ) : chatPageOpen ? (
          <OfflineBar short="No internet · New messages come later">No internet · New messages come when you’re back online</OfflineBar>
        ) : onSettings ? (
          <OfflineBar short="No internet · Changes can’t be saved">No internet · Changes here can’t be saved now</OfflineBar>
        ) : waitingChanges > 0 ? (
          <OfflineBar short={`No internet · ${changesText} waiting`}>
            No internet · {changesText} saved on this device, sent when you’re back online
          </OfflineBar>
        ) : savedAt === null ? (
          <OfflineBar short="No internet">No internet · Your tasks load when you’re back online</OfflineBar>
        ) : (
          <OfflineBar short={`No internet · Tasks saved ${pastWhen(savedAt)}`}>No internet · You see your tasks from {pastWhen(savedAt)}</OfflineBar>
        ))}

      {nextPage && (
        <div className="next-page" data-page={mode === 'personal' && nextPage.id !== 'all' ? nextPage.id : undefined} aria-hidden="true">
          <nextPage.icon size={24} />
          <span>{nextPage.label}</span>
        </div>
      )}

      {/* Light/dark button in the top-right corner, like on the log-in page. It sits outside <main>
          on purpose: <main> is a size container, which would pin it to the content column instead. */}
      <ThemeToggle className="page-theme" />

      {/* While the chat page covers it, the page under it can't be reached with the keyboard either. */}
      <main className="main" inert={chatPageOpen}>
        {isMobile && <PhoneBar card={dayTop} />}
        <header className={`page-header ${dayTop ? 'only-greeting' : ''}`}>
          {isMobile && (
            <button className="icon-btn menu-btn" onClick={() => setSidebarOpen(true)} aria-label={newNotes ? `Open menu (${newNotes})` : 'Open menu'}>
              <Menu size={20} />
              {bellDot}
            </button>
          )}
          <div className="page-heading">
            {/* On phones only the greeting shows (the date is hidden there, see .eyebrow-date in styles.css). */}
            <p className="eyebrow">
              {greeting()}, {firstName}
              {!(dayTop && view === 'today') && <span className="eyebrow-date"> · {today}</span>}
            </p>
            {onSettings ? (
              <>
                <h1>Settings</h1>
                <p className="muted">Your profile, the look, notifications, privacy and your account</p>
              </>
            ) : teamAway ? (
              <>
                <h1>Team</h1>
                <p className="muted">You’re offline · waiting for the internet</p>
              </>
            ) : mode === 'team' && listPage === 'to-me' ? (
              <>
                <h1>Given to me</h1>
                <p className="muted">
                  {teamLoading ? <WordsSoon w={9} label="Loading the tasks…" /> : teamCounts.toDo === 0 ? 'Nothing to do right now' : `${teamCounts.toDo} to do`}
                  {toMeTasks?.some((t) => t.status === 'submitted') &&
                    ` · ${toMeTasks.filter((t) => t.status === 'submitted').length} waiting for a check`}
                </p>
              </>
            ) : mode === 'team' && listPage === 'by-me' ? (
              <>
                <h1>Tasks I gave</h1>
                <p className="muted">
                  {teamLoading ? (
                    <WordsSoon w={9} label="Loading the tasks…" />
                  ) : openByMe === 0 ? (
                    'Nothing open right now'
                  ) : (
                    `${openByMe} open · ${teamCounts.waiting || 'nothing'} to check`
                  )}
                </p>
              </>
            ) : mode === 'team' && teamId ? (
              currentTeam && membersPageMatch ? (
                <>
                  <h1 className="team-title">{currentTeam.name}</h1>
                  <p className="muted">All members</p>
                </>
              ) : currentTeam ? (
                <>
                  <h1 className="team-title">{currentTeam.name}</h1>
                  <p className="muted">
                    {currentTeam.role === 'owner' ? 'Your team' : `${currentTeam.ownerName}’s team`} · {currentTeam.memberCount}{' '}
                    {currentTeam.memberCount === 1 ? 'person' : 'people'}
                  </p>
                </>
              ) : (
                <>
                  <h1>{teams ? 'Team not found' : <WordsSoon w={7} label="Loading the team…" />}</h1>
                  <p className="muted">{teams ? 'You’re not in this team (any more).' : <WordsSoon w={10} />}</p>
                </>
              )
            ) : mode === 'team' ? (
              <>
                <h1>Team mode</h1>
                <p className="muted">Give tasks to friends, they do them, you check them.</p>
              </>
            ) : dayTop ? null : dayPage ? (
              <>
                <h1>{currentView.label}</h1>
                <p className="muted">
                  {/* (On phones the greeting has no date.) */}
                  {view === 'today' && (
                    <span className="heading-date">
                      {now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                      {(dayLine || dayLate > 0) && ' · '}
                    </span>
                  )}
                  {dayLine}
                  {dayLate > 0 && (
                    <span className="heading-overdue">
                      {dayLine && ' · '}
                      {dayLate} overdue
                    </span>
                  )}
                </p>
              </>
            ) : (
              <>
                <h1>
                  {loading ? (
                    <WordsSoon w={9} label="Loading your tasks…" />
                  ) : nothingHere ? (
                    'Your tasks'
                  ) : allDoneToday ? (
                    'All done for today 🎉'
                  ) : (
                    `${counts.today} task${counts.today === 1 ? '' : 's'} left today`
                  )}
                </h1>
                <p className="muted">
                  {loading ? <WordsSoon w={8} /> : nothingHere ? 'Waiting for the internet' : activeCount === 0 ? 'No open tasks' : `${activeCount} open task${activeCount === 1 ? '' : 's'}`}
                  {/* "1 task left today" counts only what's due today: the overdue ones are said here (asked by
                      the user 24 Dec 2026; here, not in the heading, which would wrap on phones). */}
                  {counts.overdue > 0 && <span className="heading-overdue"> · {counts.overdue} overdue</span>}
                </p>
              </>
            )}
          </div>
          {/* New task is on All tasks only; the other pages have the switch between their two looks in its place (asked
              by the user 27 Dec 2026). The N key works on all of them. */}
          {dayPage && <LookSwitch look={look} onLook={setLook} />}
          {mode === 'personal' && !onSettings && !dayPage && (
            <button className="btn btn-primary" onClick={() => setModalTask('new')} title="New task (N)">
              <Plus size={18} />
              <span>New task</span>
            </button>
          )}
          {mode === 'team' && giveTeamId && !teamAway && (
            <button
              className="btn btn-primary team-give"
              onClick={openGive}
              title="Give a task (N)"
            >
              <Plus size={18} />
              <span>Give a task</span>
            </button>
          )}
          {listPage === 'by-me' && !teams && !teamAway && teamsBefore?.owns && <ButtonSoon text="Give a task" />}
          {/* With no teams yet, the page's own "Make your first team" button does this instead. */}
          {mode === 'team' && !teamId && !listPage && !onSettings && !teamAway && Boolean(teams ? teams.length : teamsBefore?.n) && (
            <button className="btn btn-primary" onClick={() => setNewTeamOpen(true)}>
              <Plus size={18} />
              <span>New team</span>
            </button>
          )}
        </header>

        {/* On small screens the filters shrink to icons, and hide while you search. */}
        {mode === 'personal' && !onSettings && (
          <div className={`toolbar ${searchFocused ? 'searching' : ''}`}>
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search tasks"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onMouseDown={(e) => e.preventDefault() /* keep focus in the search box */}
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="toolbar-group">
              {showStatusFilter && (
                <FilterMenu<TaskStatus | 'any'>
                  label="Filter by status"
                  icon={<ListFilter size={18} />}
                  value={statusFilter}
                  active={statusFilter !== 'any'}
                  onChange={setStatusFilter}
                  options={[{ value: 'any', label: 'Any status' }, ...STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))]}
                />
              )}
              <PriorityFilter value={priorityFilter} onChange={setPriorityFilter} />
              <FilterMenu<SortKey>
                label="Sort tasks"
                icon={<ArrowUpDown size={18} />}
                value={sort}
                active={sort !== 'due'}
                onChange={(key) => {
                  moveCards({ kind: 'reorder' });
                  setSort(key);
                }}
                options={sortOptions(view)}
              />
            </div>
            {view === 'completed' && (
              <button
                type="button"
                className="btn btn-danger-ghost bulk-delete"
                onClick={handleDeleteCompleted}
                disabled={onlyCopy || !tasks.some((task) => task.status === 'done')} // (one may be open again, on another device)
                title="Delete all completed tasks"
                aria-label="Delete all completed tasks"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        )}

        {user.isGuest && !onSettings && <GuestBanner onSave={() => setSavingAccount(true)} />}

        {onSettings ? (
          <SettingsPage user={user} teams={teams} onSaveAccount={() => setSavingAccount(true)} beforeLogOut={finishDeletes} beforeLogOutEverywhere={beforeLogOutEverywhere} onNameDraft={keepNameDraft} onTour={offline ? undefined : tourAgain} />
        ) : teamAway ? (
          <OfflineTeam chats={chatsHere} />
        ) : mode === 'team' ? (
          !teamService ? (
            <div className="empty">
              <UsersRound size={40} strokeWidth={1.5} />
              <p>Team mode needs cloud accounts. Add the Supabase keys to .env.local (see the README).</p>
            </div>
          ) : (
            <>
              {teamsError && (
                <div className="form-error page-error" role="alert">
                  <span>{teamsError}</span>
                  <button type="button" className="icon-btn" onClick={() => setTeamsError('')} aria-label="Dismiss">
                    <X size={16} />
                  </button>
                </div>
              )}
              {teamTasksError && (teamId || listPage) && (
                <div className="form-error page-error" role="alert">
                  <span>{teamTasksError}</span>
                  <button type="button" className="icon-btn" onClick={() => setTeamTasksError('')} aria-label="Dismiss">
                    <X size={16} />
                  </button>
                </div>
              )}
              {!teamId && !listPage ? (
                <TeamHome
                  user={user}
                  teams={teams}
                  teamsBefore={teamsBefore?.n ?? null}
                  waiting={
                    <TeamWaiting
                      user={user}
                      tasks={teamTasks}
                      chats={chatDeletes.chats}
                      now={now}
                      // To the team's page, where the card has the buttons (like pressing its notification).
                      onTask={(t) => {
                        navigate(`/team/${t.teamId}`);
                        pointAt(t.id);
                      }}
                      onTaskChat={openChat}
                      onChat={(c) => openDm(c.id)}
                    />
                  }
                  onNewTeam={() => setNewTeamOpen(true)}
                  onEditName={() => navigate('/team/settings')}
                />
              ) : !teams ? (
                listPage ? (
                  <PageBody>
                    <section className="team-tasks">
                      <TeamTasksSkeleton filters={listPage === 'by-me' ? 3 : 2} />
                    </section>
                  </PageBody>
                ) : (
                  <TeamPageSkeleton members={Boolean(membersPageMatch)} />
                )
              ) : listPage && !teams.length ? (
                <div className="empty">
                  <UsersRound size={40} strokeWidth={1.5} />
                  <p>You’re not in a team yet. Make one, or open an invite link from a friend.</p>
                  <Link to="/team" className="btn btn-ghost">Go to Team mode’s start page</Link>
                </div>
              ) : listPage === 'to-me' ? (
                <PageBody>
                  <TeamTaskList
                    {...teamListProps}
                    tasks={toMeTasks}
                    showTeam
                    empty="No tasks given to you yet. When a team owner gives you one, it shows up here."
                  />
                </PageBody>
              ) : listPage === 'by-me' ? (
                <PageBody>
                  {ownedTeams.length === 0 ? (
                    <div className="empty">
                      <Send size={40} strokeWidth={1.5} />
                      <p>Only a team’s owner gives tasks, and you don’t own a team. Make one to give tasks to friends.</p>
                      <button type="button" className="btn btn-ghost" onClick={() => setNewTeamOpen(true)}>
                        <Plus size={16} /> New team
                      </button>
                    </div>
                  ) : (
                    <TeamTaskList
                      {...teamListProps}
                      tasks={byMeTasks}
                      showTeam={ownedTeams.length > 1}
                      onDeleteDone={onDeleteDone}
                      onGive={openGive}
                      empty="You haven’t given any tasks yet."
                    />
                  )}
                </PageBody>
              ) : currentTeam && membersPageMatch ? (
                <TeamMembersPage key={currentTeam.id} user={user} team={currentTeam} onTeamsChanged={teamsChanged} onChatWith={chatWith} />
              ) : currentTeam ? (
                <TeamPage
                  key={currentTeam.id}
                  user={user}
                  team={currentTeam}
                  onTeamsChanged={teamsChanged}
                  onChatWith={chatWith}
                  tasks={
                    <TeamTaskList
                      {...teamListProps}
                      tasks={teamTasks?.filter((t) => t.teamId === currentTeam.id) ?? null}
                      onDeleteDone={currentTeam.role === 'owner' ? onDeleteDone : undefined}
                      onGive={currentTeam.role === 'owner' && currentTeam.memberCount > 1 ? openGive : undefined}
                      title={
                        <>
                          <ListChecks size={17} />
                          <span>{currentTeam.role === 'owner' ? 'Tasks' : 'Your tasks'}</span>
                        </>
                      }
                      empty={
                        currentTeam.role === 'owner'
                          ? 'Nobody to give tasks to yet. Send the invite link below; once people join, press “Give a task”.'
                          : `No tasks from ${currentTeam.ownerName} yet. When they give you one, it shows up here.`
                      }
                    />
                  }
                />
              ) : (
                <div className="empty">
                  <UsersRound size={40} strokeWidth={1.5} />
                  {/* The heading already says it's not found (said once: Team pages review #11); this is what to do. */}
                  <p>If someone removed you, ask them for the invite link again.</p>
                  <Link to="/team" className="btn btn-ghost">Back to your teams</Link>
                </div>
              )}
            </>
          )
        ) : (
          <>
            {error && !offline && (
              <div className="form-error page-error" role="alert">
                <span>{error}</span>
                <button type="button" className="icon-btn" onClick={() => setError('')} aria-label="Dismiss">
                  <X size={16} />
                </button>
              </div>
            )}

            {dayPage && dayTop && (
              <DayTop
                key={view} // (its picture moves once as the page opens)
                view={dayPage}
                title={currentView.label}
                tasks={tasks}
                now={now}
                loading={loading}
                waiting={nothingHere ? 'Waiting for the internet' : undefined}
                goTo={(task) => (visibleTasks.some((t) => t.id === task.id) ? () => pointAt(task.id) : undefined)}
              />
            )}
            <div className="task-area" ref={listArea}>
              {loading ? (
                dayPage ? <DaySkeleton key={`${view} ${look}`} view={dayPage} look={look} /> : <TasksSkeleton />
              ) : nothingHere ? (
                <div className="empty">
                  <WifiOff size={40} strokeWidth={1.5} />
                  <p>Your tasks aren’t on this device yet. They come once you’re back online, and from then on you see them without internet too.</p>
                </div>
              ) : visibleTasks.length === 0 ? (
                dayPage && !filtersActive ? (
                  <NothingHere view={dayPage} finished={celebrating} />
                ) : (
                  <div className="empty">
                    <ClipboardList size={40} strokeWidth={1.5} />
                    <p>{filtersActive ? 'No tasks match your filters.' : 'No tasks yet. Add your first one to get started.'}</p>
                    {filtersActive ? (
                      <button className="btn btn-ghost" onClick={clearFilters}>
                        <X size={16} /> {searching && filtering ? 'Clear search and filters' : searching ? 'Clear search' : 'Clear filters'}
                      </button>
                    ) : (
                      <button className="btn btn-ghost" onClick={() => setModalTask('new')}>
                        <Plus size={16} /> Add a task
                      </button>
                    )}
                  </div>
                )
              ) : dayPage && look === 'cards' ? (
                <ul className="task-list big-cards">
                  {listed.map((task, i) => (
                    <BigCard
                      key={cardKey(task)}
                      task={task}
                      view={dayPage}
                      now={now}
                      at={Math.min(i, DEALT)}
                      onToggle={cardButtons.onToggle}
                      onOpen={cardButtons.onEdit}
                      flash={flash?.id === task.id ? flash.n : 0}
                      reminders={reminders.byTask.get(task.id)}
                    />
                  ))}
                </ul>
              ) : dayPage ? (
                <DayLine key={view} view={dayPage} tasks={listed} byTime={sort === 'due'} now={now} card={taskCard} />
              ) : (
                <>
                  {listed.length > 0 ? (
                    <ul className="task-list">{listed.map((task) => taskCard(task))}</ul>
                  ) : (
                    // (Status: Done. Then it's what you asked for.)
                    statusFilter !== 'done' && (
                      <p className="empty none-open">{filtersActive ? 'No open tasks match.' : 'All done. Nothing open right now.'}</p>
                    )
                  )}
                  {doneOnes.length > 0 && (
                    <DoneBox
                      tasks={doneOnes}
                      now={now}
                      open={doneOpen}
                      onOpen={setDoneOpen}
                      all={filtersActive}
                      onUntick={(task) => setDone(task, false)}
                      onEdit={setModalTask}
                      onDelete={handleDelete}
                      flash={flash}
                    />
                  )}
                </>
              )}
              {/* Copies of cards leaving the list slide away in here (useListMotion). React leaves it empty. */}
              <div className="task-ghosts" ref={listGhosts} aria-hidden="true" />
            </div>

            {/* Computers only: phones have no key to press (see .key-hint in styles.css). */}
            {!dayPage && !loading && <p className="hint key-hint">Tip: press <kbd>N</kbd> to add a task</p>}
          </>
        )}
      </main>

      {unsavedName !== null && (
        <ConfirmWindow
          icon={<UserRound size={18} />}
          title="Save your new name?"
          confirmLabel="Save"
          confirmIcon={<Check size={16} />}
          cancelLabel="Don’t save"
          onConfirm={() => updateName(unsavedName)}
          onClose={() => setUnsavedName(null)}
          closeRef={closeUnsavedName}
        >
          You typed “{unsavedName}” in Settings, but didn’t press Save. Without it, you stay “{user.name}”.
        </ConfirmWindow>
      )}
      {modalTask && (
        <TaskModal
          // A new window for each task (one opened while the last one is still closing doesn't take its place).
          key={modalTask === 'new' ? 'new' : modalTask.id}
          task={modalTask === 'new' ? null : modalTask}
          reminders={
            reminderService && !offline && (modalTask === 'new' || remindersKnown)
              ? {
                  saved: modalTask === 'new' ? [] : (reminders.byTask.get(modalTask.id) ?? []),
                  missing: reminders.missing,
                  onAddToAll: addToAll,
                }
              : undefined
          }
          onClose={() => {
            setModalTask(null);
            const next = afterClose.current;
            afterClose.current = null;
            next?.();
          }}
          closeRef={closeTaskWindow}
          onSave={async (input, _give, reminderChanges) => {
            if (modalTask === 'new') {
              moveCards({ kind: 'add' });
              const made = await createTask(input);
              await saveReminders(made.id, reminderChanges);
              afterClose.current = () => landed(made); // where it went: said once the window has closed
            } else {
              // Only what was changed in the window: the rest may be newer by now, changed on another device. (`?? null`:
              // this device's copy of the tasks can be from before they could repeat.)
              const changes: Partial<TaskInput> = Object.fromEntries(
                Object.entries(input).filter(([field, value]) => value !== (modalTask[field as keyof TaskInput] ?? null)),
              );
              // Not done after all, and it's the last one of a task that repeats: that one goes back to it.
              const repeating = changes.status ? repeatingOf(tasks, modalTask) : undefined;
              if (repeating) await takeBack(repeating, modalTask, { ...untickRepeating(repeating), ...changes });
              else if (Object.keys(changes).length) {
                moveCards({ kind: 'reorder' }); // new dates or priority: it moves to its new place
                await updateTask(modalTask.id, changes);
              }
              await saveReminders((repeating ?? modalTask).id, reminderChanges);
            }
          }}
          onDelete={
            modalTask === 'new'
              ? undefined
              : () => {
                  handleDelete(modalTask);
                  return true; // the window closes (smoothly)
                }
          }
        />
      )}
      {teamWindow?.kind === 'give' && (
        <TaskModal
          task={null}
          giveTo={{ teams: ownedTeams, teamId: teamWindow.teamId }}
          closeRef={closeTeamWindow}
          onClose={() => setTeamWindow(null)}
          onSave={async (input, choice) => {
            // It comes in, with the cards under it making room, and glows where it landed: on a team page with more
            // than 3 open tasks it could land under "Show all", where nobody saw it (Team pages review #3), so the
            // list unfolds for it then, and the page scrolls to it.
            moveTeamCards({ kind: 'add' });
            const id = await give(choice!.teamId, choice!.assigneeId, input, pointAt).catch((err: unknown) => {
              moveTeamCards(null); // it isn't coming
              throw err;
            });
            // The files picked in the window upload now (the task exists); they show on its card while they go.
            if (choice!.files?.length) addFiles(id, choice!.files, 'new_task');
          }}
        />
      )}
      {teamWindow?.kind === 'task' && windowTask && windowTask.ownerId === user.id && (
        <TaskModal
          task={teamWindow.opened}
          giveTo={{
            teams: ownedTeams,
            teamId: windowTask.teamId,
            assigneeId: teamWindow.opened.assigneeId,
            assigneeName: teamWindow.opened.assigneeName,
            chatCount: windowTask.chatCount,
            fileShare: windowTask.fileShare,
          }}
          files={<TaskFiles task={windowTask} user={user} />}
          closeRef={closeTeamWindow}
          onClose={() => setTeamWindow(null)}
          onSave={(input, choice) => {
            const changes = teamChanges(teamWindow.opened, input, choice);
            // It moves to its new place once the database has it (a new status shows at once).
            moveTeamCards(statusMove(windowTask.id, windowTask.status, changes.status));
            return updateTeamTask(windowTask.id, changes);
          }}
          onDelete={() => {
            deleteTeamTask(windowTask);
            return true; // the window closes (smoothly)
          }}
        />
      )}
      {windowTask && (teamWindow?.kind === 'view' || (teamWindow?.kind === 'task' && windowTask.ownerId !== user.id)) && (
        <TeamTaskDetails
          task={windowTask}
          user={user}
          now={now}
          closeRef={closeTeamWindow}
          onClose={() => setTeamWindow(null)}
          onStatus={(status) => {
            moveTeamCards(statusMove(windowTask.id, windowTask.status, status)); // Start, Submit
            return updateTeamTask(windowTask.id, { status });
          }}
          // The chat takes the window's step in the history (see useBackCloses), so Back from it goes to the tasks.
          onChat={
            chatTaskId === windowTask.id
              ? null
              : () => {
                  setTeamWindow(null);
                  setDmNotice('');
                  setSearchParams({ chat: windowTask.id }, { replace: true, state: { chatOpened: true, overList: chatsPage } satisfies ChatState });
                }
          }
          onEdit={windowTask.ownerId === user.id ? () => setTeamWindow({ kind: 'task', id: windowTask.id, opened: windowTask }) : undefined}
        />
      )}
      {chatPageOpen && (
        <ChatPage
          open={chatTask ? { kind: 'task', task: chatTask } : dmChat ? { kind: 'dm', chat: dmChat } : null}
          coming={!chatComing ? null : chatTaskId ? 'tasks' : 'people'}
          // The Tasks tab: the chats of the page it was opened from (on the Chats page: all of them).
          tasks={
            (listPage === 'to-me'
              ? toMeTasks
              : listPage === 'by-me'
                ? byMeTasks
                : teamId
                  ? teamTasks?.filter((t) => t.teamId === teamId)
                  : teamTasks) ?? []
          }
          tasksLoading={!noTeams && !teamTasks && !teamTasksError}
          notInList={written.rows}
          where={
            listPage === 'to-me'
              ? 'Given to me'
              : listPage === 'by-me'
                ? 'Tasks I gave'
                : teamId
                  ? (currentTeam?.name ?? 'Team')
                  : 'Tasks in all your teams'
          }
          showTeam={!teamId}
          dms={noTeams ? [] : chatDeletes.chats}
          dmError={dmNotice || dmError || (dmChat ? '' : chatDeletes.error)}
          user={user}
          onPickTask={openChat}
          onPickDm={(c) => openDm(c.id)}
          mayStartDm={() => !locked('Starting a new chat')}
          onStartDm={chatWith}
          ownedTeams={ownedTeams}
          onCloseChat={closeChat}
          closeChatLabel={chatsPage ? 'Back to the chats' : 'Back to the tasks'}
          onLeave={leaveChatPage}
          leaveLabel={chatsPage ? 'Close the chats' : 'Back to the tasks'}
          onTaskRead={onChatRead}
          onDmRead={onDmRead}
          deletedMessages={chatDeletes.messages}
          onDeleteMessages={(list, forEveryone) => {
            oneNote();
            chatDeletes.deleteMessages(list, forEveryone);
          }}
          onDeleteDm={deleteDm}
          deleteError={chatDeletes.error}
          onTaskStatus={(task, status) => {
            moveTeamCards(statusMove(task.id, task.status, status)); // (its card, on the page behind the chat)
            return updateTeamTask(task.id, { status });
          }}
          onOpenTask={chatTask ? () => setTeamWindow({ kind: 'task', id: chatTask.id, opened: chatTask }) : undefined}
        />
      )}
      <ReminderAlerts
        alerts={alerts}
        tasks={tasks}
        now={now}
        onOpen={openReminder}
        onSnooze={snoozeReminder}
        onStop={stopReminder}
        onDone={finishReminded}
        onClose={(n) => {
          handle(n);
          notes.markRead([n.id]);
        }}
      />
      {askAll && (
        <AddToAllDialog
          when={askAll.when}
          tasks={tasks}
          byTask={reminders.byTask}
          onConfirm={async () => {
            const n = await reminderService!.addToAll(askAll.when);
            await reminders.reload();
            return n;
          }}
          onDone={(n) => {
            askAll.answer(n);
            setAskAll(null);
          }}
        />
      )}
      <Toast note={note} />
      <TaskyWaits off={tour.run !== null} />
      {savingAccount && user.isGuest && <SaveAccountModal onClose={() => setSavingAccount(false)} />}
      {newTeamOpen && teamService && (
        <TeamNameModal
          onSave={async (name) => {
            const id = await teamService!.create(name);
            await reloadTeams();
            // In the place of the window's step in the history (useBackCloses): Back from the new team goes where
            // you made it from, not to a step that only closes a window that's already gone.
            navigate(`/team/${id}`, { replace: true });
          }}
          closeRef={closeNewTeam}
          onClose={() => setNewTeamOpen(false)}
        />
      )}
      {tour.run && (
        <Tour
          run={tour.run}
          phone={isMobile}
          waiting={tour.waiting}
          onMenu={setSidebarOpen}
          onShown={tour.shown}
          onLeave={tour.leave}
          onPress={pressInTour}
          onGone={() => {
            tour.gone();
            setSidebarOpen(false);
          }}
        />
      )}
    </div>
  );
}

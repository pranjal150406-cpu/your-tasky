import { ArrowUpDown, Check, ChevronsRight, ClipboardList, Flag, ListFilter, Menu, Plus, Search, ShieldCheck, Trash2, UserRound, UsersRound, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { modeOf, type Mode } from '../components/ModeSwitch';
import ProfileModal from '../components/ProfileModal';
import SaveAccountModal from '../components/SaveAccountModal';
import Sidebar, { VIEWS } from '../components/Sidebar';
import TaskItem from '../components/TaskItem';
import TaskModal from '../components/TaskModal';
import TeamHome from '../components/TeamHome';
import TeamMembersPage from '../components/TeamMembersPage';
import TeamNameModal from '../components/TeamNameModal';
import TeamPage from '../components/TeamPage';
import ThemeToggle from '../components/ThemeToggle';
import { PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS } from '../constants';
import { useAuth } from '../context/AuthContext';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useNow } from '../hooks/useNow';
import { useAnnounceOnline } from '../hooks/usePresence';
import { useTasks } from '../hooks/useTasks';
import { useTeams } from '../hooks/useTeams';
import { teamService } from '../services/teams';
import type { Priority, Task, TaskStatus, User } from '../types';
import { greeting } from '../utils/dates';
import { matchesView, sortTasks, type SortKey, type View } from '../utils/taskFilters';

const MOBILE_QUERY = '(max-width: 860px)';
const COLLAPSED_KEY = 'tm.sidebarCollapsed';

const EMPTY_MESSAGES: Record<View, string> = {
  all: 'No tasks yet. Add your first one to get started.',
  today: 'Nothing scheduled for today. Enjoy the calm, or plan something.',
  upcoming: 'No upcoming tasks with a due date.',
  overdue: 'You’re all caught up. Nothing is overdue.',
  completed: 'Tasks you finish will show up here.',
};

export default function TasksPage({ user }: { user: User }) {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  // Personal mode lives at /, Team mode at /team and /team/<team id> (switched from the top of the sidebar).
  const mode: Mode = modeOf(useLocation().pathname);
  const teamPageMatch = useMatch('/team/:teamId');
  const membersPageMatch = useMatch('/team/:teamId/members'); // "See all … members"
  const teamId = (teamPageMatch ?? membersPageMatch)?.params.teamId ?? null;
  const { tasks, loading, error, setError, createTask, updateTask, deleteTask } = useTasks(user.id);
  const { teams, error: teamsError, setError: setTeamsError, reload: reloadTeams } = useTeams();
  // In a team? Then tell your teammates you're online while the app is open (the green dot).
  useAnnounceOnline(user.id, Boolean(teams?.length));
  const currentTeam = teamId ? (teams?.find((t) => t.id === teamId) ?? null) : null;
  const [newTeamOpen, setNewTeamOpen] = useState(false);
  // Shows a failed toggle/delete (e.g. offline) in the banner instead of failing silently.
  const report = (p: Promise<unknown>) =>
    p.catch((err: unknown) => setError(err instanceof Error ? err.message : 'Something went wrong.'));

  const [view, setView] = useState<View>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'any'>('any');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'any'>('any');
  const [sort, setSort] = useState<SortKey>('due');
  const [modalTask, setModalTask] = useState<Task | 'new' | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false); // phone drawer
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1'); // desktop
  const [searchFocused, setSearchFocused] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false); // guest's "Save your account" window
  const [profileOpen, setProfileOpen] = useState(false); // "Your profile" window (change name)
  const isMobile = useMediaQuery(MOBILE_QUERY);

  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  // Pressing the tick: close the drawer on phones, tuck the sidebar away on desktop.
  const hideSidebar = () => (isMobile ? setSidebarOpen(false) : setSidebarCollapsed(true));

  // Ticks every minute, so tasks turn overdue (and counts update) without a refresh.
  const now = useNow();

  const counts = useMemo(() => {
    return Object.fromEntries(
      VIEWS.map((v) => [v.id, tasks.filter((t) => matchesView(t, v.id, now)).length]),
    ) as Record<View, number>;
  }, [tasks, now]);

  const showStatusFilter = view !== 'completed' && view !== 'upcoming' && view !== 'overdue';

  const visibleTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = tasks.filter(
      (t) =>
        matchesView(t, view, now) &&
        (!showStatusFilter || statusFilter === 'any' || t.status === statusFilter) &&
        (priorityFilter === 'any' || t.priority === priorityFilter) &&
        (!q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)),
    );
    return sortTasks(filtered, sort);
  }, [tasks, view, search, statusFilter, showStatusFilter, priorityFilter, sort, now]);

  // Press "N" anywhere (outside a text field) to add a task. Personal mode only, for now.
  useEffect(() => {
    if (mode !== 'personal') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
      const windowOpen = modalTask || savingAccount || profileOpen || newTeamOpen;
      if (!typing && !windowOpen && e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setModalTask('new');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, modalTask, savingAccount, profileOpen, newTeamOpen]);

  // A guest has no email or password, so once they log out there's no way back into their tasks.
  const handleSignOut = () => {
    if (
      user.isGuest &&
      !window.confirm('You’re using a guest account. If you log out, you can’t get back to these tasks. Log out anyway?\n\nTip: press Cancel, then “Save account” to keep them.')
    ) {
      return;
    }
    void signOut();
  };

  const handleDelete = async (task: Task) => {
    if (window.confirm(`Delete “${task.title}”? This can’t be undone.`)) {
      await deleteTask(task.id);
      setModalTask(null);
    }
  };

  const handleDeleteCompleted = async () => {
    const completedTasks = tasks.filter((task) => task.status === 'done');
    if (!completedTasks.length) return;
    if (!window.confirm(`Delete all ${completedTasks.length} completed task${completedTasks.length === 1 ? '' : 's'}? This can't be undone.`)) {
      return;
    }
    for (const task of completedTasks) await deleteTask(task.id);
  };

  const currentView = VIEWS.find((v) => v.id === view)!;
  const activeCount = tasks.filter((t) => t.status !== 'done').length;
  const firstName = user.name.split(' ')[0];
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const filtersActive = search || (showStatusFilter && statusFilter !== 'any') || priorityFilter !== 'any';

  return (
    <div className={`app-shell ${!isMobile && sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      {/* Desktop: a tick pinned exactly where the sidebar's tick sits, so it stays put as the sidebar slides away. */}
      {!isMobile && (
        <button
          className={`logo-mark sidebar-reveal ${sidebarCollapsed ? 'show' : ''}`}
          onClick={() => setSidebarCollapsed(false)}
          aria-label="Show sidebar"
          title="Show sidebar"
          tabIndex={sidebarCollapsed ? 0 : -1}
        >
          <Check size={16} strokeWidth={3} className="icon-default" />
          <ChevronsRight size={17} strokeWidth={2.5} className="icon-hover" />
        </button>
      )}
      <Sidebar
        user={user}
        mode={mode}
        view={view}
        counts={counts}
        teams={teams}
        onNewTeam={() => setNewTeamOpen(true)}
        open={sidebarOpen}
        collapsed={!isMobile && sidebarCollapsed}
        onSelect={setView}
        onClose={() => setSidebarOpen(false)}
        onHide={hideSidebar}
        onOpenProfile={() => {
          setSidebarOpen(false);
          setProfileOpen(true);
        }}
        onSignOut={handleSignOut}
      />

      {/* Light/dark button in the top-right corner, like on the log-in page. It sits outside <main>
          on purpose: <main> is a size container, which would pin it to the content column instead. */}
      <ThemeToggle className="page-theme" />

      <main className="main">
        <header className="page-header">
          {isMobile && (
            <button className="icon-btn" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
              <Menu size={20} />
            </button>
          )}
          <div className="page-heading">
            {/* On phones only the greeting shows (the date is hidden there, see .eyebrow-date in styles.css). */}
            <p className="eyebrow">
              {greeting()}, {firstName}
              <span className="eyebrow-date"> · {today}</span>
            </p>
            {mode === 'team' && teamId ? (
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
                  <h1>{teams ? 'Team not found' : 'Team'}</h1>
                  <p className="muted">{teams ? 'You’re not in this team (any more).' : 'Loading…'}</p>
                </>
              )
            ) : mode === 'team' ? (
              <>
                <h1>Team mode</h1>
                <p className="muted">Give tasks to friends, they do them, you check them.</p>
              </>
            ) : (
              <>
                <h1>
                  {view === 'all'
                    ? `${counts.today} task${counts.today === 1 ? '' : 's'} left today`
                    : currentView.label}
                </h1>
                <p className="muted">
                  {activeCount === 0 ? 'No open tasks' : `${activeCount} open task${activeCount === 1 ? '' : 's'}`}
                </p>
              </>
            )}
          </div>
          {mode === 'personal' && (
            <button className="btn btn-primary" onClick={() => setModalTask('new')} title="New task (N)">
              <Plus size={18} />
              <span>New task</span>
            </button>
          )}
          {/* With no teams yet, the page's own "Make your first team" button does this instead. */}
          {mode === 'team' && !teamId && Boolean(teams?.length) && (
            <button className="btn btn-primary" onClick={() => setNewTeamOpen(true)}>
              <Plus size={18} />
              <span>New team</span>
            </button>
          )}
        </header>

        {/* On small screens the filters shrink to icons, and hide while you search. */}
        {mode === 'personal' && (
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
                <label className={`filter ${statusFilter !== 'any' ? 'active' : ''}`} title="Filter by status">
                  <ListFilter size={18} className="filter-icon" />
                  <select
                    className="select"
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'any')}
                  >
                    <option value="any">Any status</option>
                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </label>
              )}
              <label className={`filter ${priorityFilter !== 'any' ? 'active' : ''}`} title="Filter by priority">
                <Flag size={18} className="filter-icon" />
                <select
                  className="select"
                  aria-label="Filter by priority"
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as Priority | 'any')}
                >
                  <option value="any">Any priority</option>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
                </select>
              </label>
              <label className={`filter ${sort !== 'due' ? 'active' : ''}`} title="Sort tasks">
                <ArrowUpDown size={18} className="filter-icon" />
                <select className="select" aria-label="Sort tasks" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                  <option value="due">Sort: Due date</option>
                  <option value="priority">Sort: Priority</option>
                  <option value="created">Sort: Newest</option>
                </select>
              </label>
            </div>
            {view === 'completed' && (
              <button
                type="button"
                className="btn btn-danger-ghost bulk-delete"
                onClick={() => void report(handleDeleteCompleted())}
                disabled={!tasks.some((task) => task.status === 'done')}
                title="Delete all completed tasks"
                aria-label="Delete all completed tasks"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        )}

        {user.isGuest && (
          <div className="guest-banner" role="status">
            <UserRound size={18} className="guest-banner-icon" />
            <p>
              <strong>You’re using a guest account.</strong> Your tasks are saved, but only this browser can open them. Save your
              account to keep them for good.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setSavingAccount(true)}>
              <ShieldCheck size={16} />
              <span>Save account</span>
            </button>
          </div>
        )}

        {mode === 'team' ? (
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
              {!teamId ? (
                <TeamHome user={user} teams={teams} onNewTeam={() => setNewTeamOpen(true)} onEditName={() => setProfileOpen(true)} />
              ) : !teams ? (
                <div className="center"><div className="spinner" /></div>
              ) : currentTeam && membersPageMatch ? (
                <TeamMembersPage key={currentTeam.id} user={user} team={currentTeam} onTeamsChanged={reloadTeams} />
              ) : currentTeam ? (
                <TeamPage key={currentTeam.id} user={user} team={currentTeam} onTeamsChanged={reloadTeams} />
              ) : (
                <div className="empty">
                  <UsersRound size={40} strokeWidth={1.5} />
                  <p>This team doesn’t exist, or you’re not in it. If someone removed you, ask them for the invite link again.</p>
                  <Link to="/team" className="btn btn-ghost">Back to your teams</Link>
                </div>
              )}
            </>
          )
        ) : (
          <>
            {error && (
              <div className="form-error page-error" role="alert">
                <span>{error}</span>
                <button type="button" className="icon-btn" onClick={() => setError('')} aria-label="Dismiss">
                  <X size={16} />
                </button>
              </div>
            )}

            {loading ? (
              <div className="center"><div className="spinner" /></div>
            ) : visibleTasks.length === 0 ? (
              <div className="empty">
                <ClipboardList size={40} strokeWidth={1.5} />
                <p>{filtersActive ? 'No tasks match your filters.' : EMPTY_MESSAGES[view]}</p>
                {!filtersActive && view !== 'completed' && (
                  <button className="btn btn-ghost" onClick={() => setModalTask('new')}>
                    <Plus size={16} /> Add a task
                  </button>
                )}
              </div>
            ) : (
              <ul className="task-list">
                {visibleTasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    now={now}
                    task={task}
                    onToggle={() => void report(updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' }))}
                    onEdit={() => setModalTask(task)}
                    onDelete={() => void report(handleDelete(task))}
                  />
                ))}
              </ul>
            )}

            <p className="hint">Tip: press <kbd>N</kbd> to add a task</p>
          </>
        )}
      </main>

      {modalTask && (
        <TaskModal
          task={modalTask === 'new' ? null : modalTask}
          onClose={() => setModalTask(null)}
          onSave={(input) => (modalTask === 'new' ? createTask(input) : updateTask(modalTask.id, input))}
          onDelete={modalTask === 'new' ? undefined : () => void report(handleDelete(modalTask))}
        />
      )}
      {savingAccount && user.isGuest && <SaveAccountModal onClose={() => setSavingAccount(false)} />}
      {profileOpen && <ProfileModal user={user} onClose={() => setProfileOpen(false)} />}
      {newTeamOpen && teamService && (
        <TeamNameModal
          onSave={async (name) => {
            const id = await teamService!.create(name);
            await reloadTeams();
            navigate(`/team/${id}`);
          }}
          onClose={() => setNewTeamOpen(false)}
        />
      )}
    </div>
  );
}

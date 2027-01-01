import { CalendarDays, CircleAlert, CircleCheckBig, Crown, Inbox, LayoutGrid, ListTodo, LogOut, MessageCircle, Plus, Send, Settings, UsersRound } from 'lucide-react';
import { useRef, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useSteady } from '../hooks/useShapes';
import type { TeamsBefore } from '../hooks/useTeams';
import type { Team, User } from '../types';
import type { View } from '../utils/taskFilters';
import Avatar, { initials } from './Avatar';
import InstallAppButton from './InstallApp';
import Logo from './Logo';
import MenuTip, { hint } from './MenuTip';
import ModeSwitch, { type Mode } from './ModeSwitch';
import { TeamRowsSkeleton } from './Skeletons';
import TodayIcon from './TodayIcon';

/** A page’s icon: one of lucide’s, or one of our own (TodayIcon). */
export type PageIcon = ComponentType<{ size: number }>;

export const VIEWS: { id: View; label: string; icon: PageIcon }[] = [
  { id: 'all', label: 'All tasks', icon: ListTodo },
  { id: 'today', label: 'Today', icon: TodayIcon },
  { id: 'upcoming', label: 'Upcoming', icon: CalendarDays },
  { id: 'overdue', label: 'Overdue', icon: CircleAlert },
  { id: 'completed', label: 'Completed', icon: CircleCheckBig },
];

/** Team mode: the numbers next to "Given to me" and "Tasks I gave". */
export interface TeamTaskCounts {
  /** Tasks given to you that you still have to do (not submitted or done yet). */
  toDo: number;
  /** …of which some are past their due date. */
  overdue: boolean;
  /** Tasks you gave that were handed in and wait for your check. */
  waiting: number;
  /** You own at least one team (so you give tasks). */
  ownsTeam: boolean;
  /** Chat messages you haven't read, on tasks given to you… */
  unreadToMe: number;
  /** …and on tasks you gave. */
  unreadByMe: number;
  /** …in your personal chats. */
  unreadDms: number;
  /** All of those ("Chats"). */
  unreadChats: number;
}

const newMessages = (n: number) => `${n} new message${n === 1 ? '' : 's'}`;

/** A small dot that says "new chat messages here". */
function ChatDot({ count }: { count: number }) {
  if (!count) return null;
  return <span className="nav-chat-dot" role="img" aria-label={newMessages(count)} title={newMessages(count)} />;
}

/** The small menu: a name, and what's behind the number or dot on its icon ("Chats · 2 new messages"). */
const tip = (name: string, ...more: (string | number | false)[]) => [name, ...more.filter(Boolean)].join(' · ');

interface Props {
  user: User;
  mode: Mode;
  view: View;
  counts: Record<View, number>;
  /** Team mode: the teams you're in (null while loading; then `teamsBefore` says how many there were the last time). */
  teams: Team[] | null;
  teamsBefore: TeamsBefore | null;
  /** Team mode: opens the "New team" window. */
  onNewTeam: () => void;
  teamCounts: TeamTaskCounts;
  /** Phone: the slide-in drawer is open. */
  open: boolean;
  /** Desktop: made small, a strip with only the icons. */
  small?: boolean;
  onSelect: (view: View) => void;
  onClose: () => void;
  /** The tick logo is pressed: small, or wide again (on phones: close the menu). */
  onTick?: () => void;
  /** Settings is open (no task view is highlighted then). */
  onSettings: boolean;
  /** Where your name at the bottom leads: Settings, in the current mode. */
  settingsPath: string;
  onSignOut: () => void;
  /** The notifications bell, next to "Your Tasky" (none without cloud accounts). */
  bell?: ReactNode;
  /** "Take the tour again", for the first days. */
  tour?: ReactNode;
}

export default function Sidebar({ user, mode, view, counts, teams: loaded, teamsBefore, onNewTeam, teamCounts, open, small = false, onSelect, onClose, onTick, onSettings, settingsPath, onSignOut, bell, tour }: Props) {
  const { pathname, search } = useLocation();
  const menuRef = useRef<HTMLElement>(null);
  const teams = useSteady(loaded);
  const inTeams = teams ? teams.length > 0 : Boolean(teamsBefore?.n);
  const ownsTeam = teams ? teamCounts.ownsTeam : Boolean(teamsBefore?.owns);
  // The phone menu is a step in the history (Back closes it, see useBackCloses): a link from it takes that step's
  // place (so Back from the new page doesn't bring the menu back), and a link to the page you're on just closes it.
  const link = (to: string) => ({
    to,
    replace: open,
    onClick: (e: MouseEvent) => {
      if (open && pathname === to && !search) e.preventDefault();
      onClose();
    },
  });
  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
      <aside ref={menuRef} className={`sidebar ${open ? 'open' : ''} ${small ? 'small' : ''}`}>
        <div className="sidebar-header">
          <Logo onMarkClick={onTick} small={small} label={open ? 'Close the menu' : small ? 'Make the menu wide' : 'Make the menu small'} />
          {bell}
        </div>

        <ModeSwitch mode={mode} onSwitch={onClose} replace={open} teamUnread={teamCounts.unreadToMe + teamCounts.unreadByMe + teamCounts.unreadDms} />

        {mode === 'personal' ? (
          <nav className="nav" aria-label="Task views">
            {VIEWS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`nav-item ${view === id && !onSettings ? 'active' : ''} ${id === 'overdue' && counts.overdue > 0 ? 'warn' : ''}`}
                data-tip={tip(label, counts[id])}
                onClick={() => {
                  onSelect(id);
                  onClose();
                }}
              >
                <Icon size={18} />
                <span>{label}</span>
                {counts[id] > 0 && <span className="nav-count">{counts[id]}</span>}
              </button>
            ))}
          </nav>
        ) : (
          <section className="sidebar-section" aria-labelledby="sidebar-teams">
            <NavLink {...link('/team')} end className="nav-item" data-tip="Overview">
              <LayoutGrid size={18} />
              <span>Overview</span>
            </NavLink>
            {inTeams && (
              <>
                <NavLink
                  {...link('/team/to-me')}
                  className={`nav-item ${teamCounts.overdue ? 'warn' : ''}`}
                  data-tip={tip('Given to me', teamCounts.toDo > 0 && `${teamCounts.toDo} to do`, teamCounts.unreadToMe > 0 && newMessages(teamCounts.unreadToMe))}
                >
                  <Inbox size={18} />
                  <span>Given to me</span>
                  <ChatDot count={teamCounts.unreadToMe} />
                  {teamCounts.toDo > 0 && (
                    <span className="nav-count" title={`${teamCounts.toDo} to do`}>{teamCounts.toDo}</span>
                  )}
                </NavLink>
                {/* Personal chats with people in your teams, and the chats on tasks (two tabs). */}
                <NavLink
                  {...link('/team/chats')}
                  className="nav-item"
                  data-tip={tip('Chats', teamCounts.unreadChats > 0 && newMessages(teamCounts.unreadChats))}
                >
                  <MessageCircle size={18} />
                  <span>Chats</span>
                  {teamCounts.unreadChats > 0 && (
                    <span
                      className="nav-count nav-count-chat"
                      title={newMessages(teamCounts.unreadChats)}
                    >
                      {teamCounts.unreadChats > 99 ? '99+' : teamCounts.unreadChats}
                    </span>
                  )}
                </NavLink>
                {ownsTeam && (
                  <NavLink
                    {...link('/team/by-me')}
                    className="nav-item"
                    data-tip={tip(
                      'Tasks I gave',
                      teamCounts.waiting > 0 && `${teamCounts.waiting} waiting for your check`,
                      teamCounts.unreadByMe > 0 && newMessages(teamCounts.unreadByMe),
                    )}
                  >
                    <Send size={18} />
                    <span>Tasks I gave</span>
                    <ChatDot count={teamCounts.unreadByMe} />
                    {teamCounts.waiting > 0 && (
                      <span className="nav-count nav-count-waiting" title={`${teamCounts.waiting} waiting for your check`}>
                        {teamCounts.waiting}
                      </span>
                    )}
                  </NavLink>
                )}
              </>
            )}
            <h2 id="sidebar-teams" className="sidebar-section-title">Your teams</h2>
            {teams && teams.length > 0 && (
              <nav className="nav team-nav" aria-labelledby="sidebar-teams">
                {teams.map((t) => (
                  <NavLink key={t.id} {...link(`/team/${t.id}`)} className="nav-item" {...hint(t.name, small)}>
                    <span className="team-dot" aria-hidden="true">{initials(t.name) || '?'}</span>
                    <span className="team-nav-name">{t.name}</span>
                    {t.role === 'owner' && <Crown size={14} className="team-nav-crown" aria-label="You own this team" />}
                  </NavLink>
                ))}
              </nav>
            )}
            {!teams && inTeams && <TeamRowsSkeleton n={Math.min(teamsBefore!.n, 8)} />}
            {teams?.length === 0 && (
              <p className="sidebar-empty">
                <UsersRound size={16} />
                <span>No teams yet. Teams you make or join will show up here.</span>
              </p>
            )}
            <button
              type="button"
              className="nav-item nav-add"
              data-tip="New team"
              onClick={() => {
                onClose();
                onNewTeam();
              }}
            >
              <Plus size={18} />
              <span>New team</span>
            </button>
          </section>
        )}

        {tour}
        {/* Only where Your Tasky can be installed and isn't yet. */}
        <InstallAppButton onPress={onClose} small={small} />

        <div className="sidebar-footer">
          <Link
            {...link(settingsPath)}
            className={`user-chip ${onSettings ? 'active' : ''}`}
            {...hint(small ? tip(user.name, 'Settings') : 'Settings', small)}
            aria-current={onSettings ? 'page' : undefined}
          >
            <Avatar name={user.name} />
            <span className="user-info">
              <span className="user-name">{user.name}</span>
              <span className="user-email">{user.isGuest ? 'Guest account' : user.email}</span>
            </span>
            <Settings size={16} className="user-chip-gear" aria-hidden="true" />
          </Link>
          <button className="icon-btn" onClick={onSignOut} {...hint('Sign out', small)} aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      {small && <MenuTip menu={menuRef} />}
    </>
  );
}

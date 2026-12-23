import { CalendarDays, CircleAlert, CircleCheckBig, Crown, Inbox, LayoutGrid, ListTodo, LogOut, MessageCircle, Plus, Send, Settings, SunMedium, UsersRound, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import type { Team, User } from '../types';
import type { View } from '../utils/taskFilters';
import Avatar, { initials } from './Avatar';
import InstallAppButton from './InstallApp';
import Logo from './Logo';
import ModeSwitch, { type Mode } from './ModeSwitch';

export const VIEWS: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All tasks', icon: ListTodo },
  { id: 'today', label: 'Today', icon: SunMedium },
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

/** A small dot that says "new chat messages here". */
function ChatDot({ count }: { count: number }) {
  if (!count) return null;
  const text = `${count} new message${count === 1 ? '' : 's'}`;
  return <span className="nav-chat-dot" role="img" aria-label={text} title={text} />;
}

interface Props {
  user: User;
  mode: Mode;
  view: View;
  counts: Record<View, number>;
  /** Team mode: the teams you're in (null while loading). */
  teams: Team[] | null;
  /** Team mode: opens the "New team" window. */
  onNewTeam: () => void;
  teamCounts: TeamTaskCounts;
  /** Phone: the slide-in drawer is open. */
  open: boolean;
  /** Desktop: the sidebar has been tucked away to the left. */
  collapsed?: boolean;
  onSelect: (view: View) => void;
  onClose: () => void;
  /** Called when the tick logo is pressed. */
  onHide?: () => void;
  /** Settings is open (no task view is highlighted then). */
  onSettings: boolean;
  /** Where your name at the bottom leads: Settings, in the current mode. */
  settingsPath: string;
  onSignOut: () => void;
  /** The notifications bell, next to "Your Tasky" (none without cloud accounts). */
  bell?: ReactNode;
}

export default function Sidebar({ user, mode, view, counts, teams, onNewTeam, teamCounts, open, collapsed = false, onSelect, onClose, onHide, onSettings, settingsPath, onSignOut, bell }: Props) {
  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sidebar ${open ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`} inert={collapsed}>
        <div className="sidebar-header">
          <Logo onMarkClick={onHide} />
          {bell}
        </div>

        <ModeSwitch mode={mode} onSwitch={onClose} teamUnread={teamCounts.unreadToMe + teamCounts.unreadByMe + teamCounts.unreadDms} />

        {mode === 'personal' ? (
          <nav className="nav" aria-label="Task views">
            {VIEWS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`nav-item ${view === id && !onSettings ? 'active' : ''} ${id === 'overdue' && counts.overdue > 0 ? 'warn' : ''}`}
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
            <NavLink to="/team" end className="nav-item" onClick={onClose}>
              <LayoutGrid size={18} />
              <span>Overview</span>
            </NavLink>
            {Boolean(teams?.length) && (
              <>
                <NavLink to="/team/to-me" className={`nav-item ${teamCounts.overdue ? 'warn' : ''}`} onClick={onClose}>
                  <Inbox size={18} />
                  <span>Given to me</span>
                  <ChatDot count={teamCounts.unreadToMe} />
                  {teamCounts.toDo > 0 && (
                    <span className="nav-count" title={`${teamCounts.toDo} to do`}>{teamCounts.toDo}</span>
                  )}
                </NavLink>
                {/* Personal chats with people in your teams, and the chats on tasks (two tabs). */}
                <NavLink to="/team/chats" className="nav-item" onClick={onClose}>
                  <MessageCircle size={18} />
                  <span>Chats</span>
                  {teamCounts.unreadChats > 0 && (
                    <span
                      className="nav-count nav-count-chat"
                      title={`${teamCounts.unreadChats} new message${teamCounts.unreadChats === 1 ? '' : 's'}`}
                    >
                      {teamCounts.unreadChats > 99 ? '99+' : teamCounts.unreadChats}
                    </span>
                  )}
                </NavLink>
                {teamCounts.ownsTeam && (
                  <NavLink to="/team/by-me" className="nav-item" onClick={onClose}>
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
                  <NavLink key={t.id} to={`/team/${t.id}`} className="nav-item" onClick={onClose} title={t.name}>
                    <span className="team-dot" aria-hidden="true">{initials(t.name) || '?'}</span>
                    <span className="team-nav-name">{t.name}</span>
                    {t.role === 'owner' && <Crown size={14} className="team-nav-crown" aria-label="You own this team" />}
                  </NavLink>
                ))}
              </nav>
            )}
            {teams?.length === 0 && (
              <p className="sidebar-empty">
                <UsersRound size={16} />
                <span>No teams yet. Teams you make or join will show up here.</span>
              </p>
            )}
            <button
              type="button"
              className="nav-item nav-add"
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

        {/* Only where Your Tasky can be installed and isn't yet. */}
        <InstallAppButton onPress={onClose} />

        <div className="sidebar-footer">
          <Link
            to={settingsPath}
            className={`user-chip ${onSettings ? 'active' : ''}`}
            onClick={onClose}
            title="Settings"
            aria-current={onSettings ? 'page' : undefined}
          >
            <Avatar name={user.name} />
            <span className="user-info">
              <span className="user-name">{user.name}</span>
              <span className="user-email">{user.isGuest ? 'Guest account' : user.email}</span>
            </span>
            <Settings size={16} className="user-chip-gear" aria-hidden="true" />
          </Link>
          <button className="icon-btn" onClick={onSignOut} title="Sign out" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
    </>
  );
}

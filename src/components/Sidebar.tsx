import { CalendarDays, CircleAlert, CircleCheckBig, Crown, LayoutGrid, ListTodo, LogOut, Plus, SunMedium, UsersRound, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { Team, User } from '../types';
import type { View } from '../utils/taskFilters';
import Avatar, { initials } from './Avatar';
import Logo from './Logo';
import ModeSwitch, { type Mode } from './ModeSwitch';
import ThemeToggle from './ThemeToggle';

export const VIEWS: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All tasks', icon: ListTodo },
  { id: 'today', label: 'Today', icon: SunMedium },
  { id: 'upcoming', label: 'Upcoming', icon: CalendarDays },
  { id: 'overdue', label: 'Overdue', icon: CircleAlert },
  { id: 'completed', label: 'Completed', icon: CircleCheckBig },
];

interface Props {
  user: User;
  mode: Mode;
  view: View;
  counts: Record<View, number>;
  /** Team mode: the teams you're in (null while loading). */
  teams: Team[] | null;
  /** Team mode: opens the "New team" window. */
  onNewTeam: () => void;
  /** Phone: the slide-in drawer is open. */
  open: boolean;
  /** Desktop: the sidebar has been tucked away to the left. */
  collapsed?: boolean;
  onSelect: (view: View) => void;
  onClose: () => void;
  /** Called when the tick logo is pressed. */
  onHide?: () => void;
  /** Called when the name at the bottom is pressed. */
  onOpenProfile: () => void;
  onSignOut: () => void;
}

export default function Sidebar({ user, mode, view, counts, teams, onNewTeam, open, collapsed = false, onSelect, onClose, onHide, onOpenProfile, onSignOut }: Props) {
  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sidebar ${open ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`} inert={collapsed}>
        <div className="sidebar-header">
          <Logo onMarkClick={onHide} />
          <ThemeToggle />
        </div>

        <ModeSwitch mode={mode} onSwitch={onClose} />

        {mode === 'personal' ? (
          <nav className="nav" aria-label="Task views">
            {VIEWS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`nav-item ${view === id ? 'active' : ''} ${id === 'overdue' && counts.overdue > 0 ? 'warn' : ''}`}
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

        <div className="sidebar-footer">
          <button type="button" className="user-chip" onClick={onOpenProfile} title="Your profile">
            <Avatar name={user.name} />
            <span className="user-info">
              <span className="user-name">{user.name}</span>
              <span className="user-email">{user.isGuest ? 'Guest account' : user.email}</span>
            </span>
          </button>
          <button className="icon-btn" onClick={onSignOut} title="Sign out" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
    </>
  );
}

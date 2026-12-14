import { CalendarDays, CircleAlert, CircleCheckBig, ListTodo, LogOut, SunMedium, type LucideIcon } from 'lucide-react';
import type { User } from '../types';
import type { View } from '../utils/taskFilters';
import Logo from './Logo';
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
  view: View;
  counts: Record<View, number>;
  /** Phone: the slide-in drawer is open. */
  open: boolean;
  /** Desktop: the sidebar has been tucked away to the left. */
  collapsed?: boolean;
  onSelect: (view: View) => void;
  onClose: () => void;
  /** Called when the tick logo is pressed. */
  onHide?: () => void;
  onSignOut: () => void;
}

export default function Sidebar({ user, view, counts, open, collapsed = false, onSelect, onClose, onHide, onSignOut }: Props) {
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sidebar ${open ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`} inert={collapsed}>
        <div className="sidebar-header">
          <Logo onMarkClick={onHide} />
          <ThemeToggle />
        </div>

        <nav className="nav">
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

        <div className="sidebar-footer">
          <div className="user-chip">
            <span className="avatar">{initials || '?'}</span>
            <div className="user-info">
              <span className="user-name">{user.name}</span>
              <span className="user-email">{user.isGuest ? 'Guest account' : user.email}</span>
            </div>
          </div>
          <button className="icon-btn" onClick={onSignOut} title="Sign out" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
    </>
  );
}

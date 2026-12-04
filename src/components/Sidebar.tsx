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
  open: boolean;
  onSelect: (view: View) => void;
  onClose: () => void;
  onSignOut: () => void;
}

export default function Sidebar({ user, view, counts, open, onSelect, onClose, onSignOut }: Props) {
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-header">
          <Logo />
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
              <span className="user-email">{user.email}</span>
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

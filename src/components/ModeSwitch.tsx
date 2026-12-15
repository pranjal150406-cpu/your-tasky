import { UserRound, UsersRound } from 'lucide-react';
import { NavLink } from 'react-router-dom';

export type Mode = 'personal' | 'team';

/**
 * Personal / Team, at the top of the sidebar. Each side is a link (/ and /team),
 * so the browser's back button and a refresh keep you in the same mode.
 */
export default function ModeSwitch({ mode, onSwitch }: { mode: Mode; onSwitch?: () => void }) {
  return (
    <nav className={`mode-switch ${mode}`} aria-label="Mode">
      <span className="mode-switch-pill" aria-hidden="true" />
      <NavLink to="/" end className="mode-switch-option" onClick={onSwitch}>
        <UserRound size={16} />
        <span>Personal</span>
      </NavLink>
      <NavLink to="/team" className="mode-switch-option" onClick={onSwitch}>
        <UsersRound size={16} />
        <span>Team</span>
      </NavLink>
    </nav>
  );
}

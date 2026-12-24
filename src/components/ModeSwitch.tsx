import { UserRound, UsersRound } from 'lucide-react';
import type { MouseEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { circleReveal } from '../utils/circleReveal';

export type Mode = 'personal' | 'team';

/**
 * Which mode an address belongs to: /team, a team's page (/team/<id>) and an invite link (/join/<code>)
 * are Team mode; everything else is Personal. index.html has a copy of this rule for the first paint.
 */
export function modeOf(pathname: string): Mode {
  return pathname === '/team' || pathname.startsWith('/team/') || pathname.startsWith('/join/') ? 'team' : 'personal';
}

/**
 * Personal / Team, at the top of the sidebar. Each side is a link (/ and /team),
 * so the browser's back button and a refresh keep you in the same mode.
 * Each mode has its own colours (see [data-mode='team'] in styles.css): switching
 * spreads the new ones out from the button you pressed, like the light/dark button.
 */
export default function ModeSwitch({
  mode,
  onSwitch,
  replace = false,
  teamUnread = 0,
}: {
  mode: Mode;
  onSwitch?: () => void;
  /** In the open phone menu: the new page takes the menu's step in the history (see useBackCloses). */
  replace?: boolean;
  teamUnread?: number;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  function handleClick(e: MouseEvent<HTMLAnchorElement>, to: string, target: Mode) {
    // Ctrl/Cmd/Shift-click or middle-click: let the browser open it in a new tab or window.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (target === mode) {
      // Already in this mode: go back to its start page (e.g. from a team's page to all teams).
      if (pathname !== to) navigate(to, { replace });
      onSwitch?.();
      return;
    }
    // App.tsx sets the colours from the address, in the same update as the new page.
    circleReveal(e.currentTarget, () => {
      navigate(to, { replace });
      onSwitch?.();
    });
  }

  return (
    <nav className={`mode-switch ${mode}`} aria-label="Mode">
      <span className="mode-switch-pill" aria-hidden="true" />
      <NavLink to="/" end className="mode-switch-option" onClick={(e) => handleClick(e, '/', 'personal')}>
        <UserRound size={16} />
        <span>Personal</span>
      </NavLink>
      <NavLink to="/team" className="mode-switch-option" onClick={(e) => handleClick(e, '/team', 'team')}>
        <UsersRound size={16} />
        <span>Team</span>
        {/* In Personal mode, a dot says there are new chat messages over in Team mode. */}
        {mode === 'personal' && teamUnread > 0 && (
          <span
            className="mode-switch-dot"
            role="img"
            aria-label={`${teamUnread} new message${teamUnread === 1 ? '' : 's'}`}
            title={`${teamUnread} new message${teamUnread === 1 ? '' : 's'} in Team mode`}
          />
        )}
      </NavLink>
    </nav>
  );
}

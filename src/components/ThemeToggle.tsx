import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { circleReveal } from '../utils/circleReveal';

/**
 * Round button that switches between light and dark mode.
 * The new theme spreads out from the button as a growing circle.
 */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      onClick={(e) => circleReveal(e.currentTarget, toggleTheme)}
      aria-label={label}
      title={label}
    >
      {/* key={theme} restarts the spin animation each time the icon changes */}
      <span key={theme} className="theme-toggle-icon">
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </span>
    </button>
  );
}

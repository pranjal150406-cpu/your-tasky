import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

/** Round button that switches between light and dark mode, with a little spin animation. */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button type="button" className={`theme-toggle ${className}`} onClick={toggleTheme} aria-label={label} title={label}>
      {/* key={theme} restarts the animation each time the icon changes */}
      <span key={theme} className="theme-toggle-icon">
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </span>
    </button>
  );
}

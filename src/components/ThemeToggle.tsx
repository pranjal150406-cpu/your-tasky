import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { shapesSeen } from '../hooks/useShapes';
import { circleReveal } from '../utils/circleReveal';

/**
 * Round button that switches between light and dark mode.
 * Going dark, the dark look grows out of the button as a circle. Going back to light, it's the
 * reverse: the dark look shrinks back into the button, like a curtain being pulled away.
 */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const [still, setStill] = useState(shapesSeen); // (it stood there already while the app opened)
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      onClick={(e) => {
        setStill(false);
        circleReveal(e.currentTarget, toggleTheme, { shrink: dark });
      }}
      aria-label={label}
      title={label}
    >
      {/* key={theme} restarts the spin animation each time the icon changes */}
      <span key={theme} className={`theme-toggle-icon ${still ? 'at-once' : ''}`}>
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </span>
    </button>
  );
}

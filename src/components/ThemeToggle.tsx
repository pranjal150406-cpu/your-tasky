import { Moon, Sun } from 'lucide-react';
import type { MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { useTheme } from '../context/ThemeContext';

/**
 * Round button that switches between light and dark mode.
 * The new theme spreads out from the button as a growing circle
 * (View Transitions API). Browsers without it, or users who prefer
 * reduced motion, get an instant switch instead.
 */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  function handleClick(e: MouseEvent<HTMLButtonElement>) {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduceMotion) {
      toggleTheme();
      return;
    }

    // Circle starts at the centre of the button and grows to cover the farthest corner.
    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    const root = document.documentElement;
    root.classList.add('theme-switching'); // pause colour fades so the circle edge stays crisp
    const transition = document.startViewTransition(() => {
      flushSync(toggleTheme);
    });
    transition.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 600, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    });
    transition.finished.finally(() => root.classList.remove('theme-switching'));
  }

  return (
    <button type="button" className={`theme-toggle ${className}`} onClick={handleClick} aria-label={label} title={label}>
      {/* key={theme} restarts the spin animation each time the icon changes */}
      <span key={theme} className="theme-toggle-icon">
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </span>
    </button>
  );
}

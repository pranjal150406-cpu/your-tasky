import { Check } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { APP_NAME } from '../constants';
import LegalLinks from './LegalLinks';
import ThemeToggle from './ThemeToggle';

/** The shared look of the log-in, sign-up and password-reset pages: moving background, logo, theme toggle. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  // Move the background glow to follow the mouse (no re-render needed).
  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  return (
    <div className="auth-page" onMouseMove={handleMouseMove}>
      <div className="auth-bg" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>

      <ThemeToggle className="auth-theme" />

      <div className="auth-center">
        <h1 className="brand-title">
          <span className="brand-mark">
            <Check size={24} strokeWidth={3} />
          </span>
          <span className="brand-text">{APP_NAME}</span>
        </h1>
        {children}
        <LegalLinks />
      </div>
    </div>
  );
}

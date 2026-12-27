import { Download, Share, SquarePlus, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../hooks/useScrollLock';
import { installApp, installWay, onInstallChange } from '../services/install';
import { hint } from './MenuTip';

/**
 * "Install app", in the sidebar just above your name. Only there while this phone or computer can install Your Tasky
 * and hasn't yet (opened as the app, it's gone). Chrome, Edge, Samsung Internet: their own install window opens.
 * iPhone and iPad: a window with the steps (Share → Add to Home Screen), as Apple doesn't let a page install itself.
 */
export default function InstallAppButton({ onPress, small }: { /** Phones: closes the menu first. */ onPress?: () => void; small?: boolean }) {
  const way = useSyncExternalStore(onInstallChange, installWay);
  const [steps, setSteps] = useState(false);

  // The steps window is drawn on the page itself (a portal): inside the phone menu, which slides, a window can't
  // cover the screen.
  const stepsWindow = steps ? createPortal(<AppleSteps onClose={() => setSteps(false)} />, document.body) : null;
  if (way === 'none') return stepsWindow;

  return (
    <>
      <button
        type="button"
        className="nav-item nav-install"
        {...hint(small ? 'Install app' : way === 'apple' ? 'Put Your Tasky on your Home Screen, like an app' : 'Install Your Tasky as an app on this device', small)}
        onClick={() => {
          onPress?.();
          if (way === 'ask') void installApp();
          else setSteps(true);
        }}
      >
        <Download size={18} />
        <span>Install app</span>
      </button>
      {stepsWindow}
    </>
  );
}

/** iPhone and iPad: how to put Your Tasky on the Home Screen. */
function AppleSteps({ onClose }: { onClose: () => void }) {
  useScrollLock(); // the page behind the window doesn't scroll

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="install-title">
        <header className="modal-header">
          <h2 id="install-title" className="modal-clock">
            <Download size={18} />
            <span>Install Your Tasky</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          <p className="muted install-intro">On an iPhone or iPad you add it to your Home Screen yourself. It takes a few seconds:</p>
          <ol className="install-steps">
            <li>
              <span className="install-step-no" aria-hidden="true">1</span>
              <span>
                Press <strong>Share</strong> <Share size={15} className="install-icon" aria-hidden="true" /> in Safari’s bar at the bottom (on an
                iPad: at the top). On newer iPhones, press <strong>⋯</strong> first, then Share.
              </span>
            </li>
            <li>
              <span className="install-step-no" aria-hidden="true">2</span>
              <span>
                Press <strong>Add to Home Screen</strong> <SquarePlus size={15} className="install-icon" aria-hidden="true" />. Not there? Scroll
                down the list.
              </span>
            </li>
            <li>
              <span className="install-step-no" aria-hidden="true">3</span>
              <span>
                Press <strong>Add</strong>. Your Tasky’s icon is now on your Home Screen: open it from there.
              </span>
            </li>
          </ol>
          <p className="field-hint">
            In another browser, its Share button works the same way. Opened from the Home Screen, Your Tasky can also pop up
            notifications while it’s closed (Settings → Notifications).
          </p>
        </div>

        <footer className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </footer>
      </div>
    </div>
  );
}

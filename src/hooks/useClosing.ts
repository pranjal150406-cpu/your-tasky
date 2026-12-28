import { useCallback, useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../utils/motion';

/** How long a window takes to close: the same as `.modal-overlay.closing` in styles.css. */
export const CLOSE_MS = 160;

/**
 * Closes a window smoothly (asked by the user 24 Dec 2026): `close()` first gives it the `closing` class (it fades
 * and slides down, see styles.css), and only then calls `onClose`, which takes it off the page. Pressing close again
 * meanwhile does nothing. With "reduce motion" on, it closes at once, but not before the key that closed it has been heard
 * by everyone: Esc would find no window any more on its way, and close the chat under it too.
 */
export function useClosing(onClose: () => void) {
  const [closing, setClosing] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const close = useCallback(() => setClosing(true), []);
  useEffect(() => {
    if (!closing) return;
    const done = setTimeout(() => onCloseRef.current(), reducedMotion() ? 0 : CLOSE_MS);
    return () => clearTimeout(done);
  }, [closing]);
  return { closing, close };
}

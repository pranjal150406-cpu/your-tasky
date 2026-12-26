import { useEffect, useRef } from 'react';

/**
 * Calls `restored` when the browser's Back brings this page out of its memory just as it was left, without loading it
 * again (a "back/forward cache"). A button still busy from leaving (Opening Google…) has to be let go then.
 */
export function usePageRestored(restored: () => void) {
  const latest = useRef(restored);
  useEffect(() => {
    latest.current = restored;
  });
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && latest.current();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
}

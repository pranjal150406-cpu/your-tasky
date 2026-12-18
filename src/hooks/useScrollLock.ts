import { useEffect } from 'react';

/** How many parts of the page want the page locked right now (two windows can be open at once). */
let locks = 0;
let saved = { overflow: '', paddingRight: '' };

/**
 * While `active`, the page behind a window (or the phone menu) can't scroll: on a phone, swiping over a
 * window used to scroll the page underneath it. The scrollbar's space is kept (on computers), so nothing
 * behind the window jumps sideways when the scrollbar goes away.
 */
export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return;
    const html = document.documentElement;
    if (locks++ === 0) {
      const scrollbar = window.innerWidth - html.clientWidth; // 0 on phones (their scrollbars float)
      saved = { overflow: html.style.overflow, paddingRight: html.style.paddingRight };
      html.style.overflow = 'hidden';
      if (scrollbar > 0) html.style.paddingRight = `${scrollbar}px`;
    }
    return () => {
      if (--locks > 0) return;
      html.style.overflow = saved.overflow;
      html.style.paddingRight = saved.paddingRight;
    };
  }, [active]);
}

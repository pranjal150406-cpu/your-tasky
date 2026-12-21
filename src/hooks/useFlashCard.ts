import { useEffect, useRef } from 'react';

/** A task card to point at (after pressing a notification). `n` goes up each time, so pointing again works too. */
export interface CardFlash {
  id: string;
  n: number;
}

/**
 * Points at a task card: each time `flash` gets a new number (0 = not pointed at), the page scrolls the card
 * to the middle of the screen, its glow starts again, and the keyboard focus moves onto it (so Enter opens it).
 * The glow itself is the card's `.flash` class (see styles.css).
 */
export function useFlashCard<T extends HTMLElement>(flash: number) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const card = ref.current;
    if (!flash || !card) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    card.querySelector<HTMLElement>('.task-body')?.focus({ preventScroll: true });
    // Pointed at again while it still glows: start the glow from the beginning.
    for (const a of card.getAnimations?.() ?? []) {
      if ((a as CSSAnimation).animationName === 'task-flash') a.currentTime = 0;
    }
  }, [flash]);
  return ref;
}
